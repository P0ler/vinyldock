//! Where librespot's sound goes: the default output, through cpal. A short
//! queue sits between the two, and writing waits while it is full, which is what
//! keeps librespot at playing speed.

use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use cpal::{ErrorKind, FromSample, SampleFormat, SizedSample, StreamConfig};
use librespot::playback::audio_backend::{Sink, SinkError, SinkResult};
use librespot::playback::convert::Converter;
use librespot::playback::decoder::AudioPacket;
use std::collections::VecDeque;
use std::sync::atomic::{AtomicBool, Ordering::SeqCst};
use std::sync::{Arc, Condvar, Mutex, MutexGuard};
use std::time::Duration;

/// The rate of everything librespot decodes, always in stereo.
const SOURCE_RATE: u32 = 44_100;
/// How much sound may wait in the queue.
const BUFFER_MS: usize = 300;
/// A device that takes nothing for this long is treated as gone.
const STALLED: Duration = Duration::from_secs(2);

#[derive(Default)]
struct Shared {
    queue: Mutex<VecDeque<f32>>,
    space: Condvar,
    failed: AtomicBool,
}

fn lock<T>(value: &Mutex<T>) -> MutexGuard<'_, T> {
    value.lock().unwrap_or_else(|e| e.into_inner())
}

/// Linear resampling and channel mapping, carried over from packet to packet.
struct Resampler {
    rate: u32,
    channels: usize,
    previous: [f32; 2],
    /// How far past `previous` the next frame falls, in 1/`rate` of a source frame.
    phase: u32,
}

impl Resampler {
    fn new(rate: u32, channels: usize) -> Self {
        Resampler {
            rate,
            channels,
            previous: [0.0; 2],
            phase: 0,
        }
    }

    fn push(&mut self, stereo: &[f64], out: &mut Vec<f32>) {
        for frame in stereo.as_chunks::<2>().0 {
            let next = [frame[0] as f32, frame[1] as f32];
            while self.phase < self.rate {
                let t = self.phase as f32 / self.rate as f32;
                let [left, right] =
                    [0, 1].map(|i| self.previous[i] + (next[i] - self.previous[i]) * t);
                if self.channels == 1 {
                    out.push((left + right) / 2.0);
                } else {
                    // Speakers beyond the front pair stay silent.
                    out.extend([left, right]);
                    out.extend(std::iter::repeat_n(0.0, self.channels - 2));
                }
                self.phase += SOURCE_RATE;
            }
            self.phase -= self.rate;
            self.previous = next;
        }
    }
}

fn build<T: SizedSample + FromSample<f32>>(
    device: &cpal::Device,
    config: StreamConfig,
    shared: Arc<Shared>,
) -> Result<cpal::Stream, cpal::Error> {
    let errors = shared.clone();
    device.build_output_stream(
        config,
        move |data: &mut [T], _: &cpal::OutputCallbackInfo| {
            // Never wait on the audio thread: a busy queue means a moment of silence.
            let mut queue = shared.queue.try_lock().ok();
            for sample in data {
                let next = queue.as_mut().and_then(|q| q.pop_front());
                *sample = T::from_sample_(next.unwrap_or(0.0));
            }
            drop(queue);
            shared.space.notify_one();
        },
        move |error| {
            // The rest are glitches or notices, and the stream carries on.
            use ErrorKind::{DeviceChanged, RealtimeDenied, Xrun};
            if !matches!(error.kind(), Xrun | DeviceChanged | RealtimeDenied) {
                errors.failed.store(true, SeqCst);
            }
        },
        None,
    )
}

struct Output {
    _stream: cpal::Stream,
    shared: Arc<Shared>,
    resampler: Resampler,
    capacity: usize,
}

