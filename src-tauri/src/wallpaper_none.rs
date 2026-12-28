//! Live wallpaper draws behind the Windows desktop icons; elsewhere there is none.

pub fn is_active() -> bool {
    false
}

#[tauri::command]
pub fn set_wallpaper(_app: tauri::AppHandle, enabled: bool) -> Result<(), String> {
    if enabled {
        return Err("Live wallpaper works only on Windows".into());
    }
    Ok(())
}
