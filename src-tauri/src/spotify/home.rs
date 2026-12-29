//! Spotify's personalised Home, read through its web player's GraphQL interface.
//! Translated from ryotunes (GPL-3.0, github.com/ryoku-dev/ryotunes),
//! internal/provider/spotify/catalog.go. The interface can change without notice.

#[path = "pages.rs"]
mod pages;
#[path = "shows.rs"]
mod shows;

use super::pathfinder;
use crate::youtube::api::{Card, Entry, Page, Shelf, Song};
use serde_json::{json, Value};
use tauri::AppHandle;

const HOME_HASH: &str = "5fb7da7a03ee2776c0670856609cb85a189a3cecc36cc160b91cde79063b9cf1";

fn text(value: &Value) -> String {
    value.as_str().unwrap_or_default().to_string()
}

fn list(value: &Value) -> &[Value] {
    value.as_array().map(Vec::as_slice).unwrap_or_default()
}

/// The answer's `data`, whether or not it still comes wrapped in it.
fn data(answer: &Value) -> &Value {
    answer.get("data").unwrap_or(answer)
}

/// The smallest picture at least 300 high, or else the largest.
fn image(sources: &Value) -> String {
    let height = |s: &&Value| s["height"].as_u64().or_else(|| s["width"].as_u64()).unwrap_or(0);
    let all = list(sources);
    let big = all.iter().filter(|s| height(s) >= 300).min_by_key(height);
    big.or_else(|| all.iter().max_by_key(height)).map(|s| text(&s["url"])).unwrap_or_default()
}

/// The names in `{items: [{uri, profile: {name}}]}`, and the first one's address.
fn artists(value: &Value) -> (String, String) {
    let items = list(&value["items"]);
    let names: Vec<&str> = items.iter().filter_map(|a| a["profile"]["name"].as_str()).collect();
    (names.join(", "), items.first().map(|a| text(&a["uri"])).unwrap_or_default())
}

/// A track as GraphQL gives it. `album` is used when the track names none.
fn song(track: &Value, uri: &str, album: &Value) -> Option<Song> {
    let album = track.get("albumOfTrack").unwrap_or(album);
    let (artist, artist_id) = artists(&track["artists"]);
    let song = Song {
        id: if uri.is_empty() { text(&track["uri"]) } else { uri.to_string() },
        title: text(&track["name"]),
        artist,
        album: text(&album["name"]),
        cover: image(&album["coverArt"]["sources"]),
        duration: track["duration"]["totalMilliseconds"].as_f64().unwrap_or(0.0) / 1000.0,
        album_id: text(&album["uri"]),
        artist_id,
    };
    (song.id.starts_with("spotify:track:") && !song.title.is_empty()).then_some(song)
}

/// One thing on a shelf. Kinds not known here are left out.
fn entry(item: &Value) -> Option<Entry> {
    let entity = &item["content"]["data"];
    let uri = match item["uri"].as_str() {
        Some(uri) if !uri.is_empty() => uri.to_string(),
        _ => text(&entity["uri"]),
    };
    let (kind, title, subtitle, cover) = match entity["__typename"].as_str()? {
        "Track" => return song(entity, &uri, &Value::Null).map(Entry::Song),
        "Playlist" => (
            "playlist",
            text(&entity["name"]),
            text(&entity["ownerV2"]["data"]["name"]),
            image(&entity["images"]["items"][0]["sources"]),
        ),
        "Album" => (
            "album",
            text(&entity["name"]),
            artists(&entity["artists"]).0,
            image(&entity["coverArt"]["sources"]),
        ),
        "Artist" => (
            "artist",
            text(&entity["profile"]["name"]),
            "Artist".to_string(),
            image(&entity["visuals"]["avatarImage"]["sources"]),
        ),
        "Podcast" => (
            "show",
            text(&entity["name"]),
            text(&entity["publisher"]["name"]),
            image(&entity["coverArt"]["sources"]),
        ),
        "Episode" => (
            "episode",
            text(&entity["name"]),
            text(&entity["podcastV2"]["data"]["name"]),
            image(&entity["coverArt"]["sources"]),
        ),
        _ => return None,
    };
    let known = uri.starts_with(&format!("spotify:{kind}:"));
    (known && !title.is_empty()).then(|| Entry::Card(Card { id: uri, title, subtitle, cover, kind }))
}

