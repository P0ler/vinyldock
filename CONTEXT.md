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

Built: now playing, synced lyrics, floating pill, themes including Cinematic Glass and Kinetic Stardust, shortcuts, share cards, live wallpaper, and a local MP3/FLAC player with effects. Not tried by hand: playback buttons, tray menu, pill, shortcuts, sharing, wallpaper and the player. Not connected: romanized lyrics. Not written: effects on other apps (stage 6), headphone presets, video backdrops, translation, installer. Word timing is estimated, because the lyrics source times whole lines.
