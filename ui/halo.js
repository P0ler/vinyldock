// Halo theme: the window floods with the cover's main colour, the cover melts
// into the middle of it with blurred copies peeking in from the sides, and
// wave.js lights a glowing frame round the edge. Registers a scene for
// themes.js, so load before it.
(() => {
  const FONT = '"Segoe UI Variable Display", "Segoe UI", sans-serif';
  const SIZE = 600; // The prepared pictures; the cover is rarely drawn larger.
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  let line = "";
  let track = null;
  let prepared = "";

  window.addEventListener("vinyldock:line", ({ detail }) => (line = detail?.text ?? ""));
  window.addEventListener("vinyldock:track", ({ detail }) => (track = detail?.title ? detail : null));

  function offscreen() {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = SIZE;
    return canvas;
  }
  const soft = offscreen(); // The cover with feathered edges.
  const blurred = offscreen(); // The copies at the sides.

  function cover() {
    const art = document.getElementById("art");
    return art && !art.hidden && art.complete && art.naturalWidth ? art : null;
  }

  // Filtering every frame costs a lot, so both pictures are made once per cover.
  function prepare(art) {
    if (art.src === prepared) return;
    prepared = art.src;
    const ctx = soft.getContext("2d");
    ctx.globalCompositeOperation = "source-over";
    ctx.clearRect(0, 0, SIZE, SIZE);
    ctx.drawImage(art, 0, 0, SIZE, SIZE);
    // Keep only what lies under a blurred rounded square.
    ctx.globalCompositeOperation = "destination-in";
    ctx.filter = "blur(28px)";
    ctx.beginPath();
    ctx.roundRect(56, 56, SIZE - 112, SIZE - 112, 120);
    ctx.fill();
    ctx.filter = "none";

    const side = blurred.getContext("2d");
    side.clearRect(0, 0, SIZE, SIZE);
    side.filter = "blur(34px)";
    side.drawImage(soft, 60, 60, SIZE - 120, SIZE - 120);
    side.filter = "none";
  }

  // The stage colour, from the accent wave.js picked off the cover. Yellows and
  // greens are kept darker so white words still read on them.
  function colour() {
    const match = cover() && /hsl\((\d+)/.exec(window.VinylAccent?.[0] ?? "");
    if (!match) return ["#2a2b31", "#101115"];
    const hue = Number(match[1]);
    const light = hue > 35 && hue < 200 ? 27 : 42;
    return [`hsl(${hue} 92% ${light}%)`, `hsl(${hue} 95% ${light * 0.4}%)`];
  }

  // Cut to the width with an ellipsis.
  function fit(ctx, text, width) {
    if (ctx.measureText(text).width <= width) return text;
    let end = text.length;
    while (end > 1 && ctx.measureText(`${text.slice(0, end)}…`).width > width) end -= 1;
    return `${text.slice(0, end)}…`;
  }

  function rows(ctx, text, width) {
    const out = [""];
    for (const word of text.split(/\s+/).filter(Boolean)) {
      const row = out.at(-1);
      if (row && ctx.measureText(`${row} ${word}`).width > width) out.push(word);
      else out[out.length - 1] = row ? `${row} ${word}` : word;
    }
    if (out.length > 2) out.splice(1, out.length, out.slice(1).join(" "));
    return out.map((row) => fit(ctx, row, width));
  }

  function halo(ctx, w, h, time) {
    const art = cover();
    if (art) prepare(art);
    const [bright, deep] = colour();
    const height = h - 88; // The player bar covers the bottom.
    const middle = height * 0.46;

    const stage = ctx.createRadialGradient(w / 2, middle, 0, w / 2, middle, Math.hypot(w, h) * 0.6);
    stage.addColorStop(0, bright);
    stage.addColorStop(0.6, bright);
    stage.addColorStop(1, deep);
    ctx.fillStyle = stage;
    ctx.fillRect(0, 0, w, h);

    const size = Math.max(140, Math.min(w * 0.5, height * 0.56));
    const beat = reduced.matches ? 0 : Math.sin(time * 1.3);
    if (art) {
      const side = size * 0.8;
      ctx.globalAlpha = 0.6;
      ctx.drawImage(blurred, -side * 0.62, middle - side / 2, side, side);
      ctx.drawImage(blurred, w - side * 0.38, middle - side / 2, side, side);
      const grown = size * (1.14 + beat * 0.012);
      ctx.globalAlpha = 1;
      ctx.drawImage(soft, (w - grown) / 2, middle - grown / 2 + beat * 3, grown, grown);
    }

    const title = Math.max(15, Math.min(size * 0.062, 26));
    const width = Math.min(w - 48, 760);
    let y = middle + size / 2 + title;
    ctx.textAlign = "center";
    ctx.fillStyle = "#fff";
    ctx.shadowColor = "#0009";
    ctx.shadowBlur = 12;
    ctx.font = `700 ${title}px ${FONT}`;
    ctx.fillText(fit(ctx, track?.title || "Nothing playing", width), w / 2, y);
    ctx.font = `500 ${title * 0.74}px ${FONT}`;
    ctx.globalAlpha = 0.75;
    y += title * 1.15;
    ctx.fillText(fit(ctx, track?.artist ?? "", width), w / 2, y);
    ctx.globalAlpha = 1;
    ctx.font = `700 ${title * 1.15}px ${FONT}`;
    y += title * 2.1;
    for (const row of rows(ctx, line, width)) {
      ctx.fillText(row, w / 2, y);
      y += title * 1.45;
    }
    ctx.shadowBlur = 0;
    ctx.textAlign = "left";
  }

  window.VinylScenes = Object.assign(window.VinylScenes || {}, { halo });
})();
