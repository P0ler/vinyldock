// Constellation theme: over the cover art, each sung word becomes a star joined
// to the one before by a bent line that draws itself. A new lyric line fades the
// old figure out and starts again. Load before themes.js.
(() => {
  const FONT = '"Segoe UI Variable Display", "Segoe UI", sans-serif';
  const PER_FIGURE = 7;
  const APPEAR_MS = 260;
  const FADE_MS = 420;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  let line = null; // { text, startMs, endMs, positionMs, playing }
  let receivedAt = 0;
  let figure = null; // { key, words, points, born: ms per shown word }
  let leaving = null; // { figure, since }
  let wordAt = -1e9; // When the newest word was sung; everything jumps to it.
  const view = { x: 0, y: 0, at: 0 }; // Where the figure has glided to, in screen shares.

  // 1 as a word is sung, dying away over about half a second.
  const kicked = () => (reduced.matches ? 0 : Math.exp(-(performance.now() - wordAt) / 260));

  // The figure leans towards the word being sung, so it is always on the move.
  function glide(time) {
    const now = performance.now();
    const step = 1 - Math.exp(-Math.min(now - view.at, 100) / 420);
    view.at = now;
    if (reduced.matches) return;
    const spot = figure?.points[figure.born.length - 1];
    const x = (spot ? (0.5 - spot.x) * 0.2 : 0) + Math.sin(time * 0.37) * 0.014;
    const y = (spot ? (0.5 - spot.y) * 0.13 : 0) + Math.sin(time * 0.53) * 0.012;
    view.x += (x - view.x) * step;
    view.y += (y - view.y) * step;
  }

  window.addEventListener("vinyldock:line", ({ detail }) => {
    line = detail?.text ? detail : null;
    receivedAt = performance.now();
  });

  const clamp = (x) => Math.min(Math.max(x, 0), 1);
  const ease = (x) => 1 - (1 - clamp(x)) ** 3;

  // Small seeded generator, so a line always draws the same shape.
  function random(seed) {
    let state = 2166136261;
    for (const char of seed) state = Math.imul(state ^ char.codePointAt(0), 16777619);
    return () => {
      state = Math.imul(state ^ (state >>> 15), 2246822507);
      state = Math.imul(state ^ (state >>> 13), 3266489909);
      return ((state ^= state >>> 16) >>> 0) / 4294967296;
    };
  }

  // Each line wanders its own way: a random start, then random steps that keep
  // clear of the earlier stars so their words do not collide.
  function layout(words) {
    const next = random(words.join(" "));
    const points = [];
    // The nearer of the two gaps that matter; above 1 means the labels are clear.
    const room = (a) => Math.min(...points.map((b) => Math.max(Math.abs(a.x - b.x) / 0.2, Math.abs(a.y - b.y) / 0.24)), 9);
    for (let i = 0; i < words.length; i += 1) {
      const last = points.at(-1);
      let best = null;
      for (let attempt = 0; attempt < 30; attempt += 1) {
        const angle = next() * Math.PI * 2;
        const reach = 0.22 + next() * 0.3;
        const spot = last
          ? { x: clamp(last.x + Math.cos(angle) * reach), y: clamp(last.y + Math.sin(angle) * reach * 1.3) }
          : { x: 0.1 + next() * 0.8, y: 0.1 + next() * 0.8 };
        spot.x = Math.min(Math.max(spot.x, 0.08), 0.92);
        if (!best || room(spot) > room(best)) best = spot;
        if (room(best) >= 1) break;
      }
      // Some joins are straight, the rest bend at their own height.
      best.bend = next() < 0.35 ? 0 : 0.25 + next() * 0.5;
      points.push(best);
    }
    return points;
  }

  // Lyric sources time whole lines, so each word's start is estimated: the line's
  // own length, shared out by syllables and capped across instrumental breaks.
  function schedule(words) {
    // Real word timings, when the lyrics have them.
    if (line?.words?.length) {
      return line.words.map((word, i) => ({
        start: word.timeMs - line.startMs,
        length: Math.max((line.words[i + 1]?.timeMs ?? Math.min(line.endMs, word.timeMs + 700)) - word.timeMs, 1),
      }));
    }
    const beats = words.map((word) => {
      const bare = word.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, "");
      const vowels = bare.match(/[aeiouyàáâäãåæèéêëìíîïòóôöõøùúûü]+/g);
      const count = vowels ? vowels.length : Math.max(1, bare.length * 0.45);
      return count + 0.35 + (/[,.;:!?…]$/.test(word) ? 0.6 : 0);
    });
    const total = beats.reduce((sum, beat) => sum + beat, 0);
    const room = line ? (line.endMs - line.startMs) * 0.96 : Infinity;
    const span = Math.max(1, Math.min(room, total * 390 + 300));
    let used = 0;
    return beats.map((beat) => {
      const start = (used / total) * span;
      used += beat;
      return { start, length: (beat / total) * span };
    });
  }

  function sungIndex(words) {
    if (reduced.matches) return words.length - 1;
    const elapsed = line.positionMs - line.startMs + (line.playing ? performance.now() - receivedAt : 0);
    return Math.max(schedule(words).findLastIndex((word) => word.start <= elapsed), 0);
  }

  function update() {
    // Only real lyrics make stars: during intros and pauses the cover stands alone.
    const spoken = line?.words?.map((word) => word.text) ?? (line?.text ?? "").split(/\s+/);
    const words = spoken.filter((word) => line?.words || /[\p{L}\p{N}]/u.test(word));
    if (words.length === 0) {
      if (figure) leaving = { figure, since: performance.now() };
      figure = null;
      return;
    }
    let index = Math.min(sungIndex(words), words.length - 1);
    // Long lines are shown as several figures in turn.
    const page = Math.floor(index / PER_FIGURE);
    const shown = words.slice(page * PER_FIGURE, (page + 1) * PER_FIGURE);
    index -= page * PER_FIGURE;
    const key = `${line.startMs}|${shown.join(" ")}`;
    const now = performance.now();
    if (key !== figure?.key) {
      if (figure) leaving = { figure, since: now };
      const first = page * PER_FIGURE;
      figure = { key, words: shown, points: layout(shown), born: [], times: schedule(words).slice(first, first + PER_FIGURE) };
    }
    // Words that have been sung stay; seeking back removes the later ones.
    figure.born.length = Math.min(figure.born.length, index + 1);
    if (figure.born.length <= index) wordAt = now;
    while (figure.born.length <= index) {
      figure.born.push(reduced.matches ? 0 : now - (figure.born.length < index ? APPEAR_MS : 0));
    }
  }

  // Draws a three-part bent line from a to b, up to the given fraction.
  function connect(ctx, a, b, share) {
    const dx = b.x - a.x;
    const mid = a.y + (b.y - a.y) * b.bend;
    const path = b.bend ? [a, { x: a.x + dx * 0.28, y: mid }, { x: a.x + dx * 0.66, y: mid }, b] : [a, b];
    const lengths = path.slice(1).map((p, i) => Math.hypot(p.x - path[i].x, p.y - path[i].y));
    let left = lengths.reduce((sum, length) => sum + length, 0) * share;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    for (let i = 0; i < lengths.length && left > 0; i += 1) {
      const part = Math.min(left / Math.max(lengths[i], 1), 1);
      ctx.lineTo(path[i].x + (path[i + 1].x - path[i].x) * part, path[i].y + (path[i + 1].y - path[i].y) * part);
      left -= lengths[i];
    }
    ctx.stroke();
  }

  // Four-point twinkle on the word being sung.
  function sparkle(ctx, x, y, size) {
    ctx.beginPath();
    for (let point = 0; point < 8; point += 1) {
      const angle = (point * Math.PI) / 4;
      const reach = point % 2 ? size * 0.18 : size;
      ctx.lineTo(x + Math.cos(angle) * reach, y + Math.sin(angle) * reach);
    }
    ctx.fill();
  }

  function drawFigure(ctx, w, h, shape, alpha) {
    const top = h * 0.23;
    const height = Math.max(h * 0.8 - top - 40, 120);
    const count = shape.born.length;
    if (count === 0) return;
    const now = performance.now();
    // A new figure slides in; an old one keeps going as it fades. Each star
    // also floats a little by itself.
    const still = reduced.matches;
    const enter = still ? 0 : (1 - ease((now - shape.born[0]) / 600)) * w * 0.07;
    const exit = still ? 0 : (1 - alpha) * -w * 0.09;
    const swell = 1 + 0.025 * kicked();
    const float = (i, speed) => (still ? 0 : Math.sin((now / 1000) * speed + i * 2.3) * h * 0.007);
    const points = shape.points.map((p, i) => ({
      x: w / 2 + (p.x - 0.5) * w * swell + view.x * w + enter + exit + float(i, 1.1),
      y: top + height / 2 + (p.y - 0.5) * height * swell + view.y * h + float(i + 3, 0.9),
      bend: p.bend,
    }));
    const size = Math.max(22, Math.min(w * 0.032, h * 0.056, 64));
    ctx.strokeStyle = "#eef1ff";
    ctx.lineWidth = 1.3;
    for (let i = 1; i < count; i += 1) {
      ctx.globalAlpha = alpha * Math.max(0.75 - (count - 1 - i) * 0.08, 0.28);
      connect(ctx, points[i - 1], points[i], 1);
    }
    // The line runs ahead, arriving as the next word is sung.
    if (count < points.length && !reduced.matches) {
      const sung = shape.times[count - 1].length;
      ctx.globalAlpha = alpha * 0.75;
      connect(ctx, points[count - 1], points[count], clamp((now - shape.born[count - 1]) / sung));
    }
    for (let i = 0; i < count; i += 1) {
      const age = count - 1 - i;
      const shown = ease((now - shape.born[i]) / APPEAR_MS);
      if (shown <= 0) continue;
      const { x, y } = points[i];
      const current = age === 0;
      ctx.save();
      ctx.globalAlpha = alpha * shown * Math.max(1 - age * 0.2, 0.35);
      ctx.shadowColor = "#cfe0ff";
      ctx.shadowBlur = current ? 22 : 6;
      ctx.fillStyle = "#fff";
      if (current) sparkle(ctx, x, y, 8 + 10 * (1 - shown) + Math.sin(now / 130) * 1.5);
      else sparkle(ctx, x, y, 4);
      // Older words dim and soften; their size does not change.
      ctx.globalAlpha = alpha * shown * (current ? 1 : Math.max(0.7 - (age - 1) * 0.2, 0.18));
      if (age > 1) ctx.filter = `blur(${Math.min((age - 1) * 0.8, 2.4)}px)`;
      // The sung word pops as it arrives.
      ctx.font = `600 ${size * (current ? 1 + 0.22 * kicked() : 1)}px ${FONT}`;
      ctx.shadowColor = current ? "rgba(255,255,255,0.7)" : "rgba(0,0,0,0.75)";
      ctx.shadowBlur = current ? 16 : 8;
      const width = ctx.measureText(shape.words[i]).width;
      const left = Math.min(Math.max(x - width / 2, 16), Math.max(w - width - 16, 16));
      ctx.textAlign = "left";
      // Above the star in the upper half of the figure, below it in the lower.
      const rise = shape.points[i].y < 0.5 ? -size * 0.55 : size * 1.05;
      ctx.fillText(shape.words[i], left, y + rise + (1 - shown) * 10, w - 32);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }

  // The cover flows like water: it is drawn aside, then put back in thin strips,
  // each pushed a little by slow crossing waves; first rows, then columns.
  const still = document.createElement("canvas");
  const swayed = document.createElement("canvas");
  const STRIP = 4;

  function flow(ctx, w, h, time, paint) {
    if (reduced.matches) return paint(ctx);
    const k = Math.min(ctx.getTransform().a, 1.5);
    const [wide, high] = [Math.round(w * k), Math.round(h * k)];
    for (const canvas of [still, swayed]) {
      if (canvas.width !== wide || canvas.height !== high) [canvas.width, canvas.height] = [wide, high];
    }
    const from = still.getContext("2d");
    from.setTransform(k, 0, 0, k, 0, 0);
    paint(from);
    const kick = kicked();
    const amp = wide * (0.0016 + 0.011 * kick);
    const wave = (at, speed, length) => Math.sin(at / length + time * speed - kick * 2.5);
    const mid = swayed.getContext("2d");
    // Underneath, so that no edge shows where a strip has moved off.
    mid.drawImage(still, 0, 0);
    for (let y = 0; y < high; y += STRIP) {
      const u = y / high;
      const dx = amp * (wave(u, 1.15, 0.055) + 0.6 * wave(u, -0.7, 0.023));
      mid.drawImage(still, 0, y, wide, STRIP, dx, y, wide, STRIP);
    }
    ctx.drawImage(swayed, 0, 0, w, h);
    for (let x = 0; x < wide; x += STRIP) {
      const u = x / wide;
      const dy = amp * (wave(u, 0.95, 0.045) + 0.6 * wave(u, -1.4, 0.019));
      // A hair wider than a strip, so no seam shows between them.
      ctx.drawImage(swayed, x, 0, STRIP, high, x / k, dy / k, STRIP / k + 0.5, h);
    }
    if (kick > 0.04) {
      // A flash of the picture, thrown outward.
      const out = 0.03 * (1.3 - kick);
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      ctx.globalAlpha = 0.13 * kick;
      ctx.drawImage(swayed, -w * out, -h * out, w * (1 + out * 2), h * (1 + out * 2));
      ctx.restore();
    }
  }

  function picture(ctx, art, w, h, time) {
    const zoom = 1.08 + 0.02 * Math.sin(time * 0.11) + 0.035 * kicked();
    const scale = Math.max(w / art.naturalWidth, h / art.naturalHeight) * zoom;
    const width = art.naturalWidth * scale;
    const height = art.naturalHeight * scale;
    ctx.imageSmoothingQuality = "high";
    // Shifts against the figure, which gives the two some depth.
    const x = (w - width) / 2 - view.x * w * 0.12;
    // Album covers fill even a full screen; the flow hides some softness.
    if (scale <= 4.2) {
      ctx.drawImage(art, x, (h - height) / 2 - view.y * h * 0.12, width, height);
    } else {
      // Too small to fill the screen sharply (videos, unknown songs): a dim
      // backdrop with the picture itself at a size it can hold.
      ctx.save();
      ctx.filter = "blur(40px) brightness(0.55)";
      ctx.drawImage(art, x, (h - height) / 2, width, height);
      ctx.restore();
      const fit = Math.min((h * 0.62) / art.naturalHeight, (w * 0.62) / art.naturalWidth, 3.5);
      const fw = art.naturalWidth * fit;
      const fh = art.naturalHeight * fit;
      ctx.drawImage(art, (w - fw) / 2, (h - fh) / 2, fw, fh);
    }
  }

  function backdrop(ctx, w, h, time) {
    ctx.fillStyle = "#05060c";
    ctx.fillRect(0, 0, w, h);
    const art = document.getElementById("art");
    if (art && !art.hidden && art.complete && art.naturalWidth) {
      flow(ctx, w, h, time, (to) => picture(to, art, w, h, time));
    }
    const shade = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.2, w / 2, h / 2, Math.max(w, h) * 0.7);
    shade.addColorStop(0, "rgba(6,8,18,0.08)");
    shade.addColorStop(1, "rgba(4,5,12,0.44)");
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, w, h);
    rim(ctx, w, h, time);
  }

  // A thin lit line around the screen, like the laptop's edge in the reference.
  function rim(ctx, w, h, time) {
    const breathe = line?.playing && !reduced.matches ? 0.85 + 0.15 * Math.sin(time * 3) : 0.85;
    ctx.save();
    ctx.beginPath();
    // Windows rounds the window's own corners by about this much.
    ctx.roundRect(1, 1, w - 2, h - 2, 8);
    ctx.globalAlpha = breathe;
    const tint = window.VinylAccent?.[0] ?? "#6fb2ff";
    ctx.shadowColor = tint;
    ctx.shadowBlur = 9;
    ctx.strokeStyle = tint;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();
  }

  function draw(ctx, w, h, time) {
    update();
    glide(time);
    backdrop(ctx, w, h, time);
    if (leaving) {
      const gone = (performance.now() - leaving.since) / FADE_MS;
      if (gone >= 1 || reduced.matches) leaving = null;
      else drawFigure(ctx, w, h, leaving.figure, 1 - ease(gone));
    }
    if (figure) drawFigure(ctx, w, h, figure, 1);
  }

  window.VinylScenes = Object.assign(window.VinylScenes || {}, { constellation: draw });
})();
