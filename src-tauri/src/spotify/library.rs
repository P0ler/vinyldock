//! The signed-in user's playlists, and each of their songs looked up on YouTube
//! Music. What was found is kept on disk, so a song is looked up only once.

use super::{folder, session, write, GENERATION};
use crate::youtube::api::{Card, Page, Song};
use crate::youtube::spotify::{find, Wanted};
use librespot_core::{session::Session, spotify_uri::SpotifyUri};
use librespot_metadata::{Metadata, Playlist, Track};
use librespot_protocol::{context_page::ContextPage, playlist4_external::SelectedListContent};
use protobuf::Message;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::{HashMap, HashSet};
use std::sync::atomic::Ordering::SeqCst;
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::Duration;
use tauri::{AppHandle, Emitter};
use tokio::sync::Semaphore;
use tokio::task::JoinSet;

/// Playlists asked for at a time.
const PLAYLISTS: usize = 200;
/// Songs being looked up at once, over all lists together.
const AT_ONCE: usize = 6;
/// Songs looked up between two saves, so that little is lost if the app closes.
const SAVE_EVERY: usize = 30;
const LIKED: &str = "Liked Songs";
const COVER_PATIENCE: Duration = Duration::from_secs(20);
const COVERS_A_TIME: usize = 40;
const COVER_FILE: &str = "covers.json";
const COVERS_FOUND: &str = "spotify-covers";

static LOOKUPS: Semaphore = Semaphore::const_new(AT_ONCE);
/// Apart from `LOOKUPS`, so that pictures never hold up song matching.
static PICTURES: Semaphore = Semaphore::const_new(4);
/// Playlist names by address, from the last listing.
static NAMES: Mutex<Option<HashMap<String, String>>> = Mutex::new(None);
/// One matching of a list at a time; a second opening waits and finds it done.
static BUSY: Mutex<Option<HashMap<String, Arc<tokio::sync::Mutex<()>>>>> = Mutex::new(None);

/// What is kept for one list: every song looked up, found or not.
#[derive(Serialize, Deserialize, Default)]
pub(super) struct Matched {
    pub(super) found: HashMap<String, Option<Song>>,
}

impl Matched {
    /// Drops songs no longer in the list, and says which still need looking up.
    fn refresh(&mut self, uris: &[String]) -> Vec<String> {
        let mut listed: HashSet<&str> = uris.iter().map(String::as_str).collect();
        self.found.retain(|uri, _| listed.contains(uri.as_str()));
        listed.retain(|uri| !self.found.contains_key(*uri));
        uris.iter().filter(|uri| listed.remove(uri.as_str())).cloned().collect()
    }

    /// The songs found, in the list's order.
    fn songs(&self, uris: &[String]) -> Vec<Song> {
        uris.iter().filter_map(|uri| self.found.get(uri)?.clone()).collect()
    }
}

fn names() -> MutexGuard<'static, Option<HashMap<String, String>>> {
    NAMES.lock().unwrap_or_else(|e| e.into_inner())
}

pub(super) fn forget() {
    *names() = None;
}

fn card(uri: &str, title: &str, subtitle: String, cover: String) -> Card {
    // "sp:" tells the track list to ask Spotify and match the songs.
    Card { id: format!("sp:{uri}"), title: title.to_string(), subtitle, cover, kind: "playlist" }
}

fn counted(count: usize) -> String {
    if count == 1 { "1 song".into() } else { format!("{count} songs") }
}

/// Where Spotify serves a picture from, given its id.
fn picture_url(id: &[u8]) -> String {
    if id.is_empty() {
        return String::new();
    }
    let hex: String = id.iter().map(|b| format!("{b:02x}")).collect();
    format!("https://i.scdn.co/image/{hex}")
}

