// Effects that draw things around or behind the word.
(() => {
  const { add, clamp, ease, pop, noise } = window.VinylFx;
  const TAU = Math.PI * 2;
  const INK = "#17110f";

  const hsl = (h, s, l) => `hsl(${h} ${s}% ${l}%)`;
  // Multiplies the alpha for the length of `paint` only.
  const faded = (ctx, alpha, paint) => {
    const before = ctx.globalAlpha;
    ctx.globalAlpha = before * clamp(alpha);
    paint();
    ctx.globalAlpha = before;
  };
  // The word, with a dark edge so it reads over anything.
  function word(ctx, o, fill = "#fff", edge = "rgba(0,0,0,0.65)") {
    if (edge) {
      ctx.lineJoin = "round";
      ctx.lineWidth = o.size * 0.09;
      ctx.strokeStyle = edge;
      ctx.strokeText(o.text, 0, 0);
    }
    ctx.fillStyle = fill;
    ctx.fillText(o.text, 0, 0);
  }
  function shape(ctx, points) {
    ctx.beginPath();
    points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
  }
  function box(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, Math.max(0, Math.min(r, w / 2, h / 2)));
  }
  function dot(ctx, x, y, r) {
    ctx.beginPath();
    ctx.arc(x, y, Math.max(r, 0), 0, TAU);
    ctx.fill();
  }
  // A line through points 0..count, drawn only as far as `t`.
  function trace(ctx, count, t, at) {
    const end = count * clamp(t);
    if (end <= 0) return;
    ctx.beginPath();
    ctx.moveTo(...at(0));
    for (let i = 1; i < end; i += 1) ctx.lineTo(...at(i));
    ctx.lineTo(...at(end));
    ctx.stroke();
  }
  // Grows a backing shape in without moving the word drawn after it.
  function grown(ctx, t, paint) {
    ctx.save();
    const s = 0.5 + 0.5 * pop(t);
    ctx.scale(s, s);
    paint();
    ctx.restore();
  }

  add("frame-bubble", (ctx, o) => {
    const w = o.width + o.size * 0.9;
    const h = o.size * 1.5;
    grown(ctx, o.age / 260, () => {
      ctx.fillStyle = "#fbf8f2";
      ctx.strokeStyle = hsl(o.hue, 80, 45);
      ctx.lineWidth = o.size * 0.08;
      box(ctx, -w / 2, -h / 2, w, h, h * 0.42);
      ctx.stroke();
      ctx.fill();
      const side = noise(o.seed) < 0.5 ? -1 : 1;
      const x = side * w * 0.22;
      shape(ctx, [[x - o.size * 0.22, h / 2 - 2], [x + side * o.size * 0.3, h / 2 + o.size * 0.45], [x + o.size * 0.22, h / 2 - 2]]);
      ctx.stroke();
      ctx.fill();
      ctx.fillRect(x - o.size * 0.2, h / 2 - o.size * 0.08, o.size * 0.4, o.size * 0.08);
    });
    word(ctx, o, INK, null);
  });

  add("frame-ribbon", (ctx, o) => {
    const half = (o.width / 2 + o.size * 0.35) * ease(o.age / 300);
    const h = o.size * 0.62;
    const tail = o.size * 0.55;
    const drop = o.size * 0.22;
    ctx.fillStyle = hsl(o.hue, 70, 30);
    for (const s of [-1, 1]) {
      const inner = s * (half - o.size * 0.2);
      const outer = s * (half + tail);
      shape(ctx, [[inner, -h + drop], [outer, -h + drop], [outer - s * tail * 0.4, drop], [outer, h + drop], [inner, h + drop]]);
      ctx.fill();
    }
    ctx.fillStyle = hsl(o.hue, 85, 18);
    for (const s of [-1, 1]) {
      shape(ctx, [[s * half, h], [s * (half - o.size * 0.2), h], [s * (half - o.size * 0.2), h + drop]]);
      ctx.fill();
    }
    ctx.fillStyle = hsl(o.hue, 75, 45);
    ctx.fillRect(-half, -h, half * 2, h * 2);
    ctx.fillStyle = "rgba(255,255,255,0.55)";
    for (const s of [-1, 1]) ctx.fillRect(-half, s * h * 0.8 - o.size * 0.012, half * 2, o.size * 0.024);
    word(ctx, o);
  });

  add("frame-ticket", (ctx, o) => {
    const stub = o.size * 0.55;
    const w = o.width + o.size * 0.7 + stub;
    const h = o.size * 1.35;
    const l = -o.width / 2 - o.size * 0.35;
    const r = l + w;
    const cut = r - stub;
    const n = o.size * 0.15;
    ctx.save();
    ctx.translate(-stub * 0.25 + (1 - ease(o.age / 280)) * o.size, 0);
    ctx.rotate((noise(o.seed) - 0.5) * 0.08);
    ctx.fillStyle = hsl(o.hue, 75, 82);
    ctx.beginPath();
    ctx.moveTo(l, -h / 2);
    ctx.lineTo(cut - n, -h / 2);
    ctx.arc(cut, -h / 2, n, Math.PI, 0, true);
    ctx.lineTo(r, -h / 2);
    ctx.lineTo(r, -n);
    ctx.arc(r, 0, n, -Math.PI / 2, Math.PI / 2, true);
    ctx.lineTo(r, h / 2);
    ctx.lineTo(cut + n, h / 2);
    ctx.arc(cut, h / 2, n, 0, Math.PI, true);
    ctx.lineTo(l, h / 2);
    ctx.lineTo(l, n);
    ctx.arc(l, 0, n, Math.PI / 2, -Math.PI / 2, true);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = Math.max(1, o.size * 0.022);
    ctx.setLineDash([o.size * 0.07, o.size * 0.06]);
    ctx.beginPath();
    ctx.moveTo(cut, -h / 2 + n);
    ctx.lineTo(cut, h / 2 - n);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = INK;
    for (let i = 0; i < 12; i += 1) {
      ctx.fillRect(cut + stub * 0.25, -h * 0.32 + i * h * 0.055, stub * 0.45, h * (0.012 + 0.028 * noise(o.seed + i)));
    }
    ctx.restore();
    ctx.translate(-stub * 0.25, 0);
    word(ctx, o, INK, null);
  });

  add("frame-neonbox", (ctx, o) => {
    const w = o.width + o.size * 0.8;
    const h = o.size * 1.45;
    const lit = o.age < 240 && Math.floor(o.age / 50) % 2 ? 0.3 : 1;
    ctx.fillStyle = "rgba(8,5,14,0.55)";
    box(ctx, -w / 2, -h / 2, w, h, o.size * 0.25);
    ctx.fill();
    faded(ctx, lit, () => {
      for (const [hue, grow] of [[o.hue, 0], [o.hue2, o.size * 0.14]]) {
        box(ctx, -w / 2 - grow, -h / 2 - grow, w + grow * 2, h + grow * 2, o.size * 0.25 + grow);
        for (const [width, alpha, light] of [[0.14, 0.18, 60], [0.075, 0.4, 62], [0.03, 1, 82]]) {
          ctx.lineWidth = o.size * width;
          ctx.strokeStyle = hsl(hue, 100, light);
          faded(ctx, alpha, () => ctx.stroke());
        }
      }
    });
    word(ctx, o);
  });

  add("frame-spotlight", (ctx, o) => {
    const sway = Math.sin(o.age / 900 + o.seed) * o.size * 0.25;
    const floor = o.size * 0.75;
    const half = o.width / 2 + o.size * 0.3;
    const top = -Math.min(o.h * 0.42, o.size * 2.4);
    faded(ctx, ease(o.age / 200), () => {
      const beam = ctx.createLinearGradient(0, top, 0, floor);
      beam.addColorStop(0, `hsla(${o.hue},90%,85%,0.6)`);
      beam.addColorStop(1, `hsla(${o.hue},90%,70%,0.12)`);
      ctx.fillStyle = beam;
      shape(ctx, [[sway - o.size * 0.15, top], [sway + o.size * 0.15, top], [half, floor], [-half, floor]]);
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(0, floor, half, o.size * 0.18, 0, 0, TAU);
      ctx.fillStyle = `hsla(${o.hue},90%,75%,0.45)`;
      ctx.fill();
      ctx.fillStyle = INK;
      box(ctx, sway - o.size * 0.22, top - o.size * 0.16, o.size * 0.44, o.size * 0.2, o.size * 0.06);
      ctx.fill();
    });
    word(ctx, o);
  });

  add("frame-scribble", (ctx, o) => {
    word(ctx, o);
    const half = o.width / 2 + o.size * 0.1;
    ctx.lineCap = ctx.lineJoin = "round";
    ctx.strokeStyle = hsl(o.hue, 95, 62);
    ctx.lineWidth = o.size * 0.075;
    // Three quick passes, back and forth under the word.
    trace(ctx, 60, o.age / 420, (i) => {
      const pass = Math.min(Math.floor(i / 20), 2);
      const f = i / 20 - pass;
      const x = (pass % 2 ? 1 - f : f) * 2 - 1;
      return [
        x * half * (1 - pass * 0.07),
        o.size * (0.5 + pass * 0.11 + 0.05 * Math.sin(f * 7 + pass + o.seed) - 0.04 * x),
      ];
    });
  });

  add("frame-target", (ctx, o) => {
    const r = o.width / 2 + o.size * 0.3;
    const t = ease(o.age / 320);
    ctx.save();
    ctx.scale(1, clamp((o.size * 1.4) / r));
    ctx.fillStyle = "rgba(0,0,0,0.4)";
    dot(ctx, 0, 0, r * (2 - t));
    ctx.strokeStyle = hsl(o.hue, 95, 64);
    for (const [k, spin] of [[1, 1], [1.16, -1]]) {
      ctx.lineWidth = o.size * (k === 1 ? 0.07 : 0.035);
      const turn = (spin * o.age) / 1400 + (1 - t) * 3 * spin;
      for (let i = 0; i < 4; i += 1) {
        ctx.beginPath();
        ctx.arc(0, 0, r * k * (2 - t), turn + (i * TAU) / 4, turn + (i * TAU) / 4 + 1.15);
        ctx.stroke();
      }
    }
    ctx.restore();
    const ry = Math.min(r, o.size * 1.4);
    ctx.lineWidth = o.size * 0.04;
    ctx.beginPath();
    for (const s of [-1, 1]) {
      ctx.moveTo(s * r * 0.95, 0);
      ctx.lineTo(s * r * 1.3, 0);
      ctx.moveTo(0, s * ry * 0.6);
      ctx.lineTo(0, s * ry * 1.2);
    }
    ctx.stroke();
    word(ctx, o);
  });

  add("frame-filmstrip", (ctx, o) => {
    const half = o.width / 2 + o.size * 0.9;
    const h = o.size * 1.7;
    ctx.save();
    ctx.rotate((noise(o.seed) - 0.5) * 0.1);
    ctx.translate((1 - ease(o.age / 300)) * -o.size * 2, 0);
    ctx.fillStyle = "#0d0a0a";
    ctx.fillRect(-half, -h / 2, half * 2, h);
    ctx.fillStyle = hsl(o.hue, 45, 24);
    ctx.fillRect(-half, -h * 0.34, half * 2, h * 0.68);
    const step = Math.max(o.size * 0.3, half / 20);
    const slide = (o.age * o.size * 0.0006) % step;
    ctx.fillStyle = "#e9e2d8";
    for (let x = -half + slide; x < half - step * 0.5; x += step) {
      for (const s of [-1, 1]) ctx.fillRect(x + step * 0.2, s * h * 0.42 - o.size * 0.06, step * 0.5, o.size * 0.12);
    }
    ctx.restore();
    word(ctx, o);
  });

  add("frame-starburst", (ctx, o) => {
    const rx = o.width / 2 + o.size * 0.55;
    const ry = o.size * 1.15;
    const points = 18;
    grown(ctx, o.age / 280, () => {
      ctx.rotate(Math.sin(o.age / 700) * 0.035);
      for (const [k, fill] of [[1.12, hsl(o.hue2, 90, 55)], [0.94, hsl(o.hue, 95, 48)]]) {
        const corners = [];
        for (let i = 0; i < points * 2; i += 1) {
          const a = (i / (points * 2)) * TAU;
          const out = i % 2 ? 0.8 : 1 + noise(o.seed + i + k) * 0.22;
          corners.push([Math.cos(a) * rx * k * out, Math.sin(a) * ry * k * out]);
        }
        shape(ctx, corners);
        ctx.fillStyle = fill;
        ctx.fill();
      }
    });
    word(ctx, o, "#fff", INK);
  });

  add("frame-vinyl", (ctx, o) => {
    const r = Math.min(o.size * 1.45, o.h * 0.34);
    grown(ctx, o.age / 320, () => {
      ctx.fillStyle = "#0e0c0d";
      dot(ctx, 0, 0, r);
      ctx.strokeStyle = "rgba(255,255,255,0.12)";
      ctx.lineWidth = 1;
      for (let i = 0; i < 9; i += 1) {
        ctx.beginPath();
        ctx.arc(0, 0, r * (0.48 + i * 0.056), 0, TAU);
        ctx.stroke();
      }
      ctx.fillStyle = hsl(o.hue, 75, 45);
      dot(ctx, 0, 0, r * 0.4);
      ctx.rotate(o.age / 600);
      ctx.fillStyle = hsl(o.hue2, 80, 70);
      ctx.fillRect(-r * 0.22, -r * 0.3, r * 0.44, r * 0.07);
      ctx.strokeStyle = "rgba(255,255,255,0.28)";
      ctx.lineWidth = r * 0.04;
      for (const a of [0, Math.PI]) {
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.78, a, a + 0.7);
        ctx.stroke();
      }
    });
    word(ctx, o, "#fff", INK);
  });

  add("frame-equalizer", (ctx, o) => {
    const half = o.width / 2 + o.size * 0.2;
    const bars = 24;
    const step = (half * 2) / bars;
    const base = o.size * 0.85;
    const t = ease(o.age / 300);
    faded(ctx, 0.85, () => {
      for (let i = 0; i < bars; i += 1) {
        const beat = Math.abs(Math.sin(o.age / (150 + noise(i) * 220) + noise(o.seed + i) * TAU));
        const h = o.size * (0.18 + 1.25 * beat * (0.45 + 0.55 * noise(o.seed + i + 30))) * t;
        ctx.fillStyle = hsl(o.hue + (i / bars) * 60, 90, 56);
        ctx.fillRect(-half + i * step + step * 0.15, base - h, step * 0.7, h);
        ctx.fillRect(-half + i * step + step * 0.15, base - h - o.size * 0.1, step * 0.7, o.size * 0.04);
      }
    });
    word(ctx, o, "#fff", INK);
  });

  add("frame-viewfinder", (ctx, o) => {
    const snap = 1 + (1 - ease(o.age / 260)) * 0.5;
    const x = (o.width / 2 + o.size * 0.4) * snap;
    const y = o.size * 0.85 * snap;
    const arm = o.size * 0.4;
    ctx.fillStyle = "rgba(0,0,0,0.3)";
    ctx.fillRect(-x, -y, x * 2, y * 2);
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = o.size * 0.055;
    ctx.beginPath();
    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) {
        ctx.moveTo(sx * x, sy * (y - arm));
        ctx.lineTo(sx * x, sy * y);
        ctx.lineTo(sx * (x - arm), sy * y);
      }
    }
    ctx.stroke();
    ctx.fillStyle = "#ff3b3b";
    faded(ctx, 0.35 + 0.65 * (Math.cos(o.age / 260) > 0), () => dot(ctx, -x + arm * 0.45, -y + arm * 0.45, o.size * 0.08));
    word(ctx, o);
  });

  add("frame-marquee", (ctx, o) => {
    const w = o.width + o.size * 0.95;
    const h = o.size * 1.6;
    ctx.fillStyle = hsl(o.hue, 65, 22);
    box(ctx, -w / 2, -h / 2, w, h, o.size * 0.2);
    ctx.fill();
    ctx.lineWidth = o.size * 0.04;
    ctx.strokeStyle = hsl(o.hue2, 85, 60);
    ctx.stroke();
    const x = w / 2 - o.size * 0.14;
    const y = h / 2 - o.size * 0.14;
    const across = Math.min(Math.max(Math.round((x * 2) / (o.size * 0.32)), 3), 30);
    const down = 4;
    const bulbs = [];
    for (let i = 0; i < across; i += 1) bulbs.push([-x + (i / across) * x * 2, -y]);
    for (let i = 0; i < down; i += 1) bulbs.push([x, -y + (i / down) * y * 2]);
    for (let i = 0; i < across; i += 1) bulbs.push([x - (i / across) * x * 2, y]);
    for (let i = 0; i < down; i += 1) bulbs.push([-x, y - (i / down) * y * 2]);
    const tick = Math.floor(o.age / 140);
    const shown = Math.ceil(bulbs.length * clamp(o.age / 350));
    for (let i = 0; i < shown; i += 1) {
      const on = (i + tick) % 3 === 0;
      ctx.fillStyle = on ? "#fff6c4" : "#a5782f";
      dot(ctx, bulbs[i][0], bulbs[i][1], o.size * (on ? 0.072 : 0.052));
    }
    word(ctx, o);
  });

  add("frame-lasso", (ctx, o) => {
    word(ctx, o);
    const rx = o.width / 2 + o.size * 0.45;
    const ry = o.size * 0.85;
    ctx.lineCap = ctx.lineJoin = "round";
    ctx.strokeStyle = hsl(o.hue, 95, 64);
    ctx.lineWidth = o.size * 0.06;
    trace(ctx, 90, o.age / 400, (i) => {
      const a = -2.6 + (i / 90) * TAU * 1.18;
      const k = 1 + 0.06 * Math.sin(a * 2 + o.seed) + (i / 90) * 0.08 - 0.04;
      return [Math.cos(a) * rx * k, Math.sin(a) * ry * k + Math.cos(a) * o.size * 0.08];
    });
  });

  add("frame-sunrays", (ctx, o) => {
    const rx = o.width / 2 + o.size * 0.9;
    const ry = Math.min(o.size * 1.8, o.h * 0.4);
    const rays = 16;
    const turn = o.age / 4000 + noise(o.seed) * TAU;
    faded(ctx, 0.6, () => {
      ctx.save();
      const t = ease(o.age / 350);
      ctx.scale(t, (t * ry) / rx);
      ctx.fillStyle = hsl(o.hue, 95, 58);
      ctx.beginPath();
      for (let i = 0; i < rays; i += 1) {
        const a = turn + (i / rays) * TAU;
        ctx.moveTo(0, 0);
        ctx.arc(0, 0, rx, a, a + TAU / rays / 2);
        ctx.closePath();
      }
      ctx.fill();
      ctx.restore();
    });
    word(ctx, o, "#fff", INK);
  });

  add("frame-tape", (ctx, o) => {
    const w = o.width + o.size * 0.6;
    const h = o.size * 1.25;
    ctx.save();
    ctx.rotate((noise(o.seed) - 0.5) * 0.1);
    ctx.fillStyle = "#f3ecdc";
    ctx.fillRect(-w / 2, -h / 2, w, h);
    ctx.strokeStyle = "rgba(60,110,160,0.25)";
    ctx.lineWidth = Math.max(1, o.size * 0.012);
    ctx.beginPath();
    for (let i = 1; i < 6; i += 1) {
      ctx.moveTo(-w / 2, -h / 2 + (h * i) / 6);
      ctx.lineTo(w / 2, -h / 2 + (h * i) / 6);
    }
    ctx.stroke();
    // Two strips of tape slapped across opposite corners.
    for (const [i, s] of [-1, 1].entries()) {
      const t = ease((o.age - 80 - i * 110) / 150);
      if (!t) continue;
      ctx.save();
      ctx.translate((s * w) / 2, (s * h) / 2);
      ctx.rotate(-0.75 + (noise(o.seed + i + 4) - 0.5) * 0.3);
      ctx.scale(2 - t, 2 - t);
      faded(ctx, t * 0.82, () => {
        ctx.fillStyle = hsl(o.hue, 70, 68);
        ctx.fillRect(-o.size * 0.45, -o.size * 0.15, o.size * 0.9, o.size * 0.3);
      });
      ctx.restore();
    }
    word(ctx, o, INK, null);
    ctx.restore();
  });

  add("frame-oscilloscope", (ctx, o) => {
    const half = Math.min(o.width / 2 + o.size * 1.1, o.w * 0.46);
    ctx.fillStyle = "rgba(0,0,0,0.35)";
    box(ctx, -half, -o.size * 0.95, half * 2, o.size * 1.9, o.size * 0.15);
    ctx.fill();
    ctx.lineJoin = "round";
    for (const [n, hue, size] of [[0, o.hue, 0.6], [1, o.hue2, 0.4]]) {
      ctx.strokeStyle = hsl(hue, 100, 62);
      ctx.lineWidth = o.size * (n ? 0.028 : 0.05);
      trace(ctx, 80, o.age / 300, (i) => {
        const f = i / 80;
        const swell = Math.sin(f * Math.PI);
        const y = Math.sin(f * (22 + n * 13) - o.age / (110 + n * 60) + o.seed) * Math.sin(f * 7 + o.age / 500 + n);
        return [-half + f * half * 2, y * swell * o.size * size * 1.3];
      });
    }
    word(ctx, o, "#fff", INK);
  });

  add("frame-orbit", (ctx, o) => {
    const rx = o.width / 2 + o.size * 0.55;
    const ry = o.size * 0.55;
    const tilt = (noise(o.seed) < 0.5 ? -1 : 1) * 0.11;
    const t = ease(o.age / 350);
    // The far half goes behind the word and the near half in front.
    const half = (from, front) => {
      for (const [n, hue] of [[0, o.hue], [1, o.hue2]]) {
        const lean = n ? -tilt : tilt;
        ctx.strokeStyle = ctx.fillStyle = hsl(hue, 95, 66);
        ctx.lineWidth = o.size * 0.035;
        ctx.beginPath();
        ctx.ellipse(0, 0, rx, ry, lean, from, from + Math.PI * t);
        ctx.stroke();
        const a = o.age / (480 + n * 170) + n * 2 + o.seed;
        if (Math.sin(a) > 0 !== front) continue;
        const x = Math.cos(a) * rx;
        const y = Math.sin(a) * ry;
        dot(ctx, x * Math.cos(lean) - y * Math.sin(lean), x * Math.sin(lean) + y * Math.cos(lean), o.size * 0.1 * t);
      }
    };
    half(Math.PI, false);
    word(ctx, o, "#fff", INK);
    half(0, true);
  });

  add("frame-cassette", (ctx, o) => {
    const w = Math.max(o.width + o.size * 0.7, o.size * 3);
    const h = o.size * 2.35;
    const top = -o.size * 0.85;
    grown(ctx, o.age / 300, () => {
      ctx.fillStyle = "#231c1c";
      box(ctx, -w / 2, top, w, h, o.size * 0.18);
      ctx.fill();
      ctx.lineWidth = o.size * 0.035;
      ctx.strokeStyle = "#5c4c48";
      ctx.stroke();
      ctx.fillStyle = hsl(o.hue, 70, 38);
      ctx.fillRect(-w / 2 + o.size * 0.15, top + o.size * 0.15, w - o.size * 0.3, o.size * 1.4);
      ctx.fillStyle = "#0c0909";
      box(ctx, -o.size * 1.05, o.size * 0.64, o.size * 2.1, o.size * 0.6, o.size * 0.3);
      ctx.fill();
      for (const s of [-1, 1]) {
        const x = s * o.size * 0.7;
        const y = o.size * 0.94;
        ctx.fillStyle = "#eee6da";
        dot(ctx, x, y, o.size * 0.23);
        ctx.fillStyle = "#0c0909";
        dot(ctx, x, y, o.size * 0.13);
        ctx.strokeStyle = "#eee6da";
        ctx.lineWidth = o.size * 0.05;
        ctx.beginPath();
        for (let i = 0; i < 3; i += 1) {
          const a = o.age / 320 + (i * TAU) / 3;
          ctx.moveTo(x, y);
          ctx.lineTo(x + Math.cos(a) * o.size * 0.16, y + Math.sin(a) * o.size * 0.16);
        }
        ctx.stroke();
      }
    });
    word(ctx, o);
  });

  add("frame-laurel", (ctx, o) => {
    word(ctx, o);
    const edge = o.width / 2 + o.size * 0.25;
    const leaves = 8;
    ctx.fillStyle = ctx.strokeStyle = hsl(o.hue, 80, 68);
    ctx.lineWidth = o.size * 0.03;
    ctx.lineCap = "round";
    for (const s of [-1, 1]) {
      ctx.save();
      ctx.scale(s, 1);
      const at = (i) => {
        const a = 1.25 - (i / leaves) * 2.2;
        return [edge - o.size * 0.55 + Math.cos(a) * o.size * 0.8, Math.sin(a) * o.size * 0.8];
      };
      trace(ctx, leaves, o.age / 350, at);
      for (let i = 1; i <= leaves; i += 1) {
        const t = pop((o.age - i * 35) / 180);
        if (t <= 0) continue;
        const [x, y] = at(i);
        const a = 1.25 - (i / leaves) * 2.2;
        const sway = Math.sin(o.age / 500 + i) * 0.08;
        for (const lean of i === leaves ? [0] : [-0.75, 0.75]) {
          const d = a - Math.PI / 2 + lean + sway;
          const len = o.size * 0.15 * t;
          ctx.beginPath();
          ctx.ellipse(x + Math.cos(d) * len, y + Math.sin(d) * len, len, len * 0.42, d, 0, TAU);
          ctx.fill();
        }
      }
      ctx.restore();
    }
  });

  add("frame-bunting", (ctx, o) => {
    const half = o.width / 2 + o.size * 0.5;
    const flags = Math.min(Math.max(Math.round((half * 2) / (o.size * 0.4)), 5), 22);
    for (const s of [-1, 1]) {
      // A string above and one below, each hung with little flags.
      const fall = (1 - ease(o.age / 320)) * s * o.size * 0.7;
      const at = (f) => [-half + f * half * 2, s * o.size * 0.95 + fall + Math.sin(f * Math.PI) * o.size * (s < 0 ? 0.22 : 0.3)];
      for (let i = 0; i < flags; i += 1) {
        const [x, y] = at((i + 0.5) / flags);
        const wide = (half / flags) * 0.8;
        const flap = Math.sin(o.age / 260 + i * 1.3 + s) * o.size * 0.06;
        ctx.fillStyle = hsl((i + (s > 0)) % 2 ? o.hue : o.hue2, 85, 60);
        shape(ctx, [[x - wide, y], [x + wide, y], [x + flap, y + o.size * 0.3]]);
        ctx.fill();
      }
      ctx.strokeStyle = "#f4eee4";
      ctx.lineWidth = o.size * 0.022;
      trace(ctx, 30, 1, (i) => at(i / 30));
    }
    word(ctx, o);
  });
})();
