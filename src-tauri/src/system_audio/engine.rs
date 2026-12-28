//! The thread that owns the two cpal streams.

use super::devices::{self, Device};
use super::render::Renderer;
use super::shared::{lock, Info, Link, Params};
use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use cpal::{ErrorKind, FromSample, Sample, SampleFormat, SizedSample, StreamConfig, I24};
use std::sync::atomic::{AtomicBool, Ordering::Relaxed};
use std::sync::mpsc::{Receiver, RecvTimeoutError, Sender};
use std::sync::{Arc, Mutex};
use std::time::Duration;

/// Frames rendered per pass; device buffers of any size are cut into these.
const CHUNK: usize = 512;
const POLL: Duration = Duration::from_millis(250);

pub struct StartRequest {
    pub source: Option<String>,
    pub output: String,
    pub latency_ms: f32,
}

pub enum Command {
    Start(StartRequest, Sender<Result<(), String>>),
    Stop(Sender<()>),
}

/// Dropping these stops the audio.
type Streams = (cpal::Stream, cpal::Stream);

pub struct Engine {
    params: Arc<Params>,
    info: Arc<Mutex<Info>>,
    streams: Option<Streams>,
}

impl Engine {
    pub fn new(params: Arc<Params>, info: Arc<Mutex<Info>>) -> Self {
        Engine { params, info, streams: None }
    }

    /// Runs until every sender is gone.
    pub fn run(mut self, rx: Receiver<Command>) {
        loop {
            let command = if self.streams.is_some() {
                rx.recv_timeout(POLL)
            } else {
                rx.recv().map_err(|_| RecvTimeoutError::Disconnected)
            };
            match command {
                Ok(Command::Start(request, reply)) => {
                    let result = self.start(request);
                    if let Err(e) = &result {
                        lock(&self.info).error = Some(e.clone());
                    }
                    let _ = reply.send(result);
                }
                Ok(Command::Stop(reply)) => {
                    self.stop(None);
                    let _ = reply.send(());
                }
                Err(RecvTimeoutError::Timeout) => self.check(),
                Err(RecvTimeoutError::Disconnected) => return,
            }
        }
    }

    fn stop(&mut self, error: Option<String>) {
        self.streams = None;
        *lock(&self.info) = Info { error, ..Info::default() };
    }

    /// Stops when a device has gone. It does not move to another output by itself:
    /// unplugging headphones must not make the speakers start.
    fn check(&mut self) {
        let error = {
            let info = lock(&self.info);
            let Some(link) = &info.link else { return };
            let name = |d: &Option<Device>| d.as_ref().map_or(String::new(), |d| d.name.clone());
            if link.output_lost.load(Relaxed) {
                format!("the output device stopped or changed: {}", name(&info.output))
            } else if link.source_lost.load(Relaxed) {
                format!("the virtual cable stopped or changed: {}", name(&info.source))
            } else {
                return;
            }
        };
        self.stop(Some(error));
    }

