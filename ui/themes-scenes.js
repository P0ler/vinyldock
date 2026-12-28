// Canvas artwork for the themes. Every scene is a pure function of the time,
// so nothing has to be kept between frames and a single still frame looks complete.
(() => {
  const TAU = Math.PI * 2;

  // Repeatable pseudo-random number in [0, 1) for item i.
  function rand(i, salt = 0) {
    const x = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453;
    return x - Math.floor(x);
  }

  function gradient(ctx, y0, y1, colors) {
    const g = ctx.createLinearGradient(0, y0, 0, y1);
    colors.forEach((color, i) => g.addColorStop(i / (colors.length - 1), color));
    return g;
  }

  function fill(ctx, style, x, y, w, h) {
    ctx.fillStyle = style;
    ctx.fillRect(x, y, w, h);
  }

  function dot(ctx, color, x, y, r) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.fill();
  }

  function stars(ctx, w, h, t, count) {
    for (let i = 0; i < count; i++) {
      const alpha = 0.35 + 0.35 * Math.sin(t * (0.5 + rand(i, 3)) + i);
      fill(ctx, `rgba(255,255,255,${alpha})`, rand(i, 1) * w, rand(i, 2) * h, 1.5, 1.5);
    }
  }

  function frost(ctx, w, h, t) {
    const colors = ["255,110,170", "90,170,255", "150,110,255", "80,230,200"];
    const size = Math.max(w, h) * 0.45;
    colors.forEach((rgb, i) => {
      const x = w * (0.5 + 0.4 * Math.sin(t * 0.07 * (i + 1) + i * 2));
      const y = h * (0.5 + 0.4 * Math.cos(t * 0.05 * (i + 2) + i));
      const g = ctx.createRadialGradient(x, y, 0, x, y, size);
      g.addColorStop(0, `rgba(${rgb},0.65)`);
      g.addColorStop(1, `rgba(${rgb},0)`);
      fill(ctx, g, 0, 0, w, h);
    });
  }

  function sunset(ctx, w, h, t, playing) {
    const horizon = h * 0.62;
    fill(ctx, gradient(ctx, 0, horizon, ["#0d0526", "#3b0f5c", "#b8336f"]), 0, 0, w, horizon);
    stars(ctx, w, horizon * 0.6, t, 50);

    const r = Math.min(w, h) * 0.24;
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, w, horizon);
    ctx.clip();
    dot(ctx, gradient(ctx, horizon - r * 1.8, horizon, ["#ffe66d", "#ff4d8d"]), w / 2, horizon - r * 0.55, r);
    for (let i = 0; i < 6; i++) {
      fill(ctx, "#6d1f66", w / 2 - r, horizon - r * 0.75 + i * r * 0.14, r * 2, 1 + i);
    }
    ctx.restore();

    fill(ctx, gradient(ctx, horizon, h, ["#22063a", "#07010f"]), 0, horizon, w, h - horizon);
    ctx.strokeStyle = "#ff3fd0aa";
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = -10; i <= 10; i++) {
      ctx.moveTo(w / 2 + i * w * 0.03, horizon);
      ctx.lineTo(w / 2 + i * w * 0.22, h);
    }
    const scroll = (t * (playing ? 0.6 : 0.15)) % 1;
    for (let i = 0; i < 12; i++) {
      const depth = (i + scroll) / 12;
      const y = horizon + depth * depth * (h - horizon);
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
    }
    ctx.stroke();
  }

  let small;
  function pixel(ctx, w, h, t, playing) {
    const scale = 5;
    const sw = Math.ceil(w / scale);
    const sh = Math.ceil(h / scale);
    small = small || document.createElement("canvas");
    if (small.width !== sw || small.height !== sh) {
      small.width = sw;
      small.height = sh;
    }
    const p = small.getContext("2d");
    const px = (color, x, y, pw = 1, ph = 1) => fill(p, color, Math.round(x), Math.round(y), pw, ph);
    const ground = Math.round(sh * 0.84);

    ["#0f1030", "#171a45", "#222659", "#31336b"].forEach((color, i) =>
      px(color, 0, (i * ground) / 4, sw, Math.ceil(ground / 4))
    );
    for (let i = 0; i < 40; i++) {
      if (Math.sin(t * 2 + i * 9) > -0.8) px("#cfd6ff", rand(i, 4) * sw, rand(i, 5) * ground * 0.6);
    }
    // Stepped moon.
    px("#f4ecc2", 10, 8, 6, 10);
    px("#f4ecc2", 8, 10, 10, 6);
    px("#d9cf9d", 13, 11, 2, 2);
    // Hills and pine trees.
    for (let x = 0; x < sw; x++) {
      const top = ground - 8 - Math.round(5 * Math.sin(x * 0.09) + 3 * Math.sin(x * 0.23));
      px("#1b2a4a", x, top, 1, ground - top);
    }
    for (let i = 0; i < 9; i++) {
      const x = Math.round(rand(i, 6) * sw);
      if (Math.abs(x - sw * 0.18) < 16) continue;
      const tall = 9 + Math.round(rand(i, 7) * 9);
      for (let row = 0; row < tall; row++) {
        const half = Math.floor(row / 3) + (row % 3);
        px("#0c1c24", x - half, ground - tall + row, half * 2 + 1, 1);
      }
    }
    px("#12261f", 0, ground, sw, sh - ground);
    // Campfire and a small listener beside it.
    const cx = Math.round(sw * 0.16);
    px("#5a3a22", cx - 5, ground + 3, 11, 2);
    const flicker = playing ? 9 : 5;
    for (let i = -3; i <= 3; i++) {
      const tall = Math.max(1, Math.round((flicker - Math.abs(i) * 2) * (0.7 + 0.3 * Math.sin(t * 9 + i * 2.1))));
      px("#ff7a2f", cx + i, ground + 3 - tall, 1, tall);
      if (Math.abs(i) < 2) px("#ffd451", cx + i, ground + 3 - Math.ceil(tall / 2), 1, Math.ceil(tall / 2));
    }
    px("#c85a5a", cx + 9, ground - 3, 5, 6);
    px("#f2c6a0", cx + 10, ground - 7, 3, 4);
    px("#3a2230", cx + 9, ground - 8, 5, 2);
    if (playing) {
      const rise = (t * 4) % 14;
      px("#cfd6ff", cx + 15 + Math.round(Math.sin(t * 2)), ground - 9 - rise, 1, 4);
      px("#cfd6ff", cx + 13 + Math.round(Math.sin(t * 2)), ground - 6 - rise, 3, 2);
    }

    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(small, 0, 0, sw * scale, sh * scale);
    ctx.imageSmoothingEnabled = true;
  }

  function rain(ctx, w, h, t) {
    fill(ctx, gradient(ctx, 0, h, ["#1a2733", "#2e4250", "#121a22"]), 0, 0, w, h);
    // Blurred street lamps outside.
    for (let i = 0; i < 14; i++) {
      const rgb = i % 3 ? "255,190,110" : "130,190,255";
      const x = rand(i, 8) * w;
      const y = h * (0.45 + rand(i, 9) * 0.45);
      dot(ctx, `rgba(${rgb},0.12)`, x, y, 14 + rand(i, 10) * 26);
      dot(ctx, `rgba(${rgb},0.18)`, x, y, 6 + rand(i, 11) * 10);
    }
    ctx.strokeStyle = "#bcd7ee44";
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 0; i < 90; i++) {
      const y = ((rand(i, 12) + t * (0.7 + rand(i, 13) * 0.6)) % 1) * (h + 40) - 20;
      const x = rand(i, 14) * w;
      ctx.moveTo(x, y);
      ctx.lineTo(x - 2, y + 14);
    }
    ctx.stroke();
    // Drops sliding down the glass.
    for (let i = 0; i < 45; i++) {
      const slide = i % 4 === 0 ? (rand(i, 15) + t * 0.04 * (1 + rand(i, 16))) % 1 : rand(i, 15);
      const x = rand(i, 17) * w;
      const y = slide * h;
      const r = 1.5 + rand(i, 18) * 3;
      if (i % 4 === 0) fill(ctx, "#cfe6ff18", x - 1, y - 30, 2, 30);
      dot(ctx, "#cfe6ff33", x, y, r);
      dot(ctx, "#ffffff88", x - r * 0.3, y - r * 0.3, r * 0.3);
    }
    // Window frame and sill.
    fill(ctx, "#241a16", 0, 0, 8, h);
    fill(ctx, "#241a16", w - 8, 0, 8, h);
    fill(ctx, "#2f221c", 0, h - 16, w, 16);
    fill(ctx, "#4a372c", 0, h - 16, w, 3);
  }

  function aurora(ctx, w, h, t) {
    fill(ctx, gradient(ctx, 0, h, ["#030716", "#07182b", "#0b2430"]), 0, 0, w, h);
    stars(ctx, w, h * 0.7, t, 80);
    const bands = ["90,255,180", "80,190,255", "185,120,255"];
    bands.forEach((rgb, band) => {
      for (let x = 0; x < w; x += 6) {
        const y = h * (0.14 + band * 0.1) + Math.sin(x * 0.012 + t * 0.35 + band * 2) * h * 0.06 + Math.sin(x * 0.031 - t * 0.2) * 10;
        const tall = h * (0.16 + 0.08 * Math.sin(x * 0.02 + t * 0.5 + band));
        fill(ctx, gradient(ctx, y - tall, y + 14, [`rgba(${rgb},0)`, `rgba(${rgb},0.26)`, `rgba(${rgb},0)`]), x, y - tall, 6, tall + 14);
      }
    });
    ctx.fillStyle = "#02070d";
    ctx.beginPath();
    ctx.moveTo(0, h);
    for (let x = 0; x <= w + 40; x += 40) ctx.lineTo(x, h * 0.9 - rand(x, 19) * h * 0.08);
    ctx.lineTo(w, h);
    ctx.fill();
  }

  function snow(ctx, w, h, t) {
    fill(ctx, gradient(ctx, 0, h, ["#20304f", "#546a8e", "#9fb1c9"]), 0, 0, w, h);
    ["#c3d1e4", "#e6edf7"].forEach((color, layer) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(0, h);
      for (let x = 0; x <= w + 10; x += 10) {
        ctx.lineTo(x, h * (0.86 + layer * 0.06) - Math.sin(x * 0.011 + layer * 2.5) * 18);
      }
      ctx.lineTo(w, h);
      ctx.fill();
    });
    for (let i = 0; i < 130; i++) {
      const r = 0.8 + rand(i, 20) * 2.4;
      const y = ((rand(i, 21) + t * 0.025 * r) % 1) * h;
      const x = rand(i, 22) * w + Math.sin(t * 0.6 + i) * 12;
      dot(ctx, "#ffffffbb", x, y, r);
    }
  }

  function ocean(ctx, w, h, t, playing) {
    const horizon = h * 0.58;
    fill(ctx, gradient(ctx, 0, horizon, ["#0b2a4a", "#2f6f8f", "#f2b98a"]), 0, 0, w, horizon);
    dot(ctx, "#ffe1b0", w * 0.78, horizon - 46, 22);
    const colors = ["#2a7c93", "#1f6680", "#17516c", "#103d57", "#0a2b41"];
    colors.forEach((color, i) => {
      const base = horizon + (i * (h - horizon)) / colors.length;
      const size = (playing ? 5 : 2.5) + i * 1.8;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(0, h);
      for (let x = 0; x <= w + 8; x += 8) {
        ctx.lineTo(x, base + Math.sin(x * (0.035 - i * 0.004) + t * (0.6 + i * 0.25) + i * 1.7) * size);
      }
      ctx.lineTo(w, h);
      ctx.fill();
    });
    for (let i = 0; i < 24; i++) {
      const alpha = Math.max(0, Math.sin(t * 1.4 + i * 2));
      const y = horizon + 6 + rand(i, 23) * (h - horizon) * 0.3;
      fill(ctx, `rgba(255,225,176,${alpha * 0.6})`, w * 0.78 + (rand(i, 24) - 0.5) * 70, y, 8, 1.5);
    }
  }

  function city(ctx, w, h, t, playing) {
    fill(ctx, gradient(ctx, 0, h, ["#070a1c", "#1a1440", "#4a2352"]), 0, 0, w, h);
    stars(ctx, w, h * 0.45, t, 35);
    dot(ctx, "#e9e4ff", w * 0.18, h * 0.12, 16);
    dot(ctx, "#0c0e26", w * 0.18 + 7, h * 0.12 - 4, 14);
    [
      { color: "#171438", base: 0.5, spread: 0.2, salt: 30, width: 46 },
      { color: "#0b0a1f", base: 0.68, spread: 0.18, salt: 40, width: 62 },
    ].forEach((layer) => {
      for (let i = 0; i * layer.width < w; i++) {
        const x = i * layer.width;
        const top = h * (layer.base + rand(i, layer.salt) * layer.spread);
        fill(ctx, layer.color, x, top, layer.width - 4, h - top);
        for (let row = 0; top + 10 + row * 14 < h - 8; row++) {
          for (let col = 0; col < 3; col++) {
            const id = i * 997 + row * 13 + col;
            // Each window re-decides now and then whether it is lit.
            const phase = Math.floor(t / (6 + rand(id, 31) * 10));
            if (rand(id + phase * 71, layer.salt + 2) < 0.7) continue;
            fill(ctx, "#ffd27acc", x + 7 + col * 12, top + 10 + row * 14, 5, 6);
          }
        }
      }
    });
    if (playing) {
      const x = ((t * 40) % (w + 80)) - 40;
      fill(ctx, "#ff5a7a", x, h - 7, 14, 3);
      fill(ctx, "#8fd8ff", w - x, h - 13, 14, 3);
    }
  }

  window.VinylScenes = { frost, sunset, pixel, rain, aurora, snow, ocean, city };
})();
