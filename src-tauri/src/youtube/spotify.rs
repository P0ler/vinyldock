//! Copying a public Spotify playlist: its names are read from the page Spotify
//! offers for embedding, which needs no account or key, and each song is then
//! looked up on YouTube Music. Nothing is played from Spotify.

use super::api::{self, Song};
use serde::Serialize;
use serde_json::Value;
use std::time::Duration;

const AGENT: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64)";
/// Lengths this close, in seconds, are taken for the same recording.
const SAME: f64 = 8.0;
const AT_ONCE: usize = 6;

#[derive(Serialize)]
pub struct Imported {
    title: String,
    songs: Vec<Song>,
    missed: usize,
}

/// A song as Spotify names it.
pub(crate) struct Wanted {
    pub title: String,
    pub artists: String,
    pub seconds: f64,
}

/// The id in a playlist's link or "spotify:playlist:…" address.
fn playlist_id(link: &str) -> Option<&str> {
    let after = ["open.spotify.com/", "spotify:"].iter().find_map(|start| link.split_once(start))?.1;
    let after = after.split_once("playlist").map(|(_, rest)| rest.trim_start_matches(['/', ':']))?;
    let end = after.find(|c: char| !c.is_ascii_alphanumeric()).unwrap_or(after.len());
    (end == 22).then(|| &after[..end])
}

/// The playlist's name and songs, from the data inside the embed page.
fn read(page: &str) -> Option<(String, Vec<Wanted>)> {
    let data = page.split_once("id=\"__NEXT_DATA__\"")?.1.split_once('>')?.1.split_once("</script>")?.0;
    let data: Value = serde_json::from_str(data).ok()?;
    let entity = &data["props"]["pageProps"]["state"]["data"]["entity"];
    let songs = entity["trackList"]
        .as_array()?
        .iter()
        .filter_map(|track| {
            Some(Wanted {
                title: track["title"].as_str()?.to_string(),
                artists: track["subtitle"].as_str().unwrap_or_default().replace('\u{a0}', " "),
                seconds: track["duration"].as_f64().unwrap_or(0.0) / 1000.0,
            })
        })
        .collect();
    Some((entity["name"].as_str()?.to_string(), songs))
}

/// The title without "(feat. …)" and the like.
fn plain(title: &str) -> String {
    let end = [" (", " - ", " ["].iter().filter_map(|mark| title.find(mark)).min().unwrap_or(title.len());
    title[..end].to_lowercase()
}

/// The search result that is this song, if any of them is.
fn pick(wanted: &Wanted, mut found: Vec<Song>) -> Option<Song> {
    let name = plain(&wanted.title);
    let named = |s: &Song| s.title.to_lowercase().contains(&name);
    let timed = |s: &Song| (s.duration - wanted.seconds).abs() <= SAME;
    let at = found.iter().position(|s| named(s) && timed(s)).or_else(|| found.iter().position(named))?;
    Some(found.swap_remove(at))
}

/// The same song on YouTube Music, or an error when it could not be asked.
pub(crate) fn find(wanted: &Wanted) -> Result<Option<Song>, String> {
    if wanted.title.trim().is_empty() {
        return Ok(None);
    }
    Ok(pick(wanted, api::songs(&format!("{} {}", wanted.title, wanted.artists))?))
}

#[tauri::command(async)]
pub fn spotify_import(link: String) -> Result<Imported, String> {
    let id = playlist_id(&link).ok_or("That is not a Spotify playlist link")?;
    let failed = |e: ureq::Error| format!("Spotify did not answer. Is the playlist public? ({e})");
    let agent: ureq::Agent = ureq::Agent::config_builder().timeout_global(Some(Duration::from_secs(20))).build().into();
    let page = agent
        .get(format!("https://open.spotify.com/embed/playlist/{id}"))
        .header("User-Agent", AGENT)
        .call()
        .map_err(failed)?
        .body_mut()
        .with_config()
        .limit(5 * 1024 * 1024)
        .read_to_string()
        .map_err(failed)?;
    let (title, wanted) = read(&page).ok_or("That playlist could not be read. Is it public?")?;
    let mut songs = Vec::new();
    for part in wanted.chunks(AT_ONCE) {
        std::thread::scope(|scope| {
            let searches: Vec<_> = part
                .iter()
                .map(|w| scope.spawn(move || find(w).ok().flatten()))
                .collect();
            songs.extend(searches.into_iter().filter_map(|s| s.join().ok().flatten()));
        });
    }
    let missed = wanted.len() - songs.len();
    Ok(Imported { title, songs, missed })
}

#[cfg(test)]
mod tests {
    use super::{pick, playlist_id, read, Song, Wanted};

    #[test]
    fn finds_the_id_in_links() {
        let id = "37i9dQZF1DXcBWIGoYBM5M";
        assert_eq!(playlist_id(&format!("https://open.spotify.com/playlist/{id}?si=x")), Some(id));
        assert_eq!(playlist_id(&format!("https://open.spotify.com/intl-de/playlist/{id}")), Some(id));
        assert_eq!(playlist_id(&format!("spotify:playlist:{id}")), Some(id));
        assert_eq!(playlist_id("https://open.spotify.com/playlist/../etc"), None);
        assert_eq!(playlist_id("https://music.youtube.com/playlist?list=PL1"), None);
    }

    #[test]
    fn reads_the_embed_page() {
        let page = r#"<script id="__NEXT_DATA__" type="application/json">{"props":{"pageProps":{"state":{"data":{"entity":{"name":"Mix","trackList":[{"title":"A","subtitle":"B","duration":61000}]}}}}}}</script>"#;
        let (name, songs) = read(page).unwrap();
        assert_eq!((name.as_str(), songs.len(), songs[0].seconds), ("Mix", 1, 61.0));
    }

    #[test]
    fn prefers_the_same_name_and_length() {
        let song = |title: &str, duration| Song { title: title.into(), duration, ..Song::default() };
        let wanted = Wanted { title: "Starboy (feat. Daft Punk)".into(), artists: "The Weeknd".into(), seconds: 230.0 };
        let found = vec![song("Starboy (slowed)", 300.0), song("Starboy", 231.0)];
        assert_eq!(pick(&wanted, found).unwrap().duration, 231.0);
        assert!(pick(&wanted, vec![song("Another", 230.0)]).is_none());
    }
}
