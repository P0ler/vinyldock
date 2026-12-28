use super::devices::{is_cable, route, Device, Devices};
use super::engine::{spread, stereo};
use super::render::Renderer;
use super::settings::{Mode, Settings};
use super::shared::{Link, Params, RING};
use std::sync::atomic::Ordering::Relaxed;
use std::sync::Arc;

fn device(id: &str, name: &str, driver: &str) -> Device {
    let is_cable = is_cable(name, driver);
    Device { id: id.into(), name: name.into(), is_cable, is_default: false }
}

fn devices() -> Devices {
    Devices {
        sources: vec![
            device("a-out", "CABLE-A Output (VB-Audio Cable A)", "VB-Audio Cable A"),
            device("c-out", "CABLE Output (VB-Audio Virtual Cable)", "VB-Audio Virtual Cable"),
        ],
        outputs: vec![
            device("c-in", "CABLE Input (VB-Audio Virtual Cable)", "VB-Audio Virtual Cable"),
            device("phones", "Headphones (Realtek(R) Audio)", "Realtek(R) Audio"),
        ],
        cable: None,
    }
}

#[test]
fn cables_are_recognised() {
    assert!(is_cable("Speakers", "VB-Audio Virtual Cable"), "renamed");
    assert!(is_cable("Line 1 (Virtual Audio Cable)", ""));
    assert!(is_cable("Voicemeeter Out B1 (VB-Audio Voicemeeter VAIO)", ""));
    assert!(!is_cable("Speakers (Realtek(R) Audio)", "Realtek(R) Audio"));
    assert!(!is_cable("Microphone Array", "Intel Smart Sound"));
}

#[test]
fn route_refuses_feedback_and_missing_devices() {
    let d = devices();
    let (source, output) = route(&d, None, "phones").unwrap();
    assert_eq!((source.id.as_str(), output.id.as_str()), ("c-out", "phones"));
    assert_eq!(route(&d, Some("a-out"), "phones").unwrap().0.id, "a-out");
    assert!(route(&d, None, "c-in").unwrap_err().contains("feed back"));
    // Also through another cable's capture end.
    assert!(route(&d, Some("a-out"), "c-in").unwrap_err().contains("feed back"));
    assert!(route(&d, None, "gone").is_err());
    assert!(route(&d, Some("mic"), "phones").is_err());
    let none = Devices { sources: vec![], ..devices() };
    assert!(route(&none, None, "phones").unwrap_err().contains("no virtual audio cable"));
}

fn unusual() -> Settings {
    serde_json::from_str(
        r#"{"enabled":false,"volume":0.5,"compressor":true,
        "eq":{"gains":[1,2,3,4,5,6,7,8,9,10],"preamp":-3},
        "vocal":{"mode":"focus","amount":0.25},
        "spatial":{"enabled":true,"azimuth":90,"elevation":10,"orbit":-1,"mix":0.75},
        "crossfeed":{"enabled":true,"cutoff":900,"level":-9},
        "reverb":{"enabled":true,"room":0.1,"damping":0.2,"mix":0.3}}"#,
    )
    .unwrap()
}

