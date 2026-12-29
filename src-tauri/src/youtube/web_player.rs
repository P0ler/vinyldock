//! The backup when a song cannot be streamed: Spotify's own web player in a
//! hidden window, signed in by the person, searched and pressed for them. Its
//! sound does not pass through vinyldock's effects or volume. The page is given
//! no way into the app, and what it says is only read as text and numbers.

use serde_json::Value;
use std::sync::atomic::{AtomicU64, Ordering::SeqCst};
use std::sync::{mpsc, Mutex, MutexGuard};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

const LABEL: &str = "spotify-web";
const HOME: &str = "https://open.spotify.com/";
/// How often the page is looked at, and how long it is given to start a song.
const LOOK: Duration = Duration::from_millis(500);
const TRIES: u32 = 30;

const PRESS_FIRST: &str = r#"(() => {
  if (document.querySelector('[data-testid="login-button"]')) return "out";
  const row = location.pathname.endsWith("/tracks") && document.querySelector('[data-testid="tracklist-row"]');
  const button = row && row.querySelector('button[aria-label^="Play"]');
  if (!button) return "wait";
  button.click();
  return "ok";
})()"#;

const READ: &str = r#"(() => {
  const of = (id) => document.querySelector(`[data-testid="${id}"]`);
  const seconds = (id) => (of(id)?.textContent ?? "0").split(":").reduce((sum, part) => sum * 60 + Number(part), 0);
  return {
    playing: of("control-button-playpause")?.getAttribute("aria-label") === "Pause",
    position: seconds("playback-position"),
    duration: seconds("playback-duration"),
  };
})()"#;

const PRESS_PAUSE: &str = r#"document.querySelector('[data-testid="control-button-playpause"]')?.click()"#;

#[derive(Clone, Copy)]
pub struct State {
    pub playing: bool,
    pub position: f64,
    pub duration: f64,
    seen: Instant,
}

static STATE: Mutex<Option<State>> = Mutex::new(None);
/// Goes up whenever the song being watched is given up.
static WATCHED: AtomicU64 = AtomicU64::new(0);

fn held() -> MutexGuard<'static, Option<State>> {
    STATE.lock().unwrap_or_else(|e| e.into_inner())
}

/// Written once the person has opened the window to sign in.
fn marker(app: &AppHandle) -> Option<std::path::PathBuf> {
    Some(app.path().app_data_dir().ok()?.join("web-player"))
}

fn window(app: &AppHandle) -> Result<WebviewWindow, String> {
    if let Some(window) = app.get_webview_window(LABEL) {
        return Ok(window);
    }
    let home = Url::parse(HOME).map_err(|e| e.to_string())?;
    WebviewWindowBuilder::new(app, LABEL, WebviewUrl::External(home))
        .title("Spotify web player (vinyldock backup)")
        .visible(false)
        .build()
        .map_err(|e| e.to_string())
}

/// Shows the player, to sign in. Closing it only hides it.
#[tauri::command(async)]
pub fn web_player_open(app: AppHandle) -> Result<(), String> {
    let window = window(&app)?;
    if let Some(marker) = marker(&app) {
        let _ = marker.parent().map(std::fs::create_dir_all);
        let _ = std::fs::write(marker, "");
    }
    window.show().and_then(|()| window.set_focus()).map_err(|e| e.to_string())
}

fn ask(window: &WebviewWindow, script: &str) -> Option<Value> {
    let (answer, heard) = mpsc::channel();
    window.eval_with_callback(script, move |said| drop(answer.send(said))).ok()?;
    serde_json::from_str(&heard.recv_timeout(Duration::from_secs(2)).ok()?).ok()
}

fn read(window: &WebviewWindow) -> Option<State> {
    let said = ask(window, READ)?;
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
    let window = window(app)?;
    window.navigate(search(title, artist).ok_or("bad search")?).map_err(|e| e.to_string())?;
    let mut pressed = false;
    for _ in 0..TRIES {
        std::thread::sleep(LOOK);
        if !wanted() {
            return Ok(());
        }
        if !pressed {
            match ask(&window, PRESS_FIRST).as_ref().and_then(Value::as_str) {
                Some("ok") => pressed = true,
                Some("out") => return Err("sign in to the Spotify web player first".into()),
                _ => {}
            }
        } else if let Some(state) = read(&window).filter(|state| state.playing) {
            *held() = Some(state);
            watch(window, WATCHED.fetch_add(1, SeqCst) + 1);
            return Ok(());
        }
    }
    Err("the Spotify web player did not start the song".into())
}

fn watch(window: WebviewWindow, mine: u64) {
    std::thread::spawn(move || {
        while WATCHED.load(SeqCst) == mine {
            std::thread::sleep(LOOK * 2);
            let Some(mut state) = read(&window) else { continue };
            if WATCHED.load(SeqCst) != mine {
                break;
            }
            // Stopped at the end, before Spotify goes on to a song of its own.
            let ended = state.duration > 0.0 && state.position >= state.duration - 1.5;
            if ended {
                if state.playing {
                    let _ = window.eval(PRESS_PAUSE);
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
    app.get_webview_window(LABEL).is_some_and(|window| window.eval(PRESS_PAUSE).is_ok())
}

/// Silences the web player and forgets its song.
pub fn stop(app: &AppHandle) {
    WATCHED.fetch_add(1, SeqCst);
    if held().take().is_some_and(|state| state.playing) {
        toggle(app);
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
