# Context

## Goal

A Windows app (now also built for Linux and macOS, with fewer features) that matches the features of [Repi](https://repi-app.pages.dev/), a paid Mac app for music visuals, lyrics and audio effects.

## Decisions

| Decision | Reason |
|---|---|
| Tauri, web front end, Rust back end | Much smaller than Electron; Rust can call Windows APIs directly |
| Own name, icon, artwork, code and text | vinyldock is a separate app and must not pass as Repi |
| LRCLIB for lyrics | Free, with synced lyrics |
| Linux and macOS builds leave out what depends on Windows | The player, lyrics and themes carry over without it |
| Virtual audio cable for system-wide effects | Avoids writing and signing a driver |

## Constraints

- The repository sits inside OneDrive, so Rust build output must go to a folder outside it.
- Do not copy Repi's assets, text or code.
- Keep processing on the device. Anything that sends data out must be listed in the README.

## Current state

Built: now playing, synced lyrics with optional romanization, floating pill, five themes, a Full screen button and F key, video backdrop, shortcuts, share cards, live wallpaper, a local MP3/FLAC player with effects, and effects on other apps through a virtual cable. Full-size covers come from the iTunes Search API, which receives the song title and artist; lyrics come from LRCLIB. Not tried by hand: playback buttons, tray menu, pill, shortcuts, sharing, wallpaper, video backdrop, player, and effects on other apps (never run on a real audio stream). The release build is tuned for size, giving an exe of about 16 MB. Installer: configured, not yet built. The app is a full player: library, home, search, playlist pages, player bar and lyrics page, laid out like a desktop streaming player. Music comes from YouTube Music through its web interface with an optional Google sign-in in the user's browser (OAuth with PKCE, read-only YouTube Data API) for the account's playlists; needs a Google Cloud OAuth client (the owner's is in testing mode and built into the released exe; other builds can choose it as a file); signing in and listing playlists confirmed with a real account. Public Spotify playlists can be copied by link (names from Spotify's embed page, matched on YouTube Music); account lists show music videos only (our own Rust client; the approach follows LastWave, no code copied); liked songs and playlists are kept locally. Spotify playback was built and then removed. Signing in to Spotify (unofficial, through librespot) lists playlists and Liked Songs, whose songs are matched on YouTube Music; confirmed with a real account. Spotify likes show in the same Liked Songs list as the local ones. Both sign-ins are in the account menu (person icon, top right). Line timings come from LRCLIB, or from YouTube Music when LRCLIB has none. Not written: headphone presets, translation. Words follow LRCLIB word timings when a song has them; otherwise their timing is estimated from the line.

Linux (x86_64): also builds as a `.deb` and an AppImage through `.github/workflows/linux.yml`, which attaches both to each published release; download them from the [latest release](https://github.com/P0ler/vinyldock/releases/latest). Not tried by a person on a real Linux desktop. There it does not read or control other apps' playback, has no live wallpaper or system-audio effects, and the window-edge wave follows only vinyldock's own player. Sign-in tokens are in a file only the user can read, not encrypted. No Google client is built in; the app asks for a client file. Building on Ubuntu needs `libwebkit2gtk-4.1-dev libappindicator3-dev librsvg2-dev libasound2-dev libssl-dev`.

macOS (Apple Silicon and Intel): also builds as a `.dmg` for each through `.github/workflows/macos.yml`, which attaches both to each published release; download them from the [latest release](https://github.com/P0ler/vinyldock/releases/latest). Not tried by a person on a real Mac. It is signed only ad hoc and not notarised, so macOS blocks it until the user allows it in System Settings > Privacy & Security. It differs from Windows in the same ways as the Linux build, and the floating lyric pill may not be transparent. Building from source needs the Xcode command line tools and Rust.
