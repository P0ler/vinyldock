//! Small Schroeder/Freeverb-style reverb: parallel damped combs, series all-passes.

use super::util::{clean, flush, param, sample_rate};
use super::Processor;

/// Delay lengths in samples at 44.1 kHz.
const COMBS: [usize; 4] = [1116, 1188, 1277, 1356];
const ALLPASSES: [usize; 2] = [556, 441];
const SPREAD: usize = 23;

struct Line {
    buf: Vec<f32>,
    pos: usize,
    store: f32,
}

impl Line {
    fn new(len: usize, fs: f32) -> Self {
        let len = ((len as f32 * fs / 44_100.0) as usize).max(1);
        Line { buf: vec![0.0; len], pos: 0, store: 0.0 }
    }

    #[inline]
    fn advance(&mut self, write: f32) {
        self.buf[self.pos] = flush(write);
        self.pos = (self.pos + 1) % self.buf.len();
    }

    #[inline]
    fn comb(&mut self, x: f32, feedback: f32, damp: f32) -> f32 {
        let y = self.buf[self.pos];
        self.store = flush(y + damp * (self.store - y));
        self.advance(x + self.store * feedback);
        y
    }

    #[inline]
    fn allpass(&mut self, x: f32) -> f32 {
        let delayed = self.buf[self.pos];
        self.advance(x + delayed * 0.5);
        delayed - x
    }

    fn reset(&mut self) {
        self.buf.fill(0.0);
        self.store = 0.0;
    }
}

struct Channel {
    combs: [Line; 4],
    allpasses: [Line; 2],
}

pub struct Reverb {
    channels: [Channel; 2],
    feedback: f32,
    damp: f32,
    mix: f32,
}

impl Reverb {
    pub fn new(fs: f32) -> Self {
        let fs = sample_rate(fs);
        let channel = |offset: usize| Channel {
            combs: COMBS.map(|n| Line::new(n + offset, fs)),
            allpasses: ALLPASSES.map(|n| Line::new(n + offset, fs)),
        };
        let mut r = Reverb {
            channels: [channel(0), channel(SPREAD)],
            feedback: 0.0,
            damp: 0.0,
            mix: 0.0,
        };
        r.set_room(0.4);
        r.set_damping(0.5);
        r.set_mix(0.2);
        r
    }

    /// 0 = short tail, 1 = long tail.
    pub fn set_room(&mut self, room: f32) {
        self.feedback = 0.7 + 0.25 * param(room, 0.0, 1.0, 0.4);
    }

    /// How quickly high frequencies fade in the tail.
    pub fn set_damping(&mut self, damping: f32) {
        self.damp = 0.8 * param(damping, 0.0, 1.0, 0.5);
    }

    /// 0 = dry only, 1 = reverb only.
    pub fn set_mix(&mut self, mix: f32) {
        self.mix = param(mix, 0.0, 1.0, 0.2);
    }
}

impl Processor for Reverb {
    fn process(&mut self, buf: &mut [f32]) {
        for frame in buf.chunks_exact_mut(2) {
            let input = [clean(frame[0]), clean(frame[1])];
            let send = (input[0] + input[1]) * 0.1;
            for (ch, c) in self.channels.iter_mut().enumerate() {
                let mut wet = 0.0;
                for line in &mut c.combs {
                    wet += line.comb(send, self.feedback, self.damp);
                }
                for line in &mut c.allpasses {
                    wet = line.allpass(wet);
                }
                frame[ch] = input[ch] + self.mix * (wet - input[ch]);
            }
        }
    }

    fn reset(&mut self) {
        for c in &mut self.channels {
            c.combs.iter_mut().for_each(Line::reset);
            c.allpasses.iter_mut().for_each(Line::reset);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::super::test_util::*;
    use super::*;

    #[test]
    fn impulse_leaves_a_decaying_tail() {
        let mut r = Reverb::new(FS);
        r.set_mix(1.0);
        r.set_room(1.0);
        let mut buf = vec![0.0; 48_000 * 8];
        buf[0] = 1.0;
        buf[1] = 1.0;
        r.process(&mut buf);
        let energy = |from: usize| peak(&buf[from * 96_000..(from + 1) * 96_000]);
        assert!(energy(0) > 0.02);
        assert!(energy(3) < energy(0) * 0.2);
        assert!(peak(&buf) < 2.0);
    }

    #[test]
    fn mix_zero_is_dry_and_garbage_is_safe() {
        let mut r = Reverb::new(FS);
        r.set_mix(0.0);
        let input = sine(300.0, 0.4, 0.2, 256);
        let mut buf = input.clone();
        r.process(&mut buf);
        assert_eq!(buf, input);
        r.set_room(f32::NAN);
        r.set_damping(f32::NAN);
        r.set_mix(f32::NAN);
        assert_survives_garbage(&mut r);
    }
}
