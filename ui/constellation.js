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

  // Stars step from the upper right down to the left, alternating high and low.
  function layout(words) {
    const next = random(words.join(" "));
    const last = Math.max(words.length - 1, 1);
    return words.map((_, i) => {
      const along = words.length === 1 ? 0.5 : i / last;
      const zig = i % 2 ? 0.3 : -0.12; // Far apart, so neighbours never collide.
      return {
        x: clamp(0.84 - along * 0.68 + (next() - 0.5) * 0.08),
        y: clamp(0.12 + along * 0.55 + zig + (next() - 0.5) * 0.12),
      };
    });
  }

  // Lyric sources time whole lines, so word timing is estimated from word length.
  function sungIndex(words) {
    if (reduced.matches) return words.length - 1;
    const elapsed = line.positionMs - line.startMs + (line.playing ? performance.now() - receivedAt : 0);
    const letters = words.reduce((sum, word) => sum + word.length + 2, 0);
    const span = Math.min(line.endMs - line.startMs, letters * 115);
    let reached = (Math.max(elapsed, 0) / Math.max(span, 1)) * letters;
    const index = words.findIndex((word) => (reached -= word.length + 2) < 0);
    return index < 0 ? words.length - 1 : index;
  }

  function update() {
    // Only real lyrics make stars: during intros and pauses the cover stands alone.
    const words = (line?.text ?? "").split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word));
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
      figure = { key, words: shown, points: layout(shown), born: [] };
    }
    // Words that have been sung stay; seeking back removes the later ones.
    figure.born.length = Math.min(figure.born.length, index + 1);
    while (figure.born.length <= index) {
      figure.born.push(reduced.matches ? 0 : now - (figure.born.length < index ? APPEAR_MS : 0));
    }
  }

  // Draws a three-part bent line from a to b, up to the given fraction.
  function connect(ctx, a, b, share) {
    const dx = b.x - a.x;
    const mid = a.y + (b.y - a.y) * 0.5;
    const path = [a, { x: a.x + dx * 0.28, y: mid }, { x: a.x + dx * 0.66, y: mid }, b];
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
    const points = shape.points.map((p) => ({ x: p.x * w, y: top + p.y * height }));
    const count = shape.born.length;
    if (count === 0) return;
    const now = performance.now();
    const size = Math.max(22, Math.min(w * 0.032, h * 0.056, 64));
    ctx.strokeStyle = "#eef1ff";
    ctx.lineWidth = 1.3;
    for (let i = 1; i < count; i += 1) {
      ctx.globalAlpha = alpha * Math.max(0.75 - (count - 1 - i) * 0.08, 0.28);
      connect(ctx, points[i - 1], points[i], 1);
    }
    // The line runs ahead, arriving as the next word is sung.
    if (count < points.length && !reduced.matches) {
      const sung = (shape.words[count - 1].length + 2) * 115;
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
      ctx.font = `600 ${size}px ${FONT}`;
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

  function backdrop(ctx, w, h, time) {
    ctx.fillStyle = "#05060c";
    ctx.fillRect(0, 0, w, h);
    const art = document.getElementById("art");
    if (art && !art.hidden && art.complete && art.naturalWidth) {
      const zoom = 1.04 + 0.025 * Math.sin(time * 0.11);
      const scale = Math.max(w / art.naturalWidth, h / art.naturalHeight) * zoom;
      const width = art.naturalWidth * scale;
      const height = art.naturalHeight * scale;
      ctx.imageSmoothingQuality = "high";
      const x = (w - width) / 2 + Math.sin(time * 0.07) * w * 0.008;
      if (scale <= 2.4) {
        ctx.drawImage(art, x, (h - height) / 2, width, height);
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
    const shade = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.2, w / 2, h / 2, Math.max(w, h) * 0.7);
    shade.addColorStop(0, "rgba(6,8,18,0.04)");
    shade.addColorStop(1, "rgba(4,5,12,0.4)");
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
    ctx.shadowColor = "#3f8cff";
    ctx.shadowBlur = 9;
    ctx.strokeStyle = "#6fb2ff";
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();
  }

  function clock(ctx, w, h) {
    const now = new Date();
    const size = Math.max(40, Math.min(w * 0.056, h * 0.13));
    ctx.save();
    ctx.textAlign = "center";
    ctx.fillStyle = "#fff";
    ctx.shadowColor = "rgba(0,0,0,0.6)";
    ctx.shadowBlur = 10;
    ctx.font = `600 ${Math.max(11, size * 0.17)}px ${FONT}`;
    ctx.fillText(now.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" }), w / 2, 14 + size * 0.17);
    ctx.font = `700 ${size}px ${FONT}`;
    ctx.fillText(now.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", hour12: false }), w / 2, 14 + size * 1.05);
    ctx.restore();
  }

  function draw(ctx, w, h, time) {
    update();
    backdrop(ctx, w, h, time);
    clock(ctx, w, h);
    if (leaving) {
      const gone = (performance.now() - leaving.since) / FADE_MS;
      if (gone >= 1 || reduced.matches) leaving = null;
      else drawFigure(ctx, w, h, leaving.figure, 1 - ease(gone));
    }
    if (figure) drawFigure(ctx, w, h, figure, 1);
  }

  window.VinylScenes = Object.assign(window.VinylScenes || {}, { constellation: draw });
})();
