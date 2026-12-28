//! The cpal stream on the default output device.

use super::render::Renderer;
use super::shared::Shared;
use crate::system_audio::devices::describe;
use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use cpal::{ErrorKind, FromSample, SampleFormat, SizedSample, StreamConfig};
use std::sync::atomic::Ordering::Relaxed;
use std::sync::Arc;

/// Frames rendered per pass; device buffers of any size are cut into these.
const CHUNK: usize = 512;

/// Keeps the stream alive; dropping it stops the audio.
pub type Handle = Box<dyn std::any::Any>;

pub fn open(shared: Arc<Shared>) -> Result<Handle, String> {
    let device = cpal::default_host().default_output_device().ok_or("no audio output device")?;
    // Playing into a virtual cable would be silent, or processed twice.
    if describe(&device, None).is_some_and(|d| d.is_cable) {
        return Err("Windows' default output is a virtual cable. Make your headphones or speakers \
                    the default, and pick the cable only for Spotify in the volume mixer."
            .into());
    }
    let supported = device.default_output_config().map_err(|e| format!("audio device: {e}"))?;
    let format = supported.sample_format();
    let config: StreamConfig = supported.config();
    let stream = match format {
        SampleFormat::F32 => build::<f32>(&device, config, shared),
        SampleFormat::I16 => build::<i16>(&device, config, shared),
        SampleFormat::U16 => build::<u16>(&device, config, shared),
        SampleFormat::I32 => build::<i32>(&device, config, shared),
        other => Err(format!("unsupported device sample format {other}")),
    }?;
    stream.play().map_err(|e| format!("could not start audio: {e}"))?;
    Ok(Box::new(stream))
}

fn build<T: SizedSample + FromSample<f32>>(
    device: &cpal::Device,
    config: StreamConfig,
    shared: Arc<Shared>,
) -> Result<cpal::Stream, String> {
    let channels = (config.channels as usize).max(1);
    let mut renderer = Renderer::new(shared.clone(), config.sample_rate);
    let mut stereo = vec![0.0f32; CHUNK * 2];
    shared.device_lost.store(false, Relaxed);
    shared.output_rate.store(config.sample_rate, Relaxed);
    device
        .build_output_stream(
            config,
            move |data: &mut [T], _: &cpal::OutputCallbackInfo| {
                for block in data.chunks_mut(CHUNK * channels) {
                    let frames = block.len() / channels;
                    let mix = &mut stereo[..frames * 2];
                    renderer.render(mix);
                    spread(mix, block, channels);
                }
            },
            move |error| {
                if matches!(
                    error.kind(),
                    ErrorKind::DeviceNotAvailable | ErrorKind::StreamInvalidated
                ) {
                    shared.device_lost.store(true, Relaxed);
                }
            },
            None,
        )
        .map_err(|e| format!("audio device: {e}"))
}

/// Maps stereo onto the device's channels: mono is averaged, extras are silent.
pub fn spread<T: SizedSample + FromSample<f32>>(stereo: &[f32], out: &mut [T], channels: usize) {
    for (from, to) in stereo.chunks_exact(2).zip(out.chunks_mut(channels)) {
        if let [only] = to {
            *only = T::from_sample(0.5 * (from[0] + from[1]));
            continue;
        }
        for (ch, x) in to.iter_mut().enumerate() {
            *x = T::from_sample(if ch < 2 { from[ch] } else { 0.0 });
        }
    }
}
