//! The front end's interface. Argument names are camelCase in JavaScript.
//! Commands that touch audio devices run off the main thread.

use super::devices::{self, Devices};
use super::engine::StartRequest;
use super::settings::Settings;
use super::{Status, SystemAudio};
use crate::dsp::spectrum::BANDS as SPECTRUM_BANDS;
use crate::dsp::util::param;
use tauri::State;

/// `{}` -> `{ sources: Device[], outputs: Device[], cable: string|null }` where
/// `Device` is `{ id: string, name: string, isCable: boolean, isDefault: boolean }`.
/// `sources` only has virtual cables; `cable` is the ID that would be used. Null
/// means the user has to install one. Outputs with `isCable` are refused by start.
#[tauri::command(async)]
pub fn system_audio_devices() -> Result<Devices, String> {
    devices::list()
}

/// `{ output: string, source?: string, latencyMs?: number }` -> the same JSON as
/// `system_audio_status`. IDs come from `system_audio_devices`. `latencyMs` is
/// 10..200, 40 by default, and is raised if the devices need more. Replaces a
/// running route. Rejects with a message for the user, also when `output` is a
/// virtual cable, which would feed back.
#[tauri::command(async)]
pub fn system_audio_start(
    audio: State<'_, SystemAudio>,
    output: String,
    source: Option<String>,
    latency_ms: Option<f32>,
) -> Result<Status, String> {
    let latency_ms = param(latency_ms.unwrap_or(40.0), 10.0, 200.0, 40.0);
    audio.start(StartRequest { source, output, latency_ms })
}

/// `{}` -> null. Settings are kept.
#[tauri::command(async)]
pub fn system_audio_stop(audio: State<'_, SystemAudio>) -> Result<(), String> {
    audio.stop()
}

/// `{}` -> `{ state: "stopped"|"waiting"|"running", source: Device|null,
/// output: Device|null, sourceRate: number|null, outputRate: number|null,
/// latencyMs: number|null, driftPpm: number|null, dropouts: number|null,
/// error: string|null, settings: Settings }`. "waiting" means the cable delivers
/// no audio. If a device disappears the state becomes "stopped" with an `error`.
#[tauri::command]
pub fn system_audio_status(audio: State<'_, SystemAudio>) -> Status {
    audio.status()
}

/// `{}` -> `number[28]`, each 0..1, low to high frequency. Poll while visible.
#[tauri::command]
pub fn system_audio_spectrum(audio: State<'_, SystemAudio>) -> [f32; SPECTRUM_BANDS] {
    audio.levels()
}

/// `{ settings: Settings }` -> the settings now in use, with numbers clamped. Works
/// while stopped too. Fields left out return to their defaults (shown here), so
/// send the whole object, for example a profile saved for the output device:
/// `{ enabled: true, volume: 1 (0..1),
/// eq: { gains: number[10] (0 dB, +-15), preamp: 0 (+-24 dB) },
/// vocal: { mode: "off"|"reduce"|"focus", amount: 1 (0..1) },
/// spatial: { enabled: false, azimuth: 0 (degrees), elevation: 0 (+-90),
/// orbit: 0.1 (turns per second, +-2), mix: 1 (0..1) },
/// crossfeed: { enabled: false, cutoff: 700 (200..2000 Hz), level: -6 (-24..-1 dB) },
/// reverb: { enabled: false, room: 0.4, damping: 0.5, mix: 0.2 } (0..1),
/// compressor: false }`. Top-level `enabled: false` bypasses all effects except
/// volume and the limiter. The player's `settings` are accepted as they are; its
/// `speed` and `ambient` are ignored.
#[tauri::command]
pub fn system_audio_set(audio: State<'_, SystemAudio>, settings: Settings) -> Settings {
    audio.params.set(settings);
    audio.params.get()
}
