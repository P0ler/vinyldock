//! The thread that owns the stream, the queue and the decoder.

use super::decode::Decoder;
use super::output::Handle;
use super::shared::{lock, Shared};
use std::path::PathBuf;
use std::sync::atomic::Ordering::{Acquire, Relaxed};
use std::sync::mpsc::{Receiver, RecvTimeoutError};
use std::sync::Arc;
use std::time::{Duration, Instant};

/// "Previous" restarts the current track when it is further in than this.
const RESTART_AFTER: f64 = 3.0;

pub enum Command {
    Load(Vec<PathBuf>, usize),
    Enqueue(Vec<PathBuf>),
    Remove(usize),
    Clear,
    Jump(usize),
    Next,
    Previous,
    Play,
    Pause,
    Toggle,
    Seek(f64),
    /// Open the device (for ambient sounds with nothing playing).
    Wake,
}

pub type Open = fn(Arc<Shared>) -> Result<Handle, String>;

pub struct Engine {
    shared: Arc<Shared>,
    open: Open,
    output: Option<Handle>,
    wanted_output: bool,
    retry_at: Instant,
    decoder: Option<Decoder>,
    block: Vec<[f32; 2]>,
    sent: usize,
    /// Silent frames still to add after the last block, to flush interpolation.
    tail: u32,
    decoded_all: bool,
    epoch: u64,
}

impl Engine {
    pub fn new(shared: Arc<Shared>, open: Open) -> Self {
        Engine {
            shared,
            open,
            output: None,
            wanted_output: false,
            retry_at: Instant::now(),
            decoder: None,
            block: Vec::new(),
            sent: 0,
            tail: 0,
            decoded_all: false,
            epoch: 0,
        }
    }

    pub fn run(mut self, commands: Receiver<Command>) {
        loop {
            let busy = self.shared.playing.load(Relaxed);
            let wait = Duration::from_millis(if busy { 5 } else { 50 });
            match commands.recv_timeout(wait) {
                Ok(command) => self.handle(command),
                Err(RecvTimeoutError::Timeout) => {}
                Err(RecvTimeoutError::Disconnected) => return,
            }
            self.check_output();
            self.pump();
        }
    }

    fn set_playing(&mut self, on: bool) {
        let on = on && self.decoder.is_some();
        self.shared.playing.store(on, Relaxed);
        if on {
            self.ensure_output();
        }
    }

    fn ensure_output(&mut self) {
        self.wanted_output = true;
        if self.output.is_some() {
            return;
        }
        self.retry_at = Instant::now() + Duration::from_secs(1);
        match (self.open)(self.shared.clone()) {
            Ok(handle) => self.output = Some(handle),
            Err(e) => lock(&self.shared.info).error = Some(e),
        }
    }

    /// Rebuilds a lost stream and carries on from the same place.
    fn check_output(&mut self) {
        if self.shared.device_lost.swap(false, Relaxed) {
            let position = self.position();
            self.output = None;
            self.seek(position);
        }
        if self.wanted_output && self.output.is_none() && Instant::now() >= self.retry_at {
            self.ensure_output();
        }
    }

    fn position(&self) -> f64 {
        let info = lock(&self.shared.info);
        match info.rate {
            Some(rate) if self.shared.played_epoch.load(Acquire) == info.epoch => {
                self.shared.played_frames.load(Relaxed) as f64 / rate as f64
            }
            _ => info.start_seconds,
        }
    }

    /// Flushes the ring and starts a new run at `position` frames.
    fn restart(&mut self, rate: u32, position: u64) {
        self.block.clear();
        self.sent = 0;
        self.tail = 3;
        self.decoded_all = false;
        self.epoch += 1;
        self.shared.begin_segment(self.epoch, rate, position);
        let mut info = lock(&self.shared.info);
        info.epoch = self.epoch;
        info.start_seconds = position as f64 / rate as f64;
    }

    fn unload(&mut self) {
        self.decoder = None;
        self.set_playing(false);
        self.restart(48_000, 0);
        let mut info = lock(&self.shared.info);
        info.rate = None;
        info.duration = None;
    }

    /// Loads the first playable track from `index` on. False if there is none.
    fn load(&mut self, index: usize) -> bool {
        self.load_towards(index, true)
    }

