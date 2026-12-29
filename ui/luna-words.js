// What Luna shows for some words of a line: flames, or shapes drifting in a
// wash of colour: hearts, butterflies, blossoms, notes and so on. Load before luna.js.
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

  // The rest are made as the hearts are: a wash of one colour, and solid shapes
  // in two shades of it, the near ones larger, brighter and faster.
  function stream(ctx, w, h, time, { at, wash, dir, size, speed, count = 46, turn = 0.25 }, shape) {
    glow(ctx, w * at[0], h * at[1], w * 0.7, h * 0.7, wash);
    for (let i = 0; i < count; i += 1) {
      const near = noise(i);
      const gone = (noise(i + 1) * h * 1.2 + time * h * speed * (0.5 + near * 1.2)) % (h * 1.2);
      const y = dir > 0 ? gone - h * 0.1 : h * 1.1 - gone;
      const x = noise(i + 2) * w + Math.sin(time * (0.6 + near) + i) * w * 0.02;
      const r = w * (0.005 + near * near * 0.018) * size;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(Math.sin(time + i) * turn);
      ctx.scale(r, r);
      ctx.globalAlpha = 0.25 + near * 0.6;
      shape(i, near);
      ctx.restore();
    }
  }

  const fill = (ctx, color, path) => {
    ctx.fillStyle = color;
    ctx.fill(path);
  };

  const WING = new Path2D("M0 0 C0.4 -1.5 1.7 -1.1 1.1 -0.1 C1.3 0.7 0.4 1.1 0 0.15 Z");
  function butterflies(ctx, w, h, time) {
    const how = { at: [0.6, 0.85], wash: "rgba(120,80,255,0.55)", dir: -1, size: 1.3, speed: 0.06, count: 30, turn: 0.4 };
    stream(ctx, w, h, time, how, (i, near) => {
      const open = 0.3 + 0.7 * Math.abs(Math.sin(time * (5 + near * 4) + i));
      for (const side of [-1, 1]) {
        ctx.save();
        ctx.scale(side * open, 1);
        fill(ctx, i % 3 ? "#a983ff" : "#8fd0ff", WING);
        ctx.restore();
      }
      ctx.fillStyle = "#f1eaff";
      ctx.fillRect(-0.07, -0.45, 0.14, 0.95);
    });
  }

  const PETAL = new Path2D("M0 0 C-0.75 -0.35 -0.65 -1.2 -0.18 -1.15 L0 -0.95 L0.18 -1.15 C0.65 -1.2 0.75 -0.35 0 0 Z");
  function blossoms(ctx, w, h, time) {
    const how = { at: [0.35, 0.15], wash: "rgba(255,80,170,0.5)", dir: 1, size: 1.15, speed: 0.05, turn: 1.4 };
    stream(ctx, w, h, time, how, (i) => {
      const colour = ["#ff7fb8", "#ffc4dc", "#ffa35c"][i % 3];
      for (let petal = 0; petal < 5; petal += 1) {
        fill(ctx, colour, PETAL);
        ctx.rotate((Math.PI * 2) / 5);
      }
      ctx.fillStyle = "#ffe27a";
      ctx.beginPath();
      ctx.arc(0, 0, 0.26, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  const NOTE = new Path2D(
    "M-0.05 0.7 A0.45 0.34 -0.35 1 1 -0.06 0.66 L-0.06 -1.2 C0.2 -0.7 0.95 -0.65 0.75 0.15 C0.7 -0.35 0.3 -0.45 0.12 -0.5 L0.12 0.7 Z",
  );
  const PAIR = new Path2D(
    "M-0.55 0.75 A0.4 0.3 -0.35 1 1 -0.56 0.72 L-0.55 -0.9 L1.05 -1.2 L1.05 0.45 A0.4 0.3 -0.35 1 1 0.89 0.42 L0.89 -0.7 L-0.39 -0.46 L-0.39 0.75 Z",
  );
  function notes(ctx, w, h, time) {
    const how = { at: [0.4, 0.9], wash: "rgba(160,60,255,0.55)", dir: -1, size: 1.2, speed: 0.08 };
    stream(ctx, w, h, time, how, (i) => fill(ctx, ["#c9a2ff", "#ffffff", "#7fe0ff"][i % 3], i % 2 ? NOTE : PAIR));
  }

  const CROWN = new Path2D("M-1 0.45 L-1.15 -0.65 L-0.5 -0.1 L0 -0.95 L0.5 -0.1 L1.15 -0.65 L1 0.45 Z M-1 0.6 H1 V0.9 H-1 Z");
  function crowns(ctx, w, h, time) {
    const how = { at: [0.4, 0.95], wash: "rgba(230,160,20,0.55)", dir: -1, size: 1.2, speed: 0.05, count: 34 };
    stream(ctx, w, h, time, how, (i) => {
      const colour = i % 3 ? "#ffcb45" : "#fff0b8";
      fill(ctx, colour, CROWN);
      for (const [x, y] of [[-1.15, -0.72], [0, -1.04], [1.15, -0.72]]) {
        ctx.beginPath();
        ctx.arc(x, y, 0.18, 0, Math.PI * 2);
        ctx.fill();
      }
    });
  }

  const MOON = new Path2D("M0.35 -1.1 A1.15 1.15 0 1 0 0.35 1.1 A1.35 1.35 0 0 1 0.35 -1.1 Z");
  const STAR = new Path2D(
    "M0 -1 L0.24 -0.32 L0.95 -0.31 L0.38 0.12 L0.59 0.81 L0 0.4 L-0.59 0.81 L-0.38 0.12 L-0.95 -0.31 L-0.24 -0.32 Z",
  );
  function moons(ctx, w, h, time) {
    const how = { at: [0.35, 0.2], wash: "rgba(60,100,255,0.55)", dir: -1, size: 1.1, speed: 0.025 };
    stream(ctx, w, h, time, how, (i) => fill(ctx, i % 3 ? "#cdd8ff" : "#fff1b8", i % 6 ? STAR : MOON));
  }

  const DROP = new Path2D("M0 -1.5 C0.25 -0.8 0.85 -0.25 0.85 0.3 C0.85 1.4 -0.85 1.4 -0.85 0.3 C-0.85 -0.25 -0.25 -0.8 0 -1.5 Z");
  function teardrops(ctx, w, h, time) {
    const how = { at: [0.45, 0.1], wash: "rgba(40,120,255,0.5)", dir: 1, size: 0.8, speed: 0.16, turn: 0.04 };
    stream(ctx, w, h, time, how, (i) => fill(ctx, i % 3 ? "#5fa8ff" : "#bfe0ff", DROP));
  }

  // The two halves of a heart, split down the same jagged line.
  const HALVES = [-1, 1].map((side) => [
    side,
    new Path2D(`M0 -0.55 C${side * 0.8} -1.5 ${side * 1.8} -0.3 0 1 L-0.18 0.45 L0.2 0.05 L-0.14 -0.25 Z`),
  ]);
  function broken(ctx, w, h, time) {
    const how = { at: [0.4, 0.9], wash: "rgba(150,40,90,0.6)", dir: 1, size: 1.15, speed: 0.045, turn: 0.5 };
    stream(ctx, w, h, time, how, (i) => {
      for (const [side, half] of HALVES) {
        ctx.save();
        ctx.translate(side * 0.16, 0);
        ctx.rotate(side * 0.14);
        fill(ctx, i % 3 ? "#d4486f" : "#8d8fb8", half);
        ctx.restore();
      }
    });
  }

  // Paper planes climbing, for flying.
  const NEAR_WING = new Path2D("M1.5 -0.7 L-1.3 -0.15 L-0.35 0.2 Z");
  const FAR_WING = new Path2D("M1.5 -0.7 L-0.35 0.2 L-0.15 0.95 L0.2 0.4 L0.75 0.65 Z");
  function planes(ctx, w, h, time) {
    const how = { at: [0.6, 0.2], wash: "rgba(0,170,220,0.5)", dir: -1, size: 1.3, speed: 0.07, count: 30, turn: 0.15 };
    stream(ctx, w, h, time, how, (i) => {
      fill(ctx, i % 3 ? "#eafaff" : "#ffe3a8", NEAR_WING);
      fill(ctx, i % 3 ? "#8ed4ee" : "#e9a95c", FAR_WING);
    });
  }

  // In order: the first whose word is in the line wins, so the words that say most
  // about a line come first and the very common ones later. `shine` colours letters.
  const EFFECTS = [
    ["notes", "party|parties|partying|disco|dance|dances|danced|dancing|dancer|club|clubbing|dj|beat|bass|drink|drinks|drunk|bottle|bottles|vibe|vibes|floor|nach|nachna|nache|naach|nachdi|nachda|gidha|gidda|bhangra|peg|sharab|daru|daaru|botal|thumka|thumke|नाच|नाचे|पार्टी|डिस्को|शराब|ठुमका|ਨੱਚ|ਨੱਚਦੀ|ਪਾਰਟੀ|ਡਿਸਕੋ|ਭੰਗੜਾ|ਗਿੱਧਾ|ਦਾਰੂ|ਪੈੱਗ", notes, ["#c3adff", "#8fd6ff"]],
    ["fire", "fire|fires|burn|burns|burned|burning|flame|flames|hot|heat|smoke|blaze|lit|aag|agg|jalna|jala|jale|jalaa|dhuan|garmi|sek|आग|जले|जला|धुआं|गर्मी|ਅੱਗ|ਸੇਕ|ਧੂੰਆਂ|ਗਰਮੀ", fire, ["#ffd36b", "#ff8a3c"]],
    ["crowns", "shehzaadi|shehzadi|shahzadi|princess|prince|maharani|शहज़ादी|शहजादी|ਸ਼ਹਿਜ਼ਾਦੀ|gold|golden|diamond|diamonds|crown|king|kings|queen|royal|boss|legend|shine|shining|bling|chain|sona|sone|gehne|jhumka|jhumke|jhanjar|kangna|taj|badshah|raja|rani|sardar|sardari|jatt|jutt|sher|सोना|सोने|राजा|रानी|झुमका|बादशाह|ताज|ਸੋਨਾ|ਸੋਨੇ|ਜੱਟ|ਸਰਦਾਰ|ਸਰਦਾਰੀ|ਰਾਜਾ|ਰਾਣੀ|ਝੁਮਕਾ|ਝਾਂਜਰ|ਸ਼ੇਰ", crowns, ["#ffe08a", "#ffc23c"]],
    ["broken", "broken|kasoor|galti|bewafa|haara|haari|haareya|toota|tooti|tutt|judaa|judaai|judai|goodbye|alone|lonely|lost|regret|कसूर|गलती|बेवफ़ा|हारा|टूटा|जुदा|जुदाई|ਕਸੂਰ|ਬੇਵਫ਼ਾ|ਟੁੱਟਿਆ|ਜੁਦਾਈ", broken, ["#ffb8cc", "#d4486f"]],
    ["teardrops", "rain|rains|raining|rainy|cry|cries|crying|cried|tear|tears|sad|pain|hurt|baarish|barish|meeh|sawan|saawan|rona|roya|royi|ronda|rondi|aansu|hanju|dard|gham|tanha|बारिश|सावन|रोना|रोया|आंसू|दर्द|ग़म|गम|तन्हा|ਬਾਰਿਸ਼|ਮੀਂਹ|ਰੋਣਾ|ਹੰਝੂ|ਦਰਦ|ਗ਼ਮ", teardrops, ["#d4ebff", "#5fa8ff"]],
    ["butterflies", "butterfly|butterflies|dream|dreams|dreaming|khwab|khwaab|khwabon|khvaab|khvaabon|sapna|sapne|sapnon|supna|supne|khayal|khayaal|titli|titliyan|ख़्वाब|ख्वाब|सपना|सपने|ख़याल|तितली|ਸੁਪਨਾ|ਸੁਪਨੇ|ਤਿਤਲੀ", butterflies, ["#e3c8ff", "#8fd0ff"]],
    ["moons", "night|nights|tonight|midnight|moon|moonlight|star|stars|starboy|sleep|raat|raatein|raatan|chand|chaand|chann|chandni|chandani|tara|taare|sitare|sitara|neend|रात|चाँद|चांद|चाँदनी|तारे|सितारे|नींद|ਰਾਤ|ਰਾਤਾਂ|ਚੰਨ|ਤਾਰੇ|ਨੀਂਦ", moons, ["#fff1b8", "#a8c4ff"]],
    ["blossoms", "malang|rangla|rangeeli|holi|colour|colours|color|colors|मलंग|होली|ਮਲੰਗ|flower|flowers|rose|roses|bloom|garden|spring|petal|petals|phool|phul|gulab|gulaab|bahaar|bahar|rang|rangeela|khushbu|mehndi|फूल|गुलाब|बहार|रंग|खुशबू|मेहंदी|ਫੁੱਲ|ਗੁਲਾਬ|ਬਹਾਰ|ਰੰਗ|ਮਹਿੰਦੀ|ਖੁਸ਼ਬੂ", blossoms, ["#ffc1dc", "#ffb04d"]],
    ["planes", "sky|skies|fly|flying|flew|high|higher|float|floating|bird|birds|wings|free|freedom|aasman|aasmaan|asman|udd|udna|udaan|udari|panchhi|parinda|hawa|hawaa|आसमान|उड़|उड़ान|पंछी|परिंदा|हवा|ਅਸਮਾਨ|ਉੱਡ|ਉਡਾਰੀ|ਪੰਛੀ|ਹਵਾ", planes, ["#eafaff", "#6fd8ff"]],
    ["love", "love|loved|loves|loving|lover|heart|hearts|heartbeat|kiss|kisses|baby|darling|honey|sweetheart|crush|romance|forever|dil|dila|pyaar|pyar|ishq|ishaq|mohabbat|muhabbat|aashiqui|aashiq|sanam|saajna|sajna|sajan|sajjna|jaan|jaaneman|soniye|sohniye|sohneya|sohni|heeriye|heer|ranjha|mahiya|mahi|yaara|balliye|jatti|mutiyaar|प्यार|दिल|इश्क|इश्क़|मोहब्बत|सनम|सजना|साजना|जान|सोणिये|माही|ਪਿਆਰ|ਦਿਲ|ਇਸ਼ਕ|ਮੁਹੱਬਤ|ਸੱਜਣਾ|ਸੋਹਣੀਏ|ਸੋਹਣਿਆ|ਮਾਹੀ|ਹੀਰੀਏ|ਬੱਲੀਏ|ਜੱਟੀ|ਮੁਟਿਆਰ", love, ["#ffb3cd", "#ff7aa8"]],
  ].map(([name, list, draw, shine]) => [name, whole(list), draw, shine]);
  const find = (name) => EFFECTS.find((effect) => effect[0] === name);

  window.LunaWords = {
    pick: (text) => EFFECTS.find((effect) => effect[1].test(text.normalize()))?.[0] ?? null,
    draw: (name, ...args) => find(name)[2](...args),
    shine: (name) => find(name)[3],
  };
})();
