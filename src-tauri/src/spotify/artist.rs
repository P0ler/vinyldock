//! An artist's page, from the same overview query Home's cards use. Translated
//! in part from ryotunes (GPL-3.0, github.com/ryoku-dev/ryotunes),
//! internal/provider/spotify/artist.go.

use super::pathfinder;
use crate::youtube::api::{Card, Song};
use serde::Serialize;
use serde_json::{json, Value};
use tauri::AppHandle;

const HASH: &str = "eafb1620d783ece118e72fbfede2b0064483e029d3c1aafafa1c2de0e25a89e7";

#[derive(Serialize)]
pub struct Popular {
    #[serde(flatten)]
    pub song: Song,
    pub plays: u64,
}

#[derive(Serialize)]
pub struct Concert {
    pub date: String,
    pub city: String,
    pub venue: String,
    pub title: String,
}

#[derive(Serialize)]
pub struct Artist {
    pub name: String,
    pub header: String,
    pub avatar: String,
    pub verified: bool,
    pub listeners: u64,
    pub followers: u64,
    pub bio: String,
    pub popular: Vec<Popular>,
    pub releases: Vec<Card>,
    pub albums: Vec<Card>,
    pub singles: Vec<Card>,
    pub featuring: Vec<Card>,
    pub discovered: Vec<Card>,
    pub related: Vec<Card>,
    pub concerts: Vec<Concert>,
}

#[tauri::command]
pub async fn sp_artist(app: AppHandle, id: String) -> Result<Artist, String> {
    let variables = json!({"uri": id, "locale": "", "preReleaseV2": true});
    let answer = pathfinder::query(&app, "queryArtistOverview", HASH, variables).await?;
    parse(&answer)
}

fn text(value: &Value) -> String {
    value.as_str().unwrap_or_default().to_string()
}

fn items(value: &Value) -> impl Iterator<Item = &Value> {
    value["items"].as_array().into_iter().flatten()
}

/// The largest of a picture's `sources`.
fn picture(artwork: &Value) -> String {
    let size = |s: &&Value| ["width", "maxWidth", "height", "maxHeight"].iter().find_map(|k| s[*k].as_u64());
    let sources = artwork["sources"].as_array().into_iter().flatten();
    sources.max_by_key(size).map(|s| text(&s["url"])).unwrap_or_default()
}

/// The biography without its markup.
fn plain(html: &str) -> String {
    let mut out = String::new();
    let mut tag = false;
    for c in html.chars() {
        match c {
            '<' => tag = true,
            '>' if tag => tag = false,
            _ if !tag => out.push(c),
            _ => {}
        }
    }
    // `&amp;` goes last, so that nothing is decoded twice.
    for (from, to) in [("&lt;", "<"), ("&gt;", ">"), ("&quot;", "\""), ("&#34;", "\""), ("&#39;", "'"), ("&#x27;", "'"), ("&#x2F;", "/"), ("&nbsp;", " "), ("&amp;", "&")] {
        out = out.replace(from, to);
    }
    out.trim().to_string()
}

fn popular(item: &Value) -> Option<Popular> {
    let track = &item["track"];
    let names: Vec<&str> = items(&track["artists"]).filter_map(|a| a["profile"]["name"].as_str()).collect();
    let album = &track["albumOfTrack"];
    let length = track["duration"]["totalMilliseconds"].as_f64().or_else(|| track["trackDuration"]["totalMilliseconds"].as_f64());
    let song = Song {
        id: text(&track["uri"]),
        title: text(&track["name"]),
        artist: names.join(", "),
        artist_id: text(&track["artists"]["items"][0]["uri"]),
        album: text(&album["name"]),
        album_id: text(&album["uri"]),
        cover: picture(&album["coverArt"]),
        duration: length.unwrap_or(0.0) / 1000.0,
    };
    let count = &track["playcount"];
    let plays = count.as_u64().or_else(|| count.as_str()?.parse().ok()).unwrap_or(0);
    (song.id.starts_with("spotify:track:") && !song.title.is_empty()).then_some(Popular { song, plays })
}

fn card(id: String, title: String, subtitle: String, cover: String, kind: &'static str) -> Option<Card> {
    let found = id.starts_with(&format!("spotify:{kind}:")) && !title.is_empty();
    found.then_some(Card { id, title, subtitle, cover, kind })
}

/// A release, given alone or as a group of its editions.
fn release(row: &Value) -> Option<Card> {
    let release = row["releases"]["items"].get(0).unwrap_or(row);
    let id = match (release["uri"].as_str(), release["id"].as_str()) {
        (Some(uri), _) => uri.to_string(),
        (None, Some(id)) => format!("spotify:album:{id}"),
        _ => return None,
    };
    let kind = match release["type"].as_str().unwrap_or_default() {
        "ALBUM" => "Album",
        "SINGLE" => "Single",
        "EP" => "EP",
        "COMPILATION" => "Compilation",
        _ => "",
    };
    let year = release["date"]["year"].as_u64().map(|y| y.to_string()).unwrap_or_default();
    let parts: Vec<&str> = [year.as_str(), kind].into_iter().filter(|p| !p.is_empty()).collect();
    card(id, text(&release["name"]), parts.join(" • "), picture(&release["coverArt"]), "album")
}

