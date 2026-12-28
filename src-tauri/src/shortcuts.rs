//! System-wide keyboard shortcuts, and the fullscreen command behind the F key.

use crate::media::{self, Action};
use tauri::{AppHandle, Emitter, Manager, WebviewWindow};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

#[derive(Clone, Copy)]
enum Command {
    ShowHide,
    Toggle,
    Next,
    Previous,
    Pill,
    Theme,
}

/// Every global shortcut is Ctrl+Alt+Shift plus one key. Plain Ctrl+Alt is left
/// alone: it is AltGr on many keyboards, and Word and other apps use it.
const KEYS: [(Code, Command); 6] = [
    (Code::KeyV, Command::ShowHide),
    (Code::Space, Command::Toggle),
    (Code::ArrowRight, Command::Next),
    (Code::ArrowLeft, Command::Previous),
    (Code::KeyL, Command::Pill),
    (Code::KeyT, Command::Theme),
];

fn shortcut(code: Code) -> Shortcut {
    Shortcut::new(
        Some(Modifiers::CONTROL | Modifiers::ALT | Modifiers::SHIFT),
        code,
    )
}

/// Adds the plugin and claims the shortcuts. Call once from `setup`. A shortcut
/// another app already holds is skipped, and the rest still work.
pub fn register(app: &tauri::App) -> tauri::Result<()> {
    app.handle().plugin(
        tauri_plugin_global_shortcut::Builder::new()
            .with_handler(|app, pressed, event| {
                if event.state() != ShortcutState::Pressed {
                    return;
                }
                if let Some(&(_, command)) =
                    KEYS.iter().find(|(code, _)| *pressed == shortcut(*code))
                {
                    run(app, command);
                }
            })
            .build(),
    )?;
    for (code, _) in KEYS {
        if let Err(error) = app.global_shortcut().register(shortcut(code)) {
            eprintln!("shortcut Ctrl+Alt+Shift+{code} is unavailable: {error}");
        }
    }
    Ok(())
}

fn run(app: &AppHandle, command: Command) {
    match command {
        Command::ShowHide => show_hide(app),
        Command::Toggle => control(app, Action::Toggle),
        Command::Next => control(app, Action::Next),
        Command::Previous => control(app, Action::Previous),
        // The page owns the pill button and the theme list, so it does these.
        Command::Pill => tell_page(app, "toggle-pill"),
        Command::Theme => tell_page(app, "next-theme"),
    }
}

/// Hides the window only when it is in front; otherwise brings it forward.
fn show_hide(app: &AppHandle) {
    let Some(window) = app.get_webview_window("main") else {
        return;
    };
    let in_front = window.is_visible().unwrap_or(false)
        && !window.is_minimized().unwrap_or(false)
        && window.is_focused().unwrap_or(false);
    let _ = crate::wallpaper::set_wallpaper(app.clone(), false);
    if in_front {
        let _ = window.hide();
    } else {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

/// Windows media calls block, so they run off the main thread.
fn control(app: &AppHandle, action: Action) {
    let app = app.clone();
    std::thread::spawn(move || {
        if let Err(error) = media::control(app, action) {
            eprintln!("media shortcut failed: {error}");
        }
    });
}

fn tell_page(app: &AppHandle, name: &str) {
    if let Err(error) = app.emit_to("main", "shortcut", name) {
        eprintln!("shortcut event failed: {error}");
    }
}

/// Switches the calling window in or out of fullscreen. With `exit_only` it
/// never enters fullscreen, which is what Escape wants. Returns whether the
/// window was fullscreen before.
#[tauri::command]
pub fn toggle_fullscreen(window: WebviewWindow, exit_only: bool) -> Result<bool, String> {
    let full = window.is_fullscreen().map_err(|e| e.to_string())?;
    if exit_only && !full {
        return Ok(false);
    }
    window.set_fullscreen(!full).map_err(|e| e.to_string())?;
    Ok(full)
}