    /// Like `load`, searching forwards or backwards past files that fail.
    fn load_towards(&mut self, mut index: usize, forwards: bool) -> bool {
        let mut error = None;
        loop {
            let Some(path) = lock(&self.shared.info).queue.get(index).cloned() else {
                break;
            };
            // Opened without the lock: the file may be slow to arrive.
            match Decoder::open(&path) {
                Ok(decoder) => {
                    let (rate, duration) = (decoder.rate, decoder.duration);
                    self.decoder = Some(decoder);
                    self.restart(rate, 0);
                    let mut info = lock(&self.shared.info);
                    info.index = Some(index);
                    info.rate = Some(rate);
                    info.duration = duration;
                    info.error = error;
                    return true;
                }
                Err(e) => error = Some(e),
            }
            index = match (forwards, index.checked_sub(1)) {
                (true, _) => index + 1,
                (false, Some(before)) => before,
                (false, None) => break,
            };
        }
        // Going backwards with nothing playable keeps the current track.
        if error.is_some() && forwards {
            self.unload();
            lock(&self.shared.info).error = error;
        }
        false
    }

    fn seek(&mut self, seconds: f64) {
        let Some(decoder) = self.decoder.as_mut() else {
            return;
        };
        let rate = decoder.rate;
        match decoder.seek(seconds) {
            Ok(frame) => self.restart(rate, frame),
            Err(e) => lock(&self.shared.info).error = Some(e),
        }
    }

    fn play_from(&mut self, index: usize, play: bool) {
        if self.load(index) {
            self.set_playing(play);
        }
    }

    pub fn handle(&mut self, command: Command) {
        let (index, length) = {
            let info = lock(&self.shared.info);
            (info.index, info.queue.len())
        };
        let playing = self.shared.playing.load(Relaxed);
        match command {
            Command::Load(paths, start) => {
                lock(&self.shared.info).queue = paths;
                self.play_from(start, true);
            }
            Command::Enqueue(paths) => {
                lock(&self.shared.info).queue.extend(paths);
                if self.decoder.is_none() {
                    self.load(length);
                }
            }
            Command::Remove(i) if i < length => {
                lock(&self.shared.info).queue.remove(i);
                match index {
                    Some(now) if i < now => lock(&self.shared.info).index = Some(now - 1),
                    Some(now) if i == now => {
                        if i + 1 < length {
                            self.play_from(i, playing);
                        } else {
                            self.unload();
                            lock(&self.shared.info).index = None;
                        }
                    }
                    _ => {}
                }
            }
            Command::Remove(_) => {}
            Command::Clear => {
                self.unload();
                let mut info = lock(&self.shared.info);
                info.queue.clear();
                info.index = None;
                info.error = None;
            }
            Command::Jump(i) if i < length => self.play_from(i, true),
            Command::Jump(_) => {}
            Command::Next => {
                if let Some(now) = index.filter(|&now| now + 1 < length) {
                    self.play_from(now + 1, playing);
                }
            }
            Command::Previous => match index {
                Some(now) if now > 0 && self.position() <= RESTART_AFTER => {
                    if self.load_towards(now - 1, false) {
                        self.set_playing(playing);
                    } else {
                        self.seek(0.0);
                    }
                }
                _ => self.seek(0.0),
            },
            Command::Play | Command::Toggle if !playing => {
                if self.decoder.is_none() {
                    self.load(index.unwrap_or(0));
                }
                self.set_playing(true);
            }
            Command::Play => {}
            Command::Pause | Command::Toggle => self.set_playing(false),
            Command::Seek(seconds) => self.seek(seconds),
            Command::Wake => self.ensure_output(),
        }
    }

    /// Moves decoded audio into the ring and goes to the next track at the end.
    pub fn pump(&mut self) {
        let Some(decoder) = self.decoder.as_mut() else {
            return;
        };
        loop {
            while self.sent < self.block.len() {
                if !self.shared.push(self.block[self.sent]) {
                    return;
                }
                self.sent += 1;
            }
            if self.decoded_all {
                break;
            }
            self.sent = 0;
            if !decoder.next_block(&mut self.block) {
                if self.tail > 0 {
                    self.block.resize(self.tail as usize, [0.0; 2]);
                    self.tail = 0;
                } else {
                    self.decoded_all = true;
                }
            }
        }
        // Wait for the callback to play what is queued (tracks are not gapless).
        let drained = self.shared.played_epoch.load(Acquire) == self.epoch
            && self.shared.read.load(Acquire) == self.shared.write.load(Relaxed);
        if !drained {
            return;
        }
        let next = lock(&self.shared.info).index.map_or(0, |i| i + 1);
        if !self.load(next) {
            // End of the queue: stay on the last track, rewound and paused.
            self.set_playing(false);
            if self.decoder.is_some() {
                self.seek(0.0);
            }
        }
    }
}
