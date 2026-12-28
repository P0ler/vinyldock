//! Plays Spotify itself, through librespot: vinyldock shows up as a speaker in
//! Spotify's device list. Needs Premium. It signs in as Spotify's desktop client,
//! as other unofficial players do, and keeps only the reusable sign-in on disk.

pub mod library;
mod sink;

use crate::media::{Action, Track};
use librespot::connect::{ConnectConfig, Spirc};
use librespot::core::{
    authentication::Credentials, cache::Cache, config::SessionConfig, session::Session,
};
use librespot::metadata::audio::{AudioItem, UniqueFields};
use librespot::oauth::{OAuthClientBuilder, OAuthError};
use librespot::playback::config::PlayerConfig;
use librespot::playback::mixer::{self, MixerConfig};
use librespot::playback::player::{Player, PlayerEvent};
use serde::Serialize;
use std::io::Write;
use std::net::TcpStream;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering::SeqCst};
use std::sync::{Mutex, MutexGuard};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager};

/// The redirect Spotify's desktop client is registered with.
const REDIRECT: &str = "http://127.0.0.1:8898/login";
const LISTENER: &str = "127.0.0.1:8898";
const APP_NAME: &str = "vinyldock";

#[derive(Clone, Copy, Default, Serialize, PartialEq, Debug)]
#[serde(rename_all = "camelCase")]
enum Phase {
    #[default]
    Off,
    Connecting,
    Ready,
    Error,
}

#[derive(Serialize)]
pub struct Status {
    state: Phase,
    message: String,
}

#[derive(Clone, Default)]
struct Song {
    title: String,
    artist: String,
    album: String,
    cover: String,
    duration_ms: i64,
}

#[derive(Default)]
struct State {
    phase: Phase,
    message: String,
    spirc: Option<Spirc>,
    session: Option<Session>,
    song: Option<Song>,
    playing: bool,
    /// Where the song was at `since`.
    position_ms: i64,
    since: Option<Instant>,
}

impl State {
    fn place(&mut self, position_ms: u32, playing: bool) {
        self.position_ms = position_ms.into();
        self.playing = playing;
        self.since = Some(Instant::now());
    }

    fn live_position(&self) -> i64 {
        let elapsed = match self.since {
            Some(since) if self.playing => since.elapsed().as_millis() as i64,
            _ => 0,
        };
        let live = self.position_ms + elapsed;
        match &self.song {
            Some(song) if song.duration_ms > 0 => live.min(song.duration_ms),
            _ => live,
        }
    }
}

static STATE: Mutex<Option<State>> = Mutex::new(None);
/// Which connection is the current one, so that an old one cannot change things.
static GENERATION: AtomicU64 = AtomicU64::new(0);

fn state() -> MutexGuard<'static, Option<State>> {
    STATE.lock().unwrap_or_else(|e| e.into_inner())
}

fn with<T>(change: impl FnOnce(&mut State) -> T) -> T {
    change(state().get_or_insert_with(State::default))
}

/// Applies a change unless that connection has since been dropped or replaced.
fn update(generation: u64, change: impl FnOnce(&mut State)) {
    let mut held = state();
    if GENERATION.load(SeqCst) == generation {
        change(held.get_or_insert_with(State::default));
    }
}

fn song(item: &AudioItem) -> Song {
    let (artist, album) = match &item.unique_fields {
        UniqueFields::Track { artists, album, .. } => {
            let names: Vec<&str> = artists.0.iter().map(|a| a.name.as_str()).collect();
            (names.join(", "), album.clone())
        }
        UniqueFields::Local { artists, album, .. } => (
            artists.clone().unwrap_or_default(),
            album.clone().unwrap_or_default(),
        ),
        UniqueFields::Episode { show_name, .. } => (show_name.clone(), String::new()),
    };
    Song {
        title: item.name.clone(),
        artist,
        album,
        cover: item
            .covers
            .iter()
            .max_by_key(|c| c.width)
            .map(|c| c.url.clone())
            .unwrap_or_default(),
        duration_ms: item.duration_ms.into(),
    }
}