/// A picture for a list the library listing gave none for: the list's own,
/// or else the album cover of its first song, as most lists have no picture.
async fn cover_of(session: Session, uri: String) -> Option<String> {
    let _turn = PICTURES.acquire().await.ok()?;
    let list = Playlist::get(&session, &SpotifyUri::from_uri(&uri).ok()?).await.ok()?;
    if let Some(size) = list.attributes.picture_sizes.first() {
        return Some(size.url.clone());
    }
    let own = picture_url(&list.attributes.picture);
    if !own.is_empty() {
        return Some(own);
    }
    // An empty address says there is no picture, so it is not asked for again;
    // `None` is a request that failed, which is.
    let first = list.contents.items.iter().find(|i| i.id.to_uri().is_ok_and(|u| u.starts_with("spotify:track:")));
    let Some(first) = first else { return Some(String::new()) };
    let track = Track::get(&session, &first.id).await.ok()?;
    let Some(image) = track.album.covers.iter().max_by_key(|i| i.width) else { return Some(String::new()) };
    Some(format!("https://i.scdn.co/image/{}", image.id.to_base16().ok()?))
}

/// The pictures already found, by card id. Signing out removes the file.
fn known_covers(app: &AppHandle) -> HashMap<String, String> {
    folder(app)
        .ok()
        .and_then(|folder| std::fs::read(folder.join(COVER_FILE)).ok())
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .unwrap_or_default()
}

/// Looks up the missing pictures behind the library's back, then saves them and
/// tells the page. Only so many at a time: librespot limits how often it asks.
async fn add_covers(app: AppHandle, session: Session, ids: Vec<String>, generation: u64) {
    let mut running = JoinSet::new();
    for id in ids.into_iter().take(COVERS_A_TIME) {
        let session = session.clone();
        running.spawn(async move {
            let uri = id.trim_start_matches("sp:").to_string();
            (id, cover_of(session, uri).await)
        });
    }
    let mut found = HashMap::new();
    let _ = tokio::time::timeout(COVER_PATIENCE, async {
        while let Some(finished) = running.join_next().await {
            if let Ok((id, Some(cover))) = finished {
                found.insert(id, cover);
            }
        }
    })
    .await;
    if found.is_empty() || GENERATION.load(SeqCst) != generation {
        return;
    }
    let mut all = known_covers(&app);
    all.extend(found.clone());
    let saved = serde_json::to_vec(&all).map_err(|e| e.to_string());
    if saved.and_then(|bytes| write(&app, COVER_FILE, &bytes, generation)).is_ok() {
        let _ = app.emit(COVERS_FOUND, found);
    }
}

/// Liked Songs, then every playlist in the user's library.
async fn playlists(session: &Session) -> Result<Vec<Card>, String> {
    let generation = GENERATION.load(SeqCst);
    let liked = format!("spotify:user:{}:collection", session.username());
    let mut cards = vec![card(&liked, LIKED, "From Spotify".into(), String::new())];
    let mut seen = HashSet::new();
    let mut from = 0;
    loop {
        let bytes = session
            .spclient()
            .get_rootlist(from, Some(PLAYLISTS))
            .await
            .map_err(|e| format!("could not read your playlists: {e}"))?;
        let list = SelectedListContent::parse_from_bytes(&bytes).map_err(|e| e.to_string())?;
        let contents = list.contents.get_or_default();
        let before = seen.len();
        // Folders are listed here too, as markers around their playlists.
        for (item, meta) in contents.items.iter().zip(&contents.meta_items) {
            let attributes = meta.attributes.get_or_default();
            let name = attributes.name();
            if !item.uri().contains(":playlist:") || name.is_empty() || !seen.insert(item.uri().to_string()) {
                continue;
            }
            let cover = match attributes.picture_size.first() {
                Some(size) => size.url().to_string(),
                None => picture_url(attributes.picture()),
            };
            cards.push(card(item.uri(), name, counted(meta.length().max(0) as usize), cover));
        }
        from += contents.items.len();
        let more = contents.truncated() || contents.items.len() >= PLAYLISTS;
        if !more || contents.items.is_empty() || seen.len() == before {
            break;
        }
    }
    if GENERATION.load(SeqCst) != generation {
        return Err("Signed out of Spotify".into());
    }
    *names() = Some(
        cards.iter().map(|c| (c.id.trim_start_matches("sp:").to_string(), c.title.clone())).collect(),
    );
    Ok(cards)
}

