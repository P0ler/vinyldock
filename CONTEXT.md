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

Stage 1 is built: the app shows the current song, cover art and position. The playback buttons and tray menu have not been checked by hand.
