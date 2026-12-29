// What Luna shows for some words of a line: a mirror ball for a party, rain,
// hearts, a moon or fire. Load before luna.js.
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

  // In order: the first whose word is in the line wins. `shine` colours the letters.
  const EFFECTS = [
    ["party", whole("party|parties|partying|disco|dance|dances|danced|dancing|club|nach|nachna|नाच|पार्टी|डिस्को|ਨੱਚ|ਪਾਰਟੀ|ਡਿਸਕੋ"), mirrorBall, ["#c3adff", "#8fd6ff"]],
    ["fire", whole("fire|fires|burn|burns|burned|burning|flame|flames|aag|आग|ਅੱਗ"), fire, ["#ffd36b", "#ff8a3c"]],
    ["rain", whole("rain|rains|raining|rainy|baarish|barish|बारिश|ਬਾਰਿਸ਼|ਮੀਂਹ"), rain, ["#bfe0ff", "#8fb8ff"]],
    ["love", whole("love|loved|loves|loving|heart|hearts|dil|pyaar|pyar|ishq|प्यार|दिल|इश्क|इश्क़|ਪਿਆਰ|ਦਿਲ|ਇਸ਼ਕ"), love, ["#ffb3cd", "#ff7aa8"]],
    ["night", whole("night|nights|tonight|moon|star|stars|raat|raatein|chand|chaand|chann|रात|चाँद|चांद|ਰਾਤ|ਚੰਨ"), night, ["#d8e0ff", "#a8c4ff"]],
  ];
  const find = (name) => EFFECTS.find((effect) => effect[0] === name);

  window.LunaWords = {
    pick: (text) => EFFECTS.find((effect) => effect[1].test(text.normalize()))?.[0] ?? null,
    draw: (name, ...args) => find(name)[2](...args),
    shine: (name) => find(name)[3],
  };
})();