    /// A refused route leaves whatever is already running alone.
    fn start(&mut self, request: StartRequest) -> Result<(), String> {
        let found = devices::list()?;
        let (source, output) = devices::route(&found, request.source.as_deref(), &request.output)?;
        self.stop(None);
        let from = open_device(&source)?;
        let to = open_device(&output)?;
        let blocked = |e| {
            format!("virtual cable: {e} (is microphone access for desktop apps on in Windows?)")
        };
        let in_config = from.default_input_config().map_err(blocked)?;
        let out_config = to.default_output_config().map_err(|e| format!("output device: {e}"))?;
        let link = Arc::new(Link::new(
            in_config.sample_rate(),
            out_config.sample_rate(),
            request.latency_ms,
        ));

        let config = in_config.config();
        let capture = match in_config.sample_format() {
            SampleFormat::F32 => capture::<f32>(&from, config, link.clone()),
            SampleFormat::I16 => capture::<i16>(&from, config, link.clone()),
            SampleFormat::I24 => capture::<I24>(&from, config, link.clone()),
            SampleFormat::I32 => capture::<i32>(&from, config, link.clone()),
            other => return Err(format!("unsupported cable sample format {other}")),
        }
        .map_err(blocked)?;
        let renderer = Renderer::new(link.clone(), self.params.clone());
        let config = out_config.config();
        let play = match out_config.sample_format() {
            SampleFormat::F32 => play::<f32>(&to, config, link.clone(), renderer),
            SampleFormat::I16 => play::<i16>(&to, config, link.clone(), renderer),
            SampleFormat::I24 => play::<I24>(&to, config, link.clone(), renderer),
            SampleFormat::I32 => play::<i32>(&to, config, link.clone(), renderer),
            other => return Err(format!("unsupported output sample format {other}")),
        }
        .map_err(|e| format!("output device: {e}"))?;
        capture.play().map_err(|e| format!("could not start the cable: {e}"))?;
        play.play().map_err(|e| format!("could not start the output: {e}"))?;

        self.streams = Some((capture, play));
        *lock(&self.info) =
            Info { link: Some(link), source: Some(source), output: Some(output), error: None };
        Ok(())
    }
}

/// Always a specific device, never "the default": cpal lets default streams follow
/// Windows to a new default device, which could be the cable.
fn open_device(device: &Device) -> Result<cpal::Device, String> {
    let gone = || format!("not available: {}", device.name);
    let id = device.id.parse::<cpal::DeviceId>().map_err(|_| gone())?;
    cpal::default_host().device_by_id(&id).ok_or_else(gone)
}

fn on_error(link: Arc<Link>, lost: fn(&Link) -> &AtomicBool) -> impl FnMut(cpal::Error) + Send {
    move |error| {
        // These three are reported while the stream goes on.
        let harmless = matches!(
            error.kind(),
            ErrorKind::Xrun | ErrorKind::RealtimeDenied | ErrorKind::DeviceChanged
        );
        if !harmless {
            lost(&link).store(true, Relaxed);
        }
    }
}

fn capture<T>(
    device: &cpal::Device,
    config: StreamConfig,
    link: Arc<Link>,
) -> Result<cpal::Stream, cpal::Error>
where
    T: SizedSample,
    f32: FromSample<T>,
{
    let channels = (config.channels as usize).max(1);
    let failed = on_error(link.clone(), |l| &l.source_lost);
    device.build_input_stream(
        config,
        move |data: &[T], _: &cpal::InputCallbackInfo| {
            link.push(stereo(data, channels), link.now())
        },
        failed,
        None,
    )
}

/// The first two channels of each frame; mono goes to both sides.
pub fn stereo<T>(data: &[T], channels: usize) -> impl ExactSizeIterator<Item = [f32; 2]> + '_
where
    T: Sample,
    f32: FromSample<T>,
{
    let right = usize::from(channels > 1);
    data.chunks_exact(channels).map(move |f| [f32::from_sample(f[0]), f32::from_sample(f[right])])
}

fn play<T: SizedSample + FromSample<f32>>(
    device: &cpal::Device,
    config: StreamConfig,
    link: Arc<Link>,
    mut renderer: Renderer,
) -> Result<cpal::Stream, cpal::Error> {
    let channels = (config.channels as usize).max(1);
    let mut mix = vec![0.0f32; CHUNK * 2];
    let failed = on_error(link.clone(), |l| &l.output_lost);
    device.build_output_stream(
        config,
        move |data: &mut [T], _: &cpal::OutputCallbackInfo| {
            renderer.begin(data.len() / channels, link.now());
            for block in data.chunks_mut(CHUNK * channels) {
                let mix = &mut mix[..block.len() / channels * 2];
                renderer.render(mix);
                spread(mix, block, channels);
            }
        },
        failed,
        None,
    )
}

/// Maps stereo onto the device's channels: mono is averaged, extras are silent.
pub fn spread<T: Sample + FromSample<f32>>(stereo: &[f32], out: &mut [T], channels: usize) {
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
