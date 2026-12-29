// More of Luna's word effects: butterflies for a dream, lanterns for flying,
// colour for a free spirit and so on. Load after luna-words.js, before luna.js.
(() => {
  const noise = (n) => {
    const x = Math.sin(n * 127.1 + 11.7) * 43758.5453;
    return x - Math.floor(x);
  };
  const whole = (list) => new RegExp(`(?<![\\p{L}\\p{M}])(${list})(?![\\p{L}\\p{M}])`, "iu");
  const TAU = Math.PI * 2;

  function glow(ctx, x, y, r, rgb, strength) {
    if (r <= 0) return;
    const fill = ctx.createRadialGradient(x, y, 0, x, y, r);
    fill.addColorStop(0, `rgba(${rgb},${strength})`);
    fill.addColorStop(1, `rgba(${rgb},0)`);
    ctx.fillStyle = fill;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }

  // How far the i-th of a stream has got, 0 to 1, over and over.
  const run = (time, i, speed) => (noise(i + 1) + time * speed * (0.6 + noise(i))) % 1;

  // Golden dust rising through two shafts of light, for royalty.
  function royal(ctx, w, h, time) {
    // Two soft shafts from above, round patches of light drawn out long.
    for (const [at, lean] of [[0.2, -0.22], [0.6, 0.18]]) {
      ctx.save();
      ctx.translate(w * (at + 0.02 * Math.sin(time * 0.5 + at * 9)), 0);
      ctx.rotate(lean);
      ctx.scale(0.16, 1);
      glow(ctx, 0, 0, h * 1.1, "255,208,120", 0.34);
      ctx.restore();
    }
    glow(ctx, w * 0.4, h * 1.05, w * 0.42, "255,190,80", 0.22);
    for (let i = 0; i < 90; i += 1) {
      const gone = run(time, i, 0.05);
      const x = noise(i + 2) * w + Math.sin(time + i) * w * 0.008;
      const shine = Math.abs(Math.sin(time * 2 + i * 3));
      glow(ctx, x, h * (1.05 - gone * 1.1), 2 + noise(i + 3) * 6 * shine, "255,222,140", 0.3 + 0.6 * shine);
    }
  }

  // Soap bubbles rising, each with a thin coloured skin.
  function bubbles(ctx, w, h, time) {
    for (let i = 0; i < 26; i += 1) {
      const near = noise(i + 4);
      const r = h * (0.012 + near * near * 0.055);
      const x = noise(i + 2) * w + Math.sin(time * 0.8 + i) * w * 0.018;
      const y = h * 1.15 - run(time, i, 0.06) * h * 1.3;
      const skin = ctx.createRadialGradient(x, y, r * 0.55, x, y, r);
      skin.addColorStop(0, "rgba(255,255,255,0)");
      skin.addColorStop(0.75, `hsla(${190 + noise(i) * 140},90%,75%,0.22)`);
      skin.addColorStop(1, "rgba(235,250,255,0.6)");
      ctx.fillStyle = skin;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, TAU);
      ctx.fill();
      glow(ctx, x - r * 0.35, y - r * 0.4, r * 0.28, "255,255,255", 0.9);
    }
  }

  // Butterflies fluttering up, for dreams.
  function butterflies(ctx, w, h, time) {
    for (let i = 0; i < 11; i += 1) {
      const near = noise(i + 4);
      const size = h * (0.016 + near * 0.024);
      const gone = run(time, i, 0.035);
      const x = noise(i + 2) * w + Math.sin(time * 0.9 + i * 2) * w * 0.05;
      const y = h * 1.1 - gone * h * 1.2 + Math.sin(time * 3 + i) * size * 0.6;
      const open = 0.25 + 0.75 * Math.abs(Math.sin(time * (6 + near * 4) + i));
      const hue = 195 + noise(i + 7) * 135;
      glow(ctx, x, y, size * 2.6, "170,150,255", 0.16);
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(Math.sin(time * 0.9 + i * 2) * 0.35);
      for (const side of [-1, 1]) {
        ctx.save();
        ctx.scale(side * open, 1);
        ctx.fillStyle = `hsla(${hue},95%,74%,0.88)`;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.bezierCurveTo(size * 0.4, -size * 1.5, size * 1.7, -size * 1.1, size * 1.1, -size * 0.1);
        ctx.bezierCurveTo(size * 1.3, size * 0.7, size * 0.4, size * 1.1, 0, size * 0.15);
        ctx.fill();
        ctx.restore();
      }
      ctx.fillStyle = "#f4ecff";
      ctx.fillRect(-size * 0.07, -size * 0.45, size * 0.14, size * 0.95);
      ctx.restore();
    }
  }

  // Stars shooting across, over a scatter of still ones.
  function shooting(ctx, w, h, time) {
    for (let i = 0; i < 70; i += 1) {
      const shine = Math.abs(Math.sin(time * (0.5 + noise(i)) + i));
      glow(ctx, noise(i + 2) * w, noise(i + 3) * h, 1 + noise(i + 4) * 3, "255,255,255", 0.25 + 0.6 * shine);
    }
    ctx.lineCap = "round";
    for (let i = 0; i < 6; i += 1) {
      const gone = (time / (2.2 + noise(i) * 2) + noise(i + 1)) % 1;
      if (gone > 0.45) continue;
      const t = gone / 0.45;
      const x = w * (0.15 + noise(i + 5) * 0.95 - t * 0.45);
      const y = h * (noise(i + 6) * 0.45 + t * 0.32);
      const [dx, dy] = [w * 0.11, -h * 0.085];
      const tail = ctx.createLinearGradient(x, y, x + dx, y + dy);
      tail.addColorStop(0, `rgba(255,255,255,${Math.sin(t * Math.PI)})`);
      tail.addColorStop(1, "rgba(160,190,255,0)");
      ctx.strokeStyle = tail;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + dx, y + dy);
      ctx.stroke();
      glow(ctx, x, y, h * 0.018, "220,230,255", Math.sin(t * Math.PI));
    }
  }

  // Pale feathers coming down slowly, for blame, loss and giving up.
  function feathers(ctx, w, h, time) {
    for (let i = 0; i < 18; i += 1) {
      const near = noise(i + 4);
      const long = h * (0.03 + near * 0.045);
      const sway = Math.sin(time * (0.7 + near) + i * 2);
      ctx.save();
      ctx.translate(noise(i + 2) * w + sway * w * 0.035, run(time, i, 0.035) * h * 1.25 - h * 0.12);
      ctx.rotate(sway * 0.8 + 0.3);
      ctx.strokeStyle = `rgba(225,232,255,${0.14 + near * 0.22})`;
      ctx.lineWidth = 1;
      for (let barb = -8; barb <= 8; barb += 1) {
        const at = (barb / 9) * long;
        const wide = long * 0.32 * (1 - (barb / 9) ** 2);
        ctx.beginPath();
        ctx.moveTo(-wide, at - wide * 0.7);
        ctx.quadraticCurveTo(-wide * 0.3, at, 0, at);
        ctx.quadraticCurveTo(wide * 0.3, at, wide, at - wide * 0.7);
        ctx.stroke();
      }
      ctx.strokeStyle = `rgba(255,255,255,${0.35 + near * 0.4})`;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(0, -long);
      ctx.quadraticCurveTo(long * 0.08, 0, 0, long * 1.2);
      ctx.stroke();
      ctx.restore();
    }
  }

  // Clouds of coloured powder bursting and hanging, for a free spirit.
  function colours(ctx, w, h, time) {
    for (let i = 0; i < 9; i += 1) {
      const beat = time / (2.6 + noise(i) * 1.6) + noise(i + 1);
      const turn = Math.floor(beat);
      const t = beat - turn;
      const x = noise(i * 13 + turn) * w;
      const y = noise(i * 17 + turn + 5) * h;
      const rgb = ["255,60,150", "255,170,40", "60,200,255", "150,90,255", "70,230,150"][(i + turn) % 5];
      const spread = 1 - (1 - t) ** 3;
      glow(ctx, x, y, h * 0.28 * spread, rgb, 0.5 * (1 - t));
      for (let grain = 0; grain < 26; grain += 1) {
        const angle = noise(grain + i * 31) * TAU;
        const far = h * 0.24 * spread * (0.3 + noise(grain + i * 7));
        ctx.fillStyle = `rgba(${rgb},${(1 - t) * 0.9})`;
        ctx.fillRect(x + Math.cos(angle) * far, y + Math.sin(angle) * far + t * t * h * 0.05, 3, 3);
      }
    }
  }

  // Paper lanterns floating up, for flying high.
  function lanterns(ctx, w, h, time) {
    for (let i = 0; i < 16; i += 1) {
      const near = noise(i + 4);
      const size = h * (0.016 + near * near * 0.04);
      const x = noise(i + 2) * w + Math.sin(time * 0.6 + i) * w * 0.014;
      const y = h * 1.15 - run(time, i, 0.035) * h * 1.3;
      const flicker = 0.85 + 0.15 * Math.sin(time * 9 + i * 5);
      glow(ctx, x, y, size * 3.6, "255,150,50", 0.3 * flicker);
      const paper = ctx.createLinearGradient(x, y - size, x, y + size);
      paper.addColorStop(0, "rgba(200,70,30,0.85)");
      paper.addColorStop(1, `rgba(255,205,110,${flicker})`);
      ctx.fillStyle = paper;
      ctx.beginPath();
      ctx.moveTo(x - size * 0.75, y - size * 0.8);
      ctx.quadraticCurveTo(x, y - size * 1.25, x + size * 0.75, y - size * 0.8);
      ctx.lineTo(x + size * 0.5, y + size);
      ctx.lineTo(x - size * 0.5, y + size);
      ctx.fill();
      glow(ctx, x, y + size * 0.8, size * 0.6, "255,245,200", flicker);
    }
  }

  // Rings spreading where something touches still water.
  function ripples(ctx, w, h, time) {
    for (let i = 0; i < 7; i += 1) {
      const beat = time / (2 + noise(i)) + noise(i + 1);
      const turn = Math.floor(beat);
      const x = noise(i * 11 + turn) * w;
      const y = h * (0.15 + noise(i * 19 + turn) * 0.75);
      for (let ring = 0; ring < 3; ring += 1) {
        const t = beat - turn - ring * 0.14;
        if (t <= 0 || t >= 0.72) continue;
        ctx.strokeStyle = `rgba(190,235,255,${(1 - t / 0.72) * 0.7})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.ellipse(x, y, t * h * 0.26, t * h * 0.11, 0, 0, TAU);
        ctx.stroke();
      }
    }
  }

  // Two lights going along together, for someone at your side.
  function together(ctx, w, h, time) {
    for (const [rgb, offset] of [["255,190,120", 0], ["150,190,255", Math.PI]]) {
      for (let back = 34; back >= 0; back -= 1) {
        const at = time * 0.7 - back * 0.035;
        const x = w * (0.4 + 0.33 * Math.sin(at * 0.62)) + Math.cos(at * 2.2 + offset) * w * 0.05;
        const y = h * (0.5 + 0.3 * Math.sin(at * 0.9)) + Math.sin(at * 2.2 + offset) * h * 0.09;
        const fresh = 1 - back / 35;
        glow(ctx, x, y, h * (0.008 + 0.035 * fresh ** 3), rgb, back ? fresh * 0.45 : 1);
      }
    }
  }

  // Confetti, for a win or a cheer.
  function confetti(ctx, w, h, time) {
    for (let i = 0; i < 90; i += 1) {
      const near = noise(i + 4);
      ctx.save();
      ctx.translate(noise(i + 2) * w + Math.sin(time + i) * w * 0.02, run(time, i, 0.09) * h * 1.2 - h * 0.1);
      ctx.rotate(time * (near - 0.5) * 5 + i);
      ctx.scale(1, Math.sin(time * 4 + i));
      ctx.fillStyle = `hsla(${noise(i + 9) * 360},90%,65%,${0.45 + near * 0.45})`;
      ctx.fillRect(-h * 0.006, -h * 0.01, h * (0.006 + near * 0.008), h * 0.022);
      ctx.restore();
    }
  }

  // Checked before the first effects, so these words are more telling than theirs.
  const EFFECTS = [
    ["royal", "shehzaadi|shehzadi|shahzadi|shehzaada|princess|prince|queen|queens|king|kings|crown|royal|rani|maharani|शहज़ादी|शहजादी|रानी|ਸ਼ਹਿਜ਼ਾਦੀ|ਰਾਣੀ", royal, ["#ffe7a6", "#ffbf47"]],
    ["colours", "malang|malangi|rang|rangla|rangeeli|rangeela|holi|colour|colours|color|colors|mast|masti|deewana|deewani|diwana|मलंग|रंग|होली|मस्ती|दीवाना|ਮਲੰਗ|ਰੰਗ|ਮਸਤੀ|ਦੀਵਾਨਾ", colours, ["#ff8ac2", "#6fd8ff"]],
    ["feathers", "kasoor|galti|gunah|bewafa|bewafaai|haara|haari|haare|haareya|haarya|toota|tooti|tutt|tutteya|judaa|bichhad|bichde|lost|lose|losing|fault|blame|guilty|regret|shatter|कसूर|गलती|गुनाह|बेवफ़ा|हारा|टूटा|जुदा|ਕਸੂਰ|ਗਲਤੀ|ਬੇਵਫ਼ਾ|ਹਾਰਿਆ|ਟੁੱਟਿਆ", feathers, ["#e8ecff", "#aab4e0"]],
    ["butterflies", "butterfly|butterflies|dream|dreams|dreaming|khwab|khwaab|khwabon|khvaab|khvaabon|sapna|sapne|sapnon|supna|supne|khayal|khayaal|titli|titliyan|ख़्वाब|ख्वाब|सपना|सपने|ख़याल|तितली|ਸੁਪਨਾ|ਸੁਪਨੇ|ਖ਼ਿਆਲ|ਤਿਤਲੀ", butterflies, ["#e3c8ff", "#9fd6ff"]],
    ["shooting", "starboy|star|stars|starlight|tara|taara|taare|sitara|sitare|sitaare|wish|galaxy|तारा|तारे|सितारा|सितारे|ਤਾਰਾ|ਤਾਰੇ|ਸਿਤਾਰੇ", shooting, ["#ffffff", "#b8ccff"]],
    ["lanterns", "high|higher|highs|float|floating|fly|flying|udd|udda|uddi|udna|udaan|udari|उड़|उड़ान|ਉੱਡ|ਉਡਾਰੀ", lanterns, ["#ffe1a0", "#ff9a4c"]],
    ["bubbles", "shower|showers|bath|wet|bubble|bubbles|splash|bheege|bheegi|bheega|nahaye|भीगे|भीगी|भीगा|ਭਿੱਜ|ਭਿੱਜੀ", bubbles, ["#d8f6ff", "#ffc4ee"]],
    ["ripples", "touch|touched|touching|toca|feel|feeling|skin|chhua|chhoo|chhu|chhuaa|sparsh|ehsaas|ehsas|छुआ|छू|एहसास|ਛੂਹ|ਅਹਿਸਾਸ", ripples, ["#c9efff", "#86c9ff"]],
    ["together", "together|humraah|humrah|humsafar|saath|sang|piche|peeche|follow|beside|हमराह|हमसफ़र|साथ|संग|पीछे|ਸਾਥ|ਸੰਗ|ਪਿੱਛੇ|ਹਮਸਫ਼ਰ", together, ["#ffd2a8", "#b9d2ff"]],
    ["confetti", "inaam|ashke|jeet|jeeta|win|wins|winner|winning|celebrate|celebration|cheers|jashn|shabaash|wah|इनाम|जीत|जश्न|ਇਨਾਮ|ਜਿੱਤ|ਅਸ਼ਕੇ|ਜਸ਼ਨ", confetti, ["#ffe27a", "#ff7fb6"]],
  ].map(([name, list, draw, shine]) => [name, whole(list), draw, shine]);

  const first = window.LunaWords;
  const find = (name) => EFFECTS.find((effect) => effect[0] === name);

  window.LunaWords = {
    pick(text) {
      const found = first.pick(text);
      // A party or a fire still wins over anything here.
      if (found === "party" || found === "fire") return found;
      return EFFECTS.find((effect) => effect[1].test(text.normalize()))?.[0] ?? found;
    },
    draw: (name, ...args) => (find(name)?.[2] ?? ((...rest) => first.draw(name, ...rest)))(...args),
    shine: (name) => find(name)?.[3] ?? first.shine(name),
  };
})();
