//! Where a song is played from first, once set up: Spotify's own web player inside
//! the main window, signed in by the person, then kept out of sight and
//! searched and pressed for them. Its
//! sound does not pass through vinyldock's effects or volume. The page is given
//! no way into the app, and what it says is only read as text and numbers.

use serde_json::Value;
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering::SeqCst};
use std::sync::{mpsc, Mutex, MutexGuard};
use std::time::{Duration, Instant};
use tauri::webview::WebviewBuilder;
use tauri::{AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, Url, Webview, WebviewUrl};

const LABEL: &str = "spotify-web";
const HOME: &str = "https://open.spotify.com/";
/// Height left above the page for the window's buttons and the Done bar.
const TOP: f64 = 80.0;
/// Whether the person is looking at the page.
static SHOWN: AtomicBool = AtomicBool::new(false);
/// How often the page is looked at, and how long it is given to start a song.
const LOOK: Duration = Duration::from_millis(500);
const TRIES: u32 = 30;

const PRESS_FIRST: &str = r#"((wanted) => {
  if (document.querySelector('[data-testid="login-button"]')) return "out";
  const row = decodeURIComponent(location.pathname) === wanted && document.querySelector('[data-testid="tracklist-row"]');
  const button = row && row.querySelector('button'); // The first one plays, in any language.
  if (!button) return "wait";
  button.click();
  return "ok";
})"#;

/// Spotify's page keeps its player in a registry of services reachable through
/// its React tree. Talking to it is steadier than pressing buttons. The idea is
/// the one ryotunes (and Myspoti before it) uses; this code is our own.
const BRIDGE: &str = r#"window.vdSpotify ??= (() => {
  const root = document.getElementById("main");
  const nodes = root ? [root, ...root.querySelectorAll("*")] : [];
  let fiber;
  for (const node of nodes) {
    const key = Object.keys(node).find((name) => name.startsWith("__reactContainer$"));
    if (key) { fiber = node[key]; break; }
  }
  const queue = fiber ? [fiber] : [];
  while (queue.length) {
    const at = queue.pop();
    const platform = at.memoizedProps?.value;
    if (typeof platform?.getRegistry === "function") {
      try {
        const registry = platform.getRegistry();
        const get = (name) => registry.resolve([...registry._map.keys()].find((key) => key?.description === name));
        return { player: get("PlayerAPI"), playback: get("PlaybackAPI"), devices: get("ConnectDevicesAPI") };
      } catch { return undefined; }
    }
    if (at.child) queue.push(at.child);
    if (at.sibling) queue.push(at.sibling);
  }
})();"#;

/// Runs `body` with `spotify`, the player, or gives `null` while there is none.
fn player(body: &str) -> String {
    format!("(() => {{ {BRIDGE} const spotify = window.vdSpotify; if (!spotify) return null; {body} }})()")
}

const READ: &str = r#"const state = spotify.player.getState();
if (!state?.item) return null;
const gone = state.isPaused || state.isBuffering ? 0 : (Date.now() - state.timestamp) * (state.speed || 1);
const duration = (state.duration || state.item.duration?.milliseconds || 0) / 1000;
return { playing: !state.isPaused, position: Math.min((state.positionAsOfTimestamp + gone) / 1000, duration), duration };"#;

const TOGGLE: &str = "spotify.player.getState()?.isPaused ? spotify.player.resume() : spotify.player.pause(); return true;";
const PAUSE: &str = "spotify.player.pause(); return true;";

/// Only for sound from this app: never the volume of a phone or a speaker.
fn loudness(to: f32) -> String {
    player(&format!(
        "const away = spotify.devices?.getDevices().some((d) => d.isActive && !d.isLocal); if (!away) spotify.playback.setVolume({to}); return true;"
    ))
}

/// The volume slider's position, as `f32` bits, for the next song too.
static VOLUME: AtomicU32 = AtomicU32::new(0x3f80_0000);

pub fn volume(app: &AppHandle, to: f32) {
    let to = to.clamp(0.0, 1.0);
    VOLUME.store(to.to_bits(), SeqCst);
    if let (Some(page), Some(_)) = (app.get_webview(LABEL), state()) {
        let _ = page.eval(loudness(to));
    }
}

