//! YouTube Music inside vinyldock: `api` searches and fetches one song's audio
//! into a cache folder, which the local player then plays with its effects. No
//! account or other program is used, and only the current song is kept on disk.

pub mod account;
pub mod api;
pub mod spotify;

use crate::media::{Action, Track};
use crate::player::{commands as player, Player};
use api::Song;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicU8, Ordering::SeqCst};
use std::sync::{Mutex, MutexGuard};
use tauri::{AppHandle, Manager};

/// The id of the song vinyldock is playing, if it is the one asked about.
pub fn playing_id(title: &str) -> Option<String> {
    let now = now();
    let now = now.as_ref()?;
    let song = now.queue.get(now.index)?;
    (song.title.trim() == title).then(|| song.id.clone())
}

const APP_NAME: &str = "YouTube Music";
const REPEAT_ALL: u8 = 1;
const REPEAT_ONE: u8 = 2;

struct Now {
    queue: Vec<Song>,
    index: usize,
    path: PathBuf,
}
static NOW: Mutex<Option<Now>> = Mutex::new(None);
/// Only the latest request may start playing.
static REQUEST: AtomicU64 = AtomicU64::new(0);
/// One fetch at a time, so that none clears away another's half-written file.
static FETCHING: Mutex<()> = Mutex::new(());
static SHUFFLE: AtomicBool = AtomicBool::new(false);
static REPEAT: AtomicU8 = AtomicU8::new(0);

fn now() -> MutexGuard<'static, Option<Now>> {
    NOW.lock().unwrap_or_else(|e| e.into_inner())
}

fn folder(app: &AppHandle) -> Result<PathBuf, String> {
    let folder = app.path().app_cache_dir().map_err(|e| e.to_string())?.join("youtube");
    std::fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
    Ok(folder)
}

fn is_video_id(id: &str) -> bool {
    id.len() == 11 && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

/// Fetches the song at `index` and plays it.
fn play(app: &AppHandle, queue: Vec<Song>, index: usize) -> Result<(), String> {
    let item = queue.get(index).ok_or("no such song")?;
    if !is_video_id(&item.id) {
        return Err("not a YouTube video".into());
    }
    let request = REQUEST.fetch_add(1, SeqCst) + 1;
    let folder = folder(app)?;
    let _turn = FETCHING.lock().unwrap_or_else(|e| e.into_inner());
    if REQUEST.load(SeqCst) != request {
        return Ok(());
    }
    // Keep only what is playing. The file in use refuses to go, which is fine.
    for old in std::fs::read_dir(&folder).map_err(|e| e.to_string())?.flatten() {
        let _ = std::fs::remove_file(old.path());
    }
    let bytes = api::audio(&item.id)?;
    let path = folder.join(format!("{}.m4a", item.id));
    std::fs::write(&path, bytes).map_err(|e| e.to_string())?;
    if REQUEST.load(SeqCst) != request {
        return Ok(()); // Something else was chosen meanwhile.
    }
    player::player_load(app.state::<Player>(), vec![path.to_string_lossy().into_owned()], None)?;
    *now() = Some(Now { queue, index, path });
    Ok(())
}

#[tauri::command(async)]
pub fn youtube_play(app: AppHandle, queue: Vec<Song>, index: usize) -> Result<(), String> {
    play(&app, queue, index)
}

#[tauri::command]
pub fn youtube_stop(app: AppHandle) -> Result<(), String> {
    REQUEST.fetch_add(1, SeqCst);
    if now().take().is_some() {
        player::player_clear(app.state::<Player>())?;
    }
    Ok(())
}

/// `repeat` is "off", "all" or "one".
#[tauri::command]
pub fn youtube_mode(shuffle: bool, repeat: String) {
    SHUFFLE.store(shuffle, SeqCst);
    let repeat = match repeat.as_str() {
        "all" => REPEAT_ALL,
        "one" => REPEAT_ONE,
        _ => 0,
    };
    REPEAT.store(repeat, SeqCst);
}

#[tauri::command]
pub fn app_volume(player: tauri::State<'_, Player>, volume: f32) {
    player::player_set_volume(player, volume);
}

/// The place in the queue to go to, if any. `by_itself` is a song ending.
fn place(index: usize, length: usize, forwards: bool, by_itself: bool, dice: usize) -> Option<usize> {
    let repeat = REPEAT.load(SeqCst);
    if by_itself && repeat == REPEAT_ONE {
        return Some(index);
    }
    if forwards && SHUFFLE.load(SeqCst) && length > 1 {
        return Some((index + 1 + dice % (length - 1)) % length);
    }
    match forwards {
        true if index + 1 < length => Some(index + 1),
        true => (repeat == REPEAT_ALL).then_some(0),
        false => index.checked_sub(1),
    }
}

/// Moves along the queue in the background.
fn skip(app: &AppHandle, forwards: bool, by_itself: bool) -> bool {
    let dice = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| d.subsec_nanos() as usize / 1000);
    let next = now().as_mut().and_then(|now| {
        let index = place(now.index, now.queue.len(), forwards, by_itself, dice)?;
        now.index = index; // So one end of song asks for the next only once.
        now.path = PathBuf::new();
        Some((now.queue.clone(), index))
    });
    let Some((queue, index)) = next else {
        return false;
    };
    let app = app.clone();
    std::thread::spawn(move || {
        if let Err(error) = play(&app, queue, index) {
            eprintln!("youtube: {error}");
        }
    });
    true
}

