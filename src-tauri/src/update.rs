//! Keeps an installed copy up to date from the GitHub releases. A new version
//! is downloaded when the app starts and put in place if no music is on, else
//! at a later start. The installer closes the app and opens it again. Only
//! builds signed with the project's key are accepted.

use crate::{player, youtube};
use tauri::{AppHandle, Manager};
use tauri_plugin_updater::UpdaterExt;

pub fn check(app: &AppHandle) {
    // Only the installed app: the single-file exe has no uninstaller beside it.
    let installed = std::env::current_exe()
        .ok()
        .and_then(|exe| Some(exe.parent()?.join("uninstall.exe").exists()));
    if installed != Some(true) {
        return;
    }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        if let Err(error) = run(&app).await {
            eprintln!("update: {error}");
        }
    });
}

async fn run(app: &AppHandle) -> tauri_plugin_updater::Result<()> {
    let Some(update) = app.updater()?.check().await? else {
        return Ok(());
    };
    let bytes = update.download(|_, _| {}, || {}).await?;
    // Never cut off a song.
    let playing = youtube::now_playing(app).is_some()
        || player::commands::player_status(app.state::<player::Player>()).state == "playing";
    if !playing {
        update.install(bytes)?;
    }
    Ok(())
}