#[test]
fn settings_json_defaults_clamps_and_words() {
    assert_eq!(Settings::from_words(&unusual().to_words()), unusual());
    assert_eq!(unusual().sanitized(), unusual());
    // The player's settings fit; unknown fields are ignored, missing ones default.
    let partial = r#"{"speed":1.1,"ambient":{"rain":1},"volume":7,"spatial":{"azimuth":-90}}"#;
    let s = serde_json::from_str::<Settings>(partial).unwrap().sanitized();
    let mut want = Settings::default();
    want.spatial.azimuth = 270.0;
    assert_eq!(s, want);
    assert!(serde_json::from_str::<Settings>(r#"{"vocal":{"mode":"loud"}}"#).is_err());
    let json = serde_json::to_value(unusual()).unwrap();
    assert_eq!(json["vocal"]["mode"], "focus");
}

#[test]
fn params_are_never_torn() {
    let params = Arc::new(Params::new());
    let writer = params.clone();
    let thread = std::thread::spawn(move || {
        for i in 0..20_000 {
            let v = (i % 100) as f32 / 100.0;
            let mut s = Settings { volume: v, ..Settings::default() };
            s.eq.gains = [v; 10];
            s.reverb.mix = v;
            writer.set(s);
        }
    });
    let mut seen = 0;
    while !thread.is_finished() {
        if let Some((seq, s)) = params.newer(seen) {
            seen = seq;
            assert!(s.eq.gains.iter().all(|&g| g == s.volume) && s.reverb.mix == s.volume);
        }
    }
    thread.join().unwrap();
    assert!(params.newer(params.snapshot().0).is_none());
}

#[test]
fn channels_are_mapped() {
    let mono: Vec<_> = stereo(&[0.5f32, 0.25], 1).collect();
    assert_eq!(mono, [[0.5, 0.5], [0.25, 0.25]]);
    let six: Vec<_> = stereo(&[i16::MIN, 0, 1, 2, 3, 4], 6).collect();
    assert_eq!(six, [[-1.0, 0.0]]);
    let mut one = [0.0f32; 1];
    spread(&[1.0, 0.0], &mut one, 1);
    assert_eq!(one, [0.5]);
    let mut four = [9.0f32; 4];
    spread(&[1.0, 0.5], &mut four, 4);
    assert_eq!(four, [1.0, 0.5, 0.0, 0.0]);
}

/// Two devices with their own clocks and block sizes.
struct Rig {
    link: Arc<Link>,
    params: Arc<Params>,
    renderer: Renderer,
    /// True capture frames per second.
    in_clock: f64,
    in_block: usize,
    out_block: usize,
    sent: u64,
    played: u64,
    tone: f64,
    level: f32,
    buf: Vec<f32>,
}

impl Rig {
    fn new(in_rate: u32, out_rate: u32, ppm: f64, tone: f64) -> Self {
        let link = Arc::new(Link::new(in_rate, out_rate, 40.0));
        let params = Arc::new(Params::new());
        Rig {
            renderer: Renderer::new(link.clone(), params.clone()),
            link,
            params,
            in_clock: in_rate as f64 * (1.0 + ppm * 1e-6),
            in_block: in_rate as usize / 100,
            out_block: out_rate as usize / 100,
            sent: 0,
            played: 0,
            tone,
            level: 0.5,
            buf: Vec::new(),
        }
    }

    fn send_block(&mut self) {
        let step = std::f64::consts::TAU * self.tone / self.link.in_rate as f64;
        let (from, level) = (self.sent, self.level);
        let frames = (0..self.in_block).map(|i| {
            let x = ((from + i as u64) as f64 * step).sin() as f32 * level;
            [x, x]
        });
        self.sent += self.in_block as u64;
        self.link.push(frames, (self.sent as f64 / self.in_clock * 1e9) as u64);
    }

    fn play_block(&mut self, out: &mut Vec<f32>) {
        let now = self.played as f64 / self.link.out_rate as f64;
        self.renderer.begin(self.out_block, (now * 1e9) as u64);
        self.buf.resize(self.out_block * 2, 0.0);
        for chunk in self.buf.chunks_mut(1024) {
            self.renderer.render(chunk);
        }
        out.extend(self.buf.iter().step_by(2));
        self.played += self.out_block as u64;
    }

    /// Runs both devices and returns the left output channel.
    fn run(&mut self, seconds: f64) -> Vec<f32> {
        let end = self.played + (seconds * self.link.out_rate as f64) as u64;
        let mut out = Vec::new();
        while self.played < end {
            let now = self.played as f64 / self.link.out_rate as f64;
            while ((self.sent + self.in_block as u64) as f64) <= now * self.in_clock {
                self.send_block();
            }
            self.play_block(&mut out);
        }
        out
    }

    fn dropouts(&self) -> u32 {
        self.link.dropouts.load(Relaxed)
    }
}

/// Level of everything except a sine near `freq`, relative to it, in dB.
fn residue_db(x: &[f32], freq: f64, fs: f64) -> f64 {
    // The drift correction shifts the pitch by a few ppm, so search around it.
    let fit = |f: f64| {
        let w = std::f64::consts::TAU * f / fs;
        let (mut s, mut c) = (0.0, 0.0);
        for (n, &v) in x.iter().enumerate() {
            let (sin, cos) = (n as f64 * w).sin_cos();
            s += v as f64 * sin;
            c += v as f64 * cos;
        }
        let (a, b) = (2.0 * s / x.len() as f64, 2.0 * c / x.len() as f64);
        let tone: f64 = (a * a + b * b) / 2.0;
        let rest = x.iter().enumerate().map(|(n, &v)| {
            let (sin, cos) = (n as f64 * w).sin_cos();
            (v as f64 - a * sin - b * cos).powi(2)
        });
        10.0 * (rest.sum::<f64>() / x.len() as f64 / tone).log10()
    };
    (-30..=30).map(|k| fit(freq * (1.0 + k as f64 * 2e-6))).fold(f64::MAX, f64::min)
}

#[test]
fn drift_is_followed_without_dropouts() {
    for (in_rate, out_rate, ppm) in
        [(48_000, 48_000, 300.0), (44_100, 48_000, -500.0), (96_000, 44_100, 1000.0)]
    {
        let mut rig = Rig::new(in_rate, out_rate, ppm, 997.0);
        rig.run(120.0);
        let ctx = format!("{in_rate} to {out_rate}, {ppm} ppm");
        assert_eq!(rig.dropouts(), 0, "{ctx}");
        let found = rig.link.drift_ppm.load(Relaxed) as f64;
        assert!((found - ppm).abs() < 20.0, "{ctx}: found {found}");
        let fill = rig.link.fill.load(Relaxed) as f64 / in_rate as f64;
        assert!((0.035..0.05).contains(&fill), "{ctx}: {fill} s buffered");
    }
}

#[test]
fn resampled_tone_is_clean() {
    for (in_rate, out_rate) in [(44_100, 48_000), (48_000, 44_100), (48_000, 48_000)] {
        for tone in [997.0, 10_007.0] {
            let mut rig = Rig::new(in_rate, out_rate, 200.0, tone);
            rig.run(60.0);
            let out = rig.run(0.5);
            let actual = tone * (1.0 + 200e-6);
            let db = residue_db(&out, actual, out_rate as f64);
            assert!(db < -55.0, "{tone} Hz, {in_rate} to {out_rate}: {db} dB");
            let rms = (out.iter().map(|x| x * x).sum::<f32>() / out.len() as f32).sqrt();
            assert!((rms / 0.3536 - 1.0).abs() < 0.01, "{tone} Hz level {rms}");
        }
    }
}

#[test]
fn rate_reduction_removes_what_would_alias() {
    // 30 kHz would fold to 14.1 kHz at 44.1 kHz.
    let mut rig = Rig::new(96_000, 44_100, 0.0, 30_000.0);
    let out = rig.run(1.0);
    let tail = &out[out.len() / 2..];
    assert!(tail.iter().all(|x| x.abs() < 0.002));
}

/// Largest jump between neighbouring samples.
fn jump(x: &[f32]) -> f32 {
    x.windows(2).map(|w| (w[1] - w[0]).abs()).fold(0.0, f32::max)
}

#[test]
fn gaps_and_backlogs_are_faded_and_recovered() {
    let mut rig = Rig::new(48_000, 48_000, 0.0, 200.0);
    let mut all = rig.run(1.0);
    // The cable delivers nothing for a while.
    for _ in 0..50 {
        rig.play_block(&mut all);
    }
    assert!(!rig.link.flowing.load(Relaxed));
    assert_eq!(rig.dropouts(), 1);
    assert_eq!(*all.last().unwrap(), 0.0);
    // Then everything at once, past the size of the ring.
    for _ in 0..RING / rig.in_block + 10 {
        rig.send_block();
    }
    for _ in 0..20 {
        rig.play_block(&mut all);
        rig.send_block();
    }
    assert!(rig.link.flowing.load(Relaxed));
    assert_eq!(rig.dropouts(), 1);
    // The output stalls while the cable goes on.
    for _ in 0..100 {
        rig.send_block();
    }
    for _ in 0..20 {
        rig.play_block(&mut all);
        rig.send_block();
    }
    assert_eq!(rig.dropouts(), 2);
    assert!(rig.link.available() < 48 * 60, "still {} behind", rig.link.available());
    // A 200 Hz sine at 0.5 moves 0.013 per sample; a click would be far more.
    assert!(jump(&all) < 0.03, "jump of {}", jump(&all));
}

#[test]
fn large_device_blocks_raise_the_latency() {
    let mut rig = Rig::new(48_000, 48_000, 0.0, 200.0);
    rig.out_block = 4800;
    rig.run(5.0);
    assert_eq!(rig.dropouts(), 0);
    assert!(rig.link.flowing.load(Relaxed));
}

#[test]
fn switching_effects_does_not_click_and_limiter_is_last() {
    let mut rig = Rig::new(48_000, 48_000, 0.0, 200.0);
    let mut all = rig.run(0.5);
    let mut on = Settings::default();
    on.crossfeed.enabled = true;
    on.vocal.mode = Mode::Reduce;
    for s in [on, Settings { enabled: false, ..on }, Settings::default()] {
        rig.params.set(s);
        all.extend(rig.run(0.3));
    }
    assert!(jump(&all) < 0.03, "jump of {}", jump(&all));

    let mut loud = unusual();
    loud.enabled = true;
    loud.volume = 1.0;
    loud.eq.gains = [15.0; 10];
    loud.eq.preamp = 24.0;
    rig.params.set(loud);
    rig.level = 1.0;
    let out = rig.run(1.0);
    let peak = out.iter().fold(0.0f32, |a, x| a.max(x.abs()));
    assert!((0.5..=0.967).contains(&peak), "peak {peak}");
}

#[test]
fn garbage_input_stays_finite() {
    let mut rig = Rig::new(48_000, 48_000, 0.0, 200.0);
    rig.params.set(Settings { enabled: true, ..unusual() });
    rig.level = f32::NAN;
    assert!(rig.run(0.3).iter().all(|x| x.is_finite()));
    rig.level = 0.5;
    assert!(rig.run(0.3).iter().any(|x| x.abs() > 0.01));
}
