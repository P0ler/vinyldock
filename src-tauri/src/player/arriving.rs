//! A song held in memory that can be played while it is still arriving: reading
//! past what has come waits for it. Nothing is written to disk.

use std::io::{self, Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Condvar, Mutex, MutexGuard};
use symphonia::core::io::MediaSource;

#[derive(Default)]
struct Progress {
    bytes: Vec<u8>,
    /// No more will come.
    over: bool,
}

struct Arrival {
    length: u64,
    progress: Mutex<Progress>,
    more: Condvar,
}

/// The songs held, by the name the player knows each by; the newest last.
static HELD: Mutex<Vec<(PathBuf, Arc<Arrival>)>> = Mutex::new(Vec::new());
/// The one playing and the one about to.
const KEPT: usize = 2;

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|e| e.into_inner())
}

fn find(path: &Path) -> Option<Arc<Arrival>> {
    lock(&HELD).iter().find(|(held, _)| held == path).map(|(_, arrival)| arrival.clone())
}

/// The downloading end. Dropping it before the song is whole fails its readers.
pub struct Writer(Arc<Arrival>);

impl Writer {
    pub fn new(path: &Path, length: u64) -> Self {
        let arrival = Arc::new(Arrival { length, progress: Mutex::default(), more: Condvar::new() });
        let mut held = lock(&HELD);
        held.push((path.to_path_buf(), arrival.clone()));
        let spare = held.len().saturating_sub(KEPT);
        held.drain(..spare);
        Writer(arrival)
    }

    pub fn push(&mut self, bytes: &[u8]) {
        lock(&self.0.progress).bytes.extend_from_slice(bytes);
        self.0.more.notify_all();
    }
}

impl Drop for Writer {
    fn drop(&mut self) {
        lock(&self.0.progress).over = true;
        self.0.more.notify_all();
    }
}

/// The reading end.
pub struct Growing {
    at: u64,
    arrival: Arc<Arrival>,
}

pub fn holds(path: &Path) -> bool {
    find(path).is_some()
}

/// `None` when `path` is not a song held here: it is a file like any other.
pub fn open(path: &Path) -> Option<Growing> {
    find(path).map(|arrival| Growing { at: 0, arrival })
}

impl Read for Growing {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        if self.at >= self.arrival.length || buf.is_empty() {
            return Ok(0);
        }
        let mut progress = lock(&self.arrival.progress);
        while progress.bytes.len() as u64 <= self.at {
            if progress.over {
                return Err(io::Error::other("the song stopped arriving"));
            }
            progress = self.arrival.more.wait(progress).unwrap_or_else(|e| e.into_inner());
        }
        let ready = &progress.bytes[self.at as usize..];
        let read = ready.len().min(buf.len());
        buf[..read].copy_from_slice(&ready[..read]);
        self.at += read as u64;
        Ok(read)
    }
}

impl Seek for Growing {
    fn seek(&mut self, to: SeekFrom) -> io::Result<u64> {
        let at = match to {
            SeekFrom::Start(at) => Some(at),
            SeekFrom::End(by) => self.arrival.length.checked_add_signed(by),
            SeekFrom::Current(by) => self.at.checked_add_signed(by),
        };
        self.at = at.ok_or_else(|| io::Error::from(io::ErrorKind::InvalidInput))?;
        Ok(self.at)
    }
}

impl MediaSource for Growing {
    fn is_seekable(&self) -> bool {
        true
    }

    fn byte_len(&self) -> Option<u64> {
        Some(self.arrival.length)
    }
}

#[cfg(test)]
mod tests {
    use super::{open, Writer};
    use std::io::Read;
    use std::path::Path;

    #[test]
    fn a_read_waits_for_the_song_and_fails_if_it_stops() {
        let path = Path::new("stream/test.m4a");
        let mut writer = Writer::new(path, 6);
        let mut reader = open(path).unwrap();
        let reading = std::thread::spawn(move || {
            let mut first = [0; 3];
            reader.read_exact(&mut first).unwrap();
            let mut rest = Vec::new();
            (first, reader.read_to_end(&mut rest).is_err())
        });
        writer.push(b"abc");
        std::thread::sleep(std::time::Duration::from_millis(50));
        drop(writer);
        assert_eq!(reading.join().unwrap(), (*b"abc", true));
    }
}
