//! The audio callback's work. Nothing here allocates or waits for a lock.

use super::settings::{sound, Settings};
use super::shared::{Segment, Shared};
use crate::dsp::ambient::AmbientMixer;
use crate::dsp::compressor::Compressor;
use crate::dsp::crossfeed::Crossfeed;
use crate::dsp::eq::Equalizer;
use crate::dsp::limiter::Limiter;
use crate::dsp::reverb::Reverb;
use crate::dsp::spatial::Spatial;
use crate::dsp::util::{clean, time_coeff};
use crate::dsp::vocal::Vocal;
use crate::dsp::Processor;
use std::sync::atomic::Ordering::{Acquire, Relaxed, Release};
use std::sync::Arc;

const GATE_SECONDS: f32 = 0.005;

/// Turns ring frames at the file's rate into device-rate frames (4-point Hermite).
///
/// Speed and pitch move together. There is no anti-alias filter, so content above
/// half the device rate (high-rate files, or speed above 1) can fold back.
struct Source {
    segment: Segment,
    history: [[f32; 2]; 4],
    phase: f64,
    /// Frames still to be taken from the ring before the next output.
    pending: u32,
}

impl Source {
    fn restart(&mut self, segment: Segment) {
        *self = Source { segment, history: [[0.0; 2]; 4], phase: 0.0, pending: 3 };
    }

    /// `None` when the ring has run dry.
    fn next(&mut self, shared: &Shared, step: f64) -> Option<[f32; 2]> {
        while self.pending > 0 {
            let frame = shared.pop()?;
            self.history.rotate_left(1);
            self.history[3] = frame;
            self.pending -= 1;
        }
        let t = self.phase as f32;
        let [a, b, c, d] = self.history;
        let out = [0, 1].map(|ch| {
            let c1 = 0.5 * (c[ch] - a[ch]);
            let c2 = a[ch] - 2.5 * b[ch] + 2.0 * c[ch] - 0.5 * d[ch];
            let c3 = 0.5 * (d[ch] - a[ch]) + 1.5 * (b[ch] - c[ch]);
            ((c3 * t + c2) * t + c1) * t + b[ch]
        });
        self.phase += step;
        while self.phase >= 1.0 {
            self.phase -= 1.0;
            self.pending += 1;
        }
        Some(out)
    }
}

pub struct Renderer {
    shared: Arc<Shared>,
    fs: f32,
    source: Source,
    settings: Settings,
    seen: u32,
    gate: f32,
    volume: f32,
    smooth: f32,
    eq: Equalizer,
    vocal: Vocal,
    spatial: Spatial,
    crossfeed: Crossfeed,
    reverb: Reverb,
    compressor: Compressor,
    ambient: AmbientMixer,
    limiter: Limiter,
}

impl Renderer {
    pub fn new(shared: Arc<Shared>, rate: u32) -> Self {
        let fs = rate as f32;
        let none = Segment { epoch: 0, rate, start: 0, position: 0 };
        let mut r = Renderer {
            shared,
            fs,
            source: Source { segment: none, history: [[0.0; 2]; 4], phase: 0.0, pending: 3 },
            settings: Settings::default(),
            seen: 0,
            gate: 0.0,
            volume: 1.0,
            smooth: time_coeff(15.0, fs),
            eq: Equalizer::new(fs),
            vocal: Vocal::new(fs),
            spatial: Spatial::new(fs),
            crossfeed: Crossfeed::new(fs),
            reverb: Reverb::new(fs),
            compressor: Compressor::new(fs),
            ambient: AmbientMixer::new(fs),
            limiter: Limiter::new(fs, 5.0),
        };
        r.refresh();
        // Start at the set volume and preamp instead of gliding down to them.
        r.volume = r.settings.volume;
        r.eq.reset();
        r
    }

