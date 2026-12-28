//! Effect settings, with the same JSON shape and ranges as the player's.

use crate::dsp::eq::{BANDS, MAX_BAND_DB, MAX_PREAMP_DB};
use crate::dsp::util::param;
use crate::dsp::vocal::VocalMode;
use serde::{Deserialize, Serialize};

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Mode {
    Off,
    Reduce,
    Focus,
}

impl From<Mode> for VocalMode {
    fn from(mode: Mode) -> Self {
        match mode {
            Mode::Off => VocalMode::Off,
            Mode::Reduce => VocalMode::Reduce,
            Mode::Focus => VocalMode::Focus,
        }
    }
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq)]
#[serde(default)]
pub struct Eq {
    pub gains: [f32; BANDS],
    pub preamp: f32,
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq)]
#[serde(default)]
pub struct Vocal {
    pub mode: Mode,
    pub amount: f32,
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq)]
#[serde(default)]
pub struct Spatial {
    pub enabled: bool,
    pub azimuth: f32,
    pub elevation: f32,
    pub orbit: f32,
    pub mix: f32,
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq)]
#[serde(default)]
pub struct Crossfeed {
    pub enabled: bool,
    pub cutoff: f32,
    pub level: f32,
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq)]
#[serde(default)]
pub struct Reverb {
    pub enabled: bool,
    pub room: f32,
    pub damping: f32,
    pub mix: f32,
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq)]
#[serde(default)]
pub struct Settings {
    /// False plays the audio without effects; volume and limiter stay on.
    pub enabled: bool,
    pub volume: f32,
    pub eq: Eq,
    pub vocal: Vocal,
    pub spatial: Spatial,
    pub crossfeed: Crossfeed,
    pub reverb: Reverb,
    pub compressor: bool,
}

impl Default for Eq {
    fn default() -> Self {
        Eq { gains: [0.0; BANDS], preamp: 0.0 }
    }
}

impl Default for Vocal {
    fn default() -> Self {
        Vocal { mode: Mode::Off, amount: 1.0 }
    }
}

impl Default for Spatial {
    fn default() -> Self {
        Spatial { enabled: false, azimuth: 0.0, elevation: 0.0, orbit: 0.1, mix: 1.0 }
    }
}

impl Default for Crossfeed {
    fn default() -> Self {
        Crossfeed { enabled: false, cutoff: 700.0, level: -6.0 }
    }
}

impl Default for Reverb {
    fn default() -> Self {
        Reverb { enabled: false, room: 0.4, damping: 0.5, mix: 0.2 }
    }
}

impl Default for Settings {
    fn default() -> Self {
        Settings {
            enabled: true,
            volume: 1.0,
            eq: Eq::default(),
            vocal: Vocal::default(),
            spatial: Spatial::default(),
            crossfeed: Crossfeed::default(),
            reverb: Reverb::default(),
            compressor: false,
        }
    }
}

/// Number of `f32`s that hold a `Settings`.
pub const WORDS: usize = BANDS + 18;

impl Settings {
    /// Clamps every number to its range.
    pub fn sanitized(mut self) -> Self {
        self.volume = param(self.volume, 0.0, 1.0, 1.0);
        self.eq.gains = self.eq.gains.map(|g| param(g, -MAX_BAND_DB, MAX_BAND_DB, 0.0));
        self.eq.preamp = param(self.eq.preamp, -MAX_PREAMP_DB, MAX_PREAMP_DB, 0.0);
        self.vocal.amount = param(self.vocal.amount, 0.0, 1.0, 1.0);
        let s = &mut self.spatial;
        s.azimuth = if s.azimuth.is_finite() { s.azimuth.rem_euclid(360.0) } else { 0.0 };
        s.elevation = param(s.elevation, -90.0, 90.0, 0.0);
        s.orbit = param(s.orbit, -2.0, 2.0, 0.0);
        s.mix = param(s.mix, 0.0, 1.0, 1.0);
        self.crossfeed.cutoff = param(self.crossfeed.cutoff, 200.0, 2000.0, 700.0);
        self.crossfeed.level = param(self.crossfeed.level, -24.0, -1.0, -6.0);
        self.reverb.room = param(self.reverb.room, 0.0, 1.0, 0.4);
        self.reverb.damping = param(self.reverb.damping, 0.0, 1.0, 0.5);
        self.reverb.mix = param(self.reverb.mix, 0.0, 1.0, 0.2);
        self
    }

    /// Whether going from `self` to `other` turns an effect on or off.
    pub fn switches(&self, other: &Settings) -> bool {
        let key = |s: &Settings| {
            let mode = s.vocal.mode;
            let on = [s.spatial.enabled, s.crossfeed.enabled, s.reverb.enabled, s.compressor];
            (s.enabled, mode, on)
        };
        key(self) != key(other)
    }

    pub fn to_words(self) -> [f32; WORDS] {
        let flag = |b: bool| if b { 1.0 } else { 0.0 };
        let Settings { enabled, volume, eq, vocal, spatial, crossfeed, reverb, compressor } = self;
        let mode = match vocal.mode {
            Mode::Off => 0.0,
            Mode::Reduce => 1.0,
            Mode::Focus => 2.0,
        };
        let mut words = [0.0; WORDS];
        words[..BANDS].copy_from_slice(&eq.gains);
        words[BANDS..].copy_from_slice(&[
            flag(enabled),
            volume,
            eq.preamp,
            mode,
            vocal.amount,
            flag(spatial.enabled),
            spatial.azimuth,
            spatial.elevation,
            spatial.orbit,
            spatial.mix,
            flag(crossfeed.enabled),
            crossfeed.cutoff,
            crossfeed.level,
            flag(reverb.enabled),
            reverb.room,
            reverb.damping,
            reverb.mix,
            flag(compressor),
        ]);
        words
    }

    pub fn from_words(words: &[f32; WORDS]) -> Self {
        let mut gains = [0.0; BANDS];
        gains.copy_from_slice(&words[..BANDS]);
        let w = &words[BANDS..];
        let flag = |i: usize| w[i] != 0.0;
        Settings {
            enabled: flag(0),
            volume: w[1],
            eq: Eq { gains, preamp: w[2] },
            vocal: Vocal {
                mode: match w[3] as u32 {
                    1 => Mode::Reduce,
                    2 => Mode::Focus,
                    _ => Mode::Off,
                },
                amount: w[4],
            },
            spatial: Spatial {
                enabled: flag(5),
                azimuth: w[6],
                elevation: w[7],
                orbit: w[8],
                mix: w[9],
            },
            crossfeed: Crossfeed { enabled: flag(10), cutoff: w[11], level: w[12] },
            reverb: Reverb { enabled: flag(13), room: w[14], damping: w[15], mix: w[16] },
            compressor: flag(17),
        }
    }
}
