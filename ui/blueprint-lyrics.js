// Blueprint theme's kinetic lyrics engine. Places every line on a 2D world
// plane using four alternating typographic layouts (justified stack, centred
// stack, editorial poster block, and single-row panning ticker), moves a
// virtual camera between lines with velocity-matched pan+zoom, tracks long
// rows smoothly, and exposes the active word's screen position so blueprint.js
// can guide its warm amber glow. Load before blueprint.js and themes.js.
(() => {
  const FONT = '"Outfit", "Urbanist", "Lexend", "Century Gothic", "Segoe UI Variable Display", "Segoe UI", "Nirmala UI", "Yu Gothic UI", "Malgun Gothic", "Microsoft YaHei UI", sans-serif';

  // Measured timing constants (ms) from the reference reel.
  const WORD_RISE_MS = 290;
  const WORD_SLIDE_MS = 270;
  const WORD_FADE_MS = 130;
  const CAM_MOVE_MS = 260;
  const GLOW_LOOKAHEAD_MS = 110;
  const TICKER_LOOKAHEAD_MS = 210;
  const TICKER_FOLLOW_TAU = 175;
  const HOLD_AFTER_END_MS = 3200;
  const TRACK_DRIFT_MS = 900;
  const LINE_SUNG_FRAC = 0.88;
  const LINE_MS_PER_SYLLABLE = 520;
  const LINE_MAX_SPAN_MS = 6000;

  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  const clamp = (v, lo = 0, hi = 1) => Math.min(Math.max(v, lo), hi);
  const mix = (a, b, t) => a + (b - a) * t;
  const smoothstep = (t) => {
    const x = clamp(t);
    return x * x * (3 - 2 * x);
  };

  function cubicBezier(x1, y1, x2, y2) {
    const bez = (a, b, t) => 3 * a * t * (1 - t) * (1 - t) + 3 * b * t * t * (1 - t) + t * t * t;
    const dbez = (a, b, t) => 3 * a * (1 - t) * (1 - 3 * t) + 3 * b * t * (2 - 3 * t) + 3 * t * t;
    return (x) => {
      if (x <= 0) return 0;
      if (x >= 1) return 1;
      let lo = 0;
      let hi = 1;
      let t = x;
      for (let i = 0; i < 7; i += 1) {
        const err = bez(x1, x2, t) - x;
        if (Math.abs(err) < 1e-4) break;
        if (err < 0) lo = t;
        else hi = t;
        const d = dbez(x1, x2, t);
        const next = Math.abs(d) > 1e-5 ? t - err / d : (lo + hi) / 2;
        t = next >= lo && next <= hi ? next : (lo + hi) / 2;
      }
      return bez(y1, y2, t);
    };
  }

  // Part 1 word entrance: cubic-bezier(.25, .6, .3, 1)
  const easeWordRise = cubicBezier(0.25, 0.6, 0.3, 1);
  // Part 3/4 ticker slide: ease-out cubic (.215, .61, .355, 1)
  const easeWordSlide = cubicBezier(0.215, 0.61, 0.355, 1);
  // Part 1 opacity/blur clear: brisk ease-out
  const easeWordFade = cubicBezier(0.2, 0.75, 0.35, 1);
  // Part 1 line-change camera pan+zoom: cubic-bezier(.5, 0, .2, 1)
  const easeCam = cubicBezier(0.5, 0, 0.2, 1);

  // ---- Script helpers ----

  const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });
  const dict = new Intl.Segmenter(undefined, { granularity: "word" });
  const splitGraphemes = (text) => Array.from(graphemes.segment(text), ({ segment }) => segment);
  const PLAIN_LATIN = /^[\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}]*$/u;
  const TRACKABLE = /^[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}\p{Script=Common}\p{Script=Inherited}]*$/u;
  const RTL = /[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}]/u;
  const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;

  const MINOR_WORDS = new Set(
    (
      "a an the and or but of to in on at as if so by for with from into out up down is are am was were be been being " +
      "i me my you your he him his she her we us our they them their it its this that these those who what when where why " +
      "not no oh ooh ah ha ya yeah nah i'm i'll i've i'd you're you'll you've we're they're don't can't won't it's that's " +
      "hai hain ka ki ke ko se mein aur bhi hi to tha thi the ne par da di de nu"
    ).split(" "),
  );

  function hashInt(n) {
    let x = (n | 0) ^ 0x9e3779b9;
    x = Math.imul(x ^ (x >>> 16), 0x85ebca6b);
    x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
    return (x ^ (x >>> 16)) >>> 0;
  }

  function hashText(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i += 1) {
      h = Math.imul(h ^ str.charCodeAt(i), 16777619) >>> 0;
    }
    return h;
  }

  // ---- Timeline & Playback State ----

  let songKey = "";
  let songSeed = 0;
  let timeline = []; // [{ timeMs, endMs, text, words }]
  let activeLine = null; // fallback if vinyldock:line arrives without timeline
  let activeIndex = -1;
  let clockMs = 0;
  let clockAt = 0;
  let playing = false;

  // Live camera & ticker state (reset on song change or theme re-entry)
  let camX = 0;
  let camY = 0;
  let camScale = 1;
  let camFromX = 0;
  let camFromY = 0;
  let camFromScale = 1;
  let camTargetLine = -1;
  let camStartAt = -Infinity;
  let camInitialized = false;
  let tickerPanX = 0;
  let tickerPanLine = -1;
  let lastFrameAt = 0;

  // Offscreen ghost cache: Map<key, { canvas, w, h, ox, oy }>
  const ghostCache = new Map();
  let ghostPixels = 0;
  const MAX_GHOST_PIXELS = 18e6;

  // Per-word clean-outline cache: strokes at 2x width and punches the interior out
  // with destination-out fill so variable-font overlapping contours never show.
  const outlineCache = new Map();
  let outlinePixels = 0;
  const MAX_OUTLINE_PIXELS = 16e6;

  function dropGhost(key) {
    const entry = ghostCache.get(key);
    if (!entry) return;
    ghostPixels -= entry.canvas.width * entry.canvas.height;
    entry.canvas.width = 0;
    ghostCache.delete(key);
  }

  function dropOutline(key) {
    const entry = outlineCache.get(key);
    if (!entry) return;
    outlinePixels -= entry.canvas.width * entry.canvas.height;
    entry.canvas.width = 0;
    outlineCache.delete(key);
  }

  function clearOutlines() {
    for (const key of [...outlineCache.keys()]) dropOutline(key);
    outlinePixels = 0;
  }

  function clearGhosts() {
    for (const key of [...ghostCache.keys()]) dropGhost(key);
    ghostPixels = 0;
    clearOutlines();
  }

  new MutationObserver(() => {
    if (document.body.dataset.theme !== "blueprint") {
      clearGhosts();
      camInitialized = false;
      tickerPanLine = -1;
      lastFrameAt = 0;
    }
  }).observe(document.body, { attributeFilter: ["data-theme"] });

  const redraw = () => {
    if (document.body.dataset.theme === "blueprint") {
      window.dispatchEvent(new Event("vinyldock:redraw"));
    }
  };

  // ---- Font readiness (Outfit variable font) ----

  const FONT_CHECK = '500 32px "Outfit"';
  let outfitReady = false;
  let outfitWatching = false;

  function onOutfitReady() {
    if (outfitReady) return;
    outfitReady = true;
    invalidateWorld();
    fallbackKey = "";
    fallbackNode = null;
    redraw();
  }

  function isOutfitLoaded() {
    if (outfitReady) return true;
    if (!document.fonts) {
      outfitReady = true;
      return true;
    }
    if (document.fonts.check(FONT_CHECK)) {
      outfitReady = true;
      return true;
    }
    if (!outfitWatching) {
      outfitWatching = true;
      document.fonts.load(FONT_CHECK).then(onOutfitReady, onOutfitReady);
    }
    return false;
  }

  document.fonts?.addEventListener?.("loadingdone", (event) => {
    if (event.fontfaces?.some((f) => f.family.replace(/['"]/g, "") === "Outfit")) {
      invalidateWorld();
      fallbackKey = "";
      fallbackNode = null;
      redraw();
    }
  });

  function liveMs(now) {
    return clockMs + (playing ? Math.max(0, now - clockAt) : 0);
  }

  let worldCacheKey = "";
  let worldNodes = []; // built layout & world position per timeline line

  function invalidateWorld() {
    worldCacheKey = "";
    worldNodes = [];
    clearGhosts();
  }

  function setTimeline(lines) {
    const valid = (lines ?? []).filter((l) => l && typeof l.text === "string");
    timeline = valid.map((l, i) => ({
      timeMs: l.timeMs,
      endMs: valid[i + 1]?.timeMs ?? l.timeMs + 4200,
      text: l.text.trim(),
      words: l.words,
    })).filter((l) => l.text.length > 0);
    // Recompute endMs after filtering blank instrumental lines (cap long gaps).
    for (let i = 0; i < timeline.length; i += 1) {
      const nextStart = timeline[i + 1]?.timeMs;
      if (nextStart != null) {
        timeline[i].endMs = Math.max(timeline[i].timeMs + 250, nextStart);
      } else {
        timeline[i].endMs = timeline[i].timeMs + 4500;
      }
    }
    invalidateWorld();
    activeIndex = -1;
    camTargetLine = -1;
    camInitialized = false;
    tickerPanLine = -1;
  }

  window.addEventListener("vinyldock:lyrics", ({ detail }) => {
    setTimeline(detail?.lines ?? null);
    if (reduced.matches) redraw();
  });

  window.addEventListener("vinyldock:track", ({ detail }) => {
    const nextKey = detail?.title ? `${detail.title}|${detail.artist ?? ""}` : "";
    const now = performance.now();
    const hasPos = typeof detail?.positionMs === "number" && Number.isFinite(detail.positionMs);
    const nextPos = hasPos ? Math.max(0, detail.positionMs) : 0;
    const nextPlaying = Boolean(detail?.playing);

    if (nextKey !== songKey) {
      songKey = nextKey;
      songSeed = hashText(songKey || "blueprint");
      activeLine = null;
      activeIndex = -1;
      fallbackKey = "";
      fallbackNode = null;
      camInitialized = false;
      camTargetLine = -1;
      tickerPanLine = -1;
      activeGlowX = 0.5;
      activeGlowY = 0.45;
      setTimeline(null);
      clockMs = nextPos;
      clockAt = now;
      playing = nextPlaying;
      if (reduced.matches) redraw();
      return;
    }

    if (detail) {
      const currentMs = liveMs(now);
      const off = hasPos ? nextPos - currentMs : 0;
      const resync = hasPos && (!activeLine || Math.abs(off) > TRACK_DRIFT_MS);
      clockMs = resync ? nextPos : currentMs;
      clockAt = now;
      playing = nextPlaying;
      if (resync && timeline.length) activeIndex = resolveCurrentIndex(clockMs);
      if (reduced.matches && resync) redraw();
    } else {
      clockMs = 0;
      clockAt = now;
      playing = false;
    }
  });

  window.addEventListener("vinyldock:line", ({ detail }) => {
    const now = performance.now();
    if (!detail?.text) {
      activeLine = null;
      if (playing && timeline.length) {
        const ms = liveMs(now);
        const first = timeline[0];
        const last = timeline[timeline.length - 1];
        if (ms < first.timeMs || ms > last.endMs + HOLD_AFTER_END_MS) activeIndex = -1;
      } else {
        activeIndex = -1;
      }
      if (reduced.matches) redraw();
      return;
    }
    const off = detail.positionMs - liveMs(now);
    const jump = !activeLine || Math.abs(off) > 380 || !detail.playing;
    clockMs = jump ? detail.positionMs : liveMs(now) + off * 0.25;
    clockAt = now;
    playing = Boolean(detail.playing);
    activeLine = detail;

    if (jump && timeline.length) {
      // Allow immediate re-sync on seeks.
      activeIndex = timeline.findLastIndex((l) => l.timeMs <= clockMs);
    }
    if (reduced.matches && (jump || Math.abs(off) > 380)) redraw();
  });

  // ---- Tokenizing & Word Timing ----

  function tokenize(text) {
    const tokens = [];
    const parts = text.split(/\s+/).filter(Boolean);
    for (const raw of parts) {
      if (!UNSPACED.test(raw)) {
        tokens.push({ raw, joined: false });
        continue;
      }
      // Split unspaced scripts (CJK/Thai/etc.) into readable chunks of 2-4 graphemes.
      let buf = "";
      let joined = false;
      for (const { segment } of dict.segment(raw)) {
        if (buf && splitGraphemes(buf + segment).length > 4) {
          tokens.push({ raw: buf, joined });
          joined = true;
          buf = "";
        }
        buf += segment;
      }
      if (buf) tokens.push({ raw: buf, joined });
    }
    return tokens;
  }

  function cleanWord(raw) {
    return raw.toLowerCase().replace(/’/g, "'").replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{M}\p{N}]+$/gu, "");
  }

  function normForMatch(str) {
    return String(str ?? "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .normalize("NFC")
      .toLowerCase()
      .replace(/[^\p{L}\p{M}\p{N}]+/gu, "");
  }

  function hasWordTimings(line) {
    return Array.isArray(line?.words)
      && line.words.some((w) => w && typeof w.text === "string" && typeof w.timeMs === "number" && Number.isFinite(w.timeMs));
  }

  function countSyllables(raw) {
    const cleaned = String(raw ?? "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]/gu, "");
    if (!cleaned) return 1;
    if (/[a-z]/.test(cleaned)) {
      // Vowel groups handle romanized Hindi directly (keep trailing 'e', do not merge across 'y').
      const groups = cleaned.match(/[aeiou]+/g);
      if (!groups) return 1;
      let count = groups.length;
      if (/[bcdfghjklmnpqrstvwxz]y$/.test(cleaned)) count += 1;
      return Math.max(1, count);
    }
    return Math.max(1, Math.round(splitGraphemes(cleaned).length / 2.2));
  }

  function applyWordTimings(tokens, line) {
    const timed = Array.isArray(line.words)
      ? line.words.filter((w) => w && typeof w.text === "string" && typeof w.timeMs === "number" && Number.isFinite(w.timeMs))
      : [];
    const lineDur = Math.max(line.endMs - line.timeMs, 350);

    if (timed.length) {
      const tNorms = tokens.map((t) => normForMatch(t.raw));
      const wNorms = timed.map((w) => normForMatch(w.text));
      const tStream = tNorms.join("");
      const wStream = wNorms.join("");

      const wStarts = [];
      const wLens = [];
      let wCursor = 0;
      for (let i = 0; i < wNorms.length; i += 1) {
        wStarts.push(wCursor);
        const len = wNorms[i].length;
        wLens.push(len);
        wCursor += len;
      }

      const timeAtOffset = (pos) => {
        let idx = 0;
        for (let i = 0; i < wLens.length; i += 1) {
          if (wLens[i] === 0) continue;
          idx = i;
          if (pos < wStarts[i] + wLens[i]) break;
        }
        const off = Math.max(0, pos - wStarts[idx]);
        if (off === 0 || wLens[idx] === 0) return timed[idx].timeMs;
        const until = timed[idx + 1]?.timeMs ?? line.endMs;
        const frac = clamp(off / wLens[idx]);
        return timed[idx].timeMs + frac * clamp(until - timed[idx].timeMs, 0, 700);
      };

      // 1. Exact normalized stream match (handles punctuation, hyphens, apostrophes,
      //    diacritics/romanized accents, and split/merged tokens with exact word starts).
      if (tStream.length > 0 && tStream === wStream) {
        let tCursor = 0;
        let prevAt = null;
        return tokens.map((tok, i) => {
          const len = tNorms[i].length;
          const rawAt = len > 0 ? timeAtOffset(tCursor) : (prevAt ?? timeAtOffset(0));
          const at = prevAt === null ? rawAt : Math.max(rawAt, prevAt);
          prevAt = at;
          tCursor += len;
          return { ...tok, at };
        });
      }

      // 2. Exact non-empty word-count match (handles romanized text or minor
      //    spelling differences where word order/count matches 1-to-1).
      const activeTokenIndices = [];
      for (let i = 0; i < tokens.length; i += 1) {
        if (tNorms[i].length > 0) activeTokenIndices.push(i);
      }
      const activeTimed = [];
      for (let i = 0; i < timed.length; i += 1) {
        if (wLens[i] > 0) activeTimed.push(timed[i]);
      }
      if (activeTokenIndices.length > 0 && activeTokenIndices.length === activeTimed.length) {
        const slotMap = new Map();
        for (let k = 0; k < activeTokenIndices.length; k += 1) {
          slotMap.set(activeTokenIndices[k], activeTimed[k].timeMs);
        }
        let prevAt = null;
        return tokens.map((tok, i) => {
          const rawAt = slotMap.has(i) ? slotMap.get(i) : (prevAt ?? activeTimed[0].timeMs);
          const at = prevAt === null ? rawAt : Math.max(rawAt, prevAt);
          prevAt = at;
          return { ...tok, at };
        });
      }

      // 3. Fallback: normalized character-length proportional alignment.
      const tSizes = tNorms.map((s) => s.length);
      const totalNormChars = Math.max(tSizes.reduce((s, n) => s + n, 0), 1);
      const timedNormSizes = wLens.map((n) => Math.max(n, 1));
      const timedTotal = Math.max(timedNormSizes.reduce((s, n) => s + n, 0), 1);
      const scale = timedTotal / totalNormChars;
      let chars = 0;
      let prevAt = null;
      return tokens.map((tok, i) => {
        if (tSizes[i] === 0) {
          const at = prevAt ?? timed[0].timeMs;
          prevAt = at;
          return { ...tok, at };
        }
        let rem = chars * scale + 1e-6;
        let idx = 0;
        while (idx < timed.length - 1 && rem >= timedNormSizes[idx]) {
          rem -= timedNormSizes[idx];
          idx += 1;
        }
        const until = timed[idx + 1]?.timeMs ?? line.endMs;
        const frac = clamp(rem / timedNormSizes[idx]);
        const rawAt = timed[idx].timeMs + frac * clamp(until - timed[idx].timeMs, 0, 700);
        const at = prevAt === null ? rawAt : Math.max(rawAt, prevAt);
        prevAt = at;
        chars += tSizes[i];
        return { ...tok, at };
      });
    }

    // Line-level only: distribute across the line's sung span (from line timestamp
    // to near the next line, capped for long instrumental gaps), weighted by syllables.
    const rawLineDur = Math.max(line.endMs - line.timeMs, 0);
    const weights = tokens.map((tok) => countSyllables(tok.raw));
    const totalWeight = Math.max(weights.reduce((s, n) => s + n, 0), 1);
    const maxSpan = Math.min(LINE_MAX_SPAN_MS, totalWeight * LINE_MS_PER_SYLLABLE);
    const sungSpan = Math.max(0, Math.min(rawLineDur * LINE_SUNG_FRAC, maxSpan));
    let cum = 0;
    return tokens.map((tok, i) => {
      const at = line.timeMs + (cum / totalWeight) * sungSpan;
      cum += weights[i];
      return { ...tok, at };
    });
  }

  // ---- Layout Choosing ----

  const ruler = document.createElement("canvas").getContext("2d");

  function setFont(ctx, px, weight = 500, trackEm = -0.015, plain = true) {
    ctx.font = `${weight} ${px}px ${FONT}`;
    ctx.letterSpacing = plain ? `${(trackEm * px).toFixed(2)}px` : "0px";
  }

  function measureToken(text, px, weight, trackEm, plain) {
    setFont(ruler, px, weight, trackEm, plain);
    const m = ruler.measureText(text);
    const ascent = Math.max(m.actualBoundingBoxAscent || 0, px * 0.68);
    const descent = Math.max(m.actualBoundingBoxDescent || 0, px * 0.14);
    return { width: Math.max(m.width, 1), ascent, descent };
  }

  function pickLayout(index, tokens, prevLayout, allowTicker = true) {
    const count = tokens.length;
    const joined = tokens.map((t) => t.raw).join(" ");
    const hasParens = /[()]/.test(joined);
    const hasLongWord = tokens.some((t) => splitGraphemes(cleanWord(t.raw)).length >= 6);
    const r = hashInt(songSeed ^ hashInt(index * 7919 + 31));

    if (count <= 2) return prevLayout === "editorial" ? "centered" : "editorial";
    if (count === 3) {
      const base = allowTicker ? ["ticker", "justified", "editorial"] : ["justified", "editorial", "centered"];
      const opts = base.filter((l) => l !== prevLayout);
      return opts[r % opts.length];
    }
    if (count >= 12) {
      if (allowTicker) return prevLayout === "centered" ? "ticker" : "centered";
      return prevLayout === "centered" ? "justified" : "centered";
    }

    // Mirror the reference reel's natural mix: justified stack, centred stack,
    // editorial hero block, and panning ticker row (only when word-timed).
    const pool = hasParens
      ? ["centered", "justified", "ticker", "editorial"]
      : hasLongWord
        ? ["editorial", "ticker", "justified", "centered"]
        : ["justified", "centered", "ticker", "editorial"];
    const filtered = pool.filter((l) => l !== prevLayout && (allowTicker || l !== "ticker"));
    return filtered[r % filtered.length];
  }

  // Splits tokens into roughly balanced rows (target row count).
  function splitRows(tokens, targetRows) {
    const n = tokens.length;
    const rowsCount = clamp(targetRows, 1, n);
    if (rowsCount === 1) return [tokens];
    const totalLen = tokens.reduce((s, t) => s + t.raw.length + 1, 0);
    const targetLen = totalLen / rowsCount;
    const rows = [];
    let i = 0;
    for (let r = 0; r < rowsCount; r += 1) {
      const leftRows = rowsCount - r;
      if (leftRows === 1) {
        rows.push(tokens.slice(i));
        break;
      }
      const row = [];
      let len = 0;
      while (i < n && n - i >= leftRows) {
        const wLen = tokens[i].raw.length + 1;
        if (row.length > 0 && len + wLen * 0.55 > targetLen) break;
        row.push(tokens[i]);
        len += wLen;
        i += 1;
      }
      rows.push(row);
    }
    return rows.filter((row) => row.length > 0);
  }

  function caseFor(raw, mode) {
    if (!PLAIN_LATIN.test(raw)) return raw;
    if (mode === "upper") return raw.toUpperCase();
    if (mode === "lower") {
      // Keep standalone "I" / "I'm" / "I've" natural in lowercase blocks (matches Part 3).
      return raw
        .toLowerCase()
        .replace(/^(\(?)(i)(?=['’\s).,!?;:]|$)/i, "$1I");
    }
    return raw;
  }

  // Layout A: Justified stack — every row fills 0.61 W, alternating UPPER / lower.
  function buildJustified(tokens, w, h) {
    const blockW = Math.min(w * 0.61, w - 72);
    const targetRows = tokens.length <= 4 ? 2 : tokens.length <= 8 ? 3 : 4;
    const rowTokens = splitRows(tokens, targetRows);
    const rtl = tokens.some((t) => RTL.test(t.raw));
    const maxTotalH = h * 0.66;
    const maxPx = Math.min(h * 0.21, w * 0.14);

    let rows = rowTokens.map((rt, ri) => {
      const upper = ri % 2 === 0;
      const weight = upper ? 580 : 560;
      const trackEm = upper ? -0.01 : -0.018;
      const texts = rt.map((t) => caseFor(t.raw, upper ? "upper" : "lower"));
      const gapEm = 0.24;

      // Measure at 100px reference size, then solve exact font size for blockW.
      const refMetrics = texts.map((txt) => measureToken(txt, 100, weight, trackEm, TRACKABLE.test(txt)));
      const refSum = refMetrics.reduce((s, m) => s + m.width, 0) + Math.max(texts.length - 1, 0) * gapEm * 100;
      const px = Math.min((blockW / Math.max(refSum, 1)) * 100, maxPx);
      const metrics = texts.map((txt) => measureToken(txt, px, weight, trackEm, TRACKABLE.test(txt)));
      const gap = gapEm * px;
      const rowW = metrics.reduce((s, m) => s + m.width, 0) + Math.max(texts.length - 1, 0) * gap;
      const ascent = Math.max(...metrics.map((m) => m.ascent));
      const descent = Math.max(...metrics.map((m) => m.descent));
      return { rt, texts, metrics, px, weight, trackEm, gap, rowW, ascent, descent, upper };
    });

    const gapRatio = 0.032 * h;
    let totalH = rows.reduce((s, r) => s + r.ascent + r.descent, 0) + Math.max(rows.length - 1, 0) * gapRatio;
    const shrink = totalH > maxTotalH ? maxTotalH / totalH : 1;
    if (shrink < 1) {
      rows = rows.map((r) => {
        const px = r.px * shrink;
        const metrics = r.texts.map((txt) => measureToken(txt, px, r.weight, r.trackEm, TRACKABLE.test(txt)));
        const gap = 0.24 * px;
        const rowW = metrics.reduce((s, m) => s + m.width, 0) + Math.max(r.texts.length - 1, 0) * gap;
        return {
          ...r,
          px,
          metrics,
          gap,
          rowW,
          ascent: Math.max(...metrics.map((m) => m.ascent)),
          descent: Math.max(...metrics.map((m) => m.descent)),
        };
      });
      totalH = rows.reduce((s, r) => s + r.ascent + r.descent, 0) + Math.max(rows.length - 1, 0) * gapRatio * shrink;
    }

    // Center block slightly above vertical midpoint so player never overlaps.
    const rowGap = gapRatio * shrink;
    let y = -totalH / 2 - h * 0.03;
    const words = [];
    for (const r of rows) {
      const base = y + r.ascent;
      // If row is narrower than blockW (due to maxPx clamp), center it nicely.
      let x = -r.rowW / 2;
      if (rtl) x = r.rowW / 2;
      r.rt.forEach((tok, ti) => {
        const m = r.metrics[ti];
        const drawX = rtl ? x - m.width : x;
        words.push({
          text: r.texts[ti],
          x: drawX,
          y: base,
          cx: drawX + m.width / 2,
          cy: base - m.ascent * 0.45,
          w: m.width,
          px: r.px,
          weight: r.weight,
          trackEm: r.trackEm,
          plain: TRACKABLE.test(r.texts[ti]),
          rtl: RTL.test(r.texts[ti]),
          hollow: false,
          at: tok.at,
          enterDir: "up",
          enterDist: h * 0.041,
        });
        if (rtl) x -= m.width + r.gap;
        else x += m.width + r.gap;
      });
      y = base + r.descent + rowGap;
    }

    return {
      kind: "justified",
      words,
      boxW: blockW,
      boxH: totalH,
      focusX: 0,
      focusY: -h * 0.03,
      camScale: 1,
      entryFrom: "right",
    };
  }

  // Layout B: Centred stack — uniform font size, lowercase, centred rows.
  function buildCentered(tokens, w, h) {
    const maxW = Math.min(w * 0.72, w - 64);
    const targetRows = tokens.length <= 5 ? 2 : tokens.length <= 10 ? 3 : 4;
    const rowTokens = splitRows(tokens, targetRows);
    const rtl = tokens.some((t) => RTL.test(t.raw));
    const weight = 560;
    const trackEm = -0.014;
    let px = Math.min(h * 0.105, w * 0.072);

    const measureAll = (size) => {
      const gap = 0.24 * size;
      return rowTokens.map((rt) => {
        const texts = rt.map((t) => caseFor(t.raw, "lower"));
        const metrics = texts.map((txt) => measureToken(txt, size, weight, trackEm, TRACKABLE.test(txt)));
        const rowW = metrics.reduce((s, m) => s + m.width, 0) + Math.max(texts.length - 1, 0) * gap;
        return { rt, texts, metrics, gap, rowW, ascent: Math.max(...metrics.map((m) => m.ascent)), descent: Math.max(...metrics.map((m) => m.descent)) };
      });
    };

    let rows = measureAll(px);
    const widest = Math.max(...rows.map((r) => r.rowW));
    if (widest > maxW) {
      px = Math.max(px * (maxW / widest), 18);
      rows = measureAll(px);
    }
    const pitch = px * 1.24;
    const maxH = h * 0.6;
    const estH = rows.length * pitch;
    if (estH > maxH) {
      px = Math.max(px * (maxH / estH), 18);
      rows = measureAll(px);
    }
    const step = px * 1.24;
    const totalH = (rows.length - 1) * step + rows[0].ascent + rows[rows.length - 1].descent;
    let base = -totalH / 2 + rows[0].ascent - h * 0.04;
    const words = [];
    for (const r of rows) {
      let x = rtl ? r.rowW / 2 : -r.rowW / 2;
      r.rt.forEach((tok, ti) => {
        const m = r.metrics[ti];
        const drawX = rtl ? x - m.width : x;
        words.push({
          text: r.texts[ti],
          x: drawX,
          y: base,
          cx: drawX + m.width / 2,
          cy: base - m.ascent * 0.45,
          w: m.width,
          px,
          weight,
          trackEm,
          plain: TRACKABLE.test(r.texts[ti]),
          rtl: RTL.test(r.texts[ti]),
          hollow: false,
          at: tok.at,
          enterDir: "up",
          enterDist: h * 0.041,
        });
        if (rtl) x -= m.width + r.gap;
        else x += m.width + r.gap;
      });
      base += step;
    }

    return {
      kind: "centered",
      words,
      boxW: Math.max(...rows.map((r) => r.rowW), w * 0.4),
      boxH: totalH,
      focusX: 0,
      focusY: -h * 0.04,
      camScale: 1,
      entryFrom: "right",
    };
  }

  // Layout C: Editorial / poster block — small left-aligned lead rows,
  // one giant full-width UPPERCASE hero word, optional right-aligned aside.
  function buildEditorial(tokens, w, h) {
    const blockW = Math.min(w * 0.745, w - 64);
    const leftEdge = -blockW / 2;
    const rightEdge = blockW / 2;
    const rtl = tokens.some((t) => RTL.test(t.raw));

    // Pick the longest meaningful content word as hero.
    let heroIdx = 0;
    let bestScore = -1;
    tokens.forEach((tok, i) => {
      const bare = cleanWord(tok.raw);
      const len = splitGraphemes(bare).length;
      const minorPenalty = MINOR_WORDS.has(bare) ? -6 : 0;
      const score = len + minorPenalty + (i >= Math.floor(tokens.length * 0.4) ? 1.5 : 0);
      if (score > bestScore) {
        bestScore = score;
        heroIdx = i;
      }
    });

    const lead = tokens.slice(0, heroIdx);
    const hero = tokens[heroIdx];
    const tail = tokens.slice(heroIdx + 1);
    const smallPx = Math.max(Math.min(h * 0.094, w * 0.062), 20);
    const smallGap = smallPx * 0.24;
    const smallWeight = 550;
    const leadRows = lead.length ? splitRows(lead, lead.length <= 4 ? 1 : 2) : [];

    // Hero scaled cleanly to fill blockW (capped vertically so poster fits above player).
    const heroText = caseFor(hero.raw, "upper");
    const heroPlain = TRACKABLE.test(heroText);
    const heroRef = measureToken(heroText, 100, 620, -0.012, heroPlain);
    const heroMaxPx = Math.min(h * 0.31, w * 0.2);
    const heroPx = Math.min((blockW / Math.max(heroRef.width, 1)) * 100, heroMaxPx);
    const heroM = measureToken(heroText, heroPx, 620, -0.012, heroPlain);

    const leadStep = smallPx * 1.24;
    const leadBlockH = leadRows.length ? leadRows.length * leadStep : 0;
    const gapBeforeHero = leadRows.length ? h * 0.025 : 0;
    const tailBlockH = tail.length ? smallPx * 1.15 : 0;
    const gapAfterHero = tail.length ? h * 0.03 : 0;
    const totalH = leadBlockH + gapBeforeHero + heroM.ascent + heroM.descent + gapAfterHero + tailBlockH;

    let scaleFit = 1;
    if (totalH > h * 0.68) scaleFit = (h * 0.68) / totalH;

    const sPx = smallPx * scaleFit;
    const hPx = heroPx * scaleFit;
    const sGap = sPx * 0.24;
    const sStep = sPx * 1.24;
    const scaledHeroM = measureToken(heroText, hPx, 620, -0.012, heroPlain);
    const scaledTotalH =
      (leadRows.length ? leadRows.length * sStep : 0) +
      gapBeforeHero * scaleFit +
      scaledHeroM.ascent +
      scaledHeroM.descent +
      gapAfterHero * scaleFit +
      (tail.length ? sPx * 1.15 : 0);

    let y = -scaledTotalH / 2 - h * 0.04;
    const words = [];

    for (const lr of leadRows) {
      const texts = lr.map((t) => caseFor(t.raw, "lower"));
      const ms = texts.map((txt) => measureToken(txt, sPx, smallWeight, -0.015, TRACKABLE.test(txt)));
      const rw = ms.reduce((s, m) => s + m.width, 0) + Math.max(texts.length - 1, 0) * sGap;
      const fitR = rw > blockW ? blockW / rw : 1;
      const base = y + Math.max(...ms.map((m) => m.ascent)) * fitR;
      let x = rtl ? rightEdge : leftEdge;
      lr.forEach((tok, ti) => {
        const mw = ms[ti].width * fitR;
        const drawX = rtl ? x - mw : x;
        words.push({
          text: texts[ti],
          x: drawX,
          y: base,
          cx: drawX + mw / 2,
          cy: base - ms[ti].ascent * fitR * 0.45,
          w: mw,
          px: sPx * fitR,
          weight: smallWeight,
          trackEm: -0.015,
          plain: TRACKABLE.test(texts[ti]),
          rtl: RTL.test(texts[ti]),
          hollow: false,
          at: tok.at,
          enterDir: "up",
          enterDist: h * 0.04,
        });
        if (rtl) x -= mw + sGap * fitR;
        else x += mw + sGap * fitR;
      });
      y += sStep;
    }

    if (leadRows.length) y += gapBeforeHero * scaleFit;
    const heroBase = y + scaledHeroM.ascent;
    const heroX = scaledHeroM.width < blockW * 0.94 ? -scaledHeroM.width / 2 : leftEdge;
    words.push({
      text: heroText,
      x: heroX,
      y: heroBase,
      cx: heroX + scaledHeroM.width / 2,
      cy: heroBase - scaledHeroM.ascent * 0.45,
      w: scaledHeroM.width,
      px: hPx,
      weight: 620,
      trackEm: -0.012,
      plain: heroPlain,
      rtl: RTL.test(heroText),
      hollow: false,
      at: hero.at,
      enterDir: "up",
      enterDist: h * 0.041,
    });
    y = heroBase + scaledHeroM.descent;

    if (tail.length) {
      y += gapAfterHero * scaleFit;
      const texts = tail.map((t) => caseFor(t.raw, "lower"));
      const ms = texts.map((txt) => measureToken(txt, sPx * 0.9, smallWeight, -0.014, TRACKABLE.test(txt)));
      const tw = ms.reduce((s, m) => s + m.width, 0) + Math.max(texts.length - 1, 0) * sGap * 0.9;
      const fitT = tw > blockW ? blockW / tw : 1;
      const base = y + Math.max(...ms.map((m) => m.ascent)) * fitT;
      // Right-aligned aside matching TONIGHT -> "(oh no)" in Part 4.
      let x = rtl ? leftEdge + tw * fitT : rightEdge - tw * fitT;
      tail.forEach((tok, ti) => {
        const mw = ms[ti].width * fitT;
        const drawX = rtl ? x - mw : x;
        words.push({
          text: texts[ti],
          x: drawX,
          y: base,
          cx: drawX + mw / 2,
          cy: base - ms[ti].ascent * fitT * 0.45,
          w: mw,
          px: sPx * 0.9 * fitT,
          weight: smallWeight,
          trackEm: -0.014,
          plain: TRACKABLE.test(texts[ti]),
          rtl: RTL.test(texts[ti]),
          hollow: false,
          at: tok.at,
          enterDir: "up",
          enterDist: h * 0.04,
        });
        if (rtl) x -= mw + sGap * 0.9 * fitT;
        else x += mw + sGap * 0.9 * fitT;
      });
    }

    return {
      kind: "editorial",
      words,
      boxW: blockW,
      boxH: scaledTotalH,
      focusX: 0,
      focusY: -h * 0.04,
      camScale: 1,
      entryFrom: "down",
    };
  }

  // Layout D: Single-row panning ticker — mixed per-word sizes/weights/case,
  // occasional hollow outline-only words, continuous horizontal camera tracking.
  function buildTicker(tokens, w, h, lineIdx) {
    const rtl = tokens.some((t) => RTL.test(t.raw));
    const baseGap = Math.max(w * 0.028, 24);
    const baselineY = h * 0.06; // puts baseline around 0.52 H when centered at 0

    // Assign per-word visual styles matching Part 3 & Part 4.
    let hollowUsed = 0;
    const styled = tokens.map((tok, i) => {
      const bare = cleanWord(tok.raw);
      const isMinor = MINOR_WORDS.has(bare);
      const r = hashInt(songSeed ^ lineIdx * 997 ^ i * 313);
      const hasParen = /[()]/.test(tok.raw);

      let tier = "medium";
      if (isMinor && splitGraphemes(bare).length <= 3) tier = "small";
      else if (splitGraphemes(bare).length >= 5 || (!isMinor && r % 3 === 0)) tier = "large";

      const px = tier === "small"
        ? Math.min(h * 0.175, w * 0.13)
        : tier === "medium"
          ? Math.min(h * 0.21, w * 0.155)
          : Math.min(h * 0.245, w * 0.18);
      const weight = tier === "small" ? 450 : tier === "medium" ? 580 : 680;
      const upper = tier === "large" && (r % 2 === 0 || (!hasParen && i > 0 && i < tokens.length - 1));
      const text = caseFor(tok.raw, upper ? "upper" : "lower");
      // Occasional hollow outline-only word (like "all", "ya)", "JUST" in frames f0360/f0562).
      const canHollow = tokens.length >= 3 && i > 0 && hollowUsed < 2 && (tier === "large" || hasParen) && r % 4 === 0;
      if (canHollow) hollowUsed += 1;
      return { tok, text, px, weight, hollow: canHollow, plain: TRACKABLE.test(text), rtl: RTL.test(text) };
    });

    // Guarantee at least one crisp outline-only accent on 4+ word ticker rows if none picked.
    if (tokens.length >= 4 && hollowUsed === 0) {
      const pick = clamp(1 + (hashInt(songSeed ^ lineIdx) % (tokens.length - 2)), 1, tokens.length - 1);
      styled[pick].hollow = true;
    }

    const ms = styled.map((s) => measureToken(s.text, s.px, s.weight, -0.012, s.plain));
    const totalW = ms.reduce((sum, m) => sum + m.width, 0) + Math.max(styled.length - 1, 0) * baseGap;
    let x = rtl ? totalW / 2 : -totalW / 2;
    const words = styled.map((s, i) => {
      const m = ms[i];
      const drawX = rtl ? x - m.width : x;
      const word = {
        text: s.text,
        x: drawX,
        y: baselineY,
        cx: drawX + m.width / 2,
        cy: baselineY - m.ascent * 0.48,
        w: m.width,
        px: s.px,
        weight: s.weight,
        trackEm: -0.012,
        plain: s.plain,
        rtl: s.rtl,
        hollow: s.hollow,
        at: s.tok.at,
        enterDir: rtl ? "left" : "right",
        enterDist: Math.max(w * 0.028, 32),
      };
      if (rtl) x -= m.width + baseGap;
      else x += m.width + baseGap;
      return word;
    });

    return {
      kind: "ticker",
      words,
      boxW: totalW,
      boxH: Math.max(...ms.map((m) => m.ascent + m.descent)),
      focusX: words[0]?.cx ?? 0,
      focusY: 0,
      camScale: 1,
      entryFrom: "down",
      rtl,
      firstWordX: words[0]?.cx ?? 0,
      lastWordX: words[words.length - 1]?.cx ?? 0,
    };
  }

  // ---- Build Full 2D World Layout ----

  function buildLineLayout(line, index, prevLayout, w, h) {
    const wordTimed = hasWordTimings(line);
    const tokens = applyWordTimings(tokenize(line.text), line);
    if (!tokens.length) return null;
    const kind = pickLayout(index, tokens, prevLayout, wordTimed);
    if (kind === "justified") return buildJustified(tokens, w, h);
    if (kind === "centered") return buildCentered(tokens, w, h);
    if (kind === "editorial") return buildEditorial(tokens, w, h);
    return buildTicker(tokens, w, h, index);
  }

  function measureBounds(words) {
    let left = Infinity;
    let right = -Infinity;
    let top = Infinity;
    let bottom = -Infinity;
    for (const wd of words) {
      left = Math.min(left, wd.x);
      right = Math.max(right, wd.x + wd.w);
      top = Math.min(top, wd.y - wd.px * 0.78);
      bottom = Math.max(bottom, wd.y + wd.px * 0.14);
    }
    if (!Number.isFinite(left)) return { left: -100, right: 100, top: -60, bottom: 60 };
    return { left, right, top, bottom };
  }

  function ensureWorld(w, h) {
    const key = `${songKey}|${timeline.length}|${Math.round(w)}x${Math.round(h)}`;
    if (worldCacheKey === key && worldNodes.length === timeline.length) return worldNodes;
    worldCacheKey = key;
    clearGhosts();

    let wx = 0;
    let wy = 0;
    let prevLayout = "";
    worldNodes = [];

    for (let i = 0; i < timeline.length; i += 1) {
      const built = buildLineLayout(timeline[i], i, prevLayout, w, h);
      if (!built) {
        worldNodes.push(null);
        continue;
      }
      const bounds = measureBounds(built.words);
      if (i > 0) {
        const prev = worldNodes[i - 1];
        const pb = prev?.bounds ?? { left: -w * 0.25, right: w * 0.25, top: -h * 0.2, bottom: h * 0.2 };
        // Tight screen-edge gaps so previous, next, and upcoming lines sit visibly
        // around the active line just like the reference (f0098-f0145, f0430-f0529).
        const hGap = w * 0.055;
        const vGap = h * 0.085;
        if (prev?.kind === "ticker" && built.kind === "editorial") {
          // Keep the ticker's tail visible off the left edge while placing the block cleanly.
          wx += Math.max(pb.right, 0) + (-bounds.left) + hGap;
          wy += h * 0.02;
        } else if (built.kind === "ticker") {
          // Drop beneath the previous block so the ticker peeks behind the player
          // and the old block remains softly visible cropped along the top edge.
          const drop = pb.bottom + (-bounds.top) + vGap;
          wx += -(built.firstWordX ?? 0) + (built.rtl ? -w * 0.04 : w * 0.04);
          wy += drop;
        } else if (prev?.kind === "editorial" && i % 2 === 1) {
          wy += pb.bottom + (-bounds.top) + vGap;
        } else {
          // Pan rightwards with a tight gap (0.055 W) so both the previous line at the left
          // edge and the next line at the right edge stay visibly framed around the active block.
          wx += pb.right + (-bounds.left) + hGap;
          wy -= h * 0.02 * ((i % 3) - 1);
        }
      }
      prevLayout = built.kind;
      worldNodes.push({
        ...built,
        bounds,
        index: i,
        timeMs: timeline[i].timeMs,
        endMs: timeline[i].endMs,
        wx,
        wy,
      });
    }
    return worldNodes;
  }

  // Fallback node for a single live line when full timeline isn't ready yet.
  let fallbackKey = "";
  let fallbackNode = null;
  function getFallbackNode(line, w, h) {
    const key = `${line.startMs}|${line.text}|${Math.round(w)}x${Math.round(h)}`;
    if (fallbackKey === key && fallbackNode) return fallbackNode;
    fallbackKey = key;
    const built = buildLineLayout({
      timeMs: line.startMs,
      endMs: line.endMs,
      text: line.text,
      words: line.words,
    }, Math.abs(Math.round(line.startMs / 1000)), "", w, h);
    fallbackNode = built ? { ...built, index: 0, timeMs: line.startMs, endMs: line.endMs, wx: 0, wy: 0 } : null;
    return fallbackNode;
  }

  // ---- Smoothstep Path for Ticker Camera Pan ----

  function tickerTargetX(node, ms) {
    const words = node.words;
    if (!words.length) return 0;
    if (words.length === 1) return words[0].cx;

    // Sample slightly ahead so camera leads into the next word continuously.
    const t = ms + TICKER_LOOKAHEAD_MS;
    if (t <= words[0].at) return words[0].cx;
    const last = words[words.length - 1];
    if (t >= last.at) {
      // Gentle carry past the last word as it rings out.
      const extra = clamp((t - last.at) / Math.max(node.endMs - last.at, 400));
      return last.cx + (node.rtl ? -1 : 1) * extra * Math.min(last.w * 0.16, 48);
    }

    for (let i = 0; i < words.length - 1; i += 1) {
      const a = words[i];
      const b = words[i + 1];
      if (t >= a.at && t <= b.at) {
        const span = Math.max(b.at - a.at, 1);
        return mix(a.cx, b.cx, smoothstep((t - a.at) / span));
      }
    }
    return last.cx;
  }

  // ---- Drawing Helpers ----

  function getWordOutline(word, strokeWidth, scale) {
    const safeScale = clamp(scale || 1, 0.5, 2.5);
    const key = `${word.text}\0${word.px.toFixed(2)}\0${word.weight}\0${word.trackEm}\0${word.plain ? 1 : 0}\0${word.rtl ? 1 : 0}\0${strokeWidth.toFixed(2)}\0${safeScale.toFixed(2)}`;
    const existing = outlineCache.get(key);
    if (existing) {
      outlineCache.delete(key);
      outlineCache.set(key, existing);
      return existing;
    }

    const prevDir = ruler.direction;
    const prevAlign = ruler.textAlign;
    const prevBaseline = ruler.textBaseline;
    setFont(ruler, word.px, word.weight, word.trackEm, word.plain);
    ruler.direction = word.rtl ? "rtl" : "ltr";
    ruler.textAlign = "left";
    ruler.textBaseline = "alphabetic";
    const m = ruler.measureText(word.text);
    ruler.direction = prevDir;
    ruler.textAlign = prevAlign;
    ruler.textBaseline = prevBaseline;

    const abLeft = Number.isFinite(m.actualBoundingBoxLeft) ? m.actualBoundingBoxLeft : 0;
    const abRight = Number.isFinite(m.actualBoundingBoxRight) ? m.actualBoundingBoxRight : m.width;
    const abAsc = Math.max(Number.isFinite(m.actualBoundingBoxAscent) ? m.actualBoundingBoxAscent : 0, word.px * 0.85);
    const abDesc = Math.max(Number.isFinite(m.actualBoundingBoxDescent) ? m.actualBoundingBoxDescent : 0, word.px * 0.25);
    const pad = Math.ceil(strokeWidth * 2 + 4);
    const minX = -Math.max(abLeft, 0) - pad;
    const maxX = Math.max(abRight, m.width, 1) + pad;
    const minY = -abAsc - pad;
    const maxY = abDesc + pad;

    const cw = Math.max(1, Math.ceil(maxX - minX));
    const ch = Math.max(1, Math.ceil(maxY - minY));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.ceil(cw * safeScale));
    canvas.height = Math.max(1, Math.ceil(ch * safeScale));

    outlinePixels += canvas.width * canvas.height;
    while (outlinePixels > MAX_OUTLINE_PIXELS && outlineCache.size > 0) {
      dropOutline(outlineCache.keys().next().value);
    }

    const octx = canvas.getContext("2d");
    octx.setTransform(safeScale, 0, 0, safeScale, 0, 0);
    octx.globalCompositeOperation = "source-over";
    octx.globalAlpha = 1;
    octx.filter = "none";
    setFont(octx, word.px, word.weight, word.trackEm, word.plain);
    octx.direction = word.rtl ? "rtl" : "ltr";
    octx.textAlign = "left";
    octx.textBaseline = "alphabetic";
    octx.lineJoin = "round";
    octx.miterLimit = 2;
    octx.lineWidth = strokeWidth * 2;
    octx.strokeStyle = "#fff";
    octx.strokeText(word.text, -minX, -minY);
    octx.globalCompositeOperation = "destination-out";
    octx.fillStyle = "#fff";
    octx.fillText(word.text, -minX, -minY);
    octx.globalCompositeOperation = "source-over";

    const entry = {
      canvas,
      ox: minX,
      oy: minY,
      w: canvas.width / safeScale,
      h: canvas.height / safeScale,
    };
    outlineCache.set(key, entry);
    return entry;
  }

  function drawWordGlyph(ctx, word, fillAlpha, strokeAlpha, strokeWidth, hollow, warm = true, scale = 1) {
    if (!hollow && fillAlpha > 0.004) {
      setFont(ctx, word.px, word.weight, word.trackEm, word.plain);
      ctx.direction = word.rtl ? "rtl" : "ltr";
      ctx.fillStyle = warm
        ? `rgba(255, 246, 238, ${fillAlpha.toFixed(3)})`
        : `rgba(255, 255, 255, ${fillAlpha.toFixed(3)})`;
      ctx.fillText(word.text, word.x, word.y);
    }
    if (strokeAlpha > 0.004) {
      const outline = getWordOutline(word, strokeWidth, scale);
      const prevAlpha = ctx.globalAlpha;
      ctx.globalAlpha = prevAlpha * strokeAlpha;
      ctx.drawImage(outline.canvas, word.x + outline.ox, word.y + outline.oy, outline.w, outline.h);
      ctx.globalAlpha = prevAlpha;
    }
  }

  function getGhostCanvas(node, dpr, h, mode) {
    const blurPx = clamp((h / 1080) * (mode === "prev" ? 6.5 : 7.5), 3, 12);
    const key = `${songKey}|${node.index}|${mode}|${Math.round(h)}|${dpr.toFixed(2)}`;
    const existing = ghostCache.get(key);
    if (existing) {
      ghostCache.delete(key);
      ghostCache.set(key, existing);
      return existing;
    }

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const wd of node.words) {
      minX = Math.min(minX, wd.x - 4);
      maxX = Math.max(maxX, wd.x + wd.w + 4);
      minY = Math.min(minY, wd.y - wd.px * 1.15);
      maxY = Math.max(maxY, wd.y + wd.px * 0.45);
    }
    if (!Number.isFinite(minX)) return null;

    const pad = Math.ceil(blurPx * 3 + 12);
    const cw = Math.max(1, Math.ceil(maxX - minX + pad * 2));
    const ch = Math.max(1, Math.ceil(maxY - minY + pad * 2));
    // Lower resolution for heavily blurred ghosts keeps memory tiny & draws silky fast.
    const scale = Math.min(dpr, 1) * 0.7;
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.ceil(cw * scale));
    canvas.height = Math.max(1, Math.ceil(ch * scale));
    ghostPixels += canvas.width * canvas.height;
    while (ghostPixels > MAX_GHOST_PIXELS && ghostCache.size > 0) {
      dropGhost(ghostCache.keys().next().value);
    }

    const gctx = canvas.getContext("2d");
    gctx.scale(scale, scale);
    gctx.filter = `blur(${clamp(blurPx * scale, 1.5, 10).toFixed(1)}px)`;
    gctx.textAlign = "left";
    gctx.textBaseline = "alphabetic";
    gctx.translate(-minX + pad, -minY + pad);

    const strokeW = Math.max(1.3, (h / 900) * 1.9);
    // Both previous and upcoming ghosts render as soft filled-and-outlined silhouettes
    // so they remain gently legible at the edges (matching f0111-f0120 & f0430-f0529).
    const fillA = mode === "prev" ? 0.68 : 0.62;
    const strokeA = mode === "prev" ? 0.92 : 0.85;
    for (const wd of node.words) {
      drawWordGlyph(gctx, wd, fillA, strokeA, strokeW, wd.hollow, false, scale);
    }
    const entry = { canvas, w: cw, h: ch, ox: minX - pad, oy: minY - pad };
    ghostCache.set(key, entry);
    return entry;
  }

  function drawGhostLine(ctx, node, alpha, dpr, h, mode) {
    if (!node || alpha <= 0.008) return;
    const cached = getGhostCanvas(node, dpr, h, mode);
    if (!cached) return;
    ctx.save();
    ctx.translate(node.wx, node.wy);
    ctx.globalAlpha = alpha;
    ctx.drawImage(cached.canvas, cached.ox, cached.oy, cached.w, cached.h);
    ctx.restore();
  }

  function drawActiveLine(ctx, node, ms, h, alpha, dpr) {
    if (!node || alpha <= 0.005) return;
    const scaleFactor = clamp(h / 1080, 0.55, 2.0);
    const isTicker = node.kind === "ticker";
    const calm = reduced.matches;

    ctx.save();
    ctx.translate(node.wx, node.wy);
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";

    for (const wd of node.words) {
      const age = ms - wd.at;
      // Scale stroke slightly with glyph size so giant hero words keep a crisp bright rim.
      const rim = clamp(1.7 * scaleFactor + wd.px * 0.0045, 1.4, 3.6);
      const strokeW = wd.hollow ? rim * 1.18 : rim;

      if (calm) {
        const lit = age >= -20;
        const fillA = wd.hollow ? 0 : lit ? 0.68 : 0.03;
        const strokeA = lit ? 0.96 : 0.16;
        ctx.globalAlpha = alpha;
        drawWordGlyph(ctx, wd, fillA, strokeA, strokeW, wd.hollow, lit, dpr);
        continue;
      }

      const entered = age > 0;
      const moveDur = wd.enterDir === "up" ? WORD_RISE_MS : WORD_SLIDE_MS;
      const moveT = entered ? clamp(age / moveDur) : 0;
      const fadeT = entered ? clamp(age / WORD_FADE_MS) : 0;

      const moveE = wd.enterDir === "up" ? easeWordRise(moveT) : easeWordSlide(moveT);
      const fadeE = easeWordFade(fadeT);
      const offset = (1 - moveE) * wd.enterDist;

      let dx = 0;
      let dy = 0;
      if (wd.enterDir === "up") dy = offset;
      else if (wd.enterDir === "right") dx = offset;
      else if (wd.enterDir === "left") dx = -offset;

      // Subtle warm luminance peak right after lighting (0.68 -> 0.78 -> 0.68).
      const flash = entered ? clamp(1 - Math.abs(age - 90) / 140) * 0.1 : 0;
      const fillA = wd.hollow ? 0 : mix(0.025, 0.68, fadeE) + flash;
      const strokeA = mix(0.16, 0.96, fadeE);

      // Faint blur on upcoming unlit words that clears in the same 130 ms window.
      const blurBase = isTicker ? 4.2 * scaleFactor : 1.5 * scaleFactor;
      const blurPx = blurBase * (1 - fadeE);

      ctx.save();
      ctx.globalAlpha = alpha;
      if (dx || dy) ctx.translate(dx, dy);
      if (blurPx > 0.35) ctx.filter = `blur(${blurPx.toFixed(1)}px)`;
      drawWordGlyph(ctx, wd, fillA, strokeA, strokeW, wd.hollow, true, dpr);
      ctx.restore();
    }

    ctx.restore();
  }

  // ---- Camera & Active Word Tracking ----

  let activeGlowX = 0.5;
  let activeGlowY = 0.45;
  let lastWake = 0;

  function computeGlowTarget(node, ms, w, h, cx, cy, sc) {
    if (!node || !node.words.length) return [0.5, 0.45];
    const lookMs = ms + GLOW_LOOKAHEAD_MS;
    let idx = node.words.findLastIndex((wd) => wd.at <= lookMs);
    if (idx < 0) idx = 0;
    const wd = node.words[idx];
    const sx = (node.wx + wd.cx - cx) * sc + w / 2;
    const sy = (node.wy + wd.cy - cy) * sc + h / 2;
    // Clamp gently inside the frame so the glow stays lush on wide ticker pans.
    return [clamp(sx / Math.max(w, 1), 0.14, 0.86), clamp(sy / Math.max(h, 1), 0.18, 0.78)];
  }

  function resolveCurrentIndex(ms) {
    if (!timeline.length) return -1;
    const idx = timeline.findLastIndex((l) => l.timeMs <= ms);
    if (idx < 0) return -1;
    const cur = timeline[idx];
    if (ms > cur.endMs + HOLD_AFTER_END_MS && idx === timeline.length - 1) return -1;
    return idx;
  }

  function draw(ctx, w, h, now = performance.now()) {
    if (!isOutfitLoaded()) {
      return { hasLyrics: false, lineKey: "", glowX: activeGlowX, glowY: activeGlowY };
    }
    const dt = lastFrameAt ? clamp((now - lastFrameAt) / 1000, 0, 0.1) : 0.016;
    lastFrameAt = now;
    const ms = liveMs(now);
    const { a, b } = ctx.getTransform();
    const dpr = Math.hypot(a, b) || 1;
    const calm = reduced.matches;

    let nodes = [];
    let curIdx = -1;
    let node = null;

    if (timeline.length) {
      nodes = ensureWorld(w, h);
      curIdx = resolveCurrentIndex(ms);
      if (curIdx >= 0) node = nodes[curIdx];
    } else if (activeLine) {
      node = getFallbackNode(activeLine, w, h);
      curIdx = node ? 0 : -1;
      nodes = node ? [node] : [];
    }

    if (!node) {
      activeIndex = -1;
      activeGlowX = 0.5;
      activeGlowY = 0.45;
      return { hasLyrics: false, lineKey: "", glowX: activeGlowX, glowY: activeGlowY };
    }

    // Desired camera position for the current line.
    let targetX = node.wx + node.focusX;
    let targetY = node.wy + node.focusY;
    let targetScale = node.camScale;

    if (node.kind === "ticker") {
      // Continuously track along the row, landing active word slightly right-of-centre (~0.56 W).
      const leadOffset = node.rtl ? w * 0.06 : -w * 0.06;
      const desiredPan = tickerTargetX(node, ms) - leadOffset;
      if (calm || tickerPanLine !== curIdx || !camInitialized) {
        tickerPanX = desiredPan;
        tickerPanLine = curIdx;
      } else {
        tickerPanX += (desiredPan - tickerPanX) * (1 - Math.exp(-(dt * 1000) / TICKER_FOLLOW_TAU));
      }
      targetX = node.wx + tickerPanX;
      // Subtle +3.5% zoom-in across the row (Part 4).
      const progress = clamp((ms - node.timeMs) / Math.max(node.endMs - node.timeMs, 1000));
      targetScale = node.camScale * (1 + (calm ? 0 : progress * 0.035));
    } else {
      tickerPanLine = -1;
    }

    if (!camInitialized || calm || Math.abs(curIdx - camTargetLine) > 1) {
      camX = camFromX = targetX;
      camY = camFromY = targetY;
      camScale = camFromScale = targetScale;
      camTargetLine = curIdx;
      camStartAt = -Infinity;
      camInitialized = true;
    } else if (curIdx !== camTargetLine) {
      camFromX = camX;
      camFromY = camY;
      camFromScale = camScale;
      camTargetLine = curIdx;
      camStartAt = now;
    }

    const camT = calm || camStartAt === -Infinity ? 1 : clamp((now - camStartAt) / CAM_MOVE_MS);
    const camE = easeCam(camT);
    if (camT < 1) {
      camX = mix(camFromX, targetX, camE);
      camY = mix(camFromY, targetY, camE);
      camScale = mix(camFromScale, targetScale, camE);
    } else {
      camX = targetX;
      camY = targetY;
      camScale = targetScale;
    }
    activeIndex = curIdx;

    // Update glow target (leads the active word by ~110 ms as measured in Part 1).
    [activeGlowX, activeGlowY] = computeGlowTarget(node, ms, w, h, camX, camY, camScale);

    // Draw world plane with camera transform.
    ctx.save();
    ctx.translate(w / 2, h / 2);
    ctx.scale(camScale, camScale);
    ctx.translate(-camX, -camY);

    // Neighbouring ghost lines (always in the 2D plane).
    if (!calm) {
      const prevNode = nodes[curIdx - 1];
      const nextNode = nodes[curIdx + 1];
      const afterNode = nodes[curIdx + 2];

      if (prevNode) {
        // Fade swiftly during line change from crisp-lit down to resting side-ghost opacity.
        const prevAlpha = camT < 1 ? mix(0.85, 0.2, camE) : 0.2;
        drawGhostLine(ctx, prevNode, prevAlpha, dpr, h, "prev");
      }
      if (nextNode) {
        drawGhostLine(ctx, nextNode, 0.18, dpr, h, "next");
      }
      if (afterNode) {
        drawGhostLine(ctx, afterNode, 0.11, dpr, h, "next");
      }
    }

    // Current active line sharp & crisp, lighting during the pan.
    drawActiveLine(ctx, node, ms, h, 1, dpr);

    ctx.restore();

    // Schedule next word/line wakeup under reduced motion.
    if (calm && playing) {
      clearTimeout(lastWake);
      const nextWord = node.words.find((wd) => wd.at > ms + 15);
      const nextAt = nextWord?.at ?? (nodes[curIdx + 1]?.timeMs ?? null);
      if (nextAt != null && nextAt > ms) {
        lastWake = setTimeout(redraw, Math.min(nextAt - ms + 15, 2500));
      }
    }

    return {
      hasLyrics: true,
      lineKey: `${songKey}|${curIdx}|${node.timeMs}`,
      glowX: activeGlowX,
      glowY: activeGlowY,
      layout: node.kind,
    };
  }

  window.VinylBlueprintLyrics = {
    draw,
    getActiveWordPos: () => [activeGlowX, activeGlowY],
    clearCache: clearGhosts,
  };
})();
