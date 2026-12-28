//! Reads the ring at the output's rate, following the drift between the clocks.
//! Nothing here allocates after construction or waits for a lock.

use super::shared::{Link, RING};
use crate::dsp::util::clean;
use std::f64::consts::PI;
use std::sync::atomic::Ordering::Relaxed;

const PHASES: usize = 256;
/// Filter length when not reducing the rate. Half of it (0.5 ms at 48 kHz) is delay.
const TAPS: usize = 48;
const KAISER_BETA: f64 = 6.0;
const GATE_SECONDS: f32 = 0.005;

/// Largest speed change used to follow drift. 0.5 % is about 9 cents, and it is
/// approached slowly; real devices differ by well under 0.1 %.
pub const MAX_CORRECTION: f64 = 0.005;
// Critically damped loop with a time constant of 10 s: slow enough that the
// uneven arrival of blocks does not become audible as pitch wobble.
const PROPORTIONAL: f64 = 0.2;
const INTEGRAL: f64 = 0.01;
/// Smoothing of the measured fill, in seconds.
const FILL_SECONDS: f64 = 1.0;

/// Windowed-sinc interpolator.
struct Filter {
    taps: usize,
    /// `PHASES + 1` rows of `taps` coefficients.
    table: Box<[f32]>,
    /// The latest `taps` frames, written twice so a window is always contiguous.
    history: Box<[[f32; 2]]>,
    pos: usize,
}

fn bessel_i0(x: f64) -> f64 {
    let (mut sum, mut term) = (1.0, 1.0);
    for k in 1..40 {
        term *= (x / (2.0 * k as f64)).powi(2);
        sum += term;
    }
    sum
}

impl Filter {
    fn new(in_rate: u32, out_rate: u32) -> Self {
        let down = (in_rate as f64 / out_rate as f64).clamp(1.0, 24.0);
        let taps = (TAPS as f64 * down / 2.0).ceil() as usize * 2;
        // Slightly below the lower Nyquist frequency, in cycles per input frame.
        let cutoff = 0.475 / down;
        let half = taps as f64 / 2.0;
        let mut table = Vec::with_capacity((PHASES + 1) * taps);
        for phase in 0..=PHASES {
            let t = phase as f64 / PHASES as f64;
            let row = table.len();
            for i in 0..taps {
                let x = i as f64 - (half - 1.0) - t;
                let a = 2.0 * PI * cutoff * x;
                let sinc = if a.abs() < 1e-9 { 1.0 } else { a.sin() / a };
                let edge = (1.0 - (x / half).powi(2)).max(0.0).sqrt();
                table.push((sinc * bessel_i0(KAISER_BETA * edge)) as f32);
            }
            let sum: f32 = table[row..].iter().sum();
            table[row..].iter_mut().for_each(|c| *c /= sum);
        }
        Filter { taps, table: table.into(), history: vec![[0.0; 2]; taps * 2].into(), pos: 0 }
    }

    fn push(&mut self, frame: [f32; 2]) {
        self.history[self.pos] = frame;
        self.history[self.pos + self.taps] = frame;
        self.pos = (self.pos + 1) % self.taps;
    }

    /// Value `t` (0..1) of a frame after the middle of the window.
    fn at(&self, t: f64) -> [f32; 2] {
        let place = t * PHASES as f64;
        let row = (place as usize).min(PHASES - 1);
        let mix = (place - row as f64) as f32;
        let (a, b) = self.table[row * self.taps..(row + 2) * self.taps].split_at(self.taps);
        let window = &self.history[self.pos..self.pos + self.taps];
        let mut out = [0.0; 2];
        for ((x, a), b) in window.iter().zip(a).zip(b) {
            let c = a + (b - a) * mix;
            out[0] += c * x[0];
            out[1] += c * x[1];
        }
        out
    }
}

pub struct Source {
    filter: Filter,
    in_rate: f64,
    out_rate: f64,
    /// Input frames per output frame before correction.
    ratio: f64,
    step: f64,
    phase: f64,
    /// Frames still to be taken from the ring before the next output.
    pending: u32,

