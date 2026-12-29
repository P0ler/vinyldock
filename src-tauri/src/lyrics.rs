//! Looks up lyrics for the current song on LRCLIB (https://lrclib.net).

use crate::wordsync::{self, Word};
use serde::{de::DeserializeOwned, Deserialize, Serialize};
use std::cmp::Reverse;
use std::collections::BTreeMap;
use std::sync::Mutex;
use std::time::Duration;

const BASE_URL: &str = "https://lrclib.net/api";
const USER_AGENT: &str = "vinyldock/0.1";
/// Search results this close in length are taken to be the same recording.
const SAME_RECORDING_SECS: f64 = 2.0;
/// Search results further off than this are a different version of the song.
const MAX_DRIFT_SECS: f64 = 10.0;
/// Up to this far off, uploads that agree can outvote the closest length.
const CLOSE_SECS: f64 = 5.0;
const MAX_CACHED_TRACKS: usize = 500;
/// Uploads agree on timing when their shared lines typically start this close.
const SAME_TIMING_MS: i64 = 700;
const MIN_SHARED_LINES: usize = 3;

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Line {
    time_ms: Option<i64>,
    text: String,
    /// Start of each word; empty when only the line is timed.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    words: Vec<Word>,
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
    has_word_sync: bool,
    lyricsfile: Option<String>,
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
            words: Vec::new(),
        })
        .collect()
}

fn has_text(field: &Option<String>) -> bool {
    field.as_deref().is_some_and(|s| !s.trim().is_empty())
}

/// Synced lyrics when the record has them, otherwise plain ones.
fn to_lyrics(record: &Record) -> Option<Lyrics> {
    let word_file = record.lyricsfile.as_deref().filter(|_| record.has_word_sync);
    if let Some(timed) = word_file.and_then(wordsync::parse) {
        let lines = timed
            .into_iter()
            .map(|l| Line { time_ms: Some(l.time_ms), text: l.text, words: l.words })
            .collect();
        return Some(Lyrics { synced: true, lines });
    }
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
        .map(|(time_ms, text)| Line { time_ms, text, words: Vec::new() })
        .collect();
    let synced = false;
    Some(Lyrics { synced, lines })
}

/// When each line is first sung, keyed by its words.
fn timings(record: &Record) -> BTreeMap<String, i64> {
    let mut first = BTreeMap::new();
    for line in parse_lrc(record.synced_lyrics.as_deref().unwrap_or("")) {
        let words: String = line.text.chars().filter(|c| c.is_alphanumeric()).collect();
        if let (Some(at), false) = (line.time_ms, words.is_empty()) {
            first.entry(words.to_lowercase()).or_insert(at);
        }
    }
    first
}

/// Whether two uploads place the lines they share at the same moments.
fn agrees(a: &BTreeMap<String, i64>, b: &BTreeMap<String, i64>) -> bool {
    let mut gaps: Vec<i64> = a
        .iter()
        .filter_map(|(words, at)| b.get(words).map(|other| at - other))
        .collect();
    gaps.sort_unstable();
    gaps.len() >= MIN_SHARED_LINES && gaps[gaps.len() / 2].abs() <= SAME_TIMING_MS
}