    /// Picks up changed settings. If a command holds the lock, tries again later.
    fn refresh(&mut self) {
        let version = self.shared.version.load(Acquire);
        if version == self.seen {
            return;
        }
        let Ok(new) = self.shared.settings.try_lock().map(|s| *s) else {
            return;
        };
        let old = self.settings;
        let first = self.seen == 0;
        self.seen = version;
        self.settings = new;
        if first || new.eq != old.eq {
            self.eq.set_gains(&new.eq.gains);
            self.eq.set_preamp(new.eq.preamp);
        }
        self.vocal.set_mode(new.vocal.mode);
        self.vocal.set_amount(new.vocal.amount);
        let s = new.spatial;
        // Setting the azimuth again would jump an orbit back to its start.
        // Also when an orbit stops, so the sound returns to the chosen side.
        let stopped = s.orbit == 0.0 && old.spatial.orbit != 0.0;
        if first || stopped || s.azimuth != old.spatial.azimuth {
            self.spatial.set_azimuth(s.azimuth);
        }
        if first || s != old.spatial {
            self.spatial.set_elevation(s.elevation);
            self.spatial.set_orbit(s.orbit);
            self.spatial.set_mix(s.mix);
        }
        self.crossfeed.set_cutoff(new.crossfeed.cutoff);
        self.crossfeed.set_level_db(new.crossfeed.level);
        self.reverb.set_room(new.reverb.room);
        self.reverb.set_damping(new.reverb.damping);
        self.reverb.set_mix(new.reverb.mix);
        for (i, &level) in new.ambient.iter().enumerate() {
            self.ambient.set_level(sound(i), level);
        }
        // Clear stale history when an effect is switched on.
        if s.enabled && !old.spatial.enabled {
            self.spatial.reset();
        }
        if new.crossfeed.enabled && !old.crossfeed.enabled {
            self.crossfeed.reset();
        }
        if new.reverb.enabled && !old.reverb.enabled {
            self.reverb.reset();
        }
        if new.compressor && !old.compressor {
            self.compressor.reset();
        }
    }

    /// Fills interleaved stereo `buf` with the next block of output.
    pub fn render(&mut self, buf: &mut [f32]) {
        self.refresh();
        let segment = self.shared.segment();
        if segment.epoch != self.source.segment.epoch {
            self.shared.read.store(segment.start, Release);
            self.source.restart(segment);
            self.gate = 0.0;
        }

        let playing = self.shared.playing.load(Relaxed);
        let step = self.source.segment.rate as f64 / self.fs as f64 * self.settings.speed as f64;
        let ramp = 1.0 / (GATE_SECONDS * self.fs);
        for frame in buf.chunks_exact_mut(2) {
            self.gate = (self.gate + if playing { ramp } else { -ramp }).clamp(0.0, 1.0);
            let x = if self.gate > 0.0 {
                self.source.next(&self.shared, step).unwrap_or_else(|| {
                    // Fade in again when audio comes back (after a seek or a stall).
                    self.gate = 0.0;
                    [0.0; 2]
                })
            } else {
                [0.0; 2]
            };
            frame[0] = clean(x[0]) * self.gate;
            frame[1] = clean(x[1]) * self.gate;
        }

        self.eq.process(buf);
        self.vocal.process(buf);
        if self.settings.spatial.enabled {
            self.spatial.process(buf);
        }
        if self.settings.crossfeed.enabled {
            self.crossfeed.process(buf);
        }
        if self.settings.reverb.enabled {
            self.reverb.process(buf);
        }
        if self.settings.compressor {
            self.compressor.process(buf);
        }
        for frame in buf.chunks_exact_mut(2) {
            self.volume += self.smooth * (self.settings.volume - self.volume);
            frame[0] *= self.volume;
            frame[1] *= self.volume;
        }
        self.ambient.process(buf);
        self.limiter.process(buf);
        self.shared.write_tap(buf);
        self.report();
    }

    fn report(&self) {
        let seg = self.source.segment;
        // Two frames are read ahead for interpolation.
        let consumed = self.shared.read.load(Relaxed).saturating_sub(seg.start);
        let frames = seg.position + consumed.saturating_sub(2);
        self.shared.played_frames.store(frames, Relaxed);
        self.shared.played_epoch.store(seg.epoch, Release);
    }
}
