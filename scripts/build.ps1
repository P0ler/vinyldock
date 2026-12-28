# Build the release installer. Build output goes outside the repository so OneDrive does not sync it.
# Needs tauri-cli (cargo install tauri-cli --version "^2" --locked). On its first run tauri-cli
# downloads NSIS. Without tauri-cli only the release exe is built, and the script fails.
$ErrorActionPreference = 'Stop'

$env:CARGO_TARGET_DIR = Join-Path $env:USERPROFILE '.cargo-target\vinyldock'
$root = Split-Path $PSScriptRoot -Parent
$release = Join-Path $env:CARGO_TARGET_DIR 'release'

if (cargo --list | Where-Object { $_ -match '^\s+tauri(\s|$)' }) {
    Push-Location $root
    try { cargo tauri build } finally { Pop-Location }
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    Get-ChildItem (Join-Path $release 'bundle\nsis\*-setup.exe') |
        ForEach-Object { Write-Host "Installer: $($_.FullName)" }
} else {
    cargo build --release --manifest-path (Join-Path $root 'src-tauri\Cargo.toml')
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    Write-Host "Release exe: $(Join-Path $release 'vinyldock.exe')"
    Write-Host 'No installer: tauri-cli is not installed. Run this, then run this script again:'
    Write-Host '    cargo install tauri-cli --version "^2" --locked'
    exit 1
}
