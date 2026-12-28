//! The file picker for the local player.

use tauri::AppHandle;
use tauri_plugin_dialog::DialogExt;

/// Asks for audio files. An empty list means the dialog was cancelled.
#[tauri::command(async)]
pub fn pick_files(app: AppHandle) -> Vec<String> {
    app.dialog()
        .file()
        .add_filter("Audio", &["mp3", "flac", "m4a"])
        .blocking_pick_files()
        .unwrap_or_default()
        .into_iter()
        .filter_map(|file| file.into_path().ok())
        .map(|path| path.to_string_lossy().into_owned())
        .collect()
}
