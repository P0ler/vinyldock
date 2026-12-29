// Text effects built on moving each letter: falls, springs, spins, gathers.
// Every one settles into a readable word within about 400 ms.
(() => {
  const { add, clamp, ease, pop, letters } = window.VinylFx;
  const TAU = Math.PI * 2;

  // 0 to 1 for letter `i`, each starting a little after the one before. The
  // stagger shrinks for long words so the last letter is never late.
  const arrive = (o, i, n, ms = 260) => clamp((o.age - i * Math.min(40, 140 / n)) / ms);
  const count = (o) => [...o.text].length;
  // A small repeatable number in -1..1 for each letter.
  const jitter = (o, i, salt = 0) => o.noise(o.seed + i * 7 + salt) * 2 - 1;
  // Rises from 0 to 1 and back once per `period`, for the first `span` of it.
  const beat = (age, period, span, delay = 0) => {
    const t = (((age - delay) % period) + period) % period;
    return age > delay && t < span ? Math.sin((t / span) * Math.PI) : 0;
  };

  function fade(ctx, amount) {
    ctx.globalAlpha *= clamp(amount);
  }

  // A letter with a hard shadow, so it reads over any cover.
  function glyph(ctx, o, char, x, color = "#fff") {
    ctx.fillStyle = "rgba(0,0,0,0.55)";
    ctx.fillText(char, x + o.size * 0.035, o.size * 0.045);
    ctx.fillStyle = color;
    ctx.fillText(char, x, 0);
  }
  const each = (ctx, o, move) => letters(ctx, o.text, move);

  // Dropped in, bouncing off the line, then hopping one after another.
  add("motion-bounce", (ctx, o) => {
    const n = count(o);
    each(ctx, o, (char, i, x) => {
      const t = arrive(o, i, n, 340);
      const bounce = Math.abs(Math.cos(t * Math.PI * 2.5)) * (1 - t) ** 1.6;
      const hop = beat(o.age, 1800, 300, 600 + i * 80);
      fade(ctx, t * 5);
      ctx.translate(0, -(bounce * o.size * 0.9 + hop * o.size * 0.18));
      glyph(ctx, o, char, x);
    });
  });

  // Each letter circles into its place while a moon goes round the word.
  add("motion-orbit", (ctx, o) => {
    const n = count(o);
    const moon = (front) => {
      for (let i = 0; i < 9; i += 1) {
        const a = o.age / 520 - i * 0.13;
        if (Math.sin(a) > 0 !== front) continue;
        ctx.save();
        fade(ctx, 1 - i / 9);
        ctx.fillStyle = `hsl(${o.hue} 95% 70%)`;
        ctx.beginPath();
        ctx.arc(Math.cos(a) * (o.width / 2 + o.size * 0.3), Math.sin(a) * o.size * 0.55, o.size * 0.06 * (1 - i / 12), 0, TAU);
        ctx.fill();
        ctx.restore();
      }
    };
    moon(false);
    each(ctx, o, (char, i, x) => {
      const t = arrive(o, i, n, 320);
      const radius = (1 - ease(t)) * o.size * 0.8;
      const a = o.age / 480 + i * 0.9;
      const turn = (1 - ease(t)) * 4 + i * 0.9;
      fade(ctx, t * 3);
      ctx.translate(Math.cos(turn) * radius + Math.cos(a) * o.size * 0.018, Math.sin(turn) * radius + Math.sin(a) * o.size * 0.035);
      glyph(ctx, o, char, x);
    });
    moon(true);
  });

  // Letters spin upright like pinwheels, and now and then spin again.
  add("motion-pinwheel", (ctx, o) => {
    const n = count(o);
    each(ctx, o, (char, i, x) => {
      const t = arrive(o, i, n, 320);
      const spin = (((o.age - 900 - i * 110) % 2600) + 2600) % 2600;
      const again = o.age > 900 + i * 110 && spin < 450 ? ease(spin / 450) : 0;
      fade(ctx, t * 3);
      ctx.rotate(((1 - ease(t)) * (i % 2 ? 1 : -1) + again) * TAU);
      ctx.scale(0.3 + 0.7 * pop(t), 0.3 + 0.7 * pop(t));
      glyph(ctx, o, char, x, i % 2 ? `hsl(${o.hue} 95% 80%)` : "#fff");
    });
  });

  // Flat on their sides, then stood up one by one like dominoes run backwards.
  add("motion-domino", (ctx, o) => {
    const n = count(o);
    ctx.save();
    ctx.fillStyle = `hsl(${o.hue} 80% 60%)`;
    ctx.fillRect(-o.width / 2, o.size * 0.46, o.width * ease(o.age / 300), o.size * 0.045);
    ctx.restore();
    each(ctx, o, (char, i, x, width) => {
      const t = arrive(o, i, n, 260);
      const nudge = beat(o.age, 2400, 260, 800 + i * 90);
      ctx.translate(width / 2, o.size * 0.4);
      ctx.rotate(-(1 - pop(t)) * 1.45 + nudge * 0.22);
      ctx.translate(-width / 2, -o.size * 0.4);
      fade(ctx, t * 4);
      glyph(ctx, o, char, x);
    });
  });

  // Typed out key by key, with a caret that keeps blinking.
  add("motion-typewriter", (ctx, o) => {
    const n = count(o);
    const step = Math.min(65, 330 / n);
    const typed = Math.min(n, Math.floor(o.age / step) + 1);
    let caret = -o.width / 2;
    each(ctx, o, (char, i, x) => {
      if (i >= typed) return;
      if (i === typed - 1) caret = ctx.measureText([...o.text].slice(0, typed).join("")).width - o.width / 2;
      const strike = 1 - clamp((o.age - i * step) / 110);
      ctx.translate(0, strike * o.size * 0.07);
      ctx.scale(1 + strike * 0.14, 1 + strike * 0.14);
      glyph(ctx, o, char, x);
    });
    if (o.age < n * step || Math.floor(o.age / 420) % 2 === 0) {
      ctx.fillStyle = `hsl(${o.hue} 95% 68%)`;
      ctx.fillRect(caret + o.size * 0.06, -o.size * 0.42, o.size * 0.09, o.size * 0.82);
    }
  });

  // Heavy letters fall, land with a squash and throw up a little dust.
  add("motion-gravity", (ctx, o) => {
    const n = count(o);
    each(ctx, o, (char, i, x, width) => {
      const t = arrive(o, i, n, 230);
      const since = o.age - i * Math.min(40, 140 / n) - 230;
      const squash = since > 0 && since < 220 ? Math.sin((since / 220) * Math.PI) * (1 - since / 220) : 0;
      if (since > 0 && since < 420) {
        ctx.save();
        fade(ctx, 0.6 * (1 - since / 420));
        ctx.fillStyle = `hsl(${o.hue} 50% 85%)`;
        for (const side of [-1, 1]) {
          ctx.beginPath();
          ctx.arc(side * (width * 0.4 + since * o.size * 0.0008), o.size * (0.42 - since * 0.0002), o.size * 0.035, 0, TAU);
          ctx.fill();
        }
        ctx.restore();
      }
      fade(ctx, t * 4);
      ctx.translate(0, -(1 - t * t) * o.h * 0.3 + o.size * 0.4);
      ctx.rotate(jitter(o, i) * (0.04 + (1 - t) * 0.5));
      ctx.scale(1 + squash * 0.45, 1 - squash * 0.4);
      ctx.translate(0, -o.size * 0.4);
      glyph(ctx, o, char, x);
    });
  });

  // Sprung up from the baseline, wobbling tall and short until still.
  add("motion-spring", (ctx, o) => {
    const n = count(o);
    each(ctx, o, (char, i, x) => {
      const late = Math.max(o.age - i * Math.min(40, 140 / n), 0);
      const swing = Math.exp(-late / 130) * Math.cos(late / 48);
      const breathe = beat(o.age, 2000, 420, 900 + i * 70);
      const tall = 1 - swing + breathe * 0.22;
      fade(ctx, late / 80);
      ctx.translate(0, o.size * 0.4);
      ctx.scale(1 / Math.sqrt(Math.max(tall, 0.45)), Math.max(tall, 0.05));
      ctx.translate(0, -o.size * 0.4);
      glyph(ctx, o, char, x);
    });
  });

  // Scattered about the stage, tumbling, then pulled together.
  add("motion-gather", (ctx, o) => {
    each(ctx, o, (char, i, x) => {
      const away = 1 - ease(o.age / 390);
      const drift = Math.sin(o.age / 700 + i * 2.1);
      fade(ctx, 0.25 + o.age / 260);
      ctx.translate(jitter(o, i, 1) * o.w * 0.22 * away, jitter(o, i, 2) * o.h * 0.22 * away + drift * o.size * 0.025);
      ctx.rotate(jitter(o, i, 3) * 2.6 * away + drift * 0.03);
      ctx.scale(1 + away * jitter(o, i, 4) * 0.5, 1 + away * jitter(o, i, 4) * 0.5);
      glyph(ctx, o, char, x);
    });
  });

  // Letters hung on strings from a rail, swinging to rest.
  add("motion-pendulum", (ctx, o) => {
    const rail = -o.size * 1.05;
    ctx.save();
    fade(ctx, 0.7);
    ctx.fillStyle = `hsl(${o.hue} 70% 70%)`;
    ctx.fillRect(-o.width / 2, rail, o.width * ease(o.age / 250), o.size * 0.035);
    ctx.restore();
    each(ctx, o, (char, i, x) => {
      const sway = Math.sin(o.age / 190 + i * 0.6) * (0.3 * Math.exp(-o.age / 420) + 0.045);
      fade(ctx, o.age / 140);
      ctx.translate(0, rail);
      ctx.rotate(sway);
      ctx.translate(0, -rail);
      ctx.strokeStyle = "rgba(255,255,255,0.5)";
      ctx.lineWidth = Math.max(1, o.size * 0.012);
      ctx.beginPath();
      ctx.moveTo(0, rail);
      ctx.lineTo(0, -o.size * 0.38);
      ctx.stroke();
      glyph(ctx, o, char, x);
    });
  });

  // Tiles turning over from their coloured backs to their white faces.
  add("motion-flip", (ctx, o) => {
    const n = count(o);
    each(ctx, o, (char, i, x) => {
      const t = arrive(o, i, n, 280);
      const later = (((o.age - 1200 - i * 90) % 2800) + 2800) % 2800;
      const turn = o.age > 1200 + i * 90 && later < 420 ? Math.cos((later / 420) * TAU) : Math.cos((1 - ease(t)) * Math.PI);
      fade(ctx, t * 5);
      ctx.scale(Math.max(Math.abs(turn), 0.05), 1 + (1 - Math.abs(turn)) * 0.12);
      glyph(ctx, o, char, x, turn < 0 ? `hsl(${o.hue2} 85% 65%)` : "#fff");
    });
  });

  // Wobbling like set jelly, the shake passing along the word.
  add("motion-jelly", (ctx, o) => {
    each(ctx, o, (char, i, x) => {
      const strength = 0.45 * Math.exp(-o.age / 170) + 0.06;
      const w = Math.sin(o.age / 85 - i * 0.9);
      const grow = 0.55 + 0.45 * pop(o.age / 280);
      fade(ctx, o.age / 120);
      ctx.translate(0, o.size * 0.4);
      ctx.transform(1, 0, Math.cos(o.age / 110 - i * 0.9) * strength * 0.55, 1, 0, 0);
      ctx.scale(grow * (1 + w * strength * 0.5), grow * (1 - w * strength * 0.5));
      ctx.translate(0, -o.size * 0.4);
      glyph(ctx, o, char, x, `hsl(${o.hue} 95% 82%)`);
    });
  });

  // Spread wide, snapped together, and tugged apart again on the beat.
  add("motion-magnet", (ctx, o) => {
    const n = count(o);
    const apart = 1 - pop(o.age / 340);
    const tug = beat(o.age, 1600, 260, 900);
    each(ctx, o, (char, i, x) => {
      const place = i - (n - 1) / 2;
      fade(ctx, o.age / 160);
      ctx.translate(place * o.size * (apart * Math.min(0.5, 3 / n) + tug * Math.min(0.11, 0.8 / n)), 0);
      ctx.rotate(place * (apart * 0.12));
      glyph(ctx, o, char, x);
    });
    const spark = 1 - clamp((o.age - 220) / 260);
    if (o.age < 220 || !spark) return;
    fade(ctx, spark);
    ctx.fillStyle = `hsl(${o.hue} 100% 75%)`;
    for (const side of [-1, 1]) {
      ctx.fillRect(-o.width / 2, side * o.size * (0.55 + (1 - spark) * 0.25), o.width, o.size * 0.03);
    }
  });

  // Wound out of the middle along a spiral.
  add("motion-vortex", (ctx, o) => {
    const n = count(o);
    each(ctx, o, (char, i, x) => {
      const t = ease(arrive(o, i, n, 320));
      // Back from the letter's slot to the centre, then out along the spiral.
      const before = [...o.text].slice(0, i).join("");
      const slot = ctx.measureText(before).width - o.width / 2 + ctx.measureText(char).width / 2;
      const a = (1 - t) * 5;
      const r = slot * t;
      fade(ctx, t * 2.5);
      ctx.translate(-slot + Math.cos(a) * r, Math.sin(a) * (r + (1 - t) * o.size));
      ctx.rotate(a);
      ctx.scale(0.2 + 0.8 * t, 0.2 + 0.8 * t);
      ctx.translate(0, Math.sin(o.age / 420 - i * 0.55) * o.size * 0.022);
      glyph(ctx, o, char, x);
    });
  });

  // Letters popping like corn, a different few each time.
  add("motion-popcorn", (ctx, o) => {
    const n = count(o);
    each(ctx, o, (char, i, x) => {
      const t = arrive(o, i, n, 250);
      const round = Math.floor(o.age / 560);
      const jumps = round > 0 && o.noise(o.seed + round * 13 + i) > 0.68;
      const up = jumps ? Math.sin(((o.age % 560) / 560) * Math.PI) : 0;
      fade(ctx, t * 4);
      ctx.translate(0, -up * o.size * 0.32);
      ctx.rotate(up * jitter(o, i, round) * 0.45);
      const scale = pop(t) * (1 + up * 0.14);
      ctx.scale(scale, scale);
      glyph(ctx, o, char, x, up > 0.25 ? `hsl(${o.hue} 100% 76%)` : "#fff");
    });
  });

  // Each place rolls like a slot reel and stops on its letter.
  add("motion-reel", (ctx, o) => {
    const n = count(o);
    const source = [...o.text];
    each(ctx, o, (char, i, x, width) => {
      const t = arrive(o, i, n, 320);
      const tall = o.size * 1.1;
      const roll = (1 - ease(t)) * 3;
      ctx.beginPath();
      ctx.rect(-width / 2 - o.size * 0.04, -tall / 2, width + o.size * 0.1, tall);
      ctx.clip();
      const whole = Math.floor(roll);
      for (let k = whole; k <= Math.ceil(roll); k += 1) {
        const face = k ? source[Math.floor(o.noise(o.seed + i * 5 + k) * n) % n] : char;
        ctx.save();
        ctx.translate(0, (roll - k) * tall);
        glyph(ctx, o, face, x, k ? `hsl(${o.hue} 85% 72%)` : "#fff");
        ctx.restore();
      }
    });
    ctx.save();
    fade(ctx, 0.65);
    ctx.fillStyle = `hsl(${o.hue} 85% 60%)`;
    for (const side of [-1, 1]) {
      ctx.fillRect(-o.width / 2 - o.size * 0.1, side * o.size * 0.62, o.width + o.size * 0.2, o.size * 0.03);
    }
    ctx.restore();
  });

  // Starts as a jumble and the letters leap over each other into order.
  add("motion-shuffle", (ctx, o) => {
    const source = [...o.text];
    const n = source.length;
    const total = ctx.measureText(o.text).width;
    const centres = source.map((char, i) => ctx.measureText(source.slice(0, i).join("")).width - total / 2 + ctx.measureText(char).width / 2);
    const order = source.map((_, i) => i).sort((a, b) => o.noise(o.seed + a * 3) - o.noise(o.seed + b * 3));
    each(ctx, o, (char, i, x) => {
      const t = ease((o.age - 60) / 320);
      const from = centres[order[i]] - centres[i];
      const arc = Math.sin(t * Math.PI) * (i % 2 ? 1 : -1);
      fade(ctx, o.age / 90);
      ctx.translate(from * (1 - t), arc * o.size * 0.6 * Math.min(Math.abs(from) / (o.size || 1), 1));
      ctx.rotate(arc * 0.3);
      ctx.translate(0, Math.sin(o.age / 500 + (i % 2) * Math.PI) * o.size * 0.018);
      glyph(ctx, o, char, x, n > 1 && i % 2 ? `hsl(${o.hue2} 90% 82%)` : "#fff");
    });
  });

  // Every other letter comes from above, the rest from below, and they mesh.
  add("motion-zipper", (ctx, o) => {
    const n = count(o);
    each(ctx, o, (char, i, x) => {
      const t = arrive(o, i, n, 280);
      const side = i % 2 ? 1 : -1;
      const breathe = beat(o.age, 2200, 500, 900);
      fade(ctx, t * 2.5);
      ctx.translate(0, side * ((1 - pop(t)) * o.size * 1.3 + breathe * o.size * 0.09));
      glyph(ctx, o, char, x, side > 0 ? `hsl(${o.hue} 95% 80%)` : "#fff");
    });
  });

  // Dealt open like a hand of cards, held in a gentle arc.
  add("motion-fan", (ctx, o) => {
    const n = count(o);
    const open = pop(o.age / 360);
    const radius = Math.max(o.width * 1.3, o.size * 3);
    let before = "";
    each(ctx, o, (char, i, x) => {
      const slot = ctx.measureText(before).width - o.width / 2 + ctx.measureText(char).width / 2;
      before += char;
      const sway = Math.sin(o.age / 900) * 0.025;
      const angle = (slot / radius) * open + sway * (n > 1 ? 1 : 2);
      fade(ctx, o.age / 110);
      ctx.translate(-slot + Math.sin(angle) * radius, (1 - Math.cos(angle)) * radius);
      ctx.rotate(angle);
      glyph(ctx, o, char, x);
    });
  });

  // Letters skate in leaning back, skid past and rock upright.
  add("motion-skid", (ctx, o) => {
    const n = count(o);
    each(ctx, o, (char, i, x, width) => {
      const t = arrive(o, i, n, 320);
      const lean = (1 - t) * 0.7 - Math.sin(t * Math.PI) * 0.35 + Math.sin(o.age / 260 + i * 0.8) * 0.035;
      fade(ctx, t * 3);
      ctx.translate((1 - pop(t)) * o.w * 0.2, o.size * 0.4);
      if (t > 0 && t < 1) {
        ctx.fillStyle = `hsl(${o.hue} 90% 75%)`;
        ctx.fillRect(width * 0.3, -o.size * 0.02, o.size * (1 - t), o.size * 0.035);
      }
      ctx.transform(1, 0, lean, 1, 0, 0);
      ctx.translate(0, -o.size * 0.4);
      glyph(ctx, o, char, x);
    });
  });

  // Letters float up on strings like balloons and keep bobbing.
  add("motion-balloon", (ctx, o) => {
    const n = count(o);
    each(ctx, o, (char, i, x) => {
      const t = arrive(o, i, n, 300);
      const bob = Math.sin(o.age / 430 + i * 1.3);
      const tint = `hsl(${i % 2 ? o.hue : o.hue2} 90% 78%)`;
      fade(ctx, t * 2.5);
      ctx.translate(Math.cos(o.age / 610 + i) * o.size * 0.025, (1 - ease(t)) * o.h * 0.22 + bob * o.size * 0.07);
      ctx.rotate(bob * 0.07);
      ctx.strokeStyle = tint;
      ctx.lineWidth = Math.max(1, o.size * 0.012);
      ctx.beginPath();
      ctx.moveTo(0, o.size * 0.4);
      ctx.quadraticCurveTo(-bob * o.size * 0.16, o.size * 0.62, bob * o.size * 0.05, o.size * 0.9);
      ctx.stroke();
      glyph(ctx, o, char, x, tint);
    });
  });

  // Marching on the spot, alternate feet, with shadows underneath.
  add("motion-march", (ctx, o) => {
    const n = count(o);
    each(ctx, o, (char, i, x, width) => {
      const t = arrive(o, i, n, 260);
      const stride = Math.sin((o.age / 480) * Math.PI) * (i % 2 ? 1 : -1);
      const lift = Math.max(stride, 0);
      ctx.translate(-(1 - ease(t)) * o.size * 0.8, 0);
      fade(ctx, t * 2);
      ctx.save();
      fade(ctx, 0.45 - lift * 0.25);
      ctx.fillStyle = "#000";
      ctx.beginPath();
      ctx.ellipse(0, o.size * 0.52, width * 0.42 * (1 - lift * 0.3), o.size * 0.045, 0, 0, TAU);
      ctx.fill();
      ctx.restore();
      ctx.translate(0, -lift * o.size * 0.14);
      ctx.rotate(stride * 0.06);
      glyph(ctx, o, char, x);
    });
  });
})();
