// Depth effects for Kinetic Stage: strokes, shadows and mock 3D.
(() => {
  const { add, clamp, ease, pop, letters } = window.VinylFx;
  const TAU = Math.PI * 2;
  const hsl = (h, s, l, a = 1) => `hsla(${h}, ${s}%, ${l}%, ${a})`;
  const INK = "#14100e";
  const PAPER = "#f8f5f0";

  function stroke(ctx, text, width, color, x = 0, y = 0) {
    ctx.lineJoin = "round";
    ctx.lineWidth = width;
    ctx.strokeStyle = color;
    ctx.strokeText(text, x, y);
  }
  function fill(ctx, text, color, x = 0, y = 0) {
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
  }

  // Fat outlines one inside another, rippling outwards.
  add("depth-rings", (ctx, { text, size, age, hue, hue2 }) => {
    const out = ease(age / 340);
    for (let i = 4; i >= 1; i -= 1) {
      const breathe = 1 + 0.12 * Math.sin(age / 260 - i);
      const color = i % 2 ? hsl(i > 2 ? hue2 : hue, 90, 58) : INK;
      stroke(ctx, text, size * 0.075 * i * out * breathe, color);
    }
    fill(ctx, text, PAPER);
  });

  // A dashed outline marching round a solid word.
  add("depth-march", (ctx, { text, size, age, hue }) => {
    stroke(ctx, text, size * 0.14, INK);
    ctx.setLineDash([size * 0.11, size * 0.09]);
    ctx.lineDashOffset = -((age * size * 0.0002) % (size * 0.2));
    stroke(ctx, text, size * 0.085, hsl(hue, 95, 66));
    ctx.setLineDash([]);
    fill(ctx, text, PAPER);
  });

  // Two colours of stitching chasing each other round hollow letters.
  add("depth-chase", (ctx, { text, size, age, hue, hue2 }) => {
    fill(ctx, text, "rgba(10,8,8,0.82)");
    stroke(ctx, text, size * 0.05, "rgba(255,255,255,0.9)");
    const dash = size * 0.16;
    ctx.setLineDash([dash, dash * 3]);
    for (const [color, start] of [[hsl(hue, 100, 62), 0], [hsl(hue2, 100, 66), dash * 2]]) {
      ctx.lineDashOffset = start - ((age * size * 0.00035) % (dash * 4));
      stroke(ctx, text, size * 0.055, color);
    }
  });

  // A long flat shadow running to the lower right.
  add("depth-longshadow", (ctx, { text, size, age, hue }) => {
    const steps = 36;
    const reach = size * 0.62 * ease(age / 380);
    for (let i = steps; i >= 1; i -= 1) {
      const d = (reach * i) / steps;
      fill(ctx, text, hsl(hue, 65, 34 - (18 * i) / steps), d, d);
    }
    fill(ctx, text, PAPER);
  });

  // The shadow swings slowly, as under a moving lamp.
  add("depth-sundial", (ctx, { text, size, age, hue, hue2 }) => {
    const angle = Math.PI / 2 + Math.sin(age / 900) * 0.95;
    const reach = size * 0.45 * ease(age / 360);
    for (let i = 24; i >= 1; i -= 1) {
      const d = (reach * i) / 24;
      fill(ctx, text, hsl(hue2, 70, 16 + i), Math.cos(angle) * d, Math.sin(angle) * d);
    }
    stroke(ctx, text, size * 0.035, INK);
    fill(ctx, text, hsl(hue, 100, 90));
  });

  // Blocks seen at a slant, with a top, a side and a face.
  add("depth-iso", (ctx, { text, size, age, hue }) => {
    ctx.transform(1, -0.14, 0.14, 1, 0, 0);
    const deep = size * 0.2 * pop(age / 360);
    for (let i = 16; i >= 1; i -= 1) {
      const d = (deep * i) / 16;
      fill(ctx, text, hsl(hue, 75, 28), d, d * 0.6);
      fill(ctx, text, hsl(hue, 80, 46), -d * 0.15, d);
    }
    stroke(ctx, text, size * 0.025, INK);
    fill(ctx, text, PAPER);
  });

  // Raised out of a coloured surface: light above, dark below.
  add("depth-emboss", (ctx, { text, width, size, age, hue }) => {
    const rise = size * 0.035 * ease(age / 400);
    ctx.fillStyle = hsl(hue, 42, 40, 0.95);
    ctx.fillRect(-width / 2 - size * 0.3, -size * 0.66, width + size * 0.6, size * 1.32);
    for (let i = 3; i >= 1; i -= 1) {
      fill(ctx, text, "rgba(0,0,0,0.3)", rise * i, rise * i);
      fill(ctx, text, "rgba(255,255,255,0.45)", (-rise * i) / 1.5, (-rise * i) / 1.5);
    }
    fill(ctx, text, hsl(hue, 45, 72));
    stroke(ctx, text, size * 0.012, hsl(hue, 60, 92));
  });

  // Pressed into a sheet of paper, the ink sinking into the hollow.
  add("depth-letterpress", (ctx, { text, width, size, age, hue }) => {
    const press = ease(age / 300);
    ctx.rotate(-0.025);
    ctx.fillStyle = "#e9e1d3";
    ctx.fillRect(-width / 2 - size * 0.32, -size * 0.68, width + size * 0.64, size * 1.36);
    ctx.strokeStyle = hsl(hue, 55, 42);
    ctx.lineWidth = Math.max(1.5, size * 0.018);
    ctx.strokeRect(-width / 2 - size * 0.24, -size * 0.6, width + size * 0.48, size * 1.2);
    const d = size * 0.028 * press;
    fill(ctx, text, "#fff", d, d);
    fill(ctx, text, "#5a4a40", -d * 0.6, -d * 0.6);
    fill(ctx, text, hsl(hue, 60, 24));
  });

  // Sides running back to a vanishing point that drifts from side to side.
  add("depth-vanish", (ctx, { text, size, age, hue, hue2 }) => {
    const vx = Math.sin(age / 1100) * size * 1.6;
    const vy = size * 2.4;
    const deep = 0.22 * ease(age / 380);
    for (let i = 22; i >= 1; i -= 1) {
      const t = (deep * i) / 22;
      ctx.save();
      ctx.translate(vx * t, vy * t);
      ctx.scale(1 - t, 1 - t);
      fill(ctx, text, hsl(i > 18 ? hue2 : hue, 80, 52 - i));
      ctx.restore();
    }
    stroke(ctx, text, size * 0.03, INK);
    fill(ctx, text, PAPER);
  });

  // Standing on a glossy floor that shows it upside down, gently rippling.
  add("depth-mirror", (ctx, { text, width, size, age, hue }) => {
    const sheen = ctx.createLinearGradient(0, -size * 0.4, 0, size * 0.4);
    sheen.addColorStop(0, hsl(hue, 90, 70, 0));
    sheen.addColorStop(1, hsl(hue, 90, 70, 0.6));
    ctx.save();
    ctx.translate(Math.sin(age / 420) * size * 0.015, size * 0.76);
    ctx.scale(1, -0.82);
    fill(ctx, text, sheen);
    ctx.restore();
    ctx.fillStyle = hsl(hue, 90, 80, 0.65);
    const floor = (width / 2 + size * 0.25) * ease(age / 350);
    ctx.fillRect(-floor, size * 0.4, floor * 2, Math.max(1.5, size * 0.014));
    fill(ctx, text, PAPER);
  });

  // A comic-book burst with halftone dots and a heavy inked word.
  add("depth-comic", (ctx, { text, width, size, age, seed, hue, hue2 }) => {
    const grow = pop(age / 300);
    ctx.rotate(-0.06);
    ctx.beginPath();
    for (let i = 0; i < 28; i += 1) {
      const a = (i / 28) * TAU;
      const r = (i % 2 ? 0.82 : 1.02 + window.VinylFx.noise(seed + i) * 0.16) * grow;
      const x = Math.cos(a) * (width / 2 + size * 0.45) * r;
      const y = Math.sin(a) * size * 1.02 * r;
      if (i) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
    }
    ctx.closePath();
    ctx.fillStyle = hsl(hue2, 90, 60);
    ctx.fill();
    ctx.lineWidth = size * 0.04;
    ctx.strokeStyle = INK;
    ctx.stroke();
    ctx.fillStyle = "rgba(255,255,255,0.45)";
    ctx.beginPath();
    for (let i = 0; i < 90; i += 1) {
      const col = i % 15;
      const row = Math.floor(i / 15);
      const x = (col - 7 + (row % 2) * 0.5) * (width / 2 + size * 0.2) / 10;
      const y = (row - 2.5) * size * 0.2;
      const r = size * 0.012 * (1 + row * 0.45) * clamp(grow);
      ctx.moveTo(x + r, y);
      ctx.arc(x, y, r, 0, TAU);
    }
    ctx.fill();
    fill(ctx, text, INK, size * 0.07, size * 0.07);
    stroke(ctx, text, size * 0.15, INK);
    fill(ctx, text, hsl(hue, 100, 68));
    stroke(ctx, text, size * 0.018, "#fff");
  });

  // A die-cut sticker slapped on, then rocking slightly.
  add("depth-sticker", (ctx, { text, size, age, seed, hue, hue2 }) => {
    const down = ease(age / 260);
    ctx.rotate((window.VinylFx.noise(seed) - 0.5) * 0.14 + Math.sin(age / 700) * 0.018);
    ctx.scale(1.18 - 0.18 * down, 1.18 - 0.18 * down);
    const lift = size * (0.05 + 0.1 * (1 - down));
    stroke(ctx, text, size * 0.26, "rgba(0,0,0,0.4)", lift, lift);
    stroke(ctx, text, size * 0.25, "#fff");
    const paint = ctx.createLinearGradient(0, -size * 0.4, 0, size * 0.4);
    paint.addColorStop(0, hsl(hue, 90, 60));
    paint.addColorStop(1, hsl(hue2, 90, 46));
    stroke(ctx, text, size * 0.045, INK);
    fill(ctx, text, paint);
  });

  // Red and cyan layers spread in depth, as for 3D spectacles.
  add("depth-anaglyph", (ctx, { text, size, age }) => {
    const spread = size * (0.035 + 0.018 * Math.sin(age / 520) + 0.1 * (1 - ease(age / 320)));
    ctx.globalCompositeOperation = "lighter";
    for (let i = 3; i >= 1; i -= 1) {
      ctx.save();
      ctx.scale(1 + i * 0.015, 1 + i * 0.015);
      fill(ctx, text, `rgba(255,30,60,${0.55 / i})`, -spread * i, 0);
      fill(ctx, text, `rgba(0,220,255,${0.55 / i})`, spread * i, 0);
      ctx.restore();
    }
    ctx.globalCompositeOperation = "source-over";
    stroke(ctx, text, size * 0.03, INK);
    fill(ctx, text, PAPER);
  });

  // Floating above the ground, its soft oval shadow shrinking as it rises.
  add("depth-float", (ctx, { text, width, size, age, hue }) => {
    const bob = Math.sin(age / 480);
    ctx.save();
    ctx.translate(0, size * 0.78);
    ctx.scale((width / 2) * (1 + bob * 0.08), size * 0.11);
    for (let i = 4; i >= 1; i -= 1) {
      ctx.fillStyle = "rgba(0,0,0,0.2)";
      ctx.beginPath();
      ctx.arc(0, 0, 0.55 + i * 0.13, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
    ctx.translate(0, (bob * 0.07 - 0.04) * size);
    for (let i = 6; i >= 1; i -= 1) fill(ctx, text, hsl(hue, 70, 46), 0, i * size * 0.012);
    fill(ctx, text, PAPER);
  });

  // The shadow lies back on the floor, leaning as the light moves.
  add("depth-cast", (ctx, { text, size, age, hue }) => {
    const lean = 0.7 * Math.sin(age / 1000) + 0.5;
    const long = 0.75 * ease(age / 400);
    ctx.save();
    ctx.translate(0, size * 0.37);
    ctx.transform(1, 0, lean, long, 0, 0);
    fill(ctx, text, "rgba(0,0,0,0.55)", 0, -size * 0.37);
    ctx.restore();
    stroke(ctx, text, size * 0.05, hsl(hue, 80, 35));
    fill(ctx, text, hsl(hue, 100, 92));
  });

  // Thick letters turning a little on their own axes, one after the next.
  add("depth-turn", (ctx, { text, size, age, hue }) => {
    letters(ctx, text, (char, i, x) => {
      const angle = Math.sin(age / 430 - i * 0.55) * 0.65 + (1 - ease((age - i * 18) / 260)) * 0.9;
      const face = Math.cos(angle);
      const side = Math.sin(angle) * size * 0.13;
      for (let d = 8; d >= 1; d -= 1) {
        ctx.save();
        ctx.translate((side * d) / 8, 0);
        ctx.scale(face, 1);
        fill(ctx, char, hsl(hue, 75, 34 + (8 - d) * 2), x, 0);
        ctx.restore();
      }
      ctx.scale(face, 1);
      fill(ctx, char, PAPER, x, 0);
    });
  });

  // Old shop-sign lettering: outline, gap, outline and a bright inline.
  add("depth-inline", (ctx, { text, size, age, hue, hue2 }) => {
    const drop = size * 0.09 * ease(age / 320);
    stroke(ctx, text, size * 0.17, INK, drop, drop);
    stroke(ctx, text, size * 0.17, hsl(hue, 85, 55));
    stroke(ctx, text, size * 0.11, PAPER);
    stroke(ctx, text, size * 0.055, INK);
    fill(ctx, text, hsl(hue2, 85, 56));
    ctx.setLineDash([size * 0.5, size * 0.2]);
    ctx.lineDashOffset = -((age * size * 0.00025) % (size * 0.7));
    stroke(ctx, text, size * 0.012, "#fff");
  });

  // A draughtsman's drawing with guide lines and measurements.
  add("depth-blueprint", (ctx, { text, width, size, age }) => {
    const draw = ease(age / 420);
    const half = width / 2 + size * 0.35;
    ctx.fillStyle = "rgba(14,52,110,0.92)";
    ctx.fillRect(-half, -size * 0.8, half * 2, size * 1.6);
    ctx.strokeStyle = "rgba(170,215,255,0.6)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (const y of [-0.37, 0.37, 0.6]) {
      ctx.moveTo(-half * draw, y * size);
      ctx.lineTo(half * draw, y * size);
    }
    for (const x of [-width / 2, width / 2]) {
      ctx.moveTo(x, -size * 0.7 * draw);
      ctx.lineTo(x, size * 0.7 * draw);
      ctx.moveTo(x - size * 0.06, size * 0.66);
      ctx.lineTo(x + size * 0.06, size * 0.54);
    }
    ctx.stroke();
    fill(ctx, text, "rgba(200,230,255,0.3)");
    stroke(ctx, text, Math.max(1.5, size * 0.022), "#eaf6ff");
    ctx.setLineDash([4, 4]);
    ctx.lineDashOffset = -((age / 60) % 8);
    stroke(ctx, text, 1, "#aad7ff", size * 0.07, -size * 0.07);
  });

  // Pencilled over and over by an unsteady hand.
  add("depth-sketch", (ctx, { text, size, age, seed, hue }) => {
    const tick = Math.floor((age % 100000) / 120) % 8;
    const n = window.VinylFx.noise;
    fill(ctx, text, hsl(hue, 85, 45), size * 0.06, size * 0.05);
    fill(ctx, text, PAPER);
    for (let i = 0; i < 3; i += 1) {
      const k = seed + tick * 7 + i * 31;
      ctx.save();
      ctx.rotate((n(k) - 0.5) * 0.025);
      ctx.setLineDash([size * (0.5 + n(k + 1)), size * 0.08]);
      ctx.lineDashOffset = n(k + 2) * size;
      stroke(ctx, text, Math.max(1, size * 0.011), INK,
        (n(k + 3) - 0.5) * size * 0.05, (n(k + 4) - 0.5) * size * 0.05);
      ctx.restore();
    }
  });

  // Polished bevelled metal with a glint passing over it.
  add("depth-bevel", (ctx, { text, width, size, age, hue }) => {
    for (let i = 7; i >= 1; i -= 1) fill(ctx, text, hsl(hue, 30, 12 + i * 2), i * size * 0.009, i * size * 0.012);
    const metal = ctx.createLinearGradient(0, -size * 0.4, 0, size * 0.4);
    for (const [at, light] of [[0, 92], [0.46, 66], [0.5, 32], [0.75, 58], [1, 86]]) {
      metal.addColorStop(at, hsl(hue, 45, light));
    }
    stroke(ctx, text, size * 0.055, "#fff", -size * 0.008, -size * 0.008);
    stroke(ctx, text, size * 0.035, hsl(hue, 50, 25), size * 0.008, size * 0.008);
    fill(ctx, text, metal);
    const t = (age % 2200) / 700;
    if (t < 1) {
      const x = (t - 0.5) * (width + size);
      const glint = ctx.createLinearGradient(x - size * 0.25, -size * 0.2, x + size * 0.25, size * 0.2);
      glint.addColorStop(0, "rgba(255,255,255,0)");
      glint.addColorStop(0.5, "rgba(255,255,255,0.9)");
      glint.addColorStop(1, "rgba(255,255,255,0)");
      fill(ctx, text, glint);
    }
  });

  // The outline draws itself, then the colour fills in behind a layered edge.
  add("depth-trace", (ctx, { text, size, age, hue, hue2 }) => {
    const drawn = ease(age / 420);
    const full = ease((age - 180) / 300);
    ctx.save();
    ctx.globalAlpha *= 0.35 + 0.65 * full;
    for (let i = 3; i >= 1; i -= 1) {
      stroke(ctx, text, Math.max(1, size * 0.014), hsl(i % 2 ? hue : hue2, 95, 64),
        i * size * 0.045 * full, -i * size * 0.045 * full);
    }
    fill(ctx, text, PAPER);
    ctx.restore();
    ctx.setLineDash([size * 3 * drawn + 0.1, size * 3 * (1 - drawn)]);
    stroke(ctx, text, size * 0.03, hsl(hue, 100, 68));
  });

  // A departure board: each letter on its own flap, rattling through the
  // alphabet until it lands, left to right.
  window.VinylFx.add("depth-splitflap", (ctx, o) => {
    const { clamp, letters, noise } = window.VinylFx;
    const glyphs = [...o.text].length;
    const step = Math.min(90, 520 / glyphs);
    letters(ctx, o.text, (char, i, x, width) => {
      if (!char.trim()) return;
      const left = 220 + i * step - o.age; // ms until this flap stops
      const tick = Math.floor(o.age / 55);
      const shown = left > 0 ? "ABCDEFGHIJKLMNOPQRSTUVWXYZ"[Math.floor(noise(o.seed + i * 31 + tick) * 26)] : char;
      const high = o.size * 1.16;
      ctx.fillStyle = "#17151a";
      ctx.fillRect(x + width * 0.03, -high / 2, width * 0.94, high);
      // The top half falls with each change, and once more as it lands.
      const fall = left > 0 ? (o.age % 55) / 55 : clamp(-left / 110);
      ctx.save();
      ctx.scale(1, 0.25 + 0.75 * fall);
      ctx.textAlign = "center";
      ctx.fillStyle = left > 0 ? `hsl(${o.hue} 80% 72%)` : "#fff";
      // Only Latin capitals can rattle; other scripts keep their own letter.
      ctx.fillText(/[A-Z]/.test(char) ? shown : char, x + width / 2, 0, width * 0.92);
      ctx.restore();
      ctx.fillStyle = "rgba(0,0,0,0.55)";
      ctx.fillRect(x + width * 0.03, -o.size * 0.012, width * 0.94, o.size * 0.024);
    });
  });
})();
