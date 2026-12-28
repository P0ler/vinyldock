//! Lookahead peak limiter, stereo linked.
//!
//! The wanted gain of each frame is held by a sliding minimum over the lookahead
//! window and then averaged over the same length, so the gain ramps down before a
//! peak arrives and never exceeds what that peak needs. Peaks are sample peaks,
//! not true (inter-sample) peaks.

use super::util::{clean, db_to_lin, param, sample_rate, time_coeff};
use super::Processor;

/// Minimum of the last `window` values, in fixed memory.
struct SlidingMin {
    ring: Vec<(u64, f32)>,
    head: usize,
    len: usize,
    time: u64,
}

impl SlidingMin {
    fn new(window: usize) -> Self {
        SlidingMin { ring: vec![(0, 1.0); window], head: 0, len: 0, time: 0 }
    }

    fn push(&mut self, value: f32) -> f32 {
        let window = self.ring.len();
        if self.len > 0 && self.ring[self.head].0 + window as u64 <= self.time {
            self.head = (self.head + 1) % window;
            self.len -= 1;
        }
        while self.len > 0 && self.ring[(self.head + self.len - 1) % window].1 >= value {
            self.len -= 1;
        }
        self.ring[(self.head + self.len) % window] = (self.time, value);
        self.len += 1;
        self.time += 1;
        self.ring[self.head].1
    }
}

pub struct Limiter {
    fs: f32,
    ceiling: f32,
    release: f32,
    delay: Vec<[f32; 2]>,
    pos: usize,
    min: SlidingMin,
    held: f32,
    avg: Vec<f32>,
    avg_pos: usize,
    avg_sum: f64,
}

impl Limiter {
    /// `lookahead_ms` (0.5 to 20) is also the added latency; it is fixed.
    pub fn new(fs: f32, lookahead_ms: f32) -> Self {
        let fs = sample_rate(fs);
        let ahead = (param(lookahead_ms, 0.5, 20.0, 5.0) * 0.001 * fs) as usize;
        let window = ahead + 1;
        let mut l = Limiter {
            fs,
            ceiling: 1.0,
            release: 0.0,
            delay: vec![[0.0; 2]; ahead],
            pos: 0,
            min: SlidingMin::new(window),
            held: 1.0,
            avg: vec![1.0; window],
            avg_pos: 0,
            avg_sum: window as f64,
        };
        l.set_ceiling(-0.3);
        l.set_release(80.0);
        l
    }

    pub fn set_ceiling(&mut self, db: f32) {
        self.ceiling = db_to_lin(param(db, -24.0, 0.0, -0.3));
    }

    pub fn set_release(&mut self, ms: f32) {
        self.release = time_coeff(param(ms, 5.0, 1000.0, 80.0), self.fs);
    }

    pub fn latency_frames(&self) -> usize {
        self.delay.len()
    }
}

impl Processor for Limiter {
    fn process(&mut self, buf: &mut [f32]) {
        for frame in buf.chunks_exact_mut(2) {
            let input = [clean(frame[0]), clean(frame[1])];
            let peak = input[0].abs().max(input[1].abs());
            let wanted = if peak > self.ceiling { self.ceiling / peak } else { 1.0 };
            let low = self.min.push(wanted);
            // Instant attack here; the average below makes it a ramp.
            self.held = low.min(self.held + self.release * (1.0 - self.held));
            self.avg_sum += self.held as f64 - self.avg[self.avg_pos] as f64;
            self.avg[self.avg_pos] = self.held;
            self.avg_pos = (self.avg_pos + 1) % self.avg.len();
            let gain = (self.avg_sum / self.avg.len() as f64) as f32;

            let out = std::mem::replace(&mut self.delay[self.pos], input);
            self.pos = (self.pos + 1) % self.delay.len();
            // The clamp only catches rounding error.
            frame[0] = (out[0] * gain).clamp(-self.ceiling, self.ceiling);
            frame[1] = (out[1] * gain).clamp(-self.ceiling, self.ceiling);
        }
    }

    fn reset(&mut self) {
        self.delay.fill([0.0; 2]);
        self.pos = 0;
        self.min.len = 0;
        self.held = 1.0;
        self.avg.fill(1.0);
        self.avg_sum = self.avg.len() as f64;
    }
}

#[cfg(test)]
mod tests {
    use super::super::test_util::*;
    use super::*;

    #[test]
    fn sliding_min_matches_brute_force() {
        let mut rng = super::super::util::Rng::new(3);
        let mut m = SlidingMin::new(7);
        let mut seen = Vec::new();
        for _ in 0..2000 {
            let v = rng.unit();
            seen.push(v);
            let want = seen.iter().rev().take(7).fold(f32::MAX, |a, &b| a.min(b));
            assert_eq!(m.push(v), want);
        }
    }

    #[test]
    fn quiet_audio_is_only_delayed() {
        let mut l = Limiter::new(FS, 5.0);
        let d = l.latency_frames() * 2;
        let input = sine(440.0, 0.5, 0.5, 2000);
        let mut buf = input.clone();
        l.process(&mut buf);
        for i in d..buf.len() {
            assert!((buf[i] - input[i - d]).abs() < 1e-6);
        }
    }

    #[test]
    fn loud_audio_is_held_under_the_ceiling_without_clipping_shape() {
        let mut l = Limiter::new(FS, 5.0);
        l.set_ceiling(-6.0);
        let ceiling = db_to_lin(-6.0);
        let mut buf = sine(100.0, 4.0, 1.0, 24_000);
        l.process(&mut buf);
        assert!(peak(&buf) <= ceiling + 1e-6);
        // A clipped sine would have RMS near the ceiling; a limited one near 0.707 of it.
        assert!((rms(&buf, 0) / ceiling - 0.707).abs() < 0.03);
        // Linked: both channels get the same gain.
        assert!((rms(&buf, 0) / rms(&buf, 1) - 4.0).abs() < 0.01);
    }

    #[test]
    fn gain_is_already_down_when_a_peak_arrives() {
        let mut l = Limiter::new(FS, 2.0);
        l.set_ceiling(0.0);
        let mut buf = vec![0.5; 2000];
        buf[1000] = 2.0;
        l.process(&mut buf);
        let at = 1000 + l.latency_frames() * 2;
        assert!((buf[at] - 1.0).abs() < 1e-3);
        assert!(buf[at + 1] < 0.26 && buf[at - 2] < 0.3);
    }

    #[test]
    fn survives_garbage() {
        let mut l = Limiter::new(f32::NAN, f32::NAN);
        l.set_ceiling(f32::NAN);
        l.set_release(-5.0);
        assert_survives_garbage(&mut l);
        l.reset();
        assert_survives_garbage(&mut l);
    }
}
