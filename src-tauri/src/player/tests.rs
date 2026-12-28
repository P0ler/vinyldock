//! Runs the engine and renderer by hand; no audio device is opened.

use super::engine::{Command, Engine};
use super::output::{spread, Handle};
use super::render::Renderer;
use super::shared::{lock, Shared};
use std::path::PathBuf;
use std::sync::atomic::Ordering::Relaxed;
use std::sync::Arc;

const RATE: u32 = 44_100;

fn silent(_: Arc<Shared>) -> Result<Handle, String> {
    Ok(Box::new(()))
}

fn crc(data: &[u8], poly: u32, bits: u32) -> u32 {
    data.iter().fold(0, |mut c, &b| {
        c ^= (b as u32) << (bits - 8);
        for _ in 0..8 {
            c = if c & (1 << (bits - 1)) != 0 { (c << 1) ^ poly } else { c << 1 };
            c &= (1 << bits) - 1;
        }
        c
    })
}

/// Writes an uncompressed 16-bit stereo FLAC whose left sample is `ramp(n)`.
fn flac(name: &str, frames: usize) -> PathBuf {
    const BLOCK: usize = 4096;
    let mut out = b"fLaC\x80\x00\x00\x22".to_vec();
    out.extend((BLOCK as u16).to_be_bytes());
    out.extend((BLOCK as u16).to_be_bytes());
    out.extend([0; 6]);
    let packed = (RATE as u64) << 44 | 1 << 41 | 15 << 36 | frames as u64;
    out.extend(packed.to_be_bytes());
    out.extend([0; 16]);
    for (number, start) in (0..frames).step_by(BLOCK).enumerate() {
        let len = BLOCK.min(frames - start);
        // Sync, explicit 16-bit block size, rate from STREAMINFO, stereo, 16-bit.
        let mut f = vec![0xff, 0xf8, 0x70, 0x18];
        assert!(number < 128);
        f.push(number as u8);
        f.extend((len as u16 - 1).to_be_bytes());
        f.push(crc(&f, 0x07, 8) as u8);
        for channel in 0..2 {
            f.push(0x02); // verbatim
            for n in start..start + len {
                let v = if channel == 0 { ramp(n) } else { -ramp(n) };
                f.extend(v.to_be_bytes());
            }
        }
        let sum = crc(&f, 0x8005, 16) as u16;
        f.extend(sum.to_be_bytes());
        out.extend(f);
    }
    let path = std::env::temp_dir().join(format!("vinyldock-{}-{name}.flac", std::process::id()));
    std::fs::write(&path, out).unwrap();
    path
}

fn ramp(n: usize) -> i16 {
    (n % 8000) as i16
}

struct Rig {
    shared: Arc<Shared>,
    engine: Engine,
    renderer: Renderer,
    buf: Vec<f32>,
}

impl Rig {
    fn new(device_rate: u32) -> Self {
        let shared = Arc::new(Shared::new());
        Rig {
            engine: Engine::new(shared.clone(), silent),
            renderer: Renderer::new(shared.clone(), device_rate),
            shared,
            buf: vec![0.0; 1024],
        }
    }

    fn run(&mut self, blocks: usize) {
        for _ in 0..blocks {
            self.engine.pump();
            self.renderer.render(&mut self.buf);
        }
    }

    fn position(&self) -> u64 {
        self.shared.played_frames.load(Relaxed)
    }

    fn playing(&self) -> bool {
        self.shared.playing.load(Relaxed)
    }

    fn index(&self) -> Option<usize> {
        lock(&self.shared.info).index
    }
}

