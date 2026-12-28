//! Checks that no processing path touches the heap.

use super::ambient::{AmbientMixer, SOUNDS};
use super::biquad::{Biquad, Coeffs};
use super::test_util::{sine, FS};
use super::vocal::{Vocal, VocalMode};
use super::*;
use std::alloc::{GlobalAlloc, Layout, System};
use std::cell::Cell;

thread_local!(static ALLOCATIONS: Cell<usize> = const { Cell::new(0) });

struct Counting;

unsafe impl GlobalAlloc for Counting {
    unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
        let _ = ALLOCATIONS.try_with(|c| c.set(c.get() + 1));
        System.alloc(layout)
    }

    unsafe fn dealloc(&self, ptr: *mut u8, layout: Layout) {
        System.dealloc(ptr, layout)
    }
}

#[global_allocator]
static ALLOCATOR: Counting = Counting;

#[test]
fn processing_never_allocates() {
    let mut vocal = Vocal::new(FS);
    vocal.set_mode(VocalMode::Reduce);
    let mut ambient = AmbientMixer::new(FS);
    SOUNDS.iter().for_each(|&s| ambient.set_level(s, 0.5));
    let mut chain: Vec<Box<dyn Processor>> = vec![
        Box::new(Biquad::new(Coeffs::IDENTITY)),
        Box::new(eq::Equalizer::new(FS)),
        Box::new(vocal),
        Box::new(compressor::Compressor::new(FS)),
        Box::new(spatial::Spatial::new(FS)),
        Box::new(crossfeed::Crossfeed::new(FS)),
        Box::new(reverb::Reverb::new(FS)),
        Box::new(ambient),
        Box::new(limiter::Limiter::new(FS, 5.0)),
    ];
    let mut spectrum = spectrum::Spectrum::new(FS);
    let mut buf = sine(440.0, 0.8, 0.6, 9600);
    let before = ALLOCATIONS.with(Cell::get);
    for p in &mut chain {
        p.process(&mut buf);
        p.reset();
    }
    spectrum.push(&buf);
    let bands = spectrum.bands();
    assert_eq!(ALLOCATIONS.with(Cell::get), before);
    assert!(bands.iter().all(|x| x.is_finite()));
}
