//! State shared between the commands, the engine thread and the audio callbacks.

use super::devices::Device;
use super::settings::{Settings, WORDS};
use std::sync::atomic::Ordering::{Acquire, Relaxed, Release};
use std::sync::atomic::{fence, AtomicBool, AtomicI32, AtomicU32, AtomicU64};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::Instant;

/// Ring capacity in stereo frames (0.68 s at 192 kHz, 2.7 s at 48 kHz).
pub const RING: usize = 1 << 17;
/// Output frames kept for the spectrum display.
pub const TAP: usize = 4096;

pub fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

fn pack(f: [f32; 2]) -> u64 {
    f[0].to_bits() as u64 | (f[1].to_bits() as u64) << 32
}

fn unpack(v: u64) -> [f32; 2] {
    [f32::from_bits(v as u32), f32::from_bits((v >> 32) as u32)]
}

/// What is running. The audio callbacks never touch this.
#[derive(Default)]
pub struct Info {
    pub link: Option<Arc<Link>>,
    pub source: Option<Device>,
    pub output: Option<Device>,
    pub error: Option<String>,
}

/// Settings the output callback can read without a lock (a sequence lock whose
/// reader gives up instead of waiting). They outlive a stop and restart.
pub struct Params {
    settings: Mutex<Settings>,
    /// Odd while the words are being written.
    seq: AtomicU32,
    words: [AtomicU32; WORDS],
}

impl Params {
    pub fn new() -> Self {
        let settings = Settings::default();
        Params {
            settings: Mutex::new(settings),
            seq: AtomicU32::new(0),
            words: settings.to_words().map(|w| AtomicU32::new(w.to_bits())),
        }
    }

    pub fn get(&self) -> Settings {
        *lock(&self.settings)
    }

    pub fn set(&self, new: Settings) {
        let mut current = lock(&self.settings);
        *current = new.sanitized();
        let seq = self.seq.load(Relaxed);
        self.seq.store(seq.wrapping_add(1), Relaxed);
        fence(Release);
        for (to, from) in self.words.iter().zip(current.to_words()) {
            to.store(from.to_bits(), Relaxed);
        }
        self.seq.store(seq.wrapping_add(2), Release);
    }

    /// Current version and settings, for use outside the callbacks.
    pub fn snapshot(&self) -> (u32, Settings) {
        let current = lock(&self.settings);
        (self.seq.load(Relaxed), *current)
    }

    /// Settings newer than `seen`. `None` if unchanged or being written right now.
    pub fn newer(&self, seen: u32) -> Option<(u32, Settings)> {
        let before = self.seq.load(Acquire);
        if before == seen || before % 2 == 1 {
            return None;
        }
        let mut words = [0.0; WORDS];
        for (to, from) in words.iter_mut().zip(&self.words) {
            *to = f32::from_bits(from.load(Relaxed));
        }
        fence(Acquire);
        (self.seq.load(Relaxed) == before).then(|| (before, Settings::from_words(&words)))
    }
}

/// Joins one capture stream to one output stream. Made anew for every start.
pub struct Link {
    pub in_rate: u32,
    pub out_rate: u32,
    /// Wanted delay in the ring, in capture frames.
    pub latency: u32,

    // Single producer (capture callback), single consumer (output callback) ring.
    ring: Box<[AtomicU64]>,
    write: AtomicU64,
    read: AtomicU64,
    /// Largest capture callback so far, in frames.
    pub in_block: AtomicU32,
    /// When the capture callback last ran, on `clock`.
    pushed_at: AtomicU64,
    clock: Instant,

    // Written by the output callback.
    pub flowing: AtomicBool,
    pub fill: AtomicU32,
    pub drift_ppm: AtomicI32,
    pub dropouts: AtomicU32,
    tap: Box<[AtomicU64]>,
    tap_pos: AtomicU64,

