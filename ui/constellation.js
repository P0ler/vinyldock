// Constellation theme: each word of the current lyric line is a star, joined in
// singing order, with moving light round the window edge.
// Registers a scene for themes.js, so load it before that file.
(() => {
  const MAX_WORDS = 12;
  let line = null; // { text, startMs, endMs, positionMs, playing }
  let receivedAt = 0;
  let title = "";
  let layoutKey = "";
  let stars = [];

  window.addEventListener("vinyldock:line", ({ detail }) => {
    line = detail?.text ? detail : null;
    receivedAt = performance.now();
  });
  window.addEventListener("vinyldock:track", ({ detail }) => {
    title = detail?.title ?? "";
  });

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

  // One jittered grid cell per word keeps the labels apart.
  function layout(words, left, top, width, height) {
    const next = random(words.join(" "));
    const columns = width > 700 ? 4 : 3;
    const rows = Math.max(3, Math.ceil(words.length / columns) + 1);
    const cells = [...Array(columns * rows).keys()];
    for (let i = cells.length - 1; i > 0; i -= 1) {
      const j = Math.floor(next() * (i + 1));
      [cells[i], cells[j]] = [cells[j], cells[i]];
    }
    return words.map((word, i) => ({
      word,
      x: left + ((cells[i] % columns) + 0.25 + next() * 0.5) * (width / columns),
      y: top + (Math.floor(cells[i] / columns) + 0.2 + next() * 0.6) * (height / rows),
    }));
  }

  // Lyric sources time whole lines, so word timing is estimated from word length.
  function activeIndex(words, time) {
    if (!line) return Math.floor(time * 1.5) % words.length;
    const elapsed = line.positionMs - line.startMs + (line.playing ? performance.now() - receivedAt : 0);
    const letters = words.reduce((sum, word) => sum + word.length + 2, 0);
    const span = Math.min(line.endMs - line.startMs, letters * 110);
    let reached = (elapsed / Math.max(span, 1)) * letters;
    const index = words.findIndex((word) => (reached -= word.length + 2) < 0);
    return index < 0 ? words.length - 1 : index;
  }

  function star(ctx, x, y, size) {
    ctx.beginPath();
    ctx.moveTo(x - size, y);
    ctx.quadraticCurveTo(x, y, x, y - size);
    ctx.quadraticCurveTo(x, y, x + size, y);
    ctx.quadraticCurveTo(x, y, x, y + size);
    ctx.quadraticCurveTo(x, y, x - size, y);
    ctx.fill();
  }

  function sky(ctx, w, h, time) {
    const next = random("sky");
    ctx.fillStyle = "#fff";
    for (let i = 0; i < 70; i += 1) {
      ctx.globalAlpha = 0.08 + 0.2 * Math.abs(Math.sin(time * 0.5 + next() * 9));
      ctx.fillRect(next() * w, next() * h, 1.2, 1.2);
    }
    ctx.globalAlpha = 1;
  }

  function edges(ctx, w, h, time, playing) {
    const light = ctx.createConicGradient(time * (playing ? 0.9 : 0.25), w / 2, h / 2);
    for (const [at, color] of [[0, "#8b2cff"], [0.2, "#e9c2ff"], [0.4, "#5b12c9"], [0.6, "#2a0860"], [0.8, "#c56bff"], [1, "#8b2cff"]]) {
      light.addColorStop(at, color);
    }
    ctx.strokeStyle = light;
    // Wide faint strokes under a thin bright one make the glow.
    for (const [width, alpha] of [[34, 0.07], [20, 0.14], [10, 0.3], [3, 1]]) {
      ctx.globalAlpha = alpha;
      ctx.lineWidth = width;
      ctx.strokeRect(1, 1, w - 2, h - 2);
    }
    ctx.globalAlpha = 1;
  }

  function draw(ctx, w, h, time, playing) {
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, w, h);
    sky(ctx, w, h, time);
    edges(ctx, w, h, time, playing);

    const words = (line?.text || title || "waiting for music").split(/\s+/).filter(Boolean).slice(0, MAX_WORDS);
    const area = [24, 56, w - 48, Math.max(h - 280, 160)];
    const key = `${words.join(" ")}|${area.join(",")}`;
    if (key !== layoutKey) {
      layoutKey = key;
      stars = layout(words, ...area);
    }
    const active = activeIndex(words, time);

    ctx.lineWidth = 1;
    for (let i = 1; i < stars.length; i += 1) {
      ctx.strokeStyle = i === active ? "#ff8a80cc" : "#ffffff2e";
      ctx.beginPath();
      ctx.moveTo(stars[i - 1].x, stars[i - 1].y);
      ctx.lineTo(stars[i].x, stars[i].y);
      ctx.stroke();
    }

    ctx.textAlign = "center";
    stars.forEach(({ word, x, y }, i) => {
      const lit = i === active;
      ctx.save();
      ctx.shadowColor = lit ? "#ff3b30" : "transparent";
      ctx.shadowBlur = lit ? 24 : 0;
      ctx.fillStyle = "#fff";
      star(ctx, x, y, lit ? 11 : 5);
      ctx.shadowColor = lit ? "#ffffff88" : "transparent";
      ctx.fillStyle = lit ? "#fff" : "#ffffff8c";
      ctx.font = `${lit ? 700 : 600} ${lit ? 34 : 13}px "Segoe UI Variable", "Segoe UI", sans-serif`;
      const half = ctx.measureText(word).width / 2;
      ctx.fillText(word, Math.min(Math.max(x, half + 12), w - half - 12), y + (lit ? 44 : 22), w - 24);
      ctx.restore();
    });
  }

  window.VinylScenes = Object.assign(window.VinylScenes || {}, { constellation: draw });
})();
