<div align="center">

# vinyldock

**A music player for Windows, with Linux and macOS builds, with synced lyrics and animated themes.**

Search and play from YouTube Music, sign in for your playlists, or bring them over from Spotify.
Built with Rust and Tauri.

[![Latest release](https://img.shields.io/github/v/release/P0ler/vinyldock)](https://github.com/P0ler/vinyldock/releases/latest)
![Platform: Windows 10 and 11, Linux x86_64, macOS](https://img.shields.io/badge/platform-Windows%2010%20%7C%2011%20%7C%20Linux%20x86__64%20%7C%20macOS-0078D4)
![Built with Rust](https://img.shields.io/badge/built%20with-Rust-b7410e)
![Built with Tauri 2](https://img.shields.io/badge/built%20with-Tauri%202-24C8DB)
[![MIT license](https://img.shields.io/badge/license-MIT-blue)](LICENSE)
[![PRs welcome](https://img.shields.io/badge/PRs-welcome-brightgreen)](#contributors-wanted)

[Download](https://github.com/P0ler/vinyldock/releases/latest) ·
[Report a bug](https://github.com/P0ler/vinyldock/issues/new/choose) ·
[Contribute](#contributors-wanted)

![Lyrics moving in the Constellation theme](docs/screenshots/demo.gif)

![A playlist in vinyldock](docs/screenshots/app.jpg)

</div>

> [!IMPORTANT]
> **Work in progress.** vinyldock is unofficial: it is not connected to Google, YouTube or Spotify. The way it gets music is against YouTube's terms of service and can stop working.

## Download

| Your computer | File in the [latest release](https://github.com/P0ler/vinyldock/releases/latest) | First run |
|---|---|---|
| Windows 10 or 11 | `vinyldock_1.0.0_x64-setup.exe` (installs, updates itself) or `vinyldock.exe` | Choose **More info**, then **Run anyway** |
| Linux x86_64 | `.deb` or `.AppImage` | See [Linux](#linux) |
| Mac, Apple Silicon | `.dmg` ending in `aarch64` | Blocked until allowed: see [macOS](#macos) |
| Mac, Intel | `.dmg` ending in `x64` | Blocked until allowed: see [macOS](#macos) |

Windows is the main version. The Linux and macOS builds have fewer features and nobody has tried them on a real computer yet.

## Contents

- [Download](#download)
- [Features](#features)
- [Screenshots](#screenshots)
- [Quick start](#quick-start)
- [Linux](#linux)
- [macOS](#macos)
- [Spotify playlists](#spotify-playlists)
- [Google sign-in setup](#google-sign-in-setup)
- [Shortcuts](#shortcuts)
- [How it works](#how-it-works)
- [Roadmap](#roadmap)
- [Contributors wanted](#contributors-wanted)
- [FAQ](#faq)
- [Privacy](#privacy)

## Features

| Feature | What it does | State |
|---|---|---|
| **Player** | Home, search, albums, artists, queue, shuffle and repeat, from YouTube Music. Once you sign in to Spotify inside the app (account menu), songs play through Spotify's web player behind vinyldock's own screens, with Spotify's lyrics if your library sign-in is done; that sound skips the effects. Otherwise, or when Spotify cannot, they stream from YouTube Music into memory and are not saved, and an installed [yt-dlp](https://github.com/yt-dlp/yt-dlp) is the last resort. No account or developer key needed to listen. | Built |
| **Library** | Liked Songs and your own playlists, kept on your PC. Spotify likes show in the same Liked Songs list. | Built |
| **Google sign-in** | Lists the music in your YouTube playlists (read-only), from the account button at the top right. Needs a [one-time setup](#google-sign-in-setup). | Built; sign-in and playlist list tried with a real account |
| **Playlists by link** | Add a public YouTube playlist, or copy a public Spotify one. | Built |
| **Spotify sign-in** | Lists your Spotify playlists and Liked Songs, played through YouTube Music. | Built, unofficial; playlist list and Liked Songs playback tried with a real account |
| **Lyrics** | Synced lyrics on their own page, with **Romanize** and **Full screen** buttons. | Built |
| **Themes** | A classic cover-and-lyrics view and six animated ones, with sound-reactive window edges. | Built |
| **Other music apps** | Shows what plays in apps such as Spotify or Apple Music. Web browsers are ignored. | Built |
| **Lyric pill and share cards** | A floating lyric line, and a 1080×1350 picture of the current line. | Built, not tried by hand |
| **Desktop** | Live wallpaper, video backdrop, global shortcuts, tray icon. | Built, not tried by hand |
| **Local player** | MP3 and FLAC with a 10-band equalizer, speed, vocal reduction, spatial modes, reverb and ambient sounds. | Built, not tried by hand |
| **Effects on other apps** | Effects through a virtual audio cable that you install yourself. | Built, never run on a real audio stream |
| **Installer** | NSIS setup program for Windows that updates itself from new releases. | Built |
| **Headphone presets, translated lyrics** | | Planned, not written |

## Screenshots

Press the microphone on the player bar, then pick a look along the top.

![Lyrics with the Kinetic Stardust theme](docs/screenshots/lyrics.jpg)

| Cinematic Glass | Kinetic Stardust |
|---|---|
| ![Cinematic Glass](docs/screenshots/cinema.jpg) | ![Kinetic Stardust](docs/screenshots/stardust.jpg) |
| **Constellation** | **Kinetic Stage** |
| ![Constellation](docs/screenshots/constellation.jpg) | ![Kinetic Stage](docs/screenshots/kinetic.jpg) |

## Resource use

Measured on version 0.3.0, over 30 seconds each, on one laptop (Ryzen 9 8940HX, 32 threads; RTX 5060 Laptop GPU; 1707×1067 screen at 150% scaling). CPU is the share of the whole processor. Memory and CPU include the WebView2 processes the app starts.

| State | CPU | Memory | GPU (3D) |
|---|---|---|---|
| Home page, nothing playing | 3.6% | 197 MB | 10% |
| Constellation theme, 1200×780 window | 3.8% | 208 MB | 22% |
| Constellation theme, full screen | 3.0% | 230 MB | 53% |

Since 0.3.1 the window edge rests when there is no sound, and the idle home page takes 0.6% CPU and 139 MB.

GPU percentages move with the card's clock speed, so read them as a rough guide. Other PCs will differ.

## Quick start

These steps are for Windows; for the other builds see [Linux](#linux) and [macOS](#macos).

### Run the release

1. Download `vinyldock.exe` (about 16 MB) from the [latest release](https://github.com/P0ler/vinyldock/releases/latest).
2. Run it; there is nothing to install.
3. The file is not code-signed, so Windows SmartScreen may ask you to choose **More info**, then **Run anyway**.

Or take `vinyldock_1.0.0_x64-setup.exe` from the same page: it installs vinyldock for your user, adds it to the Start menu and keeps it up to date. A new version downloads when the app starts and installs if no music is playing. The single `vinyldock.exe` does not update itself.

Google sign-in is built into the release, but works only for accounts its owner has allowed while the Google project is in testing.

### Run from source

You need:

- Windows 10 or 11 with the WebView2 runtime (included with Windows 11)
- [Rust](https://rustup.rs) with the MSVC toolchain
- Visual Studio 2022 Build Tools with the C++ workload

```powershell
git clone https://github.com/P0ler/vinyldock.git
cd vinyldock
.\scripts\dev.ps1         # run the app
.\scripts\dev.ps1 test    # run the tests
```

Build output goes to `%USERPROFILE%\.cargo-target\vinyldock`.

## Linux

vinyldock also builds for Linux (x86_64), as a `.deb` package and an AppImage. **The Linux build has not been tried by a person on a real Linux desktop.** The features above are described for Windows.

Download the `.deb` or the `.AppImage` from the [latest release](https://github.com/P0ler/vinyldock/releases/latest). The [`linux.yml` workflow](.github/workflows/linux.yml) builds both with GitHub Actions and attaches them when a release is published.

What differs on Linux:

| Area | On Linux |
|---|---|
| Other music apps | Their playback is not read or controlled (on Windows this uses Windows media controls) |
| Live wallpaper | Not available |
| Window-edge wave | Follows only vinyldock's own player |
| Effects on other apps | Not available; Windows only |
| Saved sign-ins | Kept in a file only your user can read, **not encrypted** (Windows encrypts them with DPAPI) |
| Google sign-in | No client is built in; the app asks for a [client file](#google-sign-in-setup) |

To build from source on Ubuntu, install [Rust](https://rustup.rs) and these packages:

```bash
sudo apt install libwebkit2gtk-4.1-dev libappindicator3-dev librsvg2-dev libasound2-dev libssl-dev
git clone https://github.com/P0ler/vinyldock.git
cd vinyldock/src-tauri
CARGO_TARGET_DIR="$HOME/.cargo-target/vinyldock" cargo run --release
```

## macOS

vinyldock also builds for macOS, as a `.dmg` for Apple Silicon and another for Intel. **The macOS build has not been tried by a person on a real Mac.** The features above are described for Windows.

Download the `.dmg` from the [latest release](https://github.com/P0ler/vinyldock/releases/latest): the one ending in `aarch64` for Apple Silicon, or `x64` for Intel. The [`macos.yml` workflow](.github/workflows/macos.yml) builds both with GitHub Actions and attaches them when a release is published.

The app is signed only ad hoc and is not notarised, so macOS will block it. To allow it, try to open it once, then go to **System Settings > Privacy & Security** and choose to open it anyway.

What differs on macOS:

| Area | On macOS |
|---|---|
| Other music apps | Their playback is not read or controlled |
| Live wallpaper | Not available |
| Window-edge wave | Follows only vinyldock's own player |
| Effects on other apps | Not available; Windows only |
| Saved sign-ins | Kept in a file only your user can read, **not encrypted** |
| Google sign-in | No client is built in; the app asks for a [client file](#google-sign-in-setup) |
| Floating lyric pill | May not be transparent |

To build from source, install the Xcode command line tools and [Rust](https://rustup.rs):

```bash
xcode-select --install
git clone https://github.com/P0ler/vinyldock.git
cd vinyldock/src-tauri
CARGO_TARGET_DIR="$HOME/.cargo-target/vinyldock" cargo run --release
```

## Spotify playlists

Once you set up the web player, songs play from Spotify first. vinyldock reads names, then looks each song up on YouTube Music, so a song can come out as another version or not be found.

### Sign in

Press the account button (the person icon, top right), choose **Sign in to Spotify** and finish in your browser. Your playlists are listed and your Spotify likes join **Liked Songs**, after your own; a list is matched when you first open it, which can take minutes for a long one, and the matches are kept on your PC.

This is unofficial. It signs in as Spotify's desktop client, as other third-party players do, using internal interfaces that can change without notice and that Spotify's terms may not allow. It only reads your library, so a song liked on Spotify has to be removed there.

### Copy a public playlist by link

Press **+** in the library, choose **Add from a link** and paste a public Spotify playlist link. No Spotify account is needed; the names come from Spotify's embed page, which gives only the first songs of a long playlist (50 in the one tried).

## Google sign-in setup

Done once by whoever builds the app, at [Google Cloud Console](https://console.cloud.google.com):

1. Create a project and enable **YouTube Data API v3**.
2. In **Google Auth Platform**, set up the consent screen with audience **External**, and add yourself as a test user.
3. Under **Clients**, create a client of type **Desktop app** and download its JSON file from the confirmation box.
4. In vinyldock press the account button (top right), choose **Sign in to Google**, then **Choose the client file**.

While the Google project is in testing mode, only test users can sign in, and a sign-in lasts 7 days. **Publish app** removes that limit but shows a warning screen until Google verifies it (100 users at most). To build the client into the app, set `VINYLDOCK_GOOGLE_CLIENT_ID` and `VINYLDOCK_GOOGLE_CLIENT_SECRET` when building. Never commit the file.

Only videos YouTube files under Music are listed, and a playlist with none is left out. Liking a song in vinyldock does not change your YouTube account.

## Shortcuts

| Anywhere | Action |
|---|---|
| Ctrl+Alt+Shift+V | Show or hide |
| Ctrl+Alt+Shift+Space | Play or pause |
| Ctrl+Alt+Shift+Left / Right | Previous or next song |
| Ctrl+Alt+Shift+L | Lyric pill |
| Ctrl+Alt+Shift+T | Next theme |

In the window: **Space** play or pause, **Left / Right** previous or next, **F** full screen, **Esc** leave full screen (on the lyrics page, a second press closes the lyrics), **[** and **]** move the lyrics earlier or later.

## How it works

The web front end only draws and sends commands. Rust does the network requests, Windows APIs and audio processing.

```mermaid
flowchart LR
    UI["Web front end (ui/)"] <-->|"Tauri commands and events"| Core["Rust back end (src-tauri/)"]
    Core --> YT["YouTube Music"]
    Core --> LY["LRCLIB and iTunes Search"]
    Core --> AC["Google and Spotify sign-in"]
    Core <--> WIN["Windows media controls"]
    YT -->|"one song's audio"| PL["Local player"]
    PL --> DSP["Effects (dsp/)"]
    CABLE["Virtual audio cable"] --> DSP
    DSP --> OUT["Headphones or speakers"]
```

Playing a song:

```mermaid
sequenceDiagram
    actor You
    participant UI as Front end
    participant R as Rust
    participant YT as YouTube Music
    participant L as LRCLIB
    You->>UI: Pick a song
    UI->>R: youtube_play
    R->>YT: Player request, then audio in 512 KB ranges
    YT-->>R: m4a audio
    R->>R: Decode, apply effects, play
    UI->>R: lyrics
    R->>L: Title, artist, album, length
    L-->>R: Lyrics, if it has them
    opt No synced lyrics from LRCLIB
        R->>YT: Ask for timed lyrics
        YT-->>R: Line timings, if it has them
    end
    R-->>UI: Lines to show
```

### Code breakdown

Lines in the source files, including comments, blank lines and tests, counted on 29 December 2026 (about 18,100 in all).

```mermaid
pie showData title Lines of code by area
    "Front end JavaScript" : 7373
    "Audio effects (Rust)" : 1994
    "Effects on other apps (Rust)" : 1721
    "Local player (Rust)" : 1659
    "App, lyrics and Windows (Rust)" : 1739
    "Front end CSS and HTML" : 1646
    "YouTube Music (Rust)" : 1331
    "Spotify sign-in (Rust)" : 637
```

## Roadmap

A stage is ticked only when it is finished.

| Stage | State |
|---|---|
| 1. Core: window, tray, current song, controls | Done; playback buttons and tray menu still to be checked by hand |
| 2. Lyrics: synced lyrics, pill, share cards | In progress |
| 3. Visuals: themes and edge lights | In progress |
| 4. Desktop: live wallpaper, global shortcuts | In progress |
| 5. Local audio and effects | In progress; headphone presets not written |
| 6. Effects on all apps | In progress; not run on a real stream |
| 7. Extras: video backdrops, romanized and translated lyrics, installer | In progress; translation not written |
| 8. Spotify playback inside the app | Removed in favour of YouTube Music |
| 9. YouTube Music player | In progress |

Not planned: payments and license keys. AirPods head tracking is left out, as no supported way to do it on Windows is known.

## Contributors wanted

vinyldock has a lot of code that nobody has tried by hand yet, so you can help a great deal without writing any Rust.

| Task | Skills | Where to look |
|---|---|---|
| Try the tray menu, playback buttons, lyric pill, shortcuts, share cards, wallpaper or video backdrop, and report what breaks | A Windows PC | [Hand-test report](https://github.com/P0ler/vinyldock/issues/new/choose) |
| Run effects on other apps with a real virtual cable | Windows, headphones | `src-tauri/src/system_audio/` |
| Try the Spotify sign-in with your own account and report wrong or missing matches | A Spotify account | `src-tauri/src/spotify/` |
| Check the installer installs, updates and uninstalls cleanly | A Windows PC | `scripts/build.ps1` |
| Romanize Chinese characters and kanji, which are left unchanged today | JavaScript | `ui/romanize.js` |
| Add headphone presets from AutoEq (record its license) | Rust, JavaScript | `src-tauri/src/dsp/eq.rs` |
| Add translated lyrics (discuss first: text would leave the device) | Rust, JavaScript | `src-tauri/src/lyrics.rs` |
| Test the live wallpaper on different Windows versions | Windows | `src-tauri/src/wallpaper.rs` |
| Add a GitHub Actions workflow that runs the tests on Windows | GitHub Actions | `scripts/dev.ps1` |

To contribute, open a pull request against `main`, with one topic per change, and be kind to each other.

## FAQ

**Do I need a YouTube Premium or Spotify account?**
No account is needed to search and play. Signing in only adds your playlists.

**Does it play audio from Spotify?**
No. Only names are read from Spotify; audio in the player comes from YouTube Music or your own files, except when you have set up Spotify's web player, which then plays first.

**Why does Windows warn me about the file?**
It is not code-signed.

**Why are the lyrics out of time?**
Timings come from LRCLIB, or from YouTube Music when LRCLIB has none. Failing both they are estimated and can drift. Press **[** or **]** to move them.

**Music stopped loading. Why?**
vinyldock uses YouTube Music's unofficial web interface, which can change at any time. Please [open an issue](https://github.com/P0ler/vinyldock/issues/new/choose).

**Where did the window go when I closed it?**
It stays in the tray. Use **Quit** in the tray menu to exit.

**Does it run on macOS or Linux?**
There are [Linux](#linux) and [macOS](#macos) builds with fewer features, which nobody has tried on a real Linux desktop or a real Mac yet.

## Privacy

vinyldock has no server of its own and no analytics code. It does send data to other services:

- Searches, browsing and the songs you play are requested from YouTube Music, and cover pictures are loaded from Google's image servers. If you sign in to Spotify, your playlists' covers are loaded from Spotify's image servers.
- The title, artist, album and length of the current song, including one playing in another app, go to [LRCLIB](https://lrclib.net) for lyrics. The iTunes Search API receives the title and artist for large cover art.
- If you sign in to Google, your playlists are read from Google. The sign-in is stored on your PC until you sign out: encrypted for your Windows account on Windows, and on Linux and macOS in a file only your user can read, not encrypted.
- If you sign in to Spotify, your playlist names and songs are read from Spotify. The sign-in is stored the same way. The list of matched songs and the addresses of playlist covers are kept unencrypted. Signing out deletes all of these.
- Copying a Spotify playlist by link requests its public page from Spotify.
- On Windows, the animated window edges listen to your PC's sound output while on screen; none of it is saved or sent. On Linux and macOS they follow only vinyldock's own player.

To report a security problem, open an issue that asks for a private contact, without any details.

## License

[MIT](LICENSE). By contributing, you agree that your contribution is released under the same license.
