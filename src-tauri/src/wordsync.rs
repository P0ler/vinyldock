//! Word timings from LRCLIB's "lyricsfile" (YAML), for records that have them.

use serde::{Deserialize, Serialize};

/// A gap this long after a line is kept as a pause, so its words clear.
const PAUSE_MS: i64 = 3_000;

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Word {
    pub time_ms: i64,
    pub text: String,
}

#[derive(Debug, PartialEq)]
pub struct TimedLine {
    pub time_ms: i64,
    pub text: String,
    pub words: Vec<Word>,
}

#[derive(Deserialize)]
struct File {
    lines: Vec<RawLine>,
}

#[derive(Deserialize)]
struct RawLine {
    #[serde(default)]
    text: String,
    start_ms: i64,
    end_ms: Option<i64>,
    #[serde(default)]
    words: Vec<RawWord>,
}

#[derive(Deserialize)]
struct RawWord {
    text: String,
    start_ms: i64,
}

/// Joins syllables such as "Cin", "na", "mon": a part continues the word before
/// it when no space separates them and both are Latin letters.
fn join(parts: Vec<RawWord>) -> Vec<Word> {
    let mut words: Vec<Word> = Vec::new();
    let mut open = false; // The last part ended inside a word.
    let latin = |c: Option<char>| c.is_some_and(|c| c.is_ascii_alphabetic() || c == '\'');
    for part in parts {
        let text = part.text.trim();
        if text.is_empty() {
            open = false;
            continue;
        }
        match words.last_mut() {
            Some(word)
                if open
                    && !part.text.starts_with(char::is_whitespace)
                    && latin(word.text.chars().last())
                    && latin(text.chars().next()) =>
            {
                word.text.push_str(text);
            }
            _ => words.push(Word { time_ms: part.start_ms.max(0), text: text.into() }),
        }
        open = !part.text.ends_with(char::is_whitespace);
    }
    words
}

/// Lines in playing order, or `None` when the file is unreadable or has no words.
pub fn parse(yaml: &str) -> Option<Vec<TimedLine>> {
    let mut file: File = serde_yaml_ng::from_str(yaml).ok()?;
    file.lines.sort_by_key(|line| line.start_ms);
    let starts: Vec<i64> = file.lines.iter().map(|line| line.start_ms).collect();
    let mut lines = Vec::new();
    for (i, raw) in file.lines.into_iter().enumerate() {
        let words = join(raw.words);
        lines.push(TimedLine {
            time_ms: raw.start_ms.max(0),
            text: raw.text.trim().to_string(),
            words,
        });
        if let Some(end) = raw.end_ms {
            if starts.get(i + 1).is_some_and(|next| next - end > PAUSE_MS) {
                lines.push(TimedLine { time_ms: end, text: String::new(), words: Vec::new() });
            }
        }
    }
    lines.iter().any(|line| !line.words.is_empty()).then_some(lines)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_words_joins_syllables_and_keeps_pauses() {
        let yaml = "version: '1.0'
lines:
- text: Cinnamon in
  start_ms: 100
  end_ms: 900
  words:
  - text: Cinna
    start_ms: 100
  - text: 'mon '
    start_ms: 300
  - text: in
    start_ms: 600
- text: me
  start_ms: 9000
";
        let lines = parse(yaml).unwrap();
        let words: Vec<_> = lines[0].words.iter().map(|w| (w.time_ms, w.text.as_str())).collect();
        assert_eq!(words, [(100, "Cinnamon"), (600, "in")]);
        assert_eq!((lines[1].time_ms, lines[1].text.as_str()), (900, ""));
        assert_eq!(lines.len(), 3);
        assert_eq!(parse("lines:\n- text: a\n  start_ms: 1\n"), None);
        assert_eq!(parse("not: [valid"), None);
    }
}
