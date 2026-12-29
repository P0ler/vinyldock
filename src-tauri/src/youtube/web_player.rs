// SPDX-License-Identifier: GPL-3.0-or-later
//! Where a song is played from first, once set up: Spotify's own web player in
//! an Edge of its own (`browser.rs`), shown for signing in and then without a
//! window. `bridge.js`, copied from ryotunes, talks to the player on the page;
//! the way it is driven here follows ryotunes' `engine.go`. The sound does not
//! pass through vinyldock's effects.

use super::browser::Browser;
use serde_json::Value;
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering::SeqCst};
use std::sync::{Mutex, MutexGuard};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager, Url};

const HOME: &str = "https://open.spotify.com/";
/// How often the page is looked at, and how long it is given to start a song.
const LOOK: Duration = Duration::from_millis(500);
const TRIES: u32 = 30;
/// Keeps what the bridge says until it is asked for.
const OUTBOX: &str = "window.ryotunesOut = []; window.ryotunesEmit = (message) => window.ryotunesOut.push(message);";
const BRIDGE: &str = include_str!("bridge.js");

/// The first song of the search that was asked for, as its `spotify:track:` id.
const FIRST_FOUND: &str = r#"((wanted) => {
  if (document.querySelector('[data-testid="login-button"]')) return "out";
  if (decodeURIComponent(location.pathname) !== wanted || !window.ryotunes) return "wait";
  const link = document.querySelector('[data-testid="tracklist-row"] a[href*="/track/"]');
  return link ? "spotify:track:" + link.getAttribute("href").split("/track/")[1].split("?")[0] : "wait";
})"#;

const SIGNED: &str = r#"location.host === "open.spotify.com" && (
  document.querySelector('[data-testid="user-widget-link"]') ? "in" :
  document.querySelector('[data-testid="login-button"]') ? "out" : "wait")"#;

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
/// Goes up at each search, so that only the latest may silence the page.
static SEARCHED: AtomicU64 = AtomicU64::new(0);
/// The one Edge, showing its window while signing in and none while playing.
static BROWSER: Mutex<Option<(Browser, bool)>> = Mutex::new(None);
/// Whether the sign-in window is up.
static SHOWN: AtomicBool = AtomicBool::new(false);
/// The volume slider's position, as `f32` bits, for the next song too.
static VOLUME: AtomicU32 = AtomicU32::new(0x3f80_0000);

fn held() -> MutexGuard<'static, Option<State>> {
    STATE.lock().unwrap_or_else(|e| e.into_inner())
}

fn browser() -> MutexGuard<'static, Option<(Browser, bool)>> {
    BROWSER.lock().unwrap_or_else(|e| e.into_inner())
}

/// Spotify's id for the song `title`, while the web player is playing it.
pub fn track_id(title: &str) -> Option<String> {
    held().as_ref()?;
    let track = TRACK.lock().unwrap_or_else(|e| e.into_inner());
    track.as_ref().filter(|(asked, _)| asked == title).map(|(_, id)| id.clone())
}

fn ask(script: &str) -> Option<Value> {
    browser().as_mut()?.0.eval(script)
}

fn go(address: &str) -> bool {
    browser().as_mut().is_some_and(|(running, _)| running.navigate(address))
}

/// Closes Edge, if it is up.
pub fn shutdown() {
    SHOWN.store(false, SeqCst);
    if let Some((running, _)) = browser().take() {
        running.close();
    }
}

/// The Edge with or without a window, starting it afresh if need be.
fn start(app: &AppHandle, visible: bool) -> Result<(), String> {
    let mut held = browser();
    if held.as_mut().is_some_and(|(running, shown)| *shown == visible && running.running()) {
        return Ok(());
    }
    if let Some((old, _)) = held.take() {
        old.close();
    }
    let profile = app.path().app_data_dir().map_err(|e| e.to_string())?.join("spotify-player");
    let mut running = Browser::start(&profile, visible.then_some(HOME))?;
    if !visible {
        running.on_every_page(&format!("{OUTBOX}\n{BRIDGE}"));
    }
    *held = Some((running, visible));
    Ok(())
}

/// Written once the person has opened the window to sign in.
fn marker(app: &AppHandle) -> Option<std::path::PathBuf> {
    Some(app.path().app_data_dir().ok()?.join("web-player"))
}

