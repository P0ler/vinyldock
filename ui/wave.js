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

  // Themes with a bare edge, and the library's pages, have no wave to draw.
  const BARE = new Set(["kinetic", "luna", "rainy", "orbit", "blueprint", "grid"]);
  const wanted = () => {
    const theme = document.body.dataset.theme;
    if (document.hidden || BARE.has(theme) || window.VinylCovered?.()) return false;
    if (theme === "constellation") return true; // Draws a static rim under reduced motion.
    return !reduced.matches;
  };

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

  // Constellation: one closed loop round the window, drawn as three ribbons.
  // `soft` is the levels smoothed again, in time and across neighbouring bands.
  const soft = new Array(BANDS).fill(0);
  const eased = new Array(BANDS).fill(0);
  let before = 0;

  function smooth(now) {
    const dt = Math.min((now - before) / 1000, 0.1);
    before = now;
    for (let i = 0; i < BANDS; i += 1) {
      const target = Math.min(1, Math.max(0, heard[i] ?? 0));
      eased[i] += (target - eased[i]) * (1 - Math.exp(-dt / (target > eased[i] ? 0.07 : 0.28)));
    }
    for (let i = 0; i < BANDS; i += 1) {
      const near = (step) => eased[Math.min(BANDS - 1, Math.max(0, i + step))];
      soft[i] = (near(-2) + 4 * near(-1) + 6 * eased[i] + 4 * near(1) + near(2)) / 16;
    }
  }

  // A Catmull-Rom spline through the bands, so no band shows as a corner.
  function curve(spot) {
    const i = Math.floor(spot);
    const t = spot - i;
    const p = (step) => soft[Math.min(BANDS - 1, Math.max(0, i + step))];
    const [a, b, c, d] = [p(-1), p(0), p(1), p(2)];
    const value = b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
    return Math.max(0, value);
  }

  // Points evenly round a rounded rectangle, each with the way inwards.
  let loop = [];
  let loopSize = "";
  function outline(w, h) {
    if (loopSize === `${w}x${h}`) return loop;
    loopSize = `${w}x${h}`;
    const r = Math.min(56, w / 4, h / 4);
    const quarter = (Math.PI * r) / 2;
    const parts = [];
    // Each side starts at its left end, seen from inside, then turns a corner.
    [[r, 0, 1, 0, w], [w, r, 0, 1, h], [w - r, h, -1, 0, w], [0, h - r, 0, -1, h]].forEach(
      ([x, y, dx, dy, length]) => {
        const flat = length - 2 * r;
        parts.push({ length: flat, at: (d) => [x + dx * d, y + dy * d, -dy, dx, (r + d) / length, length] });
        const cx = x + dx * flat - dy * r;
        const cy = y + dy * flat + dx * r;
        parts.push({
          length: quarter,
          at: (d) => {
            const turn = Math.atan2(-dx, dy) + d / r;
            const [ox, oy] = [Math.cos(turn), Math.sin(turn)];
            return [cx + ox * r, cy + oy * r, -ox, -oy, 0, length];
          },
        });
      });
    const total = parts.reduce((sum, part) => sum + part.length, 0);
    const count = Math.round(total / 10);
    loop = [];
    let part = 0;
    let start = 0;
    for (let n = 0; n < count; n += 1) {
      const s = (n / count) * total;
      while (s > start + parts[part].length) start += parts[part++].length;
      const [x, y, nx, ny, u, length] = parts[part].at(s - start);
      // Low at the corners, where the buttons are, rising without a crease.
      const t = Math.min(1, (Math.min(u, 1 - u) * length) / (length * 0.24));
      loop.push({
        x, y, nx, ny,
        around: s / total,
        total,
        room: t * t * (3 - 2 * t),
        // Bass in the middle of a side, treble towards its ends.
        spot: (0.5 + 0.5 * Math.cos(2 * Math.PI * u)) * (BANDS - 1),
      });
    }
    return loop;
  }

  // A closed curve through the midpoints of the points: smooth all the way round.
  function ribbon(points) {
    const last = points[points.length - 1];
    ctx.moveTo((last[0] + points[0][0]) / 2, (last[1] + points[0][1]) / 2);
    points.forEach(([x, y], i) => {
      const [nx, ny] = points[(i + 1) % points.length];
      ctx.quadraticCurveTo(x, y, (x + nx) / 2, (y + ny) / 2);
    });
    ctx.closePath();
  }

  // Back to front: how high, how fast, how long its waves are, how solid.
  const LAYERS = [
    { high: 1, speed: 0.55, wave: 520, fill: 0.14, line: 0.3 },
    { high: 0.78, speed: -0.95, wave: 360, fill: 0.18, line: 0.45 },
    { high: 0.55, speed: 1.5, wave: 250, fill: 0.24, line: 0.95 },
  ];

  function liquid(w, h, depth, time, [color, other]) {
    const points = outline(w, h);
    const mean = (from, to) => soft.slice(from, to).reduce((a, b) => a + b, 0) / (to - from);
    const bass = mean(0, 5);
    const treble = mean(17, BANDS);
    ctx.lineJoin = "round";
    LAYERS.forEach((layer, index) => {
      // Whole numbers of waves, so the loop meets itself.
      const waves = (length) => Math.max(1, Math.round(points[0].total / length)) * 2 * Math.PI;
      const long = waves(layer.wave);
      const mid = waves(layer.wave * 0.47);
      const fine = waves(84 + index * 9);
      const drift = time * layer.speed;
      const inner = points.map(({ x, y, nx, ny, around, room, spot }) => {
        const roll = 0.65 * Math.sin(around * long + drift * 2 + index * 2) +
          0.35 * Math.sin(around * mid - drift * 3.1 + index);
        const swell = curve(spot) ** 1.4 * 0.7 + bass * bass * 0.5;
        const ripple = treble * 5 * Math.sin(around * fine + time * (index % 2 ? -5 : 5));
        const height = 3 + index + 2.5 * roll +
          room * layer.high * (4 + 3 * roll + Math.max(0, depth * swell * (0.72 + 0.28 * roll) + ripple));
        const reach = Math.min(height, depth + 2);
        return [x + nx * reach, y + ny * reach];
      });
      const tint = ctx.createConicGradient(drift * 0.25, w / 2, h / 2);
      const pair = index === 1 ? [other, color] : [color, other];
      [0, 0.25, 0.5, 0.75, 1].forEach((stop, i) => tint.addColorStop(stop, pair[i % 2]));
      ctx.beginPath();
      ctx.rect(0, 0, w, h);
      ribbon(inner);
      ctx.fillStyle = tint;
      ctx.globalAlpha = layer.fill;
      ctx.fill("evenodd");
      ctx.beginPath();
      ribbon(inner);
      // Wide faint strokes make the glow: far cheaper than a blurred shadow.
      if (index === LAYERS.length - 1) {
        ctx.strokeStyle = "#000";
        ctx.globalAlpha = 0.14;
        ctx.lineWidth = 5;
        ctx.stroke();
        ctx.strokeStyle = tint;
        for (const [width, alpha] of [[12, 0.07], [6, 0.16]]) {
          ctx.lineWidth = width;
          ctx.globalAlpha = alpha;
          ctx.stroke();
        }
      }
      ctx.strokeStyle = tint;
      ctx.globalAlpha = layer.line;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    });
  }

  // Halo: one arc of light, a bit over half of the way round, that runs along the
  // window's edge with soft ends and nothing behind it. Its inner side swells and
  // pinches like liquid. Angles are in degrees, counter-clockwise from 3 o'clock.
  const ARC = 205;
  const TURN = 148; // Degrees a second.
  // Places along the arc, from its leading end: which colour (0 body, 1 tip), how solid.
  const ARC_STOPS = [
    [0, 1, 0], [8, 1, 0.25], [20, 1, 0.9], [32, 1, 1], [55, 0, 1],
    [ARC - 55, 0, 1], [ARC - 30, 1, 1], [ARC - 18, 1, 0.85], [ARC - 7, 1, 0.25], [ARC, 1, 0], [360, 1, 0],
  ];
  // The glow, widest first: how far past the solid core, how solid. Stacked, they
  // fall off evenly, in steps too small to see.
  let shown = 0;
  const GLOW = [3.8, 3.1, 2.5, 2, 1.55, 1.15, 0.8, 0.5, 0.25, 0.08].map((past) => {
    const wanted = 0.72 * Math.exp(-1.1 * past);
    const alpha = 1 - (1 - wanted) / (1 - shown);
    shown = wanted;
    return [past, alpha];
  });
  const RAD = Math.PI / 180;
  let tail = 0; // Where the arc's trailing end is.
  let flow = 0; // Seconds the light has moved for.
  let pace = 0; // 0 standing still, 1 at full speed.

  // How far from the centre the ray (c, s) meets the window inset by `d`, its
  // corners rounded by `r`.
  function reachOf(c, s, w, h, d, r) {
    const [x, y] = [Math.abs(c), Math.abs(s)];
    const [a, b] = [w / 2 - d, h / 2 - d];
    const flat = Math.min(a / (x || 1e-9), b / (y || 1e-9));
    if (flat * x <= a - r || flat * y <= b - r) return flat;
    const along = x * (a - r) + y * (b - r);
    return along + Math.sqrt(Math.max(0, along ** 2 - ((a - r) ** 2 + (b - r) ** 2 - r * r)));
  }

  // The angles to cast rays at, each with its cosine and sine: every degree, and
  // closer together in the corners. Made once for each window size.
  let cast = [];
  let castSize = "";
  function angles(w, h) {
    if (castSize === `${w}x${h}`) return cast;
    castSize = `${w}x${h}`;
    const turns = Array.from({ length: 360 }, (_, i) => i);
    const corner = Math.atan2(h, w) / RAD;
    for (const middle of [corner, 180 - corner, 180 + corner, 360 - corner]) {
      for (let off = -3; off <= 3; off += 0.15) turns.push(middle + off);
    }
    cast = turns.sort((a, b) => a - b).map((turn) => [turn, Math.cos(turn * RAD), -Math.sin(turn * RAD)]);
    return cast;
  }

  function arc(w, h, now, [body, tip]) {
    const dt = Math.min((now - before) / 1000, 0.1);
    before = now;
    pace += ((heard.some((level) => level > 0) ? 1 : 0) - pace) * (1 - Math.exp(-dt / 0.2));
    flow += dt * pace;
    tail = (tail + TURN * dt * pace) % 360;
    const bass = Math.min(1, (levels[0] + levels[1] + levels[2] + levels[3]) / 4);

    const tint = ctx.createConicGradient(-(tail + ARC) * RAD, w / 2, h / 2);
    // Read back, any colour is #rrggbb, ready for an alpha. Fading to
    // "transparent" would grey the ends.
    const solid = [body, tip].map((color) => {
      ctx.fillStyle = color;
      return ctx.fillStyle;
    });
    for (const [place, which, alpha] of ARC_STOPS) {
      tint.addColorStop(place / 360, solid[which] + Math.round(alpha * 255).toString(16).padStart(2, "0"));
    }

    const rays = angles(w, h).map(([turn, x, y]) => {
      const place = ((turn - tail + 360) % 360) * RAD;
      const wave = 0.5 + 0.36 * Math.sin(place * 3.6 + flow * 0.9) + 0.24 * Math.sin(place * 2.1 - flow * 0.6 + 1.7);
      const t = (wave + 0.1) / 1.2; // 0 to 1, then eased so it levels off without a crease.
      const core = h * (0.0035 + (0.0085 + 0.0035 * bass) * t * t * (3 - 2 * t));
      return [x, y, core];
    });
    // All between the window's edge and a loop cast as rays from the centre, which
    // cannot cross itself in the corners.
    const band = (past, alpha) => {
      ctx.beginPath();
      ctx.rect(0, 0, w, h);
      rays.forEach(([x, y, core], i) => {
        const inset = core + past * (h * 0.003 + 0.32 * core);
        const reach = reachOf(x, y, w, h, inset, h * (y < 0 ? 0.02 : 0.006));
        ctx[i ? "lineTo" : "moveTo"](w / 2 + x * reach, h / 2 + y * reach);
      });
      ctx.closePath();
      ctx.globalAlpha = alpha;
      ctx.fill("evenodd");
    };
    ctx.fillStyle = tint;
    for (const [past, alpha] of GLOW) band(past, alpha * (0.8 + 0.2 * bass));
    band(0, 1);
  }

  // Constellation: aurora rim — a crisp 1.5px rounded border, a smooth inward
  // additive glow falling off within ~24px, and two slow travelling highlights
  // with long tapered tails.
  const AURORA_LAP_S = 14;
  const AURORA_TAIL = 0.22;
  const AURORA_LEAD = 0.02;
  const AURORA_SPAN = AURORA_TAIL + AURORA_LEAD;
  const AURORA_FADE_MS = 600;
  const AURORA_SEGS = 18;
  const AURORA_SPRITE_SIZE = 64;
  // Incremental weights for 12 nested bands giving cumulative (1 - t)^2.4 falloff.
  const AURORA_BANDS = Array.from({ length: 12 }, (_, i) => {
    const f = (12 - i) / 12;
    const prev = i === 11 ? 0 : (11 - i) / 12;
    return [f, (1 - prev) ** 2.4 - (1 - f) ** 2.4];
  });

  let auroraLoop = [];
  let auroraLoopSize = "";
  let auroraTotal = 0;
  let auroraBorderPath = null;
  let auroraPhase = 0;
  let auroraBass = 0;
  let auroraActive = 0;
  let auroraLast = 0;
  let auroraForce = true;
  let auroraTargetKey = "";
  let auroraFrom = null;
  let auroraTo = null;
  let auroraFadeStart = 0;
  let auroraGrad = null;
  let auroraGradKey = "";
  const auroraSpriteKeys = ["", ""];
  const auroraSprites = [0, 1].map(() => {
    const c = document.createElement("canvas");
    c.width = c.height = AURORA_SPRITE_SIZE;
    return c;
  });

  function rgbToHsl(r, g, b) {
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const spread = max - min;
    const l = (max + min) / 2;
    if (spread < 1e-4) return { h: 215, s: 0, l, neutral: true };
    const s = l > 0.5 ? spread / (2 - max - min) : spread / (max + min);
    let h = max === r ? (g - b) / spread + (g < b ? 6 : 0) : max === g ? (b - r) / spread + 2 : (r - g) / spread + 4;
    h *= 60;
    return { h, s, l, neutral: spread < 0.15 || (l > 0.82 && s < 0.45) };
  }

  function parseAuroraColor(raw, fallback) {
    if (typeof raw !== "string" || !raw.trim()) return fallback;
    const text = raw.trim();
    const hslMatch = /^hsl\(\s*([\d.]+)(?:deg)?[\s,]+([\d.]+)%[\s,]+([\d.]+)%/i.exec(text);
    let c;
    if (hslMatch) {
      const h = ((Number(hslMatch[1]) % 360) + 360) % 360;
      const s = Math.min(1, Math.max(0, Number(hslMatch[2]) / 100));
      const l = Math.min(1, Math.max(0, Number(hslMatch[3]) / 100));
      c = { h, s, l, neutral: s < 0.14 || (l > 0.82 && s < 0.45) };
    } else {
      let hex = text;
      if (!/^#[0-9a-f]{3}([0-9a-f]{3})?$/i.test(hex)) {
        const saved = ctx.fillStyle;
        ctx.fillStyle = "#6fb2ff";
        ctx.fillStyle = text;
        hex = ctx.fillStyle;
        ctx.fillStyle = saved;
      }
      if (/^#[0-9a-f]{3}$/i.test(hex)) {
        hex = `#${hex[1]}${hex[1]}${hex[2]}${hex[2]}${hex[3]}${hex[3]}`;
      }
      if (!/^#[0-9a-f]{6}$/i.test(hex)) return fallback;
      const r = parseInt(hex.slice(1, 3), 16) / 255;
      const g = parseInt(hex.slice(3, 5), 16) / 255;
      const b = parseInt(hex.slice(5, 7), 16) / 255;
      c = rgbToHsl(r, g, b);
    }
    if (c.neutral) {
      return { h: c.h, s: Math.min(c.s, 0.32), l: Math.max(0.82, Math.min(0.95, c.l)), neutral: true };
    }
    // Keep hues saturated and bright so warm tones stay luminous amber, never brown.
    return {
      h: c.h,
      s: Math.max(0.88, Math.min(0.98, c.s)),
      l: Math.max(0.64, Math.min(0.76, c.l)),
      neutral: false,
    };
  }

  function mixHsl(a, b, t) {
    let h;
    if (a.neutral && !b.neutral) h = b.h;
    else if (b.neutral && !a.neutral) h = a.h;
    else {
      const dh = ((b.h - a.h + 540) % 360) - 180;
      h = (a.h + dh * t + 360) % 360;
    }
    return {
      h,
      s: a.s + (b.s - a.s) * t,
      l: a.l + (b.l - a.l) * t,
      neutral: t < 0.5 ? a.neutral : b.neutral,
    };
  }

  const hslCss = (c, a = 1) =>
    `hsla(${c.h.toFixed(1)}, ${(c.s * 100).toFixed(1)}%, ${(c.l * 100).toFixed(1)}%, ${a.toFixed(3)})`;

  const colorKey = (c) => `${Math.round(c.h)}:${Math.round(c.s * 100)}:${Math.round(c.l * 100)}:${c.neutral ? 1 : 0}`;

  function auroraOutline(w, h) {
    const key = `${w}x${h}`;
    if (auroraLoopSize === key && auroraBorderPath) return;
    auroraLoopSize = key;
    const inset = 1;
    const x0 = inset;
    const y0 = inset;
    const rw = Math.max(2, w - inset * 2);
    const rh = Math.max(2, h - inset * 2);
    // Match Windows' rounded window corners.
    const r = Math.min(8, rw / 4, rh / 4);
    const path = new Path2D();
    path.roundRect(x0, y0, rw, rh, r);
    auroraBorderPath = path;

    const quarter = (Math.PI * r) / 2;
    const flatW = rw - 2 * r;
    const flatH = rh - 2 * r;
    const parts = [
      { length: flatW, at: (d) => [x0 + r + d, y0] },
      { length: quarter, at: (d) => { const a = -Math.PI / 2 + d / r; return [x0 + rw - r + Math.cos(a) * r, y0 + r + Math.sin(a) * r]; } },
      { length: flatH, at: (d) => [x0 + rw, y0 + r + d] },
      { length: quarter, at: (d) => { const a = d / r; return [x0 + rw - r + Math.cos(a) * r, y0 + rh - r + Math.sin(a) * r]; } },
      { length: flatW, at: (d) => [x0 + rw - r - d, y0 + rh] },
      { length: quarter, at: (d) => { const a = Math.PI / 2 + d / r; return [x0 + r + Math.cos(a) * r, y0 + rh - r + Math.sin(a) * r]; } },
      { length: flatH, at: (d) => [x0, y0 + rh - r - d] },
      { length: quarter, at: (d) => { const a = Math.PI + d / r; return [x0 + r + Math.cos(a) * r, y0 + r + Math.sin(a) * r]; } },
    ];
    auroraTotal = parts.reduce((sum, part) => sum + part.length, 0);
    const count = Math.max(120, Math.round(auroraTotal / 10));
    auroraLoop = [];
    let part = 0;
    let start = 0;
    for (let n = 0; n < count; n += 1) {
      const s = (n / count) * auroraTotal;
      while (part < parts.length - 1 && s >= start + parts[part].length) {
        start += parts[part].length;
        part += 1;
      }
      auroraLoop.push(parts[part].at(s - start));
    }
    auroraGradKey = "";
  }

  function auroraPointAt(u) {
    const list = auroraLoop;
    const n = list.length;
    const f = (((u % 1) + 1) % 1) * n;
    const i = Math.floor(f);
    const t = f - i;
    const a = list[i % n];
    const b = list[(i + 1) % n];
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  }

  function ensureAuroraSprite(index, color) {
    const key = colorKey(color);
    if (auroraSpriteKeys[index] === key) return auroraSprites[index];
    auroraSpriteKeys[index] = key;
    const sprite = auroraSprites[index];
    const sctx = sprite.getContext("2d");
    const half = AURORA_SPRITE_SIZE / 2;
    sctx.clearRect(0, 0, AURORA_SPRITE_SIZE, AURORA_SPRITE_SIZE);
    const grad = sctx.createRadialGradient(half, half, 0, half, half, half);
    grad.addColorStop(0, hslCss(color, 1));
    grad.addColorStop(0.18, hslCss(color, 0.78));
    grad.addColorStop(0.38, hslCss(color, 0.48));
    grad.addColorStop(0.6, hslCss(color, 0.22));
    grad.addColorStop(0.8, hslCss(color, 0.06));
    grad.addColorStop(1, hslCss(color, 0));
    sctx.fillStyle = grad;
    sctx.fillRect(0, 0, AURORA_SPRITE_SIZE, AURORA_SPRITE_SIZE);
    return sprite;
  }

  function ensureAuroraGradient(w, h, c0, c1) {
    const key = `${w}x${h}|${colorKey(c0)}|${colorKey(c1)}`;
    if (auroraGrad && auroraGradKey === key) return auroraGrad;
    auroraGradKey = key;
    const grad = ctx.createConicGradient(-Math.PI / 4, w / 2, h / 2);
    // Step along the perimeter in shortest-arc HSL so complementary covers never turn brown.
    for (let i = 0; i <= 8; i += 1) {
      const u = i / 8;
      const t = 0.5 - 0.5 * Math.cos(u * Math.PI * 2);
      grad.addColorStop(u, hslCss(mixHsl(c0, c1, t)));
    }
    auroraGrad = grad;
    return grad;
  }

  const AURORA_FALLBACK = BLUE.map((hex) => parseAuroraColor(hex, { h: 215, s: 0.92, l: 0.7, neutral: false }));

  function resolveAuroraColors(accent, now, still) {
    const c0 = parseAuroraColor(accent?.[0], AURORA_FALLBACK[0]);
    const c1 = parseAuroraColor(accent?.[1] ?? accent?.[0], AURORA_FALLBACK[1]);
    const nextKey = `${colorKey(c0)}|${colorKey(c1)}`;
    if (!auroraTo || still) {
      auroraFrom = [c0, c1];
      auroraTo = [c0, c1];
      auroraTargetKey = nextKey;
      auroraFadeStart = 0;
      return { colors: auroraTo, fading: false };
    }
    if (nextKey !== auroraTargetKey) {
      const elapsed = auroraFadeStart ? Math.min(1, (now - auroraFadeStart) / AURORA_FADE_MS) : 1;
      const eased = elapsed * elapsed * (3 - 2 * elapsed);
      auroraFrom = [mixHsl(auroraFrom[0], auroraTo[0], eased), mixHsl(auroraFrom[1], auroraTo[1], eased)];
      auroraTo = [c0, c1];
      auroraTargetKey = nextKey;
      auroraFadeStart = now;
    }
    if (!auroraFadeStart) return { colors: auroraTo, fading: false };
    const progress = (now - auroraFadeStart) / AURORA_FADE_MS;
    if (progress >= 1) {
      auroraFrom = auroraTo;
      auroraFadeStart = 0;
      return { colors: auroraTo, fading: false };
    }
    const eased = progress * progress * (3 - 2 * progress);
    return {
      colors: [mixHsl(auroraFrom[0], auroraTo[0], eased), mixHsl(auroraFrom[1], auroraTo[1], eased)],
      fading: true,
    };
  }

  function aurora(w, h, now, accent, still) {
    auroraOutline(w, h);
    const dt = auroraLast ? Math.min((now - auroraLast) / 1000, 0.1) : 0;
    auroraLast = now;

    const { colors: [c0, c1], fading } = resolveAuroraColors(accent, now, still);
    const hasSound = !still && heard.some((level) => level > 0.002);

    if (still) {
      auroraBass = 0;
      auroraActive = 0;
    } else {
      const rawBass = Math.min(1, ((heard[0] ?? 0) + (heard[1] ?? 0) + (heard[2] ?? 0) + (heard[3] ?? 0)) / 4);
      const bassTarget = hasSound ? Math.min(1, rawBass ** 0.85) : 0;
      const bassTau = bassTarget > auroraBass ? 0.06 : 0.4;
      auroraBass += (bassTarget - auroraBass) * (1 - Math.exp(-dt / bassTau));
      const activeTarget = hasSound ? 1 : 0;
      const activeTau = activeTarget > auroraActive ? 0.18 : 0.65;
      auroraActive += (activeTarget - auroraActive) * (1 - Math.exp(-dt / activeTau));
      if (!hasSound && auroraBass < 0.003) auroraBass = 0;
      if (!hasSound && auroraActive < 0.003) auroraActive = 0;
      auroraPhase = (auroraPhase + (dt / AURORA_LAP_S) * auroraActive) % 1;
    }

    const active = still ? 0 : auroraActive;
    const bass = still ? 0 : auroraBass;
    const glowDepth = still ? 18 : 14 + (5 + 6 * bass) * active;
    const baseGlowAlpha = still ? 0.16 : 0.11 + (0.07 + 0.09 * bass) * active;
    const baseLineAlpha = still ? 0.56 : 0.42 + (0.2 + 0.14 * bass) * active;

    const grad = ensureAuroraGradient(w, h, c0, c1);
    const pair = [c0, c1];

    ctx.save();
    ctx.clip(auroraBorderPath);
    ctx.globalCompositeOperation = "lighter";

    // Soft inward glow falling off smoothly to pure black within ~24px.
    ctx.strokeStyle = grad;
    ctx.lineJoin = "round";
    for (let i = 0; i < AURORA_BANDS.length; i += 1) {
      const [f, weight] = AURORA_BANDS[i];
      ctx.lineWidth = Math.max(1.5, glowDepth * f * 2);
      ctx.globalAlpha = baseGlowAlpha * weight;
      ctx.stroke(auroraBorderPath);
    }

    // Two soft bright highlights travelling opposite sides with long tapered tails.
    if (active > 0.003) {
      const spanPx = AURORA_SPAN * auroraTotal;
      const stamps = Math.max(24, Math.min(180, Math.round(spanPx / 12)));
      const stampPeak = (0.14 + 0.06 * bass) * active;
      for (let k = 0; k < 2; k += 1) {
        const sprite = ensureAuroraSprite(k, pair[k]);
        const headU = auroraPhase + k * 0.5;
        for (let j = 0; j <= stamps; j += 1) {
          const offset = -AURORA_TAIL + (j / stamps) * AURORA_SPAN;
          const q = offset <= 0 ? Math.max(0, 1 + offset / AURORA_TAIL) : Math.max(0, 1 - offset / AURORA_LEAD);
          const alpha = q * q * stampPeak;
          if (alpha < 0.004) continue;
          const [px, py] = auroraPointAt(headU + offset);
          const rad = offset <= 0
            ? glowDepth * (0.45 + 0.65 * Math.sqrt(q))
            : glowDepth * (0.65 + 0.45 * q);
          ctx.globalAlpha = alpha;
          ctx.drawImage(sprite, px - rad, py - rad, rad * 2, rad * 2);
        }
      }
    }
    ctx.restore();

    // Crisp 1.5px line hugging the rounded window border, unclipped.
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    ctx.strokeStyle = grad;
    ctx.lineWidth = 1.5;
    ctx.lineJoin = "round";
    ctx.lineCap = "butt";
    ctx.globalAlpha = baseLineAlpha;
    ctx.stroke(auroraBorderPath);

    if (active > 0.003) {
      const linePeak = (0.42 + 0.2 * bass) * active;
      for (let k = 0; k < 2; k += 1) {
        const col = pair[k];
        const headU = auroraPhase + k * 0.5;
        for (let s = 0; s < AURORA_SEGS; s += 1) {
          const u0 = -AURORA_TAIL + (s / AURORA_SEGS) * AURORA_SPAN;
          const u1 = -AURORA_TAIL + ((s + 1) / AURORA_SEGS) * AURORA_SPAN;
          const mid = (u0 + u1) * 0.5;
          const q = mid <= 0 ? Math.max(0, 1 + mid / AURORA_TAIL) : Math.max(0, 1 - mid / AURORA_LEAD);
          const fall = mid <= 0 ? q ** 1.7 : q ** 1.4;
          const alpha = fall * linePeak;
          if (alpha < 0.006) continue;
          const segPx = (u1 - u0) * auroraTotal;
          const subSteps = Math.max(2, Math.ceil(segPx / 5));
          ctx.beginPath();
          for (let p = 0; p <= subSteps; p += 1) {
            const [px, py] = auroraPointAt(headU + u0 + ((u1 - u0) * p) / subSteps);
            if (p === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          const lift = q > 0.65 ? ((q - 0.65) / 0.35) * 0.09 : 0;
          ctx.strokeStyle = hslCss({
            h: col.h,
            s: col.neutral ? col.s : Math.min(0.98, col.s),
            l: Math.min(0.92, col.l + lift),
            neutral: col.neutral,
          });
          ctx.globalAlpha = alpha;
          ctx.stroke();
        }
      }
    }
    ctx.restore();

    return !still && (hasSound || auroraActive > 0.003 || auroraBass > 0.003 || fading);
  }

  let prevTheme = "";

  function draw(now) {
    frame = 0;
    const theme = document.body.dataset.theme;
    if (theme !== prevTheme) {
      if (theme === "constellation") auroraLast = 0;
      prevTheme = theme;
    }
    // About 60 frames a second is enough for Halo's arc and Constellation's rim.
    if (theme === "halo" && now - before < 15) {
      frame = requestAnimationFrame(draw);
      return;
    }
    if (theme === "constellation" && !auroraForce && !reduced.matches && auroraLast && now - auroraLast < 15) {
      frame = requestAnimationFrame(draw);
      return;
    }
    auroraForce = false;
    // Halo's stacked glow is soft, and costs too much at the full size of a 4K screen.
    const scale = Math.min(window.devicePixelRatio || 1, theme === "halo" ? 1 : 2);
    const w = window.innerWidth;
    const h = window.innerHeight;
    if (canvas.width !== Math.round(w * scale) || canvas.height !== Math.round(h * scale)) {
      canvas.width = Math.round(w * scale);
      canvas.height = Math.round(h * scale);
    }
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.clearRect(0, 0, w, h);
    if (!wanted()) return;
    if (theme === "constellation") {
      const still = reduced.matches;
      if (!still) ask();
      const busy = aurora(w, h, now, window.VinylAccent, still);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "source-over";
      if (still) return;
      if (busy) {
        frame = requestAnimationFrame(draw);
      } else {
        clearTimeout(rest);
        rest = setTimeout(listen, 200);
      }
      return;
    }
    ask();
    // Jump up with the sound, fall back gently.
    for (let i = 0; i < BANDS; i += 1) {
      const target = heard[i] ?? 0;
      levels[i] += (target - levels[i]) * (target > levels[i] ? 0.55 : 0.12);
    }
    const depth = Math.min(w, h) * 0.1;
    const time = now / 1000;
    if (theme === "halo") arc(w, h, now, window.VinylStage ?? window.VinylAccent);
    else {
      smooth(now);
      liquid(w, h, depth, time, window.VinylAccent);
    }
    ctx.globalAlpha = 1;
    // In silence the loop keeps drifting, slowly; Halo's arc stands still, and only the
    // sound is listened for. Redrawing at every refresh costs a lot.
    if (heard.some((level) => level > 0) || levels.some((level) => level > 0.004)) {
      frame = requestAnimationFrame(draw);
    } else if (theme !== "halo") {
      clearTimeout(rest);
      rest = setTimeout(wake, 50);
    } else {
      rest = setTimeout(listen, 200);
    }
  }

  async function listen() {
    const theme = document.body.dataset.theme;
    if (theme === "constellation" && reduced.matches) return;
    await ask();
    const active = theme === "constellation"
      ? heard.some((level) => level > 0.002)
      : heard.some((level) => level > 0);
    if (active || !wanted()) wake();
    else if (!frame) {
      clearTimeout(rest);
      rest = setTimeout(listen, 200);
    }
  }

  // Restart after a change of choice, size, cover or visibility; one extra frame
  // clears it.
  function wake() {
    clearTimeout(rest);
    auroraForce = true;
    if (!frame) frame = requestAnimationFrame(draw);
  }
  new MutationObserver(wake).observe(document.body, { attributeFilter: ["data-theme", "data-page"] });
  document.addEventListener("visibilitychange", wake);
  reduced.addEventListener("change", wake);
  window.addEventListener("resize", wake);
  art.addEventListener("load", wake); // pick() has its new colours by now.
  wake();
})();
