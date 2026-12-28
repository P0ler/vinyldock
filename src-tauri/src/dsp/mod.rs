//! Audio processing for vinyldock: pure Rust, standard library only.
//!
//! All buffers are interleaved stereo `f32` (L, R, L, R, ...). A trailing odd
//! sample is left untouched. Constructors allocate; `process` never does.
//! Parameters are clamped, and NaN or infinite values fall back to a default.
//! None of these types are thread-safe by themselves: give the audio thread
//! ownership and send it parameter changes.

// Nothing uses this module until it is wired into the player.
#![allow(dead_code)]

pub mod ambient;
pub mod biquad;
pub mod compressor;
pub mod crossfeed;
pub mod crossover;
pub mod eq;
pub mod limiter;
pub mod reverb;
pub mod spatial;
pub mod spectrum;
pub mod util;
pub mod vocal;

#[cfg(test)]
mod alloc_test;
#[cfg(test)]
pub mod test_util;

/// An in-place effect on interleaved stereo audio.
pub trait Processor {
    fn process(&mut self, buf: &mut [f32]);
    /// Clears audio history; parameters are kept.
    fn reset(&mut self);
}