pub fn seek(app: &AppHandle, seconds: f64) -> bool {
    let (Some(page), Some(mut state)) = (app.get_webview(LABEL), state()) else {
        return false;
    };
    let seconds = seconds.clamp(0.0, state.duration);
    let script = player(&format!("spotify.player.seekTo({}); return true;", (seconds * 1000.0) as u64));
    if page.eval(script).is_err() {
        return false;
    }
    state.position = seconds;
    state.seen = Instant::now();
    *held() = Some(state);
    true
}

const SIGNED: &str = r#"location.host === "open.spotify.com" && (
  document.querySelector('[data-testid="user-widget-link"]') ? "in" :
  document.querySelector('[data-testid="login-button"]') ? "out" : "wait")"#;

/// While the sign-in page is up: once the person is in, it goes away by itself.
fn close_when_signed_in(app: AppHandle, page: Webview) {
    std::thread::spawn(move || {
        let mut was_out = false;
        while SHOWN.load(SeqCst) {
            std::thread::sleep(LOOK * 2);
            match ask(&page, SIGNED).as_ref().and_then(Value::as_str) {
                Some("out") => was_out = true,
                Some("in") if was_out => {
                    web_player_close(app.clone());
                    let _ = app.emit_to("main", "web-player-signed-in", ());
                }
                _ => {}
            }
        }
    });
}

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

/// Spotify's id for the song `title`, while the web player is playing it.
pub fn track_id(title: &str) -> Option<String> {
    held().as_ref()?;
    let track = TRACK.lock().unwrap_or_else(|e| e.into_inner());
    track.as_ref().filter(|(asked, _)| asked == title).map(|(_, id)| id.clone())
}
/// Goes up whenever the song being watched is given up.
static WATCHED: AtomicU64 = AtomicU64::new(0);
/// Goes up at each search, so that only the latest may silence the page.
static SEARCHED: AtomicU64 = AtomicU64::new(0);

fn held() -> MutexGuard<'static, Option<State>> {
    STATE.lock().unwrap_or_else(|e| e.into_inner())
}

/// Written once the person has opened the window to sign in.
fn marker(app: &AppHandle) -> Option<std::path::PathBuf> {
    Some(app.path().app_data_dir().ok()?.join("web-player"))
}

/// The page, added to the main window out of sight the first time it is needed.
fn page(app: &AppHandle) -> Result<Webview, String> {
    if let Some(page) = app.get_webview(LABEL) {
        return Ok(page);
    }
    let main = app.get_window("main").ok_or("main window is missing")?;
    let home = Url::parse(HOME).map_err(|e| e.to_string())?;
    let page = main
        .add_child(
            WebviewBuilder::new(LABEL, WebviewUrl::External(home)),
            LogicalPosition::new(-4000.0, TOP),
            LogicalSize::new(1000.0, 700.0),
        )
        .map_err(|e| e.to_string())?;
    page.hide().map_err(|e| e.to_string())?;
    Ok(page)
}

/// Keeps the page filling the window below the bar while it is shown.
pub fn fit(app: &AppHandle) {
    if !SHOWN.load(SeqCst) {
        return;
    }
    let (Some(main), Some(page)) = (app.get_window("main"), app.get_webview(LABEL)) else {
        return;
    };
    let (Ok(size), Ok(scale)) = (main.inner_size(), main.scale_factor()) else {
        return;
    };
    let size = size.to_logical::<f64>(scale);
    let _ = page.set_position(LogicalPosition::new(0.0, TOP));
    let _ = page.set_size(LogicalSize::new(size.width, (size.height - TOP).max(0.0)));
}

/// Shows Spotify's page in the app, to sign in.
#[tauri::command(async)]
pub fn web_player_open(app: AppHandle) -> Result<(), String> {
    let page = page(&app)?;
    if let Some(marker) = marker(&app) {
        let _ = marker.parent().map(std::fs::create_dir_all);
        let _ = std::fs::write(marker, "");
    }
    if !SHOWN.swap(true, SeqCst) {
        close_when_signed_in(app.clone(), page.clone());
    }
    fit(&app);
    page.show().and_then(|()| page.set_focus()).map_err(|e| e.to_string())
}

/// Puts the page out of sight again; it stays signed in and can play.
#[tauri::command(async)]
pub fn web_player_close(app: AppHandle) {
    let was_shown = SHOWN.swap(false, SeqCst);
    if let Some(page) = app.get_webview(LABEL) {
        let _ = page.hide();
    }
    if was_shown {
        if let Some(main) = app.get_webview("main") {
            let _ = main.set_focus();
        }
    }
}

