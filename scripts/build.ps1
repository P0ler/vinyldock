# Build the Windows installer, signed for auto-update, and the latest.json that
# installed copies read. Attach both to the GitHub release.
# Needs tauri-cli (cargo install tauri-cli --version "^2" --locked); on its first
# run it downloads NSIS. Signing uses %USERPROFILE%\.tauri\vinyldock.key, which
# must stay private and backed up: without it installed copies cannot be updated.
# Build output goes outside the repository so OneDrive does not sync it.
$ErrorActionPreference = 'Stop'

$root = Split-Path $PSScriptRoot -Parent
$key = Join-Path $env:USERPROFILE '.tauri\vinyldock.key'
if (-not (Test-Path $key)) { throw "Signing key not found: $key" }

$env:CARGO_TARGET_DIR = Join-Path $env:USERPROFILE '.cargo-target\vinyldock-dist'
# Keep this PC's folder names out of the program.
$env:CARGO_ENCODED_RUSTFLAGS = "--remap-path-prefix=$env:USERPROFILE=~$([char]0x1f)--remap-path-prefix=$root=."
$env:CFLAGS = $env:AWS_LC_SYS_CFLAGS = "/d1trimfile:$env:USERPROFILE\"
$env:TAURI_SIGNING_PRIVATE_KEY = $key

# Google sign-in is built in when this PC's copy of the client file is there.
$client = Join-Path $env:APPDATA 'com.vinyldock.desktop\google_client.json'
if (Test-Path $client) {
    $google = (Get-Content $client -Raw | ConvertFrom-Json).installed
    $env:VINYLDOCK_GOOGLE_CLIENT_ID = $google.client_id
    $env:VINYLDOCK_GOOGLE_CLIENT_SECRET = $google.client_secret
}

$config = Join-Path $env:TEMP 'vinyldock-updater.json'
[IO.File]::WriteAllText($config, '{"bundle":{"createUpdaterArtifacts":true}}')
Push-Location $root
try { cargo tauri build --ci --config $config } finally { Pop-Location }
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

$version = (Get-Content (Join-Path $root 'src-tauri\tauri.conf.json') -Raw | ConvertFrom-Json).version
$bundle = Join-Path $env:CARGO_TARGET_DIR 'release\bundle\nsis'
$setup = "vinyldock_${version}_x64-setup.exe"
$latest = @{
    version   = $version
    pub_date  = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ')
    platforms = @{
        'windows-x86_64' = @{
            signature = (Get-Content (Join-Path $bundle "$setup.sig") -Raw).Trim()
            url       = "https://github.com/P0ler/vinyldock/releases/download/v$version/$setup"
        }
    }
}
[IO.File]::WriteAllText((Join-Path $bundle 'latest.json'), ($latest | ConvertTo-Json -Depth 5))
Write-Host "Installer: $(Join-Path $bundle $setup)"
Write-Host "Attach to release v$version together with: $(Join-Path $bundle 'latest.json')"