/// The song vinyldock is playing from YouTube, if the player still holds it.
pub fn now_playing(app: &AppHandle) -> Option<Track> {
    let status = player::player_status(app.state::<Player>());
    let (track, ended) = {
        let held = now();
        let now = held.as_ref()?;
        if status.path.as_deref() != now.path.to_str() {
            return None; // The player was given something else.
        }
        let item = now.queue.get(now.index)?;
        let duration = status.duration.unwrap_or(item.duration);
        let playing = status.state == "playing";
        let ended = !playing && duration > 0.0 && status.position >= duration - 0.5;
        let track = Track {
            title: item.title.clone(),
            artist: item.artist.clone(),
            album: item.album.clone(),
            app: APP_NAME.into(),
            playing,
            position_ms: (status.position * 1000.0) as i64,
            duration_ms: (duration * 1000.0) as i64,
        };
        (track, ended)
    };
    if ended {
        skip(app, true, true);
    }
    Some(track)
}

pub fn cover() -> Option<String> {
    now()
        .as_ref()
        .and_then(|n| n.queue.get(n.index))
        .map(|song| song.cover.clone())
        .filter(|url| !url.is_empty())
}

/// `None` when YouTube is not what is playing.
pub fn control(app: &AppHandle, action: &Action) -> Option<bool> {
    now_playing(app)?;
    Some(match action {
        Action::Toggle => player::player_toggle(app.state::<Player>()).is_ok(),
        Action::Next => skip(app, true, false),
        Action::Previous => skip(app, false, false),
    })
}

pub fn seek(app: &AppHandle, position_ms: i64) -> Option<bool> {
    now_playing(app)?;
    let seconds = position_ms.max(0) as f64 / 1000.0;
    Some(player::player_seek(app.state::<Player>(), seconds).is_ok())
}

#[cfg(test)]
mod tests {
    use super::{is_video_id, place};

    #[test]
    fn the_queue_ends_unless_repeating() {
        assert_eq!(place(0, 3, true, false, 0), Some(1));
        assert_eq!(place(2, 3, true, true, 0), None);
        assert_eq!(place(0, 3, false, false, 0), None);
    }

    #[test]
    fn only_video_ids_are_fetched() {
        assert!(is_video_id("4NRXx6U8ABQ"));
        assert!(!is_video_id("--exec=calc"));
        assert!(!is_video_id("short"));
    }
}