    /// Set by the streams' error callbacks when they cannot go on.
    pub source_lost: AtomicBool,
    pub output_lost: AtomicBool,
}

impl Link {
    pub fn new(in_rate: u32, out_rate: u32, latency_ms: f32) -> Self {
        let zeros = |n: usize| (0..n).map(|_| AtomicU64::new(0)).collect::<Box<[_]>>();
        Link {
            in_rate,
            out_rate,
            latency: (latency_ms * 0.001 * in_rate as f32) as u32,
            ring: zeros(RING),
            write: AtomicU64::new(0),
            read: AtomicU64::new(0),
            in_block: AtomicU32::new(0),
            pushed_at: AtomicU64::new(0),
            clock: Instant::now(),
            flowing: AtomicBool::new(false),
            fill: AtomicU32::new(0),
            drift_ppm: AtomicI32::new(0),
            dropouts: AtomicU32::new(0),
            tap: zeros(TAP),
            tap_pos: AtomicU64::new(0),
            source_lost: AtomicBool::new(false),
            output_lost: AtomicBool::new(false),
        }
    }

    /// Nanoseconds since this link was made, for `push` and `level`.
    pub fn now(&self) -> u64 {
        self.clock.elapsed().as_nanos() as u64
    }

    /// Capture callback only. Frames that do not fit are dropped; the output side
    /// notices the full ring and skips ahead.
    pub fn push(&self, frames: impl ExactSizeIterator<Item = [f32; 2]>, now: u64) {
        self.in_block.fetch_max(frames.len() as u32, Relaxed);
        let w = self.write.load(Relaxed);
        let room = RING - (w - self.read.load(Acquire)) as usize;
        let mut count = 0;
        for frame in frames.take(room) {
            self.ring[(w + count) as usize % RING].store(pack(frame), Relaxed);
            count += 1;
        }
        self.pushed_at.store(now, Relaxed);
        self.write.store(w + count, Release);
    }

    /// Output callback only.
    pub fn available(&self) -> usize {
        (self.write.load(Acquire) - self.read.load(Relaxed)) as usize
    }

    /// Output callback only. The fill as if capture arrived frame by frame. Counting
    /// whole blocks would add a slow wobble as the two devices' blocks slide past
    /// each other.
    pub fn level(&self, now: u64) -> f64 {
        let available = self.available() as f64;
        // A push in between makes this at most one block off, which is averaged out.
        let seconds = now.saturating_sub(self.pushed_at.load(Relaxed)) as f64 * 1e-9;
        let block = self.in_block.load(Relaxed) as f64;
        available + (seconds * self.in_rate as f64).min(block)
    }

    /// Output callback only.
    #[inline]
    pub fn pop(&self) -> Option<[f32; 2]> {
        let r = self.read.load(Relaxed);
        if r >= self.write.load(Acquire) {
            return None;
        }
        let frame = unpack(self.ring[r as usize % RING].load(Relaxed));
        self.read.store(r + 1, Release);
        Some(frame)
    }

    /// Output callback only. `count` must not exceed `available`.
    pub fn skip(&self, count: usize) {
        self.read.store(self.read.load(Relaxed) + count as u64, Release);
    }

    /// Output callback only.
    pub fn write_tap(&self, buf: &[f32]) {
        let mut pos = self.tap_pos.load(Relaxed);
        for f in buf.chunks_exact(2) {
            self.tap[pos as usize % TAP].store(pack([f[0], f[1]]), Relaxed);
            pos += 1;
        }
        self.tap_pos.store(pos, Release);
    }

    /// Copies the latest `TAP` frames, oldest first. Tearing only affects the display.
    pub fn read_tap(&self, out: &mut [f32]) {
        let pos = self.tap_pos.load(Acquire) as usize;
        for (n, f) in out.chunks_exact_mut(2).enumerate() {
            f.copy_from_slice(&unpack(self.tap[(pos + n) % TAP].load(Relaxed)));
        }
    }
}
