//! Liking and unliking songs in the signed-in user's Spotify Liked Songs.
//! The request is the one ryotunes (GPL-3.0, github.com/ryoku-dev/ryotunes)
//! makes through go-librespot. It is unofficial and can change.

use super::library::{cache_name, uris_in, Matched};
use super::{find_track, folder, session, PATIENCE};
use http::{header, HeaderMap, HeaderValue, Method};
use librespot_core::session::Session;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::AppHandle;

const TYPE: &str = "application/vnd.collection-v2.spotify.proto";

fn liked_list(session: &Session) -> String {
    format!("spotify:user:{}:collection", session.username())
}

/// The addresses of everything in Liked Songs.
#[tauri::command]
pub async fn spotify_liked_ids(app: AppHandle) -> Result<Vec<String>, String> {
    let session = session(&app).await?;
    uris_in(&session, &liked_list(&session)).await
}

/// Likes or unlikes a song and says which Spotify track that was. A song that
/// came from Liked Songs is matched back through what was kept when it was
/// read. Nothing is ever removed on the strength of a search.
#[tauri::command]
pub async fn spotify_like(app: AppHandle, id: String, title: String, artist: String, liked: bool) -> Result<String, String> {
    let session = session(&app).await?;
    let uri = if id.starts_with("spotify:track:") {
        id
    } else if let Some(uri) = kept(&app, &liked_list(&session), &id) {
        uri
    } else if liked {
        find_track(&app, &format!("{title} {artist}")).await?
    } else {
        return Err("This song could not be matched to one on Spotify, so remove it there".into());
    };
    let now = SystemTime::now().duration_since(UNIX_EPOCH).map(|t| t.as_secs()).unwrap_or(0);
    let body = request(&session.username(), &uri, liked, now);
    let mut headers = HeaderMap::new();
    headers.insert(header::CONTENT_TYPE, HeaderValue::from_static(TYPE));
    headers.insert(header::ACCEPT, HeaderValue::from_static(TYPE));
    let sent = session.spclient().request(&Method::POST, "/collection/v2/write", Some(headers), Some(&body));
    tokio::time::timeout(PATIENCE, sent)
        .await
        .map_err(|_| "Spotify did not answer".to_string())?
        .map_err(|e| format!("Spotify did not take the change: {e}"))?;
    Ok(uri)
}

/// The Spotify address of a song listed from Liked Songs under another id.
fn kept(app: &AppHandle, list: &str, id: &str) -> Option<String> {
    let bytes = std::fs::read(folder(app).ok()?.join(cache_name(list))).ok()?;
    let matched: Matched = serde_json::from_slice(&bytes).ok()?;
    matched.found.into_iter().find(|(_, song)| song.as_ref().is_some_and(|song| song.id == id)).map(|(uri, _)| uri)
}

/// A protobuf `WriteRequest` (collection/v2), written by hand: librespot does
/// not build that message.
fn request(username: &str, uri: &str, liked: bool, now: u64) -> Vec<u8> {
    let mut item = Vec::new();
    text(&mut item, 1, uri);
    number(&mut item, if liked { 2 } else { 3 }, if liked { now } else { 1 });
    let mut request = Vec::new();
    text(&mut request, 1, username);
    text(&mut request, 2, "collection");
    bytes(&mut request, 3, &item);
    request
}

fn varint(out: &mut Vec<u8>, mut value: u64) {
    while value >= 0x80 {
        out.push(value as u8 | 0x80);
        value >>= 7;
    }
    out.push(value as u8);
}

fn number(out: &mut Vec<u8>, field: u64, value: u64) {
    varint(out, field << 3);
    varint(out, value);
}

fn bytes(out: &mut Vec<u8>, field: u64, value: &[u8]) {
    varint(out, field << 3 | 2);
    varint(out, value.len() as u64);
    out.extend_from_slice(value);
}

fn text(out: &mut Vec<u8>, field: u64, value: &str) {
    bytes(out, field, value.as_bytes());
}

#[cfg(test)]
mod tests {
    use super::request;

    #[test]
    fn says_whether_the_song_is_added_or_removed() {
        // username "u", set "collection", one item: uri "t", added_at 300.
        let added = request("u", "t", true, 300);
        assert_eq!(added, b"\x0a\x01u\x12\x0acollection\x1a\x06\x0a\x01t\x10\xac\x02");
        // is_removed set, and no time.
        let removed = request("u", "t", false, 300);
        assert!(removed.ends_with(b"\x1a\x05\x0a\x01t\x18\x01"));
    }
}
