# Run the app. Build output goes outside the repository so OneDrive does not sync it.
# Pass "test" to run the tests instead.
param([string]$Command = 'run')

$env:CARGO_TARGET_DIR = Join-Path $env:USERPROFILE '.cargo-target\vinyldock'
cargo $Command --manifest-path (Join-Path $PSScriptRoot '..\src-tauri\Cargo.toml')