    flowing: bool,
    /// Fading out to skip a backlog.
    skipping: bool,
    gate: f32,
    ramp: f32,
    /// Held while fading out after the ring ran dry.
    last: [f32; 2],

    target: usize,
    fill: f64,
    integral: f64,
}

impl Source {
    pub fn new(in_rate: u32, out_rate: u32) -> Self {
        let ratio = in_rate as f64 / out_rate as f64;
        Source {
            filter: Filter::new(in_rate, out_rate),
            in_rate: in_rate as f64,
            out_rate: out_rate as f64,
            ratio,
            step: ratio,
            phase: 0.0,
            pending: 1,
            flowing: false,
            skipping: false,
            gate: 0.0,
            ramp: 1.0 / (GATE_SECONDS * out_rate as f32),
            last: [0.0; 2],
            target: 0,
            fill: 0.0,
            integral: 0.0,
        }
    }

    /// Call once per device callback, before `fill`ing its `frames`.
    pub fn begin(&mut self, link: &Link, frames: usize, now: u64) {
        let need = (frames as f64 * self.ratio) as usize;
        let block = link.in_block.load(Relaxed) as usize;
        // Whatever was asked for, there must be enough for uneven block arrival.
        let floor = 2 * need + block + self.filter.taps;
        self.target = self.target.max(floor).max(link.latency as usize).min(RING / 4);
        let available = link.available();
        let level = link.level(now);

        if !self.flowing {
            if available > RING / 2 {
                // Frames may have been dropped at the end of this: start afresh.
                link.skip(available);
            } else if self.gate == 0.0 && available >= self.target {
                link.skip(((level - self.target as f64) as usize).min(available));
                self.filter.history.fill([0.0; 2]);
                (self.phase, self.pending) = (0.0, 1);
                self.fill = self.target as f64;
                (self.flowing, self.skipping) = (true, false);
            }
        } else {
            if available > 3 * self.target && !self.skipping {
                // Far behind, for example after the output stalled.
                self.skipping = true;
                link.dropouts.fetch_add(1, Relaxed);
            }
            let dt = frames as f64 / self.out_rate;
            self.fill += (level - self.fill) * dt / (dt + FILL_SECONDS);
            let error = (self.fill - self.target as f64) / self.in_rate;
            let wanted = PROPORTIONAL * error + self.integral;
            let correction = wanted.clamp(-MAX_CORRECTION, MAX_CORRECTION);
            if wanted == correction {
                self.integral += INTEGRAL * error * dt;
            }
            self.step = self.ratio * (1.0 + correction);
            link.drift_ppm.store((correction * 1e6) as i32, Relaxed);
        }
        link.fill.store(self.fill as u32, Relaxed);
        link.flowing.store(self.flowing, Relaxed);
    }

    /// `None` when the ring has run dry.
    fn next(&mut self, link: &Link) -> Option<[f32; 2]> {
        while self.pending > 0 {
            self.filter.push(link.pop()?.map(clean));
            self.pending -= 1;
        }
        let out = self.filter.at(self.phase);
        self.phase += self.step;
        while self.phase >= 1.0 {
            self.phase -= 1.0;
            self.pending += 1;
        }
        Some(out)
    }

    pub fn fill(&mut self, link: &Link, buf: &mut [f32]) {
        for frame in buf.chunks_exact_mut(2) {
            if self.flowing {
                match self.next(link) {
                    Some(x) => self.last = x,
                    None => {
                        self.flowing = false;
                        link.dropouts.fetch_add(1, Relaxed);
                    }
                }
            }
            let up = self.flowing && !self.skipping;
            self.gate = (self.gate + if up { self.ramp } else { -self.ramp }).clamp(0.0, 1.0);
            if self.gate == 0.0 && self.skipping {
                self.flowing = false;
            }
            frame[0] = self.last[0] * self.gate;
            frame[1] = self.last[1] * self.gate;
        }
    }
}
