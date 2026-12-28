# Context

## Goal

A Windows app that matches the features of [Repi](https://repi-app.pages.dev/), a paid Mac app for music visuals, lyrics and audio effects.

## Decisions

| Decision | Reason |
|---|---|
| Tauri, web front end, Rust back end | Much smaller than Electron; Rust can call Windows APIs directly |
| Own name, icon, artwork, code and text | vinyldock is a separate app and must not pass as Repi |
| LRCLIB for lyrics | Free, with synced lyrics |
| Virtual audio cable for system-wide effects | Avoids writing and signing a driver |

## Constraints

- The repository sits inside OneDrive, so Rust build output must go to a folder outside it.
- Do not copy Repi's assets, text or code.
- Keep processing on the device. Anything that sends data out must be listed in the README.

## Current state

Built: now playing, synced lyrics with optional romanization, floating pill, five themes, video backdrop, shortcuts, share cards, live wallpaper, a local MP3/FLAC player with effects, and effects on other apps through a virtual cable. Full-size covers come from the iTunes Search API, which receives the song title and artist; lyrics come from LRCLIB. Not tried by hand: playback buttons, tray menu, pill, shortcuts, sharing, wallpaper, video backdrop, player, and effects on other apps (never run on a real audio stream). Installer: configured, not yet built. vinyldock can also play Spotify itself as a Connect device (librespot, our own cpal output; not yet tried with a real account); playlists and search use the same sign-in through Spotify's internal addresses, so no developer app is needed (up to 1000 songs of each). Library, search and full-screen lyrics are full-window views. YouTube Music search and playback go through the user's own yt-dlp into the local player, with no account. Not written: headphone presets, translation. Words follow LRCLIB word timings when a song has them; otherwise their timing is estimated from the line.
