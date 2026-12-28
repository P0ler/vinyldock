// Constellation theme: over the cover art, each sung word becomes a star joined
// to the one before by a bent line that draws itself. A new lyric line fades the
// old figure out and starts again. Load before themes.js.
(() => {
  const FONT = '"Segoe UI Variable Display", "Segoe UI", sans-serif';
  const PER_FIGURE = 9;
  const TRAVEL_MS = 230; // Time for a line to reach the next star.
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
      const zig = i % 2 ? 0.17 : -0.05;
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
      figure.born.push(reduced.matches ? 0 : now - (figure.born.length < index ? TRAVEL_MS + APPEAR_MS : 0));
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

  function drawFigure(ctx, w, h, shape, alpha) {
    const top = h * 0.19;
    const height = Math.max(h * 0.8 - top - 70, 120);
    const points = shape.points.map((p) => ({ x: p.x * w, y: top + p.y * height }));
    const count = shape.born.length;
    const now = performance.now();
    const big = Math.max(22, Math.min(w * 0.03, h * 0.055, 52));
    for (let i = 0; i < count; i += 1) {
      const age = count - 1 - i;
      const since = now - shape.born[i];
      const travel = i === 0 ? 1 : ease(since / TRAVEL_MS);
      if (i > 0) {
        ctx.globalAlpha = alpha * Math.max(0.7 - age * 0.08, 0.3);
        ctx.strokeStyle = "#e9edff";
        ctx.lineWidth = 1.2;
        connect(ctx, points[i - 1], points[i], travel);
      }
      const shown = i === 0 ? ease(since / APPEAR_MS) : ease((since - TRAVEL_MS * 0.6) / APPEAR_MS);
      if (shown <= 0) continue;
      const { x, y } = points[i];
      const current = age === 0;
      ctx.save();
      ctx.globalAlpha = alpha * shown;
      ctx.shadowColor = "#bcd4ff";
      ctx.shadowBlur = current ? 20 : 6;
      ctx.fillStyle = "#fff";
      ctx.beginPath();
      ctx.arc(x, y, current ? 3.6 + 3 * (1 - shown) : 2.2, 0, Math.PI * 2);
      ctx.fill();
      // Older words shrink and dim, so the eye stays on the one being sung.
      const size = current ? big : big * Math.max(0.68 - age * 0.04, 0.5);
      ctx.font = `700 ${size}px ${FONT}`;
      ctx.globalAlpha = alpha * shown * (current ? 1 : Math.max(0.72 - age * 0.1, 0.28));
      ctx.shadowColor = current ? "rgba(255,255,255,0.75)" : "rgba(0,0,0,0.8)";
      ctx.shadowBlur = current ? 18 : 6;
      const width = ctx.measureText(shape.words[i]).width;
      const beside = x > w * 0.5 ? x - width - 14 : x + 14;
      const left = Math.min(Math.max(beside, 16), Math.max(w - width - 16, 16));
      ctx.textAlign = "left";
      ctx.fillText(shape.words[i], left, y + size * 0.34 + (1 - shown) * 10, w - 32);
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
        const fit = Math.min((h * 0.62) / art.naturalHeight, (w * 0.62) / art.naturalWidth, 2.2);
        const fw = art.naturalWidth * fit;
        const fh = art.naturalHeight * fit;
        ctx.drawImage(art, (w - fw) / 2, (h - fh) / 2, fw, fh);
      }
    }
    const shade = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.2, w / 2, h / 2, Math.max(w, h) * 0.7);
    shade.addColorStop(0, "rgba(6,8,18,0.22)");
    shade.addColorStop(1, "rgba(4,5,12,0.62)");
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, w, h);
    // Thin blue rim, like a lit screen edge.
    ctx.save();
    ctx.strokeStyle = "rgba(90,160,255,0.85)";
    ctx.shadowColor = "#3f8cff";
    ctx.shadowBlur = 16;
    ctx.lineWidth = 2;
    ctx.strokeRect(1, 1, w - 2, h - 2);
    ctx.restore();
  }

  function clock(ctx, w, h) {
    const now = new Date();
    const size = Math.max(30, Math.min(h * 0.075, 68));
    ctx.save();
    ctx.textAlign = "center";
    ctx.fillStyle = "#fff";
    ctx.shadowColor = "rgba(0,0,0,0.6)";
    ctx.shadowBlur = 10;
    ctx.font = `600 ${Math.max(11, size * 0.22)}px ${FONT}`;
    ctx.fillText(now.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" }), w / 2, 24);
    ctx.font = `700 ${size}px ${FONT}`;
    ctx.fillText(now.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", hour12: false }), w / 2, 28 + size);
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