#[test]
fn plays_pauses_and_seeks_to_the_exact_frame() {
    let path = flac("seek", 5 * RATE as usize);
    let mut rig = Rig::new(RATE);
    rig.engine.handle(Command::Load(vec![path.clone()], 0));
    assert_eq!(lock(&rig.shared.info).duration, Some(5.0));
    rig.run(10);
    assert!(rig.playing());
    assert_eq!(rig.position(), 10 * 512);

    rig.engine.handle(Command::Pause);
    rig.run(2);
    let at = rig.position();
    rig.run(5);
    assert_eq!(rig.position(), at);
    assert!(rig.buf.iter().all(|x| x.abs() < 1e-3));

    // Past the gate ramp the output is the file, delayed by the limiter.
    rig.engine.handle(Command::Seek(2.0));
    rig.engine.handle(Command::Play);
    // The first block after a seek finds the ring empty and makes room in it.
    rig.run(1);
    rig.run(2);
    let delay = (0.005 * RATE as f32) as usize;
    let got = rig.buf[2 * 100].abs();
    let want = ramp(2 * RATE as usize + 512 + 100 - delay) as f32 / 32768.0;
    // The vocal crossover is all-pass, so compare the level rather than samples.
    assert!((got - want).abs() < 0.02, "{got} {want}");
    assert_eq!(rig.position(), 2 * RATE as u64 + 2 * 512);
    std::fs::remove_file(path).ok();
}

#[test]
fn decoder_seek_lands_on_the_requested_sample() {
    let path = flac("sample", 3 * RATE as usize);
    let mut decoder = super::decode::Decoder::open(&path).unwrap();
    let mut block = Vec::new();
    for seconds in [1.234, 0.0, 2.5, 0.001] {
        let frame = decoder.seek(seconds).unwrap() as usize;
        assert!(frame.abs_diff((seconds * RATE as f64) as usize) <= 1);
        assert!(decoder.next_block(&mut block));
        assert_eq!((block[0][0] * 32768.0) as i16, ramp(frame), "{seconds}");
        assert_eq!(block[0][1], -block[0][0]);
    }
    std::fs::remove_file(path).ok();
}

#[test]
fn speed_and_device_rate_set_how_fast_the_file_is_consumed() {
    let path = flac("speed", 5 * RATE as usize);
    for (speed, device) in [(0.76, RATE), (1.22, RATE), (1.0, 48_000), (1.0, 22_050)] {
        let mut rig = Rig::new(device);
        rig.shared.change(|s| s.speed = speed);
        rig.engine.handle(Command::Load(vec![path.clone()], 0));
        rig.run(100);
        let want = 100.0 * 512.0 * speed as f64 * RATE as f64 / device as f64;
        assert!((rig.position() as f64 - want).abs() < 4.0, "{speed} {device}");
    }
    std::fs::remove_file(path).ok();
}

#[test]
fn queue_advances_skips_bad_files_and_rewinds_at_the_end() {
    let a = flac("a", 3000);
    let b = flac("b", 3000);
    let bad = std::env::temp_dir().join(format!("vinyldock-{}-bad.mp3", std::process::id()));
    std::fs::write(&bad, b"not audio").unwrap();
    let mut rig = Rig::new(RATE);
    rig.engine.handle(Command::Load(vec![a.clone(), bad.clone(), b.clone()], 0));
    let mut seen = vec![0];
    for _ in 0..40 {
        rig.run(1);
        let now = rig.index().unwrap();
        if seen.last() != Some(&now) {
            seen.push(now);
        }
    }
    assert_eq!(seen, [0, 2]);
    assert!(!rig.playing());
    assert_eq!(rig.position(), 0);
    assert!(lock(&rig.shared.info).error.as_ref().is_some_and(|e| e.contains("bad.mp3")));

    // The rewound last track can be played again.
    rig.engine.handle(Command::Play);
    rig.run(3);
    assert!(rig.playing() && rig.position() > 0);
    rig.engine.handle(Command::Pause);

    rig.engine.handle(Command::Previous);
    assert_eq!(rig.index(), Some(0), "previous skips back over the bad file");
    rig.engine.handle(Command::Jump(2));
    rig.engine.handle(Command::Remove(0));
    assert_eq!(rig.index(), Some(1));
    rig.engine.handle(Command::Remove(1));
    assert_eq!(rig.index(), None);
    assert!(lock(&rig.shared.info).rate.is_none() && !rig.playing());
    rig.engine.handle(Command::Clear);
    rig.engine.handle(Command::Play);
    rig.engine.handle(Command::Next);
    rig.engine.handle(Command::Seek(9.0));
    rig.run(2);
    assert!(!rig.playing());
    for p in [a, b, bad] {
        std::fs::remove_file(p).ok();
    }
}

