// Kinetic Stage: one huge word at a time over the cover art, in a few different
// looks, in the manner of a "party mode" lyric video. Each song gets one of
// several styles: its own looks, lettering and way of arriving, and goes through
// the extra effects in fx/ in its own order. Load after fx/, before themes.js.
(() => {
  const BLOCK = '"Segoe UI Black", "Arial Black", sans-serif';
  const ROUND = '"Arial Rounded MT Bold", "Segoe UI Variable Display", "Segoe UI", sans-serif';
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  let line = null; // { text, words, startMs, endMs, positionMs, playing }
  let receivedAt = 0;

  window.addEventListener("vinyldock:line", ({ detail }) => {
    line = detail?.text ? detail : null;
    receivedAt = performance.now();
  });

  const noise = (n) => {
    const x = Math.sin(n * 127.1 + 11.7) * 43758.5453;
    return x - Math.floor(x);
  };
  const clamp = (t) => Math.min(Math.max(t, 0), 1);
  const ease = (t) => 1 - (1 - clamp(t)) ** 3;
  // Overshoots a little and settles, for words that pop in.
  const pop = (t) => 1 + 2.7 * (clamp(t) - 1) ** 3 + 1.7 * (clamp(t) - 1) ** 2;

  // A word shown for less than this is a flash, so fast ones are shown together.
  const MIN_SHOWN_MS = 480;
  const MAX_WORDS = 3;
  const MAX_LETTERS = 16;

  // Each word of the line and when it starts, in ms from the line's start.
  // Without word timings the starts are guessed from the letters.
  function words() {
    if (line.words?.length) {
      return line.words
        .map((word) => ({ text: word.text.trim(), at: word.timeMs - line.startMs }))
        .filter((word) => word.text);
    }
    const list = line.text.split(/\s+/).filter(Boolean);
    const sizes = list.map((text) => text.length + 1.5);
    const total = sizes.reduce((sum, size) => sum + size, 0);
    const span = Math.max(Math.min(line.endMs - line.startMs, total * 115), 1);
    let before = 0;
    return list.map((text, i) => {
      const word = { text, at: (before / total) * span };
      before += sizes[i];
      return word;
    });
  }

  // Rapping too quick to follow in pieces: the whole line is shown, still.
  const FAST_WORD_MS = 260;
  function isFast(list) {
    return list.length >= 5 && (list[list.length - 1].at - list[0].at) / (list.length - 1) < FAST_WORD_MS;
  }

  // What is shown at once: a single word when there is time to read it.
  function phrases() {
    const list = words();
    const end = line.endMs - line.startMs;
    const groups = [];
    let count = 0;
    list.forEach((word, i) => {
      const last = groups[groups.length - 1];
      if (
        last && word.at - last.at < MIN_SHOWN_MS && count < MAX_WORDS &&
        last.text.length + word.text.length < MAX_LETTERS
      ) {
        last.text += ` ${word.text}`;
        count += 1;
      } else {
        groups.push({ text: word.text, at: word.at });
        count = 1;
      }
    });
    // A last word too close to the next line joins the one before it.
    const tail = groups[groups.length - 1];
    const prior = groups[groups.length - 2];
    if (prior && end - tail.at < MIN_SHOWN_MS && prior.text.length + tail.text.length < MAX_LETTERS) {
      prior.text += ` ${tail.text}`;
      groups.pop();
    }
    return groups;
  }

  function current(groups) {
    const elapsed = line.positionMs - line.startMs + (line.playing ? performance.now() - receivedAt : 0);
    return Math.max(groups.findLastIndex((group) => group.at <= elapsed), 0);
  }

  // ---- A style for each song ----

  const NARROW = '"Bahnschrift SemiBold Condensed", "Bahnschrift", "Segoe UI", sans-serif';
  const POSTER = 'Impact, "Segoe UI Black", sans-serif';
  const SERIF = 'Georgia, "Times New Roman", serif';
  const STYLES = [
    { looks: ["soft", "block", "card", "split", "stamp"], heavy: BLOCK, gentle: ROUND, enter: "pop" },
    { looks: ["outline", "echo", "soft", "neon"], heavy: NARROW, gentle: ROUND, enter: "zoom" },
    { looks: ["marker", "block", "echo", "stripes"], heavy: POSTER, gentle: POSTER, enter: "slide" },
    { looks: ["soft", "echo", "outline", "wave", "gradient"], heavy: SERIF, gentle: SERIF, enter: "rise", italic: true },
    { looks: ["card", "split", "marker", "tower"], heavy: BLOCK, gentle: ROUND, enter: "drop" },
    { looks: ["outline", "block", "soft", "ticker"], heavy: POSTER, gentle: NARROW, enter: "swing" },
    { looks: ["glitch", "neon", "outline", "stripes"], heavy: NARROW, gentle: NARROW, enter: "stretch" },
    { looks: ["wave", "gradient", "stamp", "soft"], heavy: ROUND, gentle: ROUND, enter: "flip" },
    { looks: ["tower", "ticker", "glitch", "block", "gradient"], heavy: POSTER, gentle: POSTER, enter: "spin" },
  ];
  let song = "";
  let chosen = 0;
  window.addEventListener("vinyldock:track", ({ detail }) => {
    const name = detail ? `${detail.title}|${detail.artist}` : "";
    if (!name || name === song) return;
    song = name;
    const hash = [...name].reduce((sum, char) => (sum * 31 + char.codePointAt(0)) >>> 0, 7);
    let next = hash % STYLES.length;
    if (next === chosen) next = (next + 1) % STYLES.length; // Never the same twice running.
    chosen = next;
    // Each song goes through the extra effects in its own order.
    order = extras.map((name, i) => [noise((hash % 9973) + i * 13), name]).sort((a, b) => a[0] - b[0]).map((pair) => pair[1]);
    turn = 0;
  });

  // ---- Colours, taken from the cover through wave.js ----

  const hues = () =>
    (window.VinylAccent ?? []).map((color) => Number(/hsl\((\d+)/.exec(color)?.[1] ?? NaN)).filter(Number.isFinite);
  const extrude = () => `hsl(${hues()[0] ?? 22} 88% 52%)`;
  const cardColor = (n) => {
    const [first = 18, second = 150] = hues();
    return noise(n) < 0.6 ? `hsl(${first} 68% 31%)` : `hsl(${second} 45% 40%)`;
  };

  // ---- Backdrop ----

  function backdrop(ctx, w, h, time, kick) {
    ctx.fillStyle = "#0b0807";
    ctx.fillRect(0, 0, w, h);
    const art = document.getElementById("art");
    if (art && !art.hidden && art.complete && art.naturalWidth) {
      const zoom = 1.03 + 0.02 * Math.sin(time * 0.3) + kick * 0.018;
      const scale = Math.max(w / art.naturalWidth, h / art.naturalHeight) * zoom;
      const dw = art.naturalWidth * scale;
      const dh = art.naturalHeight * scale;
      ctx.drawImage(art, (w - dw) / 2, (h - dh) / 2, dw, dh);
    }
    const shade = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.25, w / 2, h / 2, Math.max(w, h) * 0.68);
    shade.addColorStop(0, "rgba(0,0,0,0.22)");
    shade.addColorStop(1, "rgba(0,0,0,0.72)");
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, w, h);
    // Short bright flecks drifting across.
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 1.5;
    ctx.lineCap = "round";
    for (let i = 0; i < 46; i += 1) {
      const x = ((((noise(i) * w + time * (noise(i + 9) - 0.5) * 60) % w) + w) % w);
      const y = ((((noise(i + 3) * h - time * (8 + noise(i + 5) * 26)) % h) + h) % h);
      const length = 3 + noise(i + 7) * 9;
      ctx.globalAlpha = 0.12 + 0.4 * Math.abs(Math.sin(time * 1.4 + i));
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + length * 0.7, y - length * 0.5);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  // ---- The looks ----

  // Sets the font so `text` is as large as fits, and returns that size.
  function fit(ctx, text, font, weight, maxWidth, maxSize) {
    ctx.font = `${weight} 100px ${font}`;
    const size = Math.min(maxSize, (100 * maxWidth) / Math.max(ctx.measureText(text).width, 1));
    ctx.font = `${weight} ${size}px ${font}`;
    return size;
  }

  // Heavy capitals with a coloured side, as if cut from a thick slab.
  function slab(ctx, text, size) {
    ctx.fillStyle = extrude();
    for (let i = Math.ceil(size * 0.07); i > 0; i -= 1) ctx.fillText(text, -i * 0.8, i);
    ctx.fillStyle = "#f6f4f1";
    ctx.fillText(text, 0, 0);
  }

  // A rough paper card with a pale edge behind the word.
  function card(ctx, width, height, color, n) {
    const corners = [[-1, -1], [-0.2, -1.04], [1, -1], [0.93, -0.1], [1, 1], [0.1, 1.05], [-1, 1], [-0.92, 0.05]];
    ctx.beginPath();
    corners.forEach(([x, y], i) => {
      const px = (x * width) / 2 + (noise(n + i) - 0.5) * height * 0.22;
      const py = (y * height) / 2 + (noise(n + i + 40) - 0.5) * height * 0.16;
      if (i) ctx.lineTo(px, py);
      else ctx.moveTo(px, py);
    });
    ctx.closePath();
    ctx.shadowColor = "#000a";
    ctx.shadowBlur = 24;
    ctx.shadowOffsetY = 10;
    ctx.fillStyle = color;
    ctx.fill();
    ctx.shadowColor = "transparent";
    ctx.strokeStyle = "rgba(255,240,225,0.75)";
    ctx.lineWidth = Math.max(2, height * 0.016);
    ctx.stroke();
  }

  function tag(ctx, text, x, y, size, n) {
    if (!text) return;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate((noise(n) - 0.5) * 0.22);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = `900 ${size}px ${BLOCK}`;
    const width = ctx.measureText(text.toUpperCase()).width + size * 0.9;
    card(ctx, width, size * 1.5, cardColor(n + 2), n + 5);
    ctx.fillStyle = "#fff";
    ctx.fillText(text.toUpperCase(), 0, size * 0.06);
    ctx.restore();
  }

  // Draws the word at the origin and returns the half width and height it takes.
  const LOOKS = {
    block(ctx, { word, w, h, seed }) {
      const text = word.toUpperCase();
      const size = fit(ctx, text, STYLES[chosen].heavy, 900, w * 0.68, h * 0.34);
      ctx.rotate((noise(seed) - 0.5) * 0.09);
      slab(ctx, text, size);
      return [ctx.measureText(text).width / 2, size * 0.45];
    },
    card(ctx, { word, w, h, seed }) {
      const text = word.toUpperCase();
      const size = fit(ctx, text, STYLES[chosen].heavy, 900, w * 0.56, h * 0.27);
      const width = Math.max(ctx.measureText(text).width + size * 0.6, size * 1.7);
      ctx.rotate((noise(seed) - 0.5) * 0.12);
      card(ctx, width, size * 1.35, cardColor(seed), seed);
      ctx.fillStyle = "#f8f5f0";
      ctx.fillText(text, 0, size * 0.04);
      return [width / 2, size * 0.68];
    },
    // Lower case and glowing, the word before above it and the next one below.
    soft(ctx, { word, before, after, w, h }) {
      const { gentle, italic } = STYLES[chosen];
      const slant = italic ? "italic " : "";
      const size = fit(ctx, word, gentle, `${slant}800`, w * 0.55, h * 0.22);
      ctx.shadowColor = "rgba(255,255,255,0.55)";
      ctx.shadowBlur = size * 0.16;
      ctx.fillStyle = "#fff";
      ctx.fillText(word, 0, 0);
      ctx.shadowBlur = 0;
      ctx.font = `${slant}800 ${size * 0.55}px ${gentle}`;
      ctx.fillStyle = "rgba(255,255,255,0.55)";
      if (before) ctx.fillText(before, size * 0.12, -size * 0.72);
      if (after) {
        ctx.font = `${slant}800 ${size * 0.95}px ${gentle}`;
        ctx.filter = `blur(${size * 0.035}px)`;
        ctx.fillStyle = "rgba(255,255,255,0.38)";
        ctx.fillText(after, size * 0.3, size * 0.82);
        ctx.filter = "none";
      }
      return [ctx.measureText(word).width / 2, size * 0.5];
    },
    // The word broken in two around an upright label spelling the words before.
    split(ctx, { word, before, w, h, seed }) {
      const letters = [...word.toUpperCase()];
      const half = Math.ceil(letters.length / 2);
      const left = letters.slice(0, half).join("");
      const right = letters.slice(half).join("");
      const size = fit(ctx, letters.join(""), STYLES[chosen].heavy, 900, w * 0.58, h * 0.3);
      const stack = [...(before || "♪").toUpperCase().replace(/\s+/g, "")].slice(0, 7);
      const gap = size * 0.34;
      const widths = [left, right].map((part) => ctx.measureText(part).width);
      [[left, -gap / 2 - widths[0] / 2], [right, gap / 2 + widths[1] / 2]].forEach(([part, x]) => {
        ctx.save();
        ctx.translate(x, 0);
        slab(ctx, part, size);
        ctx.restore();
      });
      const letter = Math.min(gap * 0.62, (size * 1.25) / stack.length);
      ctx.rotate((noise(seed) - 0.5) * 0.06);
      ctx.shadowColor = "#000a";
      ctx.shadowBlur = 16;
      ctx.fillStyle = "#f6f4f1";
      ctx.fillRect(-gap * 0.42, -(letter * stack.length) / 2 - letter * 0.35, gap * 0.84, letter * (stack.length + 0.7));
      ctx.shadowBlur = 0;
      ctx.fillStyle = "#14100e";
      ctx.font = `900 ${letter * 0.82}px ${BLOCK}`;
      stack.forEach((char, i) => ctx.fillText(char, 0, (i - (stack.length - 1) / 2) * letter));
      return [gap / 2 + Math.max(...widths), size * 0.55];
    },
  };

  // Hollow copies above and below a solid word, like a neon sign repeated.
  LOOKS.outline = (ctx, { word, w, h }) => {
    const text = word.toUpperCase();
    const size = fit(ctx, text, STYLES[chosen].heavy, 900, w * 0.66, h * 0.28);
    ctx.lineWidth = Math.max(1.5, size * 0.018);
    ctx.strokeStyle = extrude();
    for (const step of [-2, -1, 1, 2]) {
      ctx.globalAlpha = Math.abs(step) === 1 ? 0.75 : 0.35;
      ctx.strokeText(text, 0, step * size * 0.88);
    }
    ctx.globalAlpha = 1;
    ctx.shadowColor = extrude();
    ctx.shadowBlur = size * 0.2;
    ctx.fillStyle = "#fff";
    ctx.fillText(text, 0, 0);
    return [ctx.measureText(text).width / 2, size * 1.6];
  };
  // A highlighter stroke sweeps across behind the word.
  LOOKS.marker = (ctx, { word, w, h, seed, age }) => {
    const text = word.toUpperCase();
    const size = fit(ctx, text, STYLES[chosen].heavy, 900, w * 0.62, h * 0.28);
    const width = ctx.measureText(text).width + size * 0.4;
    ctx.rotate(-0.04 - noise(seed) * 0.05);
    ctx.fillStyle = extrude();
    ctx.fillRect(-width / 2, -size * 0.1, width * ease(age / 240), size * 0.6);
    ctx.shadowColor = "#000b";
    ctx.shadowBlur = 18;
    ctx.fillStyle = "#fff";
    ctx.fillText(text, 0, 0);
    return [width / 2, size * 0.55];
  };
  // Fainter copies trail behind the word and close up on it.
  LOOKS.echo = (ctx, { word, w, h, age }) => {
    const { heavy, italic } = STYLES[chosen];
    const size = fit(ctx, word, heavy, `${italic ? "italic " : ""}900`, w * 0.6, h * 0.3);
    const spread = size * (0.16 + 0.5 * (1 - ease(age / 420)));
    for (let i = 3; i >= 1; i -= 1) {
      ctx.fillStyle = extrude();
      ctx.globalAlpha = 0.5 / i;
      ctx.fillText(word, i * spread * 0.45, -i * spread);
    }
    ctx.globalAlpha = 1;
    ctx.fillStyle = "#fff";
    ctx.shadowColor = "#0009";
    ctx.shadowBlur = 20;
    ctx.fillText(word, 0, 0);
    return [ctx.measureText(word).width / 2, size * 0.9];
  };

  // Draws `text` letter by letter around the origin; `each` moves or colours one.
  function letters(ctx, text, each) {
    const width = ctx.measureText(text).width;
    ctx.textAlign = "left";
    let before = "";
    [...text].forEach((char, i) => {
      const x = ctx.measureText(before).width - width / 2;
      before += char;
      ctx.save();
      ctx.translate(x + ctx.measureText(char).width / 2, 0);
      each(char, i, -ctx.measureText(char).width / 2);
      ctx.restore();
    });
    ctx.textAlign = "center";
    return width;
  }

  // Letters riding a wave, each a shade further round the colours.
  LOOKS.wave = (ctx, { word, w, h, age }) => {
    const text = word.toUpperCase();
    const size = fit(ctx, text, STYLES[chosen].heavy, 900, w * 0.62, h * 0.28);
    const hue = hues()[0] ?? 22;
    ctx.shadowColor = "#000a";
    ctx.shadowBlur = 16;
    const width = letters(ctx, text, (char, i, x) => {
      ctx.fillStyle = `hsl(${hue + i * 14} 95% 74%)`;
      ctx.fillText(char, x, Math.sin(age / 140 + i * 0.75) * size * 0.11);
    });
    return [width / 2, size * 0.65];
  };
  // Letters stamped down one after another, each a little crooked.
  LOOKS.stamp = (ctx, { word, w, h, seed, age }) => {
    const text = word.toUpperCase();
    const size = fit(ctx, text, STYLES[chosen].heavy, 900, w * 0.62, h * 0.3);
    const each = Math.min(55, 280 / Math.max([...text].length, 1));
    const width = letters(ctx, text, (char, i, x) => {
      const t = clamp((age - i * each) / 130);
      if (!t) return;
      ctx.rotate((noise(seed + i) - 0.5) * 0.2);
      ctx.scale(1 + (1 - ease(t)) * 1.1, 1 + (1 - ease(t)) * 1.1);
      ctx.translate(x, 0);
      slab(ctx, char, size);
    });
    return [width / 2, size * 0.55];
  };
  // Red and blue copies knocked out of place, settling into a white word.
  LOOKS.glitch = (ctx, { word, w, h, seed, age }) => {
    const text = word.toUpperCase();
    const size = fit(ctx, text, STYLES[chosen].heavy, 900, w * 0.64, h * 0.3);
    const tick = Math.floor(age / 60);
    const shake = size * (0.025 + 0.12 * (1 - ease(age / 380)));
    ctx.globalCompositeOperation = "screen";
    for (const [color, side] of [["#ff2255", -1], ["#22d8ff", 1]]) {
      ctx.fillStyle = color;
      ctx.fillText(text, side * shake * (0.5 + noise(seed + tick + side)), (noise(tick + side * 9) - 0.5) * shake);
    }
    ctx.globalCompositeOperation = "source-over";
    ctx.fillStyle = "#fff";
    ctx.fillText(text, 0, 0);
    // A torn strip slides sideways.
    if (age < 420) {
      ctx.beginPath();
      ctx.rect(-w, (noise(seed + tick) - 0.5) * size * 0.7, w * 2, size * 0.12);
      ctx.clip();
      ctx.fillText(text, (noise(tick + 3) - 0.5) * size * 0.5, 0);
    }
    return [ctx.measureText(text).width / 2, size * 0.55];
  };
  // A sheen of the cover's colours running across the word.
  LOOKS.gradient = (ctx, { word, w, h, age }) => {
    const { heavy, italic } = STYLES[chosen];
    const size = fit(ctx, word, heavy, `${italic ? "italic " : ""}900`, w * 0.64, h * 0.32);
    const width = ctx.measureText(word).width;
    const [first = 22, second = 190] = hues();
    const shift = ((age / 1600) % 1) * width;
    const sheen = ctx.createLinearGradient(-width + shift, -size / 2, width + shift, size / 2);
    [first, second, first, second, first].forEach((hue, i) => sheen.addColorStop(i / 4, `hsl(${hue} 95% ${i % 2 ? 78 : 66}%)`));
    ctx.lineJoin = "round";
    ctx.lineWidth = size * 0.07;
    ctx.strokeStyle = "rgba(0,0,0,0.6)";
    ctx.strokeText(word, 0, 0);
    ctx.fillStyle = sheen;
    ctx.fillText(word, 0, 0);
    return [width / 2, size * 0.55];
  };
  // A neon tube that stutters as it lights.
  LOOKS.neon = (ctx, { word, w, h, age }) => {
    const size = fit(ctx, word, STYLES[chosen].gentle, 700, w * 0.6, h * 0.3);
    const color = `hsl(${hues()[0] ?? 320} 100% 62%)`;
    if (age < 260 && Math.floor(age / 55) % 2) ctx.globalAlpha *= 0.35;
    ctx.lineJoin = "round";
    ctx.strokeStyle = color;
    ctx.shadowColor = color;
    for (const [lineWidth, blur] of [[size * 0.075, size * 0.4], [size * 0.04, size * 0.16]]) {
      ctx.lineWidth = lineWidth;
      ctx.shadowBlur = blur;
      ctx.strokeText(word, 0, 0);
    }
    ctx.shadowBlur = 0;
    ctx.lineWidth = Math.max(1, size * 0.012);
    ctx.strokeStyle = "#fff";
    ctx.strokeText(word, 0, 0);
    return [ctx.measureText(word).width / 2, size * 0.6];
  };
  // A deep stack of coloured layers fanning out below the word.
  LOOKS.tower = (ctx, { word, w, h, age }) => {
    const text = word.toUpperCase();
    const size = fit(ctx, text, STYLES[chosen].heavy, 900, w * 0.6, h * 0.28);
    const hue = hues()[0] ?? 22;
    const out = ease(age / 360);
    for (let i = 5; i >= 1; i -= 1) {
      ctx.fillStyle = `hsl(${hue + i * 32} 85% 55%)`;
      ctx.fillText(text, 0, i * size * 0.085 * out);
    }
    ctx.fillStyle = "#fff";
    ctx.fillText(text, 0, 0);
    return [ctx.measureText(text).width / 2, size * 0.85];
  };
  // White capitals cut through with slanting bands of colour.
  LOOKS.stripes = (ctx, { word, w, h, age }) => {
    const text = word.toUpperCase();
    const size = fit(ctx, text, STYLES[chosen].heavy, 900, w * 0.66, h * 0.32);
    const width = ctx.measureText(text).width;
    const tile = document.createElement("canvas");
    tile.width = tile.height = 24;
    const paint = tile.getContext("2d");
    paint.fillStyle = "#fff";
    paint.fillRect(0, 0, 24, 24);
    paint.strokeStyle = extrude();
    paint.lineWidth = 7;
    for (const x of [-12, 12, 36]) {
      paint.beginPath();
      paint.moveTo(x - 6, 30);
      paint.lineTo(x + 18, -6);
      paint.stroke();
    }
    const bands = ctx.createPattern(tile, "repeat");
    bands.setTransform(new DOMMatrix().translate((age / 30) % 24, 0));
    ctx.shadowColor = "#000b";
    ctx.shadowBlur = 20;
    ctx.fillStyle = bands;
    ctx.fillText(text, 0, 0);
    return [width / 2, size * 0.55];
  };
  // The word repeated on two tapes running opposite ways behind it.
  LOOKS.ticker = (ctx, { word, w, h, seed, age }) => {
    const text = word.toUpperCase();
    const size = fit(ctx, text, STYLES[chosen].heavy, 900, w * 0.6, h * 0.3);
    const strip = `${text} \u2022 `;
    ctx.save();
    ctx.font = `900 ${size * 0.3}px ${STYLES[chosen].heavy}`;
    const step = Math.max(ctx.measureText(strip).width, 1);
    ctx.textAlign = "left";
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.rotate((noise(seed) - 0.5) * 0.08 - side * 0.04);
      ctx.translate(0, side * size * 0.82);
      ctx.fillStyle = extrude();
      ctx.fillRect(-w, -size * 0.22, w * 2, size * 0.44);
      ctx.fillStyle = "#120d0b";
      for (let x = -w + ((side * age * 0.09) % step) - step; x < w; x += step) ctx.fillText(strip, x, size * 0.02);
      ctx.restore();
    }
    ctx.restore();
    slab(ctx, text, size);
    return [ctx.measureText(text).width / 2, size * 1.05];
  };

  // The effects from fx/, run as looks. One that fails shows the plain word.
  const extras = (window.VinylFx?.list ?? []).map(({ name, draw }) => {
    LOOKS[name] = (ctx, { word, w, h, seed, age }) => {
      const text = word.toUpperCase();
      const { heavy } = STYLES[chosen];
      const size = fit(ctx, text, heavy, 900, w * 0.6, h * 0.28);
      const width = ctx.measureText(text).width;
      const [hue = 22, hue2 = 190] = hues();
      const { clamp, ease, pop, noise, letters } = window.VinylFx;
      ctx.fillStyle = "#fff";
      ctx.save();
      try {
        draw(ctx, { text, size, width, font: heavy, weight: 900, w, h, age, seed, hue, hue2, clamp, ease, pop, noise, letters });
        ctx.restore();
      } catch (error) {
        ctx.restore();
        console.warn(`text effect ${name} failed:`, error);
        ctx.fillText(text, 0, 0);
      }
      return [width / 2, size * 0.9];
    };
    return name;
  });
  let order = [...extras];
  let turn = 0;
  let turnKey = "";

  // Where a word starts from, `left` falling from 1 to 0 as it arrives.
  const ENTRIES = {
    pop: (ctx, left, t) => ctx.scale(0.62 + 0.38 * pop(t), 0.62 + 0.38 * pop(t)),
    zoom: (ctx, left) => ctx.scale(1 + left * 0.9, 1 + left * 0.9),
    slide: (ctx, left, t, w) => ctx.translate(left * w * 0.22, 0),
    rise: (ctx, left, t, w, h) => ctx.translate(0, left * h * 0.09),
    drop: (ctx, left, t, w, h) => ctx.translate(0, (pop(t) - 1) * h * 0.3),
    swing: (ctx, left) => ctx.rotate(-left * 0.28),
    stretch: (ctx, left) => ctx.scale(1 + left * 1.4, 1 - left * 0.6),
    flip: (ctx, left) => ctx.scale(1, Math.max(1 - left, 0.04)),
    spin: (ctx, left) => {
      ctx.rotate(left * 1.1);
      ctx.scale(1 - left * 0.6, 1 - left * 0.6);
    },
  };

  // A whole line keeps to one gentle look, or mixes the others word by word.
  function look(list, index, seed) {
    const { looks } = STYLES[chosen];
    // Two phrases in three get the next extra effect, so none comes round soon.
    if (order.length && (seed + index) % 3 !== 0) {
      if (turnKey !== `${seed}|${index}`) {
        turnKey = `${seed}|${index}`;
        turn += 1;
      }
      return order[turn % order.length];
    }
    if (looks.includes("soft") && Math.floor(noise(seed) * 3) === 0) return "soft";
    const roll = noise(seed + index * 7 + 1);
    // Splitting needs a word before and letters enough to break.
    const loud = looks.filter((name) => name !== "soft" && (name !== "split" || (index > 0 && [...list[index]].length >= 4 && !list[index].includes(" "))));
    return loud[Math.floor(roll * loud.length)] ?? "block";
  }

  // The line in rows of capitals, the words already sung in full white.
  function wholeLine(ctx, list, w, h) {
    const elapsed = line.positionMs - line.startMs + (line.playing ? performance.now() - receivedAt : 0);
    const texts = list.map((word) => word.text.toUpperCase());
    let size = Math.min(w * 0.062, h * 0.12);
    let rows;
    for (;;) {
      ctx.font = `900 ${size}px ${STYLES[chosen].heavy}`;
      rows = [[]];
      texts.forEach((text, i) => {
        const row = rows[rows.length - 1];
        const wider = [...row.map((j) => texts[j]), text].join(" ");
        if (row.length && ctx.measureText(wider).width > w * 0.84) rows.push([i]);
        else row.push(i);
      });
      if (rows.length * size * 1.15 <= h * 0.58 || size <= 18) break;
      size *= 0.9;
    }
    ctx.textAlign = "left";
    ctx.shadowColor = "#000d";
    ctx.shadowBlur = size * 0.3;
    const space = ctx.measureText(" ").width;
    rows.forEach((row, r) => {
      let x = (w - ctx.measureText(row.map((j) => texts[j]).join(" ")).width) / 2;
      const y = h * 0.45 + (r - (rows.length - 1) / 2) * size * 1.15;
      for (const i of row) {
        ctx.fillStyle = reduced.matches || list[i].at <= elapsed ? "#fff" : "rgba(255,255,255,0.45)";
        ctx.fillText(texts[i], x, y);
        x += ctx.measureText(texts[i]).width + space;
      }
    });
    ctx.shadowBlur = 0;
    ctx.textAlign = "center";
  }

  let key = "";
  let shownAt = 0;
  let leaving = null; // { text, at }
  let shown = "";

  function kinetic(ctx, w, h, time) {
    const timed = line ? words() : [];
    if (isFast(timed)) {
      // No pop, drift or ghost word: at this speed they only smear together.
      key = shown = "";
      leaving = null;
      backdrop(ctx, w, h, time, 0);
      // Darker behind, so a bright cover does not swallow the words.
      ctx.fillStyle = "rgba(0,0,0,0.3)";
      ctx.fillRect(0, 0, w, h);
      ctx.textBaseline = "middle";
      wholeLine(ctx, timed, w, h);
      return;
    }
    // Most lines of a few words or more gather into a poster (kinetic-club.js).
    const mark = line ? Math.round(line.startMs / 10) : 0;
    if (window.VinylClub && timed.length >= 3 && noise(mark + 5) < 0.65) {
      key = shown = "";
      leaving = null;
      const elapsed = line.positionMs - line.startMs + (line.playing ? performance.now() - receivedAt : 0);
      window.VinylClub.draw(ctx, w, h, time, timed, elapsed, mark);
      return;
    }
    const groups = line ? phrases() : [];
    const list = groups.map((group) => group.text);
    let index = list.length ? (reduced.matches ? list.length - 1 : current(groups)) : -1;
    // A small clock correction must not flip back to the word before.
    if (key === `${line?.startMs}|${index + 1}`) index += 1;
    const next = list.length ? `${line.startMs}|${index}` : "";
    const now = performance.now();
    if (next !== key) {
      if (shown) leaving = { text: shown, at: now };
      key = next;
      shownAt = now;
      shown = list[index] ?? "";
    }
    const age = now - shownAt;
    backdrop(ctx, w, h, time, list.length && !reduced.matches ? 1 - ease(age / 260) : 0);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const cy = h * 0.45;

    // The last word drifts up and away, large and faint.
    if (leaving && !reduced.matches) {
      const t = (now - leaving.at) / 520;
      if (t < 1) {
        ctx.save();
        ctx.globalAlpha = 0.34 * (1 - t);
        ctx.translate(w / 2, cy - h * (0.16 + 0.2 * ease(t)));
        fit(ctx, leaving.text.toUpperCase(), BLOCK, 900, w * 0.5, h * 0.2);
        ctx.fillStyle = "#e8d9cf";
        ctx.fillText(leaving.text.toUpperCase(), 0, 0);
        ctx.restore();
      }
    }
    if (index < 0) return; // No lyrics: just the cover.

    const seed = Math.round(line.startMs / 10);
    const style = look(list, index, seed);
    const enter = reduced.matches ? 1 : clamp(age / (STYLES[chosen].enter === "pop" ? 190 : 260));
    ctx.save();
    ctx.translate(w / 2, cy);
    ENTRIES[STYLES[chosen].enter](ctx, 1 - ease(enter), enter, w, h);
    const zoom = 1 + Math.min(age, 2000) * 0.000018;
    ctx.scale(zoom * (style === "soft" ? 1 : 0.92), zoom);
    ctx.globalAlpha = ease(enter * 1.6);
    if (enter < 0.6) ctx.filter = `blur(${(0.6 - enter) * 14}px)`;
    const [halfWidth, halfHeight] = LOOKS[style](ctx, {
      word: list[index], before: list[index - 1], after: list[index + 1], w, h, seed: seed + index, age: reduced.matches ? 1e4 : age,
    });
    ctx.restore();

    // In the loud looks the words just sung sit in a small card above.
    if (style === "block" || style === "card" || style === "marker") {
      const before = list.slice(Math.max(index - 2, 0), index).join(" ");
      const size = Math.max(14, Math.min(w * 0.022, 30));
      const x = w / 2 - (noise(seed + index) - 0.2) * halfWidth * 0.7;
      tag(ctx, before.length > 14 ? list[index - 1] : before, x, cy - halfHeight - size * 1.5, size, seed + index);
    }
  }

  window.VinylScenes = Object.assign(window.VinylScenes || {}, { kinetic });
})();
