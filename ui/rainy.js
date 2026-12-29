// Rainy Night: neon lettering behind a wet pane. The line being sung stacks up
// row by row on black, in white or neon, with drops and runs of rain on the
// glass over it. Load before themes.js.
(() => {
  const FONT = '"League Spartan", "Segoe UI Black", "Segoe UI", "Arial Black", sans-serif';
  const ROWS = 3; // Rows on the screen at once; a longer line takes turns.
  const ENTER_MS = 320;
  const LEAVE_MS = 220;
  const GLITCH_MS = 220;
  const SERIF = '"Bodoni MT Condensed", "Bodoni MT", "Didot", "Times New Roman", serif';
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");

  const clamp = (t) => Math.min(Math.max(t, 0), 1);
  const ease = (t) => 1 - (1 - clamp(t)) ** 3;
  const noise = (n) => {
    const x = Math.sin(n * 127.1 + 11.7) * 43758.5453;
    return x - Math.floor(x);
  };

  const WHITE = { glow: "#ffffff", ink: "#ffffff" };
  const PINK = { glow: "#ffb9bd", ink: "#fff4f2" };
  const CYAN = { glow: "#12dcf2", ink: "#4cf0ff" };
  const LILAC = { glow: "#a070ff", ink: "#eee2ff" };
  const PURPLE = { glow: "#c22bd0", ink: "#e060ec", hollow: true };
  const RED = { glow: "#ff2a2a", ink: "#ff5757" };
  const BLUE = { glow: "#2438ff", ink: "#4a5cff" };
  const GOLD = { glow: "#ffd76a", ink: "#fff0b8" };
  const MAGENTA = { glow: "#ff2fd0", ink: "#ff63de" };
  // The one loud colour of a headline page, whose other rows are white.
  const LOUD = [MAGENTA, RED, BLUE, CYAN, GOLD, LILAC, PINK];
  // The colour of each row in turn; one is picked for every page of rows.
  const LOOKS = [
    [WHITE, WHITE, WHITE],
    [CYAN, WHITE, CYAN],
    [WHITE, WHITE, PURPLE],
    [WHITE, PURPLE, WHITE],
    [WHITE, LILAC, WHITE],
    [PINK, WHITE, PINK],
    [RED, RED, RED],
    [WHITE, BLUE, WHITE],
    [GOLD, GOLD, GOLD],
    [WHITE, MAGENTA, WHITE],
  ];

  let line = null; // { text, words, startMs, endMs, positionMs, playing }
  let receivedAt = 0;
  let rows = []; // The line cut into rows: { text, at: ms from the line's start }
  let page = null; // { key, look, glitch, born: ms per shown row, y: eased places }
  let leaving = null; // { page, since }
  let drawnAt = 0;

  window.addEventListener("vinyldock:line", ({ detail }) => {
    const next = detail?.text ? detail : null;
    receivedAt = performance.now();
    const changed = next?.startMs !== line?.startMs || next?.text !== line?.text;
    line = next;
    if (changed) rows = line ? cut() : [];
  });

  let song = "";
  window.addEventListener("vinyldock:track", ({ detail }) => {
    const name = detail ? `${detail.title}|${detail.artist}` : "";
    if (!name || name === song) return;
    song = name;
    page = leaving = null;
  });

  // Each word and when it starts. Without word timings it is guessed from letters.
  function words() {
    if (line.words?.length) {
      return line.words
        .map((word) => ({ text: word.text.trim(), at: word.timeMs - line.startMs }))
        .filter((word) => word.text);
    }
    const list = line.text.split(/\s+/).filter((text) => /[\p{L}\p{N}]/u.test(text));
    const total = list.reduce((sum, text) => sum + text.length + 1.5, 0);
    const span = Math.max(Math.min(line.endMs - line.startMs, total * 110), 1);
    let done = 0;
    return list.map((text) => {
      const word = { text, at: (done / total) * span };
      done += text.length + 1.5;
      return word;
    });
  }

  // Short words share a row; a long one has its own.
  function cut() {
    const out = [];
    for (const word of words()) {
      const last = out.at(-1);
      if (last && last.count < 3 && last.text.length + word.text.length < 11) {
        last.text += ` ${word.text}`;
        last.count += 1;
      } else {
        out.push({ text: word.text, at: word.at, count: 1 });
      }
    }
    return out;
  }

  // ---- Neon rows, each painted once and kept ----

  const kept = new Map();
  const ruler = document.createElement("canvas").getContext("2d");

  function sprite(text, color, size, scale, font = FONT) {
    const key = `${text}|${font}|${color.ink}|${color.hollow}|${Math.round(size)}|${scale}`;
    let made = kept.get(key);
    if (made) return made;
    ruler.font = `900 ${size}px ${font}`;
    ruler.letterSpacing = `${size * 0.015}px`;
    const pad = size * 0.7;
    const wide = ruler.measureText(text).width + pad * 2;
    const high = size * 1.2 + pad * 2;
    const canvas = document.createElement("canvas");
    canvas.width = Math.ceil(wide * scale);
    canvas.height = Math.ceil(high * scale);
    const ctx = canvas.getContext("2d");
    ctx.scale(scale, scale);
    ctx.font = ruler.font;
    ctx.letterSpacing = ruler.letterSpacing;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineJoin = "round";
    const [x, y] = [wide / 2, high / 2];
    const trace = () => {
      if (color.hollow) ctx.strokeText(text, x, y);
      else ctx.fillText(text, x, y);
    };
    ctx.fillStyle = ctx.strokeStyle = color.ink;
    ctx.lineWidth = Math.max(size * 0.028, 1.2);
    ctx.shadowColor = color.glow;
    // Wide haze first, then tighter light round the letters.
    for (const blur of [0.55, 0.26, 0.09]) {
      ctx.shadowBlur = size * blur * scale;
      trace();
    }
    ctx.shadowBlur = 0;
    trace();
    made = { canvas, wide, high };
    kept.set(key, made);
    if (kept.size > 60) kept.delete(kept.keys().next().value);
    return made;
  }

  // ---- The words ----

  function update() {
    const now = performance.now();
    if (!line || rows.length === 0) {
      if (page) leaving = { page, since: now };
      page = null;
      return;
    }
    const elapsed = line.positionMs - line.startMs + (line.playing ? now - receivedAt : 0);
    const sung = reduced.matches ? rows.length - 1 : Math.max(rows.findLastIndex((row) => row.at <= elapsed), 0);
    const turn = Math.floor(sung / ROWS);
    const key = `${line.startMs}|${line.text}|${turn}`;
    if (key !== page?.key) {
      if (page) leaving = { page, since: now };
      const pick = Math.floor(noise(Math.floor(line.startMs / 10) + turn * 17 + 3) * 997);
      // Some pages are a headline: a huge loud word with small ones set about it.
      const all = rows.slice(turn * ROWS, turn * ROWS + ROWS).map((row) => row.text.toLocaleUpperCase());
      const headline = all.length > 1 && pick % 5 < 3;
      const main = all.reduce((best, text, i) => (text.length > all[best].length ? i : best), 0);
      page = {
        key,
        all,
        main,
        headline,
        loud: LOUD[(pick >> 2) % LOUD.length],
        tilt: (noise(pick + 5) - 0.5) * 0.09,
        font: pick % 7 === 1 ? SERIF : FONT,
        look: LOOKS[pick % LOOKS.length],
        glitch: pick % 3 === 0,
        texts: [],
        born: [],
        y: [],
      };
    }
    const shown = rows.slice(turn * ROWS, turn * ROWS + ROWS);
    const count = sung - turn * ROWS + 1;
    page.born.length = page.texts.length = page.y.length = Math.min(page.born.length, count);
    while (page.born.length < count) {
      page.texts.push(shown[page.born.length].text.toLocaleUpperCase());
      page.born.push(now);
    }
  }

  // Each row is as large as fits, so a lone word stands huge.
  function sizes(texts, w, h) {
    ruler.letterSpacing = "0px";
    ruler.font = `900 100px ${FONT}`;
    const room = Math.min(w * 0.66, h * 1.25);
    const out = texts.map((text) => {
      const fits = (100 * room) / Math.max(ruler.measureText(text).width * 1.02, 1);
      return Math.min(Math.max(fits, h * 0.05), h * (texts.length === 1 ? 0.21 : 0.17));
    });
    const tall = out.reduce((sum, size) => sum + size, 0);
    const shrink = Math.min(1, (h * 0.52) / tall);
    return out.map((size) => Math.round(size * shrink));
  }

  // Where each row of a headline goes: the loud one in the middle, rows before
  // it small above its left end, rows after it small below its right end.
  function spread(shape, w, h) {
    ruler.letterSpacing = "0px";
    ruler.font = `900 100px ${shape.font}`;
    const measure = (text) => ruler.measureText(text).width / 100;
    const big = Math.min((w * 0.7) / measure(shape.all[shape.main]), h * 0.27);
    const small = Math.min(Math.max(big * 0.34, h * 0.05), h * 0.095);
    const half = (measure(shape.all[shape.main]) * big) / 2;
    return shape.all.map((text, i) => {
      if (i === shape.main) return { size: Math.round(big), x: 0, y: 0 };
      const side = Math.sign(i - shape.main);
      const far = Math.abs(i - shape.main);
      const inset = Math.max(half - (measure(text) * small) / 2, 0);
      return { size: Math.round(small), x: side * inset, y: side * (big * 0.56 + small * (far - 0.3) * 1.15) };
    });
  }

  function drawPage(ctx, w, h, shape, alpha, passed, scale) {
    if (!shape.born.length) return;
    const now = performance.now();
    const places = shape.headline ? spread(shape, w, h) : null;
    const each = places ? places.slice(0, shape.texts.length).map((place) => place.size) : sizes(shape.texts, w, h);
    const gap = h * 0.012;
    // Gurmukhi, Devanagari and the like hang lower and reach higher than capitals.
    const deep = shape.texts.some((text) => /[^\p{Script=Latin}\p{Script=Common}]/u.test(text)) ? 1.28 : 0.98;
    const tall = each.reduce((sum, size) => sum + size * deep + gap, -gap);
    let top = h * 0.46 - tall / 2;
    ctx.save();
    ctx.translate(w / 2, h * 0.46);
    ctx.rotate(shape.tilt * (shape.headline ? 1 : 0.4));
    ctx.translate(-w / 2, -h * 0.46);
    const step = reduced.matches ? 1 : 1 - Math.exp(-passed / 110);
    each.forEach((size, i) => {
      const target = places ? h * 0.46 + places[i].y : top + (size * deep) / 2;
      top += size * deep + gap;
      // Rows already there glide up to make room.
      shape.y[i] = shape.y[i] === undefined ? target : shape.y[i] + (target - shape.y[i]) * step;
      const age = now - shape.born[i];
      const arrived = reduced.matches ? 1 : ease(age / ENTER_MS);
      const color = places ? (i === shape.main ? shape.loud : WHITE) : shape.look[i % shape.look.length];
      const { canvas, wide, high } = sprite(shape.texts[i], color, size, scale, shape.font);
      const grow = 1 + (1 - arrived) * 0.14;
      const x = w / 2 + (places ? places[i].x : 0);
      const y = shape.y[i];
      if (places && i === shape.main && !reduced.matches) {
        // A faint echo of the loud word, swelling slowly behind it.
        const far = 1.28 + Math.min(age / 9000, 0.25);
        ctx.globalAlpha = alpha * arrived * 0.11;
        ctx.drawImage(canvas, x - (wide * far) / 2, y - (high * far) / 2, wide * far, high * far);
        ctx.globalAlpha = 1;
      }
      ctx.save();
      ctx.translate(x, y);
      // A haze of the row's colour in the wet air round it.
      ctx.save();
      ctx.scale(wide * 0.56, size * 1.5);
      const haze = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
      haze.addColorStop(0, `${color.glow}3a`);
      haze.addColorStop(1, `${color.glow}00`);
      ctx.globalAlpha = alpha * arrived;
      ctx.fillStyle = haze;
      ctx.fillRect(-1, -1, 2, 2);
      ctx.restore();
      ctx.scale(grow, grow);
      ctx.globalAlpha = alpha * arrived;
      if (shape.glitch && i === shape.born.length - 1 && age < GLITCH_MS && !reduced.matches) {
        // Slices knocked sideways, settling into place.
        const slip = (1 - age / GLITCH_MS) * size * 0.3;
        const slice = canvas.height / 14;
        for (let n = 0; n < 14; n += 1) {
          const dx = (noise(n + Math.floor(age / 55) * 14) - 0.5) * slip;
          ctx.drawImage(canvas, 0, n * slice, canvas.width, slice, dx - wide / 2, -high / 2 + (n * high) / 14, wide, high / 14 + 0.5);
        }
      } else {
        ctx.drawImage(canvas, -wide / 2, -high / 2, wide, high);
      }
      ctx.restore();
    });
    ctx.restore();
  }

  // ---- The wet pane ----

  const pane = document.createElement("canvas");

  // A bead of water: dark at the top, a glint along the bottom.
  function bead(ctx, x, y, r) {
    ctx.fillStyle = "rgba(0,0,0,0.6)";
    ctx.beginPath();
    ctx.ellipse(x, y, r * 0.85, r * 1.1, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(235,240,255,0.85)";
    ctx.lineWidth = Math.max(r * 0.3, 0.6);
    ctx.beginPath();
    ctx.ellipse(x, y, r * 0.7, r * 0.95, 0, Math.PI * 0.12, Math.PI * 0.88);
    ctx.stroke();
  }

  // The beads that stay put are painted once for each window size.
  function beads(w, h, scale) {
    const [wide, high] = [Math.round(w * scale), Math.round(h * scale)];
    if (pane.width === wide && pane.height === high) return;
    [pane.width, pane.height] = [wide, high];
    const ctx = pane.getContext("2d");
    ctx.scale(scale, scale);
    const unit = Math.min(w, h) / 700;
    const count = Math.round((w * h) / 3200);
    for (let i = 0; i < count; i += 1) {
      // Thickest where the words are.
      const near = i % 3 !== 0;
      const x = near ? w * (0.5 + (noise(i) - 0.5) * 0.8) : noise(i) * w;
      const y = near ? h * (0.47 + (noise(i + 0.5) - 0.5) * 0.7) : noise(i + 0.5) * h;
      ctx.globalAlpha = 0.4 + noise(i + 0.25) * 0.6;
      bead(ctx, x, y, (0.6 + noise(i + 0.75) ** 4 * 3) * unit);
    }
  }

  // Drops sliding down the glass: a few big ones that leave a wet trail, and
  // many small ones. Each catches and then slips, but never goes back.
  function runs(ctx, w, h, time) {
    const unit = Math.min(w, h) / 700;
    for (let i = 0; i < 160; i += 1) {
      const big = i < 10;
      const speed = big ? 0.14 + noise(i + 1) ** 2 * 0.45 : 0.05 + noise(i + 1) * 0.17;
      const gone = time * speed + noise(i + 2) * 1.3;
      const round = Math.floor(gone / 1.3);
      const t = gone - round * 1.3;
      const eased = t + Math.sin(t * 16 + i) / 22;
      const x = w * (0.02 + 0.96 * noise(i + round * 31 + 3));
      const y = eased * h - h * 0.12;
      const sway = (at) => x + Math.sin(at * 0.03 + i) * 2.6 * unit;
      if (!big) {
        ctx.globalAlpha = 0.45 + noise(i + 6) * 0.55;
        bead(ctx, sway(y), y, (1 + noise(i + 5) * 2) * unit);
        ctx.globalAlpha = 1;
        continue;
      }
      const long = h * (0.06 + speed * 0.3 + noise(i + round * 13 + 4) * 0.08);
      const trail = ctx.createLinearGradient(0, y - long, 0, y);
      trail.addColorStop(0, "rgba(220,230,255,0)");
      trail.addColorStop(1, "rgba(220,230,255,0.55)");
      ctx.strokeStyle = trail;
      ctx.lineWidth = (1.4 + noise(i + 7) * 1.4) * unit;
      ctx.beginPath();
      ctx.moveTo(sway(y - long), y - long);
      for (let k = 1; k <= 8; k += 1) ctx.lineTo(sway(y - long + (long * k) / 8), y - long + (long * k) / 8);
      ctx.stroke();
      bead(ctx, sway(y), y, (2.6 + noise(i + 5) * 3.4) * unit);
    }
  }

  function rainy(ctx, w, h, time) {
    const now = performance.now();
    const passed = Math.min(now - drawnAt, 100);
    drawnAt = now;
    update();
    const scale = Math.min(ctx.getTransform().a || 1, 2);
    ctx.fillStyle = "#010103";
    ctx.fillRect(0, 0, w, h);
    // Now and then, faint far-off lightning behind the words.
    const since = (time % 17) - 9;
    if (!reduced.matches && since >= 0 && since < 0.7) {
      ctx.fillStyle = `rgba(150,175,255,${0.14 * Math.sin((since / 0.7) * Math.PI)})`;
      ctx.fillRect(0, 0, w, h);
    }
    if (leaving) {
      const gone = (now - leaving.since) / LEAVE_MS;
      if (gone >= 1 || reduced.matches) leaving = null;
      else drawPage(ctx, w, h, leaving.page, (1 - gone) ** 2, passed, scale);
    }
    if (page) drawPage(ctx, w, h, page, 1, passed, scale);
    // The water is drawn by rainy-glass.js; without it, flat beads and runs.
    if (window.RainGlass?.(ctx, reduced.matches ? 0 : time)) return;
    beads(w, h, scale);
    ctx.drawImage(pane, 0, 0, w, h);
    runs(ctx, w, h, reduced.matches ? 0 : time);
  }

  window.VinylScenes = Object.assign(window.VinylScenes || {}, { rainy });
})();
