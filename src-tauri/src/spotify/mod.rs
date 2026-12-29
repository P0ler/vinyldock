//! The user's own Spotify library. They sign in on Spotify's page in their
//! browser, as Spotify's desktop client like other unofficial players do, and
//! only names are read: every song is played from YouTube Music. These are
//! Spotify's internal interfaces and can change without notice.

pub mod artist;
pub mod home;
pub mod library;
pub mod likes;
pub mod pathfinder;
pub mod search;

use crate::youtube::account::{challenge, guard, open_browser, random, wait_for_code, write_private};
use librespot_core::{authentication::Credentials, config::SessionConfig, session::Session};
use librespot_protocol::authentication::AuthenticationType;
use serde_json::Value;
use std::io::ErrorKind;
use std::net::TcpListener;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering::SeqCst};
use std::sync::{Mutex, MutexGuard};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, Url};

const CHANGED: &str = "spotify-changed";
const FAILED: &str = "spotify-failed";
const AUTHORISE: &str = "https://accounts.spotify.com/authorize";
const TOKEN: &str = "https://accounts.spotify.com/api/token";
/// The redirect Spotify's desktop client is registered with.
const REDIRECT: &str = "http://127.0.0.1:8898/login";
const LISTENER: &str = "127.0.0.1:8898";
const PATIENCE: Duration = Duration::from_secs(30);

/// Only the latest press of the sign-in button is waited for.
static ATTEMPT: AtomicU64 = AtomicU64::new(0);
/// Goes up at each sign-out, so that work begun before it writes nothing.
static GENERATION: AtomicU64 = AtomicU64::new(0);
/// Held while the folder is written or removed.
static FILES: Mutex<()> = Mutex::new(());
static SESSION: tokio::sync::Mutex<Option<Session>> = tokio::sync::Mutex::const_new(None);

fn files() -> MutexGuard<'static, ()> {
    FILES.lock().unwrap_or_else(|e| e.into_inner())
}

fn folder(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app.path().app_data_dir().map_err(|e| e.to_string())?.join("spotify"))
}

/// Writes a file in our folder, unless the user has signed out since `generation`.
fn write(app: &AppHandle, name: &str, bytes: &[u8], generation: u64) -> Result<(), String> {
    let folder = folder(app)?;
    let _held = files();
    if GENERATION.load(SeqCst) != generation {
        return Err("Signed out of Spotify".into());
    }
    let new = folder.join(format!("{name}.new"));
    std::fs::create_dir_all(&folder)
        .map_err(|e| e.to_string())
        .and_then(|()| write_private(&new, bytes))
        .and_then(|()| std::fs::rename(&new, folder.join(name)).map_err(|e| e.to_string()))
}

/// The reusable sign-in, encrypted for this user where the system can (see `guard`).
fn lock_login(credentials: &Credentials) -> Result<Vec<u8>, String> {
    guard(&serde_json::to_vec(credentials).map_err(|e| e.to_string())?, true)
}

fn unlock_login(bytes: &[u8]) -> Option<Credentials> {
    serde_json::from_slice(&guard(bytes, false).ok()?).ok()
}

fn saved(app: &AppHandle) -> Option<Credentials> {
    unlock_login(&std::fs::read(folder(app).ok()?.join("login")).ok()?)
}

async fn connect(credentials: Credentials) -> Result<Session, String> {
    let session = Session::new(SessionConfig::default(), None);
    // librespot is given no cache, so it writes nothing to disk itself.
    match tokio::time::timeout(PATIENCE, session.connect(credentials, false)).await {
        Ok(Ok(())) => Ok(session),
        Ok(Err(e)) => Err(format!("Spotify did not accept the connection: {e}")),
        Err(_) => Err("Spotify did not answer".into()),
    }
}

/// The open connection, or a new one from the saved sign-in.
/// Spotify's own lyrics for a track id: `(start in ms, words)` for each line,
/// without times when Spotify has none. `None` if it cannot say.
pub async fn lyrics(app: &AppHandle, id: &str) -> Option<Vec<(Option<i64>, String)>> {
    let session = session(app).await.ok()?;
    let id = librespot_core::SpotifyId::from_base62(id).ok()?;
    let found = librespot_metadata::Lyrics::get(&session, &id).await.ok()?.lyrics;
    let timed = found.sync_type == librespot_metadata::lyrics::SyncType::LineSynced;
    let lines = found.lines.into_iter().map(|line| {
        let words = if line.words == "\u{266a}" { String::new() } else { line.words };
        (line.start_time_ms.parse().ok().filter(|_| timed), words)
    });
    Some(lines.collect())
}

