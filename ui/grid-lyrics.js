// Grid theme's kinetic typography engine: places every word on one flat
// infinite square grid plane, computes deterministic casing, weights, palette
// colours, tilts and non-overlapping cluster coordinates per song, and drives
// an extreme in-out perspective camera with word-timed whips and accelerating
// scale 0->1 entrances. Load before grid.js and themes.js.
(() => {
  const FONT = '"Montserrat", "Segoe UI Variable Display", "Segoe UI", "Nirmala UI", "Yu Gothic UI", "Malgun Gothic", "Microsoft YaHei UI", sans-serif';

  // ---- Timing & Easing Constants ----

  const ENTER_MS = 155; // ~4.6 frames at 30 fps (Parts 1-3: 4-5 frames)
  const LINE_SUNG_FRAC = 0.88; // Estimate line-only words up to near the next line
  const LINE_MS_PER_SYLLABLE = 520; // Cap per syllable for long instrumental gaps
  const LINE_MAX_SPAN_MS = 6000; // Hard cap on estimated sung span per line
  const WORD_GAP = 0.10; // Min OBB clearance between words
  const LINE_GAP = 0.14; // Min OBB clearance between consecutive lines
  const LENS_K = 0.74; // Must match grid.js barrel distortion constant
  const CHROME_TOP_PX = 84; // Top tabs (#lp .lp-head min-height: 76px) + small margin
  const CHROME_BOTTOM_PX = 96; // Bottom player bar (--bar: 88px) + small margin
  const MAX_LEAD_MOVE_MS = 380; // Crisp phrase-jump whip just before the next line
  const MAX_WORD_MOVE_MS = 280; // Crisp word whip just before the next word
  const HOLD_AFTER_END_MS = 5000;
  const TRACK_DRIFT_MS = 900;
  const SHUTTER_MS = 26; // ~0.8 frame at 30 fps for silky whip + radial scale smear

  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  const clamp = (v, lo = 0, hi = 1) => Math.min(Math.max(v, lo), hi);
  const mix = (a, b, t) => a + (b - a) * t;

  function cubicBezier(x1, y1, x2, y2) {
    const bez = (a, b, t) => 3 * a * t * (1 - t) * (1 - t) + 3 * b * t * t * (1 - t) + t * t * t;
    const dbez = (a, b, t) => 3 * a * (1 - t) * (1 - 3 * t) + 3 * b * t * (2 - 3 * t) + 3 * t * t;
    return (x) => {
      if (x <= 0) return 0;
      if (x >= 1) return 1;
      let lo = 0;
      let hi = 1;
      let t = x;
      for (let i = 0; i < 8; i += 1) {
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

  // Pre-baked camera curves from razor-fast whips to long phrase glides.
  const easeWhip = cubicBezier(0.95, 0, 0.05, 1);
  const easeMid = cubicBezier(0.82, 0, 0.18, 1);
  const easeGlide = cubicBezier(0.62, 0, 0.38, 1);

  function easeCamera(t, durMs) {
    if (t <= 0) return 0;
    if (t >= 1) return 1;
    if (durMs <= 340) return easeWhip(t);
    if (durMs <= 540) {
      const k = (durMs - 340) / 200;
      return mix(easeWhip(t), easeMid(t), k);
    }
    if (durMs <= 820) {
      const k = (durMs - 540) / 280;
      return mix(easeMid(t), easeGlide(t), k);
    }
    return easeGlide(t);
  }

  // Word entrance: accelerating scale 0->1 with dead stop (matches Life/out/FaiR/CaRe).
  function easeScaleIn(t) {
    if (t <= 0) return 0;
    if (t >= 1) return 1;
    return Math.pow(t, 2.8);
  }

  // ---- Script & Determinism Helpers ----

  const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });
  const wordSeg = new Intl.Segmenter(undefined, { granularity: "word" });
  const splitGraphemes = (text) => Array.from(graphemes.segment(text), ({ segment }) => segment);

  const PLAIN_LATIN = /^[\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}]*$/u;
  const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;
  const VOWELS = /[aeiouy]/i;

  const MINOR_WORDS = new Set(
    (
      "a an the and or but of to in on at as if so by for with from into out up down is are am was were be been being " +
      "i me my you your he him his she her we us our they them their it its this that these those who what when where why " +
      "not no oh ooh ah ha ya yeah nah i'm i'll i've i'd you're you'll you've we're they're don't can't won't it's that's " +
      "was there on the out of hai hain ka ki ke ko se mein aur bhi hi to tha thi the ne par da di de nu"
    ).split(" "),
  );

  // Palettes measured in screen-centre light before vignette multiply.
  const RED_PALETTE = [
    [95 / 255, 12 / 255, 17 / 255],   // #5f0c11 (ROaD bright crimson)
    [70 / 255, 15 / 255, 16 / 255],   // #460f10 (Schedule red-maroon)
    [55 / 255, 12 / 255, 19 / 255],   // #370c13 (CONTROL dark red)
    [52 / 255, 12 / 255, 13 / 255],   // #340c0d (She dark maroon)
    [42 / 255, 10 / 255, 11 / 255],   // #2a0a0b (VICTIM maroon)
  ];
  const DARK_PALETTE = [
    [3 / 255, 3 / 255, 8 / 255],      // #030308 black
    [11 / 255, 65 / 255, 93 / 255],   // #0b415d teal ("a")
    [8 / 255, 28 / 255, 72 / 255],    // #081c48 dark navy ("not")
    [8 / 255, 52 / 255, 51 / 255],    // #083433 dark green-teal ("That")
    [11 / 255, 5 / 255, 32 / 255],    // #0b0520 indigo-black ("BeCaME")
    [9 / 255, 34 / 255, 61 / 255],    // #09223d slate navy ("don't")
    [4 / 255, 6 / 255, 15 / 255],     // #04060f blue-black ("out")
  ];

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

  const rand01 = (seed) => (hashInt(seed) >>> 0) / 4294967296;
  const randRange = (seed, lo, hi) => lo + (hi - lo) * rand01(seed);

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

  // ---- Casing Styling (preserves exact spelling & skips non-Latin) ----

  function applyOddCasing(raw, isKey, seed) {
    if (!PLAIN_LATIN.test(raw)) return raw;
    const bare = cleanWord(raw);
    if (!bare) return raw;
    // Always keep standalone pronoun "I" and its contractions capitalized naturally.
    if (/^i($|['’](?:m|ve|ll|d)$)/i.test(bare)) {
      return raw.replace(/i/i, "I");
    }

    const r = rand01(seed);
    if (isKey) {
      if (r < 0.36) return raw.toUpperCase();
      if (r < 0.74) {
        // Odd mixed casing like ROaD, BeCaME, FaiR, MeaN, CaRe: uppercase consonants
        // (and first/last letters depending on length), lowercase interior vowels.
        const chars = Array.from(raw);
        const alphaCount = chars.filter((c) => /[a-z]/i.test(c)).length;
        if (alphaCount < 3) return raw.toUpperCase();
        const variant = hashInt(seed + 13) % 3;
        return chars.map((ch, idx) => {
          if (!/[a-z]/i.test(ch)) return ch;
          if (variant === 0) return VOWELS.test(ch) ? ch.toLowerCase() : ch.toUpperCase();
          if (variant === 1) return (idx === 0 || idx === chars.length - 1 || !VOWELS.test(ch)) ? ch.toUpperCase() : ch.toLowerCase();
          // Alternating emphasis
          return (idx % 2 === 0) ? ch.toUpperCase() : ch.toLowerCase();
        }).join("");
      }
      // Title Case (punctuation-safe)
      return raw.toLowerCase().replace(/\p{L}/u, (c) => c.toUpperCase());
    }

    // Function/minor words: mostly lower or Title Case (occasionally a short caps burst).
    if (r < 0.56) return raw.toLowerCase();
    if (r < 0.94) return raw.toLowerCase().replace(/\p{L}/u, (c) => c.toUpperCase());
    return raw.toUpperCase();
  }

  // ---- Font Readiness ----

  const FONT_CHECKS = ['600 32px "Montserrat"', '700 32px "Montserrat"', '800 32px "Montserrat"'];
  let fontReady = false;
  let fontFailed = false;
  let fontWatching = false;

  function isMontserratReady() {
    return FONT_CHECKS.every((f) => document.fonts.check(f));
  }

  function onFontLoaded() {
    if (fontReady) return;
    fontReady = true;
    fontFailed = false;
    invalidateWorld();
    redraw();
  }

  function onFontUnavailable() {
    if (fontReady || fontFailed) return;
    fontFailed = true;
    redraw();
  }

  function ensureFont() {
    if (fontReady) return true;
    if (!document.fonts) {
      fontReady = true;
      return true;
    }
    if (isMontserratReady()) {
      fontReady = true;
      return true;
    }
    if (!fontWatching) {
      fontWatching = true;
      document.fonts.addEventListener("loadingdone", (event) => {
        const hasMontserrat = event.fontfaces?.some(
          (f) => f.family.replace(/['"]/g, "").toLowerCase() === "montserrat",
        );
        if (!fontReady && isMontserratReady()) {
          onFontLoaded();
        } else if (hasMontserrat) {
          invalidateWorld();
          redraw();
        }
      });
      Promise.allSettled(FONT_CHECKS.map((f) => document.fonts.load(f))).then(
        (results) => {
          const anyLoaded = results.some((r) => r.status === "fulfilled" && r.value && r.value.length > 0);
          if (anyLoaded || isMontserratReady()) {
            onFontLoaded();
          } else {
            onFontUnavailable();
          }
        },
        onFontUnavailable,
      );
    }
    return fontFailed;
  }

  // ---- State ----

  let songKey = "";
  let songSeed = 0;
  let timeline = [];
  let activeLine = null;
  let clockMs = 0;
  let clockAt = 0;
  let playing = false;

  let worldKey = "";
  let words = [];       // All placed word objects
  let keyframes = [];   // Camera keyframes sorted by endMs
  let worldVersion = 0; // Increments when world rebuilds so GPU caches invalidate
  let wakeupTimer = 0;

  const ruler = document.createElement("canvas").getContext("2d");

  function liveMs(now) {
    return clockMs + (playing ? Math.max(0, now - clockAt) : 0);
  }

  function redraw() {
    if (document.body.dataset.theme === "grid") {
      window.dispatchEvent(new Event("vinyldock:redraw"));
    }
  }

  function invalidateWorld() {
    worldKey = "";
    words = [];
    keyframes = [];
    worldVersion += 1;
  }

  new MutationObserver(() => {
    if (document.body.dataset.theme !== "grid") {
      clearTimeout(wakeupTimer);
      wakeupTimer = 0;
    }
  }).observe(document.body, { attributeFilter: ["data-theme"] });

  function setTimeline(lines) {
    const valid = (lines ?? []).filter((l) => l && typeof l.text === "string");
    const mapped = valid
      .map((l) => ({
        timeMs: l.timeMs,
        endMs: l.timeMs + 4200,
        text: l.text.trim(),
        words: l.words,
      }))
      .filter((l) => l.text.length > 0);
    for (let i = 0; i < mapped.length; i += 1) {
      const nextStart = mapped[i + 1]?.timeMs;
      mapped[i].endMs = nextStart != null
        ? Math.max(mapped[i].timeMs + 250, nextStart)
        : mapped[i].timeMs + 4500;
    }
    timeline = mapped;
    invalidateWorld();
  }

  // ---- Event Listeners (exact sync pattern from blueprint-lyrics.js) ----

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
      songSeed = hashText(songKey || "grid");
      activeLine = null;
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
      if (reduced.matches) redraw();
      return;
    }
    const off = detail.positionMs - liveMs(now);
    const jump = !activeLine || Math.abs(off) > 380 || !detail.playing;
    clockMs = jump ? detail.positionMs : liveMs(now) + off * 0.25;
    clockAt = now;
    playing = Boolean(detail.playing);
    activeLine = detail;
    if (reduced.matches && (jump || Math.abs(off) > 380)) redraw();
  });

  // ---- Tokenizing & Word Timing ----

  function tokenize(text) {
    const tokens = [];
    const parts = text.split(/\s+/).filter(Boolean);
    for (const raw of parts) {
      if (!UNSPACED.test(raw)) {
        tokens.push({ raw });
        continue;
      }
      let buf = "";
      for (const { segment } of wordSeg.segment(raw)) {
        if (buf && splitGraphemes(buf + segment).length > 3) {
          tokens.push({ raw: buf });
          buf = "";
        }
        buf += segment;
      }
      if (buf) tokens.push({ raw: buf });
    }
    return tokens;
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

      // 1. Exact normalized stream match.
      if (tStream.length > 0 && tStream === wStream) {
        let tCursor = 0;
        let prevAt = null;
        return tokens.map((tok, i) => {
          const len = tNorms[i].length;
          const rawAt = len > 0 ? timeAtOffset(tCursor) : (prevAt ?? timeAtOffset(0));
          const at = prevAt === null ? rawAt : Math.max(rawAt, prevAt);
          prevAt = at;
          tCursor += len;
          return { ...tok, at, wordTimed: true };
        });
      }

      // 2. Exact active-token count match.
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
          return { ...tok, at, wordTimed: true };
        });
      }

      // 3. Normalized char-length proportional alignment.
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
          return { ...tok, at, wordTimed: true };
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
        return { ...tok, at, wordTimed: true };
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
      return { ...tok, at, wordTimed: false };
    });
  }

  // ---- Glyph Measurement ----

  const MEASURE_PX = 100;
  function measureWordCells(displayText, weight, sizeCells) {
    ruler.font = `${weight} ${MEASURE_PX}px ${FONT}`;
    ruler.textAlign = "center";
    ruler.textBaseline = "alphabetic";
    const m = ruler.measureText(displayText);
    const abLeft = Math.max(m.actualBoundingBoxLeft || 0, 0);
    const abRight = Math.max(m.actualBoundingBoxRight || 0, 0);
    const widthPx = Math.max(m.width, abLeft + abRight, 2 * Math.max(abLeft, abRight), MEASURE_PX * 0.25);
    const ascPx = Math.max(m.actualBoundingBoxAscent || 0, MEASURE_PX * 0.68);
    const descPx = Math.max(m.actualBoundingBoxDescent || 0, MEASURE_PX * 0.14);
    const inkW = (widthPx / MEASURE_PX) * sizeCells;
    const inkH = ((ascPx + descPx) / MEASURE_PX) * sizeCells;
    const ascCells = (ascPx / MEASURE_PX) * sizeCells;
    const descCells = (descPx / MEASURE_PX) * sizeCells;
    // Slight padding so anti-aliased glyph edges never clip against quad edges.
    const pad = sizeCells * 0.08;
    return {
      inkW,
      inkH,
      ascCells,
      descCells,
      quadW: inkW + pad * 2,
      quadH: inkH + pad * 2,
      pad,
    };
  }

  function rotatedExtents(w, h, rad) {
    const c = Math.abs(Math.cos(rad));
    const s = Math.abs(Math.sin(rad));
    return { rw: w * c + h * s, rh: w * s + h * c };
  }

  function wordCorners(cx, cy, w, h, rad) {
    const hw = w * 0.5;
    const hh = h * 0.5;
    const c = Math.cos(rad);
    const s = Math.sin(rad);
    // Matches WORD_VERT clockwise rotation on the y-down world plane.
    return [
      [cx + (-hw) * c - (-hh) * s, cy + (-hw) * s + (-hh) * c],
      [cx + hw * c - (-hh) * s, cy + hw * s + (-hh) * c],
      [cx + hw * c - hh * s, cy + hw * s + hh * c],
      [cx + (-hw) * c - hh * s, cy + (-hw) * s + hh * c],
    ];
  }

  function makeOBB(cx, cy, w, h, rotRad) {
    const cos = Math.cos(rotRad);
    const sin = Math.sin(rotRad);
    return {
      cx,
      cy,
      w,
      h,
      hw: w * 0.5,
      hh: h * 0.5,
      rotRad,
      cos,
      sin,
      rw: w * Math.abs(cos) + h * Math.abs(sin),
      rh: w * Math.abs(sin) + h * Math.abs(cos),
    };
  }

  function obbsOverlap(a, b, pad = 0) {
    const dx = b.cx - a.cx;
    const dy = b.cy - a.cy;
    if (Math.abs(dx) >= (a.rw + b.rw) * 0.5 + pad) return false;
    if (Math.abs(dy) >= (a.rh + b.rh) * 0.5 + pad) return false;

    const ac = Math.abs(a.cos * b.cos + a.sin * b.sin);
    const as = Math.abs(b.sin * a.cos - b.cos * a.sin);

    if (Math.abs(dx * a.cos + dy * a.sin) >= a.hw + b.hw * ac + b.hh * as + pad) return false;
    if (Math.abs(-dx * a.sin + dy * a.cos) >= a.hh + b.hw * as + b.hh * ac + pad) return false;
    if (Math.abs(dx * b.cos + dy * b.sin) >= b.hw + a.hw * ac + a.hh * as + pad) return false;
    if (Math.abs(-dx * b.sin + dy * b.cos) >= b.hh + a.hw * as + a.hh * ac + pad) return false;
    return true;
  }

  const SPATIAL_CELL = 8;
  function createSpatialIndex() {
    const buckets = new Map();
    const all = [];
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;

    function insert(obb) {
      all.push(obb);
      const x0 = obb.cx - obb.rw * 0.5;
      const x1 = obb.cx + obb.rw * 0.5;
      const y0 = obb.cy - obb.rh * 0.5;
      const y1 = obb.cy + obb.rh * 0.5;
      minX = Math.min(minX, x0);
      maxX = Math.max(maxX, x1);
      minY = Math.min(minY, y0);
      maxY = Math.max(maxY, y1);
      const gx0 = Math.floor(x0 / SPATIAL_CELL);
      const gx1 = Math.floor(x1 / SPATIAL_CELL);
      const gy0 = Math.floor(y0 / SPATIAL_CELL);
      const gy1 = Math.floor(y1 / SPATIAL_CELL);
      for (let gx = gx0; gx <= gx1; gx += 1) {
        for (let gy = gy0; gy <= gy1; gy += 1) {
          const k = `${gx},${gy}`;
          let list = buckets.get(k);
          if (!list) {
            list = [];
            buckets.set(k, list);
          }
          list.push(obb);
        }
      }
    }

    function overlaps(obb, pad) {
      if (!all.length) return false;
      const x0 = obb.cx - obb.rw * 0.5 - pad;
      const x1 = obb.cx + obb.rw * 0.5 + pad;
      const y0 = obb.cy - obb.rh * 0.5 - pad;
      const y1 = obb.cy + obb.rh * 0.5 + pad;
      const gx0 = Math.floor(x0 / SPATIAL_CELL);
      const gx1 = Math.floor(x1 / SPATIAL_CELL);
      const gy0 = Math.floor(y0 / SPATIAL_CELL);
      const gy1 = Math.floor(y1 / SPATIAL_CELL);
      const seen = new Set();
      for (let gx = gx0; gx <= gx1; gx += 1) {
        for (let gy = gy0; gy <= gy1; gy += 1) {
          const list = buckets.get(`${gx},${gy}`);
          if (!list) continue;
          for (let i = 0; i < list.length; i += 1) {
            const other = list[i];
            if (seen.has(other)) continue;
            seen.add(other);
            if (obbsOverlap(obb, other, pad)) return true;
          }
        }
      }
      return false;
    }

    return {
      insert,
      overlaps,
      bounds: () => ({ minX, maxX, minY, maxY }),
    };
  }

  function findFreeOffset(startX, startY, prefAngle, stepBase, pad, canPlaceAt, index, envRW, envRH) {
    if (canPlaceAt(startX, startY, pad)) return [startX, startY];
    const dr = Math.max(0.55, stepBase);
    const maxRings = 64;
    for (let ring = 1; ring <= maxRings; ring += 1) {
      const r = ring * dr;
      const count = Math.max(12, Math.min(48, ring * 8));
      for (let k = 0; k < count; k += 1) {
        const ang = prefAngle + (k / count) * Math.PI * 2;
        const tx = startX + Math.cos(ang) * r;
        const ty = startY + Math.sin(ang) * r;
        if (canPlaceAt(tx, ty, pad)) return [tx, ty];
      }
    }
    const b = index.bounds();
    const dx = Math.cos(prefAngle);
    const dy = Math.sin(prefAngle);
    if (Math.abs(dx) >= Math.abs(dy)) {
      const fx = dx >= 0 ? b.maxX + envRW * 0.5 + pad + 1.0 : b.minX - envRW * 0.5 - pad - 1.0;
      if (canPlaceAt(fx, startY, pad)) return [fx, startY];
      return [fx, (b.minY + b.maxY) * 0.5];
    }
    const fy = dy >= 0 ? b.maxY + envRH * 0.5 + pad + 1.0 : b.minY - envRH * 0.5 - pad - 1.0;
    if (canPlaceAt(startX, fy, pad)) return [startX, fy];
    return [(b.minX + b.maxX) * 0.5, fy];
  }

  // Inverse of grid.js forward barrel lens along an axis so ink fills target screen fraction.
  function lensUnscale(frac) {
    const kf = clamp(LENS_K * frac, 0, 1.32);
    return kf < 1e-4 ? frac : Math.tan(kf) / LENS_K;
  }

  // Symmetric vertical fraction around screen centre that stays clear of top tabs & player bar.
  function safeHeightFrac(h) {
    const safeHalfH = Math.max(h * 0.5 - Math.max(CHROME_TOP_PX, CHROME_BOTTOM_PX), h * 0.25);
    return (safeHalfH * 2) / Math.max(h, 1);
  }

  // ---- Framing Helper (landscape-aware, lens-compensated, chrome-safe) ----

  function computeFraming(inkRotW, inkRotH, w, h, isKey, bareLen, unitPx) {
    const scaleRef = unitPx / 360;
    const aspect = w / Math.max(h, 1);
    const safeFracH = safeHeightFrac(h);
    let targetScreenW;
    if (aspect >= 1.2) {
      targetScreenW = isKey
        ? (bareLen >= 8 ? 0.70 : 0.64)
        : (bareLen <= 1 ? 0.34 : bareLen === 2 ? 0.50 : 0.54);
    } else {
      targetScreenW = isKey ? 0.80 : (bareLen <= 1 ? 0.45 : 0.68);
    }
    const baseFillH = aspect >= 1.2 ? (bareLen <= 2 ? 0.50 : 0.56) : (bareLen <= 2 ? 0.36 : 0.42);
    const targetScreenH = Math.min(baseFillH, safeFracH * (bareLen <= 2 ? 0.72 : 0.76));
    const pitchW = (w * lensUnscale(targetScreenW)) / Math.max(inkRotW, 0.2);
    const pitchH = (h * lensUnscale(targetScreenH)) / Math.max(inkRotH, 0.2);
    let pitch = Math.min(pitchW, pitchH);
    const maxPitch = (bareLen <= 2 ? 480 : 360) * scaleRef;
    // Cap long words so they always fit comfortably inside the lens.
    const maxFitPitch = (w * lensUnscale(0.76)) / Math.max(inkRotW, 0.5);
    pitch = Math.max(Math.min(pitch, maxFitPitch, maxPitch), 22);
    return pitch;
  }

  function pickTilt(seed, aspect, isKey) {
    const tiltScale = clamp(1.0 / Math.sqrt(Math.max(aspect, 1)), 0.72, 1.0);
    const tx = randRange(seed + 101, -0.105, 0.105) * tiltScale;
    // Mostly positive ty (top recedes like reference), occasional negative tilt.
    const rawTy = rand01(seed + 107) < 0.78
      ? randRange(seed + 113, 0.025, 0.125)
      : randRange(seed + 113, -0.095, -0.015);
    const ty = (isKey ? rawTy * 0.65 : rawTy) * tiltScale;
    return [tx, ty];
  }

  const COMPASS_DIRS = Array.from({ length: 12 }, (_, k) => {
    const a = (k / 12) * Math.PI * 2;
    return [Math.cos(a), Math.sin(a), a];
  });

  // ---- Deterministic World Layout Builder ----

  function buildWorld(lines, w, h) {
    const unitPx = Math.min(w, h) * 0.5;
    const aspect = w / Math.max(h, 1);

    const firstLineTime = lines[0].timeMs;
    const placed = [];
    const frames = [];
    const index = createSpatialIndex();

    let lastPlaced = null;
    let sheetSumX = 0;
    let sheetSumY = 0;
    let runTilt = 0;
    let runRemaining = 0;
    let prevRed = false;
    let prevDarkIdx = -1;
    let prevWordId = 0;

    let prevMoveAngle = randRange(songSeed + 7, 0, Math.PI * 2);

    for (let li = 0; li < lines.length; li += 1) {
      const line = lines[li];
      const rawTokens = tokenize(line.text);
      if (!rawTokens.length) continue;

      const timedTokens = applyWordTimings(rawTokens, line);

      // Decide which words are key/emphasis words in this line.
      let longestIdx = 0;
      let longestLen = -1;
      const bareList = timedTokens.map((t, ti) => {
        const bare = cleanWord(t.raw);
        const len = splitGraphemes(bare).length;
        const score = MINOR_WORDS.has(bare) ? len * 0.35 : len;
        if (score > longestLen) {
          longestLen = score;
          longestIdx = ti;
        }
        return { bare, len };
      });

      const lineSeed = hashInt(songSeed ^ hashInt(li * 7919 + 17));

      // ---- Word-by-word layout & camera whip for ALL songs (including line-level-only) ----
      for (let ti = 0; ti < timedTokens.length; ti += 1) {
        const tok = timedTokens[ti];
        const wSeed = hashInt(lineSeed ^ hashInt(ti * 2654435761));
        const { bare, len } = bareList[ti];
        const isMinor = MINOR_WORDS.has(bare);
        const isKey = ti === longestIdx || (!isMinor && len >= 4 && rand01(wSeed + 3) < 0.55) || (len >= 6);
        const displayText = applyOddCasing(tok.raw, isKey, wSeed + 5);

        const weight = isKey
          ? (len >= 6 || rand01(wSeed + 7) < 0.55 ? 800 : 700)
          : (len <= 3 ? 600 : 700);
        const sizeCells = isKey
          ? randRange(wSeed + 11, 1.65, 2.55)
          : (len <= 1 ? randRange(wSeed + 11, 0.95, 1.45) : randRange(wSeed + 11, 1.15, 1.85));

        // Alternate black/navy/teal with dark maroon/crimson (like Parts 1-3).
        let color;
        if (isKey || (!prevRed && rand01(wSeed + 19) < 0.55)) {
          color = RED_PALETTE[hashInt(wSeed + 23) % RED_PALETTE.length];
          prevRed = true;
        } else {
          let di = hashInt(wSeed + 29) % DARK_PALETTE.length;
          if (di === prevDarkIdx) di = (di + 1) % DARK_PALETTE.length;
          color = DARK_PALETTE[di];
          prevDarkIdx = di;
          prevRed = false;
        }

        // Rotation: alternating small tilts in -14..+14 deg; short runs sometimes share one tilt.
        let rotDeg;
        if (ti > 0 && runRemaining > 0) {
          rotDeg = runTilt + randRange(wSeed + 31, -1.5, 1.5);
          runRemaining -= 1;
        } else if (isKey && rand01(wSeed + 37) < 0.48) {
          rotDeg = 0; // Hero words like ROaD, CONTROL, BUSY, Schedule often sit level
          runRemaining = 0;
        } else {
          const sign = rand01(wSeed + 41) < 0.5 ? -1 : 1;
          rotDeg = sign * randRange(wSeed + 43, 4, 14);
          if (!isKey && rand01(wSeed + 47) < 0.35) {
            runTilt = rotDeg;
            runRemaining = 1 + (hashInt(wSeed + 53) % 2);
          } else {
            runRemaining = 0;
          }
        }
        const rotRad = (rotDeg * Math.PI) / 180;
        const metrics = measureWordCells(displayText, weight, sizeCells);
        const { rw, rh } = rotatedExtents(metrics.quadW, metrics.quadH, rotRad);
        const inkExt = rotatedExtents(metrics.inkW, metrics.inkH, rotRad);

        // Placement relative to previous word: fill every side (above, below, left, right)
        // tightly around the sheet centroid while varying step direction, zero overlap.
        let cx = 0;
        let cy = 0;
        if (lastPlaced) {
          const minPad = (li > 0 && ti === 0) ? LINE_GAP : WORD_GAP;
          const sheetCx = placed.length ? sheetSumX / placed.length : 0;
          const sheetCy = placed.length ? sheetSumY / placed.length : 0;
          const startIdx = hashInt(wSeed + 59) % COMPASS_DIRS.length;
          let best = null;
          let bestScore = Infinity;

          for (let ring = 0; ring < 3 && !best; ring += 1) {
            const distMul = 1.0 + ring * 0.30;
            for (let k = 0; k < COMPASS_DIRS.length; k += 1) {
              const idx = (startIdx + k) % COMPASS_DIRS.length;
              const [ux, uy, ang] = COMPASS_DIRS[idx];
              const gap = randRange(wSeed + 61 + ring * 37 + k * 7, 0.14, 0.38) * distMul;
              const sepX = (lastPlaced.rw + rw) * 0.5 + gap;
              const sepY = (lastPlaced.rh + rh) * 0.5 + gap;
              // Exact ray distance to clear the previous word's AABB along (ux, uy).
              const t = Math.min(
                sepX / Math.max(Math.abs(ux), 1e-4),
                sepY / Math.max(Math.abs(uy), 1e-4),
              );
              const tx = lastPlaced.cx + ux * t;
              const ty = lastPlaced.cy + uy * t;
              const testOBB = makeOBB(tx, ty, metrics.quadW, metrics.quadH, rotRad);
              if (index.overlaps(testOBB, minPad)) continue;

              // Gently pull toward an oval matching landscape aspect and penalise repeating
              // the previous direction so words wrap above, below, left and right evenly.
              const distCenter = Math.hypot((tx - sheetCx) * 0.55, ty - sheetCy);
              let dAng = Math.abs(ang - prevMoveAngle);
              if (dAng > Math.PI) dAng = Math.PI * 2 - dAng;
              const sameDirPenalty = (1.0 - dAng / Math.PI) * 2.2;
              const jitter = randRange(wSeed + 149 + k * 13, 0, 1.1);
              const score = distCenter + sameDirPenalty + jitter;
              if (score < bestScore) {
                bestScore = score;
                best = { cx: tx, cy: ty, ang };
              }
            }
          }

          if (best) {
            cx = best.cx;
            cy = best.cy;
            prevMoveAngle = best.ang;
          } else {
            const stepBase = Math.max(0.55, Math.min(rw, rh) * 0.30);
            const prefAng = (prevMoveAngle + 2.39996) % (Math.PI * 2);
            [cx, cy] = findFreeOffset(
              lastPlaced.cx,
              lastPlaced.cy,
              prefAng,
              stepBase,
              minPad,
              (tx, ty, pad) => !index.overlaps(makeOBB(tx, ty, metrics.quadW, metrics.quadH, rotRad), pad),
              index,
              rw,
              rh,
            );
            prevMoveAngle = (Math.atan2(cy - lastPlaced.cy, cx - lastPlaced.cx) + Math.PI * 2) % (Math.PI * 2);
          }
        }

        const obb = makeOBB(cx, cy, metrics.quadW, metrics.quadH, rotRad);
        index.insert(obb);

        // Strict timing: word finishes scaling 0->1 right as it is sung (never before first line).
        const isFirstWord = li === 0 && ti === 0;
        const enterEnd = isFirstWord ? tok.at + ENTER_MS : tok.at;
        const enterStart = Math.max(firstLineTime, isFirstWord ? tok.at : tok.at - ENTER_MS);

        const wd = {
          id: ++prevWordId,
          text: displayText,
          weight,
          color,
          sizeCells,
          cx,
          cy,
          rotRad,
          metrics,
          rw: obb.rw,
          rh: obb.rh,
          enterStart,
          enterEnd,
          landAt: tok.at,
          lineIndex: li,
        };
        placed.push(wd);
        lastPlaced = wd;
        sheetSumX += cx;
        sheetSumY += cy;

        const pitch = computeFraming(inkExt.rw, inkExt.rh, w, h, isKey, len, unitPx);
        const [tiltX, tiltY] = pickTilt(wSeed + 97, aspect, isKey);
        const prevEnd = frames.length ? frames[frames.length - 1].endMs : 0;
        const isPhraseJump = li > 0 && ti === 0;
        const gap = frames.length ? tok.at - prevEnd : 0;
        const maxMove = isPhraseJump ? MAX_LEAD_MOVE_MS : MAX_WORD_MOVE_MS;
        const moveDur = frames.length && gap > 0 ? clamp(gap, 95, maxMove) : 0;

        frames.push({
          cu: cx,
          cv: cy,
          pitch,
          tx: tiltX,
          ty: tiltY,
          startMs: tok.at - moveDur,
          endMs: tok.at,
          moveDur,
          lineIndex: li,
        });
      }
    }

    words = placed;
    keyframes = frames;
    worldVersion += 1;
  }

  function ensureWorld(w, h) {
    if (!ensureFont()) return false;
    const lines = timeline.length
      ? timeline
      : activeLine?.text
        ? [{ timeMs: activeLine.startMs, endMs: activeLine.endMs, text: activeLine.text, words: activeLine.words }]
        : [];

    if (!lines.length) {
      if (words.length || keyframes.length) invalidateWorld();
      return false;
    }

    const bucketW = Math.round(w / 16);
    const bucketH = Math.round(h / 16);
    const nextKey = `${songKey}|${bucketW}x${bucketH}|${lines.length}|${lines[0].timeMs}|${lines[0].text}|${fontReady ? 1 : 0}`;
    if (nextKey !== worldKey) {
      worldKey = nextKey;
      buildWorld(lines, w, h);
    }
    return words.length > 0 && keyframes.length > 0;
  }

  // ---- Camera Sampling ----

  function sampleCamera(ms, calm) {
    if (!keyframes.length) {
      return { cu: 0, cv: 0, pitch: 165, tx: -0.05, ty: 0.08, logZoomVel: 0, moving: false };
    }

    // Before first line: rest peacefully on the first pose (empty grid — zero words shown).
    const first = keyframes[0];
    if (ms <= first.endMs) {
      return { cu: first.cu, cv: first.cv, pitch: first.pitch, tx: first.tx, ty: first.ty, logZoomVel: 0, moving: false };
    }

    const last = keyframes[keyframes.length - 1];
    if (ms >= last.endMs) {
      return { cu: last.cu, cv: last.cv, pitch: last.pitch, tx: last.tx, ty: last.ty, logZoomVel: 0, moving: false };
    }

    // Binary search for the first keyframe with endMs > ms.
    let lo = 0;
    let hi = keyframes.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (keyframes[mid].endMs <= ms) lo = mid + 1;
      else hi = mid;
    }
    const next = keyframes[lo];
    const prev = keyframes[Math.max(0, lo - 1)];

    if (calm) {
      return { cu: prev.cu, cv: prev.cv, pitch: prev.pitch, tx: prev.tx, ty: prev.ty, logZoomVel: 0, moving: false };
    }

    if (ms <= next.startMs || next.moveDur <= 0) {
      return { cu: prev.cu, cv: prev.cv, pitch: prev.pitch, tx: prev.tx, ty: prev.ty, logZoomVel: 0, moving: false };
    }

    const t = clamp((ms - next.startMs) / next.moveDur);
    const e = easeCamera(t, next.moveDur);
    const logP0 = Math.log(prev.pitch);
    const logP1 = Math.log(next.pitch);
    const pitch = Math.exp(mix(logP0, logP1, e));

    // Estimate instantaneous log-zoom velocity (per 30fps frame) for focus pull blur.
    const eps = 0.025;
    const tA = clamp(t - eps);
    const tB = clamp(t + eps);
    const dLogP = (logP1 - logP0) * (easeCamera(tB, next.moveDur) - easeCamera(tA, next.moveDur))
      / Math.max(next.moveDur * (tB - tA), 1);
    const logZoomVel = dLogP * 33.3;

    return {
      cu: mix(prev.cu, next.cu, e),
      cv: mix(prev.cv, next.cv, e),
      pitch,
      tx: mix(prev.tx, next.tx, e),
      ty: mix(prev.ty, next.ty, e),
      logZoomVel,
      moving: t > 0.01 && t < 0.99,
    };
  }

  function wordScaleAt(wd, ms, calm) {
    if (calm) return ms >= wd.landAt ? 1 : 0;
    if (ms <= wd.enterStart) return 0;
    if (ms >= wd.enterEnd) return 1;
    const t = clamp((ms - wd.enterStart) / Math.max(wd.enterEnd - wd.enterStart, 1));
    return easeScaleIn(t);
  }

  // ---- Per-Frame Snapshot for Renderer ----

  function getFrame(w, h, now = performance.now()) {
    const calm = reduced.matches;
    const ready = ensureWorld(w, h);
    const ms = liveMs(now);

    if (!ready) {
      return {
        empty: true,
        ms,
        calm,
        worldVersion,
        camera: { cu: 0, cv: 0, pitch: Math.min(w, h) * 0.23, tx: -0.04, ty: 0.075, logZoomVel: 0, moving: false },
        prevCamera: null,
        words: [],
        shutterMs: SHUTTER_MS,
      };
    }

    const firstStart = timeline.length ? timeline[0].timeMs : (activeLine?.startMs ?? 0);
    const lastEnd = timeline.length
      ? timeline[timeline.length - 1].endMs
      : (activeLine?.endMs ?? firstStart + 4000);

    // Strictly nothing shown before the first line (show clean curved glowing grid).
    if (ms < firstStart || ms > lastEnd + HOLD_AFTER_END_MS) {
      scheduleReducedWakeup(ms, firstStart);
      return {
        empty: true,
        ms,
        calm,
        worldVersion,
        camera: sampleCamera(ms, calm),
        prevCamera: null,
        words: [],
        shutterMs: SHUTTER_MS,
      };
    }

    const camera = sampleCamera(ms, calm);
    const prevCamera = calm ? camera : sampleCamera(ms - SHUTTER_MS, false);
    const visible = [];
    for (let i = 0; i < words.length; i += 1) {
      const wd = words[i];
      if (wd.enterStart > ms) continue;
      const sNow = wordScaleAt(wd, ms, calm);
      const sPrev = calm ? sNow : wordScaleAt(wd, ms - SHUTTER_MS, false);
      if (sNow <= 0.004 && sPrev <= 0.004) continue;
      visible.push({ wd, sNow, sPrev });
    }

    // Wake up once for the next word/line when reduced motion stops the rAF loop.
    if (calm && playing) {
      const nextWord = words.find((wd) => wd.landAt > ms + 10);
      scheduleReducedWakeup(ms, nextWord?.landAt ?? null);
    }

    return {
      empty: false,
      ms,
      calm,
      worldVersion,
      camera,
      prevCamera,
      sampleCamera: (t) => sampleCamera(t, calm),
      wordScaleAt: (wd, t) => wordScaleAt(wd, t, calm),
      words: visible,
      shutterMs: SHUTTER_MS,
    };
  }

  function scheduleReducedWakeup(ms, targetMs) {
    clearTimeout(wakeupTimer);
    if (!reduced.matches || !playing || targetMs == null || targetMs <= ms) return;
    wakeupTimer = setTimeout(redraw, Math.min(targetMs - ms + 12, 2500));
  }

  // ---- High-Res Alpha-Mask Rasterizer for Word Textures ----

  function rasterizeWord(wd) {
    // High base resolution for razor-sharp close-up glyphs (up to 768 px wide).
    const maxPxW = 768;
    const maxPxH = 384;
    const scaleX = maxPxW / Math.max(wd.metrics.quadW, 0.2);
    const scaleY = maxPxH / Math.max(wd.metrics.quadH, 0.2);
    const pxPerCell = clamp(Math.min(scaleX, scaleY), 72, 220);

    const cw = Math.max(16, Math.ceil(wd.metrics.quadW * pxPerCell));
    const ch = Math.max(16, Math.ceil(wd.metrics.quadH * pxPerCell));
    const canvas = document.createElement("canvas");
    canvas.width = cw;
    canvas.height = ch;
    const ctx = canvas.getContext("2d");
    ctx.clearRect(0, 0, cw, ch);
    ctx.fillStyle = "#ffffff";
    ctx.font = `${wd.weight} ${(wd.sizeCells * pxPerCell).toFixed(2)}px ${FONT}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";
    // Vertically centre ink box inside canvas.
    const baselineY = ch * 0.5 + (wd.metrics.ascCells - wd.metrics.descCells) * 0.5 * pxPerCell;
    ctx.fillText(wd.text, cw * 0.5, baselineY);
    return canvas;
  }

  function debugBoxes() {
    return words.map((wd) => ({
      id: wd.id,
      lineIndex: wd.lineIndex,
      text: wd.text,
      cx: wd.cx,
      cy: wd.cy,
      rotRad: wd.rotRad,
      w: wd.metrics.quadW,
      h: wd.metrics.quadH,
      inkW: wd.metrics.inkW,
      inkH: wd.metrics.inkH,
      corners: wordCorners(wd.cx, wd.cy, wd.metrics.quadW, wd.metrics.quadH, wd.rotRad),
    }));
  }

  window.VinylGridLyrics = {
    FONT,
    getFrame,
    rasterizeWord,
    debugBoxes,
  };
})();
