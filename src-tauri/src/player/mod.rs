//! Local MP3/FLAC player: symphonia decodes, cpal plays, `crate::dsp` processes.
//!
//! Three threads are involved. Commands change `Settings` or message the engine
//! thread; the engine owns the output stream, the queue and the decoder, and
//! fills a lock-free ring with audio at the file's own rate; the audio callback
//! (`render`) resamples it for the device and playback speed and runs the
//! effects. The callback never allocates and never waits for a lock.

pub mod arriving;
pub mod commands;
mod decode;
mod engine;
mod output;
mod render;
mod settings;
mod shared;
#[cfg(test)]
mod tests;

use crate::dsp::spectrum::{to_display, Spectrum, BANDS};
use engine::Command;
use serde::Serialize;
use settings::Settings;
use shared::{lock, Shared, TAP};
use std::sync::atomic::Ordering::{Acquire, Relaxed};
use std::sync::mpsc::{channel, Sender};
use std::sync::{Arc, Mutex};

/// Tauri managed state. Add it with `.manage(player::Player::new())`.
pub struct Player {
    shared: Arc<Shared>,
    tx: Sender<Command>,
    analyser: Mutex<Analyser>,
}

struct Analyser {
    spectrum: Spectrum,
    rate: u32,
    frames: Vec<f32>,
}

/// The JSON returned by `player_status`.
#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    /// "playing", "paused" or "stopped" (nothing loaded).
    pub state: &'static str,
    pub path: Option<String>,
    /// File name without its extension.
    pub title: Option<String>,
    pub index: Option<usize>,
    pub queue: Vec<String>,
    /// Seconds into the file (not wall-clock time when speed is not 1).
    pub position: f64,
    pub duration: Option<f64>,
    pub sample_rate: Option<u32>,
    pub output_rate: Option<u32>,
    /// The last file or device problem, until the next successful load.
    pub error: Option<String>,
    pub settings: Settings,
}

impl Default for Player {
    fn default() -> Self {
        Self::new()
    }
}

impl Player {
    /// Starts the engine thread. The audio device is not opened until needed.
    pub fn new() -> Self {
        let shared = Arc::new(Shared::new());
        let (tx, rx) = channel();
        let for_engine = shared.clone();
        let spawned = std::thread::Builder::new()
            .name("vinyldock-player".into())
            .spawn(move || engine::Engine::new(for_engine, output::open).run(rx));
        if let Err(e) = spawned {
            lock(&shared.info).error = Some(format!("could not start the player: {e}"));
        }
        Player {
            shared,
            tx,
            analyser: Mutex::new(Analyser {
                spectrum: Spectrum::new(48_000.0),
                rate: 48_000,
                frames: vec![0.0; TAP * 2],
            }),
        }
    }

    fn send(&self, command: Command) -> Result<(), String> {
        self.tx.send(command).map_err(|_| "the player has stopped".to_string())
    }

    fn status(&self) -> Status {
        let settings = *lock(&self.shared.settings);
        let info = lock(&self.shared.info);
        let path = info.index.and_then(|i| info.queue.get(i));
        let loaded = info.rate.is_some();
        let position = match info.rate {
            Some(rate) if self.shared.played_epoch.load(Acquire) == info.epoch => {
                self.shared.played_frames.load(Relaxed) as f64 / rate as f64
            }
            Some(_) => info.start_seconds,
            None => 0.0,
        };
        let output_rate = self.shared.output_rate.load(Relaxed);
        Status {
            state: if !loaded {
                "stopped"
            } else if self.shared.playing.load(Relaxed) {
                "playing"
            } else {
                "paused"
            },
            path: path.map(|p| p.to_string_lossy().into_owned()),
            title: path.and_then(|p| p.file_stem()).map(|s| s.to_string_lossy().into_owned()),
            index: info.index,
            queue: info.queue.iter().map(|p| p.to_string_lossy().into_owned()).collect(),
            position: info.duration.map_or(position, |d| position.min(d)),
            duration: info.duration,
            sample_rate: info.rate,
            output_rate: (output_rate > 0).then_some(output_rate),
            error: info.error.clone(),
            settings,
        }
    }

    /// Display levels (0..1) of the most recent output.
    pub(crate) fn levels(&self) -> [f32; BANDS] {
        let mut a = lock(&self.analyser);
        let a = &mut *a;
        let rate = self.shared.output_rate.load(Relaxed);
        if rate == 0 {
            return [0.0; BANDS];
        }
        if rate != a.rate {
            a.spectrum = Spectrum::new(rate as f32);
            a.rate = rate;
        }
        self.shared.read_tap(&mut a.frames);
        a.spectrum.push(&a.frames);
        a.spectrum.bands().map(to_display)
    }
}
