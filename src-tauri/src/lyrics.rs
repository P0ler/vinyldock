//! Looks up lyrics for the current song on LRCLIB (https://lrclib.net).

use serde::{de::DeserializeOwned, Deserialize, Serialize};
use std::collections::BTreeMap;
use std::sync::Mutex;
use std::time::Duration;

const BASE_URL: &str = "https://lrclib.net/api";
const USER_AGENT: &str = "vinyldock/0.1";
/// Search results this close in length are taken to be the same recording.
const SAME_RECORDING_SECS: f64 = 2.0;
/// Search results further off than this are a different version of the song.
const MAX_DRIFT_SECS: f64 = 10.0;
const MAX_CACHED_TRACKS: usize = 500;

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Line {
    time_ms: Option<i64>,
    text: String,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Lyrics {
    synced: bool,
    lines: Vec<Line>,
}

/// The parts of an LRCLIB record used here.
#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
struct Record {
    duration: Option<f64>,
    instrumental: bool,
    plain_lyrics: Option<String>,
    synced_lyrics: Option<String>,
}

/// Title, artist, album and duration in whole seconds.
type Key = (String, String, String, i64);

/// Fetched answers, including "no lyrics". Failed requests are not kept.
static CACHE: Mutex<BTreeMap<Key, Option<Lyrics>>> = Mutex::new(BTreeMap::new());

/// Reads `mm:ss`, `mm:ss.x`, `mm:ss.xx` or `mm:ss.xxx` as milliseconds.
fn parse_time(tag: &str) -> Option<i64> {
    let number = |s: &str| {
        let digits = !s.is_empty() && s.len() <= 6 && s.bytes().all(|b| b.is_ascii_digit());
        digits.then(|| s.parse::<i64>().ok()).flatten()
    };
    let (minutes, rest) = tag.split_once(':')?;
    // Some files write the fraction after a second colon.
    let (seconds, fraction) = rest.split_once(['.', ':']).unwrap_or((rest, ""));
    let millis = match fraction.len() {
        0 => 0,
        1 => number(fraction)? * 100,
        2 => number(fraction)? * 10,
        3 => number(fraction)?,
        _ => return None,
    };
    Some(number(minutes)? * 60_000 + number(seconds)? * 1_000 + millis)
}

/// Removes the per-word `<mm:ss.xx>` stamps of enhanced LRC.
fn strip_word_times(text: &str) -> String {
    let mut out = String::new();
    let mut rest = text;
    while let Some(open) = rest.find('<') {
        out.push_str(&rest[..open]);
        rest = &rest[open..];
        match rest.find('>') {
            Some(close) if parse_time(&rest[1..close]).is_some() => rest = &rest[close + 1..],
            _ => {
                out.push('<');
                rest = &rest[1..];
            }
        }
    }
    out.push_str(rest);
    out.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// Timed lines in playing order. Untimed lines are dropped, and a positive
/// offset makes lines appear sooner.
/// An empty text is kept: it marks a pause in the singing.
fn parse_lrc(lrc: &str) -> Vec<Line> {
    let mut offset = 0;
    let mut lines = Vec::new();
    for raw in lrc.lines() {
        let mut rest = raw.trim_start_matches('\u{feff}').trim();
        let mut times = Vec::new();
        while let Some((tag, after)) = rest.strip_prefix('[').and_then(|r| r.split_once(']')) {
            if let Some(time) = parse_time(tag.trim()) {
                times.push(time);
            } else if let Some((name, value)) = tag.split_once(':') {
                // A metadata tag such as [ar:...]. Only the offset matters.
                if name.trim().eq_ignore_ascii_case("offset") {
                    offset = value.trim().parse().unwrap_or(0);
                }
            } else {
                // Brackets that belong to the lyrics, such as [Chorus].
                break;
            }
            rest = after.trim_start();
        }
        let text = strip_word_times(rest);
        lines.extend(times.into_iter().map(|time| (time, text.clone())));
    }
    lines.sort_by_key(|&(time, _)| time);
    lines
        .into_iter()
        .map(|(time, text)| Line {
            time_ms: Some(time.saturating_sub(offset).max(0)),
            text,
        })
        .collect()
}

fn has_text(field: &Option<String>) -> bool {
    field.as_deref().is_some_and(|s| !s.trim().is_empty())
}

/// Synced lyrics when the record has them, otherwise plain ones.
fn to_lyrics(record: &Record) -> Option<Lyrics> {
    let lines = parse_lrc(record.synced_lyrics.as_deref().unwrap_or(""));
    if lines.iter().any(|line| !line.text.is_empty()) {
        let synced = true;
        return Some(Lyrics { synced, lines });
    }
    let plain = record.plain_lyrics.as_deref().unwrap_or("").trim();
    if plain.is_empty() {
        return None;
    }
    let lines = plain
        .lines()
        .map(|line| (None, line.trim().to_string()))
        .map(|(time_ms, text)| Line { time_ms, text })
        .collect();
    let synced = false;
    Some(Lyrics { synced, lines })
}

/// The best search result: the closest length, preferring synced lyrics among
/// those of the same recording. `duration_secs` is 0 when unknown.
fn choose(records: &[Record], duration_secs: i64) -> Option<&Record> {
    let rank = |record: &Record| {
        let drift = match (duration_secs > 0, record.duration) {
            (false, _) => 0.0,
            (true, Some(d)) => (d - duration_secs as f64).abs(),
            (true, None) => return None,
        };
        let unsynced = !has_text(&record.synced_lyrics);
        (drift <= MAX_DRIFT_SECS).then_some((drift > SAME_RECORDING_SECS, unsynced, drift))
    };
    records
        .iter()
        .filter(|r| has_text(&r.synced_lyrics) || has_text(&r.plain_lyrics))
        .filter_map(|r| rank(r).map(|key| (key, r)))
        .min_by(|(a, _), (b, _)| a.0.cmp(&b.0).then(a.1.cmp(&b.1)).then(a.2.total_cmp(&b.2)))
        .map(|(_, record)| record)
}

/// GET with URL-encoded parameters. `None` means LRCLIB has no such record.
fn request<T: DeserializeOwned>(
    agent: &ureq::Agent,
    path: &str,
    params: &[(&str, &str)],
) -> Result<Option<T>, String> {
    let call = agent
        .get(format!("{BASE_URL}/{path}"))
        .query_pairs(params.iter().copied())
        .call();
    match call {
        Ok(mut response) => response
            .body_mut()
            .read_json()
            .map(Some)
            .map_err(|e| e.to_string()),
        Err(ureq::Error::StatusCode(404)) => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

fn fetch((title, artist, album, seconds): &Key) -> Result<Option<Lyrics>, String> {
    let agent: ureq::Agent = ureq::Agent::config_builder()
        .timeout_global(Some(Duration::from_secs(10)))
        .user_agent(USER_AGENT)
        .build()
        .into();
    let mut params = vec![("track_name", title.as_str()), ("artist_name", artist)];

    if *seconds > 0 {
        let duration = seconds.to_string();
        let mut exact = params.clone();
        if !album.is_empty() {
            exact.push(("album_name", album));
        }
        exact.push(("duration", &duration));
        if let Ok(Some(record)) = request::<Record>(&agent, "get", &exact) {
            let found = to_lyrics(&record);
            if found.is_some() || record.instrumental {
                return Ok(found);
            }
        }
    }

    // The album is left out: players often name it differently from LRCLIB.
    params.truncate(2);
    let records: Vec<Record> = request(&agent, "search", &params)?.unwrap_or_default();
    Ok(choose(&records, *seconds).and_then(to_lyrics))
}

/// Lyrics for a track, or `None` when LRCLIB has none.
#[tauri::command(async)]
pub fn lyrics(
    title: String,
    artist: String,
    album: String,
    duration_ms: i64,
) -> Result<Option<Lyrics>, String> {
    let key: Key = (
        title.trim().to_string(),
        artist.trim().to_string(),
        album.trim().to_string(),
        duration_ms.max(0).saturating_add(500) / 1_000,
    );
    if key.0.is_empty() || key.1.is_empty() {
        return Ok(None);
    }
    let cache = || CACHE.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(hit) = cache().get(&key) {
        return Ok(hit.clone());
    }
    let found = fetch(&key)?;
    let mut entries = cache();
    if entries.len() >= MAX_CACHED_TRACKS {
        entries.clear();
    }
    entries.insert(key, found.clone());
    Ok(found)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn timed(lrc: &str) -> Vec<(i64, String)> {
        let lines = parse_lrc(lrc).into_iter();
        lines.map(|l| (l.time_ms.unwrap(), l.text)).collect()
    }

    fn record(duration: f64, synced: &str, plain: &str) -> Record {
        Record {
            duration: Some(duration),
            instrumental: false,
            synced_lyrics: Some(synced.into()),
            plain_lyrics: Some(plain.into()),
        }
    }

    #[test]
    fn parses_lrc() {
        assert_eq!(parse_time("01:02.5"), Some(62_500));
        assert_eq!(parse_time("01:02:34"), Some(62_340));
        assert_eq!(parse_time("100:00.007"), Some(6_000_007));
        assert_eq!(parse_time("ar: Someone"), None);
        let lrc = "\u{feff}[ti:Song]\r\n[00:10.00][00:30.00] la\r\n[00:20.00]\r\nuntimed";
        let expected = [(10_000, "la"), (20_000, ""), (30_000, "la")];
        assert_eq!(timed(lrc), expected.map(|(t, s)| (t, s.to_string())));
        assert_eq!(timed("[00:01.00]a\n[offset:+250]")[0].0, 750);
        assert_eq!(timed("[offset: -250]\n[00:01.00]a")[0].0, 1_250);
        assert_eq!(timed("[00:01.00][Chorus] a < b")[0].1, "[Chorus] a < b");
        let enhanced = "[00:01.00] <00:01.00> one <00:01.50> two";
        assert_eq!(timed(enhanced)[0].1, "one two");
    }

    #[test]
    fn falls_back_to_plain_lyrics() {
        let plain = to_lyrics(&record(1.0, "", "one\n\ntwo\n")).unwrap();
        assert!(!plain.synced && plain.lines.len() == 3);
        assert!(to_lyrics(&record(1.0, "[00:01.00]a", "a")).unwrap().synced);
        assert_eq!(to_lyrics(&record(1.0, " ", "")), None);
    }

    #[test]
    fn chooses_by_duration_then_sync() {
        let records = [
            record(208.0, "[00:01]far", ""),
            record(200.0, "", "plain"),
            record(201.0, "[00:01]near", ""),
        ];
        let pick = |secs| choose(&records, secs).and_then(|r| r.duration);
        assert_eq!(pick(200), Some(201.0));
        assert_eq!(pick(205), Some(208.0));
        assert_eq!(pick(300), None);
        assert_eq!(pick(0), Some(208.0));
    }
}
