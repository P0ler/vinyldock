//! One open MP3 or FLAC file, delivering stereo frames.

use std::fs::File;
use std::path::Path;
use symphonia::core::codecs::audio::{AudioDecoder, AudioDecoderOptions};
use symphonia::core::errors::Error;
use symphonia::core::formats::probe::Hint;
use symphonia::core::formats::{FormatOptions, FormatReader, SeekMode, SeekTo, TrackType};
use symphonia::core::io::{MediaSource, MediaSourceStream};
use symphonia::core::meta::MetadataOptions;
use symphonia::core::units::Time;

pub const EXTENSIONS: [&str; 3] = ["mp3", "flac", "m4a"];
/// Decoded and thrown away before a seek target: an MP3 frame needs the ones
/// before it (bit reservoir and overlap) to come out right.
const PREROLL_S: f64 = 0.2;

pub struct Decoder {
    format: Box<dyn FormatReader>,
    codec: Box<dyn AudioDecoder>,
    track: u32,
    pub rate: u32,
    pub duration: Option<f64>,
    /// Frames to drop to land exactly on a seek target.
    skip_until: i64,
    scratch: Vec<f32>,
}

impl Decoder {
    pub fn open(path: &Path) -> Result<Self, String> {
        let fail = |e: &dyn std::fmt::Display| format!("{}: {e}", path.display());
        // A song still downloading is read as far as it has come.
        let source: Box<dyn MediaSource> = match super::arriving::open(path) {
            Some(growing) => Box::new(growing),
            None => Box::new(File::open(path).map_err(|e| fail(&e))?),
        };
        let stream = MediaSourceStream::new(source, Default::default());
        let mut hint = Hint::new();
        if let Some(ext) = path.extension().and_then(|e| e.to_str()) {
            hint.with_extension(ext);
        }
        let format = symphonia::default::get_probe()
            .probe(&hint, stream, FormatOptions::default(), MetadataOptions::default())
            .map_err(|e| fail(&e))?;
        let track = format.default_track(TrackType::Audio).ok_or_else(|| fail(&"no audio"))?;
        let params = track
            .codec_params
            .as_ref()
            .and_then(|p| p.audio())
            .ok_or_else(|| fail(&"unknown codec"))?;
        let rate = params.sample_rate.filter(|&r| r > 0).ok_or_else(|| fail(&"no sample rate"))?;
        let duration = track.num_frames.map(|n| n as f64 / rate as f64);
        let codec = symphonia::default::get_codecs()
            .make_audio_decoder(params, &AudioDecoderOptions::default())
            .map_err(|e| fail(&e))?;
        let track = track.id;
        Ok(Decoder { format, codec, track, rate, duration, skip_until: 0, scratch: Vec::new() })
    }

    /// Moves to `seconds` and returns the frame number playback will start at.
    pub fn seek(&mut self, seconds: f64) -> Result<u64, String> {
        let end = self.duration.map_or(f64::MAX, |d| (d - 0.05).max(0.0));
        let seconds = if seconds.is_finite() { seconds.max(0.0).min(end) } else { 0.0 };
        let from = (seconds - PREROLL_S).max(0.0);
        let time = Time::try_from_secs_f64(from).ok_or("bad seek time")?;
        let to = SeekTo::Time { time, track_id: Some(self.track) };
        self.format.seek(SeekMode::Accurate, to).map_err(|e| format!("seek: {e}"))?;
        self.codec.reset();
        self.skip_until = (seconds * self.rate as f64).round() as i64;
        Ok(self.skip_until as u64)
    }

    /// Replaces `out` with the next decoded block. False at the end of the file.
    pub fn next_block(&mut self, out: &mut Vec<[f32; 2]>) -> bool {
        out.clear();
        while out.is_empty() {
            let packet = match self.format.next_packet() {
                Ok(Some(p)) => p,
                // A truncated or damaged file ends here.
                Ok(None) | Err(_) => return false,
            };
            if packet.track_id != self.track {
                continue;
            }
            let audio = match self.codec.decode(&packet) {
                Ok(a) => a,
                Err(Error::DecodeError(_) | Error::IoError(_)) => continue,
                Err(_) => return false,
            };
            let channels = audio.spec().channels().count();
            if channels == 0 {
                continue;
            }
            audio.copy_to_vec_interleaved(&mut self.scratch);
            // Timestamps count frames for both formats.
            let first = packet.pts.get() + packet.trim_start.get() as i64;
            let skip = (self.skip_until - first).max(0) as usize;
            // Mono is doubled; beyond stereo only the front pair is kept.
            let right = usize::from(channels > 1);
            out.extend(self.scratch.chunks_exact(channels).skip(skip).map(|f| [f[0], f[right]]));
        }
        true
    }
}
