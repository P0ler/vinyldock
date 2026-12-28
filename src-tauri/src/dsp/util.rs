//! Small helpers shared by the processors.

pub const MIN_RATE: f32 = 8_000.0;
pub const MAX_RATE: f32 = 384_000.0;

/// Clamps `v` to `lo..=hi`; NaN and infinities give `default`.
pub fn param(v: f32, lo: f32, hi: f32, default: f32) -> f32 {
    if v.is_finite() {
        v.clamp(lo, hi)
    } else {
        default
    }
}

pub fn sample_rate(fs: f32) -> f32 {
    param(fs, MIN_RATE, MAX_RATE, 48_000.0)
}

/// Makes an input sample safe: non-finite becomes silence, huge values are capped.
#[inline]
pub fn clean(x: f32) -> f32 {
    if x.is_finite() {
        x.clamp(-16.0, 16.0)
    } else {
        0.0
    }
}

pub fn db_to_lin(db: f32) -> f32 {
    10f32.powf(db / 20.0)
}

/// Flushes values small enough to become denormals in a feedback loop.
#[inline]
pub fn flush(x: f32) -> f32 {
    if x.abs() < 1e-20 {
        0.0
    } else {
        x
    }
}

/// Coefficient `a` for `y += a * (x - y)` with the given time constant.
pub fn time_coeff(ms: f32, fs: f32) -> f32 {
    1.0 - (-1.0 / (ms.max(0.001) * 0.001 * fs)).exp()
}

/// Coefficient `a` for a one-pole low-pass at `hz`.
pub fn pole_coeff(hz: f32, fs: f32) -> f32 {
    1.0 - (-std::f32::consts::TAU * hz.min(0.45 * fs) / fs).exp()
}

/// Xorshift random generator; fast and allocation free, not for security.
#[derive(Clone)]
pub struct Rng(u32);

impl Rng {
    pub fn new(seed: u32) -> Self {
        Rng(seed.wrapping_mul(0x9E37_79B9) | 1)
    }

    fn next(&mut self) -> u32 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 17;
        self.0 ^= self.0 << 5;
        self.0
    }

    /// Uniform in 0..1.
    pub fn unit(&mut self) -> f32 {
        (self.next() >> 8) as f32 / 16_777_216.0
    }

    /// Uniform in -1..1.
    pub fn bipolar(&mut self) -> f32 {
        self.unit() * 2.0 - 1.0
    }
}

/// Fixed-size delay line with linear-interpolated reads.
pub struct DelayLine {
    buf: Vec<f32>,
    pos: usize,
}

impl DelayLine {
    pub fn new(max_delay: usize) -> Self {
        DelayLine { buf: vec![0.0; max_delay + 2], pos: 0 }
    }

    #[inline]
    pub fn push(&mut self, x: f32) {
        self.pos = (self.pos + 1) % self.buf.len();
        self.buf[self.pos] = x;
    }

    /// Sample pushed `delay` samples ago (0 = the latest).
    #[inline]
    pub fn read(&self, delay: f32) -> f32 {
        let len = self.buf.len();
        let d = delay.clamp(0.0, (len - 2) as f32);
        let i = d as usize;
        let frac = d - i as f32;
        let a = self.buf[(self.pos + len - i) % len];
        let b = self.buf[(self.pos + len - i - 1) % len];
        a + (b - a) * frac
    }

    pub fn reset(&mut self) {
        self.buf.fill(0.0);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn params_and_samples_are_made_safe() {
        assert_eq!(param(f32::NAN, 0.0, 1.0, 0.5), 0.5);
        assert_eq!(param(9.0, 0.0, 1.0, 0.5), 1.0);
        assert_eq!(clean(f32::INFINITY), 0.0);
        assert_eq!(clean(100.0), 16.0);
        assert_eq!(sample_rate(0.0), MIN_RATE);
    }

    #[test]
    fn delay_line_interpolates() {
        let mut d = DelayLine::new(4);
        for x in [1.0, 2.0, 3.0] {
            d.push(x);
        }
        assert_eq!(d.read(0.0), 3.0);
        assert_eq!(d.read(1.5), 1.5);
    }

    #[test]
    fn rng_stays_in_range() {
        let mut r = Rng::new(0);
        for _ in 0..10_000 {
            let u = r.unit();
            assert!((0.0..1.0).contains(&u));
        }
    }
}
