# Flow

How data moves through the app. [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) has more detail and says what is untested.

## Now playing and lyrics

```mermaid
flowchart LR
    P[Spotify / Apple Music / other apps] --> M[Windows media controls]
    M --> R[Rust back end]
    R -->|track and position| U[Web front end]
    R -->|title and artist| L[LRCLIB]
    L -->|synced lyrics| R
    R -.->|own song, none synced| Y[YouTube Music timed lyrics]
    Y -.-> R
    U --> T[Themes]
    U --> F[Floating pill]
    U -->|play, pause, skip| R
```

On Linux and macOS (downloads in the [latest release](https://github.com/P0ler/vinyldock/releases/latest); neither has been tried by a person on a real computer) there are no Windows media controls: only vinyldock's own song is shown and controlled, and the window-edge wave takes its levels from vinyldock's player.

## YouTube Music

```mermaid
flowchart LR
    A[home, search, pages] --> B[youtube/api.rs]
    B -->|WEB_REMIX requests| C[YouTube Music]
    D[pick a song] --> E[player request, visionOS client]
    E -->|m4a in 512 KB ranges| F[cache file]
    F --> G[local player and effects]
    G --> H[now playing, lyrics, themes]
```

The queue, shuffle and repeat are in `youtube/mod.rs`. Liked songs and new playlists are in the page's local storage; Spotify likes are added to the Liked Songs list on screen, not saved there. Both sign-ins start from the account menu at the top right. Signing in to Google (`youtube/account.rs`) opens Google's page in the default browser and receives the answer on a local port. The token is stored encrypted on Windows (on Linux and macOS, unencrypted in a file only the user can read) and used only for the user's own playlists through the YouTube Data API; search and audio stay anonymous. Copying a Spotify playlist by link (`youtube/spotify.rs`) reads names from Spotify's embed page and searches YouTube Music for each. Signing in to Spotify (`spotify/`, unofficial) lists the user's playlists and Liked Songs and matches their songs the same way; nothing is played from Spotify.

## Audio effects

The path from other apps through a virtual cable is Windows only.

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
