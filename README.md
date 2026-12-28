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

## The app

The layout follows a desktop streaming player: library on the left, home and search in the middle, the player bar along the bottom. The microphone button opens lyrics, where **Classic** shows the cover beside the words and the other choices run one of the themes. This is newer than the 0.1.0 download.

**Music comes from YouTube Music**, with nothing to set up: no developer key or extra program, and an account is optional. vinyldock asks YouTube Music's own web interface, fetches the current song and plays it with the local player's effects; only that song is kept on disk. Your liked songs and new playlists are stored on this PC. **Signing in** (offered when the app opens, and from the bottom of the library) happens in your own browser with Google, and shows your YouTube playlists through the official YouTube Data API, read-only. Only videos YouTube files under Music are listed, and a playlist with none is left out. The sign-in is kept on this PC, encrypted for your Windows account, until you sign out. It needs the [one-time Google setup](#google-sign-in-setup) below. You can also add a public playlist by pasting its link (the **+** button). This is unofficial, carries some risk to your account, against YouTube's terms of service and can stop working when YouTube changes.

Songs from other music apps are still shown through Windows media controls; web browsers are ignored, so a video in a tab does not take over the player.

## Google sign-in setup

Done once by whoever builds or runs the app, at [Google Cloud Console](https://console.cloud.google.com):

1. Create a project and enable **YouTube Data API v3**.
2. In **Google Auth Platform**, set up the consent screen with audience **External**, and add yourself as a test user.
3. Under **Clients**, create a client of type **Desktop app** and download its JSON file from the confirmation box.
4. In vinyldock press **Sign in**, then **Choose the client file**.

While the app is in Google's testing mode, sign-in lasts 7 days; **Publish app** removes that limit but shows a warning screen until Google verifies it (100 users at most). To build the client into the app, set `VINYLDOCK_GOOGLE_CLIENT_ID` and `VINYLDOCK_GOOGLE_CLIENT_SECRET` when building. Never commit the file.

## Run from source

```powershell
.\scripts\dev.ps1
```

Run the tests with `.\scripts\dev.ps1 test`. Build output goes to `%USERPROFILE%\.cargo-target\vinyldock`.

## Planned features

- Plays YouTube Music, and shows the current song from other apps, with playback controls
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