fn open() -> SinkResult<Output> {
    let refused = |e: cpal::Error| SinkError::ConnectionRefused(e.to_string());
    let device = cpal::default_host()
        .default_output_device()
        .ok_or_else(|| SinkError::NotConnected("no output device".into()))?;
    let supported = device.default_output_config().map_err(refused)?;
    let config: StreamConfig = supported.config();
    let (rate, channels) = (config.sample_rate, (config.channels as usize).max(1));
    let shared = Arc::new(Shared::default());
    let stream = match supported.sample_format() {
        SampleFormat::F32 => build::<f32>(&device, config, shared.clone()),
        SampleFormat::I16 => build::<i16>(&device, config, shared.clone()),
        SampleFormat::I32 => build::<i32>(&device, config, shared.clone()),
        other => return Err(SinkError::InvalidParams(format!("sample format {other}"))),
    }
    .map_err(refused)?;
    stream.play().map_err(refused)?;
    let capacity = rate as usize * BUFFER_MS / 1000 * channels;
    Ok(Output {
        _stream: stream,
        shared,
        resampler: Resampler::new(rate, channels),
        capacity,
    })
}

/// The stream stays on the thread that uses the sink, and only exists while playing.
#[derive(Default)]
pub struct CpalSink {
    output: Option<Output>,
}

impl CpalSink {
    pub fn new() -> CpalSink {
        CpalSink::default()
    }

    /// The open output, or a new one if there is none or its device failed.
    fn output(&mut self) -> SinkResult<&mut Output> {
        self.output.take_if(|o| o.shared.failed.load(SeqCst));
        let output = self.output.take().map_or_else(open, Ok)?;
        Ok(self.output.insert(output))
    }
}

impl Sink for CpalSink {
    fn start(&mut self) -> SinkResult<()> {
        self.output().map(|_| ())
    }

    /// Dropping the stream silences it and discards the queue. Never fails,
    /// because librespot exits the process when stopping does.
    fn stop(&mut self) -> SinkResult<()> {
        self.output = None;
        Ok(())
    }

    fn write(&mut self, packet: AudioPacket, _: &mut Converter) -> SinkResult<()> {
        let samples = packet
            .samples()
            .map_err(|e| SinkError::OnWrite(e.to_string()))?;
        let output = self.output()?;
        let mut sound = Vec::new();
        output.resampler.push(samples, &mut sound);
        let (shared, full) = (&output.shared, output.capacity);
        let mut queue = lock(&shared.queue);
        // A quarter at a time, so the queue never grows far past full.
        for piece in sound.chunks(full / 4) {
            let (room, wait) = shared
                .space
                .wait_timeout_while(queue, STALLED, |q| q.len() >= full)
                .unwrap_or_else(|e| e.into_inner());
            queue = room;
            if wait.timed_out() || shared.failed.load(SeqCst) {
                drop(queue);
                self.output = None;
                return Err(SinkError::OnWrite("the output device stopped".into()));
            }
            queue.extend(piece);
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn run(rate: u32, channels: usize, stereo: &[f64]) -> Vec<f32> {
        let mut out = Vec::new();
        let mut resampler = Resampler::new(rate, channels);
        // In two packets, to show that the split makes no difference.
        let (first, second) = stereo.split_at(stereo.len() / 4 * 2);
        resampler.push(first, &mut out);
        resampler.push(second, &mut out);
        out
    }

    #[test]
    fn rates_and_channels() {
        let left = [1.0, 0.0, 0.0, 0.0];
        assert_eq!(run(SOURCE_RATE, 2, &left), [0.0, 0.0, 1.0, 0.0]);
        assert_eq!(run(SOURCE_RATE, 1, &left), [0.0, 0.5]);
        assert_eq!(run(SOURCE_RATE, 3, &left), [0.0, 0.0, 0.0, 1.0, 0.0, 0.0]);
        assert_eq!(run(88_200, 1, &[1.0, 1.0, 0.0, 0.0]), [0.0, 0.5, 1.0, 0.5]);
        assert_eq!(run(48_000, 2, &vec![0.0; 88_200]).len(), 96_000);
    }
}
