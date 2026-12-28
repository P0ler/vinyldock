//! Where there are no Windows media controls: other apps are not read.

use super::{Action, Track};

pub fn track() -> Result<Option<Track>, String> {
    Ok(None)
}

pub fn cover() -> Result<Option<String>, String> {
    Ok(None)
}

pub fn control(_action: Action) -> Result<bool, String> {
    Ok(false)
}

pub fn seek(_position_ms: i64) -> Result<bool, String> {
    Ok(false)
}