fn apply(state: &mut State, event: PlayerEvent) {
    match event {
        PlayerEvent::TrackChanged { audio_item } => {
            state.song = Some(song(&audio_item));
            state.position_ms = 0;
            state.since = Some(Instant::now());
        }
        PlayerEvent::Playing { position_ms, .. } => state.place(position_ms, true),
        PlayerEvent::Paused { position_ms, .. } => state.place(position_ms, false),
        PlayerEvent::Seeked { position_ms, .. }
        | PlayerEvent::PositionCorrection { position_ms, .. } => {
            state.place(position_ms, state.playing)
        }
        // Stopped also comes when playback moves to another device.
        PlayerEvent::Stopped { .. } | PlayerEvent::SessionDisconnected { .. } => {
            state.song = None;
            state.playing = false;
        }
        _ => {}
    }
}

fn folder(app: &AppHandle) -> Result<PathBuf, String> {
    let data = app.path().app_local_data_dir().map_err(|e| e.to_string())?;
    Ok(data.join("spotify"))
}

/// Whether we are waiting for the browser to come back.
static SIGNING_IN: AtomicBool = AtomicBool::new(false);

/// The sign-in listener waits for one request and cannot be stopped otherwise,
/// so a request with no code in it is sent to make it give up.
fn cancel_sign_in(listener: &str) -> bool {
    let Ok(mut stream) = TcpStream::connect(listener) else {
        return false;
    };
    stream.write_all(b"GET /login HTTP/1.1\r\n\r\n").is_ok()
}

/// Gives up on our own sign-in if one is waiting. Another program's is left alone.
fn stop_waiting() -> bool {
    SIGNING_IN.swap(false, SeqCst) && cancel_sign_in(LISTENER)
}

/// The saved sign-in, or a new one through the browser.
async fn credentials(cache: &Cache, client_id: &str) -> Result<Credentials, String> {
    if let Some(saved) = cache.credentials() {
        return Ok(saved);
    }
    let client = OAuthClientBuilder::new(client_id, REDIRECT, vec!["streaming"])
        .open_in_browser()
        .with_custom_message("Signed in. You can close this tab and go back to vinyldock.")
        .build()
        .map_err(|e| e.to_string())?;
    SIGNING_IN.store(true, SeqCst);
    let token = client.get_access_token_async().await;
    SIGNING_IN.store(false, SeqCst);
    let token = token.map_err(|e| match e {
        OAuthError::AuthCodeListenerBind { .. } => {
            "Another program is signing in to Spotify. Close it, then try again.".to_string()
        }
        e => format!("sign-in did not finish: {e}"),
    })?;
    Ok(Credentials::with_access_token(token.access_token))
}

/// Connects, then runs until Spotify drops the connection or it is shut down.
async fn run(folder: PathBuf, generation: u64) -> Result<(), String> {
    let text = |e: librespot::core::Error| e.to_string();
    let cache = Cache::new(Some(&folder), Some(&folder), None, None).map_err(text)?;
    let config = SessionConfig::default();
    let credentials = credentials(&cache, &config.client_id).await?;

    let session = Session::new(config, Some(cache));
    let open = mixer::find(None).ok_or("no volume control")?;
    let mixer = open(MixerConfig::default()).map_err(text)?;
    let player = Player::new(
        PlayerConfig::default(),
        session.clone(),
        mixer.get_soft_volume(),
        || Box::new(sink::CpalSink::new()),
    );
    let mut events = player.get_player_event_channel();

    let connect = ConnectConfig {
        name: APP_NAME.into(),
        initial_volume: u16::MAX,
        ..ConnectConfig::default()
    };
    let (spirc, task) = Spirc::new(connect, session.clone(), credentials, player, mixer)
        .await
        .map_err(text)?;

    if GENERATION.load(SeqCst) != generation {
        let _ = spirc.shutdown(); // Disconnected while connecting.
    }
    update(generation, |s| {
        s.phase = Phase::Ready;
        s.spirc = Some(spirc);
        s.session = Some(session);
    });
    tauri::async_runtime::spawn(async move {
        while let Some(event) = events.recv().await {
            update(generation, |s| apply(s, event));
        }
    });
    task.await;
    Ok(())
}

fn start(app: &AppHandle) -> Result<(), String> {
    let folder = folder(app)?;
    let generation = {
        let mut held = state();
        let state = held.get_or_insert_with(State::default);
        if matches!(state.phase, Phase::Connecting | Phase::Ready) {
            return Ok(());
        }
        *state = State {
            phase: Phase::Connecting,
            ..State::default()
        };
        GENERATION.fetch_add(1, SeqCst) + 1
    };
    let cancelled = stop_waiting();
    tauri::async_runtime::spawn(async move {
        if cancelled {
            tokio::time::sleep(Duration::from_millis(500)).await; // Let it close.
        }
        let ended = run(folder, generation).await;
        update(generation, |s| {
            *s = State {
                phase: Phase::Error,
                message: ended.err().unwrap_or_else(|| "Spotify disconnected".into()),
                ..State::default()
            };
        });
    });
    Ok(())
}