/// While the sign-in window is up: once the person is in, it closes by itself.
fn close_when_signed_in(app: AppHandle) {
    std::thread::spawn(move || {
        let mut was_out = false;
        while SHOWN.load(SeqCst) {
            std::thread::sleep(LOOK * 2);
            if !browser().as_mut().is_some_and(|(running, _)| running.running()) {
                SHOWN.store(false, SeqCst);
                break;
            }
            match ask(SIGNED).as_ref().and_then(Value::as_str) {
                Some("out") => was_out = true,
                Some("in") if was_out => {
                    shutdown();
                    let _ = app.emit_to("main", "web-player-signed-in", ());
                }
                _ => {}
            }
        }
    });
}

/// Opens Spotify in its own Edge window, to sign in.
#[tauri::command(async)]
pub fn web_player_open(app: AppHandle) -> Result<(), String> {
    stop();
    shutdown();
    start(&app, true)?;
    if let Some(marker) = marker(&app) {
        let _ = marker.parent().map(std::fs::create_dir_all);
        let _ = std::fs::write(marker, "");
    }
    if !SHOWN.swap(true, SeqCst) {
        close_when_signed_in(app);
    }
    Ok(())
}

fn search(title: &str, artist: &str) -> Option<Url> {
    let mut url = Url::parse(HOME).ok()?;
    url.path_segments_mut().ok()?.clear().extend(["search", &format!("{title} {artist}"), "tracks"]);
    Some(url)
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
pub fn play(app: &AppHandle, title: &str, artist: &str, wanted: &dyn Fn() -> bool) -> Result<(), String> {
    if !marker(app).is_some_and(|marker| marker.exists()) {
        return Err("the Spotify web player has not been set up".into());
    }
    if SHOWN.load(SeqCst) {
        return Err("still signing in to Spotify".into());
    }
    start(app, false)?;
    let mine = SEARCHED.fetch_add(1, SeqCst) + 1;
    if !go(search(title, artist).ok_or("bad search")?.as_str()) {
        shutdown(); // It no longer answers: a fresh one next time.
        return Err("the Spotify player stopped answering".into());
    }
    let path = serde_json::to_string(&format!("/search/{title} {artist}/tracks")).map_err(|e| e.to_string())?;
    let find = format!("{FIRST_FOUND}({path})");
    let mut uri: Option<String> = None;
    for _ in 0..TRIES {
        std::thread::sleep(LOOK);
        if !wanted() {
            // It may already have been asked for: leaving the page silences it.
            if SEARCHED.load(SeqCst) == mine {
                go(HOME);
            }
            return Ok(());
        }
        let Some(uri) = &uri else {
            match ask(&find).as_ref().and_then(Value::as_str) {
                Some("out") => return Err("sign in to the Spotify player first".into()),
                Some(found) if found.starts_with("spotify:track:") => {
                    let level = f32::from_bits(VOLUME.load(SeqCst));
                    let asked = serde_json::to_string(found).map_err(|e| e.to_string())?;
                    ask(&format!("window.ryotunes.volume({level}); window.ryotunes.play({asked}, 0); true"));
                    uri = Some(found.to_string());
                }
                _ => {}
            }
            continue;
        };
        if let Some((state, _)) = read(uri).filter(|(state, moved_on)| state.playing && !moved_on) {
            *held() = Some(state);
            let id = uri.trim_start_matches("spotify:track:").to_string();
            *TRACK.lock().unwrap_or_else(|e| e.into_inner()) = Some((title.to_string(), id));
            // The lyrics are asked for again: Spotify's own can be had now.
            let _ = app.emit_to("main", "web-player-playing", ());
            watch(uri.clone(), WATCHED.fetch_add(1, SeqCst) + 1);
            return Ok(());
        }
    }
    // It may yet start: leaving the page sees that it does not.
    go(HOME);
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

#[cfg(test)]
mod tests {
    use super::search;

    #[test]
    fn a_search_stays_inside_its_own_part_of_the_address() {
        let url = search("AC/DC? #1", "x").unwrap();
        assert_eq!(url.as_str(), "https://open.spotify.com/search/AC%2FDC%3F%20%231%20x/tracks");
    }
}
