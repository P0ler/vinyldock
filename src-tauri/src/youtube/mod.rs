//! YouTube Music inside vinyldock: `api` searches and streams one song's audio
//! into memory, which the local player plays with its effects while it arrives.
//! Nothing is saved to disk. Spotify's web player is tried first if signed in,
//! then this, and yt-dlp last.

pub mod account;
pub mod api;
pub mod spotify;
mod browser;
pub mod web_player;
mod ytdlp;

use crate::media::{Action, Track};
use crate::player::{arriving, commands as player, Player};
use api::Song;
use std::path::{Path, PathBuf};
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
    /// Empty until the first of the song has arrived.
    path: PathBuf,
    /// Playing in Spotify's web player, not here.
    web: bool,
}
static NOW: Mutex<Option<Now>> = Mutex::new(None);
/// Only the latest request may start playing.
static REQUEST: AtomicU64 = AtomicU64::new(0);
static SHUFFLE: AtomicBool = AtomicBool::new(false);
static REPEAT: AtomicU8 = AtomicU8::new(0);

fn now() -> MutexGuard<'static, Option<Now>> {
    NOW.lock().unwrap_or_else(|e| e.into_inner())
}

/// Earlier versions saved each song here; whatever was left is cleared.
fn clear_old_downloads(app: &AppHandle) {
    if let Ok(cache) = app.path().app_cache_dir() {
        let _ = std::fs::remove_dir_all(cache.join("youtube"));
    }
}

fn is_video_id(id: &str) -> bool {
    id.len() == 11 && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

/// Fetches the song at `index` and plays it.
fn play(app: &AppHandle, queue: Vec<Song>, index: usize) -> Result<(), String> {
    let item = queue.get(index).ok_or("no such song")?.clone();
    let episode = item.id.starts_with("spotify:episode:");
    let spotify = episode || item.id.starts_with("spotify:track:");
    if !spotify && !is_video_id(&item.id) {
        return Err("not a YouTube video".into());
    }
    let request = REQUEST.fetch_add(1, SeqCst) + 1;
    clear_old_downloads(app);
    // Shown as the song at once, and the old one falls silent.
    let _ = player::player_pause(app.state::<Player>());
    web_player::stop();
    *now() = Some(Now { queue, index, path: PathBuf::new(), web: false });
    // What the player knows it by; no such file is ever made.
    let path = PathBuf::from(format!("stream/{}-{request}.m4a", item.id));
    // Answers as soon as the song can start; the rest follows behind.
    let (started, start) = std::sync::mpsc::channel();
    let app = app.clone();
    std::thread::spawn(move || {
        let mut writer = None;
        let mut failed = None;
        let mut sink = |length: u64, bytes: &[u8]| {
            if REQUEST.load(SeqCst) != request {
                return false; // Something else was chosen meanwhile.
            }
            match take(&app, &path, &mut writer, length, bytes) {
                Ok(true) => {
                    let _ = started.send(Ok(()));
                }
                Ok(false) => {}
                Err(error) => failed = Some(error),
            }
            failed.is_none()
        };
        let wanted = || REQUEST.load(SeqCst) == request;
        // Spotify's web player first, if signed in to Spotify.
        match web_player::play(&app, &item.id, &item.title, &item.artist, &wanted) {
            Ok(()) => {
                if wanted() {
                    if let Some(now) = now().as_mut() {
                        now.web = true;
                    }
                } else {
                    web_player::stop();
                }
                let _ = started.send(Ok(()));
                return;
            }
            Err(error) => eprintln!("spotify web player: {error}"),
        }
        if !wanted() {
            return;
        }
        // A podcast episode is only on Spotify.
        if episode {
            *now() = None;
            let _ = started.send(Err("this episode could not be played by Spotify".into()));
            return;
        }
        // Then YouTube Music, and if nothing comes from it, yt-dlp. A song
        // from Spotify is first looked up there by name.
        let video = if spotify { video_for(&item.title, &item.artist) } else { Some(item.id.clone()) };
        let Some(video) = video else {
            if REQUEST.load(SeqCst) == request {
                *now() = None;
            }
            let _ = started.send(Err("this song could not be found on YouTube Music".into()));
            return;
        };
        let mut fetched = api::audio(&video, &mut sink);
        if fetched.is_err() && wanted() && !arriving::holds(&path) {
            fetched = api::audio_by_ytdlp(&video, &mut sink).unwrap_or(fetched);
        }
        if let Some(error) = failed.or(fetched.err()) {
            eprintln!("youtube: {error}");
            if writer.is_none() && REQUEST.load(SeqCst) == request {
                *now() = None;
            }
            let _ = started.send(Err(error));
        }
    });
    start.recv().unwrap_or(Ok(())) // Nothing is sent for a song passed over.
}

/// The YouTube Music video of a song known by name.
fn video_for(title: &str, artist: &str) -> Option<String> {
    let found = api::yt_search(format!("{title} {artist}")).ok()?;
    found.songs.into_iter().map(|song| song.id).find(|id| is_video_id(id))
}

/// Writes down a part of the song. The first starts it playing, and answers true.
fn take(app: &AppHandle, path: &Path, writer: &mut Option<arriving::Writer>, length: u64, bytes: &[u8]) -> Result<bool, String> {
    if let Some(writer) = writer {
        writer.push(bytes);
        return Ok(false);
    }
    writer.insert(arriving::Writer::new(path, length)).push(bytes);
    player::player_load(app.state::<Player>(), vec![path.to_string_lossy().into_owned()], None)?;
    if let Some(now) = now().as_mut() {
        now.path = path.to_path_buf();
    }
    Ok(true)
}

#[tauri::command(async)]
pub fn youtube_play(app: AppHandle, queue: Vec<Song>, index: usize) -> Result<(), String> {
    play(&app, queue, index)
}

#[tauri::command]
pub fn youtube_stop(app: AppHandle) -> Result<(), String> {
    REQUEST.fetch_add(1, SeqCst);
    web_player::stop();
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
    web_player::volume(volume);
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
        let web = if now.web { web_player::state() } else { None };
        let waiting = now.path.as_os_str().is_empty() && web.is_none();
        if !waiting && web.is_none() && status.path.as_deref() != now.path.to_str() {
            return None; // The player was given something else.
        }
        let item = now.queue.get(now.index)?;
        let (duration, playing, position) = match web {
            Some(web) => (web.duration, web.playing, web.position),
            None if waiting => (item.duration, false, 0.0),
            None => (status.duration.unwrap_or(item.duration), status.state == "playing", status.position),
        };
        let ended = !playing && duration > 0.0 && position >= duration - 0.5;
        let track = Track {
            title: item.title.clone(),
            artist: item.artist.clone(),
            album: item.album.clone(),
            app: APP_NAME.into(),
            playing,
            position_ms: (position * 1000.0) as i64,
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
    let web = now().as_ref().is_some_and(|now| now.web);
    Some(match action {
        Action::Toggle if web => web_player::toggle(),
        Action::Toggle => player::player_toggle(app.state::<Player>()).is_ok(),
        Action::Next => skip(app, true, false),
        Action::Previous => skip(app, false, false),
    })
}

pub fn seek(app: &AppHandle, position_ms: i64) -> Option<bool> {
    now_playing(app)?;
    let seconds = position_ms.max(0) as f64 / 1000.0;
    if now().as_ref().is_some_and(|now| now.web) {
        return Some(web_player::seek(seconds));
    }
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