/// Reconnects at launch when a sign-in was saved earlier.
pub fn resume(app: &AppHandle) {
    let saved = folder(app).is_ok_and(|f| f.join("credentials.json").exists());
    if saved {
        let _ = start(app);
    }
}

#[tauri::command]
pub fn spotify_connect(app: AppHandle) -> Result<(), String> {
    start(&app)
}

/// Stops the player and forgets the sign-in.
#[tauri::command]
pub fn spotify_disconnect(app: AppHandle) -> Result<(), String> {
    stop_waiting();
    {
        let mut held = state();
        GENERATION.fetch_add(1, SeqCst);
        if let Some(spirc) = held.take().and_then(|s| s.spirc) {
            let _ = spirc.shutdown();
        }
    }
    match std::fs::remove_file(folder(&app)?.join("credentials.json")) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.to_string()),
        _ => Ok(()),
    }
}

#[tauri::command]
pub fn spotify_status() -> Status {
    with(|s| Status {
        state: s.phase,
        message: s.message.clone(),
    })
}

/// The song vinyldock is playing, or `None` so Windows media controls are read.
pub fn now_playing() -> Option<Track> {
    with(|s| {
        let position = s.live_position();
        let song = s.song.as_ref()?;
        Some(Track {
            title: song.title.clone(),
            artist: song.artist.clone(),
            album: song.album.clone(),
            app: APP_NAME.into(),
            playing: s.playing,
            position_ms: position,
            duration_ms: song.duration_ms,
        })
    })
}

/// The cover address of the song vinyldock is playing.
pub fn cover() -> Option<String> {
    with(|s| s.song.as_ref().map(|song| song.cover.clone())).filter(|url| !url.is_empty())
}

/// Stops Spotify talking over another source.
pub fn pause() {
    with(|s| {
        if let Some(spirc) = s.spirc.as_ref().filter(|_| s.playing) {
            let _ = spirc.pause();
        }
    });
}

/// `None` when vinyldock is not the player, so the command goes elsewhere.
pub fn control(action: &Action) -> Option<bool> {
    with(|s| {
        s.song.as_ref()?;
        let spirc = s.spirc.as_ref()?;
        let sent = match action {
            Action::Toggle => spirc.play_pause(),
            Action::Next => spirc.next(),
            Action::Previous => spirc.prev(),
        };
        Some(sent.is_ok())
    })
}

pub fn seek(position_ms: i64) -> Option<bool> {
    with(|s| {
        s.song.as_ref()?;
        let spirc = s.spirc.as_ref()?;
        let to = u32::try_from(position_ms.max(0)).unwrap_or(u32::MAX);
        Some(spirc.set_position_ms(to).is_ok())
    })
}

#[cfg(test)]
mod tests {
    use super::{cancel_sign_in, OAuthClientBuilder, Song, State};
    use std::time::{Duration, Instant};

    #[test]
    fn cancelling_frees_the_sign_in_port() {
        let address = "127.0.0.1:38898";
        let client = OAuthClientBuilder::new("test", "http://127.0.0.1:38898/login", vec![])
            .build()
            .unwrap();
        let waiting =
            std::thread::spawn(move || tauri::async_runtime::block_on(client.get_access_token_async()));
        let cancelled = (0..100).any(|_| {
            std::thread::sleep(Duration::from_millis(20));
            cancel_sign_in(address)
        });
        assert!(cancelled);
        assert!(waiting.join().unwrap().is_err());
        assert!(std::net::TcpListener::bind(address).is_ok());
    }

    #[test]
    fn position_moves_only_while_playing_and_stops_at_the_end() {
        let mut state = State {
            song: Some(Song {
                duration_ms: 5_000,
                ..Song::default()
            }),
            position_ms: 1_000,
            since: Instant::now().checked_sub(Duration::from_secs(2)),
            ..State::default()
        };
        assert_eq!(state.live_position(), 1_000);
        state.playing = true;
        assert!((3_000..3_500).contains(&state.live_position()));
        state.position_ms = 4_000;
        assert_eq!(state.live_position(), 5_000);
    }
}
