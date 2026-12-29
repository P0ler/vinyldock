// Luna: the line being sung on the left, the sung word jumping larger, and the
// cover in a white halo on the right, over silk in the cover's own colours. Each
// song has its own folds and lettering, and some words bring out an effect from
// luna-words.js. Load before themes.js.
(() => {
  const FONT = '"Inter", "Segoe UI Variable Display", "Segoe UI", "Arial", sans-serif';
  const LINE_IN_MS = 380;
  const TINT_MS = 900;
  const SWITCH_MS = 700;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  const clamp = (t) => Math.min(Math.max(t, 0), 1);
  const ease = (t) => 1 - (1 - clamp(t)) ** 3;

  let line = null; // { text, words, startMs, endMs, positionMs, playing, nextText }
  let before = ""; // The line sung last.
  let receivedAt = 0;
  let lineAt = 0;
  // What this song looks like: how its folds lie, and hollow or solid letters.
  let look = { seed: 0.3, hollow: false };
  // Each sung word lifts the silk for a moment.
  const beat = { drive: 0, swell: 0, at: 0, word: "" };

  let effect = null; // The effect the line calls for.
  let gone = null; // The one fading away.
  let effectAt = -1e9;

  function setEffect(wanted) {
    if (wanted !== effect) [gone, effect, effectAt] = [effect, wanted, performance.now()];
  }

  window.addEventListener("vinyldock:line", ({ detail }) => {
    const next = detail?.text ? detail : null;
    receivedAt = performance.now();
    if (next && next.startMs !== line?.startMs) {
      before = line?.text ?? "";
      lineAt = receivedAt;
    }
    setEffect(next ? window.LunaWords.pick(next.text) : null);
    line = next;
  });

  let song = "";
  window.addEventListener("vinyldock:track", ({ detail }) => {
    const name = detail ? `${detail.title}|${detail.artist}` : "";
    if (!name || name === song) return;
    song = name;
    before = "";
    setEffect(null);
    let mix = 2166136261;
    for (const char of name) mix = Math.imul(mix ^ char.codePointAt(0), 16777619) >>> 0;
    look = { seed: (mix % 1000) / 1000, hollow: mix % 3 === 0 };
  });

  function pulse(now) {
    const passed = Math.min(now - beat.at, 100);
    beat.at = now;
    beat.drive *= Math.exp(-passed / 320);
    beat.swell += (beat.drive - beat.swell) * (1 - Math.exp(-passed / 110));
  }

  // ---- Backdrops ----

  // Worked out point by point on a small canvas, then stretched, which is soft.
  const small = document.createElement("canvas");
  small.width = 192;
  small.height = 108;
  const silkCtx = small.getContext("2d");
  const cloth = silkCtx.createImageData(small.width, small.height);

  // The cover's two colours, eased from the last song's to this one's.
  let tint = ["#ffffff", "#cfd6e6"];
  let oldTint = tint;
  let tintAt = -1e9;

  function colour(now) {
    const wanted = window.VinylAccent ?? tint;
    if (String(wanted) !== String(tint)) [oldTint, tint, tintAt] = [tint, wanted, now];
    const mixed = clamp((now - tintAt) / TINT_MS);
    silkCtx.save();
    silkCtx.globalCompositeOperation = "color";
    for (const [pair, alpha] of [[oldTint, 0.85], [tint, 0.85 * mixed]]) {
      const across = silkCtx.createLinearGradient(0, 0, small.width, small.height);
      across.addColorStop(0, pair[0]);
      across.addColorStop(1, pair[1]);
      silkCtx.globalAlpha = alpha;
      silkCtx.fillStyle = across;
      silkCtx.fillRect(0, 0, small.width, small.height);
    }
    silkCtx.restore();
  }

  // Folds of cloth hanging and slowly moving. `bright` is 0 to 1 or a little over.
  function silk(ctx, w, h, time, bright, now) {
    const { data } = cloth;
    const t = time * 1.6 + look.seed * 40;
    const turn = (look.seed - 0.5) * 2.2;
    const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
    let i = 0;
    for (let y = 0; y < small.height; y += 1) {
      for (let x = 0; x < small.width; x += 1) {
        const across = (x / small.width) * 3.2;
        const down = (y / small.height) * 1.8;
        const u = across * cos + down * sin;
        const v = down * cos - across * sin;
        const wx = u + 0.55 * Math.sin(v * 2.1 + t * 0.23) + 0.22 * Math.sin(v * 4.7 - t * 0.31 + u);
        const wy = v + 0.45 * Math.sin(u * 1.7 - t * 0.19);
        const fold =
          0.55 * Math.sin(wx * 3.4 + 1.7 * Math.sin(wy * 2.3 + t * 0.11)) +
          0.27 * Math.sin(wx * 7.3 - wy * 1.9 + t * 0.17) +
          0.18 * Math.sin((wx + wy) * 2.2 - t * 0.09);
        const light = (14 + 150 * clamp(fold * 0.62 + 0.45) ** 2) * bright;
        data[i] = light;
        data[i + 1] = light;
        data[i + 2] = light;
        data[i + 3] = 255;
        i += 4;
      }
    }
    silkCtx.putImageData(cloth, 0, 0);
    colour(now);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(small, 0, 0, w, h);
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

  // One word in the song's lettering. `current` is the word being sung.
  function letter(ctx, text, size, current, shine) {
    ctx.lineJoin = "round";
    if (look.hollow && !current && !shine) {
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
    if (shine) {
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

  function lyrics(ctx, w, h, now) {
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
    const sung = `${line.startMs}:${current}`;
    if (current >= 0 && sung !== beat.word) [beat.word, beat.drive] = [sung, 1];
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
        let shine = null;
        const tones = effect && window.LunaWords.shine(effect);
        if (tones) {
          shine = ctx.createLinearGradient(0, -size, widths[at] / grow(i), size * 0.2);
          shine.addColorStop(0, i % 2 ? "#ffffff" : tones[0]);
          shine.addColorStop(0.55, "#ffffff");
          shine.addColorStop(1, i % 2 ? tones[1] : "#ffffff");
        }
        letter(ctx, texts[i], size, i === current, shine);
        ctx.restore();
        left += widths[at] + space;
      });
    });
    ctx.restore();
  }

  const layer = document.createElement("canvas");

  // One effect over the silk. Drawn apart, as each sets its own strengths.
  function lay(name, alpha, ctx, w, h, time) {
    if (!name || alpha <= 0) return;
    const [wide, high] = [Math.round(w), Math.round(h)];
    if (layer.width !== wide || layer.height !== high) [layer.width, layer.height] = [wide, high];
    const on = layer.getContext("2d");
    on.clearRect(0, 0, wide, high);
    window.LunaWords.draw(name, on, wide, high, time);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.drawImage(layer, 0, 0, w, h);
    ctx.restore();
  }

  function luna(ctx, w, h, time) {
    const now = performance.now();
    pulse(now);
    const lifted = reduced.matches ? 0 : Math.min(beat.swell * 1.6, 1);
    const bright = (look.hollow ? 0.45 : 0.85) + 0.3 * lifted;
    silk(ctx, w, h, time, bright, now);
    const mixed = reduced.matches ? 1 : ease((now - effectAt) / SWITCH_MS);
    lay(gone, 1 - mixed, ctx, w, h, time);
    lay(effect, mixed, ctx, w, h, time);
    // Darker round the edges, so the words and cover stand out.
    const shade = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.35, w / 2, h / 2, Math.max(w, h) * 0.66);
    shade.addColorStop(0, "rgba(0,0,0,0.12)");
    shade.addColorStop(1, "rgba(0,0,0,0.78)");
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, w, h);
    cover(ctx, w, h);
    if (line) lyrics(ctx, w, h, now); // No lyrics: just the cover.
  }

  window.VinylScenes = Object.assign(window.VinylScenes || {}, { luna });
})();
