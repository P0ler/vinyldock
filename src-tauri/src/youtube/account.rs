//! Signing in to the user's own YouTube Music. They type into Google's page in a
//! window of its own, and the cookies stay in the web view's store, where this
//! reads them back to sign requests. vinyldock never sees the password.

use super::api;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, Url, WebviewUrl, WebviewWindowBuilder};

const WINDOW: &str = "signin";
const CHANGED: &str = "account-changed";
const SIGN_IN: &str = "https://accounts.google.com/ServiceLogin?service=youtube&continue=https%3A%2F%2Fmusic.youtube.com%2F";
const SITES: [&str; 3] = ["https://music.youtube.com/", "https://accounts.google.com/", "https://www.google.com/"];

/// Hands the stored sign-in, if there is one, to the requests that follow.
/// Must not run on the main thread: reading cookies waits on it.
pub fn refresh(app: &AppHandle) -> bool {
    let cookies = app
        .get_webview_window("main")
        .and_then(|window| window.cookies_for_url(Url::parse(SITES[0]).ok()?).ok())
        .unwrap_or_default();
    let secret = cookies
        .iter()
        .find(|c| c.name() == "SAPISID" || c.name() == "__Secure-3PAPISID")
        .map(|c| c.value().to_string());
    let header: Vec<String> = cookies.iter().map(|c| format!("{}={}", c.name(), c.value())).collect();
    let signed_in = secret.is_some();
    api::set_account(secret.map(|secret| (header.join("; "), secret)));
    signed_in
}

#[tauri::command(async)]
pub fn account_status(app: AppHandle) -> bool {
    refresh(&app)
}

#[tauri::command(async)]
pub fn account_sign_in(app: AppHandle) -> Result<(), String> {
    if let Some(window) = app.get_webview_window(WINDOW) {
        return window.set_focus().map_err(|e| e.to_string());
    }
    let url = Url::parse(SIGN_IN).map_err(|e| e.to_string())?;
    WebviewWindowBuilder::new(&app, WINDOW, WebviewUrl::External(url))
        .title("Sign in to YouTube Music")
        .inner_size(520.0, 720.0)
        .center()
        .build()
        .map_err(|e| e.to_string())?;
    std::thread::spawn(move || {
        // Until Google has signed them in, or they close the window.
        while let Some(window) = app.get_webview_window(WINDOW) {
            std::thread::sleep(Duration::from_secs(1));
            let arrived = window.url().is_ok_and(|url| url.host_str() == Some("music.youtube.com"));
            if arrived && refresh(&app) {
                let _ = window.close();
                let _ = app.emit(CHANGED, true);
                break;
            }
        }
    });
    Ok(())
}

#[tauri::command(async)]
pub fn account_sign_out(app: AppHandle) -> Result<(), String> {
    let window = app.get_webview_window("main").ok_or("no window")?;
    for site in SITES {
        let url = Url::parse(site).map_err(|e| e.to_string())?;
        for cookie in window.cookies_for_url(url).map_err(|e| e.to_string())? {
            window.delete_cookie(cookie).map_err(|e| e.to_string())?;
        }
    }
    api::set_account(None);
    app.emit(CHANGED, false).map_err(|e| e.to_string())
}

/// The playlists in the signed-in account's library.
#[tauri::command(async)]
pub fn account_playlists(app: AppHandle) -> Result<Vec<api::Card>, String> {
    if !refresh(&app) {
        return Err("Sign in to see your playlists".into());
    }
    api::library_playlists()
}
