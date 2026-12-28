// A wave around all four edges that moves with the sound that is playing.
// Chosen under "Edge lights"; themes.js puts the choice on the body.
(() => {
  const { invoke } = window.__TAURI__.core;
  const BANDS = 28;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  const canvas = document.createElement("canvas");
  canvas.id = "wave";
  canvas.setAttribute("aria-hidden", "true");
  document.body.append(canvas);
  const ctx = canvas.getContext("2d");
  const levels = new Array(BANDS).fill(0);
  let heard = new Array(BANDS).fill(0);
  let asking = false;
  let frame = 0;

  const wanted = () => document.body.dataset.edge === "wave" && !document.hidden && !reduced.matches;

  async function ask() {
    if (asking) return;
    asking = true;
    heard = await invoke("wave_levels").catch(() => heard);
    asking = false;
  }

  // Two strong colours from the cover, lightened so they stand out against it.
  // window.VinylAccent also tints the Constellation edge line.
  const BLUE = ["#6fb2ff", "#b48cff"];
  window.VinylAccent = BLUE;
  const art = document.getElementById("art");
  const probe = document.createElement("canvas");
  probe.width = probe.height = 32;
  const eye = probe.getContext("2d", { willReadFrequently: true });

  function pick() {
    if (art.hidden || !art.naturalWidth) return;
    eye.drawImage(art, 0, 0, 32, 32);
    const { data } = eye.getImageData(0, 0, 32, 32);
    const hues = new Array(24).fill(0);
    for (let i = 0; i < data.length; i += 4) {
      const [r, g, b] = [data[i] / 255, data[i + 1] / 255, data[i + 2] / 255];
      const max = Math.max(r, g, b);
      const spread = max - Math.min(r, g, b);
      if (spread < 0.12) continue; // Greys say nothing about colour.
      let hue = max === r ? (g - b) / spread : max === g ? (b - r) / spread + 2 : (r - g) / spread + 4;
      hue = (hue * 60 + 360) % 360;
      hues[Math.floor(hue / 15)] += spread * max;
    }
    const first = hues.indexOf(Math.max(...hues));
    if (hues[first] < 2) {
      window.VinylAccent = ["#ffffff", "#cfd6e6"]; // A black and white cover.
      return;
    }
    // A second hue well away from the first, or a neighbour of it.
    const apart = hues.map((weight, i) => (Math.min(Math.abs(i - first), 24 - Math.abs(i - first)) > 2 ? weight : 0));
    let second = apart.indexOf(Math.max(...apart));
    if (apart[second] < hues[first] * 0.15) second = (first + 3) % 24;
    window.VinylAccent = [first, second].map((i) => `hsl(${i * 15 + 7} 95% 68%)`);
  }
  art.addEventListener("load", pick);
  pick();

  // The level at a place along a side: bass in the middle, treble at the ends.
  function at(u) {
    const spot = Math.abs(u - 0.5) * 2 * (BANDS - 1);
    const i = Math.floor(spot);
    const part = spot - i;
    return levels[i] * (1 - part) + levels[Math.min(i + 1, BANDS - 1)] * part;
  }

  // One side, drawn along the top of a rotated frame.
  function side(length, depth, time, [color, other]) {
    const steps = Math.max(24, Math.round(length / 8));
    ctx.beginPath();
    ctx.moveTo(0, 0);
    for (let s = 0; s <= steps; s += 1) {
      const u = s / steps;
      // Quiet toward the corners, so neighbouring sides never collide.
      const taper = Math.sin(Math.PI * u) ** 0.4;
      const ripple = 0.65 + 0.35 * Math.sin(u * length * 0.045 - time * 7);
      ctx.lineTo(u * length, 2 + at(u) ** 2 * depth * ripple * taper);
    }
    ctx.lineTo(length, 0);
    const fill = ctx.createLinearGradient(0, 0, 0, depth);
    fill.addColorStop(0, color);
    fill.addColorStop(1, "transparent");
    ctx.shadowBlur = 0;
    ctx.globalAlpha = 0.45;
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.globalAlpha = 0.95;
    const along = ctx.createLinearGradient(0, 0, length, 0);
    along.addColorStop(0, color);
    along.addColorStop(0.5, other);
    along.addColorStop(1, color);
    ctx.strokeStyle = along;
    ctx.shadowColor = "#000a"; // Keeps the line visible on a cover of its own colour.
    ctx.shadowBlur = 6;
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  function draw(now) {
    frame = 0;
    const scale = Math.min(window.devicePixelRatio || 1, 2);
    const w = window.innerWidth;
    const h = window.innerHeight;
    if (canvas.width !== Math.round(w * scale) || canvas.height !== Math.round(h * scale)) {
      canvas.width = Math.round(w * scale);
      canvas.height = Math.round(h * scale);
    }
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.clearRect(0, 0, w, h);
    if (!wanted()) return;
    ask();
    // Jump up with the sound, fall back gently.
    for (let i = 0; i < BANDS; i += 1) {
      const target = heard[i] ?? 0;
      levels[i] += (target - levels[i]) * (target > levels[i] ? 0.55 : 0.12);
    }
    const depth = Math.min(w, h) * 0.1;
    const time = now / 1000;
    for (const [x, y, turn, length] of [[0, 0, 0, w], [w, 0, 1, h], [w, h, 2, w], [0, h, 3, h]]) {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate((turn * Math.PI) / 2);
      side(length, depth, time, window.VinylAccent);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
    frame = requestAnimationFrame(draw);
  }

  // Restart after a change of choice or visibility; one extra frame clears it.
  function wake() {
    if (!frame) frame = requestAnimationFrame(draw);
  }
  new MutationObserver(wake).observe(document.body, { attributeFilter: ["data-edge", "data-theme"] });
  document.addEventListener("visibilitychange", wake);
  reduced.addEventListener("change", wake);
  wake();
})();
