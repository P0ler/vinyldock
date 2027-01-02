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
  const BARE = new Set(["kinetic", "luna", "rainy"]);
  const wanted = () =>
    !document.hidden && !reduced.matches && !BARE.has(document.body.dataset.theme) && !window.VinylCovered?.();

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

  const EDGES = {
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
    // Kinetic Stage, Luna and Rainy Night keep the screen's edge clean.
    kinetic() {},
    luna() {},
    // Rainy Night: nothing round the pane, the rain is enough.
    rainy() {},
  };

  function draw(now) {
    frame = 0;
    const theme = document.body.dataset.theme;
    // About 60 frames a second is enough for Halo's arc on a faster screen.
    if (theme === "halo" && now - before < 15) {
      frame = requestAnimationFrame(draw);
      return;
    }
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
    ask();
    // Jump up with the sound, fall back gently.
    for (let i = 0; i < BANDS; i += 1) {
      const target = heard[i] ?? 0;
      levels[i] += (target - levels[i]) * (target > levels[i] ? 0.55 : 0.12);
    }
    const depth = Math.min(w, h) * 0.1;
    const time = now / 1000;
    const edge = EDGES[theme];
    if (theme === "halo") arc(w, h, now, window.VinylStage ?? window.VinylAccent);
    else if (!edge) {
      smooth(now);
      liquid(w, h, depth, time, window.VinylAccent);
    }
    for (const [x, y, turn, length] of [[0, 0, 0, w], [w, 0, 1, h], [w, h, 2, w], [0, h, 3, h]]) {
      if (!edge) break;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate((turn * Math.PI) / 2);
      edge(length, depth, time, window.VinylAccent, turn);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
    // In silence the loop keeps drifting, slowly; the other edges stand still, and only the
    // sound is listened for. Redrawing at every refresh costs a lot.
    if (heard.some((level) => level > 0) || levels.some((level) => level > 0.004)) {
      frame = requestAnimationFrame(draw);
    } else if (!edge && theme !== "halo") {
      clearTimeout(rest);
      rest = setTimeout(wake, 50);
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
  new MutationObserver(wake).observe(document.body, { attributeFilter: ["data-theme", "data-page"] });
  document.addEventListener("visibilitychange", wake);
  reduced.addEventListener("change", wake);
  window.addEventListener("resize", wake);
  art.addEventListener("load", wake); // pick() has its new colours by now.
  wake();
})();
