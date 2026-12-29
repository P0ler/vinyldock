//! YouTube Music's own web interface (InnerTube), asked without an account or a
//! developer key. It is unofficial, against YouTube's terms and can change.

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::sync::Mutex;
use std::time::Duration;
use tauri::AppHandle;

const MUSIC: &str = "https://music.youtube.com";
const WEB_AGENT: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36";
const WEB_VERSION: &str = "1.20261201.01.00";
/// The client whose audio links need no sign-in, token or script to unscramble.
const PLAYER_AGENT: &str = "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_6) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15";
const SONGS: &str = "EgWKAQIIAWoKEAkQBRAKEAMQBA==";
const ALBUMS: &str = "EgWKAQIYAWoKEAkQBRAKEAMQBA==";
const ARTISTS: &str = "EgWKAQIgAWoKEAkQBRAKEAMQBA==";
const PLAYLISTS: &str = "EgeKAQQoAEABagwQDhAKEAMQBRAJEAQ=";
const PART: u64 = 512 * 1024;
/// Parts asked for at the same time.
const AT_ONCE: usize = 4;
/// Takes a song's audio as it arrives, with its whole length. False ends it.
pub type Sink<'a> = dyn FnMut(u64, &[u8]) -> bool + 'a;
const LARGEST: u64 = 60 * 1024 * 1024;

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Song {
    pub id: String,
    pub title: String,
    pub artist: String,
    pub album: String,
    pub cover: String,
    /// Seconds; 0 when the list did not say.
    pub duration: f64,
    pub album_id: String,
    pub artist_id: String,
}

/// An album, artist or playlist to open.
#[derive(Serialize, Clone, Debug)]
pub struct Card {
    pub id: String,
    pub title: String,
    pub subtitle: String,
    pub cover: String,
    pub kind: &'static str,
}

#[derive(Serialize)]
#[serde(untagged)]
pub enum Entry {
    Song(Song),
    Card(Card),
}

#[derive(Serialize)]
pub struct Shelf {
    title: String,
    items: Vec<Entry>,
}

#[derive(Serialize)]
pub struct Results {
    songs: Vec<Song>,
    albums: Vec<Card>,
    artists: Vec<Card>,
    playlists: Vec<Card>,
}

#[derive(Serialize)]
pub struct Page {
    pub title: String,
    pub subtitle: String,
    pub cover: String,
    pub songs: Vec<Song>,
}

/// Given out with the first answer and expected back afterwards.
static VISITOR: Mutex<String> = Mutex::new(String::new());

fn visitor() -> String {
    VISITOR.lock().unwrap_or_else(|e| e.into_inner()).clone()
}

fn agent() -> ureq::Agent {
    ureq::Agent::config_builder()
        .timeout_global(Some(Duration::from_secs(20)))
        .build()
        .into()
}

fn post(path: &str, client: Value, agent_name: &str, mut body: Value) -> Result<Value, String> {
    let mut client = client;
    client["hl"] = json!("en");
    let visitor = visitor();
    client["visitorData"] = json!(visitor);
    // The player refuses a request whose headers do not name the same client.
    let number = match client["clientName"].as_str() {
        Some("VISIONOS") => "101",
        Some("ANDROID_MUSIC") => "21",
        _ => "67",
    };
    let version = client["clientVersion"].as_str().unwrap_or_default().to_string();
    body["context"] = json!({ "client": client });
    let failed = |e: ureq::Error| format!("YouTube Music did not answer the {path} request: {e}");
    let answer: Value = agent()
        .post(format!("{MUSIC}/youtubei/v1/{path}?prettyPrint=false"))
        .header("User-Agent", agent_name)
        .header("Origin", MUSIC)
        .header("X-Youtube-Client-Name", number)
        .header("X-Youtube-Client-Version", &version)
        .header("X-Goog-Visitor-Id", &visitor)
        .send_json(&body)
        .map_err(failed)?
        .body_mut()
        .with_config()
        .limit(20 * 1024 * 1024)
        .read_json()
        .map_err(failed)?;
    if let Some(data) = answer["responseContext"]["visitorData"].as_str() {
        *VISITOR.lock().unwrap_or_else(|e| e.into_inner()) = data.to_string();
    }
    Ok(answer)
}

