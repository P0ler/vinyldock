//! Podcasts: a show's newest episodes, or one episode, read through librespot.

use super::super::session;
use crate::youtube::api::{Page, Song};
use librespot_core::{session::Session, spotify_uri::SpotifyUri};
use librespot_metadata::{image::Images, Episode, Metadata, Show};
use tauri::AppHandle;
use tokio::task::JoinSet;

/// Episodes of a show listed at most.
const NEWEST: usize = 30;

fn cover(images: &Images) -> String {
    let hex = images.iter().max_by_key(|i| i.width).and_then(|i| i.id.to_base16().ok());
    hex.map(|hex| format!("https://i.scdn.co/image/{hex}")).unwrap_or_default()
}

fn song(uri: &SpotifyUri, episode: &Episode, album_id: &str) -> Option<Song> {
    Some(Song {
        id: uri.to_uri().ok()?,
        title: episode.name.clone(),
        artist: episode.show_name.clone(),
        album: episode.show_name.clone(),
        cover: cover(&episode.covers),
        duration: f64::from(episode.duration) / 1000.0,
        album_id: album_id.to_string(),
        artist_id: String::new(),
    })
}

async fn get(session: &Session, uri: &SpotifyUri) -> Result<Episode, String> {
    Episode::get(session, uri).await.map_err(|e| format!("Spotify did not send the episode: {e}"))
}

pub(super) async fn episode(app: &AppHandle, uri: &str) -> Result<Page, String> {
    let id = SpotifyUri::from_uri(uri).map_err(|e| e.to_string())?;
    let found = get(&session(app).await?, &id).await?;
    let song = song(&id, &found, "").ok_or("Spotify sent no episode")?;
    Ok(Page {
        title: song.title.clone(),
        subtitle: song.artist.clone(),
        cover: song.cover.clone(),
        songs: vec![song],
    })
}

pub(super) async fn show(app: &AppHandle, uri: &str) -> Result<Page, String> {
    let session = session(app).await?;
    let id = SpotifyUri::from_uri(uri).map_err(|e| e.to_string())?;
    let show = Show::get(&session, &id).await.map_err(|e| format!("Spotify did not send the podcast: {e}"))?;
    let mut ids: Vec<SpotifyUri> = show.episodes.iter().cloned().collect();
    // Which end of the list is the newest is found by looking at both.
    if let (Some(first), Some(last)) = (ids.first(), ids.last()) {
        let (first, last) = (get(&session, first).await, get(&session, last).await);
        if let (Ok(first), Ok(last)) = (first, last) {
            if first.publish_time < last.publish_time {
                ids.reverse();
            }
        }
    }
    ids.truncate(NEWEST);
    let wanted = ids.len();
    let mut running = JoinSet::new();
    for (at, id) in ids.into_iter().enumerate() {
        let session = session.clone();
        running.spawn(async move { (at, get(&session, &id).await.ok().map(|found| (id, found))) });
    }
    let mut found = Vec::with_capacity(wanted);
    while let Some(finished) = running.join_next().await {
        if let Ok((at, Some((id, episode)))) = finished {
            found.extend(song(&id, &episode, uri).map(|song| (at, song)));
        }
    }
    if found.is_empty() && wanted > 0 {
        return Err("Spotify did not send the episodes".into());
    }
    found.sort_by_key(|(at, _)| *at);
    let songs = found.into_iter().map(|(_, song)| song).collect();
    Ok(Page { title: show.name, subtitle: show.publisher, cover: cover(&show.covers), songs })
}