#[tauri::command]
pub async fn spotify_playlists(app: AppHandle) -> Result<Vec<Card>, String> {
    let generation = GENERATION.load(SeqCst);
    let session = session(&app).await?;
    let mut cards = playlists(&session).await?;
    let known = known_covers(&app);
    let mut missing = Vec::new();
    for card in &mut cards {
        if !card.cover.is_empty() || !card.id.contains(":playlist:") {
            continue;
        }
        match known.get(&card.id) {
            Some(cover) => card.cover = cover.clone(),
            None => missing.push(card.id.clone()),
        }
    }
    if !missing.is_empty() {
        tauri::async_runtime::spawn(add_covers(app, session, missing, generation));
    }
    Ok(cards)
}

fn add_tracks(uris: &mut Vec<String>, page: &ContextPage) {
    let found = page.tracks.iter().map(|t| t.uri());
    // Local files and podcast episodes cannot be looked up.
    uris.extend(found.filter(|u| u.starts_with("spotify:track:")).map(String::from));
}

/// A page that a list only points to.
async fn page_at(session: &Session, url: &str) -> Result<ContextPage, String> {
    let failed = |e: String| format!("Spotify did not send the whole list: {e}");
    let bytes = session.spclient().get_next_page(url).await.map_err(|e| failed(e.to_string()))?;
    let options = protobuf_json_mapping::ParseOptions { ignore_unknown_fields: true, ..Default::default() };
    protobuf_json_mapping::parse_from_str_with_options(&String::from_utf8_lossy(&bytes), &options)
        .map_err(|e| failed(e.to_string()))
}

/// Every song of a list. Part of a list is an error, not a shorter list.
pub(super) async fn uris_in(session: &Session, context: &str) -> Result<Vec<String>, String> {
    let found = session
        .spclient()
        .get_context(context)
        .await
        .map_err(|e| format!("Spotify did not answer: {e}"))?;
    let mut uris = Vec::new();
    let mut asked = HashSet::new();
    for first in &found.pages {
        let mut page = first.clone();
        if page.tracks.is_empty() && !page.page_url().is_empty() && asked.insert(page.page_url().to_string()) {
            page = page_at(session, first.page_url()).await?;
        }
        loop {
            add_tracks(&mut uris, &page);
            let next = page.next_page_url().to_string();
            if next.is_empty() || !asked.insert(next.clone()) {
                break;
            }
            page = page_at(session, &next).await?;
        }
    }
    Ok(uris)
}

/// The song on YouTube Music: `Ok(None)` when it is not there, `Err` when it
/// could not be asked, so that it is tried again another time.
async fn look_up(session: Session, uri: String) -> Result<Option<Song>, String> {
    let _turn = LOOKUPS.acquire().await.map_err(|e| e.to_string())?;
    let id = SpotifyUri::from_uri(&uri).map_err(|e| e.to_string())?;
    let track = Track::get(&session, &id).await.map_err(|e| e.to_string())?;
    let artists: Vec<&str> = track.artists.0.iter().map(|a| a.name.as_str()).collect();
    let wanted = Wanted {
        artists: artists.join(", "),
        seconds: f64::from(track.duration) / 1000.0,
        title: track.name,
    };
    tauri::async_runtime::spawn_blocking(move || find(&wanted)).await.map_err(|e| e.to_string())?
}

/// A file name for a list's address.
pub(super) fn cache_name(uri: &str) -> String {
    let hash: String = Sha256::digest(uri).iter().take(16).map(|b| format!("{b:02x}")).collect();
    format!("list-{hash}.json")
}