fn web(path: &str, body: Value) -> Result<Value, String> {
    let client = json!({ "clientName": "WEB_REMIX", "clientVersion": WEB_VERSION });
    post(path, client.clone(), WEB_AGENT, body.clone()).or_else(|_| {
        forget_visitor();
        post(path, client, WEB_AGENT, body)
    })
}

/// YouTube now and then turns a session away; the next request starts another.
fn forget_visitor() {
    VISITOR.lock().unwrap_or_else(|e| e.into_inner()).clear();
}

/// Every value kept under `key`, however deep, in the order written.
fn find<'a>(value: &'a Value, key: &str, out: &mut Vec<&'a Value>) {
    match value {
        Value::Object(map) => {
            for (name, inner) in map {
                if name == key {
                    out.push(inner);
                } else {
                    find(inner, key, out);
                }
            }
        }
        Value::Array(list) => list.iter().for_each(|inner| find(inner, key, out)),
        _ => {}
    }
}

fn all<'a>(value: &'a Value, key: &str) -> Vec<&'a Value> {
    let mut out = Vec::new();
    find(value, key, &mut out);
    out
}

fn first<'a>(value: &'a Value, key: &str) -> Option<&'a Value> {
    all(value, key).first().copied()
}

fn text(value: &Value) -> String {
    let runs = value["runs"].as_array().into_iter().flatten();
    runs.filter_map(|run| run["text"].as_str()).collect()
}

/// The last picture offered, asked for at a size that is sharp in a card.
fn picture(value: &Value) -> String {
    let url = first(value, "thumbnails")
        .and_then(Value::as_array)
        .and_then(|list| list.last())
        .and_then(|t| t["url"].as_str())
        .unwrap_or_default();
    match url.find("=w") {
        Some(at) if url.contains("googleusercontent") => format!("{}=w544-h544-l90-rj", &url[..at]),
        _ => url.to_string(),
    }
}

fn seconds(text: &str) -> Option<f64> {
    let parts: Vec<&str> = text.trim().split(':').collect();
    if !(2..=3).contains(&parts.len()) {
        return None;
    }
    parts.iter().try_fold(0.0, |total, part| Some(total * 60.0 + f64::from(part.parse::<u32>().ok()?)))
}

/// What a browse link leads to, and its id.
fn link(endpoint: &Value) -> Option<(&'static str, String)> {
    let browse = first(endpoint, "browseEndpoint")?;
    let id = browse["browseId"].as_str()?;
    let kind = match first(browse, "pageType")?.as_str()? {
        "MUSIC_PAGE_TYPE_ALBUM" => "album",
        "MUSIC_PAGE_TYPE_ARTIST" | "MUSIC_PAGE_TYPE_USER_CHANNEL" => "artist",
        "MUSIC_PAGE_TYPE_PLAYLIST" => "playlist",
        _ => return None,
    };
    Some((kind, id.to_string()))
}

/// A row of a list, as a song when it can be played.
fn row_song(row: &Value) -> Option<Song> {
    let id = first(row, "videoId")?.as_str()?.to_string();
    let columns = row["flexColumns"].as_array()?;
    let mut song = Song {
        id,
        title: text(&columns.first()?["musicResponsiveListItemFlexColumnRenderer"]["text"]),
        cover: picture(&row["thumbnail"]),
        ..Song::default()
    };
    let mut artists = Vec::new();
    let others = columns.iter().skip(1).chain(row["fixedColumns"].as_array().into_iter().flatten());
    for column in others {
        for run in all(column, "runs").into_iter().filter_map(Value::as_array).flatten() {
            let words = run["text"].as_str().unwrap_or_default();
            if let Some(length) = seconds(words) {
                song.duration = length;
                continue;
            }
            match link(&run["navigationEndpoint"]) {
                Some(("artist", id)) => {
                    if song.artist_id.is_empty() {
                        song.artist_id = id;
                    }
                    artists.push(words.to_string());
                }
                Some(("album", id)) => {
                    song.album = words.to_string();
                    song.album_id = id;
                }
                _ => {}
            }
        }
    }
    // Artists without a page of their own are plain words before the first dot.
    if artists.is_empty() {
        if let Some(column) = columns.get(1) {
            let line = text(&column["musicResponsiveListItemFlexColumnRenderer"]["text"]);
            let mut words = line.split(" • ").filter(|w| seconds(w).is_none());
            let mut name = words.next().unwrap_or_default();
            if name == "Song" || name == "Video" {
                name = words.next().unwrap_or_default();
            }
            if !name.ends_with("plays") && !name.ends_with("views") {
                artists.push(name.to_string());
            }
        }
    }
    song.artist = artists.join(", ");
    Some(song)
}