/// The best record of those about the right length: synced before plain, then
/// those close in length before the rest. Uploads are made by hand and some are
/// seconds off, so among the close ones the timing most others agree with wins,
/// then this recording's length, word timings and the closest length.
/// `duration_secs` is 0 when unknown.
fn choose<'a>(records: &[&'a Record], duration_secs: i64) -> Option<&'a Record> {
    let drift = |record: &Record| match (duration_secs > 0, record.duration) {
        (false, _) => Some(0.0),
        (true, Some(d)) => Some((d - duration_secs as f64).abs()).filter(|d| *d <= MAX_DRIFT_SECS),
        (true, None) => None,
    };
    let fitting: Vec<_> = records
        .iter()
        .filter(|r| has_text(&r.synced_lyrics) || has_text(&r.plain_lyrics))
        .filter_map(|&r| drift(r).map(|d| (r, d, timings(r))))
        .collect();
    fitting
        .iter()
        .map(|(record, drift, own)| {
            let support = fitting.iter().filter(|(_, _, other)| agrees(own, other)).count();
            let other_recording = *drift > SAME_RECORDING_SECS;
            let key = (
                !has_text(&record.synced_lyrics),
                *drift > CLOSE_SECS,
                Reverse(support),
                other_recording || !record.has_word_sync,
            );
            (key, *drift, *record)
        })
        .min_by(|a, b| a.0.cmp(&b.0).then(a.1.total_cmp(&b.1)))
        .map(|(_, _, record)| record)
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
    let mut exact_record = None;

    if *seconds > 0 {
        let duration = seconds.to_string();
        let mut exact = params.clone();
        if !album.is_empty() {
            exact.push(("album_name", album));
        }
        exact.push(("duration", &duration));
        if let Ok(Some(record)) = request::<Record>(&agent, "get", &exact) {
            if record.instrumental {
                return Ok(to_lyrics(&record));
            }
            exact_record = Some(record);
        }
    }

    // The album is left out: players often name it differently from LRCLIB.
    params.truncate(2);
    let records: Result<Option<Vec<Record>>, String> = request(&agent, "search", &params);
    let records = match records {
        Ok(records) => records.unwrap_or_default(),
        // The exact answer is still good if only the wider search failed.
        Err(error) => {
            return exact_record.as_ref().and_then(to_lyrics).map(Some).ok_or(error);
        }
    };
    // The exact answer is one candidate among the others: it can be the odd one out.
    let candidates: Vec<&Record> = exact_record.iter().chain(&records).collect();
    Ok(choose(&candidates, *seconds).and_then(to_lyrics))
}

/// Lays YouTube Music's timings over what LRCLIB found. Where LRCLIB has the
/// same number of lines as plain text, its wording is kept: it is often in Latin
/// letters where YouTube's is not.
fn with_timings(found: Option<Lyrics>, timed: Vec<(i64, String)>) -> Lyrics {
    let words: Vec<String> = found
        .into_iter()
        .flat_map(|lyrics| lyrics.lines)
        .map(|line| line.text)
        .filter(|text| !text.is_empty())
        .collect();
    let same = words.len() == timed.iter().filter(|(_, text)| !text.is_empty()).count();
    let mut words = words.into_iter();
    let lines = timed
        .into_iter()
        .map(|(at, text)| {
            let text = if same && !text.is_empty() { words.next().unwrap_or(text) } else { text };
            Line { time_ms: Some(at), text, words: Vec::new() }
        })
        .collect();
    Lyrics { synced: true, lines }
}

/// Lyrics for a track, or `None` when no source has any. Where only the lines
/// are timed, the words are timed from KuGou if it has the song.
#[tauri::command(async)]
pub fn lyrics(
    app: tauri::AppHandle,
    title: String,
    artist: String,
    album: String,
    duration_ms: i64,
) -> Result<Option<Lyrics>, String> {
    let mut found = lines(app, title.clone(), artist.clone(), album, duration_ms)?;
    if let Some(lyrics) = found.as_mut().filter(|l| l.synced && l.lines.iter().all(|line| line.words.is_empty())) {
        let starts: Vec<(i64, &str)> = lyrics.lines.iter().map(|line| (line.time_ms.unwrap_or(0), line.text.as_str())).collect();
        if let Some(timed) = crate::kugou::words(&title, &artist, duration_ms, &starts) {
            for (line, words) in lyrics.lines.iter_mut().zip(timed) {
                line.words = words;
            }
        }
    }
    Ok(found)
}

