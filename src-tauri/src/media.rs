//! Reads and controls the current song through Windows media controls.

use crate::youtube;
use tauri::AppHandle;
use base64::{engine::general_purpose::STANDARD, Engine};
use serde::{Deserialize, Serialize};
use std::time::{SystemTime, UNIX_EPOCH};
use windows::Media::Control::{
    GlobalSystemMediaTransportControlsSession as Session,
    GlobalSystemMediaTransportControlsSessionManager as SessionManager,
    GlobalSystemMediaTransportControlsSessionPlaybackStatus as Status,
};
use windows::Storage::Streams::DataReader;

/// 100-nanosecond ticks per millisecond, the unit Windows uses for time.
const TICKS_PER_MS: i64 = 10_000;
/// Milliseconds between 1601-01-01 (Windows epoch) and 1970-01-01 (Unix epoch).
const EPOCH_GAP_MS: i64 = 11_644_473_600_000;
const MAX_ARTWORK_BYTES: u64 = 8 * 1024 * 1024;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Track {
    pub title: String,
    pub artist: String,
    pub album: String,
    pub app: String,
    pub playing: bool,
    pub position_ms: i64,
    pub duration_ms: i64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Action {
    Toggle,
    Next,
    Previous,
}

/// What a browser is playing is usually a video, not a song.
fn is_browser(app: &str) -> bool {
    let app = app.to_ascii_lowercase();
    // The last is the id Firefox goes by.
    ["chrome", "msedge", "firefox", "brave", "opera", "vivaldi", "308046b0af4a39cb"].iter().any(|name| app.contains(name))
}

/// The session Windows considers current, unless it is a web browser's.
fn current_session() -> Result<Option<Session>, String> {
    let manager = SessionManager::RequestAsync()
        .and_then(|op| op.get())
        .map_err(|e| e.to_string())?;
    // Windows returns an error here when no app has a media session.
    let other_apps = |s: &Session| s.SourceAppUserModelId().is_ok_and(|id| !is_browser(&id.to_string()));
    Ok(manager.GetCurrentSession().ok().filter(other_apps))
}

/// Windows reports the position as of its last update, so add the time since then.
fn live_position(position: i64, duration: i64, updated: i64, now: i64, playing: bool) -> i64 {
    let elapsed = if playing && updated > 0 {
        (now - updated).max(0)
    } else {
        0
    };
    let live = (position + elapsed).max(0);
    if duration > 0 {
        live.min(duration)
    } else {
        live
    }
}

fn now_ms() -> i64 {
    let unix = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0);
    unix + EPOCH_GAP_MS
}

fn read_track(session: &Session) -> windows::core::Result<Track> {
    let props = session.TryGetMediaPropertiesAsync()?.get()?;
    let playing = session.GetPlaybackInfo()?.PlaybackStatus()? == Status::Playing;
    let timeline = session.GetTimelineProperties()?;
    let start = timeline.StartTime()?.Duration;
    let duration = (timeline.EndTime()?.Duration - start) / TICKS_PER_MS;
    let position = (timeline.Position()?.Duration - start) / TICKS_PER_MS;
    let updated = timeline.LastUpdatedTime()?.UniversalTime / TICKS_PER_MS;

    Ok(Track {
        title: props.Title()?.to_string(),
        artist: props.Artist()?.to_string(),
        album: props.AlbumTitle()?.to_string(),
        app: session.SourceAppUserModelId()?.to_string(),
        playing,
        position_ms: live_position(position, duration, updated, now_ms(), playing),
        duration_ms: duration.max(0),
    })
}

fn read_artwork(session: &Session) -> windows::core::Result<Option<String>> {
    let props = session.TryGetMediaPropertiesAsync()?.get()?;
    let stream = props.Thumbnail()?.OpenReadAsync()?.get()?;
    let size = stream.Size()?;
    if size == 0 || size > MAX_ARTWORK_BYTES {
        return Ok(None);
    }
    let reader = DataReader::CreateDataReader(&stream.GetInputStreamAt(0)?)?;
    let loaded = reader.LoadAsync(size as u32)?.get()?;
    let mut bytes = vec![0u8; loaded as usize];
    reader.ReadBytes(&mut bytes)?;
    let mime = stream.ContentType()?.to_string();
    Ok(Some(format!("data:{mime};base64,{}", STANDARD.encode(bytes))))
}

