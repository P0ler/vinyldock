# Flow

This describes the intended design. None of it is built yet.

## Now playing and lyrics

```mermaid
flowchart LR
    P[Spotify / Apple Music / browser] --> M[Windows media controls]
    M --> R[Rust back end]
    R -->|track and position| U[Web front end]
    R -->|title and artist| L[LRCLIB]
    L -->|synced lyrics| R
    U --> T[Themes]
    U --> F[Floating pill]
    U -->|play, pause, skip| R
```

## Playing Spotify inside

```mermaid
flowchart LR
    A[Spotify app: pick vinyldock] --> B[Spotify servers]
    B --> C[librespot in Rust]
    C --> D[cpal output]
    C -->|song, position, cover| E[media commands]
    E --> F[page]
    F -->|play, skip, seek| E --> C
```

While vinyldock is the player, the media commands answer from it instead of from Windows. The library screen asks librespot's session for playlists (rootlist), their songs and searches (context-resolve), and starts them through the Connect device.

## YouTube Music

```mermaid
flowchart LR
    A[search box] --> B[yt-dlp]
    B --> C[results]
    C -->|pick a song| D[yt-dlp fetches m4a into cache]
    D --> E[local player and effects]
    E --> F[media commands answer from it]
```

## Audio effects

```mermaid
flowchart LR
    A[Other apps] --> C[Virtual audio cable]
    C --> D[Rust audio processing]
    F[Local files] --> D
    B[Ambient sounds] --> D
    D --> H[Headphones or speakers]
    D -->|spectrum| U[Web front end]
```

Call apps such as Discord and Zoom output straight to the headphones, so they skip the effects.
