//! Everything the audio callback can be told to do. Plain `Copy` data.

use crate::dsp::ambient::{Sound, SOUNDS};
use crate::dsp::eq::BANDS;
use crate::dsp::vocal::VocalMode;
use serde::ser::SerializeMap;
use serde::{Serialize, Serializer};

pub const MIN_SPEED: f32 = 0.76;
pub const MAX_SPEED: f32 = 1.22;
/// JSON names of `SOUNDS`, in the same order.
pub const SOUND_NAMES: [&str; 7] = ["rain", "brown", "pink", "vinyl", "ocean", "wind", "fire"];

pub fn sound_index(name: &str) -> Option<usize> {
    SOUND_NAMES.iter().position(|n| *n == name).filter(|&i| i < SOUNDS.len())
}

pub fn sound(index: usize) -> Sound {
    SOUNDS[index]
}

pub fn vocal_mode(name: &str) -> Option<VocalMode> {
    match name {
        "off" => Some(VocalMode::Off),
        "reduce" => Some(VocalMode::Reduce),
        "focus" => Some(VocalMode::Focus),
        _ => None,
    }
}

fn mode_name<S: Serializer>(mode: &VocalMode, s: S) -> Result<S::Ok, S::Error> {
    s.serialize_str(match mode {
        VocalMode::Off => "off",
        VocalMode::Reduce => "reduce",
        VocalMode::Focus => "focus",
    })
}

fn by_name<S: Serializer>(levels: &[f32; 7], s: S) -> Result<S::Ok, S::Error> {
    let mut map = s.serialize_map(Some(levels.len()))?;
    for (name, level) in SOUND_NAMES.iter().zip(levels) {
        map.serialize_entry(name, level)?;
    }
    map.end()
}

#[derive(Serialize, Clone, Copy, Debug, PartialEq)]
pub struct Eq {
    pub gains: [f32; BANDS],
    pub preamp: f32,
}

#[derive(Serialize, Clone, Copy, Debug, PartialEq)]
pub struct Vocal {
    #[serde(serialize_with = "mode_name")]
    pub mode: VocalMode,
    pub amount: f32,
}

#[derive(Serialize, Clone, Copy, Debug, PartialEq)]
pub struct Spatial {
    pub enabled: bool,
    pub azimuth: f32,
    pub elevation: f32,
    pub orbit: f32,
    pub mix: f32,
}

#[derive(Serialize, Clone, Copy, Debug, PartialEq)]
pub struct Crossfeed {
    pub enabled: bool,
    pub cutoff: f32,
    pub level: f32,
}

#[derive(Serialize, Clone, Copy, Debug, PartialEq)]
pub struct Reverb {
    pub enabled: bool,
    pub room: f32,
    pub damping: f32,
    pub mix: f32,
}

#[derive(Serialize, Clone, Copy, Debug, PartialEq)]
pub struct Settings {
    pub speed: f32,
    pub volume: f32,
    pub eq: Eq,
    pub vocal: Vocal,
    pub spatial: Spatial,
    pub crossfeed: Crossfeed,
    pub reverb: Reverb,
    pub compressor: bool,
    #[serde(serialize_with = "by_name")]
    pub ambient: [f32; 7],
}

impl Default for Settings {
    fn default() -> Self {
        Settings {
            speed: 1.0,
            volume: 1.0,
            eq: Eq { gains: [0.0; BANDS], preamp: 0.0 },
            vocal: Vocal { mode: VocalMode::Off, amount: 1.0 },
            spatial: Spatial { enabled: false, azimuth: 0.0, elevation: 0.0, orbit: 0.1, mix: 1.0 },
            crossfeed: Crossfeed { enabled: false, cutoff: 700.0, level: -6.0 },
            reverb: Reverb { enabled: false, room: 0.4, damping: 0.5, mix: 0.2 },
            compressor: false,
            ambient: [0.0; 7],
        }
    }
}