fn row_card(row: &Value) -> Option<Card> {
    let (kind, id) = link(&row["navigationEndpoint"])?;
    let columns = row["flexColumns"].as_array()?;
    let words = |at: usize| {
        columns.get(at).map(|c| text(&c["musicResponsiveListItemFlexColumnRenderer"]["text"])).unwrap_or_default()
    };
    Some(Card { id, title: words(0), subtitle: words(1), cover: picture(&row["thumbnail"]), kind })
}

/// A square tile on the home page or an artist's page.
fn tile(item: &Value) -> Option<Entry> {
    let title = text(&item["title"]);
    let subtitle = text(&item["subtitle"]);
    let cover = picture(&item["thumbnailRenderer"]);
    if let Some((kind, id)) = link(&item["navigationEndpoint"]) {
        return Some(Entry::Card(Card { id, title, subtitle, cover, kind }));
    }
    let id = first(&item["navigationEndpoint"], "watchEndpoint")?["videoId"].as_str()?.to_string();
    let mut parts = subtitle.split(" • ");
    let mut artist = parts.next().unwrap_or_default();
    if artist == "Song" || artist == "Video" {
        artist = parts.next().unwrap_or_default();
    }
    let artist = artist.to_string();
    Some(Entry::Song(Song { id, title, artist, cover, ..Song::default() }))
}

fn found(query: &str, params: &str) -> Result<Value, String> {
    web("search", json!({ "query": query, "params": params }))
}

fn rows(answer: &Value) -> Vec<&Value> {
    all(answer, "musicResponsiveListItemRenderer")
}

/// Just the songs a search finds.
pub fn songs(query: &str) -> Result<Vec<Song>, String> {
    Ok(rows(&found(query, SONGS)?).into_iter().filter_map(row_song).collect())
}

#[tauri::command(async)]
pub fn yt_search(query: String) -> Result<Results, String> {
    let query = query.trim();
    std::thread::scope(|scope| {
        let others = [ALBUMS, ARTISTS, PLAYLISTS].map(|params| scope.spawn(move || found(query, params)));
        let songs = found(query, SONGS)?;
        let [albums, artists, playlists] = others.map(|search| {
            let answer = search.join().ok().and_then(Result::ok).unwrap_or_default();
            rows(&answer).into_iter().filter_map(row_card).collect::<Vec<_>>()
        });
        let songs = rows(&songs).into_iter().filter_map(row_song).collect();
        Ok(Results { songs, albums, artists, playlists })
    })
}

#[tauri::command(async)]
pub fn yt_home() -> Result<Vec<Shelf>, String> {
    let answer = web("browse", json!({ "browseId": "FEmusic_home" }))?;
    let shelves = all(&answer, "musicCarouselShelfRenderer");
    Ok(shelves.into_iter().filter_map(shelf).collect())
}

fn shelf(shelf: &Value) -> Option<Shelf> {
    let title = text(&first(&shelf["header"], "title")?.clone());
    let items: Vec<Entry> = shelf["contents"]
        .as_array()?
        .iter()
        .filter_map(|item| match item.get("musicTwoRowItemRenderer") {
            Some(square) => tile(square),
            None => row_song(&item["musicResponsiveListItemRenderer"]).map(Entry::Song),
        })
        .collect();
    (!items.is_empty()).then_some(Shelf { title, items })
}

/// The songs of an album, playlist or artist.
#[tauri::command]
pub async fn yt_tracks(app: AppHandle, id: String) -> Result<Page, String> {
    if let Some(uri) = id.strip_prefix("sp:") {
        return crate::spotify::library::tracks(&app, uri).await;
    }
    tauri::async_runtime::spawn_blocking(move || tracks(app, id)).await.map_err(|e| e.to_string())?
}

