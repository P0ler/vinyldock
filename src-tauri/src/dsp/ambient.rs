//! Synthesised ambient sounds. They are added on top of whatever is in the buffer.

use super::biquad::{Coeffs, Kind, State};
use super::util::{clean, flush, param, pole_coeff, sample_rate, Rng};
use super::Processor;
use std::f32::consts::TAU;

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Sound {
    Rain,
    Brown,
    Pink,
    Vinyl,
    Ocean,
    Wind,
    Fire,
}

pub const SOUNDS: [Sound; 7] = [
    Sound::Rain,
    Sound::Brown,
    Sound::Pink,
    Sound::Vinyl,
    Sound::Ocean,
    Sound::Wind,
    Sound::Fire,
];

/// A decaying noise burst (raindrop, click, crackle).
#[derive(Clone, Copy, Default)]
struct Burst {
    env: f32,
    decay: f32,
}

/// Generator state for one channel.
#[derive(Clone)]
struct Voice {
    rng: Rng,
    brown: f32,
    pink: [f32; 3],
    low: f32,
    burst: Burst,
    filter: State,
}

impl Voice {
    fn new(seed: u32) -> Self {
        Voice {
            rng: Rng::new(seed),
            brown: 0.0,
            pink: [0.0; 3],
            low: 0.0,
            burst: Burst::default(),
            filter: State::default(),
        }
    }

    /// Leaky integrated white noise, roughly -6 dB/octave.
    fn brown(&mut self, white: f32) -> f32 {
        self.brown = (self.brown + 0.02 * white) / 1.02;
        self.brown * 3.5
    }

    /// Paul Kellet's economy pink filter, roughly -3 dB/octave.
    fn pink(&mut self, white: f32) -> f32 {
        let p = &mut self.pink;
        p[0] = 0.99765 * p[0] + white * 0.099046;
        p[1] = 0.963 * p[1] + white * 0.296_516_4;
        p[2] = 0.57 * p[2] + white * 1.052_691_3;
        (p[0] + p[1] + p[2] + white * 0.1848) * 0.2
    }

    /// Starts bursts at about `per_second` and returns the current one.
    fn burst(&mut self, white: f32, per_second: f32, ms: f32, fs: f32) -> f32 {
        if self.rng.unit() < per_second / fs {
            let size = self.rng.unit();
            self.burst.env = size * size;
            let length = ms * (0.3 + self.rng.unit()) * 0.001 * fs;
            self.burst.decay = (-1.0 / length).exp();
        }
        self.burst.env = flush(self.burst.env * self.burst.decay);
        self.burst.env * white
    }
}

pub struct Ambient {
    fs: f32,
    sound: Sound,
    level: f32,
    now: f32,
    voices: [Voice; 2],
    /// Slow oscillator phase for waves and gusts.
    phase: f32,
    coeffs: Coeffs,
    countdown: u32,
}

impl Ambient {
    pub fn new(fs: f32, sound: Sound, seed: u32) -> Self {
        Ambient {
            fs: sample_rate(fs),
            sound,
            level: 0.0,
            now: 0.0,
            voices: [Voice::new(seed), Voice::new(seed.wrapping_add(7919))],
            phase: 0.0,
            coeffs: Coeffs::IDENTITY,
            countdown: 0,
        }
    }

    /// 0 (silent, the default) to 1.
    pub fn set_level(&mut self, level: f32) {
        self.level = param(level, 0.0, 1.0, 0.0);
    }

    fn voice(&mut self, ch: usize, swell: f32) -> f32 {
        let fs = self.fs;
        let v = &mut self.voices[ch];
        let white = v.rng.bipolar();
        match self.sound {
            Sound::Brown => v.brown(white),
            Sound::Pink => v.pink(white),
            Sound::Rain => {
                v.low += pole_coeff(900.0, fs) * (white - v.low);
                (white - v.low) * 0.18 + v.burst(white, 40.0, 4.0, fs) * 0.6
            }
            Sound::Vinyl => {
                let hiss = v.pink(white) * 0.04;
                hiss + v.burst(white, 8.0, 0.6, fs) * 0.8
            }
            Sound::Ocean => {
                let body = v.brown(white) * (0.15 + 0.85 * swell);
                body + v.pink(white) * 0.5 * swell * swell * swell
            }
            Sound::Wind => v.filter.tick(&self.coeffs, white) * (0.4 + 0.8 * swell),
            Sound::Fire => {
                let rumble = v.brown(white) * 0.5;
                rumble + v.burst(white, 14.0, 2.0, fs) * 0.7
            }
        }
    }

