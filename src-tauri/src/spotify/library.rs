//! The signed-in user's playlists and Spotify's search, asked through the same
//! sign-in as playback, so nobody has to register a developer app. These are
//! Spotify's own internal addresses and can change without notice.
//!
//! The batched song lookup and the playlist covers follow Spotifast
//! (https://github.com/crmne/spotifast), MIT; see THIRD_PARTY_NOTICES.md.

use super::with;
use librespot::connect::{LoadRequest, LoadRequestOptions, PlayingTrack, Spirc};
use librespot::core::session::Session;
use librespot::metadata::Track;
use librespot::protocol::{
    context_page::ContextPage,
    extended_metadata::{BatchedEntityRequest, EntityRequest, ExtensionQuery},
    extension_kind::ExtensionKind,
    metadata::Track as TrackMessage,
    playlist4_external::{ListAttributes, SelectedListContent},
};
use protobuf::{EnumOrUnknown, Message};
use std::collections::HashMap;
use serde::Serialize;
use tauri::AppHandle;

/// Songs shown for one playlist or search, asked about `AT_ONCE` at a time.
const SONGS: usize = 1000;
const AT_ONCE: usize = 100;
const PLAYLISTS: usize = 500;
const IMAGE_HOST: &str = "https://i.scdn.co/image/";
const SIGNED_OUT: &str = "Spotify is not connected";

#[derive(Serialize)]
pub struct Playlist {
    uri: String,
    name: String,
    count: i32,
    /// An image address, or empty.
    cover: String,
}

#[derive(Clone, Serialize)]
pub struct Song {
    uri: String,
    title: String,
    artist: String,
    album: String,
    cover: String,
    /// Seconds.
    duration: i32,
}

fn session() -> Result<Session, String> {
    with(|s| s.session.clone()).ok_or_else(|| SIGNED_OUT.to_string())
}

#[tauri::command]
pub async fn spotify_playlists() -> Result<Vec<Playlist>, String> {
    let session = session()?;
    // librespot's own call puts the account's name in the address as it is,
    // which Spotify refuses when the name is not plain ASCII.
    let user = encode(&session.username(), b"-_.~%");
    let address = format!(
        "/playlist/v2/user/{user}/rootlist?decorate=revision,attributes,length,owner,status_code&from=0&length={PLAYLISTS}"
    );
    let bytes = session
        .spclient()
        .request(&http::Method::GET, &address, None, None)
        .await
        .map_err(|e| format!("could not read your playlists: {e}"))?;
    let list = SelectedListContent::parse_from_bytes(&bytes).map_err(|e| e.to_string())?;
    let mut playlists = vec![Playlist {
        uri: format!("spotify:user:{}:collection", session.username()),
        name: "Liked Songs".into(),
        count: 0,
        cover: String::new(),
    }];
    let contents = list.contents.get_or_default();
    // Folders are listed here too, as markers around their playlists.
    for (item, meta) in contents.items.iter().zip(&contents.meta_items) {
        let name = meta.attributes.get_or_default().name();
        // A status marks the ones Spotify says are gone or hidden.
        let shown = matches!(meta.status_code(), 0 | 200);
        if item.uri().contains(":playlist:") && !name.is_empty() && shown {
            playlists.push(Playlist {
                uri: item.uri().to_string(),
                name: name.to_string(),
                count: meta.length(),
                cover: playlist_cover(meta.attributes.get_or_default()),
            });
        }
    }
    Ok(playlists)
}

/// The sized picture a list carries, else the one picture every list has.
fn playlist_cover(attributes: &ListAttributes) -> String {
    let sized = &attributes.picture_size;
    let chosen = sized.iter().find(|p| p.target_name() == "default").or_else(|| sized.first());
    if let Some(url) = chosen.map(|p| p.url()).filter(|url| url.starts_with("https://")) {
        return url.to_string();
    }
    let id = attributes.picture();
    if id.is_empty() {
        return String::new();
    }
    let hex: String = id.iter().map(|byte| format!("{byte:02x}")).collect();
    format!("{IMAGE_HOST}{hex}")
}

fn add_tracks(uris: &mut Vec<String>, page: &ContextPage) {
    let found = page.tracks.iter().map(|t| t.uri());
    let room = SONGS - uris.len();
    uris.extend(found.filter(|u| u.starts_with("spotify:track:")).take(room).map(String::from));
}

/// The first songs of a playlist, a search or the like.
async fn uris_in(session: &Session, context: &str) -> Result<Vec<String>, String> {
    let found = session
        .spclient()
        .get_context(context)
        .await
        .map_err(|e| format!("Spotify did not answer: {e}"))?;
    let mut uris = Vec::new();
    for page in &found.pages {
        if uris.len() >= SONGS {
            break;
        }
        if !page.tracks.is_empty() {
            add_tracks(&mut uris, page);
            continue;
        }
        // Some pages only say where their songs are.
        let Ok(bytes) = session.spclient().get_next_page(page.page_url()).await else {
            continue;
        };
        let text = String::from_utf8_lossy(&bytes);
        let options = protobuf_json_mapping::ParseOptions {
            ignore_unknown_fields: true,
            ..Default::default()
        };
        if let Ok(page) =
            protobuf_json_mapping::parse_from_str_with_options::<ContextPage>(&text, &options)
        {
            add_tracks(&mut uris, &page);
        }
    }
    Ok(uris)
}