/// The home as shelves. Spotify reports a refused query as a home of another
/// type, with no sections and no error.
fn shelves(answer: &Value) -> Result<Vec<Shelf>, String> {
    let home = &data(answer)["home"];
    if home["__typename"].as_str() != Some("HomeResponsePayload") {
        return Err("Spotify sent no home".into());
    }
    let sections = list(&home["sectionContainer"]["sections"]["items"]);
    let shelves = sections.iter().filter_map(|section| {
        let items: Vec<Entry> = list(&section["sectionItems"]["items"]).iter().filter_map(entry).collect();
        let title = match text(&section["data"]["title"]["transformedLabel"]) {
            // The shortcuts at the top have no title of their own.
            title if title.is_empty() => "For you".to_string(),
            title => title,
        };
        (!items.is_empty()).then_some(Shelf { title, items })
    });
    let (mut full, mut single): (Vec<Shelf>, Vec<Shelf>) = (Vec::new(), Vec::new());
    for shelf in shelves {
        if shelf.items.len() > 1 { full.push(shelf) } else { single.push(shelf) }
    }
    if !single.is_empty() {
        let podcast = |entry: &Entry| matches!(entry, Entry::Card(card) if matches!(card.kind, "show" | "episode"));
        let (spoken, music): (Vec<Entry>, Vec<Entry>) =
            single.into_iter().flat_map(|shelf| shelf.items).partition(podcast);
        for (title, items) in [("Picked for you", music), ("Episodes for you", spoken)] {
            if !items.is_empty() {
                full.push(Shelf { title: title.to_string(), items });
            }
        }
    }
    Ok(full)
}

#[tauri::command]
pub async fn sp_home(app: AppHandle) -> Result<Vec<Shelf>, String> {
    // The music home first; the plain one, mostly podcasts, adds what is left.
    let (music, all) = (home(&app, "music-chip").await, home(&app, "").await);
    let mut found = match music {
        Ok(found) => found,
        Err(_) => return all,
    };
    for shelf in all.unwrap_or_default() {
        if !found.iter().any(|have| have.title == shelf.title) {
            found.push(shelf);
        }
    }
    Ok(found)
}

async fn home(app: &AppHandle, facet: &str) -> Result<Vec<Shelf>, String> {
    let variables = json!({
        "timeZone": "Etc/UTC",
        // The web player's cookie: Spotify wants the field, not a value.
        "sp_t": "",
        "facet": facet,
        "sectionItemsLimit": 20,
        "homeEndUserIntegration": "INTEGRATION_WEB_PLAYER",
    });
    shelves(&pathfinder::query(app, "home", HOME_HASH, variables).await?)
}

/// The songs behind a card: an album, a playlist, or an artist's popular songs.
#[tauri::command]
pub async fn sp_tracks(app: AppHandle, id: String) -> Result<Page, String> {
    match id.split(':').nth(1) {
        Some("album") => pages::album(&app, &id).await,
        Some("artist") => pages::artist(&app, &id).await,
        Some("show") => shows::show(&app, &id).await,
        Some("episode") => shows::episode(&app, &id).await,
        _ if id.contains(":playlist:") => pages::playlist(&app, &id).await,
        _ => Err("This Spotify page cannot be opened".into()),
    }
}

#[cfg(test)]
mod tests {
    use super::{shelves, Entry};
    use serde_json::json;

    #[test]
    fn home_sections_become_shelves() {
        let answer = json!({"data": {"home": {
            "__typename": "HomeResponsePayload",
            "sectionContainer": {"sections": {"items": [
                {"data": {}, "sectionItems": {"items": [
                    {"uri": "spotify:album:a", "content": {"data": {
                        "__typename": "Album", "name": "A",
                        "artists": {"items": [{"uri": "spotify:artist:x", "profile": {"name": "X"}}]},
                        "coverArt": {"sources": [{"url": "s", "height": 64}, {"url": "m", "height": 300},
                            {"url": "l", "height": 640}]}}}},
                    {"uri": "spotify:track:t", "content": {"data": {
                        "__typename": "Track", "name": "T", "duration": {"totalMilliseconds": 2000}}}},
                    {"uri": "spotify:show:p", "content": {"data": {"__typename": "Podcast", "name": "P"}}}
                ]}},
                {"data": {"title": {"transformedLabel": "Empty"}}, "sectionItems": {"items": []}}
            ]}}
        }}});
        let found = shelves(&answer).unwrap();
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].title, "For you");
        match &found[0].items[..] {
            [Entry::Card(card), Entry::Song(song), Entry::Card(show)] => {
                assert_eq!((show.kind, show.title.as_str()), ("show", "P"));
                assert_eq!((card.subtitle.as_str(), card.cover.as_str()), ("X", "m"));
                assert_eq!((song.id.as_str(), song.duration), ("spotify:track:t", 2.0));
            }
            _ => panic!("expected a card, a song and a podcast"),
        }
        assert!(shelves(&json!({"home": {"__typename": "GenericError"}})).is_err());
    }
}
