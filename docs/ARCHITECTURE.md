# Architecture

vinyldock is a Tauri 2 app: a web front end in `ui/` (plain JavaScript and CSS) and a Rust back end in `src-tauri/`. The front end draws and sends commands. Rust makes the network requests, calls Windows and processes audio. The two talk through Tauri commands and events.

There are two windows: the main window and the floating lyric pill.

The diagrams below show the Windows build.

## Linux build

`.github/workflows/linux.yml` builds a `.deb` and an AppImage for x86_64 with GitHub Actions and attaches them to each published release; download them from the [latest release](https://github.com/P0ler/vinyldock/releases/latest). Nobody has tried them on a real Linux desktop.

| Part | On Linux |
|---|---|
| `media.rs` | `media_none.rs` stands in for `media_windows.rs`: other apps are not read or controlled |
| `wallpaper.rs` | Replaced by `wallpaper_none.rs`: no live wallpaper |
| `wave.rs` | Replaced by `wave_player.rs`: levels from vinyldock's own player only |
| `system_audio/` | Effects on other apps are Windows only |
| Sign-in tokens | In a file only the user can read, not encrypted |
| Google client | Not built in; the app asks for a client file |

Building on Ubuntu needs `libwebkit2gtk-4.1-dev libappindicator3-dev librsvg2-dev libasound2-dev libssl-dev`.

## macOS build

`.github/workflows/macos.yml` builds a `.dmg` for Apple Silicon and one for Intel with GitHub Actions and attaches them to each published release; download them from the [latest release](https://github.com/P0ler/vinyldock/releases/latest). Nobody has tried them on a real Mac. The app is signed only ad hoc and not notarised, so macOS blocks it until the user allows it in System Settings > Privacy & Security.

The same parts stand in or are left out as in the [Linux build](#linux-build). The floating lyric pill may not be transparent. Building from source needs the Xcode command line tools and Rust.

## Modules

```mermaid
flowchart TB
    subgraph UI["ui/ (web front end)"]
        APP["app.js: library, pages, player bar"]
        LYR["lyrics.js, lyricspage.js, romanize.js"]
        THM["themes.js and the scene files"]
        STU["studio.js, system-audio.js"]
    end
    subgraph RS["src-tauri/src/ (Rust)"]
        YT["youtube/: search, audio, queue, Google account, link import"]
        SP["spotify/: sign-in and library"]
        LY["lyrics.rs, wordsync.rs, artwork.rs"]
        MD["media.rs: Windows media controls"]
        PL["player/: decode and output"]
        SA["system_audio/: virtual cable"]
        DSP["dsp/: effects"]
        DESK["wallpaper.rs, wave.rs, shortcuts.rs, main.rs"]
    end
    APP --> YT
    APP --> SP
    APP --> MD
    LYR --> LY
    THM --> DESK
    STU --> PL
    STU --> SA
    SP -->|"find each song"| YT
    YT --> PL
    PL --> DSP
    SA --> DSP
```

## Current song

The page asks `now_playing`. vinyldock's own song wins; otherwise Windows media controls are asked, and web browsers are left out. The queue also moves on from here: when a YouTube song has ended, this call starts the next one.

```mermaid
flowchart LR
    Q["now_playing"] --> O{"Playing our own song?"}
    O -->|"yes"| Y["youtube/mod.rs"]
    O -->|"no"| W["Windows media controls"]
    Y --> P["Page: themes, lyrics, pill"]
    W --> P
```

## YouTube Music

Search, home, album, artist and playlist pages use YouTube Music's own web interface, without an account (`youtube/api.rs`). Audio is fetched in 512 KB ranges into a cache folder that keeps only the current song, then played by the local player, so it gets the same effects.

```mermaid
sequenceDiagram
    participant UI as Front end
    participant M as youtube/mod.rs
    participant API as youtube/api.rs
    participant P as Local player
    UI->>M: youtube_play with queue and index
    M->>API: audio for one video id
    API-->>M: m4a bytes
    M->>M: Write to the cache folder
    M->>P: player_load
    P->>P: Decode, effects, output
```

## Lyrics

```mermaid
flowchart TD
    A["lyrics command"] --> B{"In the memory cache?"}
    B -->|"yes"| Z["Return"]
    B -->|"no"| C["LRCLIB: exact match, then search"]
    C --> D{"Synced lyrics found?"}
    D -->|"yes"| Z
    D -->|"no, and it is our own song"| E["YouTube Music timed lyrics"]
    D -->|"no, other app"| Z
    E --> Z
```

Word timings come from LRCLIB when a record has them; otherwise the page estimates them from the line. Lines with no timing at all are estimated too, and can drift. Romanization happens in the page (`romanize.js`) and sends nothing anywhere.

The lyrics page (`lyricspage.js`) has a Romanize chip and a Full screen button (also the F key). Esc leaves full screen first; a second press closes the lyrics.

## Sign-in

Both sign-ins open in the user's browser, use OAuth with PKCE and receive the answer on `127.0.0.1`. vinyldock never sees the password.

- **Google** (`youtube/account.rs`): read-only access to the YouTube Data API, with an OAuth client that is built in or chosen as a file.
- **Spotify** (`spotify/`): unofficial. It signs in as Spotify's desktop client, using internal interfaces through librespot, and only reads names.

Both are started from the account menu (person icon, top right). The page shows Spotify likes in the same Liked Songs list as your own, after them and without repeats; they are looked up when the list is first opened or played, and are not copied into local storage.

```mermaid
sequenceDiagram
    actor U as You
    participant App as vinyldock
    participant B as Browser
    participant S as Spotify
    participant Y as YouTube Music
    U->>App: Sign in to Spotify
    App->>B: Open Spotify's sign-in page
    U->>B: Sign in
    B->>App: Code, on 127.0.0.1 port 8898
    App->>S: Exchange the code, connect
    App->>S: Read the library
    U->>App: Open a playlist
    App->>S: Read its songs
    App->>Y: Search for songs not yet matched
    Y-->>App: Matches
    App->>App: Save the matches
```

## Audio effects

```mermaid
flowchart LR
    F["Local files and YouTube audio"] --> R["player/ render"]
    A["Other apps"] --> C["Virtual audio cable"]
    C --> S["system_audio/ render"]
    R --> D["dsp/: EQ, vocal, spatial, reverb, limiter and more"]
    S --> D
    D --> H["Headphones or speakers"]
```

The audio callbacks do not allocate or wait for a lock. Effects on other apps have never been run on a real audio stream.

## Stored data

| What | Where | Protection |
|---|---|---|
| Liked Songs, playlists, settings | The web view's local storage | None |
| Video backdrop | The web view's IndexedDB | None |
| Google sign-in and chosen client file | The app's config folder | The sign-in token is encrypted with Windows data protection; on Linux and macOS it is not encrypted, only readable by the user alone |
| Spotify sign-in and matched songs | `spotify` in the app's data folder | The sign-in is encrypted on Windows, and on Linux and macOS not encrypted, only readable by the user alone; matches are plain JSON |
| Current song's audio | `youtube` in the app's cache folder | None |

## Release build

The release profile in `src-tauri/Cargo.toml` uses link-time optimization, one codegen unit, stripped symbols and `opt-level = "s"`, with `opt-level = 3` for vinyldock itself and the audio decoding crates. The exe is about 16 MB.
