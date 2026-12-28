//! Biquad filters using the RBJ Audio EQ Cookbook formulas.

use super::util::{clean, param};
use std::f64::consts::TAU;

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Kind {
    LowPass,
    HighPass,
    /// Constant 0 dB peak gain.
    BandPass,
    Notch,
    AllPass,
    Peaking,
    LowShelf,
    HighShelf,
}

/// Coefficients normalised so that a0 = 1.
#[derive(Clone, Copy, Debug)]
pub struct Coeffs {
    b0: f64,
    b1: f64,
    b2: f64,
    a1: f64,
    a2: f64,
}

impl Coeffs {
    pub const IDENTITY: Coeffs = Coeffs { b0: 1.0, b1: 0.0, b2: 0.0, a1: 0.0, a2: 0.0 };

    /// `gain_db` only affects the peaking and shelf kinds.
    pub fn new(kind: Kind, fs: f32, freq: f32, q: f32, gain_db: f32) -> Coeffs {
        let fs = super::util::sample_rate(fs);
        let freq = param(freq, 10.0, 0.49 * fs, 1000.0);
        let q = param(q, 0.1, 20.0, std::f32::consts::FRAC_1_SQRT_2) as f64;
        let gain = param(gain_db, -24.0, 24.0, 0.0) as f64;
        let w = TAU * freq as f64 / fs as f64;
        let (sin, cos) = w.sin_cos();
        let alpha = sin / (2.0 * q);
        let a = 10f64.powf(gain / 40.0);
        let k = 2.0 * a.sqrt() * alpha;
        let den = [1.0 + alpha, -2.0 * cos, 1.0 - alpha];
        let (b, a_) = match kind {
            Kind::LowPass => ([(1.0 - cos) / 2.0, 1.0 - cos, (1.0 - cos) / 2.0], den),
            Kind::HighPass => ([(1.0 + cos) / 2.0, -(1.0 + cos), (1.0 + cos) / 2.0], den),
            Kind::BandPass => ([alpha, 0.0, -alpha], den),
            Kind::Notch => ([1.0, -2.0 * cos, 1.0], den),
            Kind::AllPass => ([1.0 - alpha, -2.0 * cos, 1.0 + alpha], den),
            Kind::Peaking => (
                [1.0 + alpha * a, -2.0 * cos, 1.0 - alpha * a],
                [1.0 + alpha / a, -2.0 * cos, 1.0 - alpha / a],
            ),
            Kind::LowShelf => (
                [
                    a * ((a + 1.0) - (a - 1.0) * cos + k),
                    2.0 * a * ((a - 1.0) - (a + 1.0) * cos),
                    a * ((a + 1.0) - (a - 1.0) * cos - k),
                ],
                [
                    (a + 1.0) + (a - 1.0) * cos + k,
                    -2.0 * ((a - 1.0) + (a + 1.0) * cos),
                    (a + 1.0) + (a - 1.0) * cos - k,
                ],
            ),
            Kind::HighShelf => (
                [
                    a * ((a + 1.0) + (a - 1.0) * cos + k),
                    -2.0 * a * ((a - 1.0) + (a + 1.0) * cos),
                    a * ((a + 1.0) + (a - 1.0) * cos - k),
                ],
                [
                    (a + 1.0) - (a - 1.0) * cos + k,
                    2.0 * ((a - 1.0) - (a + 1.0) * cos),
                    (a + 1.0) - (a - 1.0) * cos - k,
                ],
            ),
        };
        Coeffs {
            b0: b[0] / a_[0],
            b1: b[1] / a_[0],
            b2: b[2] / a_[0],
            a1: a_[1] / a_[0],
            a2: a_[2] / a_[0],
        }
    }

