//! FFT spectrum analyser giving 28 log-spaced bands for the display.

use super::util::{clean, sample_rate};

pub const BANDS: usize = 28;
const SIZE: usize = 4096;
const LOW_HZ: f32 = 30.0;
const HIGH_HZ: f32 = 16_000.0;

/// In-place radix-2 FFT. `twiddles[k]` is e^(-2*pi*i*k/n) for k < n/2.
fn fft(re: &mut [f32], im: &mut [f32], twiddles: &[(f32, f32)]) {
    let n = re.len();
    let shift = usize::BITS - n.trailing_zeros();
    for i in 0..n {
        let j = i.reverse_bits() >> shift;
        if j > i {
            re.swap(i, j);
            im.swap(i, j);
        }
    }
    let mut len = 2;
    while len <= n {
        for start in (0..n).step_by(len) {
            for k in 0..len / 2 {
                let (wr, wi) = twiddles[k * (n / len)];
                let (a, b) = (start + k, start + k + len / 2);
                let tr = re[b] * wr - im[b] * wi;
                let ti = re[b] * wi + im[b] * wr;
                re[b] = re[a] - tr;
                im[b] = im[a] - ti;
                re[a] += tr;
                im[a] += ti;
            }
        }
        len *= 2;
    }
}

pub struct Spectrum {
    history: Vec<f32>,
    pos: usize,
    window: Vec<f32>,
    twiddles: Vec<(f32, f32)>,
    re: Vec<f32>,
    im: Vec<f32>,
    /// Band edges in FFT bins.
    edges: [f32; BANDS + 1],
}

impl Spectrum {
    pub fn new(fs: f32) -> Self {
        let fs = sample_rate(fs);
        let tau = std::f32::consts::TAU;
        let high = HIGH_HZ.min(0.45 * fs);
        let mut edges = [0.0; BANDS + 1];
        for (i, e) in edges.iter_mut().enumerate() {
            let hz = LOW_HZ * (high / LOW_HZ).powf(i as f32 / BANDS as f32);
            *e = hz * SIZE as f32 / fs;
        }
        Spectrum {
            history: vec![0.0; SIZE],
            pos: 0,
            window: (0..SIZE).map(|n| 0.5 - 0.5 * (tau * n as f32 / SIZE as f32).cos()).collect(),
            twiddles: (0..SIZE / 2)
                .map(|k| {
                    let (s, c) = (-tau * k as f32 / SIZE as f32).sin_cos();
                    (c, s)
                })
                .collect(),
            re: vec![0.0; SIZE],
            im: vec![0.0; SIZE],
            edges,
        }
    }

    /// Feeds interleaved stereo; only reads the buffer.
    pub fn push(&mut self, buf: &[f32]) {
        for frame in buf.chunks_exact(2) {
            self.history[self.pos] = 0.5 * (clean(frame[0]) + clean(frame[1]));
            self.pos = (self.pos + 1) % SIZE;
        }
    }

    /// Peak amplitude per band over the latest 4096 frames; a full-scale sine
    /// reads about 1.0.
    pub fn bands(&mut self) -> [f32; BANDS] {
        for n in 0..SIZE {
            self.re[n] = self.history[(self.pos + n) % SIZE] * self.window[n];
            self.im[n] = 0.0;
        }
        fft(&mut self.re, &mut self.im, &self.twiddles);
        // A Hann-windowed sine of amplitude A peaks at A * SIZE / 4.
        let mag = |k: usize| self.re[k].hypot(self.im[k]) * 4.0 / SIZE as f32;
        let mut out = [0.0; BANDS];
        for (i, band) in out.iter_mut().enumerate() {
            let (lo, hi) = (self.edges[i], self.edges[i + 1]);
            let (first, end) = (lo.ceil() as usize, (hi.ceil() as usize).min(SIZE / 2));
            *band = if first < end {
                (first..end).map(mag).fold(0.0, f32::max)
            } else {
                // Narrower than one bin: interpolate at the band centre.
                let c = 0.5 * (lo + hi);
                let k = (c as usize).min(SIZE / 2 - 1);
                mag(k) + (mag(k + 1) - mag(k)) * (c - k as f32)
            };
        }
        out
    }

    pub fn reset(&mut self) {
        self.history.fill(0.0);
        self.pos = 0;
    }
}

/// Maps an amplitude to 0..1 for drawing (-70 dB to 0 dB).
pub fn to_display(amplitude: f32) -> f32 {
    let db = 20.0 * amplitude.max(1e-9).log10();
    ((db + 70.0) / 70.0).clamp(0.0, 1.0)
}

#[cfg(test)]
mod tests {
    use super::super::test_util::*;
    use super::*;

    #[test]
    fn fft_of_impulse_is_flat() {
        let s = Spectrum::new(FS);
        let mut re = vec![0.0; SIZE];
        let mut im = vec![0.0; SIZE];
        re[1] = 1.0;
        fft(&mut re, &mut im, &s.twiddles);
        for k in 0..SIZE {
            assert!((re[k].hypot(im[k]) - 1.0).abs() < 1e-3);
        }
    }

    #[test]
    fn sine_lands_in_its_band() {
        let mut s = Spectrum::new(FS);
        for freq in [50.0, 440.0, 1000.0, 10_000.0] {
            s.push(&sine(freq, 1.0, 1.0, SIZE));
            let b = s.bands();
            let top = (0..BANDS).max_by(|&a, &c| b[a].total_cmp(&b[c])).unwrap();
            let want = ((freq / 30.0f32).ln() / (16_000.0f32 / 30.0).ln() * BANDS as f32) as usize;
            assert!(top.abs_diff(want) <= 1, "{freq}: band {top}, want {want}");
            assert!((0.8..1.05).contains(&b[top]), "{freq}: {}", b[top]);
        }
    }

    #[test]
    fn silence_garbage_and_display_range() {
        let mut s = Spectrum::new(f32::NAN);
        assert!(s.bands().iter().all(|&x| x == 0.0));
        s.push(&[f32::NAN, f32::INFINITY, 1.0]);
        assert!(s.bands().iter().all(|x| x.is_finite()));
        assert_eq!(to_display(1.0), 1.0);
        assert_eq!(to_display(0.0), 0.0);
        assert_eq!(to_display(f32::NAN), 0.0);
    }
}
