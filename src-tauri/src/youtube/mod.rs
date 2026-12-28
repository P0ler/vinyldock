//! YouTube Music inside vinyldock. `yt-dlp`, installed by the user, searches and
//! fetches one song's audio into a cache folder, which the local player then
//! plays with its effects. No account is used. It is unofficial and against
//! YouTube's terms, and only the current song is kept on disk.

use crate::media::{Action, Track};
use crate::player::{commands as player, Player};
use serde::{Deserialize, Serialize};
use std::io::ErrorKind;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicU64, Ordering::SeqCst};
use std::sync::{Mutex, MutexGuard};
use tauri::{AppHandle, Manager};

const APP_NAME: &str = "YouTube Music";
const RESULTS: usize = 10;
const INSTALL: &str = "YouTube Music needs yt-dlp. Install it with: winget install yt-dlp";

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct Item {
    id: String,
    title: String,
    artist: String,
    duration: f64,
}

struct Now {
    queue: Vec<Item>,
    index: usize,
    path: PathBuf,
    cover: String,
    album: String,
}

static NOW: Mutex<Option<Now>> = Mutex::new(None);
/// Only the latest request may start playing.
static REQUEST: AtomicU64 = AtomicU64::new(0);
/// One fetch at a time, so that none clears away another's half-written file.
static FETCHING: Mutex<()> = Mutex::new(());

fn now() -> MutexGuard<'static, Option<Now>> {
    NOW.lock().unwrap_or_else(|e| e.into_inner())
}

/// Runs yt-dlp, as its own program or as a Python module, and returns its output.
fn yt_dlp(folder: &Path, args: &[&str]) -> Result<String, String> {
    let shared = [
        "--ignore-config",
        "--no-warnings",
        "--socket-timeout",
        "15",
        "--encoding",
        "utf-8",
        "--js-runtimes",
        "node",
    ];
    for (program, start) in [("yt-dlp", &[][..]), ("python", &["-P", "-m", "yt_dlp"][..])] {
        let mut command = Command::new(program);
        command.args(start).args(shared).args(args).current_dir(folder);
        #[cfg(windows)]
        std::os::windows::process::CommandExt::creation_flags(&mut command, 0x0800_0000); // No window.
        let output = match command.output() {
            Ok(output) => output,
            Err(e) if e.kind() == ErrorKind::NotFound => continue,
            Err(e) => return Err(format!("could not run yt-dlp: {e}")),
        };
        if output.status.success() {
            return Ok(String::from_utf8_lossy(&output.stdout).into_owned());
        }
        let errors = String::from_utf8_lossy(&output.stderr);
        if errors.contains("No module named") {
            continue;
        }
        let reason = errors.lines().rfind(|l| l.starts_with("ERROR")).unwrap_or("yt-dlp failed");
        return Err(reason.to_string());
    }
    Err(INSTALL.to_string())
}

/// The artist and title in a video's name, without "(Official Video)" and such.
fn names(title: &str, channel: &str) -> (String, String) {
    let channel = channel.trim_end_matches(" - Topic").trim_end_matches("VEVO").trim();
    let (artist, song) = match title.split_once(" - ") {
        Some((artist, song)) => (artist, song),
        None => (channel, title),
    };
    let mut song = song.to_string();
    for (open, close) in [('(', ')'), ('[', ']')] {
        while let Some(start) = song.find(open) {
            let Some(length) = song[start..].find(close) else {
                break;
            };
            let note = song[start..start + length].to_lowercase();
            if !["official", "video", "audio", "lyric", "visuali"].iter().any(|w| note.contains(w)) {
                break;
            }
            song.replace_range(start..=start + length, "");
        }
    }
    (artist.trim().to_string(), song.trim().to_string())
}

fn folder(app: &AppHandle) -> Result<PathBuf, String> {
    let folder = app.path().app_cache_dir().map_err(|e| e.to_string())?.join("youtube");
    std::fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
    Ok(folder)
}

#[derive(Deserialize)]
struct Found {
    id: String,
    title: Option<String>,
    channel: Option<String>,
    duration: Option<f64>,
}

