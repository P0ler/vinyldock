# vinyldock

Now-playing themes, synced lyrics and audio effects for Windows. Built with Tauri and Rust.

> **Work in progress.** The app shows the current song with synced lyrics, a floating lyric pill, visual themes, share cards, and a local MP3/FLAC player with effects. Live wallpaper and the local player have not been tried by hand. Effects on other apps are not built yet.

## Run it

```powershell
.\scripts\dev.ps1
```

Run the tests with `.\scripts\dev.ps1 test`. Build output goes to `%USERPROFILE%\.cargo-target\vinyldock`.

## Planned features

- Shows the current song from Spotify, Apple Music or a browser, with playback controls
- Synced lyrics, a floating lyric pill and shareable lyric cards
- Visual themes (vinyl, CD, glass, pixel, rain, retro amp) and live wallpaper
- Local FLAC/MP3 player with EQ, spatial modes, speed controls and ambient sounds
- The same audio effects on other apps, through a virtual audio cable driver

See [PLAN.md](PLAN.md) for the stages and the limits.

## Shortcuts

Ctrl+Alt+Shift with V (show or hide), Space (play/pause), Left/Right (previous/next), L (lyric pill) or T (next theme). In the window: Space, Left/Right, F (fullscreen).

Live wallpaper is switched from the tray menu. It is new and not yet tested on a real desktop.

## Requirements for development

- Windows 10 or 11
- [Rust](https://rustup.rs) with the MSVC toolchain
- Visual Studio 2022 Build Tools with the C++ workload
- WebView2 runtime (included with Windows 11)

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
