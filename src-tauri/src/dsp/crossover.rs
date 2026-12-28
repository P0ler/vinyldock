//! Three-way Linkwitz-Riley (24 dB/octave) crossover.
//!
//! The bands sum back to an all-pass signal: flat level, shifted phase.

use super::biquad::{Biquad, Coeffs, Kind};
use super::util::{param, sample_rate};

const Q: f32 = std::f32::consts::FRAC_1_SQRT_2;

fn pair(kind: Kind, fs: f32, f: f32) -> [Biquad; 2] {
    [Biquad::new(Coeffs::new(kind, fs, f, Q, 0.0)); 2]
}

#[inline]
fn run(chain: &mut [Biquad; 2], ch: usize, x: f32) -> f32 {
    let y = chain[0].tick(ch, x);
    chain[1].tick(ch, y)
}

pub struct ThreeBand {
    low: [Biquad; 2],
    rest: [Biquad; 2],
    mid: [Biquad; 2],
    high: [Biquad; 2],
    /// Gives the low band the same phase shift as the upper split.
    align: Biquad,
}

impl ThreeBand {
    pub fn new(fs: f32, low_hz: f32, high_hz: f32) -> Self {
        let fs = sample_rate(fs);
        let f1 = param(low_hz, 40.0, 0.2 * fs, 200.0);
        let f2 = param(high_hz, f1 * 1.5, 0.45 * fs, (f1 * 1.5).max(0.3 * fs));
        ThreeBand {
            low: pair(Kind::LowPass, fs, f1),
            rest: pair(Kind::HighPass, fs, f1),
            mid: pair(Kind::LowPass, fs, f2),
            high: pair(Kind::HighPass, fs, f2),
            align: Biquad::new(Coeffs::new(Kind::AllPass, fs, f2, Q, 0.0)),
        }
    }

    /// Returns `[low, mid, high]` for one sample of channel 0 or 1.
    #[inline]
    pub fn split(&mut self, ch: usize, x: f32) -> [f32; 3] {
        let low = run(&mut self.low, ch, x);
        let low = self.align.tick(ch, low);
        let rest = run(&mut self.rest, ch, x);
        [low, run(&mut self.mid, ch, rest), run(&mut self.high, ch, rest)]
    }

    pub fn reset(&mut self) {
        use super::Processor;
        for chain in [&mut self.low, &mut self.rest, &mut self.mid, &mut self.high] {
            chain.iter_mut().for_each(|b| b.reset());
        }
        self.align.reset();
    }
}

#[cfg(test)]
mod tests {
    use super::super::test_util::*;
    use super::*;

    #[test]
    fn bands_sum_flat_and_separate() {
        for f in [50.0, 200.0, 900.0, 4000.0, 12_000.0] {
            let mut x = ThreeBand::new(FS, 200.0, 4000.0);
            let input = sine(f, 1.0, 1.0, 9600);
            let mut sum = input.clone();
            for s in sum.iter_mut().step_by(2) {
                *s = x.split(0, *s).iter().sum();
            }
            assert!((rms(&sum, 0) - 0.7071).abs() < 0.01, "not flat at {f}");
        }
        let mut x = ThreeBand::new(FS, 200.0, 4000.0);
        let mut low = sine(50.0, 1.0, 1.0, 9600);
        for s in low.iter_mut().step_by(2) {
            *s = x.split(0, *s)[1];
        }
        assert!(rms(&low, 0) < 0.02);
    }
}
