//! Signals and measurements used by the tests.

pub const FS: f32 = 48_000.0;

/// Stereo sine with independent left and right amplitudes.
pub fn sine(freq: f32, left: f32, right: f32, frames: usize) -> Vec<f32> {
    (0..frames)
        .flat_map(|n| {
            let s = (std::f32::consts::TAU * freq * n as f32 / FS).sin();
            [s * left, s * right]
        })
        .collect()
}

/// RMS of one channel over the second half (after filters settle).
pub fn rms(buf: &[f32], channel: usize) -> f32 {
    let frames = buf.len() / 2;
    let sum: f32 = (frames / 2..frames).map(|n| buf[n * 2 + channel].powi(2)).sum();
    (sum / (frames - frames / 2) as f32).sqrt()
}

pub fn peak(buf: &[f32]) -> f32 {
    buf.iter().fold(0.0, |m, x| m.max(x.abs()))
}

/// Feeds NaN and infinity through, then checks the output stays finite.
pub fn assert_survives_garbage(p: &mut dyn super::Processor) {
    let mut bad = vec![f32::NAN, f32::INFINITY, f32::NEG_INFINITY, f32::MAX];
    bad.resize(512, 0.25);
    p.process(&mut bad);
    assert!(bad.iter().all(|x| x.is_finite()));
    let mut good = sine(440.0, 0.5, 0.5, 2048);
    p.process(&mut good);
    assert!(good.iter().all(|x| x.is_finite()));
}
