//! The pages Home's cards open. Albums and artists are translated from ryotunes
//! (GPL-3.0, github.com/ryoku-dev/ryotunes), internal/provider/spotify/catalog.go
//! and artist.go; playlists and song details come through librespot.

use super::super::{pathfinder, session};
use super::{artists, data, image, list, song, text};
use crate::youtube::api::{Page, Song};
use librespot_core::{session::Session, spotify_uri::SpotifyUri};
use librespot_metadata::{Metadata, Playlist, Track};
use serde_json::json;
use tauri::AppHandle;
use tokio::task::JoinSet;

const ALBUM_HASH: &str = "0b6ce3511e1b02e4a40fa95440f992acbe85080eb308af9194322d708fc1914f";
const ARTIST_HASH: &str = "eafb1620d783ece118e72fbfede2b0064483e029d3c1aafafa1c2de0e25a89e7";
/// Songs of a playlist shown at most, as each is asked for on its own.
const MOST: usize = 200;
const AT_ONCE: usize = 8;

fn counted(count: usize) -> String {
    if count == 1 { "1 song".into() } else { format!("{count} songs") }
}

pub(super) async fn album(app: &AppHandle, uri: &str) -> Result<Page, String> {
    let mut page = Page { title: String::new(), subtitle: String::new(), cover: String::new(), songs: Vec::new() };
    let mut offset = 0;
    loop {
        let variables = json!({"uri": uri, "locale": "", "offset": offset, "limit": 50});
        let answer = pathfinder::query(app, "getAlbum", ALBUM_HASH, variables).await?;
        let mut album = data(&answer)["albumUnion"].clone();
        if album["name"].as_str().is_none() {
            return Err("Spotify sent no album".into());
        }
        if offset == 0 {
            page.title = text(&album["name"]);
            page.subtitle = artists(&album["artists"]).0;
            page.cover = image(&album["coverArt"]["sources"]);
        }
        album["uri"] = uri.into();
        let items = list(&album["tracksV2"]["items"]);
        page.songs.extend(items.iter().filter_map(|item| song(&item["track"], "", &album)));
        offset += items.len();
        let total = album["tracksV2"]["totalCount"].as_u64().unwrap_or(0);
        if items.is_empty() || offset as u64 >= total {
            return Ok(page);
        }
    }
}

/// The artist's popular songs.
pub(super) async fn artist(app: &AppHandle, uri: &str) -> Result<Page, String> {
    let variables = json!({"uri": uri, "locale": "", "preReleaseV2": true});
    let answer = pathfinder::query(app, "queryArtistOverview", ARTIST_HASH, variables).await?;
    let artist = &data(&answer)["artistUnion"];
    let title = text(&artist["profile"]["name"]);
    if title.is_empty() {
        return Err("Spotify sent no artist".into());
    }
    let top = list(&artist["discography"]["topTracks"]["items"]);
    let ids = top.iter().filter_map(|item| SpotifyUri::from_uri(item["track"]["uri"].as_str()?).ok()).collect();
    let songs = details(&session(app).await?, ids).await?;
    let cover = image(&artist["visuals"]["avatarImage"]["sources"]);
    Ok(Page { title, subtitle: "Popular on Spotify".into(), cover, songs })
}

pub(super) async fn playlist(app: &AppHandle, uri: &str) -> Result<Page, String> {
    let session = session(app).await?;
    let id = SpotifyUri::from_uri(uri).map_err(|e| e.to_string())?;
    let found = Playlist::get(&session, &id).await.map_err(|e| format!("Spotify did not send the playlist: {e}"))?;
    // Local files and podcast episodes cannot be played.
    let mut ids: Vec<SpotifyUri> = found
        .contents
        .items
        .iter()
        .map(|item| item.id.clone())
        .filter(|id| id.to_uri().is_ok_and(|u| u.starts_with("spotify:track:")))
        .collect();
    let all = ids.len();
    ids.truncate(MOST);
    let songs = details(&session, ids).await?;
    let mut subtitle = format!("Spotify • {}", counted(songs.len()));
    if all > MOST {
        subtitle = format!("Spotify • first {} of {}", songs.len(), counted(all));
    }
    let cover = match found.attributes.picture_sizes.first() {
        Some(size) => size.url.clone(),
        None => songs.first().map(|s| s.cover.clone()).unwrap_or_default(),
    };
    Ok(Page { title: found.attributes.name.clone(), subtitle, cover, songs })
}

async fn detail(session: &Session, id: &SpotifyUri) -> Option<Song> {
    let track = Track::get(session, id).await.ok()?;
    let names: Vec<&str> = track.artists.0.iter().map(|a| a.name.as_str()).collect();
    let cover = track.album.covers.iter().max_by_key(|i| i.width).and_then(|i| i.id.to_base16().ok());
    Some(Song {
        id: id.to_uri().ok()?,
        artist: names.join(", "),
        artist_id: track.artists.0.first().and_then(|a| a.id.to_uri().ok()).unwrap_or_default(),
        album_id: track.album.id.to_uri().unwrap_or_default(),
        cover: cover.map(|hex| format!("https://i.scdn.co/image/{hex}")).unwrap_or_default(),
        duration: f64::from(track.duration) / 1000.0,
        album: track.album.name,
        title: track.name,
    })
}

/// The songs behind these addresses, in their order.
async fn details(session: &Session, ids: Vec<SpotifyUri>) -> Result<Vec<Song>, String> {
    let wanted = ids.len();
    let mut waiting = ids.into_iter().enumerate();
    let mut running = JoinSet::new();
    let mut found = Vec::with_capacity(wanted);
    loop {
        while running.len() < AT_ONCE {
            let Some((at, id)) = waiting.next() else { break };
            let session = session.clone();
            running.spawn(async move { (at, detail(&session, &id).await) });
        }
        let Some(finished) = running.join_next().await else { break };
        if let Ok((at, Some(song))) = finished {
            found.push((at, song));
        }
    }
    if found.is_empty() && wanted > 0 {
        return Err("Spotify did not send the songs".into());
    }
    found.sort_by_key(|(at, _)| *at);
    Ok(found.into_iter().map(|(_, song)| song).collect())
}
