<div align="center">

# vinyldock

**A music player for Windows with synced lyrics and animated themes.**

Search and play from YouTube Music, sign in for your playlists, or copy one over from Spotify.

Built with Rust and Tauri.

</div>

![A playlist in vinyldock](docs/screenshots/app.jpg)

> **Work in progress.** vinyldock is unofficial: it is not connected to Google, YouTube or Spotify, and the way it gets music is against YouTube's terms of service and can stop working.

## Features

| | |
|---|---|
| **Player** | Home, search, albums, artists, queue, shuffle and repeat. No account or developer key needed to listen. |
| **Library** | Liked songs and your own playlists, kept on your PC. |
| **Google sign-in** | Opens in your browser and lists the music in your YouTube playlists (read-only). Needs a [one-time setup](#google-sign-in-setup). |
| **Playlists by link** | Add a public YouTube playlist, or copy a public Spotify one. |
| **Lyrics** | Synced lyrics, full screen, with optional romanization. Timings come from LRCLIB, or from YouTube Music when LRCLIB has none; failing both, they are estimated and can drift. |
| **Themes** | A classic cover-and-lyrics view and five animated ones, with sound-reactive window edges. |
| **Other music apps** | What plays in apps such as Spotify or Apple Music is shown too. Web browsers are ignored. |

Also included, but not yet tried by hand: a floating lyric pill, share cards, live wallpaper, video backdrops, a local MP3/FLAC player with effects, and effects on other apps through a virtual audio cable.

## Lyrics and themes

Press the microphone on the player bar, then pick a look along the top.

![Lyrics with the Kinetic Stardust theme](docs/screenshots/lyrics.jpg)

| Cinematic Glass | Kinetic Stardust |
|---|---|
| ![Cinematic Glass](docs/screenshots/cinema.jpg) | ![Kinetic Stardust](docs/screenshots/stardust.jpg) |
| **Constellation** | **Kinetic Stage** |
| ![Constellation](docs/screenshots/constellation.jpg) | ![Kinetic Stage](docs/screenshots/kinetic.jpg) |
| **Matte Glass** | |
| ![Matte Glass](docs/screenshots/matte.jpg) | |

## Get it

Get `vinyldock.exe` from the [latest release](https://github.com/P0ler/vinyldock/releases/latest) and run it; there is nothing to install. The file is not code-signed, so Windows SmartScreen may ask you to choose **More info**, then **Run anyway**. Google sign-in is built in, but works only for accounts its owner has allowed while the Google project is in testing.

To run from source instead:

```powershell
.\scripts\dev.ps1
```

You need:

- Windows 10 or 11 with the WebView2 runtime (included with Windows 11)
- [Rust](https://rustup.rs) with the MSVC toolchain
- Visual Studio 2022 Build Tools with the C++ workload

Run the tests with `.\scripts\dev.ps1 test`. Build output goes to `%USERPROFILE%\.cargo-target\vinyldock`.

## Copying a Spotify playlist

Press **+** in the library, choose **Add from a link** and paste a public Spotify playlist link. vinyldock reads the song names from Spotify's embed page, with no Spotify account, finds each one on YouTube Music and saves the list on your PC.

- A song can come out as another version, or not be found.
- That page gives only the first songs of a long playlist (50 in the one tried).
- It takes a link; it cannot list the playlists of a username.

## Google sign-in setup

Done once by whoever builds the app, at [Google Cloud Console](https://console.cloud.google.com):

1. Create a project and enable **YouTube Data API v3**.
2. In **Google Auth Platform**, set up the consent screen with audience **External**, and add yourself as a test user.
3. Under **Clients**, create a client of type **Desktop app** and download its JSON file from the confirmation box.
4. In vinyldock press **Sign in**, then **Choose the client file**.

While the Google project is in testing mode, only test users can sign in and it lasts 7 days. **Publish app** removes that limit but shows a warning screen until Google verifies it (100 users at most). To build the client into the app, set `VINYLDOCK_GOOGLE_CLIENT_ID` and `VINYLDOCK_GOOGLE_CLIENT_SECRET` when building. Never commit the file.

Only videos YouTube files under Music are listed, and a playlist with none is left out. Liking a song in vinyldock does not change your YouTube account.

## Shortcuts

| Anywhere | Action |
|---|---|
| Ctrl+Alt+Shift+V | Show or hide |
| Ctrl+Alt+Shift+Space | Play or pause |
| Ctrl+Alt+Shift+Left / Right | Previous or next song |
| Ctrl+Alt+Shift+L | Lyric pill |
| Ctrl+Alt+Shift+T | Next theme |

In the window: **Space** play or pause, **Left / Right** previous or next, **F** full screen, **[** and **]** move the lyrics earlier or later.

## Privacy

- Searches and the songs you play are requested from YouTube Music.
- The song title and artist go to [LRCLIB](https://lrclib.net) for lyrics and to the iTunes Search API for large cover art.
- If you sign in, your playlists are read from Google. The sign-in is stored on your PC, encrypted for your Windows account, until you sign out.
- Copying a Spotify playlist requests its public page from Spotify.
- The animated window edges listen to your PC's sound output while on screen; none of it is saved or sent.

## Documentation

| File | Contents |
|---|---|
| [PLAN.md](PLAN.md) | Stages and progress |
| [CONTEXT.md](CONTEXT.md) | Goal, decisions and constraints |
| [FLOW.md](FLOW.md) | How data moves through the app |
| [AGENTS.md](AGENTS.md) | Instructions for AI coding agents |
| [CONTRIBUTING.md](CONTRIBUTING.md) | How to contribute |
