# vinyldock

Now-playing themes, synced lyrics and audio effects for Windows. Built with Tauri and Rust.

> **Work in progress.** The app shows the current song with synced lyrics, a floating lyric pill, visual themes, share cards, a local MP3/FLAC player with effects, and effects on other apps through a virtual audio cable. Live wallpaper, video backdrops, the player and the effects on other apps have not been tried by hand. To find full-size cover art, the song title and artist are sent to the iTunes Search API.

## Download

Get `vinyldock.exe` from the [latest release](https://github.com/P0ler/vinyldock/releases/latest) and run it; there is nothing to install. It needs Windows 10 or 11 with the WebView2 runtime (included with Windows 11). The file is not code-signed, so Windows SmartScreen may ask you to choose **More info**, then **Run anyway**.

## Themes

Taken from the running app.

| Cinematic Glass | Kinetic Stardust |
|---|---|
| ![Cinematic Glass](docs/screenshots/cinema.jpg) | ![Kinetic Stardust](docs/screenshots/stardust.jpg) |
| **Constellation** | **Kinetic Stage** |
| ![Constellation](docs/screenshots/constellation.jpg) | ![Kinetic Stage](docs/screenshots/kinetic.jpg) |
| **Matte Glass** | |
| ![Matte Glass](docs/screenshots/matte.jpg) | |

## Library, search and lyrics

The library button (top right) opens a full screen with your playlists and search; the microphone button opens full-screen lyrics. Both are new and not in the 0.1.0 download yet.

**Spotify.** Press **Connect Spotify** and sign in on Spotify's page once; no developer app is needed, but Spotify Premium is. Songs play inside vinyldock, which also shows up in Spotify's device list. A playlist or search shows its first 60 songs. This uses [librespot](https://github.com/librespot-org/librespot), signs in as Spotify's desktop client and reads playlists and search from Spotify's internal addresses. It is unofficial, can stop working, and carries some risk to your account. Disconnect removes the saved sign-in.

**YouTube Music.** Choose it next to the search box. It needs [yt-dlp](https://github.com/yt-dlp/yt-dlp) (`winget install yt-dlp`) and no account, so your own YouTube playlists are not there. Only the current song is kept on disk. It is unofficial and against YouTube's terms of service.

## Run from source

```powershell
.\scripts\dev.ps1
```

Run the tests with `.\scripts\dev.ps1 test`. Build output goes to `%USERPROFILE%\.cargo-target\vinyldock`.

## Planned features

- Shows the current song from Spotify, Apple Music or a browser, with playback controls
- Synced lyrics, a floating lyric pill and shareable lyric cards
- Five visual themes (Cinematic Glass, Kinetic Stardust, Constellation, Kinetic Stage, Matte Glass) and live wallpaper
- Local FLAC/MP3 player with EQ, spatial modes, speed controls and ambient sounds
- The same audio effects on other apps, through a virtual audio cable driver

See [PLAN.md](PLAN.md) for the stages and the limits.

## Shortcuts

Ctrl+Alt+Shift with V (show or hide), Space (play/pause), Left/Right (previous/next), L (lyric pill) or T (next theme). In the window: Space, Left/Right, F (fullscreen), [ and ] (show the current song's lyrics later or earlier).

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

## Sound edges

The window edges move with whatever is playing, coloured from the cover, and each theme has its own style. It listens to the default output through Windows loopback capture while the wave is on screen; nothing is saved or sent.
