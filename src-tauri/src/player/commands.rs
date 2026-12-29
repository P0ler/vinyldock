//! The front end's interface. Argument names are camelCase in JavaScript.
//!
//! Transport commands return as soon as the request is queued; read the result
//! (and any `error`) from `player_status`. Numbers outside a range are clamped.

use super::decode::EXTENSIONS;
use super::engine::Command;
use super::settings::{self, MAX_SPEED, MIN_SPEED};
use super::{Player, Status};
use crate::dsp::eq::{BANDS, MAX_BAND_DB, MAX_PREAMP_DB};
use crate::dsp::spectrum::BANDS as SPECTRUM_BANDS;
use crate::dsp::util::param;
use std::path::PathBuf;
use tauri::State;

type Done = Result<(), String>;

fn audio_files(paths: Vec<String>) -> Result<Vec<PathBuf>, String> {
    if paths.is_empty() {
        return Err("no files given".into());
    }
    paths
        .into_iter()
        .map(|p| {
            let path = PathBuf::from(&p);
            let known = path
                .extension()
                .and_then(|e| e.to_str())
                .is_some_and(|e| EXTENSIONS.iter().any(|x| x.eq_ignore_ascii_case(e)));
            if !known {
                Err(format!("not an MP3 or FLAC file: {p}"))
            } else if !path.is_file() && !super::arriving::holds(&path) {
                Err(format!("file not found: {p}"))
            } else {
                Ok(path)
            }
        })
        .collect()
}

/// `{ paths: string[], start?: number }` -> null. Replaces the queue and plays.
#[tauri::command]
pub fn player_load(player: State<'_, Player>, paths: Vec<String>, start: Option<usize>) -> Done {
    let paths = audio_files(paths)?;
    let start = start.unwrap_or(0).min(paths.len() - 1);
    player.send(Command::Load(paths, start))
}

/// `{ paths: string[] }` -> null. Appends to the queue.
#[tauri::command]
pub fn player_enqueue(player: State<'_, Player>, paths: Vec<String>) -> Done {
    player.send(Command::Enqueue(audio_files(paths)?))
}

/// `{ index: number }` -> null.
#[tauri::command]
pub fn player_remove(player: State<'_, Player>, index: usize) -> Done {
    player.send(Command::Remove(index))
}

/// `{}` -> null. Stops and empties the queue.
#[tauri::command]
pub fn player_clear(player: State<'_, Player>) -> Done {
    player.send(Command::Clear)
}

/// `{ index: number }` -> null. Plays that queue entry.
#[tauri::command]
pub fn player_jump(player: State<'_, Player>, index: usize) -> Done {
    player.send(Command::Jump(index))
}

/// `{}` -> null.
#[tauri::command]
pub fn player_next(player: State<'_, Player>) -> Done {
    player.send(Command::Next)
}

/// `{}` -> null. Restarts the track if more than 3 s in.
#[tauri::command]
pub fn player_previous(player: State<'_, Player>) -> Done {
    player.send(Command::Previous)
}

/// `{}` -> null.
#[tauri::command]
pub fn player_play(player: State<'_, Player>) -> Done {
    player.send(Command::Play)
}

/// `{}` -> null.
#[tauri::command]
pub fn player_pause(player: State<'_, Player>) -> Done {
    player.send(Command::Pause)
}

/// `{}` -> null. Play or pause.
#[tauri::command]
pub fn player_toggle(player: State<'_, Player>) -> Done {
    player.send(Command::Toggle)
}

/// `{ seconds: number }` -> null.
#[tauri::command]
pub fn player_seek(player: State<'_, Player>, seconds: f64) -> Done {
    player.send(Command::Seek(seconds))
}

/// `{}` -> `{ state: "playing"|"paused"|"stopped", path: string|null,
/// title: string|null, index: number|null, queue: string[], position: number,
/// duration: number|null, sampleRate: number|null, outputRate: number|null,
/// error: string|null, settings: { speed, volume,
/// eq: { gains: number[10], preamp }, vocal: { mode, amount },
/// spatial: { enabled, azimuth, elevation, orbit, mix },
/// crossfeed: { enabled, cutoff, level },
/// reverb: { enabled, room, damping, mix }, compressor: boolean,
/// ambient: { rain, brown, pink, vinyl, ocean, wind, fire } } }`
#[tauri::command]
pub fn player_status(player: State<'_, Player>) -> Status {
    player.status()
}

/// `{}` -> `number[28]`, each 0..1, low to high frequency. Poll while visible.
#[tauri::command]
pub fn player_spectrum(player: State<'_, Player>) -> [f32; SPECTRUM_BANDS] {
    player.levels()
}

