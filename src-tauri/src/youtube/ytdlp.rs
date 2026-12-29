//! The last resort: a copy of yt-dlp the person has installed, asked only for
//! where a song's audio is. It downloads nothing.

use std::process::Command;

/// The address of the song's audio and its length, if yt-dlp can find them.
pub fn find(id: &str) -> Option<(String, u64)> {
    let mut command = Command::new("yt-dlp");
    command.args(["-f", "ba[ext=m4a]", "--no-playlist", "--no-warnings", "--print", "%(filesize)s\n%(url)s", "--"]);
    command.arg(format!("https://music.youtube.com/watch?v={id}"));
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x0800_0000); // No console window.
    }
    let output = command.output().ok().filter(|o| o.status.success())?;
    read(&String::from_utf8_lossy(&output.stdout))
}

fn read(printed: &str) -> Option<(String, u64)> {
    let mut lines = printed.lines().map(str::trim);
    let length = lines.next()?.parse().ok()?;
    let url = lines.next().filter(|url| url.starts_with("https://"))?;
    Some((url.to_string(), length))
}

#[cfg(test)]
mod tests {
    use super::read;

    #[test]
    fn reads_what_yt_dlp_prints() {
        assert_eq!(read("42\nhttps://example.com/a\n"), Some(("https://example.com/a".into(), 42)));
        assert_eq!(read("NA\nhttps://example.com/a\n"), None);
    }
}