fn releases(section: &Value) -> Vec<Card> {
    items(section).filter_map(release).collect()
}

fn playlists(section: &Value) -> Vec<Card> {
    let one = |row: &Value| {
        let found = row.get("data").unwrap_or(row);
        let owner = text(&found["ownerV2"]["data"]["name"]);
        let cover = picture(&found["images"]["items"][0]);
        card(text(&found["uri"]), text(&found["name"]), owner, cover, "playlist")
    };
    items(section).filter_map(one).collect()
}

fn related(row: &Value) -> Option<Card> {
    let cover = picture(&row["visuals"]["avatarImage"]);
    card(text(&row["uri"]), text(&row["profile"]["name"]), "Artist".into(), cover, "artist")
}

/// Spotify has sent concerts in two shapes.
fn concert(row: &Value) -> Option<Concert> {
    let found = row.get("data").unwrap_or(row);
    let either = |a: &Value, b: &Value| text(if a.is_string() { a } else { b });
    let place = &found["location"];
    let venue = &found["venue"];
    let concert = Concert {
        date: either(&found["startDateIsoString"], &found["date"]["isoString"]),
        city: either(&place["city"], &venue["location"]["name"]),
        venue: either(&venue["name"], &place["name"]),
        title: text(&found["title"]),
    };
    (!concert.date.is_empty()).then_some(concert)
}

fn parse(answer: &Value) -> Result<Artist, String> {
    let artist = &answer.get("data").unwrap_or(answer)["artistUnion"];
    let name = text(&artist["profile"]["name"]);
    if name.is_empty() {
        return Err("Spotify sent no artist".into());
    }
    let discography = &artist["discography"];
    let around = &artist["relatedContent"];
    let stats = &artist["stats"];
    let mut header = picture(&artist["headerImage"]["data"]);
    if header.is_empty() {
        header = picture(&artist["visuals"]["headerImage"]);
    }
    let goods = &artist["goods"];
    let shows = if goods["concerts"].is_object() { &goods["concerts"] } else { &goods["events"]["concerts"] };
    Ok(Artist {
        name,
        header,
        avatar: picture(&artist["visuals"]["avatarImage"]),
        verified: artist["onPlatformReputationTrait"]["verification"]["isVerified"].as_bool().or_else(|| artist["profile"]["verified"].as_bool()).unwrap_or(false),
        listeners: stats["monthlyListeners"].as_u64().unwrap_or(0),
        followers: stats["followers"].as_u64().unwrap_or(0),
        bio: plain(artist["profile"]["biography"]["text"].as_str().unwrap_or_default()),
        popular: items(&discography["topTracks"]).filter_map(popular).collect(),
        releases: releases(&discography["popularReleasesAlbums"]),
        albums: releases(&discography["albums"]),
        singles: releases(&discography["singles"]),
        featuring: playlists(&around["featuringV2"]),
        discovered: playlists(&around["discoveredOnV2"]),
        related: items(&around["relatedArtists"]).filter_map(related).collect(),
        concerts: items(shows).filter_map(concert).collect(),
    })
}

#[cfg(test)]
mod tests {
    use super::{json, parse};

    #[test]
    fn reads_an_artist_overview() {
        let found = parse(&json!({"artistUnion": {
            "profile": {"name": "One", "verified": true, "biography": {"text": "<a href=\"x\">Hi</a> &amp; bye"}},
            "stats": {"monthlyListeners": 5, "followers": 3},
            "discography": {
                "topTracks": {"items": [{"track": {"uri": "spotify:track:t", "name": "Song", "playcount": "42"}}]},
                "albums": {"items": [{"releases": {"items": [
                    {"id": "l", "name": "Record", "type": "ALBUM", "date": {"year": 2025}}]}}]}},
            "relatedContent": {"featuringV2": {"items": [{"data": {"uri": "spotify:playlist:p", "name": "Mix"}}, {}]}},
            "goods": {"concerts": {"items": [{"title": "Tour", "date": {"isoString": "2027-01-02"},
                "venue": {"name": "Hall", "location": {"name": "Pune"}}}]}}
        }}))
        .unwrap();
        assert_eq!((found.verified, found.listeners, found.followers), (true, 5, 3));
        assert_eq!(found.bio, "Hi & bye");
        assert_eq!(found.popular[0].plays, 42);
        assert_eq!(found.albums[0].id, "spotify:album:l");
        assert_eq!(found.albums[0].subtitle, "2025 • Album");
        assert_eq!(found.featuring.len(), 1);
        assert_eq!((found.concerts[0].city.as_str(), found.concerts[0].venue.as_str()), ("Pune", "Hall"));
        assert!(found.header.is_empty());
        assert!(parse(&json!({})).is_err());
    }
}
