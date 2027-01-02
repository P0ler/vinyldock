// No console window in release builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

#[allow(dead_code)] // Some processor settings are not exposed by the player yet.
mod dsp;
mod files;
mod artwork;
mod wave;
mod youtube;
mod update;
mod wordsync;
mod kugou;
mod lyrics;
mod media;
mod player;
mod system_audio;
mod shortcuts;
mod spotify;
mod wallpaper;

use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager, PhysicalPosition, WindowEvent,
};

fn show_window(app: &AppHandle) {
    // Showing the window would break the wallpaper attachment, so leave it first.
    let _ = wallpaper::set_wallpaper(app.clone(), false);
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

/// Show or hide the floating lyric pill, placed at the top centre of the screen.
#[tauri::command]
fn set_pill(app: AppHandle, visible: bool) -> Result<(), String> {
    let pill = app.get_webview_window("pill").ok_or("pill window is missing")?;
    let result = if visible {
        if let (Ok(Some(monitor)), Ok(size)) = (pill.primary_monitor(), pill.outer_size()) {
            let x = (monitor.size().width as i32 - size.width as i32) / 2;
            let origin = monitor.position();
            let _ = pill.set_position(PhysicalPosition::new(origin.x + x, origin.y + 8));
        }
        pill.show()
    } else {
        pill.hide()
    };
    result.map_err(|e| e.to_string())
}

fn build_tray(app: &tauri::App) -> tauri::Result<()> {
    let show = MenuItem::with_id(app, "show", "Show vinyldock", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
    // Behind the desktop icons the window gets no mouse input, so the switch lives here.
    let live = MenuItem::with_id(app, "wallpaper", "Live wallpaper on/off", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&show, &quit])?;
    menu.insert(&live, 1)?;

    let mut tray = TrayIconBuilder::new()
        .tooltip("vinyldock")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "show" => show_window(app),
            "wallpaper" => {
                let enable = !wallpaper::is_active();
                if let Err(error) = wallpaper::set_wallpaper(app.clone(), enable) {
                    eprintln!("live wallpaper failed: {error}");
                }
            }
            "quit" => {
                let _ = wallpaper::set_wallpaper(app.clone(), false);
                app.exit(0);
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_window(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?;
    Ok(())
}

fn main() {
    // Every HTTPS request uses this; it fails only if one is already set.
    // Deprecated only for lacking post-quantum key exchange, which these services do not require.
    #[allow(deprecated)]
    let _ = rustls::crypto::ring::default_provider().install_default();
    tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
        // Starting the app again brings back the window that is already running.
        .plugin(tauri_plugin_single_instance::init(|app, _, _| show_window(app)))
        .plugin(tauri_plugin_dialog::init())
        .manage(player::Player::new())
        .manage(system_audio::SystemAudio::new())
        .setup(|app| {
            build_tray(app)?;
            shortcuts::register(app)?;
            update::check(app.handle());
            youtube::web_player::warm(app.handle());
            Ok(())
        })
        // Closing the window keeps the app in the tray; Quit is in the tray menu.
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.hide();
                if window.label() == "pill" {
                    let _ = window.emit("pill-hidden", ()); // The page keeps the button state.
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            media::now_playing,
            media::artwork,
            media::control,
            media::seek,
            youtube::account::account_status,
            youtube::account::account_sign_in,
            youtube::account::account_sign_out,
            youtube::account::account_add_client,
            youtube::account::account_playlists,
            youtube::spotify::spotify_import,
            spotify::spotify_status,
            spotify::spotify_sign_in,
            spotify::spotify_sign_out,
            spotify::library::spotify_playlists,
            spotify::likes::spotify_like,
            spotify::likes::spotify_liked_ids,
            spotify::search::sp_search,
            spotify::search::sp_premium,
            spotify::artist::sp_artist,
            spotify::home::sp_home,
            spotify::home::sp_tracks,
            youtube::api::yt_search,
            youtube::api::yt_home,
            youtube::api::yt_tracks,
            youtube::youtube_mode,
            youtube::app_volume,
            youtube::youtube_play,
            youtube::youtube_stop,
            lyrics::lyrics,
            artwork::hires_artwork,
            wave::wave_levels,
            set_pill,
            files::pick_files,
            system_audio::commands::system_audio_devices,
            system_audio::commands::system_audio_start,
            system_audio::commands::system_audio_stop,
            system_audio::commands::system_audio_status,
            system_audio::commands::system_audio_spectrum,
            system_audio::commands::system_audio_set,
            player::commands::player_load,
            player::commands::player_enqueue,
            player::commands::player_remove,
            player::commands::player_clear,
            player::commands::player_jump,
            player::commands::player_next,
            player::commands::player_previous,
            player::commands::player_play,
            player::commands::player_pause,
            player::commands::player_toggle,
            player::commands::player_seek,
            player::commands::player_status,
            player::commands::player_spectrum,
            player::commands::player_set_speed,
            player::commands::player_set_volume,
            player::commands::player_set_eq,
            player::commands::player_set_vocal,
            player::commands::player_set_spatial,
            player::commands::player_set_crossfeed,
            player::commands::player_set_reverb,
            player::commands::player_set_compressor,
            player::commands::player_set_ambient,
            shortcuts::toggle_fullscreen,
            wallpaper::set_wallpaper,
            wallpaper::set_overlay,
            wallpaper::wallpaper_image
        ])
        .build(tauri::generate_context!())
        .expect("failed to start vinyldock")
        // The Spotify player's Edge does not outlive the app.
        .run(|_, event| {
            if matches!(event, tauri::RunEvent::Exit) {
                youtube::web_player::shutdown();
            }
        });
}
