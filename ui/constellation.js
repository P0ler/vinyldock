// Constellation theme: over the cover art, or over your own wallpaper when the
// window is an overlay (themes.js), each sung word gets a four-point star and a
// bold sans label linked to the previous star by a straight hairline. Words
// accumulate across the group and clear in one frame when the next group begins.
// Load before themes.js.
(() => {
  const FONT = '-apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI Variable Display", "Segoe UI", system-ui, sans-serif';
  const MAX_GROUP_WORDS = 14;
  const LINE_GAP_BREAK_MS = 1600;
  const LONG_SILENCE_CLEAR_MS = 3500;
  const LEAD_MAX_MS = 270;
  const LEAD_MIN_MS = 40;
  const DRAW_MIN_MS = 170;
  const DRAW_MAX_MS = 1300;
  const TEXT_IN_MS = 50;
  const CROSSFADE_MS = 55;
  const OVERLAP_MS = 75;
  const LINGER_PAUSE_MS = 170;

  const STOP_WORDS = new Set([
    "a", "an", "the", "to", "in", "on", "at", "of", "for", "and", "or", "but",
    "is", "am", "are", "was", "were", "be", "been", "being", "i", "me", "my",
    "we", "us", "our", "you", "your", "he", "him", "his", "she", "her", "it",
    "its", "they", "them", "their", "so", "as", "if", "by", "up", "no", "not",
    "do", "did", "does", "go", "got", "too", "just", "like", "that", "this",
    "with", "from", "have", "has", "had", "will", "would", "can", "could",
    "oh", "ooh", "yeah", "yea", "uh", "ah", "na", "la", "da", "hmm",
  ]);

  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  const view = { x: 0, y: 0 };

  // Each word gives a push that swells in and dies away, never jumping.
  const beat = { drive: 0, swell: 0, at: 0 };
  const kicked = () => (reduced.matches ? 0 : Math.min(beat.swell, 1));

  function pulse() {
    const now = performance.now();
    const passed = Math.min(now - beat.at, 100);
    beat.at = now;
    if (reduced.matches) {
      beat.drive = 0;
      beat.swell = 0;
      return;
    }
    beat.drive *= Math.exp(-passed / 520);
    beat.swell += (beat.drive - beat.swell) * (1 - Math.exp(-passed / 260));
  }

  // Track and lyric timing state.
  let trackKey = "";
  let timelineLines = null; // From vinyldock:lyrics (all synced lines).
  let currentLine = null; // From vinyldock:line (fallback when timeline absent).
  let songPosMs = 0;
  let songPlaying = false;
  let linePlaying = false;
  let posAt = 0;
  let groups = [];
  let fallbackKey = "";
  let fallbackGroups = [];
  let lastBornKey = "";
  let layoutCache = { key: "", data: null };

  function resetLyrics() {
    groups = [];
    fallbackKey = "";
    fallbackGroups = [];
    lastBornKey = "";
    layoutCache = { key: "", data: null };
  }

  window.addEventListener("vinyldock:track", ({ detail }) => {
    const nextTrack = detail?.title ? detail : null;
    const nextKey = nextTrack ? JSON.stringify([nextTrack.title, nextTrack.artist, nextTrack.album]) : "";
    if (nextKey !== trackKey) {
      trackKey = nextKey;
      timelineLines = null;
      currentLine = null;
      linePlaying = false;
      resetLyrics();
      beat.drive = 0;
      beat.swell = 0;
    }
    if (nextTrack) {
      if (typeof nextTrack.positionMs === "number") {
        songPosMs = nextTrack.positionMs;
        posAt = performance.now();
      }
      songPlaying = Boolean(nextTrack.playing);
    } else {
      songPosMs = 0;
      songPlaying = false;
      posAt = performance.now();
    }
  });

  window.addEventListener("vinyldock:lyrics", ({ detail }) => {
    timelineLines = detail?.lines?.length ? detail.lines : null;
    layoutCache = { key: "", data: null };
    lastBornKey = "";
    groups = timelineLines ? buildGroups(timelineLines) : [];
  });

  window.addEventListener("vinyldock:line", ({ detail }) => {
    currentLine = detail?.text ? detail : null;
    linePlaying = Boolean(currentLine?.playing);
    if (detail && typeof detail.positionMs === "number") {
      songPosMs = detail.positionMs;
      songPlaying = Boolean(detail.playing);
      posAt = performance.now();
    }
  });

  const clamp = (x, lo = 0, hi = 1) => Math.min(Math.max(x, lo), hi);
  const easeOutCubic = (x) => 1 - (1 - clamp(x)) ** 3;
  const hasWordChar = (text) => /[\p{L}\p{N}]/u.test(text);
  const bareText = (text) => text.replace(/[^\p{L}\p{M}\p{N}]/gu, "");
  const isCjkLike = (text) => /[\u3000-\u9fff\uac00-\ud7af\u0e00-\u0e7f]/.test(text);

  // Small seeded generator, so a group always draws the same shape.
  function random(seed) {
    let state = 2166136261;
    for (const char of seed) state = Math.imul(state ^ char.codePointAt(0), 16777619);
    return () => {
      state = Math.imul(state ^ (state >>> 15), 2246822507);
      state = Math.imul(state ^ (state >>> 13), 3266489909);
      return ((state ^= state >>> 16) >>> 0) / 4294967296;
    };
  }

  // Extract words with exact spelling/case as given by the lyrics. Uses real
  // word timestamps when present, otherwise spreads the line duration smoothly.
  function extractLineWords(line, lineEndMs) {
    const startMs = line.timeMs ?? line.startMs ?? 0;
    const endMs = Math.max(lineEndMs, startMs + 250);
    if (line.words?.length) {
      const cleaned = [];
      for (const word of line.words) {
        const text = (word?.text ?? "").trim();
        if (!text) continue;
        cleaned.push({ text, startMs: Number.isFinite(word.timeMs) ? word.timeMs : startMs });
      }
      if (cleaned.length) {
        // Keep word timestamps non-decreasing in case a source has minor glitches.
        for (let i = 1; i < cleaned.length; i += 1) {
          if (cleaned[i].startMs < cleaned[i - 1].startMs) cleaned[i].startMs = cleaned[i - 1].startMs;
        }
        return cleaned;
      }
    }
    const raw = (line.text ?? "").trim();
    if (!raw || !hasWordChar(raw)) return [];
    const tokens = raw.split(/\s+/).filter(Boolean);
    if (!tokens.length) return [];
    const beats = tokens.map((word) => {
      const bare = bareText(word).toLowerCase();
      const vowels = bare.match(/[aeiouyàáâäãåæèéêëìíîïòóôöõøùúûü]+/gi);
      const count = vowels ? vowels.length : Math.max(1, [...bare].length * 0.45);
      return count + 0.35 + (/[,.;:!?…]$/.test(word) ? 0.6 : 0);
    });
    const total = beats.reduce((sum, b) => sum + b, 0);
    const room = Math.max(250, (endMs - startMs) * 0.94);
    const span = Math.min(room, total * 390 + 300);
    let used = 0;
    return tokens.map((text, i) => {
      const wordStart = startMs + (used / total) * span;
      used += beats[i];
      return { text, startMs: wordStart };
    });
  }

  function pickEmphasis(words) {
    const maxLarge = words.length < 4 ? 0 : words.length < 10 ? 1 : 2;
    if (maxLarge === 0) return words.map(() => "small");
    const candidates = words
      .map((word, index) => {
        const bare = bareText(word.text);
        const len = [...bare].length;
        const minLen = isCjkLike(bare) ? 2 : 4;
        if (!bare || len < minLen || STOP_WORDS.has(bare.toLowerCase())) return null;
        if (word.dur < 650) return null;
        const score = Math.min(word.dur, 1800) * 0.65 + Math.min(len, 10) * 90;
        return score >= 650 ? { index, score } : null;
      })
      .filter(Boolean)
      .sort((a, b) => b.score - a.score);

    const tiers = words.map(() => "small");
    const chosen = [];
    for (const candidate of candidates) {
      if (chosen.length >= maxLarge) break;
      if (chosen.some((idx) => Math.abs(idx - candidate.index) < 3)) continue;
      chosen.push(candidate.index);
      tiers[candidate.index] = "large";
    }
    return tiers;
  }

  // Group consecutive lyric lines into constellations of up to MAX_GROUP_WORDS.
  // Breaks on instrumental lines, pauses > LINE_GAP_BREAK_MS, or when adding
  // the next line would overflow MAX_GROUP_WORDS.
  function buildGroups(rawLines) {
    const lineChunks = [];
    for (let i = 0; i < rawLines.length; i += 1) {
      const line = rawLines[i];
      const text = (line?.text ?? "").trim();
      const lineStart = line?.timeMs ?? 0;
      const nextLineStart = rawLines[i + 1]?.timeMs ?? lineStart + 4000;
      if (!text || !hasWordChar(text)) continue;
      const extracted = extractLineWords(line, nextLineStart);
      if (!extracted.length) continue;
      // Split very long single lines into balanced chunks of at most MAX_GROUP_WORDS.
      if (extracted.length <= MAX_GROUP_WORDS) {
        lineChunks.push({ words: extracted, lineStart, lineEnd: nextLineStart });
      } else {
        const parts = Math.ceil(extracted.length / MAX_GROUP_WORDS);
        const per = Math.ceil(extracted.length / parts);
        for (let p = 0; p < extracted.length; p += per) {
          const slice = extracted.slice(p, p + per);
          const sliceEnd = extracted[p + per]?.startMs ?? nextLineStart;
          lineChunks.push({ words: slice, lineStart: slice[0].startMs, lineEnd: sliceEnd });
        }
      }
    }

    const packed = [];
    for (const chunk of lineChunks) {
      const lastGroup = packed.at(-1);
      const canMerge =
        lastGroup &&
        lastGroup.words.length + chunk.words.length <= MAX_GROUP_WORDS &&
        chunk.words[0].startMs >= lastGroup.words.at(-1).startMs &&
        chunk.words[0].startMs - lastGroup.lineEnd <= LINE_GAP_BREAK_MS &&
        chunk.words[0].startMs - lastGroup.words.at(-1).startMs <= 2200;
      if (canMerge) {
        lastGroup.words.push(...chunk.words);
        lastGroup.lineEnd = chunk.lineEnd;
      } else {
        packed.push({ words: [...chunk.words], lineStart: chunk.lineStart, lineEnd: chunk.lineEnd });
      }
    }

    // First compute each group's firstBirthMs so the previous group knows when to cut.
    const firstBirths = packed.map((g) => {
      const firstS = g.words[0].startMs;
      const firstNext = g.words[1]?.startMs ?? g.lineEnd;
      const firstDur = Math.max(firstNext - firstS, 120);
      return Math.max(0, firstS - Math.min(LEAD_MAX_MS, Math.max(80, firstDur * 0.5)));
    });

    return packed.map((g, gi) => {
      const nextGroupFirstBirth = firstBirths[gi + 1] ?? Infinity;
      const words = [];
      for (let i = 0; i < g.words.length; i += 1) {
        const S = g.words[i].startMs;
        const isLast = i === g.words.length - 1;
        const nextS = isLast ? Math.min(g.lineEnd, S + 2200) : g.words[i + 1].startMs;
        const dur = Math.max(nextS - S, 120);
        const gapAfter = isLast
          ? (Number.isFinite(nextGroupFirstBirth) ? nextGroupFirstBirth - S : 2600)
          : nextS - S;
        const hasPauseAfter = gapAfter > (isLast ? 2200 : 1600);
        const endMs = hasPauseAfter ? S + Math.min(dur * 0.72, 1300) : S + dur;
        const lead = i === 0
          ? Math.min(LEAD_MAX_MS, Math.max(80, dur * 0.5))
          : clamp(dur * 0.22, LEAD_MIN_MS, LEAD_MAX_MS);
        let birthMs = i === 0 ? Math.max(0, S - lead) : Math.max(S - lead, words[i - 1].startMs + 40);
        birthMs = Math.min(birthMs, S);
        if (i > 0) birthMs = Math.max(birthMs, words[i - 1].birthMs);
        const drawMs = clamp(endMs - birthMs, DRAW_MIN_MS, DRAW_MAX_MS);
        const finishMs = hasPauseAfter
          ? endMs + LINGER_PAUSE_MS
          : isLast
            ? nextGroupFirstBirth
            : Math.min(nextS + OVERLAP_MS, endMs + LINGER_PAUSE_MS);
        words.push({
          text: g.words[i].text,
          startMs: S,
          endMs,
          birthMs,
          drawMs,
          finishMs,
          dur,
          tier: "small",
        });
      }
      const tiers = pickEmphasis(words);
      for (let i = 0; i < words.length; i += 1) words[i].tier = tiers[i];
      const lastFinish = words.at(-1).finishMs;
      const clearAtMs = Number.isFinite(nextGroupFirstBirth) && nextGroupFirstBirth - lastFinish <= LONG_SILENCE_CLEAR_MS
        ? nextGroupFirstBirth
        : Math.min(nextGroupFirstBirth, lastFinish + LONG_SILENCE_CLEAR_MS);
      return {
        key: `${gi}|${Math.round(words[0].startMs)}|${words.map((word) => word.text).join(" ")}`,
        words,
        firstBirthMs: words[0].birthMs,
        clearAtMs,
      };
    });
  }

  function activeGroupsList() {
    if (groups.length) return groups;
    if (!currentLine?.text || !hasWordChar(currentLine.text)) return [];
    const key = `${currentLine.startMs}|${currentLine.endMs}|${currentLine.text}|${currentLine.words?.length ?? 0}`;
    if (key !== fallbackKey) {
      fallbackKey = key;
      fallbackGroups = buildGroups([
        { timeMs: currentLine.startMs, text: currentLine.text, words: currentLine.words },
        { timeMs: currentLine.endMs, text: "" },
      ]);
      // Ensure the single fallback line stays visible up to endMs + grace.
      if (fallbackGroups.length) {
        const last = fallbackGroups[fallbackGroups.length - 1];
        last.clearAtMs = Math.max(last.clearAtMs, (currentLine.endMs ?? 0) + 1200);
      }
    }
    return fallbackGroups;
  }

  function setFont(ctx, weight, size, trackingEm) {
    ctx.font = `${weight} ${size}px ${FONT}`;
    if ("letterSpacing" in ctx) ctx.letterSpacing = trackingEm ? `${trackingEm}em` : "0px";
  }

  function rectsOverlap(a, b, pad = 4) {
    return (
      a.x1 - pad < b.x2 + pad &&
      a.x2 + pad > b.x1 - pad &&
      a.y1 - pad < b.y2 + pad &&
      a.y2 + pad > b.y1 - pad
    );
  }

  function overlapArea(a, b, pad = 4) {
    const ox = Math.max(0, Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1) + pad * 2);
    const oy = Math.max(0, Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1) + pad * 2);
    return ox * oy;
  }

  // Compute deterministic star coordinates and label boxes inside the center
  // band, keeping every label on screen and free of collisions.
  function layoutGroup(group, ctx, w, h) {
    const cacheKey = `${group.key}|${Math.round(w)}x${Math.round(h)}`;
    if (layoutCache.key === cacheKey && layoutCache.data) return layoutCache.data;

    const span = Math.min(w, h * 1.6);
    const padX = Math.max(16, w * 0.035);
    const topLimit = Math.max(24, h * 0.14);
    const bottomLimit = h - Math.max(78, h * 0.12);
    const starDoneSmall = Math.max(4.5, span * 0.009);
    const starDoneLarge = Math.max(7, span * 0.0145);
    const starPeakSmall = Math.max(6, span * 0.012);
    const starPeakLarge = Math.max(10.5, span * 0.0225);

    const xMin = Math.min(Math.max(padX + 18, w * 0.17), w * 0.45);
    const xMax = Math.max(Math.min(w - padX - 18, w * 0.85), w * 0.55);
    const yMin = Math.min(Math.max(topLimit + h * 0.08, h * 0.36), h * 0.48);
    const yMax = Math.max(Math.min(bottomLimit - h * 0.08, h * 0.72), h * 0.56);

    function solve(scaleFactor) {
      const next = random(group.key);
      const nodes = [];
      const doneRects = [];
      const starRects = [];
      const maxSingleW = Math.max(80, w - padX * 2 - 8);
      let hadDoneOverlap = false;

      // Measure every word at this scaleFactor first.
      const metrics = group.words.map((word) => {
        const isLarge = word.tier === "large";
        const baseActive = isLarge ? Math.max(24, h * 0.112 * scaleFactor) : Math.max(14, h * 0.050 * scaleFactor);
        const activeWeight = 700;
        const doneWeight = isLarge ? 500 : 600;
        const activeTrack = isLarge ? -0.02 : -0.01;
        const doneTrack = isLarge ? -0.015 : -0.005;

        setFont(ctx, activeWeight, baseActive, activeTrack);
        const measured = Math.max(ctx.measureText(word.text).width, 1);
        const capW = isLarge ? Math.min(maxSingleW, Math.max(w * 0.44, 180)) : maxSingleW;
        const fit = measured > capW ? capW / measured : 1;
        const activeSize = Math.max(11, baseActive * fit);
        const doneSize = Math.max(9.5, activeSize * (isLarge ? 0.57 : 0.58));

        setFont(ctx, activeWeight, activeSize, activeTrack);
        const activeW = ctx.measureText(word.text).width;
        setFont(ctx, doneWeight, doneSize, doneTrack);
        const doneW = ctx.measureText(word.text).width;

        const doneR = isLarge ? starDoneLarge : starDoneSmall;
        const peakR = isLarge ? starPeakLarge : starPeakSmall;
        const gapActive = Math.max(activeSize * 0.95 + peakR * 0.55, (isLarge ? h * 0.155 : h * 0.060) * scaleFactor * fit);
        const gapDone = Math.max(doneSize * 0.9 + doneR * 0.7, (isLarge ? h * 0.088 : h * 0.037) * scaleFactor * fit);

        return {
          isLarge,
          activeSize,
          doneSize,
          activeWeight,
          doneWeight,
          activeTrack,
          doneTrack,
          activeW,
          doneW,
          doneR,
          peakR,
          gapActive,
          gapDone,
        };
      });

      function placeLabel(px, py, m) {
        let side = py < h * 0.54 ? 1 : -1;
        const activeBoxH = m.activeSize * 1.18;
        const doneBoxH = m.doneSize * 1.18;
        // Flip side if the preferred side would push the active label out of bounds.
        const prefTop = py + side * m.gapActive - activeBoxH / 2;
        const prefBottom = py + side * m.gapActive + activeBoxH / 2;
        if (prefTop < topLimit || prefBottom > bottomLimit) {
          const altSide = -side;
          const altTop = py + altSide * m.gapActive - activeBoxH / 2;
          const altBottom = py + altSide * m.gapActive + activeBoxH / 2;
          if (altTop >= topLimit && altBottom <= bottomLimit) side = altSide;
        }
        const halfA = m.activeW / 2;
        const halfD = m.doneW / 2;
        const labelXActive = clamp(px, padX + halfA, Math.max(padX + halfA, w - padX - halfA));
        const labelXDone = clamp(px, padX + halfD, Math.max(padX + halfD, w - padX - halfD));
        const labelYActive = clamp(
          py + side * m.gapActive,
          topLimit + activeBoxH / 2,
          Math.max(topLimit + activeBoxH / 2, bottomLimit - activeBoxH / 2),
        );
        const labelYDone = clamp(
          py + side * m.gapDone,
          topLimit + doneBoxH / 2,
          Math.max(topLimit + doneBoxH / 2, bottomLimit - doneBoxH / 2),
        );
        const activeRect = {
          x1: labelXActive - halfA,
          x2: labelXActive + halfA,
          y1: labelYActive - activeBoxH / 2,
          y2: labelYActive + activeBoxH / 2,
        };
        const doneRect = {
          x1: labelXDone - halfD,
          x2: labelXDone + halfD,
          y1: labelYDone - doneBoxH / 2,
          y2: labelYDone + doneBoxH / 2,
        };
        return { side, labelXActive, labelYActive, labelXDone, labelYDone, activeRect, doneRect };
      }

      const targetMin = w * 0.14;
      const targetMax = w * 0.36;
      const starPad = Math.max(10, span * 0.015);
      let prevDirY = next() < 0.5 ? -1 : 1;

      function scoreCandidate(px, py, m, index) {
        const placed = placeLabel(px, py, m);
        const sRect = { x1: px - m.doneR, x2: px + m.doneR, y1: py - m.doneR, y2: py + m.doneR };
        let donePen = 0;
        let activePen = 0;
        let starPen = 0;
        for (let j = 0; j < nodes.length; j += 1) {
          if (rectsOverlap(placed.doneRect, doneRects[j], 5)) donePen += overlapArea(placed.doneRect, doneRects[j], 5) + 800;
          if (rectsOverlap(placed.doneRect, starRects[j], 4)) starPen += overlapArea(placed.doneRect, starRects[j], 4) + 500;
          if (rectsOverlap(sRect, doneRects[j], 4)) starPen += overlapArea(sRect, doneRects[j], 4) + 500;
          const sd = Math.hypot(px - nodes[j].x, py - nodes[j].y);
          if (sd < m.doneR + nodes[j].m.doneR + starPad) starPen += 1200;
          if (rectsOverlap(placed.activeRect, doneRects[j], 4)) activePen += overlapArea(placed.activeRect, doneRects[j], 4) + 120;
        }
        // Keep consecutive active labels apart so crossfade handovers stay clean.
        if (index > 0 && rectsOverlap(placed.activeRect, nodes[index - 1].activeRect, 6)) {
          activePen += overlapArea(placed.activeRect, nodes[index - 1].activeRect, 6) + 250;
        }
        // Avoid the label overlapping its own star when heavily clamped on tiny screens.
        if (rectsOverlap(placed.doneRect, sRect, 2)) starPen += 900;

        let shapePen = 0;
        if (index === 0) {
          const dx = Math.abs(px - w * 0.44) / Math.max(w, 1);
          const dy = Math.abs(py - h * 0.50) / Math.max(h, 1);
          shapePen += (dx * 0.8 + dy * 1.4) * 180;
        } else {
          const prev = nodes[index - 1];
          const d = Math.hypot(px - prev.x, py - prev.y);
          if (d < targetMin) shapePen += ((targetMin - d) / Math.max(targetMin, 1)) * 260;
          else if (d > targetMax) shapePen += ((d - targetMax) / Math.max(targetMax, 1)) * 180;
          // Favor vertical zigzag alternation across the band.
          const dy = py - prev.y;
          if (Math.sign(dy) === prevDirY && Math.abs(dy) > h * 0.04) shapePen += 100;
          if (Math.abs(dy) < h * 0.06) shapePen += 70;
        }

        // Strongly prioritize zero finished-label / star overlap, then active clearance, then zigzag feel.
        return {
          placed,
          sRect,
          donePen,
          cost: donePen * 100 + starPen * 40 + activePen * 2 + shapePen,
        };
      }

      for (let i = 0; i < group.words.length; i += 1) {
        const m = metrics[i];
        let best = null;
        for (let attempt = 0; attempt < 64; attempt += 1) {
          let px;
          let py;
          if (i === 0) {
            px = xMin + (0.18 + next() * 0.64) * (xMax - xMin);
            py = yMin + (0.2 + next() * 0.6) * (yMax - yMin);
          } else {
            const prev = nodes[i - 1];
            const dist = targetMin + next() * (targetMax - targetMin);
            const flip = next() < 0.78 ? -prevDirY : prevDirY;
            let horizDir = next() < 0.5 ? 1 : -1;
            if (prev.x > w * 0.72 && next() < 0.75) horizDir = -1;
            else if (prev.x < w * 0.28 && next() < 0.75) horizDir = 1;
            const spread = 0.28 + next() * 0.88;
            px = clamp(prev.x + horizDir * Math.cos(spread) * dist, xMin, xMax);
            py = clamp(prev.y + flip * Math.sin(spread) * dist * 0.85, yMin, yMax);
            if (attempt > 36) {
              // Broaden across the whole band if the local neighborhood is crowded.
              px = xMin + next() * (xMax - xMin);
              py = yMin + next() * (yMax - yMin);
            }
          }
          const scored = scoreCandidate(px, py, m, i);
          if (!best || scored.cost < best.cost) best = { px, py, ...scored };
          if (scored.donePen === 0 && scored.cost < 140) break;
        }

        // Deterministic grid fallback if random attempts still hit an overlap.
        if (best.donePen > 0) {
          const cols = 10;
          const rows = 6;
          for (let r = 0; r < rows; r += 1) {
            for (let c = 0; c < cols; c += 1) {
              const px = xMin + (c / Math.max(cols - 1, 1)) * (xMax - xMin);
              const py = yMin + (r / Math.max(rows - 1, 1)) * (yMax - yMin);
              const scored = scoreCandidate(px, py, m, i);
              if (scored.cost < best.cost) best = { px, py, ...scored };
            }
          }
        }

        if (best.donePen > 0) hadDoneOverlap = true;
        if (i > 0) {
          const dy = best.py - nodes[i - 1].y;
          if (Math.abs(dy) > 4) prevDirY = Math.sign(dy);
        }
        nodes.push({ word: group.words[i], x: best.px, y: best.py, m, ...best.placed });
        doneRects.push(best.placed.doneRect);
        starRects.push(best.sRect);
      }

      return { nodes, hadDoneOverlap };
    }

    let result = solve(1);
    for (let s = 0; s < 3 && result.hadDoneOverlap; s += 1) {
      result = solve(0.84 ** (s + 1));
    }
    setFont(ctx, 400, 12, 0);
    layoutCache = { key: cacheKey, data: result.nodes };
    return result.nodes;
  }

  // Concave upright 4-point sparkle with N/E/S/W tips and no rotation.
  function sparkle(ctx, x, y, r) {
    if (r <= 0.15) return;
    if (r < 2.2) {
      ctx.beginPath();
      ctx.arc(x, y, Math.max(r, 1), 0, Math.PI * 2);
      ctx.fill();
      return;
    }
    const c = r * 0.08;
    ctx.beginPath();
    ctx.moveTo(x, y - r);
    ctx.quadraticCurveTo(x + c, y - c, x + r, y);
    ctx.quadraticCurveTo(x + c, y + c, x, y + r);
    ctx.quadraticCurveTo(x - c, y + c, x - r, y);
    ctx.quadraticCurveTo(x - c, y - c, x, y - r);
    ctx.closePath();
    ctx.fill();
  }

  function drawStarGlow(ctx, x, y, radius, alpha) {
    if (alpha <= 0.004 || radius <= 1) return;
    const halo = ctx.createRadialGradient(x, y, 0, x, y, radius);
    halo.addColorStop(0, `rgba(218, 208, 236, ${(0.34 * alpha).toFixed(3)})`);
    halo.addColorStop(0.5, `rgba(196, 182, 224, ${(0.14 * alpha).toFixed(3)})`);
    halo.addColorStop(1, "rgba(196, 182, 224, 0)");
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawConstellation(ctx, w, h) {
    const list = activeGroupsList();
    if (!list.length) return;
    const songNowMs = songPosMs + (songPlaying ? Math.max(0, performance.now() - posAt) : 0);

    // Pick the group active right now; hard cut on clearAtMs.
    let group = null;
    for (let i = list.length - 1; i >= 0; i -= 1) {
      if (songNowMs >= list[i].firstBirthMs) {
        if (songNowMs < list[i].clearAtMs) group = list[i];
        break;
      }
    }
    if (!group) {
      if (reduced.matches) group = list.find((g) => songNowMs <= g.clearAtMs) ?? null;
      if (!group) return;
    }

    const nodes = layoutGroup(group, ctx, w, h);
    if (!nodes.length) return;

    const still = reduced.matches;
    const visible = [];
    for (let i = 0; i < nodes.length; i += 1) {
      const node = nodes[i];
      if (!still && songNowMs < node.word.birthMs) break;
      visible.push(node);
    }
    if (!visible.length) return;

    // Trigger the subtle ripple tied to the edge as each new word appears.
    const latestIdx = visible.length - 1;
    const bornKey = `${group.key}:${latestIdx}`;
    if (bornKey !== lastBornKey) {
      lastBornKey = bornKey;
      if (songPlaying && !still) beat.drive = 1;
    }

    ctx.save();
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineCap = "butt";

    // 1. Hairlines (behind stars and labels), star centre to star centre.
    ctx.lineWidth = 1.2;
    for (let i = 1; i < visible.length; i += 1) {
      const a = visible[i - 1];
      const b = visible[i];
      const p = still ? 1 : easeOutCubic((songNowMs - b.word.birthMs) / b.word.drawMs);
      if (p <= 0) continue;
      const finishMix = still
        ? (i === visible.length - 1 ? 0 : 1)
        : clamp((songNowMs - b.word.finishMs) / CROSSFADE_MS);
      const lineAlpha = 0.48 + (0.22 - 0.48) * finishMix;
      ctx.strokeStyle = `rgba(222, 218, 232, ${lineAlpha.toFixed(3)})`;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(a.x + (b.x - a.x) * p, a.y + (b.y - a.y) * p);
      ctx.stroke();
    }

    // 2. Stars (active halos + crisp upright 4-point sparkles).
    for (let i = 0; i < visible.length; i += 1) {
      const node = visible[i];
      const { word, x, y, m } = node;
      const finishMix = still
        ? (i === visible.length - 1 ? 0 : 1)
        : clamp((songNowMs - word.finishMs) / CROSSFADE_MS);

      if (finishMix < 1) {
        const endRef = Number.isFinite(word.finishMs) ? word.finishMs : word.endMs + LINGER_PAUSE_MS;
        const lifeSpan = Math.max(endRef - word.birthMs, 200);
        const u = still ? 0.75 : clamp((songNowMs - word.birthMs) / lifeSpan);
        // Fast initial swell peaking at ~75% of active life, then receding slightly.
        const swell = u <= 0.75
          ? 0.14 + 0.86 * easeOutCubic(u / 0.75)
          : 1 - 0.16 * ((u - 0.75) / 0.25);
        const activeR = m.peakR * swell;
        const entryAge = still ? 1000 : Math.max(0, songNowMs - word.birthMs);
        const haloPulse = still ? 0.35 : 1 - 0.45 * clamp((entryAge - 180) / 360);
        const haloAlpha = (1 - finishMix) * haloPulse;
        if (!still) drawStarGlow(ctx, x, y, Math.max(activeR * 1.75, 8), haloAlpha);
        ctx.fillStyle = "#c0b9cd";
        ctx.globalAlpha = (1 - finishMix) * 0.62;
        sparkle(ctx, x, y, activeR);
      }

      if (finishMix > 0) {
        ctx.fillStyle = "#dad7e1";
        ctx.globalAlpha = finishMix * 0.64;
        sparkle(ctx, x, y, m.doneR);
      }
    }

    // 3. Labels: finished dim copies first, then active bright copies on top.
    for (let i = 0; i < visible.length; i += 1) {
      const node = visible[i];
      const { word, m } = node;
      const finishMix = still
        ? (i === visible.length - 1 ? 0 : 1)
        : clamp((songNowMs - word.finishMs) / CROSSFADE_MS);
      if (finishMix <= 0.004) continue;
      setFont(ctx, m.doneWeight, m.doneSize, m.doneTrack);
      ctx.globalAlpha = finishMix * (m.isLarge ? 0.56 : 0.54);
      ctx.shadowColor = "rgba(0, 0, 0, 0.32)";
      ctx.shadowBlur = 4;
      ctx.fillStyle = m.isLarge ? "#e3dced" : "#d8d5df";
      ctx.fillText(word.text, node.labelXDone, node.labelYDone);
    }

    for (let i = 0; i < visible.length; i += 1) {
      const node = visible[i];
      const { word, m } = node;
      const textIn = still ? 1 : clamp((songNowMs - word.startMs) / TEXT_IN_MS);
      const finishMix = still
        ? (i === visible.length - 1 ? 0 : 1)
        : clamp((songNowMs - word.finishMs) / CROSSFADE_MS);
      const activeAlpha = textIn * (1 - finishMix);
      if (activeAlpha <= 0.004) continue;
      setFont(ctx, m.activeWeight, m.activeSize, m.activeTrack);
      ctx.globalAlpha = activeAlpha;
      ctx.shadowColor = "rgba(190, 158, 248, 0.48)";
      ctx.shadowBlur = m.activeSize * 0.16;
      ctx.fillStyle = "#ede4fa";
      ctx.fillText(word.text, node.labelXActive, node.labelYActive);
    }

    ctx.restore();
  }

  // The cover flows like water, worked out on the graphics card: calm between
  // words, a slosh and a split of colours on each one.
  const water = document.createElement("canvas");
  const VERTEX = `attribute vec2 corner; varying vec2 p;
    void main() { p = vec2(corner.x + 1.0, 1.0 - corner.y) / 2.0; gl_Position = vec4(corner, 0.0, 1.0); }`;
  const FRAGMENT = `precision highp float; varying vec2 p;
    uniform sampler2D art; uniform vec4 place; uniform float time, kick, tall;
    void main() {
      float amp = 0.0011 + 0.0014 * kick;
      float push = kick * 0.4;
      vec2 q = p;
      q.x += amp * (sin(p.y / 0.055 + time * 1.15 - push) + 0.6 * sin(p.y / 0.023 - time * 0.7 - push));
      q.y += amp * tall * (sin(p.x / 0.045 + time * 0.95 - push) + 0.6 * sin(p.x / 0.019 - time * 1.4 - push));
      vec2 uv = (q - place.xy) / place.zw;
      vec2 split = vec2(0.0009 * kick, 0.0);
      vec3 colour = vec3(texture2D(art, uv + split).r, texture2D(art, uv).g, texture2D(art, uv - split).b);
      gl_FragColor = vec4(colour * (1.0 + 0.05 * kick), 1.0);
    }`;
  let gl = null;
  let uniform = null;
  let shownArt = "";

  function prepare() {
    gl = water.getContext("webgl", { antialias: false, alpha: false });
    if (!gl) return false;
    const program = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return false;
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const corner = gl.getAttribLocation(program, "corner");
    gl.enableVertexAttribArray(corner);
    gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    for (const side of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, side, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    uniform = Object.fromEntries(["place", "time", "kick", "tall"].map((name) => [name, gl.getUniformLocation(program, name)]));
    return true;
  }

  // Draws the cover, placed at x, y, width and height, rippling. False if the
  // graphics card cannot do it, and the caller draws it still.
  function flow(ctx, w, h, time, art, x, y, width, height) {
    if (reduced.matches || (!gl && !prepare()) || gl.isContextLost()) return false;
    const k = Math.min(ctx.getTransform().a, 1.5);
    const [wide, high] = [Math.round(w * k), Math.round(h * k)];
    if (water.width !== wide || water.height !== high) [water.width, water.height] = [wide, high];
    if (art.src !== shownArt) {
      try {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, art);
      } catch {
        return false; // A picture from elsewhere that may not be read.
      }
      shownArt = art.src;
    }
    gl.viewport(0, 0, wide, high);
    gl.uniform4f(uniform.place, x / w, y / h, width / w, height / h);
    gl.uniform1f(uniform.time, time * 0.6);
    gl.uniform1f(uniform.kick, kicked());
    gl.uniform1f(uniform.tall, w / h);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    ctx.drawImage(water, 0, 0, w, h);
    return true;
  }

  function picture(ctx, art, w, h, time) {
    const zoom = 1.08 + 0.02 * Math.sin(time * 0.11) + 0.004 * kicked();
    const scale = Math.max(w / art.naturalWidth, h / art.naturalHeight) * zoom;
    const width = art.naturalWidth * scale;
    const height = art.naturalHeight * scale;
    ctx.imageSmoothingQuality = "high";
    // Shifts against the figure, which gives the two some depth.
    const x = (w - width) / 2 - view.x * w * 0.12;
    // Album covers fill even a full screen; the flow hides some softness.
    if (scale <= 4.2) {
      const y = (h - height) / 2 - view.y * h * 0.12;
      if (!flow(ctx, w, h, time, art, x, y, width, height)) ctx.drawImage(art, x, y, width, height);
    } else {
      // Too small to fill the screen sharply (videos, unknown songs): a dim
      // backdrop with the picture itself at a size it can hold.
      ctx.save();
      ctx.filter = "blur(40px) brightness(0.55)";
      ctx.drawImage(art, x, (h - height) / 2, width, height);
      ctx.restore();
      const fit = Math.min((h * 0.62) / art.naturalHeight, (w * 0.62) / art.naturalWidth, 3.5);
      const fw = art.naturalWidth * fit;
      const fh = art.naturalHeight * fit;
      ctx.drawImage(art, (w - fw) / 2, (h - fh) / 2, fw, fh);
    }
  }

  // A see-through window cannot ripple what is behind it, so as an overlay the
  // wallpaper is loaded and flows as the cover does. Asked again each time the
  // overlay comes up, in case it has changed.
  let paper = null;
  let asked = false;
  function wallpaper(ctx, w, h, time) {
    if (!asked) {
      asked = true;
      window.__TAURI__.core
        .invoke("wallpaper_image")
        .then((url) => {
          if (!url) return;
          const image = new Image();
          image.onload = () => (paper = image);
          image.src = url;
        })
        .catch((error) => console.warn("wallpaper_image failed:", error));
    }
    if (!paper) return; // Until then the window shows the real one.
    // Filling the screen as Windows does, with a little over for the ripple.
    const scale = Math.max(screen.width / paper.naturalWidth, screen.height / paper.naturalHeight) * 1.02;
    const width = paper.naturalWidth * scale;
    const height = paper.naturalHeight * scale;
    const x = (screen.width - width) / 2 - view.x * w * 0.12;
    const y = (screen.height - height) / 2 - view.y * h * 0.12;
    if (!flow(ctx, w, h, time, paper, x, y, width, height)) ctx.drawImage(paper, x, y, width, height);
  }

  function backdrop(ctx, w, h, time) {
    if (window.VinylOverlay) {
      wallpaper(ctx, w, h, time);
      return rim(ctx, w, h, time);
    }
    asked = false;
    ctx.fillStyle = "#05060c";
    ctx.fillRect(0, 0, w, h);
    const art = document.getElementById("art");
    if (art && !art.hidden && art.complete && art.naturalWidth) {
      picture(ctx, art, w, h, time);
    }
    const shade = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.2, w / 2, h / 2, Math.max(w, h) * 0.7);
    shade.addColorStop(0, "rgba(6,8,18,0.08)");
    shade.addColorStop(1, "rgba(4,5,12,0.44)");
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, w, h);
    rim(ctx, w, h, time);
  }

  // A thin lit line around the screen, like the laptop's edge in the reference.
  function rim(ctx, w, h, time) {
    const breathe = linePlaying && !reduced.matches ? 0.85 + 0.15 * Math.sin(time * 3) : 0.85;
    ctx.save();
    ctx.beginPath();
    // Windows rounds the window's own corners by about this much.
    ctx.roundRect(1, 1, w - 2, h - 2, 8);
    ctx.globalAlpha = breathe;
    const tint = window.VinylAccent?.[0] ?? "#6fb2ff";
    ctx.shadowColor = tint;
    ctx.shadowBlur = 9;
    ctx.strokeStyle = tint;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();
  }

  function draw(ctx, w, h, time) {
    pulse();
    backdrop(ctx, w, h, time);
    drawConstellation(ctx, w, h);
  }

  window.VinylScenes = Object.assign(window.VinylScenes || {}, { constellation: draw });
})();
