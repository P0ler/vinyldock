# vinyldock

Now-playing themes, synced lyrics and audio effects for Windows. Built with Tauri and Rust.

> **Work in progress.** No app code exists yet. The features below are planned.

## Planned features

- Shows the current song from Spotify, Apple Music or a browser, with playback controls
- Synced lyrics, a floating lyric pill and shareable lyric cards
- Visual themes (vinyl, CD, glass, pixel, rain, retro amp) and live wallpaper
- Local FLAC/MP3 player with EQ, spatial modes, speed controls and ambient sounds
- The same audio effects on other apps, through a virtual audio cable driver

See [PLAN.md](PLAN.md) for the stages and the limits.

## Requirements for development

- Windows 10 or 11
- [Rust](https://rustup.rs) with the MSVC toolchain
- Visual Studio 2022 Build Tools with the C++ workload
- [Node.js](https://nodejs.org)
- WebView2 runtime (included with Windows 11)

Run instructions will be added with the first app code.

## Privacy

Lyric lookups will send the song title and artist to [LRCLIB](https://lrclib.net).

## Documentation

| File | Contents |
|---|---|
| [PLAN.md](PLAN.md) | Stages and progress |
| [CONTEXT.md](CONTEXT.md) | Goal, decisions and constraints |
| [FLOW.md](FLOW.md) | How data moves through the app |
| [AGENTS.md](AGENTS.md) | Instructions for AI coding agents |
| [CONTRIBUTING.md](CONTRIBUTING.md) | How to contribute |
