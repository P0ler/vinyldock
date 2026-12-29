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
/// Goes up at each search, so that only the latest may silence the page.
static SEARCHED: AtomicU64 = AtomicU64::new(0);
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
    if !crate::spotify::spotify_status(app.clone()) {
        return Err("not signed in to Spotify".into());
    }
    start(app)?;
    let mine = SEARCHED.fetch_add(1, SeqCst) + 1;
    if !go(search(title, artist).ok_or("bad search")?.as_str()) {
        shutdown(); // It no longer answers: a fresh one next time.
        return Err("the Spotify player stopped answering".into());
    }
    let path = serde_json::to_string(&format!("/search/{title} {artist}/tracks")).map_err(|e| e.to_string())?;
    let find = format!("{FIRST_FOUND}({path})");
    let mut uri: Option<String> = None;
    let mut signed = false;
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
                Some("out") if !signed => {
                    signed = true;
                    sign_in(app, wanted)?;
                    if wanted() {
                        go(search(title, artist).ok_or("bad search")?.as_str());
                    }
                }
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
