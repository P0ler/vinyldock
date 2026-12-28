//! Signing in with Google in the user's own browser (OAuth for desktop apps),
//! then reading their playlists through the official YouTube Data API. The
//! password never comes near vinyldock. The app needs one OAuth client, made
//! once in Google Cloud Console and either built in or chosen as a file.

use super::api::{Card, Page, Song};
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::collections::HashSet;
use std::io::{ErrorKind, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering::SeqCst};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager, Url};
use tauri_plugin_dialog::DialogExt;

const CHANGED: &str = "account-changed";
const FAILED: &str = "account-failed";
const SCOPE: &str = "https://www.googleapis.com/auth/youtube.readonly";
const AUTHORISE: &str = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN: &str = "https://oauth2.googleapis.com/token";
const REVOKE: &str = "https://oauth2.googleapis.com/revoke";
const DATA: &str = "https://www.googleapis.com/youtube/v3";
const WAIT: Duration = Duration::from_secs(300);
const MOST_PAGES: usize = 20;
/// YouTube's number for its "Music" category.
const MUSIC_CATEGORY: &str = "10";

/// Only the latest press of the sign-in button is waited for.
static ATTEMPT: AtomicU64 = AtomicU64::new(0);
static ACCESS: Mutex<Option<(String, Instant)>> = Mutex::new(None);

struct Client {
    id: String,
    secret: String,
}

fn file(app: &AppHandle, name: &str) -> Result<PathBuf, String> {
    Ok(app.path().app_config_dir().map_err(|e| e.to_string())?.join(name))
}

/// The "desktop app" client file as Google Cloud Console hands it out.
fn read_client(text: &str) -> Option<Client> {
    let json: Value = serde_json::from_str(text).ok()?;
    let part = |name: &str| json["installed"][name].as_str().filter(|v| !v.is_empty()).map(String::from);
    Some(Client { id: part("client_id")?, secret: part("client_secret")? })
}

fn client(app: &AppHandle) -> Option<Client> {
    let chosen = file(app, "google_client.json").ok().and_then(|path| std::fs::read_to_string(path).ok());
    chosen.as_deref().and_then(read_client).or_else(|| {
        Some(Client {
            id: option_env!("VINYLDOCK_GOOGLE_CLIENT_ID")?.into(),
            secret: option_env!("VINYLDOCK_GOOGLE_CLIENT_SECRET")?.into(),
        })
    })
}

#[cfg(windows)]
/// Encrypts for this Windows user, or undoes it.
pub(crate) fn guard(data: &[u8], lock: bool) -> Result<Vec<u8>, String> {
    use windows::Win32::Foundation::{LocalFree, HLOCAL};
    use windows::Win32::Security::Cryptography::{CryptProtectData, CryptUnprotectData, CRYPT_INTEGER_BLOB};
    let input = CRYPT_INTEGER_BLOB { cbData: data.len() as u32, pbData: data.as_ptr().cast_mut() };
    let mut output = CRYPT_INTEGER_BLOB::default();
    // Neither call writes to the input; Windows allocates the output.
    unsafe {
        if lock {
            CryptProtectData(&input, None, None, None, None, 0, &mut output)
        } else {
            CryptUnprotectData(&input, None, None, None, None, 0, &mut output)
        }
        .map_err(|e| e.to_string())?;
        let bytes = std::slice::from_raw_parts(output.pbData, output.cbData as usize).to_vec();
        LocalFree(Some(HLOCAL(output.pbData.cast())));
        Ok(bytes)
    }
}

/// There is no DPAPI here: the file is left readable by its owner alone (see
/// `write_private`), not encrypted.
#[cfg(not(windows))]
pub(crate) fn guard(data: &[u8], _lock: bool) -> Result<Vec<u8>, String> {
    Ok(data.to_vec())
}

/// Writes a sign-in file that only this user may read.
pub(crate) fn write_private(path: &std::path::Path, data: &[u8]) -> Result<(), String> {
    let mut options = std::fs::OpenOptions::new();
    options.write(true).create(true).truncate(true);
    #[cfg(unix)]
    std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
    options.open(path).and_then(|mut file| file.write_all(data)).map_err(|e| e.to_string())
}

