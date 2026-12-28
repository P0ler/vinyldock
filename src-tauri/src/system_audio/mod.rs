//! Effects for other apps' audio, through a virtual audio cable the user installed.
//!
//! Apps play into the cable (VB-CABLE's "CABLE Input"); this module records the
//! cable's other end ("CABLE Output"), runs `crate::dsp` on it and plays the result
//! on a real device. An engine thread owns both streams. The capture callback only
//! fills a lock-free ring; the output callback (`render`) resamples from it,
//! following the drift between the two device clocks, and runs the effects with the
//! limiter last. Neither callback allocates or takes a lock.
//!
//! This never installs a driver or changes a Windows setting. Windows treats the
//! cable as a microphone, so desktop apps need microphone access.

pub mod commands;
pub(crate) mod devices;
mod engine;
mod render;
mod resample;
mod settings;
mod shared;
#[cfg(test)]
mod tests;

use crate::dsp::spectrum::{to_display, Spectrum, BANDS};
use engine::{Command, StartRequest};
use serde::Serialize;
use settings::Settings;
use shared::{lock, Info, Params, TAP};
use std::sync::atomic::Ordering::Relaxed;
use std::sync::mpsc::{channel, Sender};
use std::sync::{Arc, Mutex};

/// Tauri managed state. Add it with `.manage(system_audio::SystemAudio::new())`.
pub struct SystemAudio {
    params: Arc<Params>,
    info: Arc<Mutex<Info>>,
    tx: Sender<Command>,
    analyser: Mutex<Analyser>,
}

struct Analyser {
    spectrum: Spectrum,
    rate: u32,
    frames: Vec<f32>,
}

/// The JSON returned by `system_audio_status`.
#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    /// "stopped", "waiting" (running, but the cable delivers nothing) or "running".
    pub state: &'static str,
    pub source: Option<devices::Device>,
    pub output: Option<devices::Device>,
    pub source_rate: Option<u32>,
    pub output_rate: Option<u32>,
    /// Delay added here (ring and limiter), without the devices' own buffers.
    pub latency_ms: Option<f32>,
    /// How much faster (+) or slower (-) than nominal the cable is being read.
    pub drift_ppm: Option<i32>,
    /// Times the audio had to be interrupted since starting.
    pub dropouts: Option<u32>,
    /// Why it last failed to start or stopped by itself.
    pub error: Option<String>,
    pub settings: Settings,
}

impl Default for SystemAudio {
    fn default() -> Self {
        Self::new()
    }
}

impl SystemAudio {
    /// Starts the engine thread. No audio device is touched until `start`.
    pub fn new() -> Self {
        let params = Arc::new(Params::new());
        let info = Arc::new(Mutex::new(Info::default()));
        let (tx, rx) = channel();
        let engine = engine::Engine::new(params.clone(), info.clone());
        let spawned = std::thread::Builder::new()
            .name("vinyldock-system-audio".into())
            .spawn(move || engine.run(rx));
        if let Err(e) = spawned {
            lock(&info).error = Some(format!("could not start system audio: {e}"));
        }
        SystemAudio {
            params,
            info,
            tx,
            analyser: Mutex::new(Analyser {
                spectrum: Spectrum::new(48_000.0),
                rate: 48_000,
                frames: vec![0.0; TAP * 2],
            }),
        }
    }

    /// Sends a command and waits until the engine has carried it out.
    fn ask<T>(&self, command: impl FnOnce(Sender<T>) -> Command) -> Result<T, String> {
        let stopped = |_| "system audio has stopped working".to_string();
        let (reply, answer) = channel();
        self.tx.send(command(reply)).map_err(|_| stopped(()))?;
        answer.recv().map_err(|_| stopped(()))
    }

    fn start(&self, request: StartRequest) -> Result<Status, String> {
        self.ask(|reply| Command::Start(request, reply))??;
        Ok(self.status())
    }

    fn stop(&self) -> Result<(), String> {
        self.ask(Command::Stop)
    }

    fn status(&self) -> Status {
        let settings = self.params.get();
        let info = lock(&self.info);
        let link = info.link.as_deref();
        let flowing = link.is_some_and(|l| l.flowing.load(Relaxed));
        Status {
            state: match (link.is_some(), flowing) {
                (false, _) => "stopped",
                (true, false) => "waiting",
                (true, true) => "running",
            },
            source: info.source.clone(),
            output: info.output.clone(),
            source_rate: link.map(|l| l.in_rate),
            output_rate: link.map(|l| l.out_rate),
            latency_ms: link.map(|l| {
                let ring = l.fill.load(Relaxed) as f32 * 1000.0 / l.in_rate as f32;
                ring + render::LOOKAHEAD_MS
            }),
            drift_ppm: link.map(|l| l.drift_ppm.load(Relaxed)),
            dropouts: link.map(|l| l.dropouts.load(Relaxed)),
            error: info.error.clone(),
            settings,
        }
    }

    /// Display levels (0..1) of the most recent output.
    fn levels(&self) -> [f32; BANDS] {
        let Some(link) = lock(&self.info).link.clone() else {
            return [0.0; BANDS];
        };
        let mut a = lock(&self.analyser);
        let a = &mut *a;
        if link.out_rate != a.rate {
            a.spectrum = Spectrum::new(link.out_rate as f32);
            a.rate = link.out_rate;
        }
        link.read_tap(&mut a.frames);
        a.spectrum.push(&a.frames);
        a.spectrum.bands().map(to_display)
    }
}
