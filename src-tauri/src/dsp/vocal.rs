//! Mid/side vocal reduction (karaoke) and vocal focus.
//!
//! This only uses stereo position and frequency: it affects whatever is panned to
//! the centre between 150 Hz and 7 kHz, not voices as such. Mono material has no
//! side signal, so reduction just removes that frequency range.

use super::crossover::ThreeBand;
use super::util::{clean, param, sample_rate, time_coeff};
use super::Processor;

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum VocalMode {
    Off,
    Reduce,
    Focus,
}

pub struct Vocal {
    split: ThreeBand,
    mode: VocalMode,
    amount: f32,
    /// Current [mid outer bands, mid voice band, side] gains.
    now: [f32; 3],
    smooth: f32,
}

impl Vocal {
    pub fn new(fs: f32) -> Self {
        let fs = sample_rate(fs);
        Vocal {
            split: ThreeBand::new(fs, 150.0, 7000.0),
            mode: VocalMode::Off,
            amount: 1.0,
            now: [1.0; 3],
            smooth: time_coeff(15.0, fs),
        }
    }

    pub fn set_mode(&mut self, mode: VocalMode) {
        self.mode = mode;
    }

    pub fn set_amount(&mut self, amount: f32) {
        self.amount = param(amount, 0.0, 1.0, 0.0);
    }

    fn targets(&self) -> [f32; 3] {
        let a = self.amount;
        match self.mode {
            VocalMode::Off => [1.0; 3],
            VocalMode::Reduce => [1.0, 1.0 - a, 1.0],
            VocalMode::Focus => [1.0 - 0.5 * a, 1.0 + 0.4 * a, 1.0 - 0.8 * a],
        }
    }
}

impl Processor for Vocal {
    fn process(&mut self, buf: &mut [f32]) {
        let target = self.targets();
        for frame in buf.chunks_exact_mut(2) {
            for (g, t) in self.now.iter_mut().zip(target) {
                *g += self.smooth * (t - *g);
            }
            let (l, r) = (clean(frame[0]), clean(frame[1]));
            // Both mid and side go through the crossover so their phase matches.
            let mid = self.split.split(0, 0.5 * (l + r));
            let side = self.split.split(1, 0.5 * (l - r));
            let m = (mid[0] + mid[2]) * self.now[0] + mid[1] * self.now[1];
            let s = (side[0] + side[1] + side[2]) * self.now[2];
            frame[0] = m + s;
            frame[1] = m - s;
        }
    }

    fn reset(&mut self) {
        self.split.reset();
        self.now = self.targets();
    }
}

#[cfg(test)]
mod tests {
    use super::super::test_util::*;
    use super::*;

    /// Output RMS for a sine of the given per-channel amplitudes.
    fn run(mode: VocalMode, freq: f32, l: f32, r: f32) -> f32 {
        let mut v = Vocal::new(FS);
        v.set_mode(mode);
        v.reset();
        let mut buf = sine(freq, l, r, 9600);
        v.process(&mut buf);
        rms(&buf, 0) / 0.7071
    }

    #[test]
    fn reduce_removes_centre_voice_band_only() {
        assert!(run(VocalMode::Reduce, 1000.0, 1.0, 1.0) < 0.02);
        assert!((run(VocalMode::Reduce, 1000.0, 1.0, -1.0) - 1.0).abs() < 0.02);
        assert!((run(VocalMode::Reduce, 50.0, 1.0, 1.0) - 1.0).abs() < 0.03);
        assert!((run(VocalMode::Off, 1000.0, 1.0, 0.3) - 1.0).abs() < 0.02);
    }

    #[test]
    fn focus_lifts_centre_and_lowers_sides() {
        assert!(run(VocalMode::Focus, 1000.0, 0.5, 0.5) > 0.65);
        assert!(run(VocalMode::Focus, 1000.0, 0.5, -0.5) < 0.12);
    }

    #[test]
    fn survives_garbage() {
        let mut v = Vocal::new(FS);
        v.set_mode(VocalMode::Focus);
        v.set_amount(f32::NAN);
        assert_survives_garbage(&mut v);
    }
}
