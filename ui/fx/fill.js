// Text effects for Kinetic Stage: things that fill the letters.
(() => {
  const { add, clamp, ease } = window.VinylFx;
  const TAU = Math.PI * 2;

  // One spare canvas, reused: paint over white letters with "source-atop" and
  // only the letters take it. It grows when needed and is never replaced.
  const scratch = document.createElement("canvas");
  const g = scratch.getContext("2d");
  const tiles = new Map();

  // paint(g, W, H, s) draws around the word's centre; capitals span about ±0.38s.
  function inside(ctx, o, paint, edge = "rgba(0,0,0,0.75)", weight = 0.08) {
    const s = o.size;
    const W = Math.ceil(o.width + s * 0.4);
    const H = Math.ceil(s * 1.3);
    const m = ctx.getTransform();
    const res = Math.min(Math.max(Math.hypot(m.a, m.b), 1), 2);
    const pw = Math.ceil(W * res);
    const ph = Math.ceil(H * res);
    if (scratch.width < pw || scratch.height < ph) {
      scratch.width = Math.max(scratch.width, pw);
      scratch.height = Math.max(scratch.height, ph);
    }
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalCompositeOperation = "source-over";
    g.globalAlpha = 1;
    g.clearRect(0, 0, pw, ph);
    g.setTransform(res, 0, 0, res, pw / 2, ph / 2);
    g.font = ctx.font;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillStyle = "#fff";
    g.fillText(o.text, 0, 0);
    g.save();
    g.globalCompositeOperation = "source-atop";
    paint(g, W, H, s);
    g.restore();
    if (edge) {
      ctx.lineJoin = "round";
      ctx.lineWidth = s * weight;
      ctx.strokeStyle = edge;
      ctx.strokeText(o.text, 0, 0);
    }
    ctx.drawImage(scratch, 0, 0, pw, ph, -W / 2, -H / 2, W, H);
  }

  // A pale hairline round the letters, so dark fills still read.
  function rim(ctx, o, color = "rgba(255,255,255,0.85)", width = 0.016) {
    ctx.lineJoin = "round";
    ctx.lineWidth = Math.max(1, o.size * width);
    ctx.strokeStyle = color;
    ctx.strokeText(o.text, 0, 0);
  }

  function cover(c, W, H, style) {
    c.fillStyle = style;
    c.fillRect(-W / 2, -H / 2, W, H);
  }

  function vertical(c, top, bottom, stops) {
    const grad = c.createLinearGradient(0, top, 0, bottom);
    for (const [at, color] of stops) grad.addColorStop(at, color);
    return grad;
  }

  // A repeating tile, drawn once for each key.
  function tile(key, width, height, draw) {
    let pattern = tiles.get(key);
    if (!pattern) {
      if (tiles.size > 60) tiles.clear();
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      draw(canvas.getContext("2d"));
      pattern = g.createPattern(canvas, "repeat");
      tiles.set(key, pattern);
    }
    return pattern;
  }

  function scroll(pattern, x, y, scale = 1, angle = 0) {
    pattern.setTransform(new DOMMatrix().translate(x, y).rotate(angle).scale(scale));
    return pattern;
  }

  function disc(c, x, y, r) {
    c.beginPath();
    c.arc(x, y, r, 0, TAU);
    c.fill();
  }

  // A slanted bar of light crossing the word now and then.
  function glint(c, W, s, age, period, strength) {
    const x = -W / 2 - s + ((age % period) / period) * (W + s * 3);
    c.fillStyle = `rgba(255,255,255,${strength})`;
    for (const [off, wide] of [[0, 0.14], [0.22, 0.04]]) {
      c.beginPath();
      c.moveTo(x + off * s, -s * 0.65);
      c.lineTo(x + (off + wide) * s, -s * 0.65);
      c.lineTo(x + (off + wide - 0.4) * s, s * 0.65);
      c.lineTo(x + (off - 0.4) * s, s * 0.65);
      c.fill();
    }
  }

  // Polished metal: sky above a hard horizon, ground below.
  add("fill-chrome", (ctx, o) => {
    inside(ctx, o, (c, W, H, s) => {
      cover(c, W, H, vertical(c, -s * 0.38, s * 0.38, [
        [0, "#f4fbff"], [0.3, "#7fa6c9"], [0.49, "#e9f4ff"], [0.51, "#2b1f1a"],
        [0.72, "#b98a5e"], [1, "#fff4e2"],
      ]));
      glint(c, W, s, o.age, 2200, 0.85);
    }, "#10141c", 0.09);
    rim(ctx, o);
  });

  add("fill-gold", (ctx, o) => {
    inside(ctx, o, (c, W, H, s) => {
      cover(c, W, H, vertical(c, -s * 0.38, s * 0.38, [
        [0, "#fff6c2"], [0.35, "#ffcc3d"], [0.55, "#a8660a"], [0.62, "#ffe27a"], [1, "#c58612"],
      ]));
      glint(c, W, s, o.age, 2600, 0.7);
    }, "#3a2002", 0.1);
    rim(ctx, o, "#ffe9a0", 0.012);
    ctx.fillStyle = "#fffbe6";
    const alpha = ctx.globalAlpha;
    for (let i = 0; i < 6; i += 1) {
      const t = (o.age / 900 + o.noise(o.seed + i)) % 1;
      const r = o.size * 0.08 * Math.sin(t * Math.PI);
      const x = (o.noise(o.seed + i + 7) - 0.5) * o.width;
      const y = (o.noise(o.seed + i + 19) - 0.5) * o.size * 0.7;
      ctx.globalAlpha = alpha * Math.sin(t * Math.PI);
      ctx.beginPath();
      for (let p = 0; p < 8; p += 1) {
        const d = p % 2 ? r * 0.2 : r;
        ctx.lineTo(x + Math.cos((p * TAU) / 8) * d, y + Math.sin((p * TAU) / 8) * d);
      }
      ctx.fill();
    }
  });

  add("fill-fire", (ctx, o) => {
    inside(ctx, o, (c, W, H, s) => {
      cover(c, W, H, vertical(c, -s * 0.38, s * 0.38, [
        [0, "#8a0f00"], [0.45, "#ff4a00"], [0.8, "#ffb000"], [1, "#fff3a0"],
      ]));
      const count = Math.min(46, Math.ceil(W / (s * 0.14)));
      for (const [color, tall, speed] of [["rgba(255,190,0,0.85)", 0.62, 520], ["rgba(255,250,190,0.9)", 0.34, 380]]) {
        c.fillStyle = color;
        c.beginPath();
        for (let i = 0; i < count; i += 1) {
          const x = -W / 2 + ((i + 0.5) * W) / count;
          const lick = 0.55 + 0.45 * Math.sin(o.age / (speed / 4) + o.noise(i + o.seed) * TAU);
          const top = s * 0.42 - s * tall * lick;
          const sway = Math.sin(o.age / 170 + i) * s * 0.07;
          c.moveTo(x - s * 0.12, s * 0.5);
          c.quadraticCurveTo(x - s * 0.1, s * 0.2, x + sway, top);
          c.quadraticCurveTo(x + s * 0.1, s * 0.2, x + s * 0.12, s * 0.5);
        }
        c.fill();
      }
    }, "#2a0500", 0.09);
    rim(ctx, o, "rgba(255,220,140,0.8)", 0.012);
  });

  // The letters fill with water like glasses.
  add("fill-water", (ctx, o) => {
    inside(ctx, o, (c, W, H, s) => {
      cover(c, W, H, "rgba(20,40,60,0.55)");
      const level = s * (0.42 - 0.66 * ease(o.age / 1100));
      for (const [color, shift, speed] of [[`hsl(${o.hue2} 90% 72%)`, 2, -260], [`hsl(${o.hue} 90% 55%)`, 0, 190]]) {
        c.fillStyle = color;
        c.beginPath();
        c.moveTo(-W / 2, H / 2);
        for (let i = 0; i <= 40; i += 1) {
          const x = -W / 2 + (i * W) / 40;
          c.lineTo(x, level - shift * s * 0.02 + Math.sin((x / s) * 5 + o.age / speed + shift) * s * 0.045);
        }
        c.lineTo(W / 2, H / 2);
        c.fill();
      }
      c.fillStyle = "rgba(255,255,255,0.7)";
      for (let i = 0; i < 16; i += 1) {
        const t = (o.age / (900 + o.noise(i) * 900) + o.noise(i + o.seed)) % 1;
        const y = s * 0.45 - t * (s * 0.45 - level);
        disc(c, (o.noise(i + 31) - 0.5) * o.width, y, s * (0.008 + 0.018 * o.noise(i + 5)));
      }
    }, "#06121e", 0.1);
    rim(ctx, o, "#fff", 0.025);
  });

  add("fill-lava", (ctx, o) => {
    inside(ctx, o, (c, W, H, s) => {
      cover(c, W, H, `hsl(${o.hue} 80% 40%)`);
      for (let i = 0; i < 18; i += 1) {
        const x = -W / 2 + ((i + 0.5) * W) / 18 + Math.sin(o.age / 900 + i) * s * 0.1;
        const y = Math.sin(o.age / (700 + o.noise(i) * 600) + o.noise(i + o.seed) * TAU) * s * 0.38;
        c.fillStyle = i % 2 ? `hsl(${o.hue2} 95% 70%)` : "#fff0b8";
        disc(c, x, y, s * (0.09 + 0.1 * o.noise(i + 3)));
      }
    });
    rim(ctx, o);
  });

  // Comic-book dots, their size rolling across the word.
  add("fill-halftone", (ctx, o) => {
    inside(ctx, o, (c, W, H, s) => {
      cover(c, W, H, "#fff6e8");
      c.fillStyle = `hsl(${o.hue} 90% 50%)`;
      const step = Math.max(s * 0.075, W / 40);
      const rows = Math.ceil((s * 0.84) / step);
      c.beginPath();
      for (let col = 0; col * step < W; col += 1) {
        for (let row = 0; row <= rows; row += 1) {
          const x = -W / 2 + col * step + (row % 2 ? step / 2 : 0);
          const y = -s * 0.42 + row * step;
          const r = step * clamp(0.18 + 0.38 * (y / s + 0.4) + 0.14 * Math.sin(o.age / 260 - x / s * 2.5));
          c.moveTo(x + r, y);
          c.arc(x, y, r, 0, TAU);
        }
      }
      c.fill();
    });
  });

  add("fill-checks", (ctx, o) => {
    inside(ctx, o, (c, W, H) => {
      const pattern = tile(`checks${o.hue}`, 40, 40, (p) => {
        p.fillStyle = "#fff";
        p.fillRect(0, 0, 40, 40);
        p.fillStyle = `hsl(${o.hue} 85% 52%)`;
        p.fillRect(0, 0, 20, 20);
        p.fillRect(20, 20, 20, 20);
      });
      const move = (o.age / 40) % 1000;
      cover(c, W, H, scroll(pattern, move, move * 0.35, o.size / 220, 12));
    }, "#0b0807", 0.1);
    rim(ctx, o);
  });

  // An old screen: fine dark lines and one bright band rolling down.
  add("fill-scanlines", (ctx, o) => {
    inside(ctx, o, (c, W, H, s) => {
      cover(c, W, H, `hsl(${o.hue2} 95% 72%)`);
      const pattern = tile("scan", 8, 8, (p) => {
        p.fillStyle = "rgba(0,0,0,0.6)";
        p.fillRect(0, 0, 8, 3);
      });
      cover(c, W, H, scroll(pattern, 0, (o.age / 60) % 1000, Math.max(s / 180, 0.6)));
      const y = -s * 0.7 + ((o.age % 1500) / 1500) * s * 1.4;
      c.fillStyle = "rgba(255,255,255,0.55)";
      c.fillRect(-W / 2, y, W, s * 0.12);
    }, `hsl(${o.hue2} 80% 14%)`, 0.1);
  });

  add("fill-holo", (ctx, o) => {
    inside(ctx, o, (c, W, H, s) => {
      const shift = Math.sin(o.age / 900) * s;
      const grad = c.createLinearGradient(-W / 2 + shift, -s * 0.6, W / 2 + shift, s * 0.6);
      for (let i = 0; i <= 12; i += 1) {
        grad.addColorStop(i / 12, `hsl(${(i * 75 + o.age / 12) % 360} 100% ${i % 2 ? 86 : 68}%)`);
      }
      cover(c, W, H, grad);
      const sparks = tile("holo", 64, 64, (p) => {
        p.fillStyle = "rgba(255,255,255,0.9)";
        for (let i = 0; i < 14; i += 1) p.fillRect((i * 29) % 61, (i * 47) % 59, 2, 2);
      });
      cover(c, W, H, scroll(sparks, (o.age / 45) % 640, -((o.age / 80) % 640)));
      glint(c, W, s, o.age, 1700, 0.6);
    }, "rgba(10,6,30,0.8)", 0.085);
    rim(ctx, o);
  });

  add("fill-confetti", (ctx, o) => {
    inside(ctx, o, (c, W, H, s) => {
      cover(c, W, H, "#fffaf2");
      const colors = [`hsl(${o.hue} 90% 52%)`, `hsl(${o.hue2} 85% 48%)`, "#ff3d81", "#1ec8a5"];
      const count = Math.min(110, Math.ceil((W / s) * 28));
      for (let i = 0; i < count; i += 1) {
        const n = i * 3 + o.seed;
        const y = ((o.noise(n) + o.age / (1400 + o.noise(n + 1) * 1200)) % 1) * s - s / 2;
        const x = (o.noise(n + 2) - 0.5) * W + Math.sin(o.age / 250 + i) * s * 0.03;
        const flip = Math.cos(o.age / 160 + i * 1.7);
        c.fillStyle = colors[i % 4];
        c.fillRect(x, y, s * 0.08 * flip, s * 0.045);
      }
    }, "#120a14", 0.1);
  });

  add("fill-bubbles", (ctx, o) => {
    inside(ctx, o, (c, W, H, s) => {
      cover(c, W, H, vertical(c, -s * 0.4, s * 0.4, [[0, `hsl(${o.hue} 85% 68%)`], [1, `hsl(${o.hue} 85% 36%)`]]));
      c.strokeStyle = "#fff";
      c.lineWidth = Math.max(1, s * 0.012);
      const count = Math.min(55, Math.ceil((W / s) * 13));
      c.beginPath();
      for (let i = 0; i < count; i += 1) {
        const n = i * 4 + o.seed;
        const r = s * (0.018 + 0.06 * o.noise(n));
        const y = s * 0.5 - ((o.noise(n + 1) + o.age / (1200 + o.noise(n + 2) * 1500)) % 1) * s;
        const x = (o.noise(n + 3) - 0.5) * W + Math.sin(o.age / 300 + i) * s * 0.035;
        c.moveTo(x + r, y);
        c.arc(x, y, r, 0, TAU);
      }
      c.stroke();
    });
    rim(ctx, o);
  });

  // A window into space, stars streaming out from the middle.
  add("fill-starfield", (ctx, o) => {
    inside(ctx, o, (c, W, H, s) => {
      cover(c, W, H, vertical(c, -s * 0.4, s * 0.4, [[0, "#1b1466"], [0.55, `hsl(${o.hue} 75% 34%)`], [1, "#0a0830"]]));
      c.fillStyle = "#fff";
      for (let i = 0; i < 130; i += 1) {
        const n = i * 3 + o.seed;
        const t = (o.noise(n) + o.age / 2600) % 1;
        const reach = 0.12 + t * t * 0.95;
        const x = (o.noise(n + 1) - 0.5) * W * reach * 1.6;
        const y = (o.noise(n + 2) - 0.5) * s * reach * 1.6;
        const r = s * (0.008 + 0.022 * t);
        c.fillRect(x, y, r, r);
      }
    }, "#000", 0.06);
    ctx.shadowColor = `hsl(${o.hue2} 100% 70%)`;
    ctx.shadowBlur = o.size * 0.1;
    rim(ctx, o, "#fff", 0.028);
  });

  // Columns of falling light, like code on a terminal.
  add("fill-datarain", (ctx, o) => {
    inside(ctx, o, (c, W, H, s) => {
      cover(c, W, H, "#04391f");
      const columns = Math.min(48, Math.ceil(W / (s * 0.07)));
      const wide = W / columns;
      for (let i = 0; i < columns; i += 1) {
        const head = ((o.noise(i + o.seed) + o.age / (700 + o.noise(i + 50) * 800)) % 1) * s * 1.4 - s * 0.6;
        for (let k = 0; k < 3; k += 1) {
          c.fillStyle = ["#eafff0", "#4dff8f", "#16a552"][k];
          const y = head - k * s * 0.17;
          c.fillRect(-W / 2 + i * wide + wide * 0.15, y - s * 0.15, wide * 0.7, s * 0.15);
          // The same drop a screen higher, so columns never run dry.
          c.fillRect(-W / 2 + i * wide + wide * 0.15, y - s * 0.85, wide * 0.7, s * 0.15);
        }
      }
    }, "#000", 0.09);
    rim(ctx, o, "#7dffae", 0.02);
  });

  add("fill-ripples", (ctx, o) => {
    inside(ctx, o, (c, W, H, s) => {
      cover(c, W, H, "#fff");
      c.strokeStyle = `hsl(${o.hue} 90% 52%)`;
      const gap = s * 0.16;
      c.lineWidth = gap * 0.5;
      const reach = Math.hypot(W, s) / 2;
      const phase = (o.age / 500) % 1;
      const count = Math.min(60, Math.ceil(reach / gap));
      for (let i = 0; i < count; i += 1) {
        c.beginPath();
        c.arc(0, s * 0.05, (i + phase) * gap, 0, TAU);
        c.stroke();
      }
    }, "#14080c", 0.1);
  });

  add("fill-sunburst", (ctx, o) => {
    inside(ctx, o, (c, W, H, s) => {
      cover(c, W, H, "#ffe66b");
      c.fillStyle = `hsl(${o.hue} 92% 52%)`;
      const reach = Math.hypot(W, H);
      const turn = (o.age / 2400) % TAU;
      c.beginPath();
      for (let i = 0; i < 18; i += 1) {
        const a = turn + (i * TAU) / 18;
        c.moveTo(0, s * 0.3);
        c.lineTo(Math.cos(a) * reach, s * 0.3 + Math.sin(a) * reach);
        c.lineTo(Math.cos(a + TAU / 36) * reach, s * 0.3 + Math.sin(a + TAU / 36) * reach);
      }
      c.fill();
    }, "#2b0c04", 0.1);
    rim(ctx, o, "#fff", 0.012);
  });

  // Sound bars bouncing inside the letters.
  add("fill-equalizer", (ctx, o) => {
    inside(ctx, o, (c, W, H, s) => {
      cover(c, W, H, "#dcd8e6");
      const bars = Math.min(44, Math.ceil(W / (s * 0.09)));
      const wide = W / bars;
      c.fillStyle = vertical(c, -s * 0.38, s * 0.38, [[0, "#ff2d6f"], [0.45, `hsl(${o.hue} 95% 52%)`], [1, `hsl(${o.hue2} 90% 42%)`]]);
      for (let i = 0; i < bars; i += 1) {
        const n = o.noise(i + o.seed);
        const level = 0.3 + 0.65 * Math.abs(Math.sin(o.age / (170 + n * 190) + n * TAU));
        const tall = s * 0.8 * level;
        c.fillRect(-W / 2 + i * wide, s * 0.4 - tall, wide * 0.8, tall);
      }
    }, "#100a18", 0.1);
  });

  // Cut ice: pale facets catching the light, frost on top.
  add("fill-ice", (ctx, o) => {
    inside(ctx, o, (c, W, H, s) => {
      cover(c, W, H, "#bfe9ff");
      const count = Math.min(30, Math.ceil(W / (s * 0.17)));
      const step = W / count;
      const at = (i, row) => [
        -W / 2 + i * step + (o.noise(i * 5 + row + o.seed) - 0.5) * step,
        (row - 1) * s * 0.42 + (o.noise(i * 7 + row) - 0.5) * s * 0.2,
      ];
      for (let row = 0; row < 2; row += 1) {
        for (let i = 0; i < count; i += 1) {
          const light = 70 + 26 * Math.sin(o.age / 520 + o.noise(i + row * 40) * TAU);
          c.fillStyle = `hsl(202 90% ${light}%)`;
          c.beginPath();
          c.moveTo(...at(i, row));
          c.lineTo(...at(i + 1, row));
          c.lineTo(...at(i, row + 1));
          c.fill();
          c.fillStyle = `hsl(215 85% ${light - 14}%)`;
          c.beginPath();
          c.moveTo(...at(i + 1, row));
          c.lineTo(...at(i + 1, row + 1));
          c.lineTo(...at(i, row + 1));
          c.fill();
        }
      }
      glint(c, W, s, o.age, 2400, 0.75);
    }, "#0b3a66", 0.09);
    rim(ctx, o, "#fff", 0.022);
  });

  add("fill-bricks", (ctx, o) => {
    inside(ctx, o, (c, W, H, s) => {
      const pattern = tile("bricks", 64, 40, (p) => {
        p.fillStyle = "#f1dfc8";
        p.fillRect(0, 0, 64, 40);
        for (const [x, y, w, color] of [[2, 2, 60, "#c4432b"], [-30, 22, 60, "#a93622"], [34, 22, 60, "#a93622"]]) {
          p.fillStyle = color;
          p.fillRect(x, y, w, 16);
          p.fillStyle = "rgba(255,190,150,0.3)";
          p.fillRect(x, y, w, 3);
        }
      });
      cover(c, W, H, scroll(pattern, (o.age / 90) % 640, s * 0.02, s / 230));
      glint(c, W, s, o.age, 3000, 0.3);
    }, "#1d0a06", 0.1);
    rim(ctx, o, "#ffe9d2", 0.018);
  });

  add("fill-plaid", (ctx, o) => {
    inside(ctx, o, (c, W, H, s) => {
      const pattern = tile(`plaid${o.hue},${o.hue2}`, 64, 64, (p) => {
        p.fillStyle = `hsl(${o.hue} 75% 55%)`;
        p.fillRect(0, 0, 64, 64);
        for (const flat of [false, true]) {
          for (const [at, wide, color] of [[8, 18, `hsla(${o.hue2},70%,25%,0.55)`], [40, 6, "rgba(255,255,255,0.65)"], [52, 2, "rgba(255,230,90,0.9)"]]) {
            p.fillStyle = color;
            if (flat) p.fillRect(0, at, 64, wide);
            else p.fillRect(at, 0, wide, 64);
          }
        }
      });
      cover(c, W, H, scroll(pattern, (o.age / 55) % 640, 0, s / 210));
    }, "#0d0708", 0.1);
    rim(ctx, o);
  });

  add("fill-zigzag", (ctx, o) => {
    inside(ctx, o, (c, W, H, s) => {
      const pattern = tile(`zigzag${o.hue},${o.hue2}`, 48, 48, (p) => {
        p.fillStyle = "#fff";
        p.fillRect(0, 0, 48, 48);
        for (const [lift, color] of [[0, `hsl(${o.hue} 90% 52%)`], [24, `hsl(${o.hue2} 80% 42%)`]]) {
          p.strokeStyle = color;
          p.lineWidth = 11;
          for (const y of [-48, 0, 48]) {
            p.beginPath();
            p.moveTo(-24, y + lift + 24);
            p.lineTo(0, y + lift);
            p.lineTo(24, y + lift + 24);
            p.lineTo(48, y + lift);
            p.lineTo(72, y + lift + 24);
            p.stroke();
          }
        }
      });
      cover(c, W, H, scroll(pattern, 0, -((o.age / 30) % 480), s / 200));
    }, "#0b0807", 0.11);
    rim(ctx, o);
  });

  // Mirror-ball tiles, a few flashing on each beat of its own clock.
  add("fill-disco", (ctx, o) => {
    inside(ctx, o, (c, W, H, s) => {
      cover(c, W, H, "#2a2233");
      const cell = Math.max(s * 0.135, W / 30);
      const columns = Math.ceil(W / cell);
      const rows = Math.ceil((s * 0.84) / cell);
      const beat = Math.floor(o.age / 180) % 997;
      for (let i = 0; i < columns; i += 1) {
        for (let row = 0; row < rows; row += 1) {
          const n = i * 13 + row + o.seed;
          const flash = o.noise(n + beat * 7) > 0.86;
          c.fillStyle = flash ? "#fff" : `hsl(${o.noise(n) < 0.5 ? o.hue : o.hue2} 90% ${52 + o.noise(n + 3) * 30}%)`;
          c.fillRect(-W / 2 + i * cell, -s * 0.42 + row * cell, cell * 0.88, cell * 0.88);
        }
      }
    }, "#08050c", 0.09);
    rim(ctx, o);
  });
})();