fn tracks(app: AppHandle, id: String) -> Result<Page, String> {
    if let Some(own) = id.strip_prefix("my:") {
        return super::account::tracks(&app, own);
    }
    let answer = web("browse", json!({ "browseId": id }))?;
    let header = ["musicResponsiveHeaderRenderer", "musicImmersiveHeaderRenderer", "musicVisualHeaderRenderer"]
        .iter()
        .find_map(|key| first(&answer, key));
    let empty = Value::Null;
    let header = header.unwrap_or(&empty);
    let mut page = Page {
        title: text(&header["title"]),
        subtitle: text(&header["subtitle"]),
        cover: picture(header),
        songs: rows(&answer).into_iter().filter_map(row_song).collect(),
    };
    for more in following(&answer) {
        page.songs.extend(rows(&more).into_iter().filter_map(row_song));
    }
    // An album's rows leave out what its heading already says.
    let by = &header["straplineTextOne"];
    let artist_id = first(by, "browseId").and_then(Value::as_str).unwrap_or_default();
    for song in &mut page.songs {
        if song.cover.is_empty() {
            song.cover = page.cover.clone();
        }
        if id.starts_with("MPRE") {
            song.album = page.title.clone();
            song.album_id = id.clone();
            if song.artist.is_empty() {
                song.artist = text(by);
                song.artist_id = artist_id.to_string();
            }
        }
    }
    Ok(page)
}

/// Where a long list carries on, if it does.
fn continuation(answer: &Value) -> Option<String> {
    first(answer, "continuationCommand")
        .and_then(|command| command["token"].as_str())
        .or_else(|| first(answer, "nextContinuationData")?["continuation"].as_str())
        .map(String::from)
}

/// The later parts of a long list, a bounded number of them.
fn following(answer: &Value) -> Vec<Value> {
    let mut parts: Vec<Value> = Vec::new();
    let mut next = continuation(answer);
    while let Some(token) = next.filter(|_| parts.len() < 20) {
        let Ok(part) = web("browse", json!({ "continuation": token })) else {
            break;
        };
        next = continuation(&part);
        parts.push(part);
    }
    parts
}

/// YouTube Music's own line timings for a song, in milliseconds; empty when it
/// has none. Only its phone app is told them.
pub fn timed_lyrics(id: &str) -> Result<Vec<(i64, String)>, String> {
    let next = web("next", json!({ "videoId": id, "isAudioOnly": true }))?;
    let page = all(&next, "browseId").into_iter().filter_map(Value::as_str).find(|b| b.starts_with("MPLY"));
    let Some(page) = page else {
        return Ok(Vec::new());
    };
    let phone = json!({ "clientName": "ANDROID_MUSIC", "clientVersion": "7.21.50" });
    let answer = post("browse", phone, "com.google.android.apps.youtube.music/7.21.50", json!({ "browseId": page }))?;
    Ok(timed(&answer))
}

fn timed(answer: &Value) -> Vec<(i64, String)> {
    let lines = first(answer, "timedLyricsData").and_then(Value::as_array);
    lines
        .into_iter()
        .flatten()
        .filter_map(|line| {
            let start = &line["cueRange"]["startTimeMilliseconds"];
            let start = start.as_str().and_then(|s| s.parse().ok()).or_else(|| start.as_i64())?;
            let text = line["lyricLine"].as_str()?.trim();
            // A note marks an instrumental stretch, which themes draw as a gap.
            Some((start, if text == "♪" { String::new() } else { text.to_string() }))
        })
        .collect()
}

/// The whole of a song's audio, as AAC in an MP4 file.
pub fn audio(id: &str, sink: &mut Sink) -> Result<(), String> {
    // Once more, as a new visitor, if the first try is refused before any of
    // the song has arrived.
    let begun = std::cell::Cell::new(false);
    let mut watched = |length: u64, bytes: &[u8]| {
        begun.set(true);
        sink(length, bytes)
    };
    let tried = fetch_audio(id, &mut watched).or_else(|error| {
        if begun.get() {
            return Err(error);
        }
        forget_visitor();
        fetch_audio(id, &mut watched)
    });
    match tried {
        // Last of all, yt-dlp, for those who have it.
        Err(error) if !begun.get() => match super::ytdlp::find(id) {
            Some((url, length)) => ranged(&url, length, sink),
            None => Err(error),
        },
        tried => tried,
    }
}

