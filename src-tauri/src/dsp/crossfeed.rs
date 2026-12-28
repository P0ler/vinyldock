//! Headphone crossfeed: a delayed, low-passed bit of each channel in the other.

use super::util::{clean, db_to_lin, flush, param, pole_coeff, sample_rate, DelayLine};
use super::Processor;

const DELAY_S: f32 = 0.000_3;

pub struct Crossfeed {
    fs: f32,
    lines: [DelayLine; 2],
    low: [f32; 2],
    coeff: f32,
    level: f32,
}

impl Crossfeed {
    pub fn new(fs: f32) -> Self {
        let fs = sample_rate(fs);
        let max = (DELAY_S * fs) as usize + 2;
        let mut c = Crossfeed {
            fs,
            lines: [DelayLine::new(max), DelayLine::new(max)],
            low: [0.0; 2],
            coeff: 0.0,
            level: 0.0,
        };
        c.set_cutoff(700.0);
        c.set_level_db(-6.0);
        c
    }

    pub fn set_cutoff(&mut self, hz: f32) {
        self.coeff = pole_coeff(param(hz, 200.0, 2000.0, 700.0), self.fs);
    }

    /// Level of the fed signal relative to the direct one.
    pub fn set_level_db(&mut self, db: f32) {
        self.level = db_to_lin(param(db, -24.0, -1.0, -6.0));
    }
}

impl Processor for Crossfeed {
    fn process(&mut self, buf: &mut [f32]) {
        let norm = 1.0 / (1.0 + self.level);
        for frame in buf.chunks_exact_mut(2) {
            let input = [clean(frame[0]), clean(frame[1])];
            let mut fed = [0.0; 2];
            for ch in 0..2 {
                self.lines[ch].push(input[ch]);
                let x = self.lines[ch].read(DELAY_S * self.fs);
                self.low[ch] = flush(self.low[ch] + self.coeff * (x - self.low[ch]));
                fed[ch] = self.low[ch] * self.level;
            }
            frame[0] = (input[0] + fed[1]) * norm;
            frame[1] = (input[1] + fed[0]) * norm;
        }
    }

    fn reset(&mut self) {
        self.lines.iter_mut().for_each(|l| l.reset());
        self.low = [0.0; 2];
    }
}

#[cfg(test)]
mod tests {
    use super::super::test_util::*;
    use super::*;

    #[test]
    fn bleeds_lows_more_than_highs() {
        let bleed = |f: f32| {
            let mut c = Crossfeed::new(FS);
            let mut buf = sine(f, 1.0, 0.0, 9600);
            c.process(&mut buf);
            rms(&buf, 1) / rms(&buf, 0)
        };
        assert!(bleed(100.0) > 0.3);
        assert!(bleed(8000.0) < 0.1);
    }

    #[test]
    fn keeps_bass_level_and_survives_garbage() {
        let mut c = Crossfeed::new(FS);
        let mut dc = vec![0.5; 9600];
        c.process(&mut dc);
        assert!((dc[9599] - 0.5).abs() < 1e-3);
        c.set_cutoff(f32::NAN);
        c.set_level_db(100.0);
        assert_survives_garbage(&mut c);
    }
}
