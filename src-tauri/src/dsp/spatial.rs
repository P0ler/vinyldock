//! Orbiting spatial panner for headphones.
//!
//! A rough head model, not a measured HRTF: interaural time difference from the
//! Woodworth formula, level difference and head shadow from a gain plus one-pole
//! low-pass, extra dulling behind the head, and a moving notch for elevation.

use super::biquad::{Biquad, Coeffs, Kind};
use super::util::{clean, flush, param, pole_coeff, sample_rate, time_coeff, DelayLine};
use super::Processor;
use std::f32::consts::{PI, TAU};

const HEAD_RADIUS_M: f32 = 0.0875;
const SOUND_M_S: f32 = 343.0;
/// Frames between recalculations of the direction-dependent values.
const BLOCK: u32 = 32;

#[derive(Clone, Copy, Default)]
struct Ear {
    delay: f32,
    gain: f32,
    lowpass: f32,
}

pub struct Spatial {
    fs: f32,
    azimuth: f32,
    elevation: f32,
    orbit_hz: f32,
    mix: f32,
    lines: [DelayLine; 2],
    now: [Ear; 2],
    target: [Ear; 2],
    shadow: [f32; 2],
    notch: Biquad,
    countdown: u32,
    smooth: f32,
}

impl Spatial {
    pub fn new(fs: f32) -> Self {
        let fs = sample_rate(fs);
        let max_delay = (0.001 * fs) as usize + 2;
        let mut s = Spatial {
            fs,
            azimuth: 0.0,
            elevation: 0.0,
            orbit_hz: 0.1,
            mix: 1.0,
            lines: [DelayLine::new(max_delay), DelayLine::new(max_delay)],
            now: [Ear::default(); 2],
            target: [Ear::default(); 2],
            shadow: [0.0; 2],
            notch: Biquad::new(Coeffs::IDENTITY),
            countdown: 0,
            smooth: time_coeff(5.0, fs),
        };
        s.update();
        s.now = s.target;
        s
    }

    /// Degrees clockwise from straight ahead (90 = right).
    pub fn set_azimuth(&mut self, degrees: f32) {
        let d = if degrees.is_finite() { degrees.rem_euclid(360.0) } else { 0.0 };
        self.azimuth = d.to_radians();
        self.countdown = 0;
    }

    pub fn azimuth_degrees(&self) -> f32 {
        self.azimuth.to_degrees()
    }

    /// Degrees above (+) or below (-) ear level.
    pub fn set_elevation(&mut self, degrees: f32) {
        self.elevation = param(degrees, -90.0, 90.0, 0.0).to_radians();
        self.countdown = 0;
    }

    /// Turns per second; negative orbits anticlockwise, 0 holds still.
    pub fn set_orbit(&mut self, hz: f32) {
        self.orbit_hz = param(hz, -2.0, 2.0, 0.0);
    }

    /// 0 = untouched input, 1 = fully positioned.
    pub fn set_mix(&mut self, mix: f32) {
        self.mix = param(mix, 0.0, 1.0, 1.0);
    }

    fn update(&mut self) {
        let lateral = (self.azimuth.sin() * self.elevation.cos()).clamp(-1.0, 1.0).asin();
        let side = lateral.abs();
        let itd = HEAD_RADIUS_M / SOUND_M_S * (side + side.sin()) * self.fs;
        let amount = side.sin();
        let behind = (-self.azimuth.cos()).max(0.0) * self.elevation.cos();
        for (ch, ear) in self.target.iter_mut().enumerate() {
            // Positive lateral angle is to the right, so the left ear is far.
            let far = if ch == 0 { lateral > 0.0 } else { lateral < 0.0 };
            let cutoff = if far { 20_000.0 * (1.0 - amount) + 2_000.0 * amount } else { 20_000.0 };
            *ear = Ear {
                delay: if far { itd } else { 0.0 },
                gain: if far { 1.0 - 0.5 * amount } else { 1.0 },
                lowpass: pole_coeff(cutoff * (1.0 - 0.6 * behind), self.fs),
            };
        }
        let height = self.elevation / (PI / 2.0);
        let freq = 8_000.0 + 2_500.0 * height;
        self.notch.coeffs = if height == 0.0 || freq > 0.45 * self.fs {
            Coeffs::IDENTITY
        } else {
            Coeffs::new(Kind::Peaking, self.fs, freq, 3.0, -9.0 * height.abs())
        };
    }
}

