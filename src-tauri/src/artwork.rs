//! A full-size cover from the iTunes Search API. Windows only hands over a small
//! thumbnail, which looks blurred when it fills the screen.

use base64::{engine::general_purpose::STANDARD, Engine};
use serde::Deserialize;
use std::time::Duration;

const SEARCH_URL: &str = "https://itunes.apple.com/search";
const IMAGE_HOST: &str = ".mzstatic.com/";
const SIZE: &str = "1500x1500bb";

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
struct Song {
    track_name: String,
    artist_name: String,
    collection_name: String,
    #[serde(rename = "artworkUrl100")]
    artwork: String,
}

#[derive(Deserialize)]
struct Found {
    results: Vec<Song>,
}

/// Lower case letters and digits, without "(Remastered)" and similar notes.
fn plain(text: &str) -> String {
    let text = text.split(['(', '[']).next().unwrap_or("");
    let text = text.split(" - ").next().unwrap_or("");
    text.chars().filter(|c| c.is_alphanumeric()).flat_map(char::to_lowercase).collect()
}

/// The cover of the same song by the same artist, preferring the same album.
/// Anything less certain is refused: a wrong cover is worse than a soft one.
fn pick<'a>(songs: &'a [Song], title: &str, artist: &str, album: &str) -> Option<&'a str> {
    let (title, artist, album) = (plain(title), plain(artist), plain(album));
    if title.is_empty() || artist.is_empty() {
        return None;
    }
    let same = |s: &&Song| {
        let found = plain(&s.artist_name);
        plain(&s.track_name) == title && !found.is_empty() && (found.starts_with(&artist) || artist.starts_with(&found))
    };
    let on_album = songs.iter().filter(same).find(|s| !album.is_empty() && plain(&s.collection_name) == album);
    on_album.or_else(|| songs.iter().find(same)).map(|s| s.artwork.as_str())
}

fn fetch(title: &str, artist: &str, album: &str) -> Result<Option<String>, ureq::Error> {
    let agent: ureq::Agent = ureq::Agent::config_builder()
        .timeout_global(Some(Duration::from_secs(8)))
        .https_only(true)
        .build()
        .into();
    let found: Found = agent
        .get(SEARCH_URL)
        .query("term", format!("{artist} {title}"))
        .query("entity", "song")
        .query("limit", "25")
        .call()?
        .body_mut()
        .read_json()?;
    let Some(url) = pick(&found.results, title, artist, album) else {
        return Ok(None);
    };
    if !url.contains(IMAGE_HOST) {
        return Ok(None);
    }
    let bytes = agent.get(url.replace("100x100bb", SIZE)).call()?.body_mut().read_to_vec()?;
    let mime = if bytes.starts_with(b"\x89PNG") { "image/png" } else { "image/jpeg" };
    Ok(Some(format!("data:{mime};base64,{}", STANDARD.encode(bytes))))
}

/// An image address as a data URL, which is all the page may show.
pub fn data_url(url: &str) -> Option<String> {
    let agent: ureq::Agent = ureq::Agent::config_builder()
        .timeout_global(Some(Duration::from_secs(8)))
        .https_only(true)
        .build()
        .into();
    let bytes = agent.get(url).call().ok()?.body_mut().read_to_vec().ok()?;
    let mime = if bytes.starts_with(b"\x89PNG") { "image/png" } else { "image/jpeg" };
    Some(format!("data:{mime};base64,{}", STANDARD.encode(bytes)))
}

/// A data URL, or null when there is no certain match or no connection.
#[tauri::command(async)]
pub fn hires_artwork(title: String, artist: String, album: String) -> Option<String> {
    fetch(&title, &artist, &album).ok().flatten()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn song(track: &str, artist: &str, album: &str) -> Song {
        Song {
            track_name: track.into(),
            artist_name: artist.into(),
            collection_name: album.into(),
            artwork: album.into(),
        }
    }

    #[test]
    fn picks_only_a_certain_match_and_prefers_the_album() {
        let songs = [
            song("Cinnamon Girl", "Neil Young", "Other"),
            song("Cinnamon Girl", "Lana Del Rey", "Single"),
            song("Cinnamon Girl (Remastered)", "Lana Del Rey", "Album"),
        ];
        assert_eq!(pick(&songs, "Cinnamon Girl", "Lana Del Rey", "Album"), Some("Album"));
        assert_eq!(pick(&songs, "Cinnamon Girl", "Lana Del Rey", ""), Some("Single"));
        assert_eq!(pick(&songs, "Cinnamon Girl", "Somebody Else", ""), None);
        assert_eq!(pick(&songs, "", "Lana Del Rey", ""), None);
        let duo = [song("Ashke", "Karan Aujla & Mxrci", "Duo")];
        assert_eq!(pick(&duo, "Ashke", "Karan Aujla", ""), Some("Duo"));
    }
}