fn ask(page: &Webview, script: &str) -> Option<Value> {
    let (answer, heard) = mpsc::channel();
    page.eval_with_callback(script, move |said| drop(answer.send(said))).ok()?;
    serde_json::from_str(&heard.recv_timeout(Duration::from_secs(2)).ok()?).ok()
}

fn read(page: &Webview) -> Option<State> {
    let said = ask(page, &player(READ))?;
    Some(State {
        playing: said["playing"].as_bool()?,
        position: said["position"].as_f64()?,
        duration: said["duration"].as_f64()?,
        seen: Instant::now(),
    })
}

fn search(title: &str, artist: &str) -> Option<Url> {
    let mut url = Url::parse(HOME).ok()?;
    url.path_segments_mut().ok()?.clear().extend(["search", &format!("{title} {artist}"), "tracks"]);
    Some(url)
}

/// Finds the song and plays it. `wanted` turns false if another is chosen.
pub fn play(app: &AppHandle, title: &str, artist: &str, wanted: &dyn Fn() -> bool) -> Result<(), String> {
    if !marker(app).is_some_and(|marker| marker.exists()) {
        return Err("the Spotify web player has not been set up".into());
    }
    let page = page(app)?;
    let mine = SEARCHED.fetch_add(1, SeqCst) + 1;
    page.navigate(search(title, artist).ok_or("bad search")?).map_err(|e| e.to_string())?;
    let path = serde_json::to_string(&format!("/search/{title} {artist}/tracks")).map_err(|e| e.to_string())?;
    let press = format!("{PRESS_FIRST}({path})");
    let mut pressed = false;
    for _ in 0..TRIES {
        std::thread::sleep(LOOK);
        if !wanted() {
            // It may already have been pressed: leaving the page silences it.
            if SEARCHED.load(SeqCst) == mine {
                if let Ok(home) = Url::parse(HOME) {
                    let _ = page.navigate(home);
                }
            }
            return Ok(());
        }
        if !pressed {
            match ask(&page, &press).as_ref().and_then(Value::as_str) {
                Some("ok") => pressed = true,
                Some("out") => return Err("sign in to the Spotify web player first".into()),
                _ => {}
            }
        } else if let Some(state) = read(&page).filter(|state| state.playing) {
            *held() = Some(state);
            let playing = ask(&page, &player("return spotify.player.getState()?.item?.uri ?? null;"));
            *TRACK.lock().unwrap_or_else(|e| e.into_inner()) = playing
                .as_ref()
                .and_then(Value::as_str)
                .and_then(|uri| uri.strip_prefix("spotify:track:"))
                .map(|id| (title.to_string(), id.to_string()));
            // The lyrics are asked for again: Spotify's own can be had now.
            let _ = app.emit_to("main", "web-player-playing", ());
            let _ = page.eval(loudness(f32::from_bits(VOLUME.load(SeqCst))));
            watch(page, WATCHED.fetch_add(1, SeqCst) + 1);
            return Ok(());
        }
    }
    // It may yet start: leaving the page sees that it does not.
    if let Ok(home) = Url::parse(HOME) {
        let _ = page.navigate(home);
    }
    Err("the Spotify web player did not start the song".into())
}

fn watch(page: Webview, mine: u64) {
    std::thread::spawn(move || {
        while WATCHED.load(SeqCst) == mine {
            std::thread::sleep(LOOK * 2);
            let Some(mut state) = read(&page) else { continue };
            if WATCHED.load(SeqCst) != mine {
                break;
            }
            // Stopped at the end, before Spotify goes on to a song of its own.
            let ended = state.duration > 0.0 && state.position >= state.duration - 1.5;
            if ended {
                if state.playing {
                    let _ = page.eval(player(PAUSE));
                }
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

pub fn toggle(app: &AppHandle) -> bool {
    app.get_webview(LABEL).is_some_and(|page| page.eval(player(TOGGLE)).is_ok())
}

/// Silences the web player and forgets its song.
pub fn stop(app: &AppHandle) {
    WATCHED.fetch_add(1, SeqCst);
    if held().take().is_some() {
        if let Some(page) = app.get_webview(LABEL) {
            let _ = page.eval(player(PAUSE));
        }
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
