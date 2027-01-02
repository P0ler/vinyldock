// Orbit theme, after the reel: an overlay on the desktop. The cover is a disc in
// a ring of bars that moves with the sound and turns, over your own wallpaper.
// The words come from orbit-lyrics.js. Registers a scene for themes.js, so load
// before it.
(() => {
  const { invoke } = window.__TAURI__.core;
  const HOLD_MS = 3000; // How long the last cover stays while the next one loads.
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  const showing = () => document.body.dataset.theme === "orbit" && !window.VinylCovered?.();
  // For when nothing is moving: themes.js draws one frame.
  const redraw = () => {
    if (showing()) window.dispatchEvent(new Event("vinyldock:redraw"));
  };
  let playing = false;
  window.addEventListener("vinyldock:track", ({ detail }) => (playing = Boolean(detail?.playing)));

  const clamp = (value, low = 0, high = 1) => Math.min(Math.max(value, low), high);

  function sized(width, height = width) {
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(width));
    canvas.height = Math.max(1, Math.round(height));
    const pen = canvas.getContext("2d");
    pen.imageSmoothingQuality = "high";
    return [canvas, pen];
  }

  // ---- The desktop ----

  // While Orbit shows over the lyrics, the window lies on the desktop, under
  // every other app, and the page is see-through (set_overlay, wallpaper.rs).
  let overlaid = false;
  function place() {
    const wanted = document.body.dataset.theme === "orbit" && document.body.classList.contains("lp-over");
    if (wanted === overlaid) return;
    overlaid = wanted;
    document.documentElement.classList.toggle("vd-overlay", wanted);
    invoke("set_overlay", { enabled: wanted }).catch((error) => console.warn("set_overlay failed:", error));
  }
  new MutationObserver(place).observe(document.body, { attributeFilter: ["class", "data-theme"] });

  function hash(x, y) {
    let n = Math.imul(x, 374761393) + Math.imul(y, 668265263);
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  }
  // ---- The cover ----

  const art = document.getElementById("art");
  let cover = null; // { version, square }
  let version = 0; // Counts the covers: comparing their long data URLs every frame is slow.
  art.addEventListener("load", () => (version += 1));
  let changedAt = -Infinity; // When #art last changed.
  let holding = 0;
  new MutationObserver(() => {
    changedAt = performance.now();
    clearTimeout(holding);
    holding = setTimeout(redraw, HOLD_MS + 10); // To drop the last cover if no other came.
  }).observe(art, { attributeFilter: ["hidden", "src"] });

  // Follows #art. Between songs it is hidden for a moment, and the last cover stays.
  function follow(size) {
    if (!art.hidden && art.complete && art.naturalWidth) {
      if (cover?.version === version && cover.square.width === size) return;
      const side = Math.min(art.naturalWidth, art.naturalHeight);
      const [square, pen] = sized(size);
      pen.drawImage(art, (art.naturalWidth - side) / 2, (art.naturalHeight - side) / 2, side, side, 0, 0, size, size);
      cover = { version, square };
    } else if (cover && performance.now() - changedAt > HOLD_MS) {
      cover = null;
    }
  }

  // The reel's own amber for a warm cover, otherwise the cover's hue (wave.js).
  function colours() {
    const hue = Number(/hsl\((\d+)/.exec(window.VinylAccent?.[0] ?? "")?.[1] ?? NaN);
    if (cover && window.VinylAccent?.[0] === "#ffffff") return { glow: "190 200 220", bars: "#eef0f5" };
    if (!cover || Number.isNaN(hue) || hue < 50 || hue > 340) return { glow: "255 118 42", bars: "#ffe9be" };
    const channel = (n) => {
      const k = (n + hue / 30) % 12;
      return Math.round(255 * (0.58 - 0.42 * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
    };
    return { glow: [channel(0), channel(8), channel(4)].join(" "), bars: `hsl(${hue} 100% 87%)` };
  }

  // ---- The sound ----

  const HALF = 53; // Bars on each side; the other side is their mirror image.
  const TURN = (16.5 * Math.PI) / 180; // How far the ring turns in a second.
  const bars = new Array(HALF).fill(0);
  let heard = [];
  let asking = false;
  let loud = 0;
  let angle = Math.PI; // The lowest notes start at the bottom.
  let before = 0;

  async function ask() {
    if (asking) return;
    asking = true;
    heard = await invoke("wave_levels").catch(() => heard);
    asking = false;
  }

  function listen(time) {
    const dt = clamp(time - before, 0, 0.1);
    before = time;
    if (reduced.matches) {
      bars.fill(0);
      loud = 0;
      return;
    }
    ask();
    if (playing) angle = (angle + TURN * dt) % (2 * Math.PI);
    for (let i = 0; i < HALF; i += 1) {
      // Fewer bands are heard than there are bars: the ones between are mixed, and
      // each bar has its own small handicap, so they do not run in a smooth curve.
      const spot = (i / (HALF - 1)) * Math.max((heard?.length ?? 0) - 1, 0);
      const low = heard?.[Math.floor(spot)] ?? 0;
      const level = low + ((heard?.[Math.ceil(spot)] ?? 0) - low) * (spot % 1);
      // wave_levels spans 70 dB. The top 20 are rare, and high notes are quieter.
      const lift = level > 0 ? clamp((level * 70 + (i / HALF) * 14 - 12) / 50) : 0;
      const target = lift * (0.74 + 0.26 * hash(i, 7));
      bars[i] += (target - bars[i]) * (1 - Math.exp(-dt / (target > bars[i] ? 0.03 : 0.12)));
    }
    const mean = bars.reduce((sum, level) => sum + level, 0) / HALF;
    loud += (mean - loud) * (1 - Math.exp(-dt / 0.2));
  }

  const FALL = [[0, 1], [0.17, 0.95], [0.33, 0.85], [0.5, 0.6], [0.67, 0.34], [0.83, 0.12], [1, 0]];

  // Smaller in a tall window, clear of the words above and the player below.
  const radius = (w, h) => Math.min(h * 0.138, w * 0.14);

  function disc(ctx, w, h, r) {
    const scale = ctx.getTransform().a;
    follow(Math.round(r * 2 * scale));
    const { glow, bars: paint } = colours();
    ctx.save();
    ctx.translate(w / 2, h * 0.517);

    const warmth = ctx.createRadialGradient(0, 0, r * 0.9, 0, 0, r * 2.1);
    const strength = 0.22 + 0.3 * clamp(loud * 1.8);
    for (const [at, share] of FALL) warmth.addColorStop(at, `rgb(${glow} / ${strength * share})`);
    ctx.fillStyle = warmth;
    ctx.beginPath();
    ctx.arc(0, 0, r * 2.1, 0, 7);
    ctx.fill();

    ctx.save();
    ctx.rotate(angle);
    ctx.strokeStyle = paint;
    ctx.lineWidth = r * 0.034;
    ctx.lineCap = "round";
    ctx.beginPath();
    for (let i = 0; i < HALF * 2; i += 1) {
      const level = bars[i < HALF ? i : HALF * 2 - 1 - i];
      const turn = ((i + 0.5) * Math.PI) / HALF;
      const [x, y] = [Math.sin(turn), -Math.cos(turn)];
      const end = r * (1.053 + 0.93 * level);
      ctx.moveTo(x * r * 0.98, y * r * 0.98);
      ctx.lineTo(x * end, y * end);
    }
    ctx.stroke();
    ctx.restore();

    ctx.beginPath();
    ctx.arc(0, 0, r, 0, 7);
    ctx.fillStyle = "#17181d";
    ctx.fill();
    if (cover) {
      ctx.clip();
      ctx.drawImage(cover.square, -r, -r, r * 2, r * 2);
    }
    ctx.restore();
  }

  function orbit(ctx, w, h, time) {
    listen(time);
    const r = radius(w, h);
    disc(ctx, w, h, r);
    window.VinylOrbitLyrics?.draw(ctx, w, h, r);
  }

  window.VinylScenes = Object.assign(window.VinylScenes || {}, { orbit });
})();
