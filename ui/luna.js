// Luna: the line being sung on the left, the sung word jumping larger, and the
// cover in a white halo on the right. The backdrop moves between grey silk, a
// mirror-ball party and near dark, each with its own lettering. Load before themes.js.
(() => {
  const FONT = '"Inter", "Segoe UI Variable Display", "Segoe UI", "Arial", sans-serif';
  const LINE_IN_MS = 380;
  const SWITCH_MS = 800;
  const SCENE_MS = 8000; // About how long each backdrop stays.
  const SCENES = ["silk", "party", "silk", "dark"];
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");

  const clamp = (t) => Math.min(Math.max(t, 0), 1);
  const ease = (t) => 1 - (1 - clamp(t)) ** 3;
  const noise = (n) => {
    const x = Math.sin(n * 127.1 + 11.7) * 43758.5453;
    return x - Math.floor(x);
  };

  let line = null; // { text, words, startMs, endMs, positionMs, playing, nextText }
  let before = ""; // The line sung last.
  let receivedAt = 0;
  let lineAt = 0;
  let scene = "silk";
  let last = "silk"; // The backdrop being left.
  let sceneAt = -1e9;

  window.addEventListener("vinyldock:line", ({ detail }) => {
    const next = detail?.text ? detail : null;
    receivedAt = performance.now();
    if (next && next.startMs !== line?.startMs) {
      before = line?.text ?? "";
      lineAt = receivedAt;
      const wanted = SCENES[Math.floor(next.startMs / SCENE_MS) % SCENES.length];
      if (wanted !== scene) [last, scene, sceneAt] = [scene, wanted, receivedAt];
    }
    line = next;
  });

  let song = "";
  window.addEventListener("vinyldock:track", ({ detail }) => {
    const name = detail ? `${detail.title}|${detail.artist}` : "";
    if (!name || name === song) return;
    song = name;
    before = "";
    [last, scene, sceneAt] = [scene, "silk", performance.now()];
  });

  // ---- Backdrops ----

  // Worked out point by point on a small canvas, then stretched, which is soft.
  const small = document.createElement("canvas");
  small.width = 192;
  small.height = 108;
  const silkCtx = small.getContext("2d");
  const cloth = silkCtx.createImageData(small.width, small.height);

  // Folds of grey cloth hanging and slowly moving. `bright` is 0 to 1.
  function silk(ctx, w, h, time, bright) {
    const { data } = cloth;
    const t = time * 1.6;
    let i = 0;
    for (let y = 0; y < small.height; y += 1) {
      const v = (y / small.height) * 1.8;
      for (let x = 0; x < small.width; x += 1) {
        const u = (x / small.width) * 3.2;
        const wx = u + 0.55 * Math.sin(v * 2.1 + t * 0.23) + 0.22 * Math.sin(v * 4.7 - t * 0.31 + u);
        const wy = v + 0.45 * Math.sin(u * 1.7 - t * 0.19);
        const fold =
          0.55 * Math.sin(wx * 3.4 + 1.7 * Math.sin(wy * 2.3 + t * 0.11)) +
          0.27 * Math.sin(wx * 7.3 - wy * 1.9 + t * 0.17) +
          0.18 * Math.sin((wx + wy) * 2.2 - t * 0.09);
        const light = (14 + 150 * clamp(fold * 0.62 + 0.45) ** 2) * bright;
        data[i] = light;
        data[i + 1] = light;
        data[i + 2] = light * 1.03;
        data[i + 3] = 255;
        i += 4;
      }
    }
    silkCtx.putImageData(cloth, 0, 0);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(small, 0, 0, w, h);
  }

  // A soft round patch of light.
  function glow(ctx, x, y, rx, ry, color) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(rx, ry);
    const fill = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    fill.addColorStop(0, color);
    fill.addColorStop(1, color.replace(/[\d.]+\)$/, "0)"));
    ctx.fillStyle = fill;
    ctx.fillRect(-1, -1, 2, 2);
    ctx.restore();
  }

  const TINTS = ["#ffffff", "#d9c8ff", "#ffffff", "#9fdcff", "#ffc2ea", "#8b78e0"];
  const FACETS = [320, 195, 48, 265, 215];

  function party(ctx, w, h, time) {
    ctx.fillStyle = "#08050f";
    ctx.fillRect(0, 0, w, h);
    const cx = w * 0.3;
    const cy = h * 0.17;
    const r = Math.min(w, h) * 0.085;
    glow(ctx, cx, cy, w * 0.34, h * 0.42, "rgba(105,80,170,0.55)");

    // Dots of light thrown round the room in turning rings.
    for (let ring = 1; ring <= 11; ring += 1) {
      const far = r + ring * ring * w * 0.0042 + ring * r * 0.3;
      const count = 10 + ring * 5;
      for (let i = 0; i < count; i += 1) {
        const id = ring * 61 + i;
        const angle = (i / count) * Math.PI * 2 + time * 0.16 * (ring % 2 ? 1 : 0.7) + noise(id) * 0.12;
        const x = cx + Math.cos(angle) * far;
        const y = cy + Math.sin(angle) * far * 0.66;
        if (x < -20 || x > w + 20 || y < -20 || y > h * 0.8) continue;
        const size = w * (0.0016 + 0.00042 * ring);
        ctx.globalAlpha = (0.16 + 0.74 * Math.abs(Math.sin(time * (0.7 + noise(id + 3)) + id))) * (1 - ring * 0.045);
        ctx.fillStyle = TINTS[id % TINTS.length];
        ctx.beginPath();
        ctx.ellipse(x, y, size * 1.5, size * 0.8, angle + Math.PI / 2, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // The ball: rows of bright tiles, turning.
    ctx.globalAlpha = 1;
    ctx.strokeStyle = "#cfc8e855";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx, 0);
    ctx.lineTo(cx, cy - r);
    ctx.stroke();
    ctx.fillStyle = "#1a1228";
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    const rows = 11;
    for (let row = 0; row < rows; row += 1) {
      const top = -Math.PI / 2 + (row * Math.PI) / rows;
      const bottom = top + Math.PI / rows;
      const [y0, y1] = [Math.sin(top) * r, Math.sin(bottom) * r];
      const half = Math.cos((top + bottom) / 2) * r;
      const count = Math.max(6, Math.round((half / r) * 20));
      for (let i = 0; i < count; i += 1) {
        const a = (i / count) * Math.PI * 2 + time * 0.55;
        const b = a + (Math.PI * 2) / count;
        const mid = (a + b) / 2;
        if (Math.cos(mid) <= 0) continue; // The far side.
        const id = row * 37 + i;
        const flash = Math.max(0, Math.sin(time * 2.6 + noise(id) * 40)) ** 4;
        const light = 30 + Math.cos(mid - 0.6) * 30 + noise(id + 5) * 24 + flash * 45;
        ctx.fillStyle = `hsl(${FACETS[id % FACETS.length]} ${45 + noise(id + 9) * 50}% ${Math.min(light, 96)}%)`;
        const x0 = Math.sin(a) * half;
        const x1 = Math.sin(b) * half;
        ctx.fillRect(cx + x0 + 0.5, cy + y0 + 0.5, Math.max(x1 - x0 - 1, 0), Math.max(y1 - y0 - 1, 0));
      }
    }
    glow(ctx, cx - r * 0.3, cy + r * 0.2, r * 1.1, r * 1.1, "rgba(255,240,255,0.55)");

    // The lit purple floor.
    glow(ctx, w * 0.36, h * 0.83, w * 0.55, h * 0.11, "rgba(132,82,255,0.85)");
    glow(ctx, w * 0.36, h * 0.83, w * 0.36, h * 0.025, "rgba(220,200,255,0.8)");
    ctx.fillStyle = "#c9b4ff";
    for (let i = 0; i < 120; i += 1) {
      const depth = noise(i + 40);
      const x = (((noise(i + 41) * w + time * (6 + depth * 26)) % w) + w) % w;
      ctx.globalAlpha = 0.12 + 0.5 * depth;
      ctx.fillRect(x, h * (0.81 + 0.17 * depth), 3 + depth * 12, 1 + depth * 2.5);
    }
    ctx.globalAlpha = 1;
  }

  function paint(kind, ctx, w, h, time) {
    if (kind === "party") party(ctx, w, h, time);
    else silk(ctx, w, h, time, kind === "dark" ? 0.3 : 1);
  }

  // ---- The cover ----

  function cover(ctx, w, h) {
    const art = document.getElementById("art");
    const side = Math.min(h * 0.58, w * 0.35);
    const x = w * 0.775 - side / 2;
    const y = h * 0.47 - side / 2;
    const round = side * 0.05;
    const rim = side * 0.028;
    ctx.save();
    // A solid white edge that spreads into a wide halo.
    ctx.shadowColor = "#fff";
    ctx.fillStyle = "#fff";
    for (const blur of [side * 0.38, side * 0.2, side * 0.08]) {
      ctx.shadowBlur = blur;
      ctx.beginPath();
      ctx.roundRect(x - rim, y - rim, side + rim * 2, side + rim * 2, round + rim);
      ctx.fill();
    }
    ctx.shadowColor = "transparent";
    ctx.beginPath();
    ctx.roundRect(x, y, side, side, round);
    ctx.fillStyle = "#1b1b1f";
    ctx.fill();
    ctx.clip();
    if (art && !art.hidden && art.complete && art.naturalWidth) {
      const cut = Math.min(art.naturalWidth, art.naturalHeight);
      ctx.drawImage(art, (art.naturalWidth - cut) / 2, (art.naturalHeight - cut) / 2, cut, cut, x, y, side, side);
    } else {
      ctx.fillStyle = "#ffffff99";
      ctx.font = `600 ${side * 0.3}px ${FONT}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("♪", x + side / 2, y + side / 2);
    }
    ctx.restore();
  }

  // ---- The words ----

  // Rows of word numbers no wider than `width`.
  function wrap(ctx, texts, width) {
    const rows = [[]];
    texts.forEach((text, i) => {
      const row = rows[rows.length - 1];
      const wider = [...row.map((j) => texts[j]), text].join(" ");
      if (row.length && ctx.measureText(wider).width > width) rows.push([i]);
      else row.push(i);
    });
    return rows;
  }

  // Each word of the line and when it starts, in ms from the line's start.
  // Without word timings the starts are guessed from the letters.
  function words() {
    if (line.words?.length) {
      return line.words
        .map((word) => ({ text: word.text.trim(), at: word.timeMs - line.startMs }))
        .filter((word) => word.text);
    }
    const list = line.text.split(/\s+/).filter(Boolean);
    const total = list.reduce((sum, text) => sum + text.length + 1.5, 0);
    const span = Math.max(Math.min(line.endMs - line.startMs, total * 115), 1);
    let done = 0;
    return list.map((text) => {
      const word = { text, at: (done / total) * span };
      done += text.length + 1.5;
      return word;
    });
  }

  // A neighbouring line: small, faint and a little out of focus.
  function aside(ctx, text, x, y, size, width, alpha, upward) {
    if (!text) return;
    ctx.save();
    ctx.font = `700 ${size}px ${FONT}`;
    ctx.letterSpacing = `${-size * 0.02}px`;
    ctx.filter = `blur(${size * 0.04}px)`;
    ctx.fillStyle = "#fff";
    ctx.shadowColor = "rgba(0,0,0,0.7)";
    ctx.shadowBlur = size * 0.4;
    ctx.globalAlpha = alpha;
    ctx.textAlign = "center";
    const texts = text.split(/\s+/);
    const rows = wrap(ctx, texts, width).slice(0, 2);
    rows.forEach((row, r) => {
      const at = upward ? r - (rows.length - 1) : r;
      ctx.fillText(row.map((i) => texts[i]).join(" "), x, y + at * size * 1.1);
    });
    ctx.restore();
  }

  // One word in the backdrop's lettering. `current` is the word being sung.
  function letter(ctx, text, size, style, current, shine) {
    ctx.lineJoin = "round";
    if (style === "dark" && !current) {
      // Hollow letters with an echo underneath.
      ctx.strokeStyle = "#e9e9ef";
      ctx.lineWidth = Math.max(size * 0.022, 1);
      const alpha = ctx.globalAlpha;
      ctx.globalAlpha = alpha * 0.3;
      ctx.strokeText(text, 0, size * 0.075);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = "#101014";
      ctx.fillText(text, 0, 0);
      ctx.strokeText(text, 0, 0);
      return;
    }
    if (style === "party") {
      // Glassy letters that take on the colours of the lights.
      ctx.shadowColor = "rgba(25,0,60,0.95)";
      ctx.shadowBlur = size * 0.35;
      ctx.fillStyle = shine;
      ctx.fillText(text, 0, 0);
      ctx.shadowColor = "transparent";
      ctx.strokeStyle = "#ffffffcc";
      ctx.lineWidth = Math.max(size * 0.012, 0.8);
      ctx.strokeText(text, 0, 0);
      return;
    }
    ctx.shadowColor = current ? "rgba(255,255,255,0.75)" : "rgba(0,0,0,0.65)";
    ctx.shadowBlur = size * 0.28;
    ctx.fillStyle = "#fff";
    ctx.fillText(text, 0, 0);
  }

  function lyrics(ctx, w, h, now, style) {
    const x = w * 0.305;
    const y = h * 0.5;
    const width = w * 0.47;
    const list = words();
    const texts = list.map((word) => word.text);
    let size = Math.min(w * 0.052, h * 0.11);
    let rows;
    ctx.save();
    for (;;) {
      ctx.font = `800 ${size}px ${FONT}`;
      ctx.letterSpacing = `${-size * 0.03}px`;
      rows = wrap(ctx, texts, width);
      if (rows.length <= 3 || size <= 20) break;
      size *= 0.92;
    }
    const arrived = reduced.matches ? 1 : ease((now - lineAt) / LINE_IN_MS);
    const elapsed = line.positionMs - line.startMs + (line.playing ? now - receivedAt : 0);
    const current = list.findLastIndex((word) => word.at <= elapsed);
    const turned = current < 0 || reduced.matches ? 1 : ease((elapsed - list[current].at) / 200);
    // The sung word jumps out; the one before settles back.
    const grow = (i) => {
      if (reduced.matches) return 1;
      if (i === current) return 0.9 + 0.4 * turned;
      if (i === current - 1) return 1.3 - 0.3 * turned;
      return i < current ? 1 : 0.9;
    };
    const gap = size * 1.16;
    const half = (rows.length * gap) / 2;
    const lift = (1 - arrived) * size * 1.2;

    aside(ctx, before, x, y - half - size * 0.3 + lift, size * 0.5, width * 0.98, 0.42 * arrived, true);
    aside(ctx, line.nextText, x, y + half + size * 0.55 + lift, size * 0.5, width * 0.98, 0.36 * arrived, false);

    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    ctx.font = `800 ${size}px ${FONT}`;
    ctx.letterSpacing = `${-size * 0.03}px`;
    const space = size * 0.24;
    rows.forEach((row, r) => {
      // Each word takes the room it has right now, so no gaps open between them.
      const widths = row.map((i) => ctx.measureText(texts[i]).width * grow(i));
      let left = x - (widths.reduce((sum, one) => sum + one, 0) + space * (row.length - 1)) / 2;
      const baseline = y - half + (r + 0.5) * gap + size * 0.34 + lift;
      row.forEach((i, at) => {
        ctx.save();
        ctx.translate(left, baseline);
        ctx.scale(grow(i), grow(i));
        ctx.globalAlpha = arrived * (i <= current || reduced.matches ? 1 : 0.62);
        if (style === "party") {
          const own = ctx.createLinearGradient(0, -size, widths[at] / grow(i), size * 0.2);
          own.addColorStop(0, i % 2 ? "#ffffff" : "#c3adff");
          own.addColorStop(0.55, "#ffffff");
          own.addColorStop(1, i % 2 ? "#8fd6ff" : "#ffbfe8");
          letter(ctx, texts[i], size, style, i === current, own);
        } else {
          letter(ctx, texts[i], size, style, i === current, "#fff");
        }
        ctx.restore();
        left += widths[at] + space;
      });
    });
    ctx.restore();
  }

  const layer = document.createElement("canvas");

  function luna(ctx, w, h, time) {
    const now = performance.now();
    const mixed = reduced.matches ? 1 : ease((now - sceneAt) / SWITCH_MS);
    ctx.save();
    if (mixed < 1) {
      paint(last, ctx, w, h, time);
      const [wide, high] = [Math.round(w), Math.round(h)];
      if (layer.width !== wide || layer.height !== high) [layer.width, layer.height] = [wide, high];
      paint(scene, layer.getContext("2d"), wide, high, time);
      ctx.globalAlpha = mixed;
      ctx.drawImage(layer, 0, 0, w, h);
    } else {
      paint(scene, ctx, w, h, time);
    }
    ctx.restore();
    // Darker round the edges, so the words and cover stand out.
    const shade = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.35, w / 2, h / 2, Math.max(w, h) * 0.66);
    shade.addColorStop(0, "rgba(0,0,0,0.12)");
    shade.addColorStop(1, "rgba(0,0,0,0.78)");
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, w, h);
    cover(ctx, w, h);
    if (line) lyrics(ctx, w, h, now, scene); // No lyrics: just the cover.
  }

  window.VinylScenes = Object.assign(window.VinylScenes || {}, { luna });
})();