#[test]
fn ambient_plays_alone_and_every_effect_stays_under_the_limit() {
    let path = flac("fx", RATE as usize);
    let mut rig = Rig::new(48_000);
    rig.shared.change(|s| s.ambient[1] = 1.0);
    rig.run(50);
    assert!(rig.buf.iter().any(|x| x.abs() > 0.001));

    rig.shared.change(|s| {
        s.eq.gains = [15.0; 10];
        s.eq.preamp = 24.0;
        s.spatial.enabled = true;
        s.crossfeed.enabled = true;
        s.reverb.enabled = true;
        s.compressor = true;
        s.ambient = [1.0; 7];
    });
    rig.engine.handle(Command::Load(vec![path.clone()], 0));
    for _ in 0..80 {
        rig.run(1);
        assert!(rig.buf.iter().all(|x| x.is_finite() && x.abs() <= 1.0));
    }
    std::fs::remove_file(path).ok();
}

#[test]
fn stereo_is_mapped_to_any_channel_count() {
    let mut mono = [0.0f32; 1];
    spread(&[0.2, 0.6], &mut mono, 1);
    assert!((mono[0] - 0.4).abs() < 1e-6);
    let mut six = [9.0f32; 6];
    spread(&[0.2, 0.6], &mut six, 6);
    assert_eq!(six, [0.2, 0.6, 0.0, 0.0, 0.0, 0.0]);
}

#[test]
fn status_and_spectrum_have_the_documented_shape() {
    let player = super::Player::new();
    let json = serde_json::to_value(player.status()).unwrap();
    assert_eq!(json["state"], "stopped");
    assert_eq!(json["sampleRate"], serde_json::Value::Null);
    assert_eq!(json["outputRate"], serde_json::Value::Null);
    assert_eq!(json["settings"]["vocal"]["mode"], "off");
    assert_eq!(json["settings"]["ambient"]["fire"], 0.0);
    assert_eq!(json["settings"]["eq"]["gains"].as_array().unwrap().len(), 10);
    assert_eq!(player.levels(), [0.0; 28]);
}

/// Set VINYLDOCK_MP3 to a 3 s, 44.1 kHz file to run this.
#[test]
#[ignore]
fn real_mp3_decodes_and_seeks() {
    let path = PathBuf::from(std::env::var("VINYLDOCK_MP3").unwrap());
    let mut decoder = super::decode::Decoder::open(&path).unwrap();
    assert_eq!(decoder.rate, RATE);
    assert!((decoder.duration.unwrap() - 3.0).abs() < 0.001, "{:?}", decoder.duration);
    let mut block = Vec::new();
    let mut whole = Vec::new();
    while decoder.next_block(&mut block) {
        whole.extend_from_slice(&block);
    }
    assert_eq!(whole.len(), 3 * RATE as usize);
    for seconds in [1.5, 0.0, 2.25, 0.3] {
        let frame = decoder.seek(seconds).unwrap() as usize;
        assert!(decoder.next_block(&mut block));
        let mut got = block.clone();
        while got.len() < 8000 && decoder.next_block(&mut block) {
            got.extend_from_slice(&block);
        }
        let error = got.iter().zip(&whole[frame..]).map(|(a, b)| (a[0] - b[0]).abs());
        let worst = error.fold(0.0, f32::max);
        println!("seek {seconds}: frame {frame}, worst error {worst}");
        assert!(worst < 0.05, "seek {seconds}: {worst}");
    }
}
