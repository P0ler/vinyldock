// The club for Kinetic Stage: the words of a line gather into one tilted poster,
// a small lead-in, one huge word and the rest below, each popping in letter by
// letter as it is sung. Load before kinetic.js.
(() => {
  const FONT = '"Segoe UI Black", "Arial Black", sans-serif';
  const PAGE = 6; // Words in one poster; a longer line makes another.
  const LETTER_MS = 34;
  const POP_MS = 260;
  const LEAVE_MS = 360;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");

  const clamp = (t) => Math.min(Math.max(t, 0), 1);
  const ease = (t) => 1 - (1 - clamp(t)) ** 3;
  const back = (t) => 1 + 2.7 * (clamp(t) - 1) ** 3 + 1.7 * (clamp(t) - 1) ** 2;
  const noise = (n) => {
    const x = Math.sin(n * 127.1 + 11.7) * 43758.5453;
    return x - Math.floor(x);
  };

  // Lead-in, huge word, the rest.
  const PALETTES = [
    ["#27bdf5", "#8076ff", "#e645d4"],
    ["#ffd84d", "#ff6b4a", "#ffffff"],
    ["#5cf2b0", "#2fc6ff", "#fff27a"],
    ["#ffffff", "#ff4f8b", "#ffb02e"],
    ["#b9f24a", "#ffffff", "#37e0d0"],
    ["#ff9de0", "#ffe066", "#8fb0ff"],
  ];
  // A little sign beside some words.
  const SIGNS = [
    [/^(love|loved|loves|heart|dil|pyaar|pyar|ishq|ਦਿਲ|ਪਿਆਰ|दिल|प्यार)$/i, "♥"],
    [/^(night|moon|raat|chand|chann|ਰਾਤ|ਚੰਨ|रात)$/i, "☾"],
    [/^(star|stars|shine|sky|dream|dreams)$/i, "★"],
    [/^(money|cash|rich|paisa|paise)$/i, "$"],
    [/^(song|music|sing|dance|party|gaana|geet)$/i, "♫"],
    [/^(sun|sunshine|summer|dhoop|dhupp)$/i, "☀"],
    [/^(queen|king|crown)$/i, "♛"],
    [/^(flower|rose|gulab|phool)$/i, "✿"],
  ];
  const signFor = (word) => {
    const bare = word.replace(/[^\p{L}\p{M}\p{N}]/gu, "");
    return SIGNS.find(([list]) => list.test(bare))?.[1] ?? "";
  };

  // The cover, shrunk and blurred once for each song, then stretched.
  const soft = document.createElement("canvas");
  soft.width = soft.height = 200;
  let softened = "";

  function backdrop(ctx, w, h, time) {
    ctx.fillStyle = "#120c22";
    ctx.fillRect(0, 0, w, h);
    const art = document.getElementById("art");
    if (art && !art.hidden && art.complete && art.naturalWidth) {
      if (art.src !== softened) {
        softened = art.src;
        const on = soft.getContext("2d");
        on.filter = "blur(9px)";
        // Drawn past the edges, so the blur has no thin rim.
        on.drawImage(art, -24, -24, 248, 248);
      }
      const side = Math.max(w, h) * (1.18 + 0.05 * Math.sin(time * 0.25));
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(soft, (w - side) / 2 + Math.sin(time * 0.17) * w * 0.03, (h - side) / 2, side, side);
    }
    ctx.fillStyle = "rgba(8,4,20,0.5)";
    ctx.fillRect(0, 0, w, h);
  }

  // Where every word of a poster goes, worked out once so nothing shifts later.
  function compose(ctx, w, h, list, seed) {
    const texts = list.map((word) => word.text.toUpperCase());
    const measure = (text) => {
      ctx.font = `900 100px ${FONT}`;
      return ctx.measureText(text).width / 100;
    };
    // The longest word is the huge one.
    const hero = texts.reduce((best, text, i) => (text.length > texts[best].length ? i : best), 0);
    const big = Math.min((w * 0.6) / Math.max(measure(texts[hero]), 0.6), h * 0.27);
    const width = Math.max(measure(texts[hero]) * big, w * 0.34);
    // The words before and after it, packed into rows no wider than it.
    const pack = (from, to, size) => {
      const rows = [];
      for (let i = from; i < to; i += 1) {
        const row = rows.at(-1);
        const wider = row ? [...row.map((j) => texts[j]), texts[i]].join(" ") : "";
        if (row && measure(wider) * size <= width * 1.04) row.push(i);
        else rows.push([i]);
      }
      return rows;
    };
    const small = Math.min(Math.max(big * 0.4, h * 0.06), h * 0.1);
    const middle = Math.min(Math.max(big * 0.5, h * 0.07), h * 0.13);
    const blocks = [
      ...pack(0, hero, small).map((row) => ({ row, size: small, tone: 0, indent: 0 })),
      { row: [hero], size: big, tone: 1, indent: 0.02 },
      ...pack(hero + 1, texts.length, middle).map((row, i) => ({ row, size: middle, tone: 2, indent: 0.05 + i * 0.05 })),
    ];
    const tall = blocks.reduce((sum, block) => sum + block.size * 1.04, 0);
    const squeeze = Math.min(1, (h * 0.66) / tall);
    let y = h * 0.46 - (tall * squeeze) / 2;
    const placed = [];
    for (const block of blocks) {
      const size = block.size * squeeze;
      y += size * 1.04;
      ctx.font = `900 ${size}px ${FONT}`;
      let x = w / 2 - (width * squeeze) / 2 + width * squeeze * block.indent;
      for (const i of block.row) {
        placed[i] = { text: texts[i], x, y: y - size * 0.18, size, tone: block.tone, width: ctx.measureText(texts[i]).width };
        x += placed[i].width + size * 0.26;
      }
    }
    return {
      placed,
      born: [],
      colors: PALETTES[Math.floor(noise(seed + 3) * PALETTES.length)],
      tilt: (noise(seed + 7) - 0.5) * 0.15,
      sign: signFor(list[hero].text),
      hero,
    };
  }

  // One word, its letters popping up one after another.
  function word(ctx, place, color, age) {
    ctx.save();
    ctx.translate(place.x, place.y);
    ctx.font = `900 ${place.size}px ${FONT}`;
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    ctx.fillStyle = color;
    ctx.shadowColor = "rgba(0,0,0,0.45)";
    ctx.shadowBlur = place.size * 0.12;
    ctx.shadowOffsetY = place.size * 0.06;
    // Scripts whose letters join must be drawn whole.
    const parts = /^[\p{Script=Latin}\p{Script=Common}]+$/u.test(place.text) ? [...place.text] : [place.text];
    let before = "";
    parts.forEach((part, i) => {
      const t = clamp((age - i * LETTER_MS) / POP_MS);
      const x = ctx.measureText(before).width;
      before += part;
      if (t <= 0) return;
      const half = ctx.measureText(part).width / 2;
      const grow = 0.35 + 0.65 * back(t);
      ctx.save();
      ctx.globalAlpha *= ease(t * 2);
      ctx.translate(x + half, (1 - ease(t)) * place.size * 0.35);
      ctx.scale(grow, grow);
      ctx.fillText(part, -half, 0);
      ctx.restore();
    });
    ctx.restore();
  }

  function poster(ctx, w, h, page, now, alpha, zoom) {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(w / 2, h * 0.46);
    ctx.rotate(page.tilt);
    ctx.scale(zoom, zoom);
    ctx.translate(-w / 2, -h * 0.46);
    page.placed.forEach((place, i) => {
      if (page.born[i] === undefined) return;
      word(ctx, place, page.colors[place.tone], reduced.matches ? 1e4 : now - page.born[i]);
    });
    const hero = page.placed[page.hero];
    if (page.sign && page.born[page.hero] !== undefined) {
      const age = now - page.born[page.hero];
      const beat = reduced.matches ? 1 : back((age - 260) / 300) * (1 + 0.07 * Math.sin(age / 170));
      ctx.fillStyle = page.colors[1];
      ctx.font = `900 ${hero.size * 0.6}px ${FONT}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.translate(hero.x + hero.width + hero.size * 0.45, hero.y - hero.size * 0.45);
      ctx.scale(Math.max(beat, 0), Math.max(beat, 0));
      ctx.fillText(page.sign, 0, 0);
    }
    ctx.restore();
  }

  let shown = null; // { key, page, since }
  let left = null; // { page, at }

  // `list` is the line's words with their start times; `elapsed` is into the line.
  function draw(ctx, w, h, time, list, elapsed, seed) {
    const now = performance.now();
    const sung = reduced.matches ? list.length - 1 : Math.max(list.findLastIndex((one) => one.at <= elapsed), 0);
    const turn = Math.floor(sung / PAGE);
    const part = list.slice(turn * PAGE, (turn + 1) * PAGE);
    const key = `${seed}|${turn}|${w}x${h}|${part.map((one) => one.text).join(" ")}`;
    if (key !== shown?.key) {
      if (shown) left = { page: shown.page, at: now };
      shown = { key, since: now, page: compose(ctx, w, h, part, seed + turn) };
    }
    const { page, since } = shown;
    for (let i = 0; i <= sung - turn * PAGE; i += 1) page.born[i] ??= now;
    backdrop(ctx, w, h, time);
    // The last poster rushes past as the new one comes.
    const gone = left ? (now - left.at) / LEAVE_MS : 1;
    if (gone < 1 && !reduced.matches) poster(ctx, w, h, left.page, now, (1 - gone) ** 2, 1 + ease(gone) * 0.45);
    else left = null;
    const zoom = reduced.matches ? 1 : 0.97 + Math.min(now - since, 4000) * 0.000018;
    poster(ctx, w, h, page, now, 1, zoom);
  }

  window.VinylClub = { draw };
})();
