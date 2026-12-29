// Distortions and particles for Kinetic Stage (see base.js).
(() => {
  const { add, clamp, ease, pop, letters } = window.VinylFx;
  const TAU = Math.PI * 2;
  const tint = (hue, light = 65) => `hsl(${hue} 95% ${light}%)`;
  // Where a looping particle is, 0..1.
  const loop = (age, period, offset) => (age / period + offset) % 1;

  function word(ctx, o, x = 0, y = 0, color = "#fff") {
    ctx.fillStyle = color;
    ctx.fillText(o.text, x, y);
  }
  function solid(ctx, o) {
    ctx.shadowColor = "#000b";
    ctx.shadowBlur = o.size * 0.14;
    word(ctx, o);
    ctx.shadowBlur = 0;
  }
  // Runs `paint` seen only through a rectangle.
  function within(ctx, x, y, width, height, paint) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, width, height);
    ctx.clip();
    paint();
    ctx.restore();
  }
  // Cuts the word into horizontal or vertical strips, each drawn through `each(i, at, thick)`.
  function strips(ctx, o, count, across, each) {
    const width = o.width + o.size * 0.3;
    const height = o.size * 1.3;
    const thick = (across ? height : width) / count;
    for (let i = 0; i < count; i += 1) {
      const at = (across ? -height : -width) / 2 + i * thick;
      ctx.save();
      each(i, at, thick);
      ctx.restore();
    }
  }
  function dot(ctx, x, y, r) {
    ctx.beginPath();
    ctx.arc(x, y, Math.max(r, 0), 0, TAU);
    ctx.fill();
  }

  // Horizontal slices slide in from both sides.
  add("warp-slices", (ctx, o) => {
    const left = 1 - ease(o.age / 360);
    strips(ctx, o, 9, true, (i, y, t) => {
      const side = i % 2 ? 1 : -1;
      const x = side * left * o.size * (0.8 + o.noise(o.seed + i));
      within(ctx, x - o.width, y, o.width * 2, t + 0.6, () => word(ctx, o, x, 0, i % 3 || left < 0.05 ? "#fff" : tint(o.hue)));
    });
  });

  // Broken tiles fly in turning and settle into the word.
  add("warp-shatter", (ctx, o) => {
    const left = 1 - ease(o.age / 390);
    const cols = 6;
    const tw = (o.width + o.size * 0.2) / cols;
    const th = o.size * 0.65;
    for (let i = 0; i < cols * 2; i += 1) {
      const cx = -(tw * cols) / 2 + (i % cols + 0.5) * tw;
      const cy = (Math.floor(i / cols) - 0.5) * th;
      const n = o.seed + i * 3;
      ctx.save();
      ctx.translate(cx + (o.noise(n) - 0.5) * o.size * 2 * left, cy + (o.noise(n + 1) - 0.5) * o.size * 2 * left);
      ctx.rotate((o.noise(n + 2) - 0.5) * 3 * left);
      within(ctx, -tw / 2 - 0.5, -th / 2 - 0.5, tw + 1, th + 1, () => word(ctx, o, -cx, -cy));
      ctx.restore();
    }
  });

  // Leans hard and springs upright, then sways a little, over a slanted shadow.
  add("warp-skew", (ctx, o) => {
    const lean = -0.9 * (1 - pop(o.age / 420)) + Math.sin(o.age / 520) * 0.07;
    ctx.save();
    ctx.transform(1, 0, -1.1 - lean, 0.55, 0, o.size * 0.42);
    ctx.globalAlpha *= 0.45;
    word(ctx, o, 0, -o.size * 0.3, tint(o.hue, 45));
    ctx.restore();
    ctx.transform(1, 0, lean, 1, 0, 0);
    solid(ctx, o);
  });

  // A liquid ripple runs down the word.
  add("warp-ripple", (ctx, o) => {
    const amp = o.size * (0.018 + 0.2 * (1 - ease(o.age / 500)));
    const half = o.width / 2 + o.size;
    strips(ctx, o, 26, true, (i, y, t) => {
      const x = Math.sin(o.age / 180 + i * 0.5) * amp;
      within(ctx, -half, y, half * 2, t + 0.6, () => word(ctx, o, x, 0));
    });
  });

  // The word with its reflection broken on water below.
  add("warp-mirror", (ctx, o) => {
    ctx.translate(0, -o.size * 0.25);
    solid(ctx, o);
    const alpha = ctx.globalAlpha;
    const half = o.width / 2 + o.size * 0.4;
    const open = ease(o.age / 420);
    for (let i = 0; i < 10; i += 1) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(-half, o.size * (0.45 + i * 0.075), half * 2, o.size * 0.055);
      ctx.clip();
      ctx.translate(Math.sin(o.age / 240 + i) * o.size * 0.006 * i, o.size * 0.9);
      ctx.scale(1, -open);
      ctx.globalAlpha = alpha * (0.55 - i * 0.05);
      word(ctx, o, 0, 0, tint(o.hue, 75));
      ctx.restore();
    }
  });

  // Sparks spray out from the word and fall.
  add("warp-sparks", (ctx, o) => {
    solid(ctx, o);
    ctx.lineCap = "round";
    ctx.lineWidth = Math.max(1.5, o.size * 0.022);
    const alpha = ctx.globalAlpha;
    for (let i = 0; i < 44; i += 1) {
      const n = o.seed + i * 4;
      const t = loop(o.age, 600 + o.noise(n) * 500, o.noise(n + 1));
      const x0 = (o.noise(n + 2) - 0.5) * o.width;
      const vx = (o.noise(n + 3) - 0.5) * o.size * 1.8;
      const vy = -o.size * (0.5 + o.noise(n + 1) * 0.8);
      const at = (k) => [x0 + vx * k, o.size * 0.35 + vy * k + o.size * 1.6 * k * k];
      ctx.globalAlpha = alpha * (1 - t);
      ctx.strokeStyle = i % 3 ? tint(o.hue, 70) : "#fff4c2";
      ctx.beginPath();
      ctx.moveTo(...at(t));
      ctx.lineTo(...at(Math.max(t - 0.07, 0)));
      ctx.stroke();
    }
  });

  // Snow drifts past and caps the letters.
  add("warp-snow", (ctx, o) => {
    solid(ctx, o);
    const alpha = ctx.globalAlpha;
    const settled = ease(o.age / 1200);
    ctx.fillStyle = "#dff2ff";
    letters(ctx, o.text, (char, i, x, width) => {
      if (char === " ") return;
      ctx.fillStyle = "#cfeaff";
      for (let k = 0; k < 3; k += 1) dot(ctx, (k - 1) * width * 0.25, -o.size * 0.37, o.size * 0.045 * settled * (0.7 + o.noise(i * 3 + k)));
    });
    ctx.fillStyle = "#fff";
    for (let i = 0; i < 60; i += 1) {
      const n = o.seed + i * 3;
      const t = loop(o.age, 2600 + o.noise(n) * 2000, o.noise(n + 1));
      const x = (o.noise(n + 2) - 0.5) * (o.width + o.size) + Math.sin(t * TAU + i) * o.size * 0.12;
      ctx.globalAlpha = alpha * 0.85 * Math.sin(t * Math.PI);
      dot(ctx, x, (t - 0.5) * o.size * 2.2, o.size * (0.008 + 0.018 * o.noise(n + 4)));
    }
  });

  // A burst of tumbling confetti, then a steady fall.
  add("warp-confetti", (ctx, o) => {
    const burst = ease(o.age / 500);
    ctx.save();
    for (let i = 0; i < 64; i += 1) {
      const n = o.seed + i * 5;
      const t = loop(o.age, 2200 + o.noise(n) * 1600, o.noise(n + 1));
      const x = (o.noise(n + 2) - 0.5) * (o.width + o.size * 1.4) * burst;
      const y = (t - 0.5) * o.size * 2.4 * burst;
      ctx.save();
      ctx.translate(x + Math.sin(o.age / 300 + i) * o.size * 0.06, y);
      ctx.rotate(o.age / 220 + i);
      ctx.scale(1, Math.cos(o.age / 130 + i * 2));
      ctx.fillStyle = tint([o.hue, o.hue2, 48, 0][i % 4], i % 4 === 3 ? 100 : 62);
      ctx.fillRect(-o.size * 0.035, -o.size * 0.018, o.size * 0.07, o.size * 0.036);
      ctx.restore();
    }
    ctx.restore();
    const s = 0.7 + 0.3 * pop(o.age / 300);
    ctx.scale(s, s);
    solid(ctx, o);
  });

  // Soft puffs of smoke rise from behind the word.
  add("warp-smoke", (ctx, o) => {
    const alpha = ctx.globalAlpha;
    for (let i = 0; i < 46; i += 1) {
      const n = o.seed + i * 3;
      const t = loop(o.age, 1800 + o.noise(n) * 1400, o.noise(n + 1));
      ctx.fillStyle = i % 3 ? "#cfc8c4" : tint(o.hue, 72);
      ctx.globalAlpha = alpha * 0.2 * Math.sin(t * Math.PI);
      const x = (o.noise(n + 2) - 0.5) * o.width + Math.sin(t * 5 + i) * o.size * 0.15;
      dot(ctx, x, o.size * 0.4 - t * o.size * 1.3, o.size * (0.06 + t * 0.2));
    }
    ctx.globalAlpha = alpha;
    solid(ctx, o);
  });

  // Dots swirl together into the outline of the word, which then fills.
  add("warp-assemble", (ctx, o) => {
    const left = 1 - ease(o.age / 380);
    const alpha = ctx.globalAlpha;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.setLineDash([0, o.size * 0.07]);
    ctx.lineWidth = o.size * 0.045;
    for (let i = 0; i < 5; i += 1) {
      const angle = o.noise(o.seed + i) * TAU + left * 2;
      const far = left * o.size * (0.5 + i * 0.22);
      ctx.strokeStyle = i % 2 ? tint(o.hue, 70) : "#fff";
      ctx.lineDashOffset = i * o.size * 0.014 + o.age / 60;
      ctx.strokeText(o.text, Math.cos(angle) * far, Math.sin(angle) * far);
    }
    ctx.globalAlpha = alpha * ease((o.age - 180) / 240);
    word(ctx, o);
    ctx.globalAlpha = alpha;
    ctx.strokeText(o.text, 0, 0);
  });

  // Upright blinds drop into place one after another.
  add("warp-blinds", (ctx, o) => {
    strips(ctx, o, 14, false, (i, x, t) => {
      const k = ease((o.age - i * 14) / 220);
      const y = -(1 - k) * o.size * 0.9 + Math.sin(o.age / 300 + i * 0.55) * o.size * 0.022;
      ctx.globalAlpha *= k;
      within(ctx, x, -o.size, t + 0.6, o.size * 2, () => word(ctx, o, 0, y, i % 2 ? "#fff" : tint(o.hue2, 88)));
    });
  });

  // Paint runs down from the letters in drips.
  add("warp-melt", (ctx, o) => {
    const color = tint(o.hue, 62);
    ctx.fillStyle = color;
    ctx.strokeStyle = color;
    ctx.lineCap = "round";
    const run = ease(o.age / 1400);
    for (let i = 0; i < 16; i += 1) {
      const n = o.seed + i * 3;
      const x = (o.noise(n) - 0.5) * o.width * 0.94;
      const end = o.size * (0.34 + run * (0.15 + 0.5 * o.noise(n + 1)));
      ctx.lineWidth = o.size * (0.025 + 0.035 * o.noise(n + 2));
      ctx.beginPath();
      ctx.moveTo(x, o.size * 0.25);
      ctx.lineTo(x, end);
      ctx.stroke();
      const t = loop(o.age, 900 + o.noise(n) * 900, o.noise(n + 2));
      if (i % 2) dot(ctx, x, end + t * t * o.size * 0.5, ctx.lineWidth * 0.55 * (1 - t));
    }
    word(ctx, o, 0, o.size * 0.045, color);
    word(ctx, o);
  });

  // Bubbles wobble up around letters that bob as if under water.
  add("warp-bubbles", (ctx, o) => {
    letters(ctx, o.text, (char, i, x) => {
      ctx.rotate(Math.sin(o.age / 500 + i) * 0.07);
      ctx.fillStyle = "#eafcff";
      ctx.fillText(char, x, Math.sin(o.age / 380 + i * 1.3) * o.size * 0.055);
    });
    ctx.strokeStyle = tint(o.hue2, 80);
    ctx.lineWidth = Math.max(1, o.size * 0.012);
    const alpha = ctx.globalAlpha;
    for (let i = 0; i < 30; i += 1) {
      const n = o.seed + i * 3;
      const t = loop(o.age, 1500 + o.noise(n) * 1800, o.noise(n + 1));
      const x = (o.noise(n + 2) - 0.5) * (o.width + o.size * 0.6) + Math.sin(t * 14 + i) * o.size * 0.05;
      ctx.globalAlpha = alpha * 0.8 * Math.sin(t * Math.PI);
      ctx.beginPath();
      ctx.arc(x, o.size * (0.9 - t * 1.8), o.size * (0.02 + 0.055 * o.noise(n + 4) ** 2), 0, TAU);
      ctx.stroke();
    }
  });

  // Rain slants down and splashes off the tops of the letters.
  add("warp-rain", (ctx, o) => {
    ctx.strokeStyle = tint(o.hue2, 78);
    ctx.lineWidth = Math.max(1, o.size * 0.012);
    const alpha = ctx.globalAlpha;
    const drop = 1 - pop(o.age / 340);
    ctx.save();
    ctx.translate(0, -drop * o.size * 0.5);
    solid(ctx, o);
    ctx.restore();
    for (let i = 0; i < 48; i += 1) {
      const n = o.seed + i * 3;
      const t = loop(o.age, 420 + o.noise(n) * 260, o.noise(n + 1));
      const x = (o.noise(n + 2) - 0.5) * (o.width + o.size);
      const y = o.size * (-1.3 + t * 0.92);
      ctx.globalAlpha = alpha * 0.7;
      ctx.beginPath();
      if (t < 0.85 || Math.abs(x) > o.width / 2) {
        ctx.moveTo(x, y);
        ctx.lineTo(x - o.size * 0.035, y - o.size * 0.16);
      } else {
        const r = (t - 0.85) * o.size * 0.7;
        ctx.arc(x, -o.size * 0.39, r, Math.PI * 1.1, Math.PI * 1.9);
      }
      ctx.stroke();
    }
  });

  // Flames of colour lick upward and embers float off.
  add("warp-embers", (ctx, o) => {
    const alpha = ctx.globalAlpha;
    for (let i = 4; i >= 1; i -= 1) {
      ctx.save();
      ctx.globalAlpha = alpha * (0.75 - i * 0.14);
      ctx.transform(1, 0, Math.sin(o.age / 110 + i * 1.7) * 0.05 * i, 1 + i * 0.07, 0, -i * o.size * 0.03);
      word(ctx, o, 0, -i * o.size * 0.025, `hsl(${48 - i * 11} 100% 55%)`);
      ctx.restore();
    }
    word(ctx, o, 0, 0, "#fff6e0");
    for (let i = 0; i < 40; i += 1) {
      const n = o.seed + i * 3;
      const t = loop(o.age, 900 + o.noise(n) * 900, o.noise(n + 1));
      const x = (o.noise(n + 2) - 0.5) * o.width + Math.sin(t * 9 + i) * o.size * 0.12;
      ctx.globalAlpha = alpha * (1 - t);
      ctx.fillStyle = `hsl(${20 + o.noise(n) * 35} 100% 62%)`;
      const r = o.size * 0.03 * (1 - t * 0.6);
      ctx.fillRect(x, -o.size * (0.2 + t), r, r);
    }
  });

  // Little lights circle the word, passing behind and in front.
  add("warp-orbit", (ctx, o) => {
    const alpha = ctx.globalAlpha;
    const rx = o.width / 2 + o.size * 0.3;
    const lights = (front) => {
      for (let i = 0; i < 48; i += 1) {
        const a = o.age / 700 + (i % 16) * 0.09 + Math.floor(i / 16) * (TAU / 3);
        if (Math.sin(a) > 0 !== front) continue;
        const tail = 1 - (i % 16) / 18;
        const tilt = (Math.floor(i / 16) - 1) * 0.16;
        const x = Math.cos(a) * rx;
        ctx.globalAlpha = alpha * (1 - tail * 0.7);
        ctx.fillStyle = tint(Math.floor(i / 16) % 2 ? o.hue2 : o.hue, 72);
        dot(ctx, x, Math.sin(a) * o.size * 0.45 + x * tilt * 0.6, o.size * 0.035 * (1.1 - tail * 0.7));
      }
      ctx.globalAlpha = alpha;
    };
    lights(false);
    const s = 1.35 - 0.35 * ease(o.age / 350);
    ctx.save();
    ctx.scale(s, s);
    solid(ctx, o);
    ctx.restore();
    lights(true);
  });

  // The top and bottom halves shear apart along a bright cut and close again.
  add("warp-cut", (ctx, o) => {
    const beat = Math.max(Math.sin(o.age / 450), 0) ** 6;
    const shift = o.size * (0.7 * (1 - ease(o.age / 380)) + 0.07 * beat);
    const half = o.width / 2 + o.size;
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.translate(side * shift, side * shift * -0.12);
      ctx.beginPath();
      ctx.moveTo(-half, o.size * 0.12);
      ctx.lineTo(half, -o.size * 0.12);
      ctx.lineTo(half, side * o.size);
      ctx.lineTo(-half, side * o.size);
      ctx.closePath();
      ctx.clip();
      word(ctx, o);
      ctx.restore();
    }
    ctx.strokeStyle = tint(o.hue, 68);
    ctx.lineWidth = o.size * 0.025;
    ctx.beginPath();
    const reach = (o.width / 2 + o.size * 0.3) * ease(o.age / 260);
    const slope = (o.size * 0.12) / half;
    ctx.moveTo(-reach, reach * slope);
    ctx.lineTo(reach, -reach * slope);
    ctx.globalAlpha *= 0.35 + 0.65 * Math.max(beat, 1 - ease(o.age / 600));
    ctx.stroke();
  });

  // Letters twist round on their own axes like turning signs.
  add("warp-twist", (ctx, o) => {
    letters(ctx, o.text, (char, i, x) => {
      const spin = (1 - ease((o.age - i * 25) / 300)) * Math.PI * 1.5 + Math.sin(o.age / 600 - i * 0.6) * 0.45;
      const c = Math.cos(spin);
      ctx.transform(Math.sign(c || 1) * Math.max(Math.abs(c), 0.08), Math.sin(spin) * 0.18, 0, 1, 0, 0);
      ctx.fillStyle = tint(o.hue, 40);
      ctx.fillText(char, x + Math.sin(spin) * o.size * 0.09, 0);
      ctx.fillStyle = c < 0 ? tint(o.hue2, 75) : "#fff";
      ctx.fillText(char, x, 0);
    });
  });

  // The word lands and throws out rings and flying chips.
  add("warp-shockwave", (ctx, o) => {
    const alpha = ctx.globalAlpha;
    for (let i = 0; i < 3; i += 1) {
      const t = loop(o.age, 1500, i / 3);
      const grow = ease(t);
      ctx.globalAlpha = alpha * 0.65 * (1 - t) * clamp(o.age / 200);
      ctx.strokeStyle = tint(i % 2 ? o.hue2 : o.hue, 70);
      ctx.lineWidth = o.size * 0.05 * (1 - t) + 1;
      ctx.beginPath();
      ctx.ellipse(0, 0, o.width * 0.4 + grow * o.size, o.size * (0.3 + grow * 0.8), 0, 0, TAU);
      ctx.stroke();
      for (let k = 0; k < 10; k += 1) {
        const a = (k + o.noise(o.seed + k + i * 10)) * (TAU / 10);
        ctx.fillStyle = "#fff";
        dot(ctx, Math.cos(a) * (o.width * 0.45 + grow * o.size * 1.1), Math.sin(a) * o.size * (0.4 + grow), o.size * 0.018);
      }
    }
    ctx.globalAlpha = alpha;
    const s = 1 + 0.8 * (1 - ease(o.age / 260));
    ctx.scale(s, s);
    solid(ctx, o);
  });

  // Fireworks bloom one after another behind the word.
  add("warp-fireworks", (ctx, o) => {
    const alpha = ctx.globalAlpha;
    for (let b = 0; b < 3; b += 1) {
      const clock = o.age / 1400 + b / 3;
      const t = clock % 1;
      const n = o.seed + b * 31 + (Math.floor(clock) % 50) * 7;
      const cx = (o.noise(n) - 0.5) * o.width;
      const cy = (o.noise(n + 1) - 0.6) * o.size * 0.9;
      ctx.fillStyle = tint([o.hue, o.hue2, 45][b], 68);
      ctx.globalAlpha = alpha * (1 - t);
      for (let i = 0; i < 26; i += 1) {
        const a = (i / 26) * TAU;
        const r = ease(t) * o.size * (i % 2 ? 0.85 : 0.55);
        dot(ctx, cx + Math.cos(a) * r, cy + Math.sin(a) * r + t * t * o.size * 0.35, o.size * 0.025 * (1 - t * 0.5));
      }
    }
    ctx.globalAlpha = alpha;
    ctx.lineJoin = "round";
    ctx.lineWidth = o.size * 0.08;
    ctx.strokeStyle = "rgba(0,0,0,0.75)";
    ctx.strokeText(o.text, 0, 0);
    word(ctx, o);
  });

  // A tape-warp: bands jump sideways in bursts, over scan lines of colour.
  add("warp-tracking", (ctx, o) => {
    const tick = Math.floor(o.age / 90);
    const settle = 1 - ease(o.age / 400);
    const half = o.width / 2 + o.size;
    const roll = loop(o.age, 1700, 0);
    strips(ctx, o, 16, true, (i, y, t) => {
      const near = Math.max(1 - Math.abs(i / 16 - roll) * 7, 0);
      const x = (o.noise(o.seed + i + (tick % 97) * 17) - 0.5) * o.size * (0.5 * settle + 0.16 * near);
      within(ctx, -half, y, half * 2, t * 0.86, () => {
        if (near || settle > 0.02) word(ctx, o, x * 1.8 + o.size * 0.03, 0, tint(o.hue, 60));
        word(ctx, o, x, 0);
      });
    });
  });
})();