/// A one-time link that signs Spotify's web player in as this account.
pub async fn web_sign_in(app: &AppHandle) -> Result<String, String> {
    let session = session(app).await?;
    let mut headers = http::HeaderMap::new();
    headers.insert(http::header::CONTENT_TYPE, http::HeaderValue::from_static("application/json"));
    let body = r#"{"url":"https://open.spotify.com/"}"#;
    let answer = session
        .spclient()
        .request(&http::Method::POST, "/sessiontransfer/v1/token", Some(headers), Some(body.as_bytes()))
        .await
        .map_err(|e| format!("Spotify refused to sign its web player in: {e}"))?;
    let answer: Value = serde_json::from_slice(&answer).map_err(|e| e.to_string())?;
    let token = answer["token"].as_str().ok_or("Spotify sent no web player sign-in")?;
    let mut link = Url::parse("https://accounts.spotify.com/login/ott/v2").map_err(|e| e.to_string())?;
    link.set_fragment(Some(&format!("token={}", url_safe(token))));
    Ok(link.into())
}

fn url_safe(text: &str) -> String {
    text.bytes()
        .map(|b| if b.is_ascii_alphanumeric() || b"-_.~".contains(&b) { char::from(b).to_string() } else { format!("%{b:02X}") })
        .collect()
}

/// The `spotify:track:` id of the first song found for `words`.
pub async fn find_track(app: &AppHandle, words: &str) -> Result<String, String> {
    let session = session(app).await?;
    let query: Vec<String> = words.split_whitespace().map(url_safe).collect();
    let found = session
        .spclient()
        .get_context(&format!("spotify:search:{}", query.join("+")))
        .await
        .map_err(|e| format!("Spotify's search failed: {e}"))?;
    let track = found.pages.iter().flat_map(|page| &page.tracks).map(|track| track.uri());
    let first = track.into_iter().find(|uri| uri.starts_with("spotify:track:")).map(str::to_string);
    first.ok_or_else(|| "Spotify found no such song".into())
}

async fn session(app: &AppHandle) -> Result<Session, String> {
    let mut held = SESSION.lock().await;
    if let Some(session) = held.as_ref().filter(|s| !s.is_invalid()) {
        return Ok(session.clone());
    }
    let generation = GENERATION.load(SeqCst);
    let credentials = saved(app).ok_or("Sign in to Spotify to see your playlists")?;
    let session = connect(credentials).await?;
    if GENERATION.load(SeqCst) != generation {
        session.shutdown();
        return Err("Signed out of Spotify".into());
    }
    *held = Some(session.clone());
    Ok(session)
}

fn authorise_url(client_id: &str, state: &str, verifier: &str) -> Result<Url, String> {
    Url::parse_with_params(
        AUTHORISE,
        [
            ("client_id", client_id),
            ("redirect_uri", REDIRECT),
            ("response_type", "code"),
            ("scope", "streaming"),
            ("state", state),
            ("code_challenge", &challenge(verifier)),
            ("code_challenge_method", "S256"),
        ],
    )
    .map_err(|e| e.to_string())
}

/// Trades the browser's code for a token. Neither is ever logged.
fn access_token(client_id: &str, code: &str, verifier: &str) -> Result<String, String> {
    let agent: ureq::Agent = ureq::Agent::config_builder().timeout_global(Some(PATIENCE)).build().into();
    let form = [
        ("client_id", client_id),
        ("grant_type", "authorization_code"),
        ("code", code),
        ("redirect_uri", REDIRECT),
        ("code_verifier", verifier),
    ];
    let failed = |e: ureq::Error| format!("Spotify did not complete the sign-in: {e}");
    let body: Value = agent.post(TOKEN).send_form(form).map_err(failed)?.body_mut().read_json().map_err(failed)?;
    body["access_token"].as_str().map(String::from).ok_or_else(|| "Spotify sent no token".into())
}