impl Processor for Spatial {
    fn process(&mut self, buf: &mut [f32]) {
        for frame in buf.chunks_exact_mut(2) {
            if self.countdown == 0 {
                let step = TAU * self.orbit_hz * BLOCK as f32 / self.fs;
                self.azimuth = (self.azimuth + step).rem_euclid(TAU);
                self.update();
                self.countdown = BLOCK;
            }
            self.countdown -= 1;
            let input = [clean(frame[0]), clean(frame[1])];
            let source = 0.5 * (input[0] + input[1]);
            let source = self.notch.tick(0, source);
            for ch in 0..2 {
                let (now, to) = (&mut self.now[ch], self.target[ch]);
                now.delay += self.smooth * (to.delay - now.delay);
                now.gain += self.smooth * (to.gain - now.gain);
                now.lowpass += self.smooth * (to.lowpass - now.lowpass);
                self.lines[ch].push(source);
                let x = self.lines[ch].read(now.delay);
                self.shadow[ch] = flush(self.shadow[ch] + now.lowpass * (x - self.shadow[ch]));
                let wet = self.shadow[ch] * now.gain;
                frame[ch] = input[ch] + self.mix * (wet - input[ch]);
            }
        }
    }

    fn reset(&mut self) {
        self.lines.iter_mut().for_each(|l| l.reset());
        self.shadow = [0.0; 2];
        self.notch.reset();
        self.update();
        self.now = self.target;
    }
}

#[cfg(test)]
mod tests {
    use super::super::test_util::*;
    use super::*;

    fn placed(azimuth: f32, buf: &mut [f32]) {
        let mut s = Spatial::new(FS);
        s.set_orbit(0.0);
        s.set_azimuth(azimuth);
        s.reset();
        s.process(buf);
    }

    #[test]
    fn right_side_is_louder_and_earlier_on_the_right() {
        let mut buf = sine(500.0, 0.5, 0.5, 9600);
        placed(90.0, &mut buf);
        assert!(rms(&buf, 1) > 1.6 * rms(&buf, 0));

        let mut click = vec![0.0; 400];
        click[100] = 1.0;
        click[101] = 1.0;
        placed(90.0, &mut click);
        let first = |ch: usize| (0..200).find(|n| click[n * 2 + ch].abs() > 0.01).unwrap();
        let lag = first(0) - first(1);
        assert!((28..=34).contains(&lag), "ITD {lag} samples");
    }

    #[test]
    fn front_is_centred_and_orbit_moves() {
        let mut buf = sine(500.0, 0.5, 0.5, 4800);
        placed(0.0, &mut buf);
        assert!((rms(&buf, 0) - rms(&buf, 1)).abs() < 1e-4);

        let mut s = Spatial::new(FS);
        s.set_orbit(1.0);
        let mut quarter = sine(500.0, 0.5, 0.5, 12_000);
        s.process(&mut quarter);
        assert!((s.azimuth_degrees() - 90.0).abs() < 1.0);
    }

    #[test]
    fn mix_zero_is_dry_and_garbage_is_safe() {
        let mut s = Spatial::new(FS);
        s.set_mix(0.0);
        let input = sine(300.0, 0.4, 0.2, 256);
        let mut buf = input.clone();
        s.process(&mut buf);
        assert_eq!(buf, input);
        s.set_mix(f32::NAN);
        s.set_azimuth(f32::NAN);
        s.set_elevation(1e9);
        s.set_orbit(f32::INFINITY);
        assert_survives_garbage(&mut s);
    }
}