/// The long-lived token that stands for the sign-in.
fn saved(app: &AppHandle) -> Option<String> {
    let bytes = std::fs::read(file(app, "google_token").ok()?).ok()?;
    String::from_utf8(guard(&bytes, false).ok()?).ok()
}

fn agent() -> ureq::Agent {
    ureq::Agent::config_builder()
        .timeout_global(Some(Duration::from_secs(20)))
        .http_status_as_error(false) // Google explains itself in the body.
        .build()
        .into()
}

/// The answer of a Google address, or what it said was wrong.
fn answer(sent: Result<ureq::http::Response<ureq::Body>, ureq::Error>) -> Result<Value, String> {
    let mut response = sent.map_err(|e| format!("Google did not answer: {e}"))?;
    let status = response.status();
    let body: Value = response.body_mut().read_json().unwrap_or_default();
    if status.is_success() {
        return Ok(body);
    }
    let why = body["error"]["message"].as_str().or_else(|| body["error_description"].as_str()).or_else(|| body["error"].as_str());
    Err(format!("Google refused: {}", why.unwrap_or(status.as_str())))
}

pub(crate) fn random() -> Result<String, String> {
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes).map_err(|e| e.to_string())?;
    Ok(URL_SAFE_NO_PAD.encode(bytes))
}

pub(crate) fn challenge(verifier: &str) -> String {
    URL_SAFE_NO_PAD.encode(Sha256::digest(verifier))
}

/// Opens the default browser, with no shell to misread the address.
pub(crate) fn open_browser(url: &str) -> Result<(), String> {
    let mut command = if cfg!(windows) {
        let mut command = std::process::Command::new("rundll32");
        command.arg("url.dll,FileProtocolHandler");
        command
    } else if cfg!(target_os = "macos") {
        std::process::Command::new("open")
    } else {
        std::process::Command::new("xdg-open")
    };
    command.arg(url).spawn().map_err(|e| format!("the browser did not open: {e}"))?;
    Ok(())
}

/// What the browser brought back to our local address: the code, or a refusal.
fn outcome(request: &str, state: &str) -> Option<Result<String, String>> {
    let target = request.lines().next()?.split_whitespace().nth(1)?;
    let url = Url::parse(&format!("http://127.0.0.1{target}")).ok()?;
    let value = |name: &str| url.query_pairs().find(|(k, _)| k == name).map(|(_, v)| v.into_owned());
    if value("state").as_deref() != Some(state) {
        return None; // Not an answer to our question.
    }
    match value("code") {
        Some(code) => Some(Ok(code)),
        None => Some(Err("Sign-in was cancelled".into())),
    }
}

fn reply(mut stream: TcpStream, words: &str) {
    let page = format!("<!doctype html><meta charset=utf-8><title>vinyldock</title><body style=\"font:18px sans-serif;background:#111;color:#eee;text-align:center;padding-top:20vh\">{words}");
    let _ = write!(stream, "HTTP/1.1 200 OK\r\nContent-Type: text/html\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{page}", page.len());
}

/// Waits for the browser to return, unless a newer attempt replaces this one.
pub(crate) fn wait_for_code(listener: &TcpListener, state: &str, latest: &AtomicU64, attempt: u64) -> Option<Result<String, String>> {
    listener.set_nonblocking(true).ok()?;
    let start = Instant::now();
    while latest.load(SeqCst) == attempt && start.elapsed() < WAIT {
        let mut stream = match listener.accept() {
            Ok((stream, _)) => stream,
            Err(e) if e.kind() == ErrorKind::WouldBlock => {
                std::thread::sleep(Duration::from_millis(200));
                continue;
            }
            Err(e) => return Some(Err(e.to_string())),
        };
        let _ = stream.set_nonblocking(false);
        let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
        let mut bytes = [0u8; 8192];
        let read = stream.read(&mut bytes).unwrap_or(0);
        match outcome(&String::from_utf8_lossy(&bytes[..read]), state) {
            Some(result) => {
                reply(stream, if result.is_ok() { "Signed in. You can close this tab and go back to vinyldock." } else { "Sign-in cancelled. You can close this tab." });
                return Some(result);
            }
            None => reply(stream, ""),
        }
    }
    None
}

