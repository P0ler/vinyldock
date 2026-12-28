const { invoke } = window.__TAURI__.core;
const $ = (id) => document.getElementById(id);

const buttons = ["previous", "toggle", "next"].map($);
let trackKey = "";
let hires = false; // The full-size cover has replaced the thumbnail.
let artworkTries = 0;

function clock(ms) {
  const seconds = Math.floor(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

function sourceName(app) {
  const known = [
    ["spotify", "Spotify"],
    ["applemusic", "Apple Music"],
    ["chrome", "Chrome"],
    ["msedge", "Edge"],
    ["firefox", "Firefox"],
  ];
  const match = known.find(([part]) => app.toLowerCase().includes(part));
  return match ? match[1] : app.replace(/\.exe$/i, "");
}

// The song bar: click or drag it, or use the arrow keys, to move in the song.
const seekBar = document.querySelector(".timeline .bar");
let durationMs = 0;
let positionMs = 0;
let scrubbing = null; // Where the pointer is, 0 to 1, while dragging.

for (const [name, value] of [["role", "slider"], ["tabindex", "0"], ["aria-label", "Position in song"],
  ["aria-valuemin", "0"], ["aria-valuemax", "100"]]) {
  seekBar.setAttribute(name, value);
}

async function seekTo(ms) {
  if (!durationMs) return;
  positionMs = Math.min(Math.max(ms, 0), durationMs);
  $("fill").style.width = `${(positionMs / durationMs) * 100}%`;
  await invoke("seek", { positionMs: Math.round(positionMs) }).catch(() => false);
  // Players take a moment to report the new place.
  setTimeout(refresh, 300);
}

function drag(event) {
  const box = seekBar.getBoundingClientRect();
  scrubbing = Math.min(Math.max((event.clientX - box.left) / box.width, 0), 1);
  $("fill").style.width = `${scrubbing * 100}%`;
}

seekBar.addEventListener("pointerdown", (event) => {
  if (event.button !== 0 || !durationMs) return;
  seekBar.setPointerCapture(event.pointerId);
  drag(event);
});
seekBar.addEventListener("pointermove", (event) => scrubbing !== null && drag(event));
seekBar.addEventListener("pointerup", () => {
  if (scrubbing === null) return;
  const target = scrubbing * durationMs;
  scrubbing = null;
  seekTo(target);
});
seekBar.addEventListener("pointercancel", () => (scrubbing = null));
seekBar.addEventListener("keydown", (event) => {
  const step = { ArrowLeft: -5000, ArrowRight: 5000 }[event.key];
  if (!step) return;
  event.preventDefault();
  event.stopPropagation();
  seekTo(positionMs + step);
});

function render(track) {
  window.dispatchEvent(new CustomEvent("vinyldock:track", { detail: track }));
  $("title").textContent = track?.title || "Nothing playing";
  $("artist").textContent = track
    ? track.artist
    : "Play a song in Spotify, Apple Music or a browser.";
  $("source").textContent = track ? sourceName(track.app) : "";
  durationMs = track?.durationMs ?? 0;
  positionMs = track?.positionMs ?? 0;
  $("position").textContent = clock(track?.positionMs ?? 0);
  $("duration").textContent = clock(track?.durationMs ?? 0);
  const done = track?.durationMs ? track.positionMs / track.durationMs : 0;
  if (scrubbing === null) $("fill").style.width = `${done * 100}%`;
  seekBar.setAttribute("aria-valuenow", String(Math.round(done * 100)));
  seekBar.setAttribute("aria-valuetext", clock(positionMs));
  $("record").classList.toggle("playing", Boolean(track?.playing));
  $("toggle").textContent = track?.playing ? "⏸" : "▶";
  buttons.forEach((button) => (button.disabled = !track));
}

// Players often publish the new cover a moment after the new title,
// so ask again for a few polls after the song changes.
async function updateArtwork(track) {
  const key = track ? `${track.app}|${track.title}|${track.artist}` : "";
  if (key !== trackKey) {
    trackKey = key;
    artworkTries = 3;
    hires = false;
    $("art").hidden = true;
    if (track) upgradeArtwork(track, key);
  }
  if (!track || artworkTries === 0) return;
  artworkTries -= 1;
  const url = await invoke("artwork");
  if (url && key === trackKey && !hires) {
    $("art").src = url;
    $("art").hidden = false;
  }
}

// Swaps the small thumbnail Windows supplies for the full-size cover, if the
// same song can be found.
async function upgradeArtwork(track, key) {
  const { title, artist, album = "" } = track;
  const url = await invoke("hires_artwork", { title, artist, album }).catch(() => null);
  if (url && key === trackKey) {
    hires = true;
    $("art").src = url;
    $("art").hidden = false;
  }
}

async function refresh() {
  try {
    const track = await invoke("now_playing");
    render(track);
    await updateArtwork(track);
  } catch (error) {
    render(null);
    $("artist").textContent = `Could not read media controls: ${error}`;
  }
}

// Wait for each poll to finish before scheduling the next, so they never pile up.
async function poll() {
  await refresh();
  setTimeout(poll, 1000);
}

for (const button of buttons) {
  button.addEventListener("click", async () => {
    await invoke("control", { action: button.id });
    setTimeout(refresh, 200);
  });
}

poll();