#[tauri::command(async)]
pub fn now_playing(app: AppHandle) -> Result<Option<Track>, String> {
    // While vinyldock is the player, it knows better than Windows.
    if let Some(track) = youtube::now_playing(&app) {
        return Ok(Some(track));
    }
    match current_session()? {
        Some(session) => read_track(&session).map(Some).map_err(|e| e.to_string()),
        None => Ok(None),
    }
}

/// Cover art as a data URL. Many sources have none, which is not an error.
#[tauri::command(async)]
pub fn artwork(app: AppHandle) -> Result<Option<String>, String> {
    let ours = youtube::now_playing(&app).and_then(|_| youtube::cover());
    if let Some(url) = ours {
        return Ok(crate::artwork::data_url(&url));
    }
    Ok(current_session()?.and_then(|s| read_artwork(&s).ok().flatten()))
}

/// Returns whether the player accepted the command.
#[tauri::command(async)]
pub fn control(app: AppHandle, action: Action) -> Result<bool, String> {
    let ours = youtube::control(&app, &action);
    if let Some(accepted) = ours {
        return Ok(accepted);
    }
    let Some(session) = current_session()? else {
        return Ok(false);
    };
    let request = match action {
        Action::Toggle => session.TryTogglePlayPauseAsync(),
        Action::Next => session.TrySkipNextAsync(),
        Action::Previous => session.TrySkipPreviousAsync(),
    };
    request.and_then(|op| op.get()).map_err(|e| e.to_string())
}

/// The player's own timeline position, in ticks, for a place in the song.
fn seek_ticks(start: i64, end: i64, position_ms: i64) -> i64 {
    let ticks = start.saturating_add(position_ms.max(0).saturating_mul(TICKS_PER_MS));
    ticks.min(end.max(start))
}

/// Jumps within the current song. Returns whether the player accepted it.
#[tauri::command(async)]
pub fn seek(app: AppHandle, position_ms: i64) -> Result<bool, String> {
    let ours = youtube::seek(&app, position_ms);
    if let Some(accepted) = ours {
        return Ok(accepted);
    }
    let Some(session) = current_session()? else {
        return Ok(false);
    };
    session
        .GetTimelineProperties()
        .and_then(|timeline| {
            let start = timeline.StartTime()?.Duration;
            let end = timeline.EndTime()?.Duration;
            session.TryChangePlaybackPositionAsync(seek_ticks(start, end, position_ms))
        })
        .and_then(|op| op.get())
        .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::{is_browser, live_position, seek_ticks};

    #[test]
    fn leaves_browsers_out() {
        assert!(is_browser("MSEdge") && is_browser("Chrome") && is_browser("308046B0AF4A39CB"));
        assert!(!is_browser("Spotify.exe") && !is_browser("AppleInc.AppleMusicWin_nzyj5cx40ttqa!App"));
    }

    #[test]
    fn seeks_from_the_timeline_start_and_stops_at_its_end() {
        assert_eq!(seek_ticks(50, 90_000_000, 2_000), 20_000_050);
        assert_eq!(seek_ticks(0, 90_000_000, 60_000), 90_000_000);
        assert_eq!(seek_ticks(0, 90_000_000, -5), 0);
    }

    #[test]
    fn advances_only_while_playing() {
        assert_eq!(live_position(1_000, 9_000, 500, 2_500, true), 3_000);
        assert_eq!(live_position(1_000, 9_000, 500, 2_500, false), 1_000);
    }

    #[test]
    fn stays_within_the_track() {
        assert_eq!(live_position(8_000, 9_000, 1, 60_000, true), 9_000);
        assert_eq!(live_position(-5, 0, 0, 100, true), 0);
    }
}
