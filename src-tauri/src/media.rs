//! Reads and controls the current song: vinyldock's own, or on Windows the one
//! another app is playing.

use crate::youtube;
use serde::{Deserialize, Serialize};
use tauri::AppHandle;

#[cfg_attr(windows, path = "media_windows.rs")]
#[cfg_attr(not(windows), path = "media_none.rs")]
mod system;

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

#[cfg(windows)]
/// What a browser is playing is usually a video, not a song.
fn is_browser(app: &str) -> bool {
    let app = app.to_ascii_lowercase();
    // The last is the id Firefox goes by.
    ["chrome", "msedge", "firefox", "brave", "opera", "vivaldi", "308046b0af4a39cb"].iter().any(|name| app.contains(name))
}

#[tauri::command(async)]
pub fn now_playing(app: AppHandle) -> Result<Option<Track>, String> {
    // While vinyldock is the player, it knows better than the system.
    if let Some(track) = youtube::now_playing(&app) {
        return Ok(Some(track));
    }
    system::track()
}

/// Cover art as a data URL. Many sources have none, which is not an error.
#[tauri::command(async)]
pub fn artwork(app: AppHandle) -> Result<Option<String>, String> {
    let ours = youtube::now_playing(&app).and_then(|_| youtube::cover());
    if let Some(url) = ours {
        return Ok(crate::artwork::data_url(&url));
    }
    system::cover()
}

/// Returns whether the player accepted the command.
#[tauri::command(async)]
pub fn control(app: AppHandle, action: Action) -> Result<bool, String> {
    match youtube::control(&app, &action) {
        Some(accepted) => Ok(accepted),
        None => system::control(action),
    }
}

/// Jumps within the current song. Returns whether the player accepted it.
#[tauri::command(async)]
pub fn seek(app: AppHandle, position_ms: i64) -> Result<bool, String> {
    match youtube::seek(&app, position_ms) {
        Some(accepted) => Ok(accepted),
        None => system::seek(position_ms),
    }
}

#[cfg(all(test, windows))]
mod tests {
    use super::is_browser;

    #[test]
    fn leaves_browsers_out() {
        assert!(is_browser("MSEdge") && is_browser("Chrome") && is_browser("308046B0AF4A39CB"));
        assert!(!is_browser("Spotify.exe") && !is_browser("AppleInc.AppleMusicWin_nzyj5cx40ttqa!App"));
    }
}
