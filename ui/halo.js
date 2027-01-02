// Halo theme, in two views swapped by one button. Cover: the window floods with
// the colour round the cover's edge, so the cover melts into it, with blurred
// copies peeking in from the sides. Lyrics: black, a clock, and big words in that
// colour blurring in as they are sung. wave.js lights the frame round both.
// Registers a scene for themes.js, so load before it.
(() => {
  const FONT = '"Segoe UI Variable Display", "Segoe UI", sans-serif';
  const SIZE = 600; // The prepared pictures; the cover is rarely drawn larger.
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  let line = null; // { text, startMs, endMs, positionMs, playing }
  let lineAt = 0;
  let previous = "";
  let landed = []; // When each word of the line appeared.
  let track = null;
  let prepared = "";

  window.addEventListener("vinyldock:line", ({ detail }) => {
    const next = detail?.text ? detail : null;
    if (next?.startMs !== line?.startMs || next?.text !== line?.text) {
      previous = line?.text ?? "";
      landed = [];
    }
    line = next;
    lineAt = performance.now();
  });
  window.addEventListener("vinyldock:track", ({ detail }) => (track = detail?.title ? detail : null));

  function offscreen() {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = SIZE;
    return canvas;
  }
  const soft = offscreen(); // The cover with feathered edges.
  const probe = document.createElement("canvas");
  probe.width = probe.height = 32;
  let stage = null; // The colour of the cover's rim.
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
    // Soften the rim only, so the picture itself stays sharp.
    ctx.globalCompositeOperation = "destination-in";
    ctx.filter = "blur(24px)";
    ctx.beginPath();
    ctx.roundRect(40, 40, SIZE - 80, SIZE - 80, 72);
    ctx.fill();
    ctx.filter = "none";
    stage = edgeColour(art);

    const side = blurred.getContext("2d");
    side.clearRect(0, 0, SIZE, SIZE);
    side.filter = "blur(34px)";
    side.drawImage(soft, 60, 60, SIZE - 120, SIZE - 120);
    side.filter = "none";
  }

  // The commonest colour round the rim of the cover, made a little richer: a
  // cover on a flat background then has no visible border at all.
  function edgeColour(art) {
    const eye = probe.getContext("2d", { willReadFrequently: true });
    eye.drawImage(art, 0, 0, 32, 32);
    const { data } = eye.getImageData(0, 0, 32, 32);
    const buckets = new Map();
    for (let i = 0; i < 32 * 32; i += 1) {
      const x = i % 32;
      const y = Math.floor(i / 32);
      if (x > 2 && x < 29 && y > 2 && y < 29) continue;
      const rgb = data.subarray(i * 4, i * 4 + 3);
      const key = (rgb[0] >> 5) * 64 + (rgb[1] >> 5) * 8 + (rgb[2] >> 5);
      const sum = buckets.get(key) ?? [0, 0, 0, 0];
      rgb.forEach((value, n) => (sum[n] += value / 255));
      sum[3] += 1;
      buckets.set(key, sum);
    }
    const best = [...buckets.values()].sort((a, b) => b[3] - a[3])[0];
    const [r, g, b] = best.slice(0, 3).map((value) => value / best[3]);
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const spread = max - min;
    const light = (max + min) / 2;
    let hue = 0;
    if (spread) hue = max === r ? (g - b) / spread : max === g ? (b - r) / spread + 2 : (r - g) / spread + 4;
    const saturation = spread ? spread / (1 - Math.abs(2 * light - 1)) : 0;
    // A black, white or grey rim stays as it is.
    const grey = spread < 0.1;
    return {
      hue: Math.round((hue * 60 + 360) % 360),
      saturation: grey ? 0 : Math.min(saturation * 1.3, 0.95),
      light: Math.min(Math.max(light, 0.08), 0.46),
      grey,
    };
  }

  // The stage and its darker corners, and the two colours wave.js lights the
  // frame with.
  function colour() {
    const { hue, saturation, light, grey } = cover() && stage ? stage : { hue: 230, saturation: 0.08, light: 0.16, grey: true };
    window.VinylStage = grey
      ? ["#ffffff", "#aab4d0"]
      : [`hsl(${hue} 100% 62%)`, `hsl(${(hue + 335) % 360} 100% 60%)`];
    const at = (l) => `hsl(${hue} ${saturation * 100}% ${l * 100}%)`;
    // The third is the same colour, bright enough to read on black.
    return [at(light), at(light * 0.62), grey ? "#e6e8f0" : `hsl(${hue} 90% 63%)`];
  }

  // Cut to the width with an ellipsis.
  function fit(ctx, text, width) {
    if (ctx.measureText(text).width <= width) return text;
    let end = text.length;
    while (end > 1 && ctx.measureText(`${text.slice(0, end)}…`).width > width) end -= 1;
    return `${text.slice(0, end)}…`;
  }

  // ---- The button between the two views ----

  const VIEW_KEY = "vinyldock:halo-view";
  let words = false;
  try {
    words = localStorage.getItem(VIEW_KEY) === "lyrics";
  } catch {
    // No storage: start on the cover.
  }
  const button = Object.assign(document.createElement("button"), { type: "button", className: "vd-halo-view" });
  const label = () => (button.textContent = words ? "Cover" : "Lyrics");
  button.addEventListener("click", () => {
    words = !words;
    label();
    try {
      localStorage.setItem(VIEW_KEY, words ? "lyrics" : "cover");
    } catch {
      // The choice just will not survive a restart.
    }
    window.dispatchEvent(new Event("resize")); // Redraws when nothing is moving.
  });
  label();
  document.body.append(button);

  // ---- Lyrics ----

  // Little pictures set before some words, drawn in the words' own colour.
  const ICONS = [
    [/^(love|heart|dil|pyaar|pyar|ishq)/, "❤"],
    [/^(wish|star|shine|magic)/, "✨"],
    [/^(mind|think|thought)/, "🧠"],
    [/^(lie|lies|lying|pretend)/, "🎭"],
    [/^(eye|eyes|see|look|nain)/, "👀"],
    [/^(night|moon|dream|raat|chann)/, "🌙"],
    [/^(cry|tear|rain|baarish)/, "💧"],
    [/^(fire|burn|flame)/, "🔥"],
  ];
  const icons = new Map();
  function icon(mark, size, colour) {
    const key = `${mark}|${size}|${colour}`;
    if (!icons.has(key)) {
      if (icons.size > 24) icons.clear();
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = Math.ceil(size * 1.3);
      const pen = canvas.getContext("2d");
      pen.font = `${size * 0.9}px "Segoe UI Emoji"`;
      pen.textAlign = "center";
      pen.textBaseline = "middle";
      pen.fillText(mark, canvas.width / 2, canvas.height / 2);
      pen.globalCompositeOperation = "source-in";
      pen.fillStyle = colour;
      pen.fillRect(0, 0, canvas.width, canvas.height);
      icons.set(key, canvas);
    }
    return icons.get(key);
  }

  // The line as pieces (words and icons), broken into centred rows.
  function layout(ctx, text, size, width) {
    const space = size * 0.26;
    const out = [{ pieces: [], width: 0 }];
    let word = 0;
    let marked = false;
    for (const raw of text.split(/\s+/).filter(Boolean)) {
      const plain = raw.toLowerCase().replace(/[^\p{L}]/gu, "");
      const mark = !marked && ICONS.find(([test]) => test.test(plain))?.[1];
      const group = [{ text: raw, width: ctx.measureText(raw).width, word }];
      if (mark) {
        group.unshift({ mark, width: size, word });
        marked = true; // One a line.
      }
      word += 1;
      const wide = group.reduce((sum, piece) => sum + piece.width, 0) + space * (group.length - 1);
      let row = out.at(-1);
      if (row.pieces.length && row.width + space + wide > width) out.push((row = { pieces: [], width: 0 }));
      row.width += wide + (row.pieces.length ? space : 0);
      row.pieces.push(...group);
    }
    return { rows: out, space };
  }

  // How many letters have been sung. Sources time whole lines, so this can be estimated.
  function sung(text) {
    if (reduced.matches) return Infinity;
    const elapsed = line.positionMs - line.startMs + (line.playing ? performance.now() - lineAt : 0);
    const letters = text.replace(/\s+/g, "").length;
    const exact = window.VinylSung?.(line, elapsed);
    if (exact) return exact.share * letters;
    const span = Math.min(line.endMs - line.startMs, text.length * 95);
    return Math.max(elapsed / Math.max(span, 1), 0) * letters;
  }

  function lyrics(ctx, w, h, ink) {
    ctx.fillStyle = "#050304";
    ctx.fillRect(0, 0, w, h);

    const now = new Date();
    const clock = Math.max(40, Math.min(h * 0.1, 84));
    ctx.textAlign = "center";
    ctx.fillStyle = "rgba(255,255,255,0.6)";
    ctx.font = `600 ${clock * 0.24}px ${FONT}`;
    ctx.fillText(now.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" }), w / 2, h * 0.14);
    ctx.font = `700 ${clock}px ${FONT}`;
    const hours = now.getHours() % 12 || 12;
    ctx.fillText(`${hours}:${String(now.getMinutes()).padStart(2, "0")}`, w / 2, h * 0.14 + clock);

    const size = Math.max(28, Math.min(w * 0.055, h * 0.1, 76));
    const width = Math.min(w * 0.78, 1100);
    const middle = h * 0.5;
    ctx.font = `700 ${size}px ${FONT}`;
    ctx.textAlign = "left";
    if (!line) {
      ctx.textAlign = "center";
      ctx.fillStyle = ink;
      ctx.globalAlpha = 0.5;
      ctx.fillText("♪", w / 2, middle);
      ctx.globalAlpha = 1;
      return;
    }

    // Narrow the lines while they stay as few, so no word is left on its own.
    let set = layout(ctx, line.text, size, width);
    for (let tight = width * 0.92; set.rows.length > 1 && tight > width * 0.4; tight *= 0.92) {
      const next = layout(ctx, line.text, size, tight);
      if (next.rows.length > set.rows.length) break;
      set = next;
    }
    const { rows: lines, space } = set;
    const top = middle - ((lines.length - 1) * size * 1.25) / 2;

    // The line before drifts up, dim and out of focus.
    if (previous) {
      ctx.save();
      ctx.textAlign = "center";
      ctx.font = `700 ${size * 0.72}px ${FONT}`;
      ctx.filter = "blur(3px)";
      ctx.globalAlpha = 0.28;
      ctx.fillStyle = ink;
      ctx.fillText(fit(ctx, previous, width), w / 2, top - size * 1.25);
      ctx.restore();
    }

    let left = sung(line.text);
    const stamp = performance.now();
    const letters = [];
    for (const raw of line.text.split(/\s+/).filter(Boolean)) {
      letters.push(left > 0);
      left -= raw.length;
    }
    lines.forEach((row, r) => {
      let x = (w - row.width) / 2;
      const y = top + r * size * 1.25;
      for (const piece of row.pieces) {
        if (letters[piece.word]) {
          landed[piece.word] ??= stamp;
          const t = reduced.matches ? 1 : Math.min((stamp - landed[piece.word]) / 280, 1);
          const soften = (1 - t) ** 2;
          ctx.save();
          ctx.translate(x + piece.width / 2, y - size * 0.35);
          ctx.scale(1 + soften * 0.18, 1 + soften * 0.18);
          ctx.globalAlpha = t;
          if (soften > 0.01) ctx.filter = `blur(${soften * size * 0.22}px)`;
          if (piece.mark) {
            const drawn = icon(piece.mark, Math.round(size), ink);
            ctx.drawImage(drawn, -drawn.width / 2, -drawn.height / 2);
          } else {
            ctx.fillStyle = ink;
            ctx.shadowColor = ink;
            ctx.shadowBlur = 10;
            ctx.fillText(piece.text, -piece.width / 2, size * 0.35);
          }
          ctx.restore();
        }
        x += piece.width + space;
      }
    });
  }

  function halo(ctx, w, h, time) {
    const art = cover();
    if (art) prepare(art);
    const [bright, deep, ink] = colour();
    if (words) return lyrics(ctx, w, h, ink);
    const middle = h * 0.36;

    const paint = ctx.createRadialGradient(w / 2, middle, 0, w / 2, middle, Math.hypot(w, h) * 0.65);
    paint.addColorStop(0, bright);
    paint.addColorStop(0.65, bright);
    paint.addColorStop(1, deep);
    ctx.fillStyle = paint;
    ctx.fillRect(0, 0, w, h);

    const size = Math.max(120, Math.min(w * 0.46, h * 0.44));
    const beat = reduced.matches ? 0 : Math.sin(time * 1.3);
    if (art) {
      const side = size * 0.82;
      ctx.globalAlpha = 0.6;
      ctx.drawImage(blurred, -side * 0.62, middle - side / 2, side, side);
      ctx.drawImage(blurred, w - side * 0.38, middle - side / 2, side, side);
      const grown = size * (1.07 + beat * 0.01);
      ctx.globalAlpha = 1;
      ctx.drawImage(soft, (w - grown) / 2, middle - grown / 2 + beat * 3, grown, grown);
    }

    const title = Math.max(15, Math.min(size * 0.056, 22));
    const width = Math.min(w - 48, 760);
    let y = middle + size / 2 + title * 1.9;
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
    ctx.shadowBlur = 0;
    ctx.textAlign = "left";
  }

  window.VinylScenes = Object.assign(window.VinylScenes || {}, { halo });
})();