fn lines(
    app: tauri::AppHandle,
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
    // Spotify's own, for a song its web player is playing.
    if let Some(id) = crate::youtube::web_player::track_id(&title) {
        let asked = std::thread::spawn(move || tauri::async_runtime::block_on(crate::spotify::lyrics(&app, &id)));
        if let Some(lines) = asked.join().ok().flatten().filter(|lines| !lines.is_empty()) {
            return Ok(Some(Lyrics {
                synced: lines.iter().all(|(at, _)| at.is_some()),
                lines: lines.into_iter().map(|(time_ms, text)| Line { time_ms, text, words: Vec::new() }).collect(),
            }));
        }
    }
    if let Some(hit) = cache().get(&key) {
        return Ok(hit.clone());
    }
    let mut found = fetch(&key);
    // A failed request is not an answer, so it is asked again next time.
    let mut complete = true;
    // For its own songs vinyldock can also ask YouTube Music, when LRCLIB has no timings.
    if !matches!(&found, Ok(Some(lyrics)) if lyrics.synced) {
        if let Some(id) = crate::youtube::playing_id(&key.0) {
            let timed = crate::youtube::api::timed_lyrics(&id).unwrap_or_else(|_| {
                complete = false;
                Vec::new()
            });
            if !timed.is_empty() {
                found = Ok(Some(with_timings(found.ok().flatten(), timed)));
            }
        }
    }
    let found = found?;
    if !complete {
        return Ok(found);
    }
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
            ..Record::default()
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
    fn keeps_latin_words_when_the_lines_match_up() {
        let plain = to_lyrics(&record(1.0, "", "maan\n\ndekh")).unwrap();
        let timed = vec![(10, "मान".to_string()), (20, String::new()), (30, "देख".to_string())];
        let lines = super::with_timings(Some(plain), timed).lines;
        assert_eq!(lines.iter().map(|l| l.text.as_str()).collect::<Vec<_>>(), ["maan", "", "dekh"]);
        assert_eq!(lines[2].time_ms, Some(30));
    }

    #[test]
    fn falls_back_to_plain_lyrics() {
        let plain = to_lyrics(&record(1.0, "", "one\n\ntwo\n")).unwrap();
        assert!(!plain.synced && plain.lines.len() == 3);
        assert!(to_lyrics(&record(1.0, "[00:01.00]a", "a")).unwrap().synced);
        assert_eq!(to_lyrics(&record(1.0, " ", "")), None);
    }

    #[test]
    fn outvotes_an_upload_with_odd_timing() {
        let at = |s: u32| format!("[00:{s:02}]one\n[00:{:02}]two\n[00:{:02}]three", s + 3, s + 6);
        let records = [
            record(200.0, &at(10), ""),
            record(203.0, &at(16), ""),
            record(203.0, &at(16), ""),
        ];
        let all: Vec<&Record> = records.iter().collect();
        assert_eq!(choose(&all, 200).and_then(|r| r.duration), Some(203.0));
    }

    #[test]
    fn prefers_this_recording_over_uploads_that_agree() {
        let song = "[00:10.00] one\n[00:20.00] two\n[00:30.00] three\n[00:40.00] four\n[00:50.00] five";
        let records = [record(180.0, song, ""), record(189.0, song, ""), record(189.0, song, "")];
        let all: Vec<_> = records.iter().collect();
        assert_eq!(super::choose(&all, 180).unwrap().duration, Some(180.0));
    }

    #[test]
    fn chooses_by_duration_then_sync() {
        let records = [
            record(208.0, "[00:01]far", ""),
            record(200.0, "", "plain"),
            record(201.0, "[00:01]near", ""),
        ];
        let all: Vec<&Record> = records.iter().collect();
        let pick = |secs| choose(&all, secs).and_then(|r| r.duration);
        assert_eq!(pick(200), Some(201.0));
        assert_eq!(pick(205), Some(208.0));
        assert_eq!(pick(300), None);
        assert_eq!(pick(0), Some(208.0));
    }
}