/// Signs in with the code and keeps what Spotify gives back for next time.
/// `false` when a newer attempt or a sign-out has made this one pointless.
async fn finish(app: &AppHandle, code: String, verifier: String, attempt: u64) -> Result<bool, String> {
    let generation = GENERATION.load(SeqCst);
    let client_id = SessionConfig::default().client_id;
    let token = tauri::async_runtime::spawn_blocking(move || access_token(&client_id, &code, &verifier))
        .await
        .map_err(|e| e.to_string())??;
    let session = connect(Credentials::with_access_token(token)).await?;
    let mut held = SESSION.lock().await;
    if ATTEMPT.load(SeqCst) != attempt {
        session.shutdown();
        return Ok(false);
    }
    let reusable = Credentials {
        username: Some(session.username()),
        auth_type: AuthenticationType::AUTHENTICATION_STORED_SPOTIFY_CREDENTIALS,
        auth_data: session.auth_data(),
    };
    write(app, "login", &lock_login(&reusable)?, generation)?;
    if let Some(old) = held.replace(session) {
        old.shutdown();
    }
    Ok(true)
}

#[tauri::command(async)]
pub fn spotify_status(app: AppHandle) -> bool {
    saved(&app).is_some()
}

/// Opens Spotify's page and returns; the outcome comes later as an event.
#[tauri::command(async)]
pub fn spotify_sign_in(app: AppHandle) -> Result<(), String> {
    // Raised first, so that an earlier attempt lets go of the port.
    let attempt = ATTEMPT.fetch_add(1, SeqCst) + 1;
    let mut bound = TcpListener::bind(LISTENER);
    for _ in 0..10 {
        if bound.is_ok() {
            break;
        }
        std::thread::sleep(Duration::from_millis(100));
        bound = TcpListener::bind(LISTENER);
    }
    let listener = bound.map_err(|_| "Another program is using the Spotify sign-in port (8898). Close it, then try again.")?;
    let (state, verifier) = (random()?, random()?);
    let url = authorise_url(&SessionConfig::default().client_id, &state, &verifier)?;
    open_browser(url.as_str())?;
    std::thread::spawn(move || {
        let result = wait_for_code(&listener, &state, &ATTEMPT, attempt);
        drop(listener);
        if ATTEMPT.load(SeqCst) != attempt {
            return; // Replaced or signed out.
        }
        let done = result
            .unwrap_or_else(|| Err("Sign-in timed out".into()))
            .and_then(|code| tauri::async_runtime::block_on(finish(&app, code, verifier, attempt)));
        let _ = match done {
            Ok(true) => app.emit(CHANGED, true),
            Ok(false) => return,
            Err(error) => app.emit(FAILED, error),
        };
        if let Some(window) = app.get_webview_window("main") {
            let _ = window.set_focus();
        }
    });
    Ok(())
}

/// Forgets the sign-in and everything read with it.
#[tauri::command]
pub async fn spotify_sign_out(app: AppHandle) -> Result<(), String> {
    ATTEMPT.fetch_add(1, SeqCst);
    {
        let folder = folder(&app)?;
        let _held = files();
        GENERATION.fetch_add(1, SeqCst);
        match std::fs::remove_dir_all(folder) {
            Err(e) if e.kind() != ErrorKind::NotFound => return Err(e.to_string()),
            _ => {}
        }
    }
    library::forget();
    crate::youtube::web_player::forget(&app);
    if let Some(session) = SESSION.lock().await.take() {
        session.shutdown();
    }
    app.emit(CHANGED, false).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::{authorise_url, lock_login, unlock_login, AuthenticationType, Credentials, REDIRECT};

    #[test]
    fn asks_with_a_challenge_and_never_the_verifier() {
        let url = authorise_url("client", "state", "secret-verifier").unwrap();
        let query: Vec<_> = url.query_pairs().collect();
        assert!(query.iter().any(|(k, v)| k == "redirect_uri" && v == REDIRECT));
        assert!(query.iter().any(|(k, v)| k == "code_challenge_method" && v == "S256"));
        assert!(!url.as_str().contains("secret-verifier"));
    }

    #[test]
    fn keeps_the_sign_in_unreadable_but_recoverable() {
        let login = Credentials {
            username: Some("someone".into()),
            auth_type: AuthenticationType::AUTHENTICATION_STORED_SPOTIFY_CREDENTIALS,
            auth_data: b"reusable".to_vec(),
        };
        let locked = lock_login(&login).unwrap();
        assert!(!locked.windows(7).any(|w| w == b"someone"));
        assert_eq!(unlock_login(&locked), Some(login));
        assert_eq!(unlock_login(b"junk"), None);
    }
}
