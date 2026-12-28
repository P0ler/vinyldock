//! The output callback's work. Nothing here allocates or waits for a lock.

use super::resample::Source;
use super::settings::{Mode, Settings};
use super::shared::{Link, Params};
use crate::dsp::compressor::Compressor;
use crate::dsp::crossfeed::Crossfeed;
use crate::dsp::eq::Equalizer;
use crate::dsp::limiter::Limiter;
use crate::dsp::reverb::Reverb;
use crate::dsp::spatial::Spatial;
use crate::dsp::util::time_coeff;
use crate::dsp::vocal::Vocal;
use crate::dsp::Processor;
use std::sync::Arc;

pub const LOOKAHEAD_MS: f32 = 5.0;
const DUCK_SECONDS: f32 = 0.005;

pub struct Renderer {
    link: Arc<Link>,
    params: Arc<Params>,
    seen: u32,
    settings: Settings,
    /// Settings that switch an effect, waiting for the output to fade out.
    waiting: Option<Settings>,
    duck: f32,
    ramp: f32,
    source: Source,
    volume: f32,
    smooth: f32,
    eq: Equalizer,
    vocal: Vocal,
    spatial: Spatial,
    crossfeed: Crossfeed,
    reverb: Reverb,
    compressor: Compressor,
    limiter: Limiter,
}

impl Renderer {
    pub fn new(link: Arc<Link>, params: Arc<Params>) -> Self {
        let fs = link.out_rate as f32;
        let (seen, settings) = params.snapshot();
        let mut r = Renderer {
            source: Source::new(link.in_rate, link.out_rate),
            link,
            params,
            seen,
            settings,
            waiting: None,
            duck: 1.0,
            ramp: 1.0 / (DUCK_SECONDS * fs),
            volume: settings.volume,
            smooth: time_coeff(15.0, fs),
            eq: Equalizer::new(fs),
            vocal: Vocal::new(fs),
            spatial: Spatial::new(fs),
            crossfeed: Crossfeed::new(fs),
            reverb: Reverb::new(fs),
            compressor: Compressor::new(fs),
            limiter: Limiter::new(fs, LOOKAHEAD_MS),
        };
        r.apply(settings, true);
        r
    }

    /// Picks up changed settings. If they are being written, tries again next time.
    fn refresh(&mut self) {
        if let Some((seq, new)) = self.params.newer(self.seen) {
            self.seen = seq;
            if self.waiting.is_some() || self.settings.switches(&new) {
                self.waiting = Some(new);
            } else {
                self.apply(new, false);
            }
        }
        if self.duck == 0.0 {
            if let Some(new) = self.waiting.take() {
                self.apply(new, false);
            }
        }
    }

    fn apply(&mut self, new: Settings, first: bool) {
        let old = std::mem::replace(&mut self.settings, new);
        if first || new.eq != old.eq {
            self.eq.set_gains(&new.eq.gains);
            self.eq.set_preamp(new.eq.preamp);
        }
        self.vocal.set_mode(new.vocal.mode.into());
        self.vocal.set_amount(new.vocal.amount);
        let s = new.spatial;
        // Setting the azimuth again would jump an orbit back to its start.
        // Also when an orbit stops, so the sound returns to the chosen side.
        let stopped = s.orbit == 0.0 && old.spatial.orbit != 0.0;
        if first || stopped || s.azimuth != old.spatial.azimuth {
            self.spatial.set_azimuth(s.azimuth);
        }
        self.spatial.set_elevation(s.elevation);
        self.spatial.set_orbit(s.orbit);
        self.spatial.set_mix(s.mix);
        self.crossfeed.set_cutoff(new.crossfeed.cutoff);
        self.crossfeed.set_level_db(new.crossfeed.level);
        self.reverb.set_room(new.reverb.room);
        self.reverb.set_damping(new.reverb.damping);
        self.reverb.set_mix(new.reverb.mix);
        // Clear stale history when effects are switched on.
        let back = new.enabled && !old.enabled;
        if back {
            self.eq.reset();
        }
        if new.vocal.mode != Mode::Off && (back || old.vocal.mode == Mode::Off) {
            self.vocal.reset();
        }
        if s.enabled && (back || !old.spatial.enabled) {
            self.spatial.reset();
        }
        if new.crossfeed.enabled && (back || !old.crossfeed.enabled) {
            self.crossfeed.reset();
        }
        if new.reverb.enabled && (back || !old.reverb.enabled) {
            self.reverb.reset();
        }
        if new.compressor && (back || !old.compressor) {
            self.compressor.reset();
        }
    }

    /// Call once per device callback with its size and `Link::now`, before `render`.
    pub fn begin(&mut self, frames: usize, now: u64) {
        self.source.begin(&self.link, frames, now);
    }

    /// Fills interleaved stereo `buf` with the next block of output.
    pub fn render(&mut self, buf: &mut [f32]) {
        self.refresh();
        self.source.fill(&self.link, buf);

        let on = self.settings;
        if on.enabled {
            self.eq.process(buf);
            if on.vocal.mode != Mode::Off {
                self.vocal.process(buf);
            }
            if on.spatial.enabled {
                self.spatial.process(buf);
            }
            if on.crossfeed.enabled {
                self.crossfeed.process(buf);
            }
            if on.reverb.enabled {
                self.reverb.process(buf);
            }
            if on.compressor {
                self.compressor.process(buf);
            }
        }
        let ramp = if self.waiting.is_some() { -self.ramp } else { self.ramp };
        for frame in buf.chunks_exact_mut(2) {
            self.volume += self.smooth * (on.volume - self.volume);
            self.duck = (self.duck + ramp).clamp(0.0, 1.0);
            let gain = self.volume * self.duck;
            frame[0] *= gain;
            frame[1] *= gain;
        }
        self.limiter.process(buf);
        self.link.write_tap(buf);
    }
}