fn keep(app: &AppHandle, answer: &Value) -> Result<(), String> {
    let access = answer["access_token"].as_str().ok_or("Google sent no token")?;
    let seconds = answer["expires_in"].as_u64().unwrap_or(3600).saturating_sub(60);
    *ACCESS.lock().unwrap_or_else(|e| e.into_inner()) = Some((access.to_string(), Instant::now() + Duration::from_secs(seconds)));
    if let Some(refresh) = answer["refresh_token"].as_str() {
        let path = file(app, "google_token")?;
        std::fs::create_dir_all(path.parent().ok_or("no folder")?).map_err(|e| e.to_string())?;
        write_private(&path, &guard(refresh.as_bytes(), true)?)?;
    }
    Ok(())
}

fn access(app: &AppHandle) -> Result<String, String> {
    if let Some((token, until)) = ACCESS.lock().unwrap_or_else(|e| e.into_inner()).clone() {
        if Instant::now() < until {
            return Ok(token);
        }
    }
    let client = client(app).ok_or("Google sign-in is not set up")?;
    let refresh = saved(app).ok_or("Sign in to see your playlists")?;
    let form = [("client_id", client.id.as_str()), ("client_secret", &client.secret), ("refresh_token", &refresh), ("grant_type", "refresh_token")];
    let answer = answer(agent().post(TOKEN).send_form(form)).map_err(|e| format!("{e}. Sign out and sign in again."))?;
    keep(app, &answer)?;
    answer["access_token"].as_str().map(String::from).ok_or_else(|| "Google sent no token".into())
}

#[tauri::command(async)]
pub fn account_status(app: AppHandle) -> bool {
    client(&app).is_some() && saved(&app).is_some()
}

/// "browser" once Google's page is open, or "setup" when there is no client yet.
#[tauri::command(async)]
pub fn account_sign_in(app: AppHandle) -> Result<&'static str, String> {
    let Some(client) = client(&app) else {
        return Ok("setup");
    };
    let listener = TcpListener::bind("127.0.0.1:0").map_err(|e| e.to_string())?;
    let redirect = format!("http://127.0.0.1:{}", listener.local_addr().map_err(|e| e.to_string())?.port());
    let (state, verifier) = (random()?, random()?);
    let url = Url::parse_with_params(
        AUTHORISE,
        [
            ("client_id", client.id.as_str()),
            ("redirect_uri", &redirect),
            ("response_type", "code"),
            ("scope", SCOPE),
            ("state", &state),
            ("code_challenge", &challenge(&verifier)),
            ("code_challenge_method", "S256"),
            ("access_type", "offline"),
            ("prompt", "consent select_account"),
        ],
    )
    .map_err(|e| e.to_string())?;
    open_browser(url.as_str())?;
    let attempt = ATTEMPT.fetch_add(1, SeqCst) + 1;
    std::thread::spawn(move || {
        let Some(result) = wait_for_code(&listener, &state, &ATTEMPT, attempt) else {
            return;
        };
        let done = result.and_then(|code| {
            let form = [
                ("client_id", client.id.as_str()),
                ("client_secret", &client.secret),
                ("code", &code),
                ("code_verifier", &verifier),
                ("redirect_uri", &redirect),
                ("grant_type", "authorization_code"),
            ];
            keep(&app, &answer(agent().post(TOKEN).send_form(form))?)
        });
        let _ = match done {
            Ok(()) => app.emit(CHANGED, true),
            Err(error) => app.emit(FAILED, error),
        };
        if let Some(window) = app.get_webview_window("main") {
            let _ = window.set_focus();
        }
    });
    Ok("browser")
}

