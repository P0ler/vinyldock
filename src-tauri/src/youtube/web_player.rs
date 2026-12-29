// SPDX-License-Identifier: GPL-3.0-or-later
//! Where a song is played from first, once signed in to Spotify: Spotify's own
//! web player in an Edge of its own (`browser.rs`) with no window. `bridge.js`,
//! copied from ryotunes, talks to the player on the page; driving it and signing
//! it in from the app's own Spotify sign-in follow ryotunes too. The sound does
//! not pass through vinyldock's effects.

use super::browser::Browser;
use serde_json::Value;
use std::sync::atomic::{AtomicU32, AtomicU64, Ordering::SeqCst};
use std::sync::{Mutex, MutexGuard};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager};

const HOME: &str = "https://open.spotify.com/";
/// How often the page is looked at, and how long it is given to start a song.
const LOOK: Duration = Duration::from_millis(500);
const QUICK: Duration = Duration::from_millis(100);
const TRIES: u32 = 30;
/// Keeps what the bridge says until it is asked for.
const OUTBOX: &str = r#"window.ryotunesOut = [];
window.ryotunesEmit = (message) => {
  if (message.includes('"type":"ready"')) window.ryotunesReady = true;
  window.ryotunesOut.push(message);
};"#;
const BRIDGE: &str = include_str!("bridge.js");

/// Whether the loaded page can be asked to play.
const READY: &str = r#"location.host !== "open.spotify.com" ? "away" :
  document.querySelector('[data-testid="login-button"]') ? "out" :
  document.querySelector('[data-testid="user-widget-link"]') && window.ryotunesReady ? "ready" : "wait""#;

const SIGNED: &str = r#"location.host === "open.spotify.com"
  && !!document.querySelector('[data-testid="user-widget-link"]')"#;

const HEARD: &str = "window.ryotunes?.push(), (window.ryotunesOut ?? []).splice(0)";

#[derive(Clone, Copy)]
pub struct State {
    pub playing: bool,
    pub position: f64,
    pub duration: f64,
    seen: Instant,
}

static STATE: Mutex<Option<State>> = Mutex::new(None);
/// The song asked for and Spotify's id of what is playing for it.
static TRACK: Mutex<Option<(String, String)>> = Mutex::new(None);
/// Goes up whenever the song being watched is given up.
static WATCHED: AtomicU64 = AtomicU64::new(0);
/// Held while the page is being made ready.
static PREPARING: Mutex<()> = Mutex::new(());
/// The one Edge, with no window.
static BROWSER: Mutex<Option<Browser>> = Mutex::new(None);
/// The volume slider's position, as `f32` bits, for the next song too.
static VOLUME: AtomicU32 = AtomicU32::new(0x3f80_0000);

fn held() -> MutexGuard<'static, Option<State>> {
    STATE.lock().unwrap_or_else(|e| e.into_inner())
}

fn browser() -> MutexGuard<'static, Option<Browser>> {
    BROWSER.lock().unwrap_or_else(|e| e.into_inner())
}

/// Spotify's id for the song `title`, while the web player is playing it.
pub fn track_id(title: &str) -> Option<String> {
    held().as_ref()?;
    let track = TRACK.lock().unwrap_or_else(|e| e.into_inner());
    track.as_ref().filter(|(asked, _)| asked == title).map(|(_, id)| id.clone())
}

fn ask(script: &str) -> Option<Value> {
    browser().as_mut()?.eval(script)
}

fn go(address: &str) -> bool {
    browser().as_mut().is_some_and(|running| running.navigate(address))
}

/// Closes Edge, if it is up.
pub fn shutdown() {
    if let Some(running) = browser().take() {
        running.close();
    }
}

fn profile(app: &AppHandle) -> Result<std::path::PathBuf, String> {
    Ok(app.path().app_data_dir().map_err(|e| e.to_string())?.join("spotify-player"))
}

