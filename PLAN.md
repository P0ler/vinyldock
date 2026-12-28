# Plan

The goal is feature parity with the Repi Mac app, on Windows.

## Stages

- [x] **1. Core:** app window, tray icon, current song, play/pause/skip (Windows media controls; playback buttons and tray menu still to be checked by hand)
- [ ] **2. Lyrics:** synced lyrics from LRCLIB, floating pill, lyric share cards (1080×1350)
- [ ] **3. Visuals:** theme styles and edge lights
- [ ] **4. Desktop:** live wallpaper, global keyboard shortcuts
- [ ] **5. Local audio:** FLAC/MP3 player, 10-band EQ, headphone presets (AutoEq), spatial modes, slowed/sped up, karaoke, mastering, limiter, FFT display, ambient mixer
- [ ] **6. All apps' audio:** the same effects through a virtual audio cable, with per-device profiles
- [ ] **7. Extras:** video backdrops, romanized and translated lyrics, playlists, installer
- [ ] **8. Spotify inside:** playback removed in favour of YouTube Music; unofficial sign-in lists playlists and plays Liked Songs through YouTube Music, confirmed with a real account
- [ ] **9. YouTube Music player:** search, home, albums, artists, playback and local library, add-by-link and browser sign-in with account playlists built; sign-in and playlist list confirmed with a real account (Google project in testing mode); liking does not sync back; Spotify playlist copy by link built
- [ ] **10. Linux:** x86_64 `.deb` and AppImage built by `.github/workflows/linux.yml`, downloadable from the [latest release](https://github.com/P0ler/vinyldock/releases/latest); not tried by a person on a real Linux desktop; no other apps' playback, live wallpaper or system-audio effects
- [ ] **11. macOS:** `.dmg` for Apple Silicon and Intel built by `.github/workflows/macos.yml`, downloadable from the [latest release](https://github.com/P0ler/vinyldock/releases/latest); not tried by a person on a real Mac; signed only ad hoc, not notarised; same features left out as on Linux, and the floating lyric pill may not be transparent

Stages 1 and 2 come first so there is something to run early.

## Known limits

| Feature | Limit on Windows | Approach |
|---|---|---|
| AirPods head tracking | No supported way known | Left out |
| Effects on other apps | Needs a virtual audio driver | User installs it; calls output straight to headphones |
| Notch | Most PCs have none | Floating pill at the top of the screen |
| Word-by-word lyrics | Free sources mostly time whole lines | Estimate word timing |
| Playlists | Private lists need a sign-in per service | Google and Spotify sign-in; public lists by link |
| Live wallpaper | Relies on undocumented desktop window behaviour | Test on each Windows version |

## Not planned

Payments and license keys.
