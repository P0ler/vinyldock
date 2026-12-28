//! The signed-in user's playlists and Spotify's search, asked through the same
//! sign-in as playback, so nobody has to register a developer app. These are
//! Spotify's own internal addresses and can change without notice.

use super::with;
use librespot::connect::{LoadRequest, LoadRequestOptions, PlayingTrack, Spirc};
use librespot::core::{session::Session, spotify_uri::SpotifyUri};
use librespot::metadata::{Metadata, Track};
use librespot::protocol::{context_page::ContextPage, playlist4_external::SelectedListContent};
use protobuf::Message;
use serde::Serialize;
use tauri::AppHandle;
use tokio::task::JoinSet;

/// Songs shown for one playlist or search. Each one's name is a request.
const SONGS: usize = 60;
const PLAYLISTS: usize = 200;
const SIGNED_OUT: &str = "Spotify is not connected";

#[derive(Serialize)]
pub struct Playlist {
    uri: String,
    name: String,
    count: i32,
    /// An image address, or empty.
    cover: String,
}

#[derive(Serialize)]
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
    let bytes = session
        .spclient()
        .get_rootlist(0, Some(PLAYLISTS))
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
        if item.uri().contains(":playlist:") && !name.is_empty() {
            playlists.push(Playlist {
                uri: item.uri().to_string(),
                name: name.to_string(),
                count: meta.length(),
                cover: meta
                    .attributes
                    .get_or_default()
                    .picture_size
                    .first()
                    .map(|p| p.url().to_string())
                    .unwrap_or_default(),
            });
        }
    }
    Ok(playlists)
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
        .map(|id| format!("https://i.scdn.co/image/{id}"))
        .unwrap_or_default()
}

/// Looks up each song's name, all at once, keeping their order.
async fn songs(session: &Session, uris: Vec<String>) -> Vec<Song> {
    let mut requests = JoinSet::new();
    for (place, uri) in uris.into_iter().enumerate() {
        let session = session.clone();
        requests.spawn(async move {
            let track = Track::get(&session, &SpotifyUri::from_uri(&uri).ok()?).await.ok()?;
            let artists: Vec<&str> = track.artists.0.iter().map(|a| a.name.as_str()).collect();
            let song = Song {
                title: track.name.clone(),
                artist: artists.join(", "),
                album: track.album.name.clone(),
                cover: thumbnail(&track),
                duration: track.duration / 1000,
                uri,
            };
            Some((place, song))
        });
    }
    let mut found: Vec<_> = requests.join_all().await.into_iter().flatten().collect();
    found.sort_by_key(|(place, _)| *place);
    found.into_iter().map(|(_, song)| song).collect()
}

#[tauri::command]
pub async fn spotify_tracks(uri: String) -> Result<Vec<Song>, String> {
    let session = session()?;
    let uris = uris_in(&session, &uri).await?;
    Ok(songs(&session, uris).await)
}

/// The picture for a playlist that has none of its own: its first song's cover.
#[tauri::command]
pub async fn spotify_cover(uri: String) -> Result<String, String> {
    let session = session()?;
    let first = uris_in(&session, &uri).await?.into_iter().next();
    Ok(match first {
        Some(uri) => songs(&session, vec![uri])
            .await
            .pop()
            .map(|song| song.cover)
            .unwrap_or_default(),
        None => String::new(),
    })
}

/// A search as Spotify writes it in an address: words joined by `+`.
fn search_uri(query: &str) -> String {
    let mut uri = String::from("spotify:search:");
    for byte in query.split_whitespace().collect::<Vec<_>>().join(" ").bytes() {
        match byte {
            b' ' => uri.push('+'),
            b if b.is_ascii_alphanumeric() || b"-_.~".contains(&b) => uri.push(b.into()),
            b => uri.push_str(&format!("%{b:02X}")),
        }
    }
    uri
}

#[tauri::command]
pub async fn spotify_search(query: String) -> Result<Vec<Song>, String> {
    let session = session()?;
    let uris = uris_in(&session, &search_uri(&query)).await?;
    Ok(songs(&session, uris).await)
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
