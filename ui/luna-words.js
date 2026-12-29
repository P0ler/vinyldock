// What Luna shows for some words of a line: a mirror ball for a party, rain,
// hearts, a moon, fire, money, a road and so on. Load before luna.js.
(() => {
  const noise = (n) => {
    const x = Math.sin(n * 127.1 + 11.7) * 43758.5453;
    return x - Math.floor(x);
  };

  // Whole words only, in English and in Hindi and Punjabi, written either way.
  const whole = (list) => new RegExp(`(?<![\\p{L}\\p{M}])(${list})(?![\\p{L}\\p{M}])`, "iu");

  // A soft round patch of light.
  function glow(ctx, x, y, rx, ry, color) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(rx, ry);
    const fill = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    fill.addColorStop(0, color);
    fill.addColorStop(1, color.replace(/[\d.]+\)$/, "0)"));
    ctx.fillStyle = fill;
    ctx.fillRect(-1, -1, 2, 2);
    ctx.restore();
  }

  const TINTS = ["#ffffff", "#d9c8ff", "#ffffff", "#9fdcff", "#ffc2ea", "#8b78e0"];
  const FACETS = [320, 195, 48, 265, 215];

  function mirrorBall(ctx, w, h, time) {
    ctx.fillStyle = "#08050f";
    ctx.fillRect(0, 0, w, h);
    const cx = w * 0.3;
    const cy = h * 0.17;
    const r = Math.min(w, h) * 0.085;
    glow(ctx, cx, cy, w * 0.34, h * 0.42, "rgba(105,80,170,0.55)");

    // Dots of light thrown round the room in turning rings.
    for (let ring = 1; ring <= 11; ring += 1) {
      const far = r + ring * ring * w * 0.0042 + ring * r * 0.3;
      const count = 10 + ring * 5;
      for (let i = 0; i < count; i += 1) {
        const id = ring * 61 + i;
        const angle = (i / count) * Math.PI * 2 + time * 0.16 * (ring % 2 ? 1 : 0.7) + noise(id) * 0.12;
        const x = cx + Math.cos(angle) * far;
        const y = cy + Math.sin(angle) * far * 0.66;
        if (x < -20 || x > w + 20 || y < -20 || y > h * 0.8) continue;
        const size = w * (0.0016 + 0.00042 * ring);
        ctx.globalAlpha = (0.16 + 0.74 * Math.abs(Math.sin(time * (0.7 + noise(id + 3)) + id))) * (1 - ring * 0.045);
        ctx.fillStyle = TINTS[id % TINTS.length];
        ctx.beginPath();
        ctx.ellipse(x, y, size * 1.5, size * 0.8, angle + Math.PI / 2, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // The ball: rows of bright tiles, turning.
    ctx.globalAlpha = 1;
    ctx.strokeStyle = "#cfc8e855";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx, 0);
    ctx.lineTo(cx, cy - r);
    ctx.stroke();
    ctx.fillStyle = "#1a1228";
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    const rows = 11;
    for (let row = 0; row < rows; row += 1) {
      const top = -Math.PI / 2 + (row * Math.PI) / rows;
      const bottom = top + Math.PI / rows;
      const [y0, y1] = [Math.sin(top) * r, Math.sin(bottom) * r];
      const half = Math.cos((top + bottom) / 2) * r;
      const count = Math.max(6, Math.round((half / r) * 20));
      for (let i = 0; i < count; i += 1) {
        const a = (i / count) * Math.PI * 2 + time * 0.55;
        const b = a + (Math.PI * 2) / count;
        const mid = (a + b) / 2;
        if (Math.cos(mid) <= 0) continue; // The far side.
        const id = row * 37 + i;
        const flash = Math.max(0, Math.sin(time * 2.6 + noise(id) * 40)) ** 4;
        const light = 30 + Math.cos(mid - 0.6) * 30 + noise(id + 5) * 24 + flash * 45;
        ctx.fillStyle = `hsl(${FACETS[id % FACETS.length]} ${45 + noise(id + 9) * 50}% ${Math.min(light, 96)}%)`;
        const x0 = Math.sin(a) * half;
        const x1 = Math.sin(b) * half;
        ctx.fillRect(cx + x0 + 0.5, cy + y0 + 0.5, Math.max(x1 - x0 - 1, 0), Math.max(y1 - y0 - 1, 0));
      }
    }
    glow(ctx, cx - r * 0.3, cy + r * 0.2, r * 1.1, r * 1.1, "rgba(255,240,255,0.55)");

    // The lit purple floor.
    glow(ctx, w * 0.36, h * 0.83, w * 0.55, h * 0.11, "rgba(132,82,255,0.85)");
    glow(ctx, w * 0.36, h * 0.83, w * 0.36, h * 0.025, "rgba(220,200,255,0.8)");
    ctx.fillStyle = "#c9b4ff";
    for (let i = 0; i < 120; i += 1) {
      const depth = noise(i + 40);
      const x = (((noise(i + 41) * w + time * (6 + depth * 26)) % w) + w) % w;
      ctx.globalAlpha = 0.12 + 0.5 * depth;
      ctx.fillRect(x, h * (0.81 + 0.17 * depth), 3 + depth * 12, 1 + depth * 2.5);
    }
    ctx.globalAlpha = 1;
  }

  // Slanting rain under a cold wash, with rings where it lands.
  function rain(ctx, w, h, time) {
    ctx.fillStyle = "rgba(8,20,40,0.55)";
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = "#bfdcff";
    ctx.lineCap = "round";
    for (let i = 0; i < 260; i += 1) {
      const near = noise(i);
      const y = ((noise(i + 1) * h * 1.3 + time * h * (0.8 + near)) % (h * 1.3)) - h * 0.15;
      const x = noise(i + 2) * w * 1.2 - y * 0.18;
      const long = h * (0.02 + near * 0.05);
      ctx.globalAlpha = 0.15 + near * 0.5;
      ctx.lineWidth = 0.8 + near * 1.6;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x - long * 0.18, y + long);
      ctx.stroke();
    }
    ctx.lineWidth = 1.2;
    for (let i = 0; i < 26; i += 1) {
      const age = (time * (0.7 + noise(i + 7)) + noise(i + 8)) % 1;
      ctx.globalAlpha = (1 - age) * 0.6;
      ctx.beginPath();
      ctx.ellipse(noise(i + 9) * w, h * (0.84 + noise(i + 10) * 0.14), age * w * 0.03, age * h * 0.01, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  // Hearts drifting up through a rose glow.
  function love(ctx, w, h, time) {
    glow(ctx, w * 0.35, h * 0.9, w * 0.7, h * 0.7, "rgba(255,60,120,0.55)");
    for (let i = 0; i < 46; i += 1) {
      const near = noise(i);
      const y = h * 1.1 - ((noise(i + 1) * h * 1.2 + time * h * (0.05 + near * 0.11)) % (h * 1.2));
      const x = noise(i + 2) * w + Math.sin(time * (0.6 + near) + i) * w * 0.02;
      const r = w * (0.005 + near * near * 0.018);
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(Math.sin(time + i) * 0.25);
      ctx.globalAlpha = 0.25 + near * 0.6;
      ctx.fillStyle = i % 3 ? "#ff5c92" : "#ffb3cd";
      ctx.beginPath();
      ctx.moveTo(0, r);
      ctx.bezierCurveTo(-r * 1.8, -r * 0.3, -r * 0.8, -r * 1.5, 0, -r * 0.55);
      ctx.bezierCurveTo(r * 0.8, -r * 1.5, r * 1.8, -r * 0.3, 0, r);
      ctx.fill();
      ctx.restore();
    }
  }

  // A moon and twinkling stars, one of which now and then falls.
  function night(ctx, w, h, time) {
    ctx.fillStyle = "rgba(4,8,30,0.8)";
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = "#fff";
    for (let i = 0; i < 190; i += 1) {
      ctx.globalAlpha = 0.2 + 0.8 * Math.abs(Math.sin(time * (0.4 + noise(i + 3)) + i));
      ctx.beginPath();
      ctx.arc(noise(i) * w, noise(i + 1) * h * 0.85, 0.5 + noise(i + 2) ** 3 * 2.4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    const [x, y, r] = [w * 0.3, h * 0.17, Math.min(w, h) * 0.07];
    glow(ctx, x, y, r * 4, r * 4, "rgba(170,190,255,0.45)");
    ctx.fillStyle = "#eef1ff";
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#c9d0ee";
    for (let i = 0; i < 7; i += 1) {
      ctx.beginPath();
      ctx.arc(x + (noise(i + 20) - 0.5) * r * 1.2, y + (noise(i + 30) - 0.5) * r * 1.2, r * (0.05 + noise(i) * 0.13), 0, Math.PI * 2);
      ctx.fill();
    }
    const fall = (time % 3.5) / 0.9;
    if (fall < 1) {
      const [fx, fy] = [w * (0.62 - fall * 0.3), h * (0.04 + fall * 0.22)];
      const tail = ctx.createLinearGradient(fx, fy, fx + w * 0.09, fy - h * 0.066);
      tail.addColorStop(0, "rgba(255,255,255,0.9)");
      tail.addColorStop(1, "rgba(255,255,255,0)");
      ctx.strokeStyle = tail;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(fx, fy);
      ctx.lineTo(fx + w * 0.09, fy - h * 0.066);
      ctx.stroke();
    }
  }

  // Flames glowing from below, with sparks rising.
  function fire(ctx, w, h, time) {
    ctx.fillStyle = "rgba(25,4,0,0.55)";
    ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = "lighter";
    for (let i = 0; i < 22; i += 1) {
      const flick = 0.7 + 0.3 * Math.sin(time * (5 + noise(i) * 5) + i * 3);
      const x = (i / 21) * w + Math.sin(time * 1.7 + i) * w * 0.02;
      glow(ctx, x, h, w * 0.08, h * (0.18 + noise(i + 4) * 0.26) * flick, i % 2 ? "rgba(255,90,0,0.55)" : "rgba(255,170,30,0.4)");
    }
    for (let i = 0; i < 140; i += 1) {
      const rise = (time * (0.16 + noise(i + 5) * 0.3) + noise(i + 6)) % 1;
      const x = noise(i + 7) * w + Math.sin(time * 2 + i) * w * 0.015;
      const size = 1.5 + noise(i + 8) * 3;
      ctx.globalAlpha = (1 - rise) * 0.9;
      ctx.fillStyle = i % 3 ? "#ff9a2e" : "#ffd36b";
      ctx.fillRect(x, h - rise * h * 0.9, size, size);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
  }

  // `count` things crossing the screen for ever; `dir` 1 falls and -1 rises.
  function drift(ctx, w, h, time, count, dir, speed, shape) {
    for (let i = 0; i < count; i += 1) {
      const near = noise(i);
      const gone = (noise(i + 1) + time * speed * (0.5 + near)) % 1;
      const y = dir > 0 ? gone * h * 1.2 - h * 0.1 : h * 1.1 - gone * h * 1.2;
      const x = noise(i + 2) * w + Math.sin(time * (0.5 + near) + i) * w * 0.02;
      ctx.save();
      ctx.translate(x, y);
      shape(near, i);
      ctx.restore();
    }
  }

  function oval(ctx, rx, ry, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Banknotes tumbling down.
  function money(ctx, w, h, time) {
    glow(ctx, w * 0.4, h, w * 0.7, h * 0.6, "rgba(30,150,80,0.45)");
    drift(ctx, w, h, time, 36, 1, 0.09, (near, i) => {
      const [wide, high] = [w * (0.025 + near * 0.035), w * (0.012 + near * 0.017)];
      ctx.rotate(Math.sin(time * 1.3 + i) * 0.7);
      ctx.scale(1, Math.cos(time * 2 + i * 2));
      ctx.globalAlpha = 0.35 + near * 0.55;
      ctx.fillStyle = "#4fa66b";
      ctx.fillRect(-wide / 2, -high / 2, wide, high);
      ctx.strokeStyle = "#d8f5df";
      ctx.strokeRect(-wide * 0.42, -high * 0.36, wide * 0.84, high * 0.72);
      oval(ctx, high * 0.22, high * 0.22, "#d8f5df");
    });
  }

  // Traffic at night on a long exposure: soft trails of light sweeping along
  // the bottom, under the words, head lamps one way and tail lamps the other.
  function road(ctx, w, h, time) {
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    ctx.lineCap = "round";
    for (let i = 0; i < 14; i += 1) {
      const tail = i % 2 === 1;
      const lane = h * (0.8 + (tail ? 0.075 : 0) + noise(i) * 0.06);
      const long = w * (0.25 + noise(i + 1) * 0.35);
      const run = (time * (0.09 + noise(i + 2) * 0.11) + noise(i + 3)) % 1;
      const head = (tail ? 1 - run : run) * (w + long * 2) - long;
      const end = head + (tail ? long : -long);
      const colour = tail ? "255,72,88" : "255,226,170";
      const fade = ctx.createLinearGradient(end, 0, head, 0);
      fade.addColorStop(0, `rgba(${colour},0)`);
      fade.addColorStop(1, `rgba(${colour},1)`);
      ctx.strokeStyle = fade;
      // A wide faint pass for the glow, a fine one for the lamp itself.
      for (const [wide, strength] of [[0.022, 0.1], [0.0025 + noise(i + 4) * 0.002, 0.75]]) {
        ctx.lineWidth = h * wide;
        ctx.globalAlpha = strength;
        ctx.beginPath();
        for (let step = 0; step <= 16; step += 1) {
          const x = end + ((head - end) * step) / 16;
          // The road bends gently, the same for every lamp on it.
          const y = lane - Math.sin((x / w) * Math.PI) * h * 0.07;
          if (step) ctx.lineTo(x, y);
          else ctx.moveTo(x, y);
        }
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  // Warm rays from a low sun, with motes of dust.
  function sunshine(ctx, w, h, time) {
    const [x, y] = [w * 0.08, h * 0.1];
    glow(ctx, x, y, w * 0.8, h * 0.9, "rgba(255,170,60,0.65)");
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = "#ffdf9e";
    for (let i = 0; i < 14; i += 1) {
      const angle = (i / 14) * Math.PI * 2 + time * 0.05;
      ctx.globalAlpha = 0.05 + 0.06 * noise(i);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, w, angle, angle + 0.09 + noise(i + 2) * 0.12);
      ctx.fill();
    }
    ctx.restore();
    drift(ctx, w, h, time, 60, -1, 0.025, (near) => {
      ctx.globalAlpha = 0.2 + near * 0.5;
      oval(ctx, 1 + near * 3, 1 + near * 3, "#ffe6b0");
    });
  }

  // Waves rolling in along the bottom, with bubbles.
  function sea(ctx, w, h, time) {
    ctx.fillStyle = "rgba(4,30,50,0.5)";
    ctx.fillRect(0, 0, w, h);
    for (let band = 0; band < 4; band += 1) {
      ctx.fillStyle = `rgba(${30 + band * 12},${130 + band * 20},${190 + band * 12},0.3)`;
      ctx.beginPath();
      ctx.moveTo(0, h);
      for (let x = 0; x <= w + 24; x += 24) {
        const swell = Math.sin(x / (w * 0.09) + time * (0.9 + band * 0.25) + band * 2) * h * 0.025;
        ctx.lineTo(x, h * (0.68 + band * 0.075) + swell);
      }
      ctx.lineTo(w, h);
      ctx.fill();
    }
    ctx.strokeStyle = "#cdefff";
    drift(ctx, w, h, time, 40, -1, 0.05, (near) => {
      ctx.globalAlpha = 0.15 + near * 0.4;
      ctx.beginPath();
      ctx.arc(0, 0, 2 + near * 7, 0, Math.PI * 2);
      ctx.stroke();
    });
  }

  // Petals falling.
  function flowers(ctx, w, h, time) {
    glow(ctx, w * 0.35, h * 0.2, w * 0.7, h * 0.7, "rgba(230,90,170,0.35)");
    drift(ctx, w, h, time, 70, 1, 0.06, (near, i) => {
      const r = w * (0.004 + near * 0.009);
      ctx.rotate(time * (near - 0.5) * 2 + i);
      ctx.scale(1, 0.55 + 0.45 * Math.sin(time * 1.5 + i));
      ctx.globalAlpha = 0.35 + near * 0.55;
      oval(ctx, r * 1.5, r * 0.8, ["#ff8fc0", "#ffd0e4", "#ffb04d", "#ff6f91"][i % 4]);
    });
  }

  // Gold glitter and glints.
  function gold(ctx, w, h, time) {
    glow(ctx, w * 0.36, h * 0.5, w * 0.6, h * 0.65, "rgba(200,140,20,0.45)");
    drift(ctx, w, h, time, 90, 1, 0.035, (near, i) => {
      const shine = Math.max(0, Math.sin(time * (1.5 + near) + i * 3));
      ctx.globalAlpha = 0.2 + shine * 0.75;
      ctx.fillStyle = i % 3 ? "#ffd15c" : "#fff3c4";
      const r = 1.5 + near * 5 * (0.5 + shine);
      ctx.beginPath();
      for (let point = 0; point < 8; point += 1) {
        const angle = (point * Math.PI) / 4;
        ctx.lineTo(Math.cos(angle) * r * (point % 2 ? 0.25 : 1.6), Math.sin(angle) * r * (point % 2 ? 0.25 : 1.6));
      }
      ctx.fill();
    });
  }

  // A blue sky with clouds passing and birds going over.
  function sky(ctx, w, h, time) {
    ctx.fillStyle = "rgba(40,100,190,0.55)";
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 9; i += 1) {
      const x = ((noise(i) + time * (0.008 + noise(i + 1) * 0.012)) % 1.4) * w - w * 0.2;
      for (let puff = 0; puff < 4; puff += 1) {
        glow(ctx, x + puff * w * 0.05, noise(i + 2) * h * 0.8 + (puff % 2) * h * 0.03, w * 0.08, h * 0.07, "rgba(255,255,255,0.28)");
      }
    }
    ctx.strokeStyle = "#0d1c33";
    ctx.lineWidth = 2;
    for (let i = 0; i < 9; i += 1) {
      const x = ((time * 0.05 + noise(i + 5) * 0.3) % 1.3) * w - w * 0.1;
      const y = h * (0.14 + noise(i + 6) * 0.2);
      const [wing, flap] = [w * 0.008, Math.sin(time * 6 + i) * w * 0.004];
      ctx.beginPath();
      ctx.moveTo(x - wing, y - flap);
      ctx.quadraticCurveTo(x - wing / 3, y - wing / 2, x, y);
      ctx.quadraticCurveTo(x + wing / 3, y - wing / 2, x + wing, y - flap);
      ctx.stroke();
    }
  }

  // In order: the first whose word is in the line wins, so the words that say most
  // about a line come first and the very common ones later. `shine` colours letters.
  const EFFECTS = [
    ["party", "party|parties|partying|disco|dance|dances|danced|dancing|dancer|club|clubbing|dj|beat|bass|drink|drinks|drunk|bottle|bottles|vibe|vibes|floor|nach|nachna|nache|naach|nachdi|nachda|gidha|gidda|bhangra|peg|sharab|daru|daaru|botal|thumka|thumke|नाच|नाचे|पार्टी|डिस्को|शराब|ठुमका|ਨੱਚ|ਨੱਚਦੀ|ਪਾਰਟੀ|ਡਿਸਕੋ|ਭੰਗੜਾ|ਗਿੱਧਾ|ਦਾਰੂ|ਪੈੱਗ", mirrorBall, ["#c3adff", "#8fd6ff"]],
    ["fire", "fire|fires|burn|burns|burned|burning|flame|flames|hot|heat|smoke|blaze|lit|aag|agg|jalna|jala|jale|jalaa|dhuan|garmi|sek|आग|जले|जला|धुआं|गर्मी|ਅੱਗ|ਸੇਕ|ਧੂੰਆਂ|ਗਰਮੀ", fire, ["#ffd36b", "#ff8a3c"]],
    ["money", "money|cash|dollar|dollars|rich|bank|racks|bands|paisa|paise|note|notes|daulat|ameer|karod|crore|lakh|million|billion|पैसा|पैसे|दौलत|करोड़|ਪੈਸਾ|ਪੈਸੇ|ਦੌਲਤ|ਕਰੋੜ|ਨੋਟ", money, ["#c8f7d4", "#6fdc95"]],
    ["rain", "rain|rains|raining|rainy|storm|thunder|cry|cries|crying|cried|tear|tears|sad|pain|hurt|broken|alone|lonely|goodbye|baarish|barish|meeh|baadal|badal|sawan|saawan|rona|roya|royi|ronda|rondi|aansu|hanju|dard|gham|judaai|judai|tanha|बारिश|बादल|सावन|रोना|रोया|आंसू|दर्द|ग़म|गम|जुदाई|तन्हा|ਬਾਰਿਸ਼|ਮੀਂਹ|ਬੱਦਲ|ਰੋਣਾ|ਹੰਝੂ|ਦਰਦ|ਗ਼ਮ|ਜੁਦਾਈ", rain, ["#bfe0ff", "#8fb8ff"]],
    ["sea", "sea|ocean|wave|waves|beach|river|water|swim|drown|drowning|sail|samundar|samandar|sagar|lehar|lehrein|lehran|dariya|darya|kinara|kashti|paani|pani|समंदर|सागर|लहर|दरिया|किनारा|पानी|ਸਮੁੰਦਰ|ਲਹਿਰ|ਦਰਿਆ|ਕਿਨਾਰਾ|ਪਾਣੀ", sea, ["#bfefff", "#5cc8f0"]],
    ["road", "road|roads|car|cars|drive|driving|ride|riding|speed|wheels|highway|street|streets|city|gaddi|gaddiyan|gaddiyaan|thar|jeep|defender|fortuner|sadak|sadkan|raah|raahein|safar|shehar|shahar|gali|galiyan|सड़क|गाड़ी|सफ़र|सफर|शहर|गली|राह|ਗੱਡੀ|ਗੱਡੀਆਂ|ਸੜਕ|ਸੜਕਾਂ|ਸ਼ਹਿਰ|ਗਲੀ|ਰਾਹ|ਥਾਰ", road, ["#ffe9a8", "#ff9d8a"]],
    ["flowers", "flower|flowers|rose|roses|bloom|garden|spring|petal|petals|phool|phul|gulab|gulaab|bahaar|bahar|rang|rangeela|khushbu|mehndi|फूल|गुलाब|बहार|रंग|खुशबू|मेहंदी|ਫੁੱਲ|ਗੁਲਾਬ|ਬਹਾਰ|ਰੰਗ|ਮਹਿੰਦੀ|ਖੁਸ਼ਬੂ", flowers, ["#ffc1dc", "#ffb04d"]],
    ["sunshine", "sunshine|sunlight|sunrise|sunset|summer|morning|dawn|golden hour|suraj|sooraj|dhoop|dhupp|savera|sawera|subah|sajre|सूरज|धूप|सवेरा|सुबह|ਸੂਰਜ|ਧੁੱਪ|ਸਵੇਰ|ਸਵੇਰਾ", sunshine, ["#ffe6a8", "#ffb45c"]],
    ["night", "night|nights|tonight|midnight|moon|moonlight|star|stars|dream|dreams|dreaming|sleep|dark|raat|raatein|raatan|chand|chaand|chann|chandni|chandani|tara|taare|sitare|sitara|khwab|khwaab|khvaab|khvaabon|sapna|sapne|supna|supne|neend|andhera|hanera|रात|चाँद|चांद|चाँदनी|तारे|सितारे|ख़्वाब|ख्वाब|सपना|सपने|नींद|अंधेरा|ਰਾਤ|ਰਾਤਾਂ|ਚੰਨ|ਤਾਰੇ|ਸੁਪਨਾ|ਸੁਪਨੇ|ਨੀਂਦ|ਹਨੇਰਾ", night, ["#d8e0ff", "#a8c4ff"]],
    ["sky", "sky|skies|fly|flying|flew|cloud|clouds|bird|birds|wings|heaven|angel|free|freedom|aasman|aasmaan|asman|ambar|amber|udd|udna|udaan|udari|panchhi|parinda|hawa|hawaa|rab|rabba|khuda|jannat|आसमान|अंबर|उड़|उड़ान|पंछी|परिंदा|हवा|रब|खुदा|जन्नत|ਅੰਬਰ|ਅਸਮਾਨ|ਉੱਡ|ਉਡਾਰੀ|ਪੰਛੀ|ਹਵਾ|ਰੱਬ|ਜੰਨਤ", sky, ["#e6f3ff", "#9fd0ff"]],
    ["gold", "gold|golden|diamond|diamonds|crown|king|kings|queen|royal|boss|legend|shine|shining|bling|chain|sona|sone|gehne|jhumka|jhumke|jhanjar|kangna|taj|badshah|raja|rani|sardar|sardari|jatt|jutt|sher|सोना|सोने|राजा|रानी|झुमका|बादशाह|ताज|ਸੋਨਾ|ਸੋਨੇ|ਜੱਟ|ਸਰਦਾਰ|ਸਰਦਾਰੀ|ਰਾਜਾ|ਰਾਣੀ|ਝੁਮਕਾ|ਝਾਂਜਰ|ਸ਼ੇਰ", gold, ["#ffe08a", "#ffc23c"]],
    ["love", "love|loved|loves|loving|lover|heart|hearts|heartbeat|kiss|kisses|baby|darling|honey|sweetheart|crush|romance|forever|dil|dila|pyaar|pyar|ishq|ishaq|mohabbat|muhabbat|aashiqui|aashiq|sanam|saajna|sajna|sajan|sajjna|jaan|jaaneman|soniye|sohniye|sohneya|sohni|heeriye|heer|ranjha|mahiya|mahi|yaara|balliye|jatti|mutiyaar|प्यार|दिल|इश्क|इश्क़|मोहब्बत|सनम|सजना|साजना|जान|सोणिये|माही|ਪਿਆਰ|ਦਿਲ|ਇਸ਼ਕ|ਮੁਹੱਬਤ|ਸੱਜਣਾ|ਸੋਹਣੀਏ|ਸੋਹਣਿਆ|ਮਾਹੀ|ਹੀਰੀਏ|ਬੱਲੀਏ|ਜੱਟੀ|ਮੁਟਿਆਰ", love, ["#ffb3cd", "#ff7aa8"]],
  ].map(([name, list, draw, shine]) => [name, whole(list), draw, shine]);
  const find = (name) => EFFECTS.find((effect) => effect[0] === name);

  window.LunaWords = {
    pick: (text) => EFFECTS.find((effect) => effect[1].test(text.normalize()))?.[0] ?? null,
    draw: (name, ...args) => find(name)[2](...args),
    shine: (name) => find(name)[3],
  };
})();
