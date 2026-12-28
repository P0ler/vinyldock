//! 10-band graphic equaliser with preamp.

use super::biquad::{Biquad, Coeffs, Kind};
use super::util::{clean, db_to_lin, param, sample_rate, time_coeff};
use super::Processor;

pub const BANDS: usize = 10;
pub const FREQS: [f32; BANDS] =
    [31.25, 62.5, 125.0, 250.0, 500.0, 1000.0, 2000.0, 4000.0, 8000.0, 16000.0];
/// About one octave of bandwidth per band.
const Q: f32 = 1.41;
pub const MAX_BAND_DB: f32 = 15.0;
pub const MAX_PREAMP_DB: f32 = 24.0;

pub struct Equalizer {
    fs: f32,
    gains: [f32; BANDS],
    bands: [Biquad; BANDS],
    preamp: f32,
    preamp_now: f32,
    smooth: f32,
}

impl Equalizer {
    pub fn new(fs: f32) -> Self {
        let fs = sample_rate(fs);
        Equalizer {
            fs,
            gains: [0.0; BANDS],
            bands: [Biquad::new(Coeffs::IDENTITY); BANDS],
            preamp: 1.0,
            preamp_now: 1.0,
            smooth: time_coeff(10.0, fs),
        }
    }

    /// Out-of-range `band` is ignored.
    pub fn set_band(&mut self, band: usize, gain_db: f32) {
        if band >= BANDS {
            return;
        }
        let gain = param(gain_db, -MAX_BAND_DB, MAX_BAND_DB, 0.0);
        self.gains[band] = gain;
        // Bands too close to Nyquist and flat bands are passed through.
        self.bands[band].coeffs = if gain == 0.0 || FREQS[band] > 0.45 * self.fs {
            Coeffs::IDENTITY
        } else {
            Coeffs::new(Kind::Peaking, self.fs, FREQS[band], Q, gain)
        };
    }

    pub fn set_gains(&mut self, gains_db: &[f32; BANDS]) {
        for (i, &g) in gains_db.iter().enumerate() {
            self.set_band(i, g);
        }
    }

    pub fn gains(&self) -> [f32; BANDS] {
        self.gains
    }

    pub fn set_preamp(&mut self, db: f32) {
        self.preamp = db_to_lin(param(db, -MAX_PREAMP_DB, MAX_PREAMP_DB, 0.0));
    }

    /// Combined linear magnitude at `freq`, preamp included.
    pub fn response(&self, freq: f32) -> f32 {
        self.bands.iter().fold(self.preamp, |m, b| m * b.coeffs.magnitude(self.fs, freq))
    }
}

impl Processor for Equalizer {
    fn process(&mut self, buf: &mut [f32]) {
        for frame in buf.chunks_exact_mut(2) {
            self.preamp_now += self.smooth * (self.preamp - self.preamp_now);
            for (ch, x) in frame.iter_mut().enumerate() {
                let mut y = clean(*x) * self.preamp_now;
                for band in &mut self.bands {
                    y = band.tick(ch, y);
                }
                *x = y;
            }
        }
    }

    fn reset(&mut self) {
        self.bands.iter_mut().for_each(|b| b.reset());
        self.preamp_now = self.preamp;
    }
}

#[cfg(test)]
mod tests {
    use super::super::test_util::*;
    use super::*;

    #[test]
    fn flat_is_transparent() {
        let mut eq = Equalizer::new(FS);
        let input = sine(700.0, 0.5, -0.3, 512);
        let mut buf = input.clone();
        eq.process(&mut buf);
        assert_eq!(buf, input);
    }

    #[test]
    fn band_and_preamp_change_level() {
        let mut eq = Equalizer::new(FS);
        eq.set_band(5, 6.0);
        eq.set_preamp(-6.0);
        eq.reset();
        let mut buf = sine(1000.0, 0.5, 0.5, 9600);
        eq.process(&mut buf);
        assert!((rms(&buf, 0) - 0.3536).abs() < 0.01);
        assert!((eq.response(1000.0) - 1.0).abs() < 0.01);
    }

    #[test]
    fn clamps_bad_values() {
        let mut eq = Equalizer::new(FS);
        eq.set_band(0, 1000.0);
        eq.set_band(1, f32::NAN);
        eq.set_band(99, 3.0);
        eq.set_preamp(f32::NAN);
        assert_eq!(eq.gains()[0], MAX_BAND_DB);
        assert_eq!(eq.gains()[1], 0.0);
        eq.set_gains(&[15.0; BANDS]);
        assert_survives_garbage(&mut eq);
        assert_survives_garbage(&mut Equalizer::new(8000.0));
    }
}
