// Cinematic Glass theme: an inset rounded screen with the cover blurred behind
// large word-by-word lyrics. Registers a scene for themes.js, so load before it.
(() => {
  const FONT = '"Segoe UI Variable Display", "Segoe UI", sans-serif';
  const INSET = 12;
  const RADIUS = 32;
  const STRIP = 34;
  const FADE_MS = 420;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  let line = null; // { text, nextText, startMs, endMs, positionMs, playing }
  let lineAt = 0;
  let track = null;
  let trackAt = 0;
  let shownText = "";
  let previousText = "";
  let changedAt = 0;
  let coverSource = "";
  let colors = ["150,130,190", "110,120,170"];

  window.addEventListener("vinyldock:line", ({ detail }) => {
    line = detail?.text ? detail : null;
    lineAt = performance.now();
  });
  window.addEventListener("vinyldock:track", ({ detail }) => {
    track = detail;
    trackAt = performance.now();
  });

  function offscreen(width, height) {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    return canvas;
  }
  const tiny = offscreen(20, 20);
  const soft = offscreen(200, 200);

  const unit = (i, salt) => Math.abs((Math.sin(i * 12.9898 + salt * 78.233) * 43758.5453) % 1);
  const ease = (t) => 1 - (1 - Math.min(Math.max(t, 0), 1)) ** 3;

  function cover() {
    const art = document.getElementById("art");
    return art && !art.hidden && art.complete && art.naturalWidth ? art : null;
  }

  // Blur the cover once per song and pick two of its stronger colours.
  function prepare(art) {
    if (art.src === coverSource) return;
    coverSource = art.src;
    const small = tiny.getContext("2d");
    small.drawImage(art, 0, 0, 20, 20);
    const big = soft.getContext("2d");
    big.filter = "blur(9px) saturate(1.25)";
    big.drawImage(tiny, -20, -20, 240, 240);
    const data = small.getImageData(0, 0, 20, 20).data;
    const pixels = [];
    for (let i = 0; i < data.length; i += 4) {
      const [r, g, b] = data.subarray(i, i + 3);
      pixels.push({ rgb: `${r},${g},${b}`, score: Math.max(r, g, b) - Math.min(r, g, b) + r / 8 + g / 8 });
    }
    pixels.sort((a, b) => b.score - a.score);
    colors = [pixels[0].rgb, pixels[60].rgb];
  }

  function screenPath(ctx, w, h) {
    ctx.beginPath();
    ctx.roundRect(INSET, INSET, w - INSET * 2, h - INSET * 2, RADIUS);
  }

  function background(ctx, w, h, time) {
    ctx.fillStyle = "#050507";
    ctx.fillRect(0, 0, w, h);
    // Ambient light spilling around the enclosure, in the cover's colours.
    ctx.save();
    ctx.shadowBlur = 26;
    ctx.fillStyle = "#08080b";
    for (const [rgb, dx] of [[colors[0], -5], [colors[1], 5]]) {
      ctx.shadowColor = `rgba(${rgb},0.55)`;
      ctx.shadowOffsetX = dx;
      screenPath(ctx, w, h);
      ctx.fill();
    }
    ctx.restore();

    ctx.save();
    screenPath(ctx, w, h);
    ctx.clip();
    if (cover()) {
      const side = Math.max(w, h) * 1.2;
      const drift = Math.sin(time * 0.08) * w * 0.02;
      ctx.drawImage(soft, (w - side) / 2 + drift, (h - side) / 2, side, side);
    }
    ctx.fillStyle = "rgba(5,5,9,0.83)";
    ctx.fillRect(0, 0, w, h);
    rain(ctx, w, h, time);
    ctx.restore();
  }

  function rain(ctx, w, h, time) {
    ctx.lineWidth = 1;
    ctx.strokeStyle = "rgba(215,222,245,0.13)";
    ctx.beginPath();
    for (let i = 0; i < 48; i += 1) {
      const length = 14 + unit(i, 1) * 30;
      const x = unit(i, 2) * w;
      const y = ((unit(i, 3) * h + time * (110 + unit(i, 4) * 170)) % (h + length)) - length;
      ctx.moveTo(x + 2, y);
      ctx.lineTo(x, y + length);
    }
    ctx.stroke();
    ctx.fillStyle = "#e6eaff";
    for (let i = 0; i < 90; i += 1) {
      ctx.globalAlpha = 0.06 + unit(i, 5) * 0.26;
      const y = (((unit(i, 6) * h - time * unit(i, 7) * 5) % h) + h) % h;
      const size = 0.8 + unit(i, 8) ** 3 * 2;
      ctx.fillRect(unit(i, 9) * w, y, size, size);
    }
    ctx.globalAlpha = 1;
  }

  // The black strip on top: cover thumbnail and a small level indicator.
  function strip(ctx, w, time, playing) {
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(INSET, INSET, w - INSET * 2, STRIP, [RADIUS, RADIUS, 0, 0]);
    ctx.fillStyle = "#000";
    ctx.fill();
    const art = cover();
    const x = w / 2 - Math.min(w * 0.1, 80);
    if (art) {
      ctx.beginPath();
      ctx.roundRect(x, INSET + 7, 20, 20, 5);
      ctx.clip();
      ctx.drawImage(art, x, INSET + 7, 20, 20);
    }
    ctx.restore();
    ctx.fillStyle = `rgb(${colors[0]})`;
    const bars = w / 2 + Math.min(w * 0.1, 80) - 20;
    // Timed animation: there is no audio signal to measure for other apps.
    for (let i = 0; i < 6; i += 1) {
      const level = playing ? 3 + Math.abs(Math.sin(time * (3 + unit(i, 10) * 4) + i)) * 10 : 2;
      ctx.fillRect(bars + i * 4, INSET + STRIP / 2 - level / 2, 2, level);
    }
  }

  function wrap(ctx, text, width) {
    const rows = [[]];
    for (const word of text.split(/\s+/).filter(Boolean)) {
      const row = rows.at(-1);
      if (row.length && ctx.measureText([...row, word].join(" ")).width > width) rows.push([word]);
      else row.push(word);
    }
    return rows;
  }

  // How many letters have been sung. Sources time whole lines, so this is estimated.
  function sungLetters(text) {
    if (!line || reduced.matches) return Infinity; // A still picture shows the whole line lit.
    const elapsed = line.positionMs - line.startMs + (line.playing ? performance.now() - lineAt : 0);
    const exact = window.VinylSung?.(line, elapsed);
    if (exact) return exact.share * text.replace(/\s+/g, "").length;
    const span = Math.min(line.endMs - line.startMs, text.length * 95);
    return Math.max(elapsed / Math.max(span, 1), 0) * text.replace(/\s+/g, "").length;
  }

  function drawLine(ctx, w, rows, size, top, sung) {
    const space = ctx.measureText(" ").width;
    rows.forEach((row, r) => {
      const y = top + r * size * 1.28;
      let x = (w - ctx.measureText(row.join(" ")).width) / 2;
      for (const word of row) {
        const width = ctx.measureText(word).width;
        const share = Math.min(Math.max(sung / word.length, 0), 1);
        sung -= word.length;
        ctx.save();
        if (share >= 1) {
          ctx.fillStyle = "#fff";
        } else if (share <= 0) {
          ctx.fillStyle = "rgba(255,255,255,0.3)";
        } else {
          const fill = ctx.createLinearGradient(x, 0, x + width, 0);
          fill.addColorStop(Math.max(share - 0.15, 0), "#fff");
          fill.addColorStop(Math.min(share + 0.15, 1), "rgba(255,255,255,0.3)");
          ctx.fillStyle = fill;
          ctx.shadowColor = "rgba(214,196,255,0.75)";
          ctx.shadowBlur = 18;
        }
        ctx.fillText(word, x, y);
        ctx.restore();
        x += width + space;
      }
    });
  }

  function lyrics(ctx, w, h) {
    const text = line?.text || track?.title || "Waiting for music";
    if (text !== shownText) {
      previousText = shownText;
      shownText = text;
      changedAt = performance.now();
    }
    const enter = reduced.matches ? 1 : ease((performance.now() - changedAt) / FADE_MS);
    const size = Math.max(24, Math.min(w * 0.044, 68));
    const width = Math.max(w * 0.7, Math.min(w - 64, 340));
    const middle = INSET + STRIP + (h - INSET - STRIP - 150) * 0.47;
    ctx.font = `700 ${size}px ${FONT}`;
    ctx.textAlign = "left";

    if (enter < 1 && previousText) {
      const old = wrap(ctx, previousText, width).slice(0, 4);
      ctx.globalAlpha = (1 - enter) * 0.6;
      drawLine(ctx, w, old, size, middle - ((old.length - 1) * size) / 2 - enter * size, Infinity);
    }
    const rows = wrap(ctx, text, width).slice(0, 4);
    const top = middle - ((rows.length - 1) * size * 1.28) / 2 + (1 - enter) * size * 0.7;
    ctx.globalAlpha = enter;
    drawLine(ctx, w, rows, size, top, sungLetters(text));

    const small = Math.max(13, size * 0.4);
    ctx.font = `600 ${small}px ${FONT}`;
    ctx.fillStyle = "rgba(255,255,255,0.36)";
    let y = top + (rows.length - 1) * size * 1.28 + size * 0.85;
    for (const row of wrap(ctx, line?.nextText ?? "", width).slice(0, 2)) {
      if (!row.length) continue;
      ctx.fillText(row.join(" "), (w - ctx.measureText(row.join(" ")).width) / 2, y);
      y += small * 1.4;
    }
    ctx.globalAlpha = 1;
  }

  // Song progress running along the bottom edge and round both lower corners.
  function progress(ctx, w, h, playing) {
    const left = INSET;
    const right = w - INSET;
    const bottom = h - INSET;
    const trace = () => {
      ctx.beginPath();
      ctx.moveTo(left, bottom - RADIUS);
      ctx.arcTo(left, bottom, left + RADIUS, bottom, RADIUS);
      ctx.lineTo(right - RADIUS, bottom);
      ctx.arcTo(right, bottom, right, bottom - RADIUS, RADIUS);
    };
    screenPath(ctx, w, h);
    ctx.strokeStyle = "rgba(255,255,255,0.14)";
    ctx.lineWidth = 1;
    ctx.stroke();
    if (!track?.durationMs) return;
    const live = track.positionMs + (playing ? performance.now() - trackAt : 0);
    const share = Math.min(live / track.durationMs, 1);
    const length = right - left - RADIUS * 2 + Math.PI * RADIUS;
    const paint = ctx.createLinearGradient(left, 0, right, 0);
    paint.addColorStop(0, `rgb(${colors[1]})`);
    paint.addColorStop(1, `rgb(${colors[0]})`);
    trace();
    ctx.save();
    ctx.setLineDash([share * length, length]);
    ctx.strokeStyle = paint;
    ctx.lineWidth = 2.5;
    ctx.lineCap = "round";
    ctx.stroke();
    ctx.restore();
  }

  function cinema(ctx, w, h, time, playing) {
    const art = cover();
    if (art) prepare(art);
    background(ctx, w, h, time);
    strip(ctx, w, time, playing);
    lyrics(ctx, w, h);
    progress(ctx, w, h, playing);
  }

  window.VinylScenes = Object.assign(window.VinylScenes || {}, { cinema });

  // Side chevrons step through the themes; the dock already skips songs.
  for (const [id, step, glyph, label] of [["vd-prev-theme", -1, "‹", "Previous theme"], ["vd-next-theme", 1, "›", "Next theme"]]) {
    const button = document.createElement("button");
    button.type = "button";
    button.id = id;
    button.className = "vd-side";
    button.textContent = glyph;
    button.setAttribute("aria-label", label);
    button.addEventListener("click", () => {
      // The picker's theme buttons are the first group in its panel.
      const themes = [...document.querySelectorAll("#vd-panel section:nth-of-type(1) .vd-choice")];
      const at = themes.findIndex((choice) => choice.getAttribute("aria-pressed") === "true");
      themes[(at + step + themes.length) % themes.length]?.click();
    });
    document.body.append(button);
  }
})();