#[tauri::command(async)]
pub fn youtube_search(app: AppHandle, query: String) -> Result<Vec<Item>, String> {
    let search = format!("ytsearch{RESULTS}:{}", query.trim());
    let out = yt_dlp(&folder(&app)?, &["--flat-playlist", "-j", "--", &search])?;
    let items = out
        .lines()
        .filter_map(|line| serde_json::from_str::<Found>(line).ok())
        .map(|found| {
            let (artist, title) = names(
                found.title.as_deref().unwrap_or_default(),
                found.channel.as_deref().unwrap_or_default(),
            );
            Item {
                id: found.id,
                title,
                artist,
                duration: found.duration.unwrap_or(0.0),
            }
        })
        .collect();
    Ok(items)
}

#[derive(Deserialize)]
struct Fetched {
    filepath: PathBuf,
    thumbnail: Option<String>,
    album: Option<String>,
}

fn is_video_id(id: &str) -> bool {
    id.len() == 11 && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

/// Fetches the song at `index` and plays it.
fn play(app: &AppHandle, queue: Vec<Item>, index: usize) -> Result<(), String> {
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
    let url = format!("https://music.youtube.com/watch?v={}", item.id);
    let target = folder.join("%(id)s.%(ext)s");
    let out = yt_dlp(
        &folder,
        &[
            "-f",
            "bestaudio[ext=m4a]",
            "--no-playlist",
            "--no-part",
            "--max-filesize",
            "40M",
            "--no-simulate",
            "--print",
            "after_move:%(.{filepath,thumbnail,album})j",
            "-o",
            &target.to_string_lossy(),
            "--",
            &url,
        ],
    )?;
    let fetched: Fetched = out
        .lines()
        .rev()
        .find_map(|line| serde_json::from_str(line).ok())
        .ok_or("that video has no audio that can be played (it may be too long)")?;
    if REQUEST.load(SeqCst) != request {
        return Ok(()); // Something else was chosen meanwhile.
    }
    let path = fetched.filepath.to_string_lossy().into_owned();
    player::player_load(app.state::<Player>(), vec![path], None)?;
    *now() = Some(Now {
        queue,
        index,
        path: fetched.filepath,
        cover: fetched.thumbnail.unwrap_or_default(),
        album: fetched.album.unwrap_or_default(),
    });
    Ok(())
}

#[tauri::command(async)]
pub fn youtube_play(app: AppHandle, queue: Vec<Item>, index: usize) -> Result<(), String> {
    crate::spotify::pause();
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

/// Moves along the queue in the background.
fn skip(app: &AppHandle, forwards: bool) -> bool {
    let next = now().as_mut().and_then(|now| {
        let index = if forwards {
            now.index.checked_add(1).filter(|&i| i < now.queue.len())?
        } else {
            now.index.checked_sub(1)?
        };
        now.index = index; // So one end of song asks for the next only once.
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
            album: now.album.clone(),
            app: APP_NAME.into(),
            playing,
            position_ms: (status.position * 1000.0) as i64,
            duration_ms: (duration * 1000.0) as i64,
        };
        (track, ended)
    };
    if ended {
        skip(app, true);
    }
    Some(track)
}

pub fn cover() -> Option<String> {
    now().as_ref().map(|n| n.cover.clone()).filter(|url| !url.is_empty())
}

/// `None` when YouTube is not what is playing.
pub fn control(app: &AppHandle, action: &Action) -> Option<bool> {
    now_playing(app)?;
    Some(match action {
        Action::Toggle => player::player_toggle(app.state::<Player>()).is_ok(),
        Action::Next => skip(app, true),
        Action::Previous => skip(app, false),
    })
}

pub fn seek(app: &AppHandle, position_ms: i64) -> Option<bool> {
    now_playing(app)?;
    let seconds = position_ms.max(0) as f64 / 1000.0;
    Some(player::player_seek(app.state::<Player>(), seconds).is_ok())
}

#[cfg(test)]
mod tests {
    use super::{is_video_id, names};

    #[test]
    fn reads_artist_and_title_from_a_video_name() {
        let pair = |a: &str, t: &str| (a.to_string(), t.to_string());
        assert_eq!(
            names("The Weeknd - Blinding Lights (Official Video)", "TheWeekndVEVO"),
            pair("The Weeknd", "Blinding Lights")
        );
        assert_eq!(names("Ashke", "Karan Aujla - Topic"), pair("Karan Aujla", "Ashke"));
        assert_eq!(names("Stay (with me) [Audio]", "Someone"), pair("Someone", "Stay (with me)"));
    }

    #[test]
    fn only_video_ids_are_fetched() {
        assert!(is_video_id("4NRXx6U8ABQ"));
        assert!(!is_video_id("--exec=calc"));
        assert!(!is_video_id("short"));
    }
}
