//! Word-by-word timings from KuGou, for lyrics that only time their lines.
//! The wording and line starts stay as they were: KuGou only says how far into
//! a line each word is sung. Its interface and `krc` format are unofficial.

use crate::wordsync::Word;
use base64::Engine;
use serde::Deserialize;
use std::io::Read;
use std::time::Duration;

/// The XOR key every `krc` file is scrambled with.
const KEY: [u8; 16] = [64, 71, 97, 119, 94, 50, 116, 71, 81, 54, 49, 45, 206, 210, 110, 105];
/// Candidates further off in length are another recording.
const MAX_DRIFT_MS: i64 = 4_000;
/// A line further than this from where it should be is another chorus.
const NEAR_MS: i64 = 8_000;
const TRIED: usize = 3;

#[derive(Deserialize)]
struct Found {
    #[serde(default)]
    candidates: Vec<Candidate>,
}

#[derive(Deserialize)]
struct Candidate {
    id: String,
    accesskey: String,
    #[serde(default)]
    duration: i64,
}

#[derive(Deserialize)]
struct File {
    content: String,
}

/// Every letter KuGou times, in order, with when its word is sung.
#[derive(Default)]
pub struct Sung {
    letters: Vec<char>,
    at: Vec<i64>,
}

fn letters(text: &str) -> impl Iterator<Item = char> + '_ {
    text.chars().filter(|c| c.is_alphanumeric()).flat_map(char::to_lowercase)
}

/// Reads `[start,length]<offset,length,0>word<...>` lines.
fn parse(krc: &str) -> Sung {
    let mut sung = Sung::default();
    for line in krc.lines() {
        let Some((head, body)) = line.strip_prefix('[').and_then(|l| l.split_once(']')) else { continue };
        let Some(start) = head.split(',').next().and_then(|s| s.parse::<i64>().ok()) else { continue };
        for part in body.split('<').skip(1) {
            let Some((times, word)) = part.split_once('>') else { continue };
            let Some(offset) = times.split(',').next().and_then(|s| s.parse::<i64>().ok()) else { continue };
            for letter in letters(word) {
                sung.letters.push(letter);
                sung.at.push(start + offset);
            }
        }
    }
    sung
}

/// The words of one line starting at `start`, timed as KuGou has them, or
/// nothing when it does not have the line. `end` is where the next one starts.
fn line(sung: &Sung, text: &str, start: i64, end: i64) -> Vec<Word> {
    let wanted: Vec<char> = letters(text).collect();
    if wanted.len() < 2 {
        return Vec::new();
    }
    let Some(from) = sung
        .letters
        .windows(wanted.len())
        .enumerate()
        .filter(|(i, found)| *found == wanted && (sung.at[*i] - start).abs() <= NEAR_MS)
        .map(|(i, _)| i)
        .min_by_key(|i| (sung.at[*i] - start).abs())
    else {
        return Vec::new();
    };
    let mut used = 0;
    let mut last = start;
    text.split_whitespace()
        .map(|word| {
            let at = sung.at.get(from + used).map_or(last, |at| start + at - sung.at[from]);
            used += letters(word).count();
            last = at.min(end - 50).max(last);
            Word { time_ms: last, text: word.to_string() }
        })
        .collect()
}

/// Times the words of as many `lines` (start and text) as `krc` covers.
fn graft(sung: &Sung, lines: &[(i64, &str)]) -> Vec<Vec<Word>> {
    lines
        .iter()
        .enumerate()
        .map(|(i, (start, text))| {
            let end = lines.get(i + 1).map_or(i64::MAX, |next| next.0);
            line(sung, text, *start, end)
        })
        .collect()
}

fn read(content: &str) -> Option<String> {
    let bytes = base64::engine::general_purpose::STANDARD.decode(content).ok()?;
    let plain: Vec<u8> = bytes.get(4..)?.iter().zip(KEY.iter().cycle()).map(|(b, k)| b ^ k).collect();
    let mut text = String::new();
    flate2::read::ZlibDecoder::new(plain.as_slice()).read_to_string(&mut text).ok()?;
    Some(text)
}

/// The name without "(From ...)" and the like, and the first of the artists.
fn words_for(title: &str, artist: &str) -> String {
    let title = title.split(['(', '[']).next().unwrap_or(title).split(" - ").next().unwrap_or(title);
    let artist = artist.split([',', '&']).next().unwrap_or(artist);
    format!("{} - {}", artist.trim(), title.trim())
}

/// Word timings for each of `lines`, empty where there are none. `None` when
/// KuGou has no version matching at least half the lines.
pub fn words(title: &str, artist: &str, duration_ms: i64, lines: &[(i64, &str)]) -> Option<Vec<Vec<Word>>> {
    let agent: ureq::Agent = ureq::Agent::config_builder().timeout_global(Some(Duration::from_secs(4))).build().into();
    let found: Found = agent
        .get("https://lyrics.kugou.com/search")
        .query_pairs([("ver", "1"), ("man", "yes"), ("client", "pc"), ("keyword", &words_for(title, artist)), ("duration", &duration_ms.to_string())])
        .call()
        .ok()?
        .body_mut()
        .read_json()
        .ok()?;
    let sung_lines = lines.iter().filter(|(_, text)| letters(text).count() > 1).count();
    found
        .candidates
        .iter()
        .filter(|c| duration_ms <= 0 || (c.duration - duration_ms).abs() <= MAX_DRIFT_MS)
        .take(TRIED)
        .find_map(|candidate| {
            let file: File = agent
                .get("https://lyrics.kugou.com/download")
                .query_pairs([("ver", "1"), ("client", "pc"), ("id", &candidate.id), ("accesskey", &candidate.accesskey), ("fmt", "krc"), ("charset", "utf8")])
                .call()
                .ok()?
                .body_mut()
                .read_json()
                .ok()?;
            let timed = graft(&parse(&read(&file.content)?), lines);
            (timed.iter().filter(|words| !words.is_empty()).count() * 2 >= sung_lines.max(1)).then_some(timed)
        })
}

#[cfg(test)]
mod tests {
    use super::{graft, parse};

    const KRC: &str = "[ti:x]\n[1000,900]<0,300,0>I <300,200,0>thought <500,400,0>so\n[9000,500]<0,200,0>Oh, <200,300,0>no";

    #[test]
    fn keeps_our_line_start_and_takes_the_spacing() {
        let timed = graft(&parse(KRC), &[(2000, "I thought so"), (9500, "oh no"), (12000, "not there")]);
        let at: Vec<i64> = timed[0].iter().map(|word| word.time_ms).collect();
        assert_eq!(at, [2000, 2300, 2500]);
        assert_eq!(timed[1][1].time_ms, 9700);
        assert_eq!(timed[1][0].text, "oh");
        assert!(timed[2].is_empty());
    }

    #[test]
    fn no_word_runs_into_the_next_line() {
        let timed = graft(&parse(KRC), &[(1000, "I thought so"), (1200, "")]);
        assert!(timed[0].iter().all(|word| word.time_ms <= 1150));
    }
}
