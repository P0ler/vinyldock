// The words of Halo's lyrics view. Two or three at a time blur in letter by letter
// from below, flash the cover's colour and settle; the finished row then lifts,
// shrinks and dissolves while the next one arrives under it. Load before halo.js.
(() => {
  const FONT = '"Segoe UI Variable Display", "Segoe UI Semibold", "Segoe UI", "Nirmala UI", sans-serif';
  const TIGHT = -0.038; // Letter spacing. This and every length below is in font sizes.
  const SPACE = 0.01; // Added to a normal space.
  const BOLDER = 0.015; // An outline: Windows has no weight between 600 and 700.
  const ICON_GAP = 0.2;
  const SLOT = 0.45; // The two rows' middles sit this far under and over the window's.
  const CAP = 0.35; // From the baseline up to the middle of the capitals.
  const SMALL = 0.86; // A finished row's scale.
  const WIDEST = 0.86; // Of the window.

  // Milliseconds.
  const SHOW = 200;
  const SHARPEN = 340;
  const RISE = 560;
  const AHEAD = 180; // An icon comes this long before its word.
  const LIFT = 340;
  const LEAD = 110; // A row is up this long before the next one starts.
  const FADE = 1050;
  const HOLD = 2500; // How long a sung row waits for the next before leaving anyway.

  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  const clamp = (x, low = 0, high = 1) => Math.min(Math.max(x, low), high);
  const out = (x, power = 3) => 1 - (1 - clamp(x)) ** power;
  const inOut = (x) => (x < 0.5 ? 4 * x ** 3 : 1 - (2 - 2 * x) ** 3 / 2);
  const side = (i) => (Math.abs(Math.sin(i * 12.9898 + 4.1) * 43758.5453) % 1 < 0.5 ? -1 : 1);

  // ---- The line being sung, and the song's clock ----

  let line = null; // { text, words, startMs, endMs, rows, key }
  let before = null; // The line it followed.
  let clock = 0; // Song position at clockAt.
  let clockAt = 0;
  let playing = false;
  let song = "";

  // With reduced motion nothing calls for another frame (see themes.js).
  const redraw = () => {
    if (document.body.dataset.theme === "halo") window.dispatchEvent(new Event("vinyldock:redraw"));
  };

  const live = (now) => clock + (playing ? now - clockAt : 0);

  window.addEventListener("vinyldock:line", ({ detail }) => {
    const now = performance.now();
    if (!detail?.text) {
      // A rest: the last row leaves by itself, unless this is a jump to elsewhere.
      if (line && (!playing || live(now) < line.endMs - 600)) line = before = null;
      return;
    }
    // Players report the position a little unevenly, so small corrections are eased in.
    const off = detail.positionMs - live(now);
    const jump = !line || Math.abs(off) > 400 || !detail.playing;
    clock = jump ? detail.positionMs : live(now) + off * 0.2;
    clockAt = now;
    playing = detail.playing;
    if (line?.startMs === detail.startMs && line.text === detail.text) {
      // A seek inside the line can land on another of its rows.
      if (reduced.matches && Math.abs(off) > 400) redraw();
      return;
    }
    const follows = line && detail.startMs > line.startMs && Math.abs(detail.startMs - line.endMs) < 1500;
    before = follows ? line : null;
    const { text, words, startMs, endMs } = detail;
    line = { text, words, startMs, endMs };
  });
  window.addEventListener("vinyldock:track", ({ detail }) => {
    const key = detail?.title ? `${detail.title}|${detail.artist}` : "";
    if (key !== song) line = before = null;
    song = key;
    if (line && detail.playing !== playing) {
      const now = performance.now();
      clock = live(now);
      clockAt = now;
      playing = Boolean(detail.playing);
    }
  });

  // ---- Words, their letters and when each is sung ----

  const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });
  const dictionary = new Intl.Segmenter(undefined, { granularity: "word" });
  const split = (text) => Array.from(graphemes.segment(text), ({ segment }) => segment);
  // Only these look right with the letters pulled together.
  const SEPARATE = /^[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}\p{Script=Common}\p{Script=Inherited}]*$/u;
  // Right to left, and their letters change shape with their neighbours.
  const WHOLE = /[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}]/u;
  const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;

  function wordsOf(text) {
    const words = [];
    for (const raw of text.split(/\s+/).filter(Boolean)) {
      if (!UNSPACED.test(raw)) {
        words.push({ text: raw });
        continue;
      }
      // No spaces in these scripts: join dictionary words into pieces of a few letters.
      let piece = "";
      let joined = false;
      const add = () => {
        if (piece) words.push({ text: piece, joined });
        joined = true;
        piece = "";
      };
      for (const { segment } of dictionary.segment(raw)) {
        if (piece && split(piece + segment).length > 4) add();
        piece += segment;
      }
      add();
    }
    return words;
  }

  // Gives each word its start and length, from the timed words when there are any.
  function time(words, { words: timed, startMs, endMs }) {
    const length = words.reduce((sum, word) => sum + word.text.length, 0);
    let at;
    if (timed?.length) {
      const sizes = timed.map((word) => word.text.replace(/\s+/g, "").length);
      const scale = sizes.reduce((sum, size) => sum + size, 0) / length;
      at = (letters) => {
        let rest = letters * scale + 1e-6;
        let i = 0;
        while (i < timed.length - 1 && rest >= sizes[i]) rest -= sizes[i++];
        const until = timed[i + 1]?.timeMs ?? endMs;
        return timed[i].timeMs + clamp(rest / Math.max(sizes[i], 1)) * clamp(until - timed[i].timeMs, 0, 600);
      };
    } else {
      // Only the line is timed, so a likely pace is assumed.
      const whole = endMs - startMs;
      const span = Math.min(whole * 0.92, clamp(whole * 0.6, length * 95, length * 150));
      at = (letters) => startMs + (span * letters) / length;
    }
    let letters = 0;
    let last = startMs;
    for (const word of words) {
      word.at = last = Math.max(at(letters), last);
      letters += word.text.length;
    }
    words.forEach((word, i) => (word.lasts = clamp((words[i + 1]?.at ?? endMs) - word.at, 60, 600)));
  }

  // Two or three words to a row, the longer rows first.
  function share(words) {
    const rows = [];
    for (let left = Math.ceil(words.length / 3), i = 0; left > 0; left -= 1) {
      const count = Math.ceil((words.length - i) / left);
      rows.push(words.slice(i, (i += count)));
    }
    return rows;
  }

  // ---- Layout ----

  const ruler = document.createElement("canvas").getContext("2d");
  const fontOf = (em) => `600 ${em}px ${FONT}`;
  const spacing = (text, em) => (SEPARATE.test(text) ? `${TIGHT * em}px` : "0px");
  function measure(text, em, like = text) {
    ruler.font = fontOf(em);
    ruler.letterSpacing = spacing(like, em);
    return ruler.measureText(text).width;
  }

  // What the icons that are clearly not square cover of their square, in hundredths:
  // left, top, right, bottom. Reading it off the drawings would stall the first frames.
  const COVERS = {
    heart: [5, 9, 95, 92], heartbreak: [5, 9, 95, 89], masks: [2, 18, 98, 81], sparkle: [3, 1, 93, 99], fire: [16, 5, 84, 97],
    tear: [18, 5, 82, 96], rain: [15, 9, 87, 96], cloud: [8, 17, 94, 80], bolt: [15, 3, 85, 98],
    wave: [4, 14, 96, 90], butterfly: [5, 14, 95, 86], bird: [4, 6, 98, 82], rocket: [4, 14, 84, 96],
    car: [4, 20, 96, 82], lock: [14, 4, 86, 95], phone: [24, 3, 76, 97], letter: [4, 18, 96, 82],
    eye: [2, 16, 98, 84], lips: [2, 20, 98, 82], ghost: [14, 4, 86, 95], bulb: [14, 4, 86, 99],
    mic: [14, 3, 86, 98], ring: [18, 4, 82, 96], infinity: [0, 25, 100, 75],
  };
  // An icon stands as tall as a letter's whole line, a heart a little less.
  function shape(name) {
    const [left, top, right, bottom] = COVERS[name] ?? [5, 5, 95, 95];
    const wide = (right - left) / 100;
    const high = (bottom - top) / 100;
    const size = name.startsWith("heart") ? 0.76 / high : Math.min(1 / high, 1.5 / wide, 1.55);
    return { size, width: wide * size, x: (0.5 - (left + right) / 200) * size, y: (0.5 - (top + bottom) / 200) * size };
  }

  // One row of words at their final places, x from the row's middle.
  function row(words, em, width) {
    const [found] = window.VinylHaloWords?.pick(words.map((word) => word.text)) ?? [];
    const icon = found ? { word: found[0], name: found[1], ...shape(found[1]) } : null;
    const set = (size) => {
      const space = measure(" ", size, "a") + SPACE * size;
      let x = 0;
      const places = words.map((word, i) => {
        if (i && !word.joined) x += space;
        const place = { x };
        if (icon?.word === i) {
          // The space before already holds most of the gap.
          x += icon.width * size + ICON_GAP * size;
          place.x = x;
        }
        x += measure(word.text, size);
        return place;
      });
      return { places, wide: x - (SEPARATE.test(words.at(-1).text) ? TIGHT * size : 0) };
    };
    let { places, wide } = set(em);
    if (wide > width && words.length > 1) {
      // Too wide: two rows, parted at the word nearest the middle.
      let cut = 1;
      for (let i = 2; i < words.length; i += 1) {
        if (Math.abs(places[i].x - wide / 2) < Math.abs(places[cut].x - wide / 2)) cut = i;
      }
      return [...row(words.slice(0, cut), em, width), ...row(words.slice(cut), em, width)];
    }
    if (wide > width) {
      em *= width / wide;
      ({ places, wide } = set(em));
    }

    // Right to left rows are the same row mirrored, each word keeping its own shape.
    const mirrored = words.some((word) => WHOLE.test(word.text));
    const centre = (x, w) => (mirrored ? wide / 2 - x - w / 2 : x + w / 2 - wide / 2);
    const made = { em, wide, words: [] };
    let count = 0;
    words.forEach((word, i) => {
      const has = icon?.word === i;
      const ahead = has ? Math.min(AHEAD, word.lasts / 2) : 0;
      const at = word.at + ahead;
      const lasts = Math.max(word.lasts - ahead, 40);
      const parts = WHOLE.test(word.text) ? [word.text] : split(word.text);
      const step = clamp((0.7 * lasts) / parts.length, 20, 45);
      const span = parts.length === 1 ? Math.min(0.7 * lasts, word.text.length * 45) : step;
      if (has) {
        const w = icon.width * em;
        const x = centre(places[i].x - ICON_GAP * em - w, w);
        made.words.push({ glyphs: [{ icon, text: "", x, width: w, at: word.at, span: 260, i: count++ }], icon: true });
      }
      const full = measure(word.text, em);
      let prefix = "";
      let from = 0;
      const glyphs = parts.map((text, j) => {
        prefix += text;
        const to = measure(prefix, em, word.text);
        const glyph = { text, like: word.text, x: centre(places[i].x + from, to - from), width: to - from, at: at + j * step, span, i: count++ };
        from = to;
        return glyph;
      });
      made.words.push({ text: word.text, x: centre(places[i].x, full), width: full, glyphs });
    });
    made.start = made.words[0].glyphs[0].at;
    made.end = made.words.at(-1).glyphs.at(-1).at;
    // When every letter and icon has its last colour and has stopped moving.
    for (const word of made.words) word.settled = word.glyphs.at(-1).at + (word.icon ? 1130 : 600 + word.glyphs[0].span);
    made.settled = Math.max(...made.words.map((word) => word.settled));
    return [made];
  }

  function layout(one, w, em) {
    const key = `${w}|${em}|${Boolean(window.VinylHaloWords)}`;
    if (one.key === key) return one.rows;
    one.key = key;
    const words = wordsOf(one.text);
    time(words, one);
    one.rows = share(words).flatMap((some) => row(some, em, w * WIDEST));
    one.rows.forEach((made, i) => {
      const next = one.rows[i + 1]?.start ?? one.endMs;
      // Normally done just as the next row starts; with no time for that, a bit after.
      made.lift = Math.max(next - LIFT - LEAD, Math.min(made.end + 40, next - 180), made.start + 100);
      made.lifted = Math.max(Math.min(made.lift + LIFT, next + 40), made.lift + 160);
      made.fade = next;
      if (next - made.end > HOLD + LIFT) {
        made.lift = made.end + HOLD;
        made.lifted = made.fade = made.lift + LIFT;
      }
    });
    return one.rows;
  }

  // ---- Colours ----

  function rgb(hue, saturation, light) {
    const a = saturation * Math.min(light, 1 - light);
    return [0, 8, 4].map((n) => {
      const k = (n + hue / 30) % 12;
      return 255 * (light - a * clamp(Math.min(k - 3, 9 - k), -1, 1));
    });
  }
  const css = (c) => `rgb(${c.map(Math.round).join(" ")})`;
  const mix = (a, b, t) => a.map((value, i) => value + (b[i] - value) * t);
  const lightness = ([r, g, b]) => 0.2126 * (r / 255) ** 2.2 + 0.7152 * (g / 255) ** 2.2 + 0.0722 * (b / 255) ** 2.2;

  let inks = null;
  function colours(hue, grey) {
    const key = grey ? "grey" : Math.round(hue);
    if (inks?.key === key) return inks;
    forget(); // Pictures in the last colour are of no more use.
    const fresh = grey ? [242, 244, 250] : rgb(key, 0.98, 0.76);
    let sung = grey ? [159, 176, 220] : rgb(key, 0.9, 0.51);
    // Blue and violet are far darker than red at the same lightness.
    for (let l = 0.53; lightness(sung) < 0.19 && l < 0.76; l += 0.02) sung = rgb(key, 0.9, l);
    const settled = fresh.map((value) => value * 0.78);
    const rest = sung.map((value) => value * 0.82);
    const lit = mix(fresh, sung, 0.35); // An icon never gets as pale as the words.
    inks = {
      key,
      sung,
      settled,
      rest,
      fresh,
      // Milliseconds after a letter is sung, and its colour then.
      text: [[0, fresh], [240, fresh], [330, sung], [380, sung], [520, settled]],
      icon: [[0, rest], [240, rest], [380, sung], [540, lit], [640, lit], [800, sung], [1000, rest]],
    };
    return inks;
  }
  function inkAt(stops, age) {
    const next = stops.findIndex(([at]) => at > age);
    if (next === 0) return stops[0][1];
    if (next < 0) return stops.at(-1)[1];
    const [from, a] = stops[next - 1];
    const [to, b] = stops[next];
    const t = (age - from) / (to - from);
    return mix(a, b, t * t * (3 - 2 * t));
  }
  // The band of colour inside one letter: its left edge is `span` ahead of its right.
  function paint(ctx, stops, age, span, width, tilt = 0) {
    if (age - span / 2 >= stops.at(-1)[0]) return css(stops.at(-1)[1]);
    if (age + span / 2 <= 160) return css(stops[0][1]);
    const fill = ctx.createLinearGradient(-width / 2, -width * tilt, width / 2, width * tilt);
    const count = clamp(Math.ceil(span / 50), 1, 8);
    for (let i = 0; i <= count; i += 1) fill.addColorStop(i / count, css(inkAt(stops, age + span * (0.5 - i / count))));
    return fill;
  }

  // ---- Blurred pictures ----

  // Blurring every letter on every frame is slow. Each is blurred once at these
  // strengths, and anything between is a mix of its two neighbours.
  const LEVELS = [0, 0.014, 0.03, 0.05, 0.075, 0.105, 0.145, 0.19];
  const pictures = new Map();
  const MOST = 16e6; // Pixels kept in all, at four bytes each.
  let held = 0;
  let dpr = 1;

  function drop(id) {
    const { canvas } = pictures.get(id);
    held -= canvas.width * canvas.height;
    canvas.width = 0; // Frees its memory now, not at some later collection.
    pictures.delete(id);
  }
  function forget() {
    for (const id of [...pictures.keys()]) drop(id);
  }
  new MutationObserver(() => {
    if (document.body.dataset.theme !== "halo") forget();
  }).observe(document.body, { attributeFilter: ["data-theme"] });

  function picture(key, width, height, em, level, draw) {
    const sigma = LEVELS[level] * em * dpr;
    const scale = sigma > 3 ? dpr / 2 : dpr; // A soft picture needs fewer pixels.
    const id = `${key}|${em}|${level}|${scale}`;
    let made = pictures.get(id);
    if (made) {
      pictures.delete(id); // Back to the end of the queue.
    } else {
      const canvas = document.createElement("canvas");
      canvas.width = Math.ceil(width * scale);
      canvas.height = Math.ceil(height * scale);
      held += canvas.width * canvas.height;
      while (held > MOST && pictures.size) drop(pictures.keys().next().value);
      const pen = canvas.getContext("2d");
      if (level) pen.filter = `blur(${LEVELS[level] * em * scale}px)`;
      pen.scale(scale, scale);
      pen.translate(width / 2, height / 2);
      draw(pen);
      made = { canvas, width: canvas.width / scale, height: canvas.height / scale, x: width / 2, y: height / 2 };
    }
    pictures.set(id, made);
    return made;
  }

  // Draws round the origin. `make` gives the picture at one level.
  function soft(ctx, make, blur) {
    let high = LEVELS.findIndex((level) => level >= blur);
    if (high < 0) high = LEVELS.length - 1;
    const low = Math.max(high - 1, 0);
    const part = high ? clamp((blur - LEVELS[low]) / (LEVELS[high] - LEVELS[low])) : 1;
    const alpha = ctx.globalAlpha;
    const stamp = (level, share) => {
      if (share < 0.01) return;
      const made = make(level);
      ctx.globalAlpha = alpha * share;
      ctx.drawImage(made.canvas, -made.x, -made.y, made.width, made.height);
    };
    ctx.save();
    stamp(high, part);
    ctx.globalCompositeOperation = "lighter"; // So that the two shares add up to one.
    stamp(low, high ? 1 - part : 0);
    ctx.restore();
  }

  // ---- Drawing ----

  function write(ctx, text, like, em, width) {
    ctx.font = fontOf(em);
    ctx.letterSpacing = spacing(like, em);
    ctx.fillText(text, -width / 2, CAP * em);
    ctx.strokeStyle = ctx.fillStyle;
    ctx.lineWidth = BOLDER * em;
    ctx.lineJoin = "round";
    ctx.strokeText(text, -width / 2, CAP * em);
  }

  function letter(ctx, glyph, em, blur, age, ink, glow) {
    if (blur > 0.004) {
      const colour = css(ink.fresh); // Letters are sharp before they turn.
      const draw = (pen) => {
        pen.fillStyle = colour;
        write(pen, glyph.text, glyph.like, em, glyph.width);
      };
      const key = `${glyph.text}|${spacing(glyph.like, 1)}|${colour}`;
      soft(ctx, (level) => picture(key, glyph.width + em * 1.1, em * 2.6, em, level, draw), blur);
      return;
    }
    ctx.fillStyle = paint(ctx, ink.text, age, glyph.span, glyph.width);
    const red = clamp(1 - Math.abs(age - 360) / 130);
    if (red > 0.05 && glow) {
      ctx.shadowColor = `rgb(${ink.sung.map(Math.round).join(" ")} / ${0.35 * red})`;
      ctx.shadowBlur = 0.12 * em * dpr;
    }
    write(ctx, glyph.text, glyph.like, em, glyph.width);
    ctx.shadowBlur = 0;
  }

  // An icon is drawn white, then coloured through that shape on a spare canvas.
  const spare = document.createElement("canvas");
  function sign(ctx, { icon, width }, em, blur, age, ink) {
    const side = Math.ceil(em * 2.7);
    const draw = (pen) => window.VinylHaloWords.draw(pen, icon.name, icon.x * em, icon.y * em, icon.size * em, "#fff");
    const pixels = Math.ceil(side * dpr);
    if (spare.width !== pixels) spare.width = spare.height = pixels;
    const pen = spare.getContext("2d");
    pen.setTransform(1, 0, 0, 1, 0, 0);
    pen.clearRect(0, 0, pixels, pixels);
    pen.setTransform(dpr, 0, 0, dpr, pixels / 2, pixels / 2);
    soft(pen, (level) => picture(`icon ${icon.name}`, side, side, em, level, draw), blur > 0.004 ? blur : 0);
    pen.globalCompositeOperation = "source-in";
    pen.fillStyle = paint(pen, ink.icon, age, 260, width, 0.18);
    pen.fillRect(-side, -side, side * 2, side * 2);
    pen.globalCompositeOperation = "source-over";
    ctx.drawImage(spare, -pixels / dpr / 2, -pixels / dpr / 2, pixels / dpr, pixels / dpr);
  }

  // A row at rest, in its settled colours.
  function still(ctx, made, ink) {
    for (const word of made.words) {
      ctx.save();
      ctx.translate((word.icon ? word.glyphs[0] : word).x, 0);
      if (word.icon) {
        sign(ctx, word.glyphs[0], made.em, 0, Infinity, ink);
      } else {
        ctx.fillStyle = css(ink.settled);
        write(ctx, word.text, word.text, made.em, word.width);
      }
      ctx.restore();
    }
  }

  function rowAt(ctx, made, now, w, h, slot, ink, alpha) {
    const { em } = made;
    const gone = clamp((now - made.fade) / FADE);
    if (gone >= 1) return;
    alpha *= (1 - gone) ** 1.5;
    // A lifting row hurries its last letters to their settled colour.
    const hurry = Math.max(now - made.lift, 0) * 0.6;
    const settled = now + hurry > made.settled;
    const drift = 0.3 * gone ** 1.5 * slot;
    const middle = h / 2 + SLOT * slot;

    // Once up and settled the whole row is one picture, going out of focus.
    if (gone > 0 && now >= made.lifted && settled) {
      const scale = SMALL - 0.02 * gone;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(w / 2, middle - 2 * SLOT * slot - drift);
      ctx.scale(scale, scale);
      const key = `row ${made.words.map((word) => word.text ?? "*").join(" ")}|${ink.key}|${made.wide}`;
      const draw = (pen) => still(pen, made, ink);
      soft(ctx, (level) => picture(key, made.wide + em * 1.6, em * 2.6, em, level, draw), Math.max(0.1 * gone, 0.0001));
      ctx.restore();
      return;
    }

    const grown = 0.94 + 0.06 * out((now - made.start) / 600);
    const lifting = now > made.lift;
    const long = made.lifted - made.lift;
    for (const word of made.words) {
      const ages = word.glyphs.map((glyph) => now - glyph.at);
      if (!lifting && !word.icon && now > word.settled) {
        // Nothing moves any more: draw the word in one go.
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.translate(w / 2 + word.x * grown, middle);
        ctx.scale(grown, grown);
        ctx.fillStyle = css(ink.settled);
        write(ctx, word.text, word.text, em, word.width);
        ctx.restore();
        continue;
      }
      word.glyphs.forEach((glyph, j) => {
        const age = ages[j];
        if (age <= 0) return;
        // The left end of a lifting row leads.
        const along = clamp(glyph.x / made.wide + 0.5);
        const lift = lifting ? clamp((now - made.lift - along * long * 0.24) / (long * 0.76)) : 0;
        const up = inOut(lift);
        const rising = (1 - clamp(age / RISE)) ** 2;
        const near = out(age / 420);
        const scale = grown * (1 - (1 - SMALL) * up - 0.02 * gone);
        const lean = (1 - near) * 4 * side(glyph.i) + Math.sin(Math.PI * lift) * 4 * side(glyph.i + 7);
        const blur = glyph.icon ? 0.19 * (1 - out(age / (SHARPEN + 60), 2)) : 0.15 * (1 - out(age / SHARPEN, 2));
        ctx.save();
        ctx.globalAlpha = alpha * clamp(age / SHOW);
        ctx.translate(w / 2 + glyph.x * scale, middle + 0.42 * em * rising - 2 * SLOT * slot * up - drift);
        ctx.rotate((lean * Math.PI) / 180);
        ctx.scale(scale * (0.94 + 0.06 * near), scale * (0.94 + 0.06 * near));
        if (glyph.icon) sign(ctx, glyph, em, blur, age + hurry, ink);
        else letter(ctx, glyph, em, blur, age + hurry, ink, !lifting);
        ctx.restore();
      });
    }
  }

  // With reduced motion nothing calls for another frame, so ask for one at the next row.
  let wake = 0;
  function calm(ctx, rows, now, w, h, ink, alpha) {
    const index = rows.findLastIndex((made) => made.start <= now + 20);
    const made = rows[Math.max(index, 0)];
    if (now < made.fade || rows[index + 1]) {
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(w / 2, h / 2);
      still(ctx, made, ink);
      ctx.restore();
    }
    clearTimeout(wake);
    const next = rows[index + 1]?.start ?? made.fade;
    if (playing && next > now) wake = setTimeout(redraw, next - now + 10);
  }

  function draw(ctx, w, h, colour, alpha = 1) {
    if (!line || alpha <= 0 || w < 1 || h < 1) return;
    const { a, b } = ctx.getTransform();
    dpr = Math.hypot(a, b) || 1;
    const now = live(performance.now());
    const em = Math.round(Math.max(Math.min(h * 0.132, w * 0.086), 26));
    const ink = colours(colour?.hue ?? 0, colour?.grey ?? !colour);
    const rows = layout(line, w, em);
    if (!rows.length) return;
    ctx.save();
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    ctx.direction = "ltr";
    if (reduced.matches) {
      calm(ctx, rows, now, w, h, ink, alpha);
    } else {
      const all = before ? [...layout(before, w, em).slice(-1), ...rows] : rows;
      const index = all.findLastIndex((made) => made.start <= now);
      // Never three at once: the older row is gone by the time another starts.
      const leaving = all[index - 1];
      if (leaving) {
        const third = all[index + 1]?.start ?? Infinity;
        rowAt(ctx, leaving, now, w, h, em, ink, alpha * clamp((third - now) / 150));
      }
      if (index >= 0) rowAt(ctx, all[index], now, w, h, em, ink, alpha);
    }
    ctx.restore();
  }

  window.VinylHaloLyrics = { draw };
})();
