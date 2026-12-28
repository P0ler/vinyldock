//! Levels of whatever is playing, for the wave around the window's edges. It
//! listens to the default output through WASAPI loopback, keeps only the last
//! fraction of a second in memory, and stops when the page stops asking.

use crate::dsp::spectrum::{to_display, Spectrum, BANDS};
use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use cpal::{FromSample, SampleFormat, SizedSample, StreamConfig};
use std::sync::atomic::{AtomicBool, Ordering::SeqCst};
use std::sync::{Arc, LazyLock, Mutex, MutexGuard};
use std::time::{Duration, Instant};

/// Listening stops this long after the last request.
const IDLE: Duration = Duration::from_secs(2);
/// Loopback delivers nothing during silence, so older sound counts as none.
const STALE: Duration = Duration::from_millis(150);

struct Shared {
    spectrum: Mutex<Spectrum>,
    asked: Mutex<Instant>,
    heard: Mutex<Instant>,
    running: AtomicBool,
    failed: AtomicBool,
}

static SHARED: LazyLock<Arc<Shared>> = LazyLock::new(|| {
    Arc::new(Shared {
        spectrum: Mutex::new(Spectrum::new(48_000.0)),
        asked: Mutex::new(Instant::now()),
        heard: Mutex::new(Instant::now()),
        running: AtomicBool::new(false),
        failed: AtomicBool::new(false),
    })
});

fn lock<T>(value: &Mutex<T>) -> MutexGuard<'_, T> {
    value.lock().unwrap_or_else(|e| e.into_inner())
}

fn build<T: SizedSample>(
    device: &cpal::Device,
    config: StreamConfig,
    shared: Arc<Shared>,
) -> Option<cpal::Stream>
where
    f32: FromSample<T>,
{
    let channels = (config.channels as usize).max(1);
    let errors = shared.clone();
    let mut stereo = Vec::with_capacity(8192);
    device
        .build_input_stream(
            config,
            move |data: &[T], _: &cpal::InputCallbackInfo| {
                stereo.clear();
                for frame in data.chunks_exact(channels) {
                    let left: f32 = f32::from_sample_(frame[0]);
                    let right = frame.get(1).map_or(left, |&x| f32::from_sample_(x));
                    stereo.extend([left, right]);
                }
                // Never wait on the audio thread.
                if let Ok(mut spectrum) = shared.spectrum.try_lock() {
                    spectrum.push(&stereo);
                    *lock(&shared.heard) = Instant::now();
                }
            },
            move |_| errors.failed.store(true, SeqCst),
            None,
        )
        .ok()
}

fn open(shared: &Arc<Shared>) -> Option<cpal::Stream> {
    let device = cpal::default_host().default_output_device()?;
    let supported = device.default_output_config().ok()?;
    let config: StreamConfig = supported.config();
    *lock(&shared.spectrum) = Spectrum::new(config.sample_rate as f32);
    let stream = match supported.sample_format() {
        SampleFormat::F32 => build::<f32>(&device, config, shared.clone()),
        SampleFormat::I16 => build::<i16>(&device, config, shared.clone()),
        SampleFormat::I32 => build::<i32>(&device, config, shared.clone()),
        _ => None,
    }?;
    stream.play().ok()?;
    Some(stream)
}

/// Holds the stream on its own thread until nobody asks or the device goes.
fn listen(shared: Arc<Shared>) {
    shared.failed.store(false, SeqCst);
    let stream = open(&shared);
    if stream.is_none() {
        std::thread::sleep(IDLE); // Do not retry many times a second.
    }
    while stream.is_some() && !shared.failed.load(SeqCst) && lock(&shared.asked).elapsed() < IDLE {
        std::thread::sleep(Duration::from_millis(200));
    }
    drop(stream);
    shared.running.store(false, SeqCst);
}

/// One level from 0 to 1 per band, bass first.
#[tauri::command]
pub fn wave_levels() -> Vec<f32> {
    let shared = SHARED.clone();
    *lock(&shared.asked) = Instant::now();
    if !shared.running.swap(true, SeqCst) {
        let listener = shared.clone();
        std::thread::spawn(move || listen(listener));
    }
    if lock(&shared.heard).elapsed() > STALE {
        return vec![0.0; BANDS];
    }
    let bands = lock(&shared.spectrum).bands();
    bands.map(to_display).to_vec()
}
