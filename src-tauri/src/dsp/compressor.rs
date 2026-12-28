//! Simple three-band compressor (feed-forward peak detector, hard knee).

use super::crossover::ThreeBand;
use super::util::{clean, db_to_lin, flush, param, sample_rate, time_coeff};
use super::Processor;

#[derive(Clone, Copy)]
struct Band {
    threshold_db: f32,
    ratio: f32,
    makeup: f32,
    envelope: f32,
}

impl Band {
    #[inline]
    fn gain(&mut self, peak: f32, attack: f32, release: f32) -> f32 {
        let a = if peak > self.envelope { attack } else { release };
        self.envelope = flush(self.envelope + a * (peak - self.envelope));
        let over = 20.0 * self.envelope.max(1e-9).log10() - self.threshold_db;
        if over > 0.0 {
            db_to_lin(over * (1.0 / self.ratio - 1.0)) * self.makeup
        } else {
            self.makeup
        }
    }
}

pub struct Compressor {
    fs: f32,
    split: ThreeBand,
    bands: [Band; 3],
    attack: f32,
    release: f32,
}

impl Compressor {
    /// Splits at 200 Hz and 3 kHz, with gentle mastering-style settings.
    pub fn new(fs: f32) -> Self {
        let fs = sample_rate(fs);
        let band = Band { threshold_db: -18.0, ratio: 2.0, makeup: 1.0, envelope: 0.0 };
        let mut c = Compressor {
            fs,
            split: ThreeBand::new(fs, 200.0, 3000.0),
            bands: [band; 3],
            attack: 0.0,
            release: 0.0,
        };
        c.set_times(10.0, 150.0);
        c
    }

    /// `band` is 0 (low), 1 (mid) or 2 (high); others are ignored.
    pub fn set_band(&mut self, band: usize, threshold_db: f32, ratio: f32, makeup_db: f32) {
        if let Some(b) = self.bands.get_mut(band) {
            b.threshold_db = param(threshold_db, -60.0, 0.0, -18.0);
            b.ratio = param(ratio, 1.0, 20.0, 2.0);
            b.makeup = db_to_lin(param(makeup_db, -12.0, 18.0, 0.0));
        }
    }

    pub fn set_times(&mut self, attack_ms: f32, release_ms: f32) {
        self.attack = time_coeff(param(attack_ms, 0.1, 200.0, 10.0), self.fs);
        self.release = time_coeff(param(release_ms, 10.0, 2000.0, 150.0), self.fs);
    }
}

impl Processor for Compressor {
    fn process(&mut self, buf: &mut [f32]) {
        for frame in buf.chunks_exact_mut(2) {
            let l = self.split.split(0, clean(frame[0]));
            let r = self.split.split(1, clean(frame[1]));
            let mut out = [0.0f32; 2];
            for (i, band) in self.bands.iter_mut().enumerate() {
                let g = band.gain(l[i].abs().max(r[i].abs()), self.attack, self.release);
                out[0] += l[i] * g;
                out[1] += r[i] * g;
            }
            frame.copy_from_slice(&out);
        }
    }

    fn reset(&mut self) {
        self.split.reset();
        self.bands.iter_mut().for_each(|b| b.envelope = 0.0);
    }
}

#[cfg(test)]
mod tests {
    use super::super::test_util::*;
    use super::*;

    fn level(c: &mut Compressor, amp: f32) -> f32 {
        c.reset();
        let mut buf = sine(1000.0, amp, amp, 24_000);
        c.process(&mut buf);
        rms(&buf, 0) * std::f32::consts::SQRT_2
    }

    #[test]
    fn compresses_loud_and_leaves_quiet() {
        let mut c = Compressor::new(FS);
        c.set_band(1, -20.0, 4.0, 0.0);
        c.set_times(1.0, 500.0);
        assert!((level(&mut c, 0.05) - 0.05).abs() < 0.002);
        // 0 dB in, 20 dB over at 4:1 gives about -15 dB out.
        let out_db = 20.0 * level(&mut c, 1.0).log10();
        assert!((out_db + 15.0).abs() < 1.0, "{out_db}");
    }

    #[test]
    fn survives_garbage() {
        let mut c = Compressor::new(f32::NAN);
        c.set_band(0, f32::NAN, f32::NAN, f32::NAN);
        c.set_band(7, 0.0, 1.0, 0.0);
        c.set_times(f32::NAN, f32::NAN);
        assert_survives_garbage(&mut c);
    }
}
