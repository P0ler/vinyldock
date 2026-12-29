// An edge around the window that moves with the sound that is playing. Every
// theme has its own, coloured from the cover.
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
  let rest = 0; // The timer that listens while nothing is heard.

  const wanted = () => !document.hidden && !reduced.matches;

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

  // Each theme draws one side, along the top of a rotated frame: `length` wide,
  // reaching at most about `depth` inwards. `seed` differs from side to side.
  const taper = (u) => Math.sin(Math.PI * u) ** 0.4; // Keeps the corners clear.
  const noise = (n) => {
    const x = Math.sin(n * 127.1) * 43758.5453;
    return x - Math.floor(x);
  };
  const across = (length, [color, other]) => {
    const along = ctx.createLinearGradient(0, 0, length, 0);
    along.addColorStop(0, color);
    along.addColorStop(0.5, other);
    along.addColorStop(1, color);
    return along;
  };
  function fade(depth, color) {
    const fill = ctx.createLinearGradient(0, 0, 0, depth);
    fill.addColorStop(0, color);
    fill.addColorStop(1, "transparent");
    return fill;
  }
  function trace(length, spacing, height) {
    const steps = Math.max(24, Math.round(length / spacing));
    ctx.beginPath();
    ctx.moveTo(0, 0);
    for (let s = 0; s <= steps; s += 1) ctx.lineTo((s / steps) * length, height(s / steps));
  }

  const EDGES = {
    // A liquid wave with a bright rim.
    constellation(length, depth, time, colors) {
      const height = (u) =>
        2 + at(u) ** 2 * depth * (0.65 + 0.35 * Math.sin(u * length * 0.045 - time * 7)) * taper(u);
      trace(length, 8, height);
      ctx.lineTo(length, 0);
      ctx.globalAlpha = 0.45;
      ctx.fillStyle = fade(depth, colors[0]);
      ctx.fill();
      ctx.globalAlpha = 0.95;
      ctx.strokeStyle = across(length, colors);
      ctx.lineWidth = 2;
      ctx.shadowColor = "#000a"; // Keeps the line visible on a cover of its own colour.
      ctx.shadowBlur = 6;
      ctx.stroke();
      ctx.shadowBlur = 0;
    },
    // Cinematic Glass: slow curtains of light, like an aurora.
    cinema(length, depth, time, colors, seed) {
      const bass = (levels[0] + levels[1] + levels[2] + levels[3]) / 4;
      colors.forEach((color, layer) => {
        trace(length, 24, (u) => {
          const sway = 0.6 + 0.4 * Math.sin(u * 9 + time * (layer ? -1.3 : 0.9) + seed * 2 + layer * 3);
          return (bass * 0.6 + at(u) * 0.4) ** 2 * depth * 1.5 * sway * taper(u);
        });
        ctx.lineTo(length, 0);
        ctx.globalAlpha = 0.22;
        ctx.fillStyle = fade(depth, color);
        ctx.fill();
      });
    },
    // Kinetic Stardust: sparks thrown inwards by the sound.
    stardust(length, depth, time, colors, seed) {
      const count = Math.round(length / 9);
      for (let i = 0; i < count; i += 1) {
        const n = i + seed * 1000;
        const u = (i + noise(n)) / count;
        const level = at(u) ** 2;
        const life = (time * (0.5 + noise(n + 1)) + noise(n + 2)) % 1;
        ctx.globalAlpha = (1 - life) * Math.min(0.25 + level * 1.5, 1);
        ctx.fillStyle = noise(n + 3) > 0.75 ? "#fff" : colors[i % 2];
        const size = 0.8 + level * 3.5 * noise(n + 4);
        ctx.beginPath();
        ctx.arc(u * length, 2 + life * level * depth * 2 * taper(u), size, 0, Math.PI * 2);
        ctx.fill();
      }
    },
    // Kinetic Stage: a soft rainbow-pastel glow, like a lit screen edge.
    kinetic(length, depth, time, colors, seed) {
      const bass = (levels[0] + levels[1] + levels[2] + levels[3]) / 4;
      const along = ctx.createLinearGradient(0, 0, length, 0);
      const hues = [205, 265, 320, 350, 190];
      for (let i = 0; i <= 4; i += 1) {
        const hue = hues[(i + seed + Math.floor(time * 0.6)) % 5];
        along.addColorStop(i / 4, `hsl(${hue} 100% 74%)`);
      }
      const thick = 5 + bass ** 2 * depth * 0.45;
      ctx.strokeStyle = along;
      for (const [width, alpha] of [[thick * 3.2, 0.09], [thick * 1.9, 0.2], [thick, 0.45], [3, 0.95]]) {
        ctx.globalAlpha = alpha;
        ctx.lineWidth = width;
        ctx.beginPath();
        ctx.moveTo(0, 1);
        ctx.lineTo(length, 1);
        ctx.stroke();
      }
    },
    // Luna: a thin pale light that breathes with the bass.
    luna(length, depth) {
      const bass = (levels[0] + levels[1] + levels[2] + levels[3]) / 4;
      ctx.strokeStyle = "#f2f0ff";
      for (const [width, alpha] of [[5 + bass ** 2 * depth * 0.6, 0.12], [2 + bass * 5, 0.3], [1.5, 0.6]]) {
        ctx.globalAlpha = alpha;
        ctx.lineWidth = width;
        ctx.beginPath();
        ctx.moveTo(0, 1);
        ctx.lineTo(length, 1);
        ctx.stroke();
      }
    },
    // Matte Glass: a quiet row of beads that lengthen with the sound.
    matte(length, depth, time, colors) {
      const count = Math.max(16, Math.round(length / 26));
      ctx.strokeStyle = across(length, colors);
      ctx.lineCap = "round";
      for (let i = 0; i < count; i += 1) {
        const u = (i + 0.5) / count;
        const level = at(u) ** 2;
        const half = 1 + level * 8;
        ctx.globalAlpha = 0.45 + Math.min(level, 0.55);
        ctx.lineWidth = 4 + level * 5;
        ctx.beginPath();
        const y = 6 + level * depth * 0.35;
        ctx.moveTo(u * length - half, y);
        ctx.lineTo(u * length + half, y);
        ctx.stroke();
      }
    },
  };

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
    const edge = EDGES[document.body.dataset.theme] ?? EDGES.constellation;
    for (const [x, y, turn, length] of [[0, 0, 0, w], [w, 0, 1, h], [w, h, 2, w], [0, h, 3, h]]) {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate((turn * Math.PI) / 2);
      edge(length, depth, time, window.VinylAccent, turn);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
    // In silence the edge stands still, so the picture just drawn stays and only
    // the sound is listened for. Redrawing it at every refresh costs a lot.
    if (heard.some((level) => level > 0) || levels.some((level) => level > 0.004)) {
      frame = requestAnimationFrame(draw);
    } else {
      rest = setTimeout(listen, 200);
    }
  }

  async function listen() {
    await ask();
    if (heard.some((level) => level > 0) || !wanted()) wake();
    else if (!frame) {
      clearTimeout(rest);
      rest = setTimeout(listen, 200);
    }
  }

  // Restart after a change of choice, size, cover or visibility; one extra frame
  // clears it.
  function wake() {
    clearTimeout(rest);
    if (!frame) frame = requestAnimationFrame(draw);
  }
  new MutationObserver(wake).observe(document.body, { attributeFilter: ["data-theme"] });
  document.addEventListener("visibilitychange", wake);
  reduced.addEventListener("change", wake);
  window.addEventListener("resize", wake);
  art.addEventListener("load", wake); // pick() has its new colours by now.
  wake();
})();
