//! Levels for the wave around the window's edges. Without WASAPI loopback there
//! is no listening to the whole system, so it moves with vinyldock's own player.

use crate::dsp::spectrum::BANDS;
use crate::player::Player;
use tauri::State;

/// One level from 0 to 1 per band, bass first.
#[tauri::command]
pub fn wave_levels(player: State<'_, Player>) -> Vec<f32> {
    let levels = player.levels();
    (0..BANDS).map(|band| levels[band * levels.len() / BANDS]).collect()
}
