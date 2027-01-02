// Orbit's words, left of the disc: capitals in mixed sizes, some only outlined, that
// pop up one by one as they are sung and fade out together. Load before orbit.js.
(() => {
  const FONT = '"Segoe UI", "Nirmala UI", "Yu Gothic UI", "Malgun Gothic", "Microsoft YaHei UI", sans-serif';
  const INK = "#FBF8F1";

  // Lengths are in S, the size of a small word, unless they say em (the word's own size).
  const STYLES = {
    key: { size: 1.4, track: -0.035 }, // Letter spacing, in em.
    normal: { size: 1.2, track: 0.01 },
    small: { size: 1, track: 0.01 },
    tiny: { size: 0.8, track: 0 },
    outline: { size: 1, track: 0, hollow: true },
  };
  const CAP = 0.701; // Height of a capital, in em.
  const GAP = 0.3; // Between words.
  const LEADING = 0.33; // From one row to the top of the next.
  const LINE = 0.05; // The outline's width.
  const WIDEST = 11.4; // A row.
  const NARROWEST = 8.5; // With less room than this beside the disc, the words go over it.

  // Milliseconds.
  const POP = 260;
  const FADE = 300;
  const STEP = 220; // From word to word when only the line is timed.
  const HOLD = 8000; // How long sung words wait for the next line before leaving anyway,
  const HOLD_TIMED = 4000; // and when it is known when the last one was sung.

  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  const clamp = (x, low = 0, high = 1) => Math.min(Math.max(x, low), high);

  // ---- The line being sung, and the song's clock ----

  let line = null; // { text, words, startMs, endMs, parts, key }
  let clock = 0; // Song position at clockAt.
  let clockAt = 0;
  let playing = false;
  let song = "";

  const live = (now) => clock + (playing ? now - clockAt : 0);
  // With reduced motion nothing calls for another frame (see themes.js).
  const redraw = () => {
    if (document.body.dataset.theme === "orbit") window.dispatchEvent(new Event("vinyldock:redraw"));
  };

  window.addEventListener("vinyldock:line", ({ detail }) => {
    const now = performance.now();
    if (!detail?.text) {
      // A rest: the words leave by themselves, unless this is a jump to elsewhere.
      if (line && (!playing || live(now) < line.endMs - 600)) line = null;
      return;
    }
    // Players report the position a little unevenly, so small corrections are eased in.
    const off = detail.positionMs - live(now);
    const jump = !line || Math.abs(off) > 400 || !detail.playing;
    clock = jump ? detail.positionMs : live(now) + off * 0.2;
    clockAt = now;
    playing = Boolean(detail.playing);
    if (line?.startMs === detail.startMs && line.text === detail.text) {
      // A seek inside the line can land on another part of it.
      if (reduced.matches && Math.abs(off) > 400) redraw();
      return;
    }
    const { text, words, startMs, endMs } = detail;
    line = { text, words, startMs, endMs };
  });
  window.addEventListener("vinyldock:track", ({ detail }) => {
    const key = detail?.title ? `${detail.title}|${detail.artist}` : "";
    if (key !== song) line = null;
    song = key;
    if (line && Boolean(detail.playing) !== playing) {
      const now = performance.now();
      clock = live(now);
      clockAt = now;
      playing = Boolean(detail.playing);
    }
  });

  // ---- Words and their styles ----

  const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });
  const dictionary = new Intl.Segmenter(undefined, { granularity: "word" });
  const split = (text) => Array.from(graphemes.segment(text), ({ segment }) => segment);
  // Only these can have their letters moved apart or together, and sit between the
  // baseline and the height of a capital.
  const SEPARATE = /^[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}\p{Script=Common}\p{Script=Inherited}]*$/u;
  const LEFTWARD = /[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}]/u;
  const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;

  const HOLLOW = new Set("am is are was were be been being done gone".split(" "));
  const MINOR = new Set(
    (
      "the an it its it's i'm i've i'd i'll you your he she we they me my us this that and or but of to in on at as if so " +
      "hai hain ka ki ke ko se mein aur bhi da di de nu " +
      "है हैं का की के को से में और भी ही तो था थी थे ने पर ਹੈ ਹਨ ਦਾ ਦੀ ਦੇ ਨੂੰ ਤੇ ਨੇ ਵੀ ਤੋਂ"
    ).split(" "),
  );

  function wordsOf(text) {
    const words = [];
    const add = (raw, joined = false) => {
      const bare = raw.toLowerCase().replace(/’/g, "'").replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{M}\p{N}]+$/gu, "");
      const letters = split(bare.replace(/[^\p{L}\p{M}\p{N}]/gu, "")).length;
      words.push({ raw, text: raw.toUpperCase(), bare, letters, joined });
    };
    for (const raw of text.split(/\s+/).filter(Boolean)) {
      if (!UNSPACED.test(raw)) {
        add(raw);
        continue;
      }
      // No spaces in these scripts: join dictionary words into pieces of a few letters.
      let piece = "";
      let joined = false;
      for (const { segment, isWordLike } of dictionary.segment(raw)) {
        if (piece && isWordLike && split(piece + segment).length > 4) {
          add(piece, joined);
          joined = true;
          piece = "";
        }
        piece += segment;
      }
      add(piece, joined);
    }
    return words;
  }

  // The longest word leads, grammar is small, and some of it is hollow.
  function dress(words) {
    let lead = null;
    for (const word of words) {
      if (HOLLOW.has(word.bare) && words.length > 1) word.style = STYLES.outline;
      else if (/^[a-z]$/.test(word.bare)) word.style = STYLES.tiny;
      else if (MINOR.has(word.bare) || !word.letters) word.style = STYLES.small;
      else {
        word.style = STYLES.normal;
        if (word.letters >= (lead?.letters ?? 0)) lead = word;
      }
    }
    lead ??= words.reduce((a, b) => (b.letters >= a.letters ? b : a));
    lead.style = STYLES.key;
  }

  // ---- Layout ----

  const ruler = document.createElement("canvas").getContext("2d");
  const fontOf = (px) => `700 ${px}px ${FONT}`; // Windows turns 800 and 900 into another face.

  function measure(word, px) {
    const plain = SEPARATE.test(word.text);
    const spacing = plain ? word.style.track * px : 0;
    ruler.font = fontOf(px);
    ruler.letterSpacing = `${spacing}px`;
    const size = ruler.measureText(word.text);
    return {
      px,
      spacing,
      wide: size.width,
      // Other scripts have signs over and under their letters.
      rise: plain ? CAP * px : Math.max(size.actualBoundingBoxAscent, CAP * px),
      drop: plain ? 0 : Math.max(size.actualBoundingBoxDescent, 0),
    };
  }

  // Cuts a word that would have to shrink too much to fit in a row.
  function cut(word, room, s) {
    const { wide } = measure(word, word.style.size * s);
    const letters = split(word.raw);
    const count = Math.min(Math.ceil((wide * 0.6) / room), letters.length);
    if (count < 2 || LEFTWARD.test(word.text)) return [word];
    return Array.from({ length: count }, (_, i) => {
      const raw = letters.slice(Math.round((i * letters.length) / count), Math.round(((i + 1) * letters.length) / count)).join("");
      return { ...word, raw, text: raw.toUpperCase(), joined: i > 0 || word.joined };
    });
  }

  function wrap(words, room, s) {
    const rows = [];
    let row = null;
    for (const word of words) {
      let size = measure(word, word.style.size * s);
      if (size.wide > room) size = measure(word, (size.px * room) / size.wide);
      const gap = (word.joined ? 0.08 : GAP) * s;
      if (!row || row.wide + gap + size.wide > room) rows.push((row = { words: [], wide: 0 }));
      const x = row.words.length ? row.wide + gap : 0;
      row.words.push({ word, x, ...size });
      row.wide = x + size.wide;
    }
    return rows;
  }

  // Places one block of words. Returns null when it takes too many rows.
  function block(words, place) {
    const { s, room, x, y } = place;
    let scale = 1;
    let rows = wrap(words, room, s);
    if (rows.length > 2) {
      scale = Math.max(0.6, Math.sqrt(2 / rows.length));
      rows = wrap(words, room, s * scale);
    }
    if (rows.length > 3 && words.length > 1) return null;
    const unit = s * scale;
    let base = 0;
    rows.forEach((row, i) => {
      row.rise = Math.max(...row.words.map(({ rise }) => rise));
      row.drop = Math.max(...row.words.map(({ drop }) => drop));
      base += row.rise + (i ? rows[i - 1].drop + LEADING * unit : 0);
      row.base = base;
    });
    const top = y - base / 2;
    const placed = [];
    for (const row of rows) {
      const left = x - row.wide / 2;
      const mirrored = row.words.some(({ word }) => LEFTWARD.test(word.text));
      let hollow = false;
      for (const { word, x: from, px, spacing, wide } of row.words) {
        const only = word.style.hollow && !hollow; // One to a row.
        hollow ||= only;
        placed.push({
          word,
          text: word.text,
          font: fontOf(px),
          spacing: `${spacing}px`,
          px,
          wide,
          line: only ? LINE * unit : 0,
          rtl: LEFTWARD.test(word.text),
          x: left + (mirrored ? row.wide - from - wide : from) + wide / 2, // Its middle.
          base: top + row.base,
        });
      }
    }
    return { words: placed, s: unit };
  }

  // A line too long for one block is shown in halves.
  function blocks(words, place) {
    dress(words);
    const pieces = words.flatMap((word) => cut(word, place.room, place.s));
    const made = block(pieces, place);
    if (made) return [made];
    if (words.length < 2) return [block([{ ...words[0], text: split(words[0].text).slice(0, 40).join("") }], place)].filter(Boolean);
    const total = words.reduce((sum, { raw }) => sum + raw.length, 0);
    let middle = 0;
    let letters = 0;
    while (middle < words.length - 1 && (!middle || letters + words[middle].raw.length / 2 < total / 2)) letters += words[middle++].raw.length;
    return [...blocks(words.slice(0, middle), place), ...blocks(words.slice(middle), place)];
  }

  // Gives each word its start, from the timed words when there are any.
  function time(parts, { words: timed, startMs, endMs }) {
    const words = parts.flatMap((part) => part.words);
    const size = (text) => text.replace(/\s+/g, "").length;
    if (timed?.length) {
      const sizes = timed.map(({ text }) => size(text));
      const total = words.reduce((sum, { word }) => sum + size(word.raw), 0);
      const scale = sizes.reduce((sum, n) => sum + n, 0) / Math.max(total, 1);
      let letters = 0;
      let last = startMs;
      for (const word of words) {
        let rest = letters * scale + 1e-6;
        let i = 0;
        while (i < timed.length - 1 && rest >= sizes[i]) rest -= sizes[i++];
        const until = timed[i + 1]?.timeMs ?? endMs;
        last = Math.max(timed[i].timeMs + clamp(rest / Math.max(sizes[i], 1)) * clamp(until - timed[i].timeMs, 0, 600), last);
        word.at = last;
        letters += size(word.word.raw);
      }
    } else {
      // A line in halves needs all its time, or the first would go unread.
      const pace = (0.7 * Math.max(endMs - startMs, 0)) / words.length;
      const step = parts.length > 1 ? pace : Math.min(STEP, pace);
      words.forEach((word, i) => (word.at = startMs + i * step));
    }
    parts.forEach((part, i) => {
      const last = part.words.at(-1).at;
      const end = parts[i + 1]?.words[0].at ?? endMs;
      part.start = part.words[0].at;
      // Gone just as the next words come. Words sung right before that are still seen.
      part.leave = Math.max(end - FADE, Math.min(last + POP, end - 80));
      part.gone = Math.max(end, part.leave + 1);
      const hold = last + (timed?.length ? HOLD_TIMED : HOLD);
      if (hold < part.leave) {
        part.leave = hold;
        part.gone = hold + FADE;
      }
    });
  }

  // Where the words go: beside the disc, whose bars reach out to twice its radius.
  function placeIn(w, h, r) {
    const middle = h * 0.517;
    const s = Math.min(w * 0.0256, h * 0.061);
    const left = w * 0.03;
    const right = w / 2 - r * 2.06;
    if (right - left >= NARROWEST * s) {
      const x = Math.max(Math.min(w * 0.222, right - 5 * s), (left + right) / 2);
      return { s, x, y: middle - 0.69 * s, room: Math.min(WIDEST * s, 2 * Math.min(x - left, right - x)) };
    }
    // A tall window: over the disc, under the clock.
    const top = 155 * Math.max(h / 1080, 0.74) + (w <= 760 ? 72 : 0); // As in orbit.js.
    const bottom = middle - r * 2.05;
    const big = Math.max(Math.min(w * 0.05, h * 0.061, (bottom - top) / 2.8), s * 0.7);
    return { s: big, x: w / 2, y: (top + bottom) / 2, room: Math.min(WIDEST * big, w * 0.88) };
  }

  function layout(one, w, h, r) {
    const key = `${w}|${h}`;
    if (one.key !== key) {
      one.key = key;
      const words = wordsOf(one.text);
      one.parts = words.length ? blocks(words, placeIn(w, h, r)) : [];
      if (one.parts.length) time(one.parts, one);
    }
    return one.parts;
  }

  // ---- Drawing ----

  function write(ctx, word, alpha, scale, dy, dpr) {
    const middle = (CAP / 2) * word.px;
    const base = Math.round(word.base * dpr) / dpr; // Sharp feet.
    ctx.save();
    ctx.globalAlpha *= alpha;
    ctx.translate(word.x, base - middle + dy);
    if (scale !== 1) ctx.scale(scale, scale);
    ctx.font = word.font;
    ctx.letterSpacing = word.spacing;
    ctx.direction = word.rtl ? "rtl" : "ltr"; // For where its punctuation goes.
    if (word.line) {
      ctx.lineWidth = word.line;
      ctx.strokeText(word.text, -word.wide / 2, middle);
    } else {
      ctx.fillText(word.text, -word.wide / 2, middle);
    }
    ctx.restore();
  }

  let wake = 0;
  function draw(ctx, w, h, r) {
    clearTimeout(wake);
    if (!line || w < 1 || h < 1) return;
    const now = live(performance.now());
    const parts = layout(line, w, h, r);
    // With reduced motion a block comes and goes whole, and asks for the frame that does it.
    const calm = reduced.matches;
    const index = parts.findLastIndex((part) => part.start <= now + (calm ? 20 : 0));
    const part = parts[index];
    if (calm && playing) {
      const next = [part?.gone, parts[index + 1]?.start].filter((at) => at > now);
      if (next.length) wake = setTimeout(redraw, Math.min(...next) - now + 10);
    }
    if (!part || now >= part.gone) return;
    const { a, b } = ctx.getTransform();
    const dpr = Math.hypot(a, b) || 1;

    ctx.save();
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    ctx.fillStyle = ctx.strokeStyle = INK;
    ctx.lineJoin = "miter";
    ctx.miterLimit = 3;
    const shown = calm ? 1 : 1 - clamp((now - part.leave) / (part.gone - part.leave));
    for (const word of part.words) {
      const t = calm ? 1 : clamp((now - word.at) / POP);
      if (t <= 0) continue;
      const near = 1 - (1 - t) ** 3;
      write(ctx, word, shown * near, 0.5 + 0.5 * near, (1 - near) * 0.4 * part.s, dpr);
    }
    ctx.restore();
  }

  window.VinylOrbitLyrics = { draw };
})();