/// `{ speed: number }` (0.76..1.22) -> null. Pitch changes with speed.
#[tauri::command]
pub fn player_set_speed(player: State<'_, Player>, speed: f32) {
    player.shared.change(|s| s.speed = param(speed, MIN_SPEED, MAX_SPEED, 1.0));
}

/// `{ volume: number }` (0..1, linear) -> null. Does not affect ambient sounds.
#[tauri::command]
pub fn player_set_volume(player: State<'_, Player>, volume: f32) {
    player.shared.change(|s| s.volume = param(volume, 0.0, 1.0, 1.0));
}

/// `{ gains: number[10], preamp: number }` (dB; +-15 and +-24) -> null.
/// Bands: 31, 62, 125, 250, 500, 1k, 2k, 4k, 8k, 16k Hz.
#[tauri::command]
pub fn player_set_eq(player: State<'_, Player>, gains: [f32; BANDS], preamp: f32) {
    player.shared.change(|s| {
        s.eq.gains = gains.map(|g| param(g, -MAX_BAND_DB, MAX_BAND_DB, 0.0));
        s.eq.preamp = param(preamp, -MAX_PREAMP_DB, MAX_PREAMP_DB, 0.0);
    });
}

/// `{ mode: "off"|"reduce"|"focus", amount: number }` (0..1) -> null.
#[tauri::command]
pub fn player_set_vocal(player: State<'_, Player>, mode: String, amount: f32) -> Done {
    let mode = settings::vocal_mode(&mode).ok_or_else(|| format!("unknown vocal mode: {mode}"))?;
    player.shared.change(|s| {
        s.vocal = settings::Vocal { mode, amount: param(amount, 0.0, 1.0, 1.0) };
    });
    Ok(())
}

/// `{ enabled: boolean, azimuth: number, elevation: number, orbit: number,
/// mix: number }` -> null. Degrees clockwise 0..360, degrees -90..90, turns per
/// second -2..2 (0 holds still), 0..1.
#[tauri::command]
pub fn player_set_spatial(
    player: State<'_, Player>,
    enabled: bool,
    azimuth: f32,
    elevation: f32,
    orbit: f32,
    mix: f32,
) {
    player.shared.change(|s| {
        s.spatial = settings::Spatial {
            enabled,
            azimuth: if azimuth.is_finite() { azimuth.rem_euclid(360.0) } else { 0.0 },
            elevation: param(elevation, -90.0, 90.0, 0.0),
            orbit: param(orbit, -2.0, 2.0, 0.0),
            mix: param(mix, 0.0, 1.0, 1.0),
        };
    });
}

/// `{ enabled: boolean, cutoff: number, level: number }` (Hz 200..2000,
/// dB -24..-1) -> null.
#[tauri::command]
pub fn player_set_crossfeed(player: State<'_, Player>, enabled: bool, cutoff: f32, level: f32) {
    player.shared.change(|s| {
        s.crossfeed = settings::Crossfeed {
            enabled,
            cutoff: param(cutoff, 200.0, 2000.0, 700.0),
            level: param(level, -24.0, -1.0, -6.0),
        };
    });
}

/// `{ enabled: boolean, room: number, damping: number, mix: number }` (0..1) -> null.
#[tauri::command]
pub fn player_set_reverb(
    player: State<'_, Player>,
    enabled: bool,
    room: f32,
    damping: f32,
    mix: f32,
) {
    player.shared.change(|s| {
        s.reverb = settings::Reverb {
            enabled,
            room: param(room, 0.0, 1.0, 0.4),
            damping: param(damping, 0.0, 1.0, 0.5),
            mix: param(mix, 0.0, 1.0, 0.2),
        };
    });
}

/// `{ enabled: boolean }` -> null. Three-band mastering compressor.
#[tauri::command]
pub fn player_set_compressor(player: State<'_, Player>, enabled: bool) {
    player.shared.change(|s| s.compressor = enabled);
}

/// `{ sound: "rain"|"brown"|"pink"|"vinyl"|"ocean"|"wind"|"fire",
/// level: number }` (0..1) -> null. Plays with or without a track.
#[tauri::command]
pub fn player_set_ambient(player: State<'_, Player>, sound: String, level: f32) -> Done {
    let i = settings::sound_index(&sound).ok_or_else(|| format!("unknown sound: {sound}"))?;
    let level = param(level, 0.0, 1.0, 0.0);
    player.shared.change(|s| s.ambient[i] = level);
    if level > 0.0 {
        player.send(Command::Wake)?;
    }
    Ok(())
}
