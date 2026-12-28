//! State shared between the commands, the engine thread and the audio callback.

use super::settings::Settings;
use std::path::PathBuf;
use std::sync::atomic::Ordering::{Acquire, Relaxed, Release};
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64};
use std::sync::{Mutex, MutexGuard};

/// Ring capacity in stereo frames (0.68 s at 192 kHz, 3 s at 44.1 kHz).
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

/// What the engine has loaded. The audio callback never touches this.
#[derive(Default)]
pub struct Info {
    pub queue: Vec<PathBuf>,
    pub index: Option<usize>,
    pub duration: Option<f64>,
    /// Sample rate of the loaded file; `None` when nothing is loaded.
    pub rate: Option<u32>,
    pub epoch: u64,
    pub start_seconds: f64,
    pub error: Option<String>,
}

/// A continuous run of audio in the ring, starting at a load or a seek.
#[derive(Clone, Copy)]
pub struct Segment {
    pub epoch: u64,
    pub rate: u32,
    /// Ring index of its first frame.
    pub start: u64,
    /// Position of that frame in the file.
    pub position: u64,
}

pub struct Shared {
    pub playing: AtomicBool,
    pub settings: Mutex<Settings>,
    /// Bumped after every change to `settings`.
    pub version: AtomicU32,
    pub info: Mutex<Info>,

    // Single producer (engine), single consumer (callback) ring.
    ring: Box<[AtomicU64]>,
    pub write: AtomicU64,
    pub read: AtomicU64,
    seg_epoch: AtomicU64,
    seg_rate: AtomicU32,
    seg_start: AtomicU64,
    seg_position: AtomicU64,

    // Written by the callback.
    pub played_epoch: AtomicU64,
    pub played_frames: AtomicU64,
    tap: Box<[AtomicU64]>,
    tap_pos: AtomicU64,

    pub output_rate: AtomicU32,
    /// Set by the stream's error callback when it must be rebuilt.
    pub device_lost: AtomicBool,
}

impl Shared {
    pub fn new() -> Self {
        let zeros = |n: usize| (0..n).map(|_| AtomicU64::new(0)).collect::<Box<[_]>>();
        Shared {
            playing: AtomicBool::new(false),
            settings: Mutex::new(Settings::default()),
            version: AtomicU32::new(1),
            info: Mutex::new(Default::default()),
            ring: zeros(RING),
            write: AtomicU64::new(0),
            read: AtomicU64::new(0),
            seg_epoch: AtomicU64::new(0),
            seg_rate: AtomicU32::new(48_000),
            seg_start: AtomicU64::new(0),
            seg_position: AtomicU64::new(0),
            played_epoch: AtomicU64::new(0),
            played_frames: AtomicU64::new(0),
            tap: zeros(TAP),
            tap_pos: AtomicU64::new(0),
            output_rate: AtomicU32::new(0),
            device_lost: AtomicBool::new(false),
        }
    }

    pub fn change(&self, edit: impl FnOnce(&mut Settings)) {
        edit(&mut lock(&self.settings));
        self.version.fetch_add(1, Release);
    }

    /// Engine only. Discards everything queued and starts a new segment.
    pub fn begin_segment(&self, epoch: u64, rate: u32, position: u64) {
        self.seg_rate.store(rate, Relaxed);
        self.seg_start.store(self.write.load(Relaxed), Relaxed);
        self.seg_position.store(position, Relaxed);
        self.seg_epoch.store(epoch, Release);
    }

    pub fn segment(&self) -> Segment {
        let epoch = self.seg_epoch.load(Acquire);
        Segment {
            epoch,
            rate: self.seg_rate.load(Relaxed),
            start: self.seg_start.load(Relaxed),
            position: self.seg_position.load(Relaxed),
        }
    }

    /// Engine only. Returns false when the ring is full.
    pub fn push(&self, frame: [f32; 2]) -> bool {
        let w = self.write.load(Relaxed);
        if w - self.read.load(Acquire) >= RING as u64 {
            return false;
        }
        self.ring[w as usize % RING].store(pack(frame), Relaxed);
        self.write.store(w + 1, Release);
        true
    }

    /// Callback only.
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

    /// Callback only.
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