/// Takes the client file downloaded from Google. Returns whether one was chosen.
#[tauri::command(async)]
pub fn account_add_client(app: AppHandle) -> Result<bool, String> {
    let picked = app.dialog().file().add_filter("Google OAuth client", &["json"]).blocking_pick_file();
    let Some(picked) = picked else {
        return Ok(false);
    };
    let text = std::fs::read_to_string(picked.into_path().map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
    read_client(&text).ok_or("That is not the file of a \"Desktop app\" OAuth client")?;
    let path = file(&app, "google_client.json")?;
    std::fs::create_dir_all(path.parent().ok_or("no folder")?).map_err(|e| e.to_string())?;
    std::fs::write(path, text).map_err(|e| e.to_string())?;
    Ok(true)
}

#[tauri::command(async)]
pub fn account_sign_out(app: AppHandle) -> Result<(), String> {
    if let Some(token) = saved(&app) {
        // Best done, but signing out here must work without the network.
        let _ = agent().post(REVOKE).send_form([("token", token.as_str())]);
    }
    *ACCESS.lock().unwrap_or_else(|e| e.into_inner()) = None;
    match std::fs::remove_file(file(&app, "google_token")?) {
        Err(e) if e.kind() != ErrorKind::NotFound => return Err(e.to_string()),
        _ => {}
    }
    app.emit(CHANGED, false).map_err(|e| e.to_string())
}

/// Every item of a Data API list, a bounded number of pages of it.
fn listed(app: &AppHandle, what: &str, query: &[(&str, &str)]) -> Result<Vec<Value>, String> {
    let token = format!("Bearer {}", access(app)?);
    let mut items = Vec::new();
    let mut next = String::new();
    for _ in 0..MOST_PAGES {
        let mut url = Url::parse_with_params(&format!("{DATA}/{what}"), query).map_err(|e| e.to_string())?;
        url.query_pairs_mut().append_pair("maxResults", "50").append_pair("pageToken", &next);
        let body = answer(agent().get(url.as_str()).header("Authorization", &token).call())?;
        items.extend(body["items"].as_array().cloned().unwrap_or_default());
        match body["nextPageToken"].as_str() {
            Some(token) => next = token.to_string(),
            None => break,
        }
    }
    Ok(items)
}

fn thumbnail(snippet: &Value) -> String {
    let thumbs = &snippet["thumbnails"];
    ["maxres", "high", "medium", "default"].iter().find_map(|size| thumbs[*size]["url"].as_str()).unwrap_or_default().to_string()
}

fn card(id: &str, title: &str, subtitle: String, cover: String) -> Card {
    // "my:" tells the track list to ask as the signed-in user.
    Card { id: format!("my:{id}"), title: title.to_string(), subtitle, cover, kind: "playlist" }
}

#[tauri::command(async)]
pub fn account_playlists(app: AppHandle) -> Result<Vec<Card>, String> {
    let found = listed(&app, "playlists", &[("part", "snippet,contentDetails"), ("mine", "true")])?;
    let mut cards = Vec::new();
    if !songs_of(&app, "LL")?.is_empty() {
        cards.push(card("LL", "Liked music", "From your YouTube likes".into(), String::new()));
    }
    // A playlist of videos with no music among them is left out.
    for item in &found {
        let snippet = &item["snippet"];
        let (Some(id), Some(title)) = (item["id"].as_str(), snippet["title"].as_str()) else {
            continue;
        };
        let count = songs_of(&app, id)?.len();
        if count > 0 {
            let words = if count == 1 { "1 song".into() } else { format!("{count} songs") };
            cards.push(card(id, title, words, thumbnail(snippet)));
        }
    }
    Ok(cards)
}

/// "PT1H2M3S" in seconds.
fn length(text: &str) -> f64 {
    let (mut total, mut number) = (0.0, 0.0);
    for c in text.chars() {
        match c {
            '0'..='9' => number = number * 10.0 + f64::from(c as u8 - b'0'),
            'H' => (total, number) = (total + number * 3600.0, 0.0),
            'M' => (total, number) = (total + number * 60.0, 0.0),
            'S' => (total, number) = (total + number, 0.0),
            _ => number = 0.0,
        }
    }
    total
}

/// The music in one of the user's lists; other videos are passed over.
fn songs_of(app: &AppHandle, id: &str) -> Result<Vec<Song>, String> {
    let items = listed(app, "playlistItems", &[("part", "snippet"), ("playlistId", id)])?;
    let mut songs: Vec<Song> = items
        .iter()
        .filter_map(|item| {
            let snippet = &item["snippet"];
            // Deleted and private videos have no owner and cannot be played.
            let owner = snippet["videoOwnerChannelTitle"].as_str()?;
            Some(Song {
                id: snippet["resourceId"]["videoId"].as_str()?.to_string(),
                title: snippet["title"].as_str()?.to_string(),
                artist: owner.strip_suffix(" - Topic").unwrap_or(owner).to_string(),
                cover: thumbnail(snippet),
                ..Song::default()
            })
        })
        .collect();
    // Lists do not say how long their videos are, or what kind.
    let mut music = HashSet::new();
    for part in songs.chunks_mut(50) {
        let ids = part.iter().map(|s| s.id.as_str()).collect::<Vec<_>>().join(",");
        let videos = listed(app, "videos", &[("part", "contentDetails,snippet"), ("id", &ids)])?;
        for song in part {
            let video = videos.iter().find(|v| v["id"].as_str() == Some(&song.id));
            song.duration = video.and_then(|v| v["contentDetails"]["duration"].as_str()).map_or(0.0, length);
            if video.is_some_and(|v| v["snippet"]["categoryId"] == MUSIC_CATEGORY) {
                music.insert(song.id.clone());
            }
        }
    }
    songs.retain(|song| music.contains(&song.id));
    Ok(songs)
}

/// `id` comes without "my:".
pub fn tracks(app: &AppHandle, id: &str) -> Result<Page, String> {
    let songs = songs_of(app, id)?;
    let title = match id {
        "LL" => "Liked music".to_string(),
        _ => listed(app, "playlists", &[("part", "snippet"), ("id", id)])?
            .first()
            .and_then(|p| p["snippet"]["title"].as_str())
            .unwrap_or("Playlist")
            .to_string(),
    };
    let cover = songs.first().map(|s| s.cover.clone()).unwrap_or_default();
    Ok(Page { title, subtitle: "YouTube".into(), cover, songs })
}

#[cfg(test)]
mod tests {
    use super::{challenge, guard, length, outcome, read_client};

    #[test]
    fn makes_the_challenge_of_the_oauth_standard() {
        // The worked example of RFC 7636.
        assert_eq!(challenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"), "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
    }

    #[test]
    fn takes_only_the_answer_to_its_own_question() {
        assert_eq!(outcome("GET /?state=abc&code=4%2Fx HTTP/1.1\r\n", "abc"), Some(Ok("4/x".into())));
        assert!(matches!(outcome("GET /?state=abc&error=access_denied HTTP/1.1", "abc"), Some(Err(_))));
        assert_eq!(outcome("GET /?state=other&code=x HTTP/1.1", "abc"), None);
        assert_eq!(outcome("GET /favicon.ico HTTP/1.1", "abc"), None);
    }

    #[test]
    fn reads_only_a_desktop_client() {
        assert!(read_client(r#"{"installed":{"client_id":"a","client_secret":"b"}}"#).is_some());
        assert!(read_client(r#"{"web":{"client_id":"a","client_secret":"b"}}"#).is_none());
    }

    #[test]
    fn reads_video_lengths() {
        assert_eq!(length("PT1H2M3S"), 3723.0);
        assert_eq!(length("PT45S"), 45.0);
    }

    #[cfg(windows)]
    #[test]
    fn keeps_the_token_unreadable_but_recoverable() {
        let locked = guard(b"token", true).unwrap();
        assert_ne!(locked, b"token");
        assert_eq!(guard(&locked, false).unwrap(), b"token");
    }
}