fn fetch_audio(id: &str, sink: &mut Sink) -> Result<(), String> {
    if visitor().is_empty() {
        let _ = web("search", json!({ "query": "a", "params": SONGS }));
    }
    let client = json!({
        "clientName": "VISIONOS", "clientVersion": "0.1", "osName": "VISION_OS",
        "osVersion": "1.3", "deviceMake": "Apple", "deviceModel": "RealityDevice14,1",
    });
    let body = json!({ "videoId": id, "contentCheckOk": true, "racyCheckOk": true });
    let answer = post("player", client, PLAYER_AGENT, body)?;
    let status = &answer["playabilityStatus"];
    let best = answer["streamingData"]["adaptiveFormats"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|f| f["mimeType"].as_str().is_some_and(|m| m.starts_with("audio/mp4")))
        .filter(|f| f["url"].is_string())
        .max_by_key(|f| f["bitrate"].as_u64())
        .ok_or_else(|| status["reason"].as_str().unwrap_or("that song cannot be played").to_string())?;
    let url = best["url"].as_str().unwrap_or_default();
    let length: u64 = best["contentLength"].as_str().and_then(|n| n.parse().ok()).unwrap_or(0);
    ranged(url, length, sink)
}

/// Streams the song at `url`, `length` bytes of it, into `sink`.
fn ranged(url: &str, length: u64, sink: &mut Sink) -> Result<(), String> {
    if !(1..=LARGEST).contains(&length) {
        return Err("that song is too long to play".into());
    }
    // Asked for in one piece the link is refused or crawls, so it comes in
    // parts: the first alone, to start playing, then several at once.
    let agent = agent();
    let part = |from: u64| -> Result<Vec<u8>, String> {
        let to = (from + PART).min(length);
        let failed = |e: ureq::Error| format!("the audio did not arrive: {e}");
        let range = format!("bytes={from}-{}", to - 1);
        let bytes = agent.get(url).header("Range", range).call().map_err(failed)?.body_mut().read_to_vec().map_err(failed)?;
        if bytes.len() as u64 != to - from {
            return Err("the audio stopped short".into());
        }
        Ok(bytes)
    };
    if !sink(length, &part(0)?) {
        return Ok(());
    }
    let starts: Vec<u64> = (PART..length).step_by(PART as usize).collect();
    for batch in starts.chunks(AT_ONCE) {
        let parts = std::thread::scope(|scope| {
            let running: Vec<_> = batch.iter().map(|&from| scope.spawn(move || part(from))).collect();
            running.into_iter().map(|thread| thread.join().map_err(|_| "the download failed".to_string())?).collect::<Result<Vec<_>, String>>()
        })?;
        for one in parts {
            if !sink(length, &one) {
                return Ok(());
            }
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::{row_song, seconds};
    use serde_json::json;

    #[test]
    fn reads_lengths() {
        assert_eq!(seconds("3:51"), Some(231.0));
        assert_eq!(seconds("1:00:05"), Some(3605.0));
        assert_eq!(seconds("2016"), None);
    }

    #[test]
    fn reads_a_song_row() {
        let column = |runs| json!({ "musicResponsiveListItemFlexColumnRenderer": { "text": { "runs": runs } } });
        let page = |kind, id| json!({ "browseEndpoint": { "browseId": id, "x": { "pageType": kind } } });
        let row = json!({
            "playlistItemData": { "videoId": "abcdefghijk" },
            "flexColumns": [
                column(json!([{ "text": "Starboy" }])),
                column(json!([
                    { "text": "The Weeknd", "navigationEndpoint": page("MUSIC_PAGE_TYPE_ARTIST", "UC1") },
                    { "text": " • " },
                    { "text": "Starboy", "navigationEndpoint": page("MUSIC_PAGE_TYPE_ALBUM", "MPRE1") },
                    { "text": " • " },
                    { "text": "3:51" },
                ])),
            ],
        });
        let song = row_song(&row).unwrap();
        assert_eq!((song.artist.as_str(), song.album_id.as_str(), song.duration), ("The Weeknd", "MPRE1", 231.0));
    }
}