    /// Next stereo frame at full level.
    fn frame(&mut self) -> [f32; 2] {
        let rate = if self.sound == Sound::Ocean { 0.11 } else { 0.07 };
        self.phase = (self.phase + rate / self.fs).fract();
        // Two unrelated periods keep the swell from sounding too regular.
        let swell = 0.5 - 0.5 * (TAU * self.phase).cos();
        if self.sound == Sound::Wind {
            if self.countdown == 0 {
                let drift = self.voices[0].rng.bipolar() * 15.0;
                let freq = 300.0 + 500.0 * swell + drift;
                self.coeffs = Coeffs::new(Kind::BandPass, self.fs, freq, 1.5, 0.0);
                self.countdown = 64;
            }
            self.countdown -= 1;
        }
        [0, 1].map(|ch| self.voice(ch, swell).clamp(-1.0, 1.0))
    }
}

impl Processor for Ambient {
    fn process(&mut self, buf: &mut [f32]) {
        let smooth = pole_coeff(8.0, self.fs);
        for frame in buf.chunks_exact_mut(2) {
            self.now = flush(self.now + smooth * (self.level - self.now));
            frame[0] = clean(frame[0]);
            frame[1] = clean(frame[1]);
            if self.now > 1e-5 {
                let s = self.frame();
                frame[0] += s[0] * self.now;
                frame[1] += s[1] * self.now;
            }
        }
    }

    fn reset(&mut self) {
        self.now = self.level;
        self.phase = 0.0;
        self.countdown = 0;
        for v in &mut self.voices {
            *v = Voice::new(v.rng.clone().unit().to_bits());
        }
    }
}

/// One generator per sound, each with its own level.
pub struct AmbientMixer {
    generators: [Ambient; 7],
}

impl AmbientMixer {
    pub fn new(fs: f32) -> Self {
        let mut seed = 0;
        AmbientMixer {
            generators: SOUNDS.map(|s| {
                seed += 101;
                Ambient::new(fs, s, seed)
            }),
        }
    }

    pub fn set_level(&mut self, sound: Sound, level: f32) {
        for g in self.generators.iter_mut().filter(|g| g.sound == sound) {
            g.set_level(level);
        }
    }
}

impl Processor for AmbientMixer {
    /// Several loud sounds can exceed full scale: put the limiter after this.
    fn process(&mut self, buf: &mut [f32]) {
        self.generators.iter_mut().for_each(|g| g.process(buf));
    }

    fn reset(&mut self) {
        self.generators.iter_mut().for_each(|g| g.reset());
    }
}

#[cfg(test)]
mod tests {
    use super::super::test_util::*;
    use super::*;

    #[test]
    fn every_sound_is_audible_bounded_and_stereo() {
        for sound in SOUNDS {
            let mut a = Ambient::new(FS, sound, 1);
            a.set_level(1.0);
            a.reset();
            let mut buf = vec![0.0; 48_000 * 2 * 6];
            a.process(&mut buf);
            assert!(rms(&buf, 0) > 0.005, "{sound:?} too quiet: {}", rms(&buf, 0));
            assert!(peak(&buf) <= 1.0, "{sound:?}");
            assert!(buf.chunks(2).any(|f| f[0] != f[1]), "{sound:?} is mono");
            let mean: f32 = buf.iter().sum::<f32>() / buf.len() as f32;
            assert!(mean.abs() < 0.05, "{sound:?} DC {mean}");
        }
    }

    #[test]
    fn brown_has_less_treble_than_pink() {
        let brightness = |sound| {
            let mut a = Ambient::new(FS, sound, 5);
            a.set_level(1.0);
            a.reset();
            let mut buf = vec![0.0; 96_000];
            a.process(&mut buf);
            let diff: f32 = (2..buf.len()).step_by(2).map(|i| (buf[i] - buf[i - 2]).powi(2)).sum();
            diff / buf.iter().step_by(2).map(|x| x * x).sum::<f32>()
        };
        assert!(brightness(Sound::Brown) < brightness(Sound::Pink) * 0.2);
    }

    #[test]
    fn silent_by_default_and_mixer_survives_garbage() {
        let mut m = AmbientMixer::new(FS);
        let input = sine(300.0, 0.4, 0.2, 256);
        let mut buf = input.clone();
        m.process(&mut buf);
        assert_eq!(buf, input);
        for s in SOUNDS {
            m.set_level(s, f32::NAN);
            m.set_level(s, 9.0);
        }
        assert_survives_garbage(&mut m);
    }
}