/// The smallest cover that still looks sharp in a list.
fn thumbnail(track: &Track) -> String {
    let covers = &track.album.covers.0;
    let wanted = covers.iter().filter(|c| c.width >= 200).min_by_key(|c| c.width);
    wanted
        .or_else(|| covers.first())
        .and_then(|c| c.id.to_base16().ok())
        .map(|id| format!("{IMAGE_HOST}{id}"))
        .unwrap_or_default()
}

fn song(uri: String, bytes: &[u8]) -> Option<Song> {
    let track = Track::try_from(&TrackMessage::parse_from_bytes(bytes).ok()?).ok()?;
    let artists: Vec<&str> = track.artists.0.iter().map(|a| a.name.as_str()).collect();
    Some(Song {
        title: track.name.clone(),
        artist: artists.join(", "),
        album: track.album.name.clone(),
        cover: thumbnail(&track),
        duration: track.duration / 1000,
        uri,
    })
}

fn batch(uris: &[String]) -> BatchedEntityRequest {
    let mut request = BatchedEntityRequest::new();
    for uri in uris {
        request.entity_request.push(EntityRequest {
            entity_uri: uri.clone(),
            query: vec![ExtensionQuery {
                extension_kind: EnumOrUnknown::new(ExtensionKind::TRACK_V4),
                ..Default::default()
            }],
            ..Default::default()
        });
    }
    request
}

/// Looks up the songs' details, many to a request, keeping their order. One
/// Spotify no longer has is left out.
async fn songs(session: &Session, uris: Vec<String>) -> Result<Vec<Song>, String> {
    let mut found = HashMap::new();
    for part in uris.chunks(AT_ONCE) {
        let answer = session
            .spclient()
            .get_extended_metadata(batch(part))
            .await
            .map_err(|e| format!("Spotify did not answer: {e}"))?;
        for data in answer.extended_metadata.into_iter().flat_map(|a| a.extension_data) {
            let uri = data.entity_uri;
            let bytes = data.extension_data.as_ref().map(|any| any.value.as_slice());
            if let Some(song) = bytes.and_then(|bytes| song(uri.clone(), bytes)) {
                found.insert(uri, song);
            }
        }
    }
    // A song listed twice is shown twice.
    Ok(uris.iter().filter_map(|uri| found.get(uri).cloned()).collect())
}

#[tauri::command]
pub async fn spotify_tracks(uri: String) -> Result<Vec<Song>, String> {
    let session = session()?;
    let uris = uris_in(&session, &uri).await?;
    songs(&session, uris).await
}

/// The picture for a playlist that has none of its own: its first song's cover.
#[tauri::command]
pub async fn spotify_cover(uri: String) -> Result<String, String> {
    let session = session()?;
    let first = uris_in(&session, &uri).await?.into_iter().next();
    Ok(match first {
        Some(uri) => songs(&session, vec![uri])
            .await?
            .pop()
            .map(|song| song.cover)
            .unwrap_or_default(),
        None => String::new(),
    })
}

/// A search as Spotify writes it in an address: words joined by `+`.
fn search_uri(query: &str) -> String {
    let words: Vec<String> = query.split_whitespace().map(|word| encode(word, b"-_.~")).collect();
    format!("spotify:search:{}", words.join("+"))
}

/// Percent-encodes all but letters, digits and `keep`.
fn encode(text: &str, keep: &[u8]) -> String {
    let mut out = String::new();
    for b in text.bytes() {
        if b.is_ascii_alphanumeric() || keep.contains(&b) {
            out.push(b.into());
        } else {
            out.push_str(&format!("%{b:02X}"));
        }
    }
    out
}

#[tauri::command]
pub async fn spotify_search(query: String) -> Result<Vec<Song>, String> {
    let session = session()?;
    let uris = uris_in(&session, &search_uri(&query)).await?;
    songs(&session, uris).await
}

fn load(spirc: &Spirc, request: LoadRequest) -> Result<(), String> {
    spirc
        .activate()
        .and_then(|()| spirc.load(request))
        .map_err(|e| e.to_string())
}

/// Plays `uris[index]`, carrying on through its playlist, or through the list
/// shown when it has none.
#[tauri::command]
pub fn spotify_play(
    app: AppHandle,
    context: Option<String>,
    uris: Vec<String>,
    index: usize,
) -> Result<(), String> {
    let chosen = uris.get(index).ok_or("no such song")?.clone();
    crate::youtube::youtube_stop(app)?;
    let options = LoadRequestOptions {
        start_playing: true,
        playing_track: Some(PlayingTrack::Uri(chosen)),
        ..LoadRequestOptions::default()
    };
    let request = match context {
        Some(context) => LoadRequest::from_context_uri(context, options),
        None => LoadRequest::from_tracks(uris, options),
    };
    with(|s| match s.spirc.as_ref() {
        Some(spirc) => load(spirc, request),
        None => Err(SIGNED_OUT.to_string()),
    })
}

#[cfg(test)]
mod tests {
    use super::search_uri;

    #[test]
    fn a_search_becomes_one_address_part() {
        assert_eq!(search_uri("  blinding   lights "), "spotify:search:blinding+lights");
        assert_eq!(search_uri("AC/DC?"), "spotify:search:AC%2FDC%3F");
    }
}