/// Signing out of Spotify signs the player out too.
pub fn forget(app: &AppHandle) {
    stop();
    shutdown();
    if let Ok(profile) = profile(app) {
        let _ = std::fs::remove_dir_all(profile);
    }
}

/// Edge, starting it if need be.
fn start(app: &AppHandle) -> Result<(), String> {
    let mut held = browser();
    if held.as_mut().is_some_and(Browser::running) {
        return Ok(());
    }
    if let Some(old) = held.take() {
        old.close();
    }
    let mut running = Browser::start(&profile(app)?)?;
    running.on_every_page(&format!("{OUTBOX}\n{BRIDGE}"));
    *held = Some(running);
    Ok(())
}

/// Signs the page in with a one-time link made from the app's own sign-in, the
/// way Spotify's desktop app signs a browser in: no password is asked for.
fn sign_in(app: &AppHandle, wanted: &dyn Fn() -> bool) -> Result<(), String> {
    let app = app.clone();
    let asked = std::thread::spawn(move || tauri::async_runtime::block_on(crate::spotify::web_sign_in(&app)));
    let link = asked.join().map_err(|_| "the Spotify sign-in failed")??;
    go(&link);
    for _ in 0..TRIES {
        std::thread::sleep(LOOK);
        if !wanted() || ask(SIGNED) == Some(Value::Bool(true)) {
            return Ok(());
        }
    }
    Err("Spotify did not sign its player in".into())
}

/// Has Edge up with Spotify loaded and signed in. It is kept that way, so a
/// song does not wait for a page to load.
fn prepare(app: &AppHandle, wanted: &dyn Fn() -> bool) -> Result<(), String> {
    let _one = PREPARING.lock().unwrap_or_else(|e| e.into_inner());
    start(app)?;
    let (mut signed, mut sent) = (false, false);
    for _ in 0..TRIES * 5 {
        if !wanted() {
            return Ok(());
        }
        match ask(READY).as_ref().and_then(Value::as_str) {
            Some("ready") => return Ok(()),
            Some("out") if !signed => {
                signed = true;
                sign_in(app, wanted)?;
                sent = false;
            }
            Some("away") if !sent => sent = go(HOME),
            _ => {}
        }
        std::thread::sleep(QUICK);
    }
    shutdown(); // Something is wrong with it: a fresh one next time.
    Err("Spotify's player did not load".into())
}

/// Gets the player ready before the first song asks for it.
pub fn warm(app: &AppHandle) {
    let app = app.clone();
    std::thread::spawn(move || {
        if crate::spotify::spotify_status(app.clone()) {
            if let Err(error) = prepare(&app, &|| true) {
                eprintln!("spotify web player: {error}");
            }
        }
    });
}

/// Spotify's id of the song, asked through the app's own sign-in.
fn find(app: &AppHandle, title: &str, artist: &str) -> Result<String, String> {
    let (app, words) = (app.clone(), format!("{title} {artist}"));
    let asked = std::thread::spawn(move || tauri::async_runtime::block_on(crate::spotify::find_track(&app, &words)));
    asked.join().map_err(|_| "the Spotify search failed")?
}

/// The latest of what the bridge says of the player, with the song it is on.
fn read(uri: &str) -> Option<(State, bool)> {
    let said = ask(HEARD)?;
    let last = said.as_array()?.iter().rev().find_map(|message| {
        let message: Value = serde_json::from_str(message.as_str()?).ok()?;
        (message["type"] == "state").then_some(message)
    })?;
    // Spotify goes on to songs of its own choosing: that is the end of ours.
    let moved_on = last["uri"] != uri && last["ad"] != true && last["mine"] != true;
    let state = State {
        playing: last["paused"] == false,
        position: last["position"].as_f64()?,
        duration: last["duration"].as_f64()?,
        seen: Instant::now(),
    };
    Some((state, moved_on))
}

