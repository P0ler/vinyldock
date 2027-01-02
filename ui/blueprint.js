// Blueprint theme: dark vignette with soft crimson / slate / rose / amber blobs
// derived from the album art, a warm gold glow that tracks the active sung word,
// a faint giant outlined song title across the lower third, and the 2D kinetic
// lyrics plane from blueprint-lyrics.js. No blueprint grid or drawing lines.
// Registers on window.VinylScenes; load after blueprint-lyrics.js, before themes.js.
(() => {
  const TITLE_FONT = '"Outfit", "Urbanist", "Lexend", "Century Gothic", "Segoe UI Variable Display", "Segoe UI", "Nirmala UI", "Yu Gothic UI", "Malgun Gothic", "Microsoft YaHei UI", sans-serif';
  const PROBE = 40;
  const HOLD_MS = 3000;
  const GLOW_TAU_MS = 110; // ~90% settled in 250 ms, complete in ~450 ms (Part 1).
  const PALETTE_TAU_MS = 450;

  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  const clamp = (v, lo = 0, hi = 1) => Math.min(Math.max(v, lo), hi);
  const mix = (a, b, t) => a + (b - a) * t;
  const mixRgb = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
  const rgbStr = (c, a = 1) => `rgba(${Math.round(c[0])}, ${Math.round(c[1])}, ${Math.round(c[2])}, ${a.toFixed(3)})`;

  // Default reference palette (estimated from the filmed monitor, un-shifted for sRGB displays).
  const DEFAULT_PALETTE = {
    base: [8, 8, 11],
    slate: [38, 40, 52],
    crimson: [148, 20, 58],
    rose: [176, 52, 92],
    tan: [178, 118, 76],
    glow: [204, 150, 68],
  };

  let track = null;
  let trackTitle = "";
  let artSrc = "";
  let artChangedAt = -Infinity;
  let artHoldTimer = 0;

  const art = document.getElementById("art");
  const probeCanvas = document.createElement("canvas");
  probeCanvas.width = probeCanvas.height = PROBE;
  const probeCtx = probeCanvas.getContext("2d", { willReadFrequently: true });

  let targetPal = DEFAULT_PALETTE;
  let curPal = clonePalette(DEFAULT_PALETTE);
  let lastLineKey = "";
  let lineShift = 0; // subtly shifts blob positions/rose accent on line changes (Part 4).

  // Glow coordinates in normalized viewport space [0..1].
  let glowX = 0.5;
  let glowY = 0.48;
  let lastDrawAt = 0;

  function clonePalette(p) {
    return {
      base: [...p.base],
      slate: [...p.slate],
      crimson: [...p.crimson],
      rose: [...p.rose],
      tan: [...p.tan],
      glow: [...p.glow],
    };
  }

  function rgbToHsl(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const d = max - min;
    const l = (max + min) / 2;
    let h = 0;
    let s = 0;
    if (d > 1e-4) {
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
      else if (max === g) h = ((b - r) / d + 2) / 6;
      else h = ((r - g) / d + 4) / 6;
    }
    return [h * 360, s, l];
  }

  function hslToRgb(h, s, l) {
    const hue = ((h % 360) + 360) % 360;
    const c = (1 - Math.abs(2 * l - 1)) * s;
    const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
    const m = l - c / 2;
    let r = 0, g = 0, b = 0;
    if (hue < 60) [r, g, b] = [c, x, 0];
    else if (hue < 120) [r, g, b] = [x, c, 0];
    else if (hue < 180) [r, g, b] = [0, c, x];
    else if (hue < 240) [r, g, b] = [0, x, c];
    else if (hue < 300) [r, g, b] = [x, 0, c];
    else [r, g, b] = [c, 0, x];
    return [(r + m) * 255, (g + m) * 255, (b + m) * 255];
  }

  function samplePaletteFromArt() {
    try {
      const side = Math.min(art.naturalWidth, art.naturalHeight);
      const sx = (art.naturalWidth - side) / 2;
      const sy = (art.naturalHeight - side) / 2;
      probeCtx.clearRect(0, 0, PROBE, PROBE);
      probeCtx.drawImage(art, sx, sy, side, side, 0, 0, PROBE, PROBE);
      const { data } = probeCtx.getImageData(0, 0, PROBE, PROBE);

      const bins = new Array(24).fill(0).map(() => ({ w: 0, r: 0, g: 0, b: 0 }));
      let coolSum = [0, 0, 0, 0];
      let warmSum = [0, 0, 0, 0];

      for (let i = 0; i < data.length; i += 4) {
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];
        const [h, s, l] = rgbToHsl(r, g, b);
        if (l < 0.08 || l > 0.94) continue;
        const w = s * Math.min(l, 1 - l) * 2;
        if (w > 0.14) {
          const bin = bins[Math.floor(h / 15) % 24];
          bin.w += w;
          bin.r += r * w;
          bin.g += g * w;
          bin.b += b * w;
        }
        if (h >= 165 && h <= 280) {
          coolSum[0] += r; coolSum[1] += g; coolSum[2] += b; coolSum[3] += 1;
        } else if (h <= 65 || h >= 320) {
          warmSum[0] += r; warmSum[1] += g; warmSum[2] += b; warmSum[3] += 1;
        }
      }

      const sorted = bins
        .map((bin, i) => ({ i, ...bin }))
        .filter((b) => b.w > 0.5)
        .sort((a, b) => b.w - a.w);

      if (!sorted.length) {
        return {
          ...DEFAULT_PALETTE,
          crimson: [92, 96, 118],
          rose: [118, 116, 134],
          tan: [142, 136, 128],
          glow: [188, 178, 162],
        };
      }

      const main = sorted[0];
      const [mh, ms] = rgbToHsl(main.r / main.w, main.g / main.w, main.b / main.w);
      // Secondary hue well separated from main when available.
      const alt = sorted.find((b) => Math.min(Math.abs(b.i - main.i), 24 - Math.abs(b.i - main.i)) >= 3);
      const ah = alt ? rgbToHsl(alt.r / alt.w, alt.g / alt.w, alt.b / alt.w)[0] : mh - 24;

      const primary = hslToRgb(mh, clamp(ms * 0.9, 0.45, 0.85), 0.34);
      const rose = hslToRgb(mix(mh, ah, 0.35), clamp(ms * 0.72, 0.32, 0.68), 0.42);
      const tan = hslToRgb(alt ? ah : mh + 34, 0.38, 0.46);
      const slate = coolSum[3] > 20
        ? hslToRgb(rgbToHsl(coolSum[0] / coolSum[3], coolSum[1] / coolSum[3], coolSum[2] / coolSum[3])[0], 0.22, 0.2)
        : [36, 38, 50];
      // Keep the word-following glow warm amber/gold (shifted subtly toward art hue for harmony).
      const glowHue = mix(37, (mh >= 330 || mh <= 60) ? 34 : 42, 0.35);
      const glow = hslToRgb(glowHue, 0.64, 0.56);

      return { base: [8, 8, 11], slate, crimson: primary, rose, tan, glow };
    } catch {
      return DEFAULT_PALETTE;
    }
  }

  function redraw() {
    if (document.body.dataset.theme === "blueprint") {
      window.dispatchEvent(new Event("vinyldock:redraw"));
    }
  }

  const FONT_CHECK = '500 32px "Outfit"';
  let outfitReady = false;
  let outfitWatching = false;

  const titleCanvas = document.createElement("canvas");
  const titleCtx = titleCanvas.getContext("2d");
  let titleCacheKey = "";
  let titleCache = null;

  function onOutfitReady() {
    if (outfitReady) return;
    outfitReady = true;
    titleCacheKey = "";
    titleCache = null;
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
      titleCacheKey = "";
      titleCache = null;
      redraw();
    }
  });

  if (art) {
    new MutationObserver(() => {
      artChangedAt = performance.now();
      clearTimeout(artHoldTimer);
      artHoldTimer = setTimeout(redraw, HOLD_MS + 16);
    }).observe(art, { attributeFilter: ["src", "hidden"] });
  }

  window.addEventListener("vinyldock:track", ({ detail }) => {
    track = detail?.title ? detail : null;
    trackTitle = detail?.title ? detail.title.trim() : "";
  });

  function followArt() {
    if (art && !art.hidden && art.complete && art.naturalWidth > 0) {
      if (art.src === artSrc) return;
      artSrc = art.src;
      targetPal = samplePaletteFromArt();
    } else if (artSrc && (!track || performance.now() - artChangedAt > HOLD_MS)) {
      artSrc = "";
      targetPal = DEFAULT_PALETTE;
    }
  }

  function paintBlob(ctx, cx, cy, rx, ry, color, alpha) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(rx, ry);
    const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    grad.addColorStop(0, rgbStr(color, alpha));
    grad.addColorStop(0.38, rgbStr(color, alpha * 0.58));
    grad.addColorStop(0.72, rgbStr(color, alpha * 0.16));
    grad.addColorStop(1, rgbStr(color, 0));
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, 1, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawBackground(ctx, w, h, time, dt, calm, gx, gy, rosePulse) {
    // Smooth palette easing across song changes.
    const palK = calm ? 1 : 1 - Math.exp(-(dt * 1000) / PALETTE_TAU_MS);
    for (const key of Object.keys(curPal)) {
      curPal[key] = mixRgb(curPal[key], targetPal[key], palK);
    }

    // 1. Near-black base.
    ctx.fillStyle = rgbStr(curPal.base, 1);
    ctx.fillRect(0, 0, w, h);

    // Subtle slow drift when animated (frozen on reduced motion).
    const t = calm ? 0 : time;
    const dx1 = Math.sin(t * 0.16) * 0.035;
    const dy1 = Math.cos(t * 0.13) * 0.025;
    const dx2 = Math.cos(t * 0.11 + 1.4) * 0.04;
    const dy2 = Math.sin(t * 0.14 + 0.7) * 0.03;

    // 2. Soft heavily blurred colour blobs (crimson centre-left column, left cool slate,
    //    upper-right warm tan/olive, and rose-pink pulse accent).
    paintBlob(ctx, w * (0.12 + dx2 * 0.5), h * (0.48 + dy2 * 0.5), w * 0.34, h * 0.62, curPal.slate, 0.58);
    paintBlob(ctx, w * (0.41 + dx1), h * (0.64 + dy1 * 0.7), w * 0.34, h * 0.58, curPal.crimson, 0.58);
    paintBlob(ctx, w * (0.43 - dx1 * 0.6), h * (0.14 + dy2 * 0.4), w * 0.36, h * 0.46, curPal.crimson, 0.42);
    paintBlob(ctx, w * (0.74 - dx2 * 0.7), h * (0.28 + dy1 * 0.6), w * 0.34, h * 0.48, curPal.tan, 0.34);

    // Rose accent shifts smoothly near the centre on line changes (Part 4).
    const roseAlpha = 0.24 + rosePulse * 0.24;
    paintBlob(ctx, w * (0.5 + dx1 * 0.5), h * (0.46 - dy1 * 0.4), w * 0.32, h * 0.44, curPal.rose, roseAlpha);

    // 3. ONE warm amber/gold radial glow that follows the active sung word.
    const glowK = calm ? 1 : 1 - Math.exp(-(dt * 1000) / GLOW_TAU_MS);
    glowX += (gx - glowX) * glowK;
    glowY += (gy - glowY) * glowK;

    ctx.save();
    ctx.globalCompositeOperation = "screen";
    const gr = Math.max(w * 0.34, h * 0.48);
    const glow = ctx.createRadialGradient(w * glowX, h * glowY, 0, w * glowX, h * glowY, gr);
    glow.addColorStop(0, rgbStr(curPal.glow, 0.48));
    glow.addColorStop(0.32, rgbStr(curPal.glow, 0.26));
    glow.addColorStop(0.66, rgbStr(curPal.crimson, 0.08));
    glow.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();

    // 4. Strong vignette around edges and bottom (fades to near-black at bottom 10%).
    const edge = ctx.createRadialGradient(
      w * 0.48,
      h * 0.44,
      Math.min(w, h) * 0.24,
      w * 0.5,
      h * 0.46,
      Math.hypot(w * 0.58, h * 0.62),
    );
    edge.addColorStop(0, "rgba(0, 0, 0, 0)");
    edge.addColorStop(0.68, "rgba(0, 0, 0, 0.28)");
    edge.addColorStop(1, "rgba(2, 2, 4, 0.88)");
    ctx.fillStyle = edge;
    ctx.fillRect(0, 0, w, h);

    const foot = ctx.createLinearGradient(0, h * 0.72, 0, h);
    foot.addColorStop(0, "rgba(0, 0, 0, 0)");
    foot.addColorStop(0.65, "rgba(4, 3, 5, 0.42)");
    foot.addColorStop(1, "rgba(2, 2, 3, 0.86)");
    ctx.fillStyle = foot;
    ctx.fillRect(0, h * 0.72, w, h * 0.28);
  }

  function drawTitleWatermark(ctx, w, h) {
    if (!trackTitle || !isOutfitLoaded()) return;
    // Reserve space for the bottom player (#bp-player in blueprint-player.css
    // or #vd-bar in dock.css, whichever is taller) plus a clear gap.
    const bpPlayerH = clamp(h * 0.03, 18, 30) + clamp(h * 0.076, 64, 80);
    const playerReserve = Math.max(88, bpPlayerH);
    const bottomGap = clamp(h * 0.04, 24, 52);
    const maxTitleBottom = h - playerReserve - bottomGap;
    const topMargin = Math.min(clamp(h * 0.06, 16, 48), maxTitleBottom * 0.25);
    const maxTitleH = maxTitleBottom - topMargin;
    if (maxTitleH < 24) return;

    const text = trackTitle.toUpperCase();
    const { a, b } = ctx.getTransform();
    const dpr = clamp(Math.hypot(a, b) || 1, 0.5, 2.5);
    const key = `${text}\0${Math.round(w)}x${Math.round(h)}\0${dpr.toFixed(2)}`;

    if (titleCacheKey !== key || !titleCache) {
      // Screen-fixed giant outlined song title sitting wholly above the player.
      const capTarget = Math.min(h * 0.28, maxTitleH * 0.72);
      let fontSize = capTarget / 0.71;
      const trackEm = 0.06;
      const lineWidth = clamp((h / 900) * 1.75, 1.3, 2.6);

      const measure = (size) => {
        titleCtx.font = `500 ${size}px ${TITLE_FONT}`;
        titleCtx.letterSpacing = `${(trackEm * size).toFixed(2)}px`;
        titleCtx.textAlign = "center";
        titleCtx.textBaseline = "alphabetic";
        return titleCtx.measureText(text);
      };

      titleCtx.save();
      titleCtx.setTransform(1, 0, 0, 1, 0, 0);
      let m = measure(fontSize);
      const measured = Math.max(m.width, 1);
      // Keep it slightly wider than the window (~1.22 W) so outer letters kiss/crop cleanly
      // while keeping the title recognizable above the player.
      if (measured > w * 1.38) fontSize *= (w * 1.24) / measured;
      else if (measured < w * 0.9 && text.length >= 4) fontSize = Math.min(fontSize * ((w * 1.18) / measured), h * 0.44);

      m = measure(fontSize);
      const rawAsc = Number.isFinite(m.actualBoundingBoxAscent) ? Math.max(0, m.actualBoundingBoxAscent) : fontSize * 0.85;
      const rawDesc = Number.isFinite(m.actualBoundingBoxDescent) ? Math.max(0, m.actualBoundingBoxDescent) : fontSize * 0.25;
      if (rawAsc + rawDesc + lineWidth * 2 > maxTitleH) {
        const room = Math.max(1, maxTitleH - lineWidth * 2);
        fontSize *= room / Math.max(rawAsc + rawDesc, 1);
        m = measure(fontSize);
      }
      titleCtx.restore();

      const abLeft = Math.max(Number.isFinite(m.actualBoundingBoxLeft) ? m.actualBoundingBoxLeft : 0, m.width / 2);
      const abRight = Math.max(Number.isFinite(m.actualBoundingBoxRight) ? m.actualBoundingBoxRight : 0, m.width / 2);
      const abAsc = Math.max(Number.isFinite(m.actualBoundingBoxAscent) ? m.actualBoundingBoxAscent : 0, fontSize * 0.85);
      const abDesc = Math.max(Number.isFinite(m.actualBoundingBoxDescent) ? m.actualBoundingBoxDescent : 0, fontSize * 0.25);
      const visualDesc = Number.isFinite(m.actualBoundingBoxDescent) ? Math.max(0, m.actualBoundingBoxDescent) : fontSize * 0.25;
      const pad = Math.ceil(lineWidth * 2 + 4);
      const minX = -abLeft - pad;
      const maxX = abRight + pad;
      const minY = -abAsc - pad;
      const maxY = abDesc + pad;
      const cw = Math.max(1, Math.ceil(maxX - minX));
      const ch = Math.max(1, Math.ceil(maxY - minY));
      const maxScale = Math.sqrt(8e6 / Math.max(cw * ch, 1));
      const scale = Math.min(dpr, maxScale);

      titleCanvas.width = Math.max(1, Math.ceil(cw * scale));
      titleCanvas.height = Math.max(1, Math.ceil(ch * scale));

      // Stroke at 2x width and punch out the interior so Outfit's overlapping contours vanish.
      titleCtx.setTransform(scale, 0, 0, scale, 0, 0);
      titleCtx.globalCompositeOperation = "source-over";
      titleCtx.globalAlpha = 1;
      titleCtx.filter = "none";
      titleCtx.font = `500 ${fontSize}px ${TITLE_FONT}`;
      titleCtx.letterSpacing = `${(trackEm * fontSize).toFixed(2)}px`;
      titleCtx.textAlign = "center";
      titleCtx.textBaseline = "alphabetic";
      titleCtx.lineJoin = "round";
      titleCtx.miterLimit = 2;
      titleCtx.lineWidth = lineWidth * 2;
      titleCtx.strokeStyle = "#fff";
      titleCtx.strokeText(text, -minX, -minY);
      titleCtx.globalCompositeOperation = "destination-out";
      titleCtx.fillStyle = "#fff";
      titleCtx.fillText(text, -minX, -minY);
      titleCtx.globalCompositeOperation = "source-over";

      titleCacheKey = key;
      titleCache = {
        ox: minX,
        oyFromBottom: minY - (visualDesc + lineWidth),
        w: titleCanvas.width / scale,
        h: titleCanvas.height / scale,
      };
    }

    ctx.save();
    ctx.globalAlpha = 0.06;
    ctx.filter = "none";
    ctx.drawImage(titleCanvas, w / 2 + titleCache.ox, maxTitleBottom + titleCache.oyFromBottom, titleCache.w, titleCache.h);
    ctx.restore();
  }

  function blueprint(ctx, w, h, time) {
    const now = performance.now();
    const dt = lastDrawAt ? clamp((now - lastDrawAt) / 1000, 0, 0.1) : 0.016;
    lastDrawAt = now;
    const calm = reduced.matches;

    followArt();

    // Sample active word target before drawing background so glow tracks the active word seamlessly.
    const prevTarget = window.VinylBlueprintLyrics?.getActiveWordPos?.() ?? [0.5, 0.46];
    const rosePulse = lineShift;

    // 1–3. Base, slowly drifting colour blobs, word-following amber glow, vignette.
    drawBackground(ctx, w, h, time, dt, calm, prevTarget[0], prevTarget[1], rosePulse);

    // 4. Faint giant outlined song title watermark (screen-fixed, behind lyrics and player).
    drawTitleWatermark(ctx, w, h);

    // 5. Kinetic lyrics plane.
    const info = window.VinylBlueprintLyrics?.draw(ctx, w, h, now);
    if (info?.lineKey && info.lineKey !== lastLineKey) {
      lastLineKey = info.lineKey;
      lineShift = 1;
    } else {
      lineShift = calm ? 0.35 : lineShift * Math.exp(-(dt * 1000) / 900);
    }
  }

  window.VinylScenes = Object.assign(window.VinylScenes || {}, { blueprint });
})();