/// The songs of one list, as YouTube Music has them. `uri` comes without "sp:".
pub async fn tracks(app: &AppHandle, uri: &str) -> Result<Page, String> {
    let generation = GENERATION.load(SeqCst);
    let session = session(app).await?;
    let turn = BUSY
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .get_or_insert_with(HashMap::new)
        .entry(uri.to_string())
        .or_default()
        .clone();
    let _turn = turn.lock().await;

    let known = || names().as_ref().and_then(|n| n.get(uri).cloned());
    let title = match known() {
        Some(title) => title,
        None => {
            playlists(&session).await?;
            known().unwrap_or_else(|| "Playlist".into())
        }
    };
    let uris = uris_in(&session, uri).await?;
    let file = cache_name(uri);
    let mut matched: Matched = std::fs::read(folder(app)?.join(&file))
        .ok()
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .unwrap_or_default();
    let save = |matched: &Matched| {
        let bytes = serde_json::to_vec(matched).map_err(|e| e.to_string())?;
        write(app, &file, &bytes, generation)
    };

    let mut waiting = matched.refresh(&uris).into_iter();
    let mut running = JoinSet::new();
    let (mut done, mut failure) = (0, None);
    loop {
        while running.len() < AT_ONCE {
            let Some(uri) = waiting.next() else { break };
            let session = session.clone();
            running.spawn(async move { (uri.clone(), look_up(session, uri).await) });
        }
        let Some(finished) = running.join_next().await else { break };
        if GENERATION.load(SeqCst) != generation {
            return Err("Signed out of Spotify".into()); // Dropping the set stops the rest.
        }
        match finished {
            Ok((uri, Ok(song))) => {
                matched.found.insert(uri, song);
            }
            Ok((_, Err(error))) => failure = Some(error),
            Err(error) => failure = Some(error.to_string()),
        }
        done += 1;
        if done % SAVE_EVERY == 0 {
            save(&matched)?;
        }
    }
    save(&matched)?;

    let songs = matched.songs(&uris);
    if let (true, Some(error)) = (songs.is_empty(), failure) {
        return Err(format!("The songs could not be matched: {error}"));
    }
    let missed = uris.len() - songs.len();
    let subtitle = match missed {
        0 => format!("Spotify • {}", counted(songs.len())),
        _ => format!("Spotify • {} • {missed} not found", counted(songs.len())),
    };
    let cover = songs.first().map(|s| s.cover.clone()).unwrap_or_default();
    Ok(Page { title, subtitle, cover, songs })
}

#[cfg(test)]
mod tests {
    use super::{cache_name, picture_url, Matched, Song};

    fn list(uris: &[&str]) -> Vec<String> {
        uris.iter().map(|u| u.to_string()).collect()
    }

    fn song(title: &str) -> Option<Song> {
        Some(Song { title: title.into(), ..Song::default() })
    }

    #[test]
    fn only_new_songs_are_looked_up_again() {
        let mut matched = Matched::default();
        matched.found.insert("a".into(), song("A"));
        matched.found.insert("gone".into(), song("Gone"));
        matched.found.insert("missing".into(), None);
        let uris = list(&["b", "missing", "a", "b", "c"]);
        assert_eq!(matched.refresh(&uris), list(&["b", "c"]));
        assert!(!matched.found.contains_key("gone"));
    }

    #[test]
    fn songs_follow_the_lists_order_and_skip_the_unfound() {
        let mut matched = Matched::default();
        matched.found.insert("a".into(), song("A"));
        matched.found.insert("b".into(), song("B"));
        matched.found.insert("c".into(), None);
        let titles: Vec<_> = matched.songs(&list(&["b", "c", "a", "b"])).into_iter().map(|s| s.title).collect();
        assert_eq!(titles, ["B", "A", "B"]);
    }

    #[test]
    fn a_picture_id_becomes_its_address() {
        assert_eq!(picture_url(&[0xab, 0x01]), "https://i.scdn.co/image/ab01");
        assert_eq!(picture_url(&[]), "");
    }

    #[test]
    fn a_list_address_becomes_a_safe_file_name() {
        let name = cache_name("spotify:user:a/b:collection");
        assert!(name.starts_with("list-") && name.ends_with(".json"));
        assert!(name.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'.'));
        assert_ne!(name, cache_name("spotify:playlist:x"));
    }
}