/// Finds the song and plays it. `wanted` turns false if another is chosen.
pub fn play(app: &AppHandle, id: &str, title: &str, artist: &str, wanted: &dyn Fn() -> bool) -> Result<(), String> {
    if !crate::spotify::spotify_status(app.clone()) {
        return Err("not signed in to Spotify".into());
    }
    // The search runs while the player is made ready.
    let found = std::thread::scope(|scope| {
        let found = scope.spawn(|| match id.starts_with("spotify:track:") || id.starts_with("spotify:episode:") {
            true => Ok(id.to_string()),
            false => find(app, title, artist),
        });
        prepare(app, &|| true).and_then(|()| found.join().map_err(|_| "the Spotify search failed".to_string())?)
    });
    let uri = found?;
    if !wanted() {
        return Ok(());
    }
    let level = f32::from_bits(VOLUME.load(SeqCst));
    let asked = serde_json::to_string(&uri).map_err(|e| e.to_string())?;
    ask(&format!("window.ryotunes.volume({level}); window.ryotunes.play({asked}, 0); true"));
    for _ in 0..TRIES * 5 {
        std::thread::sleep(QUICK);
        if !wanted() {
            ask("window.ryotunes.pause(); true");
            return Ok(());
        }
        if let Some((state, _)) = read(&uri).filter(|(state, moved_on)| state.playing && !moved_on) {
            *held() = Some(state);
            // Only a track has lyrics of Spotify's own to ask for.
            let track = uri.strip_prefix("spotify:track:").map(|id| (title.to_string(), id.to_string()));
            *TRACK.lock().unwrap_or_else(|e| e.into_inner()) = track;
            // The lyrics are asked for again: Spotify's own can be had now.
            let _ = app.emit_to("main", "web-player-playing", ());
            watch(uri, WATCHED.fetch_add(1, SeqCst) + 1);
            return Ok(());
        }
    }
    // It may yet start: leaving the page sees that it does not.
    go("about:blank");
    Err("the Spotify web player did not start the song".into())
}

fn watch(uri: String, mine: u64) {
    std::thread::spawn(move || {
        while WATCHED.load(SeqCst) == mine {
            std::thread::sleep(LOOK * 2);
            let Some((mut state, moved_on)) = read(&uri) else { continue };
            if WATCHED.load(SeqCst) != mine {
                break;
            }
            // Stopped at the end, before Spotify goes on to a song of its own.
            let ended = moved_on || (state.duration > 0.0 && state.position >= state.duration - 1.5);
            if ended {
                if let Some(last) = held().filter(|_| moved_on) {
                    state.duration = last.duration;
                }
                ask("window.ryotunes.pause(); true");
                state.playing = false;
                state.position = state.duration;
            }
            *held() = Some(state);
            if ended {
                break;
            }
        }
    });
}

/// Where the song is now, carried on from the last look.
pub fn state() -> Option<State> {
    let mut state = (*held())?;
    if state.playing {
        state.position = (state.position + state.seen.elapsed().as_secs_f64()).min(state.duration);
    }
    Some(state)
}

pub fn toggle() -> bool {
    let Some(state) = state() else { return false };
    let call = if state.playing { "pause" } else { "resume" };
    ask(&format!("window.ryotunes.{call}(); true")).is_some()
}

pub fn volume(to: f32) {
    let to = to.clamp(0.0, 1.0);
    VOLUME.store(to.to_bits(), SeqCst);
    if state().is_some() {
        std::thread::spawn(move || ask(&format!("window.ryotunes.volume({to}); true")));
    }
}

pub fn seek(seconds: f64) -> bool {
    let Some(mut state) = state() else {
        return false;
    };
    let seconds = seconds.clamp(0.0, state.duration);
    if ask(&format!("window.ryotunes.seek({seconds}); true")).is_none() {
        return false;
    }
    state.position = seconds;
    state.seen = Instant::now();
    *held() = Some(state);
    true
}

/// Silences the web player and forgets its song.
pub fn stop() {
    WATCHED.fetch_add(1, SeqCst);
    if held().take().is_some() {
        ask("window.ryotunes?.pause(); true");
    }
}
