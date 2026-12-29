//! Spotify's own search, and whether the account is Premium. Ids are Spotify
//! URIs. The query and the answer's shape are translated from ryotunes
//! (github.com/ryoku-dev/ryotunes, GPL-3.0), internal/provider/spotify/
//! catalog.go and pathfinder.go.

use super::{pathfinder, session};
use crate::youtube::api::{Card, Results, Song};
use serde_json::{json, Value};
use std::time::Duration;
use tauri::AppHandle;

const OPERATION: &str = "searchDesktop";
const HASH: &str = "eef7cc54888d91bdd6802623477873caa3948ae173a0c34fd86827b267e94c03";

#[tauri::command]
pub async fn sp_search(app: AppHandle, query: String) -> Result<Results, String> {
    let term = query.trim();
    if term.is_empty() {
        return Ok(results(&Value::Null));
    }
    let variables = json!({
        "searchTerm": term, "offset": 0, "limit": 20, "numberOfTopResults": 5,
        "includeAudiobooks": true, "includeAuthors": true, "includePreReleases": false,
        "includeAlbumPreReleases": false, "includeEpisodeContentRatingsV2": true,
    });
    let data = pathfinder::query(&app, OPERATION, HASH, variables).await?;
    if !data["searchV2"].is_object() {
        return Err("Spotify's search answered without results".into());
    }
    Ok(results(&data))
}

/// `false` when signed out or not Premium.
#[tauri::command]
pub async fn sp_premium(app: AppHandle) -> bool {
    // A sign-out removes the saved sign-in but may leave nothing to ask.
    if !super::spotify_status(app.clone()) {
        return false;
    }
    let Ok(session) = session(&app).await else { return false };
    // The account's kind arrives shortly after the connection opens.
    for _ in 0..30 {
        if let Some(kind) = session.get_user_attribute("type") {
            return kind == "premium";
        }
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
    false
}

fn text(value: &Value) -> String {
    value.as_str().unwrap_or_default().to_string()
}

fn items(value: &Value) -> &[Value] {
    value["items"].as_array().map(Vec::as_slice).unwrap_or_default()
}

/// The largest of a picture's sizes.
fn picture(artwork: &Value) -> String {
    let sources = artwork["sources"].as_array().into_iter().flatten();
    let largest = sources.max_by_key(|s| s["height"].as_u64().or_else(|| s["width"].as_u64()));
    largest.map(|s| text(&s["url"])).unwrap_or_default()
}

fn names(artists: &Value) -> String {
    let names: Vec<&str> = items(artists).iter().filter_map(|a| a["profile"]["name"].as_str()).collect();
    names.join(", ")
}

fn song(data: &Value) -> Option<Song> {
    let song = Song {
        id: text(&data["uri"]),
        title: text(&data["name"]),
        artist: names(&data["artists"]),
        artist_id: text(&data["artists"]["items"][0]["uri"]),
        album: text(&data["albumOfTrack"]["name"]),
        album_id: text(&data["albumOfTrack"]["uri"]),
        cover: picture(&data["albumOfTrack"]["coverArt"]),
        duration: data["duration"]["totalMilliseconds"].as_f64().unwrap_or(0.0) / 1000.0,
    };
    (song.id.starts_with("spotify:track:") && !song.title.is_empty()).then_some(song)
}

fn card(data: &Value, kind: &'static str) -> Option<Card> {
    let (title, subtitle, cover) = match kind {
        "album" => (&data["name"], names(&data["artists"]), picture(&data["coverArt"])),
        "artist" => (&data["profile"]["name"], "Artist".to_string(), picture(&data["visuals"]["avatarImage"])),
        _ => (&data["name"], text(&data["ownerV2"]["data"]["name"]), picture(&data["images"]["items"][0])),
    };
    let card = Card { id: text(&data["uri"]), title: text(title), subtitle, cover, kind };
    (card.id.starts_with(&format!("spotify:{kind}:")) && !card.title.is_empty()).then_some(card)
}

fn cards(section: &Value, kind: &'static str) -> Vec<Card> {
    items(section).iter().filter_map(|hit| card(&hit["data"], kind)).collect()
}

fn results(data: &Value) -> Results {
    let found = &data["searchV2"];
    Results {
        // Songs are wrapped in `item`, unlike the other sections.
        songs: items(&found["tracksV2"]).iter().filter_map(|hit| song(&hit["item"]["data"])).collect(),
        albums: cards(&found["albumsV2"], "album"),
        artists: cards(&found["artists"], "artist"),
        playlists: cards(&found["playlists"], "playlist"),
    }
}

#[cfg(test)]
mod tests {
    use super::{json, results};

    #[test]
    fn reads_a_search_answer() {
        let found = results(&json!({"searchV2": {
            "tracksV2": {"items": [{"item": {"data": {
                "uri": "spotify:track:t", "name": "Song",
                "artists": {"items": [
                    {"uri": "spotify:artist:a", "profile": {"name": "One"}},
                    {"uri": "spotify:artist:b", "profile": {"name": "Two"}}]},
                "albumOfTrack": {"uri": "spotify:album:l", "name": "Record", "coverArt": {"sources": [
                    {"url": "small", "height": 64}, {"url": "big", "height": 640}]}},
                "duration": {"totalMilliseconds": 61500}}}}]},
            "albumsV2": {"items": [{"data": {"uri": "spotify:album:l", "name": "Record"}}, {"data": {}}]},
            "artists": {"items": [{"data": {"uri": "spotify:artist:a", "profile": {"name": "One"}}}]},
            "playlists": {"items": [{"data": {"uri": "spotify:playlist:p", "name": "Mix",
                "ownerV2": {"data": {"name": "Someone"}},
                "images": {"items": [{"sources": [{"url": "mix", "height": null}]}]}}}]}
        }}));
        let song = &found.songs[0];
        assert_eq!((song.id.as_str(), song.artist.as_str(), song.cover.as_str()), ("spotify:track:t", "One, Two", "big"));
        assert_eq!((song.album_id.as_str(), song.duration), ("spotify:album:l", 61.5));
        assert_eq!((found.albums.len(), found.artists[0].title.as_str()), (1, "One"));
        assert_eq!((found.playlists[0].subtitle.as_str(), found.playlists[0].cover.as_str()), ("Someone", "mix"));
    }
}