    /// Linear magnitude response at `freq`, for tests and drawing curves.
    pub fn magnitude(&self, fs: f32, freq: f32) -> f32 {
        let w = TAU * freq as f64 / fs as f64;
        let part = |c0: f64, c1: f64, c2: f64| {
            let re = c0 + c1 * w.cos() + c2 * (2.0 * w).cos();
            let im = c1 * w.sin() + c2 * (2.0 * w).sin();
            re.hypot(im)
        };
        (part(self.b0, self.b1, self.b2) / part(1.0, self.a1, self.a2)) as f32
    }
}

/// One channel of filter state (transposed direct form II, f64).
#[derive(Clone, Copy, Default)]
pub struct State {
    z1: f64,
    z2: f64,
}

impl State {
    #[inline]
    pub fn tick(&mut self, c: &Coeffs, x: f32) -> f32 {
        let x = x as f64;
        let y = c.b0 * x + self.z1;
        self.z1 = c.b1 * x - c.a1 * y + self.z2;
        self.z2 = c.b2 * x - c.a2 * y;
        if self.z1.abs() < 1e-30 {
            self.z1 = 0.0;
        }
        if self.z2.abs() < 1e-30 {
            self.z2 = 0.0;
        }
        y as f32
    }
}

/// A stereo biquad.
#[derive(Clone, Copy)]
pub struct Biquad {
    pub coeffs: Coeffs,
    state: [State; 2],
}

impl Biquad {
    pub fn new(coeffs: Coeffs) -> Self {
        Biquad { coeffs, state: [State::default(); 2] }
    }

    #[inline]
    pub fn tick(&mut self, channel: usize, x: f32) -> f32 {
        self.state[channel].tick(&self.coeffs, x)
    }
}

impl super::Processor for Biquad {
    fn process(&mut self, buf: &mut [f32]) {
        for frame in buf.chunks_exact_mut(2) {
            for (ch, x) in frame.iter_mut().enumerate() {
                *x = self.tick(ch, clean(*x));
            }
        }
    }

    fn reset(&mut self) {
        self.state = [State::default(); 2];
    }
}

#[cfg(test)]
mod tests {
    use super::super::test_util::*;
    use super::super::Processor;
    use super::*;

    fn mag(kind: Kind, f: f32, gain: f32) -> f32 {
        Coeffs::new(kind, FS, 1000.0, 0.7071, gain).magnitude(FS, f)
    }

    #[test]
    fn responses_match_their_kind() {
        assert!((mag(Kind::LowPass, 20.0, 0.0) - 1.0).abs() < 0.01);
        assert!(mag(Kind::LowPass, 16_000.0, 0.0) < 0.01);
        assert!(mag(Kind::HighPass, 20.0, 0.0) < 0.01);
        assert!((mag(Kind::BandPass, 1000.0, 0.0) - 1.0).abs() < 0.001);
        assert!(mag(Kind::Notch, 1000.0, 0.0) < 0.001);
        assert!((mag(Kind::AllPass, 3000.0, 0.0) - 1.0).abs() < 0.001);
        let six = 10f32.powf(6.0 / 20.0);
        assert!((mag(Kind::Peaking, 1000.0, 6.0) - six).abs() < 0.01);
        assert!((mag(Kind::LowShelf, 10.0, 6.0) - six).abs() < 0.02);
        assert!((mag(Kind::HighShelf, 22_000.0, 6.0) - six).abs() < 0.02);
    }

    #[test]
    fn processing_matches_the_response_and_survives_garbage() {
        let mut f = Biquad::new(Coeffs::new(Kind::LowPass, FS, 1000.0, 0.7071, 0.0));
        let mut buf = sine(1000.0, 1.0, 0.5, 9600);
        f.process(&mut buf);
        assert!((rms(&buf, 0) - 0.5).abs() < 0.01);
        assert!((rms(&buf, 1) - 0.25).abs() < 0.01);
        assert_survives_garbage(&mut f);
    }

    #[test]
    fn wild_parameters_stay_stable() {
        for v in [f32::NAN, -1e9, 0.0, 1e9] {
            let mut f = Biquad::new(Coeffs::new(Kind::Peaking, v, v, v, v));
            assert_survives_garbage(&mut f);
        }
    }
}
