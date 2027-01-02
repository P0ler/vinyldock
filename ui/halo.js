// Halo theme's cover views, after the reel. Full: the cover fills the window,
// its sides mirrored outwards and blurred. Card: the cover in a glass frame on
// black, glowing in its own colour. Clicking the picture goes from one to the
// other. A button swaps both for the words, which halo-lyrics.js draws.
// wave.js runs the light round the edge. Registers a scene for themes.js, so
// load before it.
(() => {
  const FONT = '"Segoe UI Variable Display", "Segoe UI", sans-serif';
  const BLACK = "#050304";
  const PROBE = 50; // The cover is measured at this size.
  const LARGEST = 1600; // And kept no larger than this.
  const GROW_MS = 600;
  const HOLD_MS = 3000; // How long the last cover stays while the next one loads.
  const SETTLE_MS = 150; // How long the window keeps one size before the pictures are remade.
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  let track = null;
  window.addEventListener("vinyldock:track", ({ detail }) => (track = detail?.title ? detail : null));

  // For when nothing is moving: themes.js draws one frame.
  const redraw = () => {
    if (document.body.dataset.theme === "halo") window.dispatchEvent(new Event("vinyldock:redraw"));
  };

  const clamp = (value, low = 0, high = 1) => Math.min(Math.max(value, low), high);
  const mix = (from, to, share) => from + (to - from) * share;

  function sized(width, height = width) {
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(width));
    canvas.height = Math.max(1, Math.round(height));
    const pen = canvas.getContext("2d");
    pen.imageSmoothingQuality = "high";
    return [canvas, pen];
  }

  // ---- Measuring the cover ----

  const probe = document.createElement("canvas");
  probe.width = probe.height = PROBE;
  const eye = probe.getContext("2d", { willReadFrequently: true });

  const linear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);

  // The measured pixels inside part of the cover, as red, green and blue from 0 to 1.
  function pixels(data, inside) {
    const out = [];
    for (let i = 0; i < PROBE * PROBE; i += 1) {
      if (!inside(i % PROBE, Math.floor(i / PROBE))) continue;
      out.push([data[i * 4] / 255, data[i * 4 + 1] / 255, data[i * 4 + 2] / 255]);
    }
    return out;
  }
  const spread = (rgb) => Math.max(...rgb) - Math.min(...rgb);

  // The mean colour of the commonest group of like pixels, or of the group that
  // is both common and vivid.
  function commonest(list, vivid) {
    const groups = new Map();
    for (const rgb of list) {
      const key = rgb.map((value) => Math.min(Math.floor(value * 8), 7)).join();
      const sum = groups.get(key) ?? [0, 0, 0, 0];
      rgb.forEach((value, n) => (sum[n] += value));
      sum[3] += 1;
      groups.set(key, sum);
    }
    const means = [...groups.values()].map(([r, g, b, count]) => ({ rgb: [r, g, b].map((v) => v / count), count }));
    const score = ({ rgb, count }) => (vivid ? (spread(rgb) > 0.25 && count > list.length * 0.01 ? count * spread(rgb) : 0) : count);
    const best = means.sort((a, b) => score(b) - score(a))[0];
    return score(best) ? best.rgb : null;
  }

  // The cover's main colour: that of its rim, or its liveliest one if the rim
  // is black, white or grey.
  function mainColour(data) {
    const all = pixels(data, () => true);
    const rim = commonest(pixels(data, (x, y) => Math.min(x, y, PROBE - 1 - x, PROBE - 1 - y) < 4));
    const rgb = spread(rim) > 0.15 ? rim : commonest(all, true);
    if (!rgb) return { hue: 230, grey: true, glow: "rgb(170 180 208 / 0.25)", tint: "rgb(170 180 208 / 0.08)" };
    const [r, g, b] = rgb;
    const max = Math.max(r, g, b);
    const range = spread(rgb);
    const light = max - range / 2;
    const turn = max === r ? (g - b) / range : max === g ? (b - r) / range + 2 : (r - g) / range + 4;
    const hue = Math.round((turn * 60 + 360) % 360);
    const saturation = clamp((range / (1 - Math.abs(2 * light - 1))) * 1.1, 0, 0.95);
    const base = `hsl(${hue} ${Math.round(saturation * 100)}% ${Math.round(clamp(light, 0.38, 0.55) * 100)}%`;
    return { hue, grey: false, glow: `${base} / 0.58)`, tint: `${base} / 0.18)` };
  }

  // How much to trim off each side. A thin printed border would show as a band once mirrored.
  function border(data) {
    const ring = (n) => {
      const list = pixels(data, (x, y) => Math.min(x, y, PROBE - 1 - x, PROBE - 1 - y) === n);
      const mean = [0, 1, 2].map((c) => list.reduce((sum, rgb) => sum + rgb[c], 0) / list.length);
      const off = (rgb) => Math.max(...rgb.map((value, c) => Math.abs(value - mean[c])));
      return { mean, flat: list.every((rgb) => off(rgb) < 0.05), off };
    };
    const first = ring(0);
    if (!first.flat) return 0;
    return [1, 2].some((n) => first.off(ring(n).mean) > 0.12) ? 0.04 : 0;
  }

  // ---- The pictures, made once for each cover or window size ----

  let source = ""; // The cover they were made from.
  let changedAt = -Infinity; // When #art last changed.
  let cover = null; // { square, feather, colour, busy, glare }
  let baked = null; // { key, sides, full, card, … }

  const art = document.getElementById("art");
  let holding = 0;
  new MutationObserver(() => {
    changedAt = performance.now();
    clearTimeout(holding);
    holding = setTimeout(redraw, HOLD_MS + 10); // To drop the last cover if no other came.
  }).observe(art, { attributeFilter: ["hidden", "src"] });

  function read(art) {
    const side = Math.min(art.naturalWidth, art.naturalHeight);
    const left = (art.naturalWidth - side) / 2;
    const top = (art.naturalHeight - side) / 2;
    eye.clearRect(0, 0, PROBE, PROBE);
    eye.drawImage(art, left, top, side, side, 0, 0, PROBE, PROBE);
    const { data } = eye.getImageData(0, 0, PROBE, PROBE);
    const trim = border(data) * side;
    const kept = side - trim * 2;

    const [square, pen] = sized(Math.min(kept, LARGEST));
    const size = square.width;
    pen.drawImage(art, left + trim, top + trim, kept, kept, 0, 0, size, size);
    // Its sides fade out, so the sharp middle melts into the blurred rest.
    const [feather, soft] = sized(size);
    soft.drawImage(square, 0, 0);
    soft.globalCompositeOperation = "destination-in";
    const fade = soft.createLinearGradient(0, 0, size, 0);
    for (const [at, alpha] of [[0, 0], [0.05, 1], [0.95, 1], [1, 0]]) fade.addColorStop(at, `rgb(0 0 0 / ${alpha})`);
    soft.fillStyle = fade;
    soft.fillRect(0, 0, size, size);

    const light = ([r, g, b]) => 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
    const mean = (list) => list.reduce((sum, value) => sum + value, 0) / list.length;
    const outer = pixels(data, (x) => x < PROBE * 0.15 || x >= PROBE * 0.85).map(([r, g, b]) => (r + g + b) / 3);
    const middle = mean(outer);
    return {
      square,
      feather,
      colour: mainColour(data),
      busy: Math.sqrt(mean(outer.map((value) => (value - middle) ** 2))) > 0.2,
      // How bright the cover is behind the title.
      glare: mean(pixels(data, (x, y) => x > PROBE * 0.3 && x < PROBE * 0.7 && y > PROBE * 0.68 && y < PROBE * 0.82).map(light)),
    };
  }

  const PLAIN = { hue: 230, grey: true, glow: "transparent", tint: "transparent" };
  const colour = () => cover?.colour ?? PLAIN;

  // Follows #art. Between songs it is hidden for a moment, and the last cover stays.
  function follow() {
    if (!art.hidden && art.complete && art.naturalWidth) {
      if (art.src === source) return;
      source = art.src;
      cover = read(art);
      baked = null;
    } else if (cover && (!track || performance.now() - changedAt > HOLD_MS)) {
      source = "";
      cover = null;
      baked = null;
    }
    // wave.js lights the edge with these: a light neighbouring colour, then the strong one.
    const { hue, grey } = colour();
    window.VinylStage = grey ? ["#f2f4fa", "#9fb0dc"] : [`hsl(${(hue + 343) % 360} 80% 65%)`, `hsl(${hue} 88% 48%)`];
  }

  let bar = 88;
  function measureBar() {
    bar = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--bar")) || 88;
  }

  // Where everything sits in each view, in CSS pixels.
  function places(w, h) {
    const frame = Math.min(h * 0.36, w * 0.8);
    const step = Math.max(h * 0.028, 18);
    // Clear of the Lyrics button on a short window.
    const artist = Math.min(h * 0.795, h - bar - 52);
    return {
      frame,
      card: { side: frame * 0.92, y: h * 0.355, radius: frame * 0.036, title: h * 0.589, titleSize: Math.max(h * 0.031, 17), artist: Math.max(h * 0.622, h * 0.589 + 20), artistSize: Math.max(h * 0.021, 13) },
      full: { side: Math.max(h * 1.08, w / 3), y: h * 0.5, radius: 0, title: artist - step, titleSize: Math.max(h * 0.024, 15), artist, artistSize: Math.max(h * 0.018, 12) },
    };
  }

  // The cover over and over, each copy a mirror of the one beside it, out of focus.
  function mirrored(w, h, side) {
    const scale = 0.25; // Blurred this far, a small picture is enough.
    const sigma = side * (cover.busy ? 0.045 : 0.022) * scale;
    const margin = Math.ceil(sigma * 3); // So the blur does not darken the rim.
    const [tiles, pen] = sized(w * scale + margin * 2, h * scale + margin * 2);
    const size = side * scale;
    pen.translate(tiles.width / 2, tiles.height / 2);
    for (let row = -1; row <= 1; row += 1) {
      for (let column = -2; column <= 2; column += 1) {
        pen.save();
        pen.translate(column * size, row * size);
        pen.scale(column % 2 ? -1 : 1, row % 2 ? -1 : 1);
        pen.drawImage(cover.square, -size / 2, -size / 2, size, size);
        pen.restore();
      }
    }
    const [sides, out] = sized(w * scale, h * scale);
    out.filter = `blur(${sigma}px)`;
    out.drawImage(tiles, -margin, -margin);
    return sides;
  }

  // Black over the foot, the sides and the top. A bright cover gets a darker foot,
  // so the white title still reads.
  function shades(w, h, title) {
    const at = clamp(title / h, 0.55, 0.95);
    const usual = (at - 0.5) * 1.44;
    const wanted = clamp(1 - (0.183 / Math.max(cover.glare, 0.01)) ** (1 / 2.2), usual, Math.max(usual, 0.55));
    const ramp = (pen, x, y, stops) => {
      const paint = pen.createLinearGradient(0, 0, x, y);
      for (const [place, alpha] of stops) paint.addColorStop(place, `rgb(0 0 0 / ${alpha})`);
      pen.fillStyle = paint;
      pen.fillRect(0, 0, w, h);
    };
    return {
      bright: wanted > usual + 0.02,
      paint(pen) {
        ramp(pen, 0, h, [[0.42, 0], [0.5, 0.03], [Math.min(0.58, at), Math.min(0.115, wanted)], [at, wanted], [1, clamp(wanted / ((at - 0.5) * 2), 0.72, 0.85)]]);
        ramp(pen, w, 0, [[0, 0.25], [0.17, 0.12], [0.37, 0], [0.63, 0], [0.83, 0.12], [1, 0.25]]);
        ramp(pen, 0, h, [[0, 0.1], [0.35, 0]]);
      },
    };
  }

  // Faint noise, so the long dark ramps do not show as bands.
  let specks = null; // The same tile for every picture.
  function grain(pen, width, height) {
    if (!specks) {
      const [tile, dots] = sized(256);
      const noise = dots.createImageData(256, 256);
      for (let i = 0; i < noise.data.length; i += 4) {
        noise.data.fill(Math.random() * 255, i, i + 3);
        noise.data[i + 3] = 255;
      }
      dots.putImageData(noise, 0, 0);
      specks = tile;
    }
    pen.setTransform(1, 0, 0, 1, 0, 0);
    pen.globalAlpha = 0.018;
    pen.fillStyle = pen.createPattern(specks, "repeat");
    pen.fillRect(0, 0, width, height);
  }

  // The framed cover with its glow. The frame is 1 / 2.8 of the picture's side.
  const CARD = 2.8;
  function framed(frame, scale) {
    const size = frame * scale;
    const [card, pen] = sized(size * CARD);
    const middle = card.width / 2;
    const box = (side, radius) => {
      pen.beginPath();
      pen.roundRect(middle - side / 2, middle - side / 2, side, side, radius);
    };
    const { glow, tint } = colour();
    box(size, size * 0.075);
    pen.save();
    pen.shadowColor = glow;
    pen.shadowBlur = size * 0.53;
    pen.shadowOffsetY = size * 0.07;
    pen.fillStyle = BLACK;
    pen.fill();
    pen.restore();
    for (const paint of [tint, "rgb(255 255 255 / 0.18)"]) {
      pen.fillStyle = paint;
      pen.fill();
    }

    const art = size * 0.92;
    pen.save();
    box(art, size * 0.036);
    pen.clip();
    pen.fillStyle = "#17181d";
    pen.fillRect(0, 0, card.width, card.width);
    if (cover) pen.drawImage(cover.square, middle - art / 2, middle - art / 2, art, art);
    pen.restore();

    // Light catches the rims from the top left. Stops run clockwise from the right.
    const rim = (side, radius, alphas) => {
      const paint = pen.createConicGradient(0, middle, middle);
      [...alphas, alphas[0]].forEach((alpha, i) => paint.addColorStop(i / 4, `rgb(255 255 255 / ${alpha})`));
      box(side - scale, radius - scale / 2);
      pen.strokeStyle = paint;
      pen.lineWidth = scale;
      pen.stroke();
    };
    rim(size, size * 0.075, [0.14, 0.2, 0.34, 0.34]);
    rim(art, size * 0.036, [0.1, 0.12, 0.22, 0.22]);
    return card;
  }

  // Blurring is too slow for every step of a resize. Until the size settles, the
  // last pictures are stretched to the window.
  let at = null; // From places(), always for the size on screen.
  let atKey = "";
  let sizedAt = -Infinity;
  let settling = 0;
  window.addEventListener("resize", () => {
    sizedAt = performance.now();
    clearTimeout(settling);
    settling = setTimeout(redraw, SETTLE_MS + 10);
  });

  function bake(w, h, scale) {
    const key = [w, h, scale].join();
    const keep = baked && (baked.key === key || performance.now() - sizedAt < SETTLE_MS);
    if (!keep || atKey !== key) {
      measureBar();
      at = places(w, h);
      atKey = key;
    }
    if (keep) return;
    baked = { key, card: framed(at.frame, scale) };
    if (!cover) return;
    const { side, title } = at.full;
    baked.sides = mirrored(w, h, side);
    baked.shade = shades(w, h, title);
    const [full, pen] = sized(w * scale, h * scale);
    pen.scale(scale, scale);
    pen.drawImage(baked.sides, 0, 0, w, h);
    pen.drawImage(cover.feather, (w - side) / 2, (h - side) / 2, side, side);
    baked.shade.paint(pen);
    // Small, as it is only drawn while the cover grows.
    const [dark, ink] = sized(w / 4, h / 4);
    ink.scale(dark.width / w, dark.height / h);
    baked.shade.paint(ink);
    baked.dark = dark;
    grain(pen, full.width, full.height);
    baked.full = full;
  }

  // ---- Which view, and the way from one to the other ----

  // cubic-bezier(.3, 0, .1, 1): the time t whose x is the share gone, then its y.
  function ease(share) {
    const curve = (a, b, t) => 3 * a * t * (1 - t) ** 2 + 3 * b * t * t * (1 - t) + t ** 3;
    let low = 0;
    let high = 1;
    for (let i = 0; i < 18; i += 1) {
      const t = (low + high) / 2;
      if (curve(0.3, 0.1, t) < share) low = t;
      else high = t;
    }
    return curve(0, 1, (low + high) / 2);
  }
  const smooth = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2);

  // A value that moves to its target, and can turn back from wherever it is.
  function glide(value) {
    let from = value;
    let to = value;
    let start = 0;
    let length = 0;
    let curve = (t) => t;
    const now = () => {
      const gone = length && !reduced.matches ? clamp((performance.now() - start) / length) : 1;
      return gone < 1 ? mix(from, to, curve(gone)) : to;
    };
    const go = (target, ms, shape = (t) => t, wait = 0) => {
      from = now();
      to = target;
      start = performance.now() + wait;
      length = ms;
      curve = shape;
    };
    return { now, go };
  }

  const VIEW_KEY = "vinyldock:halo-view";
  let words = false;
  try {
    words = localStorage.getItem(VIEW_KEY) === "lyrics";
  } catch {
    // No storage: start on the cover.
  }
  let large = true;
  const size = glide(1); // 0 is the card, 1 the full view.
  const coverAlpha = glide(words ? 0 : 1);
  const wordsAlpha = glide(words ? 1 : 0);

  const button = Object.assign(document.createElement("button"), { type: "button", className: "vd-halo-view" });
  // The canvas takes no clicks, so this clear button lies over the picture.
  const picture = Object.assign(document.createElement("button"), { type: "button", className: "vd-halo-art" });
  function label() {
    button.textContent = words ? "Cover" : "Lyrics";
    button.classList.toggle("vd-halo-under", !words && !large);
    picture.hidden = words;
    picture.classList.toggle("vd-halo-card", !large);
    picture.setAttribute("aria-label", large ? "Show the cover as a card" : "Fill the window with the cover");
  }
  button.addEventListener("click", () => {
    words = !words;
    label();
    // The words come first, then the cover goes dark behind them.
    if (words) coverAlpha.go(0, 280, smooth, 200);
    else coverAlpha.go(1, 300);
    wordsAlpha.go(words ? 1 : 0, words ? 260 : 200);
    try {
      localStorage.setItem(VIEW_KEY, words ? "lyrics" : "cover");
    } catch {
      // The choice just will not survive a restart.
    }
    redraw();
  });
  // A click that puts the Themes panel away (themes.js) does nothing else. The
  // panel is already gone by the click, so look as the button goes down.
  let dismissing = false;
  picture.addEventListener("pointerdown", () => {
    dismissing = document.getElementById("vd-panel")?.hidden === false;
  });
  picture.addEventListener("click", ({ detail }) => {
    if (dismissing && detail) return; // No detail: a key press.
    large = !large;
    label();
    size.go(large ? 1 : 0, GROW_MS, ease);
    redraw();
  });
  label();
  document.body.append(picture, button);

  // ---- Drawing ----

  // Cut to the width with an ellipsis.
  function fit(ctx, text, width) {
    if (ctx.measureText(text).width <= width) return text;
    let end = text.length;
    while (end > 1 && ctx.measureText(`${text.slice(0, end)}…`).width > width) end -= 1;
    return `${text.slice(0, end)}…`;
  }

  function names(ctx, w, p, alpha) {
    const { card, full } = at;
    const width = Math.min(w - 48, 760);
    ctx.save();
    ctx.textAlign = "center";
    ctx.fillStyle = "#fff";
    if (window.VinylOverlay || (baked.shade?.bright && p > 0)) {
      ctx.shadowColor = `rgb(0 0 0 / ${window.VinylOverlay ? 0.8 : 0.45 * p})`;
      ctx.shadowBlur = 8 * ctx.getTransform().a;
      ctx.shadowOffsetY = ctx.getTransform().a;
    }
    ctx.globalAlpha = alpha;
    ctx.font = `700 ${mix(card.titleSize, full.titleSize, p)}px ${FONT}`;
    ctx.fillText(fit(ctx, track?.title || "Nothing playing", width), w / 2, mix(card.title, full.title, p));
    ctx.globalAlpha = alpha * 0.65;
    ctx.font = `400 ${mix(card.artistSize, full.artistSize, p)}px ${FONT}`;
    ctx.fillText(fit(ctx, track?.artist ?? "", width), w / 2, mix(card.artist, full.artist, p));
    ctx.restore();
  }

  function pictures(ctx, w, h, p, alpha) {
    const { card, full, frame } = at;
    ctx.save();
    ctx.imageSmoothingQuality = "high";
    ctx.globalAlpha = alpha;
    if (p === 1) {
      ctx.drawImage(baked.full, 0, 0, w, h);
      ctx.restore();
      return;
    }
    const side = mix(card.side, full.side, p);
    const y = mix(card.y, full.y, p);
    const opened = clamp((p - 0.45) / 0.55);
    if (opened) {
      ctx.globalAlpha = alpha * opened;
      ctx.drawImage(baked.sides, 0, 0, w, h);
    }
    const shut = 1 - clamp(p / 0.35);
    if (shut) {
      const whole = frame * CARD * (side / card.side);
      ctx.globalAlpha = alpha * shut;
      ctx.drawImage(baked.card, w / 2 - whole / 2, y - whole / 2, whole, whole);
    }
    if (p) {
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(w / 2 - side / 2, y - side / 2, side, side, mix(card.radius, 0, p));
      ctx.clip();
      // The sharp sides give way to the faded ones as the blurred copies appear.
      for (const [image, share] of [[cover.square, 1 - opened], [cover.feather, 1]]) {
        ctx.globalAlpha = alpha * share;
        ctx.drawImage(image, w / 2 - side / 2, y - side / 2, side, side);
      }
      ctx.restore();
      ctx.globalAlpha = alpha * opened;
      if (opened) ctx.drawImage(baked.dark, 0, 0, w, h);
    }
    ctx.restore();
  }

  function halo(ctx, w, h) {
    follow();
    // As an overlay (themes.js) the desktop is the background, and the cover stays
    // a card: at full size it would hide it.
    const over = window.VinylOverlay;
    if (!over) {
      ctx.fillStyle = BLACK;
      ctx.fillRect(0, 0, w, h);
    }
    const shown = coverAlpha.now();
    if (shown > 0) {
      bake(w, h, ctx.getTransform().a);
      const p = cover && !over ? size.now() : 0; // Without a cover there is only the empty card.
      pictures(ctx, w, h, p, shown);
      names(ctx, w, p, shown);
    }
    const sung = wordsAlpha.now();
    if (sung > 0) {
      const { hue, grey } = colour();
      window.VinylHaloLyrics?.draw(ctx, w, h, { hue, grey }, sung);
    }
  }

  window.VinylScenes = Object.assign(window.VinylScenes || {}, { halo });
})();
