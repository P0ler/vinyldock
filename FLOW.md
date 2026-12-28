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
