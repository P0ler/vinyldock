// Lyric stage themes: kinetic words over blurred cover art, and a rainy
// window in dark and matte finishes. Load before themes.js.
(() => {
  const FONT = '"Segoe UI Variable Display", "Segoe UI", sans-serif';
  const GLIDE_MS = 480;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  let line = null; // { text, nextText, startMs, endMs, positionMs, playing }
  let receivedAt = 0;
  let title = "";

  window.addEventListener("vinyldock:line", ({ detail }) => {
    line = detail?.text ? detail : null;
    receivedAt = performance.now();
  });
  window.addEventListener("vinyldock:track", ({ detail }) => (title = detail?.title ?? ""));

  const currentText = () => line?.text || title || "waiting for music";
  const unit = (i, salt) => Math.abs((Math.sin(i * 12.9898 + salt * 78.233) * 43758.5453) % 1);
  const ease = (t) => 1 - (1 - Math.min(Math.max(t, 0), 1)) ** 3;

  // Lyric sources time whole lines, so progress within a line is estimated.
  // It never steps backwards on small timing corrections.
  let sung = 0;
  let sungText = "";
  let changedAt = 0;
  function progress() {
    if (reduced.matches) return 1; // A still picture shows the whole line lit.
    const text = currentText();
    if (text !== sungText) {
      sungText = text;
      sung = 0;
      changedAt = performance.now();
    }
    let value = ((performance.now() - changedAt) / 6000) % 1;
    if (line) {
      const elapsed = line.positionMs - line.startMs + (line.playing ? performance.now() - receivedAt : 0);
      const span = Math.min(line.endMs - line.startMs, text.length * 90);
      value = window.VinylSung?.(line, elapsed)?.share ?? Math.min(Math.max(elapsed / Math.max(span, 1), 0), 1);
    }
    sung = value < sung - 0.25 || value > sung ? value : sung;
    return sung;
  }

  function offscreen(width, height) {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    return canvas;
  }

  // ---- Rainy window ----

  // Soft out-of-focus lights, drawn once and then only moved.
  const lights = ["255,170,80", "255,80,110", "80,160,255", "170,130,255", "90,220,170"].map((rgb) => {
    const sprite = offscreen(256, 256);
    const ctx = sprite.getContext("2d");
    const glow = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
    for (const [at, alpha] of [[0, 0.9], [0.35, 0.65], [0.6, 0.28], [1, 0]]) glow.addColorStop(at, `rgba(${rgb},${alpha})`);
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, 256, 256);
    return sprite;
  });

  const grain = offscreen(128, 128);
  {
    const ctx = grain.getContext("2d");
    for (let i = 0; i < 2600; i += 1) {
      ctx.fillStyle = `rgba(255,255,255,${unit(i, 21) * 0.09})`;
      ctx.fillRect(unit(i, 22) * 128, unit(i, 23) * 128, 1, 1);
    }
  }

  function drop(ctx, x, y, r) {
    ctx.fillStyle = "rgba(0,0,0,0.35)";
    ctx.beginPath();
    ctx.ellipse(x, y + r * 0.3, r, r * 1.25, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "rgba(230,235,255,0.42)";
    ctx.beginPath();
    ctx.arc(x - r * 0.25, y - r * 0.2, r * 0.45, 0, Math.PI * 2);
    ctx.fill();
  }

  function rainyWindow(ctx, w, h, time, matte) {
    const base = ctx.createLinearGradient(0, 0, 0, h);
    base.addColorStop(0, matte ? "#2b2f3b" : "#090a11");
    base.addColorStop(1, matte ? "#282a35" : "#0d0c15");
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, w, h);

    const scale = Math.max(w, h) / 1000;
    for (let i = 0; i < 22; i += 1) {
      const radius = (50 + unit(i, 7) * 110) * scale;
      const x = unit(i, 5) * w + Math.sin(time * 0.12 + i) * 18;
      const y = unit(i, 6) * h + Math.cos(time * 0.09 + i * 2) * 12;
      const flicker = 0.85 + 0.15 * Math.sin(time * 0.7 + i * 3);
      ctx.globalAlpha = (matte ? 0.11 : 0.19) * flicker;
      ctx.drawImage(lights[i % lights.length], x - radius, y - radius, radius * 2, radius * 2);
    }
    ctx.globalAlpha = 1;

    if (matte) {
      ctx.fillStyle = "rgba(160,170,200,0.07)";
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = ctx.createPattern(grain, "repeat");
      ctx.fillRect(0, 0, w, h);
    }

    // Thin streaks of falling rain, fading towards their tail.
    ctx.lineWidth = 1;
    for (let i = 0; i < 70; i += 1) {
      const length = 18 + unit(i, 11) * 42;
      const x = unit(i, 8) * w;
      const y = ((unit(i, 9) * h + time * (120 + unit(i, 10) * 240)) % (h + length)) - length;
      const streak = ctx.createLinearGradient(x, y, x, y + length);
      streak.addColorStop(0, "rgba(210,220,255,0)");
      streak.addColorStop(1, `rgba(210,220,255,${matte ? 0.16 : 0.24})`);
      ctx.strokeStyle = streak;
      ctx.beginPath();
      ctx.moveTo(x + 3, y);
      ctx.lineTo(x, y + length);
      ctx.stroke();
    }

    // Drops resting on the glass, with a few sliding down it.
    for (let i = 0; i < 130; i += 1) drop(ctx, unit(i, 12) * w, unit(i, 13) * h, 0.8 + unit(i, 14) ** 3 * 3);
    for (let i = 0; i < 7; i += 1) {
      const y = (unit(i, 15) * h + time * (14 + unit(i, 16) * 30)) % h;
      const x = unit(i, 17) * w + Math.sin(y / 23) * 2;
      ctx.fillStyle = "rgba(220,230,255,0.07)";
      ctx.fillRect(x - 1, y - 60, 2, 60);
      drop(ctx, x, y, 3.2);
    }
    bigLyrics(ctx, w, h, matte);
  }

  function wrap(ctx, text, width) {
    const rows = [""];
    for (const word of text.split(/\s+/).filter(Boolean)) {
      const joined = `${rows.at(-1)} ${word}`.trim();
      if (ctx.measureText(joined).width > width && rows.at(-1)) rows.push(word);
      else rows[rows.length - 1] = joined;
    }
    return rows;
  }

  function bigLyrics(ctx, w, h, matte) {
    const done = progress();
    const enter = reduced.matches ? 1 : ease((performance.now() - changedAt) / GLIDE_MS);
    const size = Math.max(26, Math.min(w * 0.05, 72));
    ctx.font = `800 ${size}px ${FONT}`;
    ctx.textAlign = "left";
    const rows = wrap(ctx, currentText(), Math.min(w - 40, w * 0.72 + 90)).slice(0, 4);
    let lit = done * rows.join("").length;
    const rise = (1 - enter) * size * 1.1;
    let y = Math.max(h * 0.44 - (rows.length * size) / 2, 100) + rise;
    for (const row of rows) {
      const width = ctx.measureText(row).width;
      const x = (w - width) / 2;
      const share = Math.min(Math.max(lit / row.length, 0), 1);
      const edge = x + width * share;
      const soft = size * 0.9;
      const dim = matte ? "rgba(255,255,255,0.34)" : "rgba(255,255,255,0.28)";
      ctx.globalAlpha = 0.4 + 0.6 * enter;
      // White up to the sung point, then a soft fade into the unsung grey.
      const fill = ctx.createLinearGradient(x - soft, 0, x + width + soft, 0);
      const stop = (px) => Math.min(Math.max((px - (x - soft)) / (width + soft * 2), 0), 1);
      if (share <= 0) {
        ctx.fillStyle = dim;
      } else {
        fill.addColorStop(stop(edge - soft * 0.4), "#ffffff");
        fill.addColorStop(stop(edge + soft * 0.4), dim);
        ctx.fillStyle = fill;
      }
      ctx.fillText(row, x, y);
      if (share > 0 && share < 1) {
        // Lavender halo around the word being sung.
        ctx.save();
        const halo = ctx.createLinearGradient(edge - size * 3, 0, edge + size * 0.4, 0);
        halo.addColorStop(0, "rgba(255,255,255,0)");
        halo.addColorStop(0.75, "rgba(255,255,255,0.9)");
        halo.addColorStop(1, "rgba(255,255,255,0)");
        ctx.shadowColor = "#cdb2ff";
        ctx.fillStyle = halo;
        for (const blur of [34, 16]) {
          ctx.shadowBlur = blur;
          ctx.fillText(row, x, y);
        }
        ctx.restore();
      }
      lit -= row.length;
      y += size * 1.3;
    }
    ctx.globalAlpha = enter;
    ctx.font = `700 ${Math.max(14, size * 0.4)}px ${FONT}`;
    ctx.textAlign = "center";
    ctx.fillStyle = "rgba(255,255,255,0.38)";
    for (const row of wrap(ctx, line?.nextText ?? "", w - 48).slice(0, 2)) {
      ctx.fillText(row, w / 2, y - size * 0.3);
      y += size * 0.55;
    }
    ctx.globalAlpha = 1;
  }

  // ---- Kinetic stage ----

  const tiny = offscreen(16, 16);
  const soft = offscreen(160, 160);
  let coverSource = "";
  let tint = "200,40,40";

  // Shrinking the cover and enlarging it again gives a cheap, wide blur.
  function prepareCover(art) {
    if (art.src === coverSource) return;
    coverSource = art.src;
    const small = tiny.getContext("2d");
    small.drawImage(art, 0, 0, 16, 16);
    const big = soft.getContext("2d");
    big.filter = "blur(6px) saturate(1.3)";
    big.drawImage(tiny, -12, -12, 184, 184);
    const data = small.getImageData(0, 0, 16, 16).data;
    let best = -1;
    for (let i = 0; i < data.length; i += 4) {
      const [r, g, b] = data.subarray(i, i + 3);
      const vivid = Math.max(r, g, b) - Math.min(r, g, b);
      if (vivid > best) [best, tint] = [vivid, `${r},${g},${b}`];
    }
  }

  function kinetic(ctx, w, h, time) {
    ctx.fillStyle = "#14090b";
    ctx.fillRect(0, 0, w, h);
    const art = document.getElementById("art");
    if (art && !art.hidden && art.complete && art.naturalWidth) {
      prepareCover(art);
      const side = Math.max(w, h) * (1.25 + 0.06 * Math.sin(time * 0.2));
      const dx = Math.sin(time * 0.13) * w * 0.04;
      ctx.drawImage(soft, (w - side) / 2 + dx, (h - side) / 2, side, side);
    }
    ctx.fillStyle = "rgba(0,0,0,0.5)";
    ctx.fillRect(0, 0, w, h);

    const done = progress();
    const centre = h * 0.45;
    const pulse = 0.9 + 0.1 * Math.sin(time * 2.2);
    const bloom = ctx.createRadialGradient(w / 2, centre, 0, w / 2, centre, Math.max(w, h) * 0.34 * pulse);
    bloom.addColorStop(0, `rgba(${tint},0.55)`);
    bloom.addColorStop(1, `rgba(${tint},0)`);
    ctx.fillStyle = bloom;
    ctx.fillRect(0, 0, w, h);

    ctx.fillStyle = "#fff";
    for (let i = 0; i < 110; i += 1) {
      const depth = unit(i, 4);
      const y = (((unit(i, 2) * h - time * (6 + depth * 22)) % h) + h) % h;
      ctx.globalAlpha = 0.15 + depth * 0.6 * Math.abs(Math.sin(time * 1.3 + i));
      ctx.beginPath();
      ctx.arc(unit(i, 1) * w + Math.sin(time * 0.4 + i) * 10, y, 0.5 + depth * 1.3, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    // Word by word needs animation, so reduced motion gets the whole line.
    if (reduced.matches) bigLyrics(ctx, w, h, false);
    else kineticWords(ctx, w, centre, done, time);
  }

  let wordKey = "";
  let wordAt = 0;
  function kineticWords(ctx, w, centre, done, time) {
    const words = currentText().split(/\s+/).filter(Boolean);
    const index = Math.min(Math.floor(done * words.length), words.length - 1);
    const key = `${currentText()}|${index}`;
    if (key !== wordKey) {
      wordKey = key;
      wordAt = performance.now();
    }
    const enter = ease((performance.now() - wordAt) / 260);
    const size = Math.min(w * 0.19, 170);
    ctx.textAlign = "center";
    ctx.fillStyle = "#fff";
    // Earlier words recede upwards, smaller and fainter, as if moving away.
    for (let back = 2; back >= 1; back -= 1) {
      const word = words[index - back];
      if (!word) continue;
      const depth = back - 1 + enter;
      ctx.globalAlpha = 0.55 - depth * 0.2;
      ctx.font = `800 ${size * (0.42 - depth * 0.09)}px ${FONT}`;
      const x = w / 2 + (back % 2 ? 1 : -1) * size * 0.45 * enter;
      ctx.fillText(word, x, centre - size * (0.25 + depth * 0.5), w - 40);
    }
    // The current word lands from slightly closer to the viewer.
    ctx.save();
    ctx.globalAlpha = enter;
    ctx.translate(w / 2, centre + size * 0.45);
    const zoom = 1 + (1 - enter) * 0.45 + Math.sin(time * 1.6) * 0.008;
    ctx.scale(zoom, zoom);
    ctx.font = `800 ${size}px ${FONT}`;
    ctx.shadowColor = "rgba(255,255,255,0.55)";
    for (const blur of [40, 14]) {
      ctx.shadowBlur = blur;
      ctx.fillText(words[index] ?? "", 0, 0, w - 36);
    }
    ctx.restore();
  }

  window.VinylScenes = Object.assign(window.VinylScenes || {}, {
    kinetic,
    glass: (ctx, w, h, time) => rainyWindow(ctx, w, h, time, false),
    matte: (ctx, w, h, time) => rainyWindow(ctx, w, h, time, true),
  });

  // Matte / Dark Glass switch, shown only on the rainy window themes.
  const toggle = document.createElement("div");
  toggle.id = "vd-finish";
  for (const [theme, label] of [["matte", "Matte"], ["glass", "Dark Glass"]]) {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.finish = theme;
    button.textContent = label;
    button.addEventListener("click", () => {
      const name = theme === "matte" ? "Matte Glass" : "Night Glass";
      [...document.querySelectorAll(".vd-choice")].find((choice) => choice.textContent === name)?.click();
    });
    toggle.append(button);
  }
  document.body.append(toggle);
})();
