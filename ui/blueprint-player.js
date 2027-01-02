// Blueprint theme's bottom-centre player and small top-right exit chip.
// Shown ONLY while body.lp-over[data-theme="blueprint"] (leaving every other
// theme and the normal player bar untouched). Reuses existing buttons (#previous,
// #toggle, #next), cover (#art), track state (vinyldock:track), Tauri seek, and
// real audio spectrum (wave_levels). Load after dock.js.
(() => {
  const { invoke } = window.__TAURI__.core;
  const $ = (id) => document.getElementById(id);
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  const clamp = (v, lo = 0, hi = 1) => Math.min(Math.max(v, lo), hi);

  const BARS = 42;
  const art = $("art");

  const ICONS = {
    prev: "M4 3h1.6v10H4z M12 3.2v9.6L6.2 8z",
    next: "M12 3h-1.6v10H12z M4 3.2v9.6L9.8 8z",
    play: "M5 2.8v10.4L13 8z",
    pause: "M4.5 2.8h2.5v10.4H4.5z M9 2.8h2.5v10.4H9z",
    close: "M4 4l8 8 M12 4l-8 8",
  };

  function el(tag, props = {}, ...children) {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children);
    return node;
  }

  function svgIcon(name, stroke = false) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 16 16");
    svg.setAttribute("aria-hidden", "true");
    const path = document.createElementNS(svg.namespaceURI, "path");
    path.setAttribute("d", ICONS[name]);
    if (stroke) {
      path.setAttribute("fill", "none");
      path.setAttribute("stroke", "currentColor");
      path.setAttribute("stroke-width", "1.6");
      path.setAttribute("stroke-linecap", "round");
    } else {
      path.setAttribute("fill", "currentColor");
    }
    svg.append(path);
    return svg;
  }

  function clock(ms) {
    const total = Math.max(0, Math.floor((ms || 0) / 1000));
    return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
  }

  // ---- DOM ----

  const coverImg = el("img", { alt: "", hidden: true, draggable: false });
  const coverBox = el("div", { className: "bp-art" }, coverImg);

  const titleEl = el("div", { className: "bp-title", textContent: "Nothing playing" });
  const artistEl = el("div", { className: "bp-artist", textContent: "" });
  const metaEl = el("div", { className: "bp-meta" }, titleEl, artistEl);

  const press = (id) => $(id)?.click();
  const prevBtn = el("button", { type: "button", className: "bp-chip", title: "Previous" }, svgIcon("prev"));
  prevBtn.setAttribute("aria-label", "Previous song");
  prevBtn.addEventListener("click", () => press("previous"));

  const toggleBtn = el("button", { type: "button", className: "bp-chip", title: "Play or pause" }, svgIcon("play"));
  toggleBtn.setAttribute("aria-label", "Play or pause");
  toggleBtn.addEventListener("click", () => press("toggle"));

  const nextBtn = el("button", { type: "button", className: "bp-chip", title: "Next" }, svgIcon("next"));
  nextBtn.setAttribute("aria-label", "Next song");
  nextBtn.addEventListener("click", () => press("next"));

  const controlsEl = el("div", { className: "bp-controls" }, prevBtn, toggleBtn, nextBtn);
  const topRow = el("div", { className: "bp-top" }, metaEl, controlsEl);

  const elapsedEl = el("span", { className: "bp-time", textContent: "0:00" });
  const durationEl = el("span", { className: "bp-time", textContent: "0:00" });
  const waveCanvas = el("canvas", { className: "bp-wave" });
  waveCanvas.setAttribute("aria-hidden", "true");
  const waveHit = el("div", { className: "bp-wave-hit", tabIndex: 0 }, waveCanvas);
  waveHit.setAttribute("role", "slider");
  waveHit.setAttribute("aria-label", "Position in song");
  waveHit.setAttribute("aria-valuemin", "0");
  waveHit.setAttribute("aria-valuemax", "100");
  waveHit.setAttribute("aria-valuenow", "0");

  const bottomRow = el("div", { className: "bp-bottom" }, elapsedEl, waveHit, durationEl);
  const infoCol = el("div", { className: "bp-info" }, topRow, bottomRow);
  const root = el("section", { id: "bp-player" }, coverBox, infoCol);
  root.setAttribute("aria-label", "Player");

  const closeBtn = el("button", { id: "bp-close", type: "button", title: "Close lyrics" }, svgIcon("close", true));
  closeBtn.setAttribute("aria-label", "Close lyrics");
  closeBtn.addEventListener("click", () => press("vdk-mic"));

  document.body.append(root, closeBtn);

  // ---- State ----

  let active = false;
  let track = null;
  let receivedAt = 0;
  let scrubbing = null;
  let raf = 0;
  let lastDrawAt = 0;
  let asking = false;
  let heard = [];

  // Smooth per-bar heights [0..1]
  const barHeights = new Array(BARS).fill(0.32);
  // Deterministic calm base shape so unplayed bars look organic even before audio loads.
  const baseShape = Array.from({ length: BARS }, (_, i) => {
    const s = Math.sin(i * 0.72 + 1.1) * 0.14 + Math.cos(i * 1.43 + 0.4) * 0.09;
    return clamp(0.36 + s, 0.2, 0.56);
  });

  function currentMs() {
    if (!track) return 0;
    const live = track.positionMs + (track.playing ? Math.max(0, performance.now() - receivedAt) : 0);
    return track.durationMs > 0 ? Math.min(live, track.durationMs) : live;
  }

  function mirrorCover() {
    if (!active) return;
    const src = art && !art.hidden ? art.getAttribute("src") : null;
    coverImg.hidden = !src;
    if (src && coverImg.getAttribute("src") !== src) coverImg.src = src;
  }
  art?.addEventListener("load", mirrorCover);
  if (art) new MutationObserver(mirrorCover).observe(art, { attributeFilter: ["src", "hidden"] });

  function updateControls() {
    const hasTrack = Boolean(track);
    prevBtn.disabled = !hasTrack;
    toggleBtn.disabled = !hasTrack;
    nextBtn.disabled = !hasTrack;
    toggleBtn.replaceChildren(svgIcon(track?.playing ? "pause" : "play"));
    toggleBtn.setAttribute("aria-label", track?.playing ? "Pause" : "Play");
    titleEl.textContent = track?.title || "Nothing playing";
    artistEl.textContent = track?.artist ?? "";
    mirrorCover();
  }

  // ---- Audio Spectrum ----

  async function pollAudio() {
    if (asking || !active || !track?.playing || reduced.matches || document.hidden) return;
    asking = true;
    try {
      const next = await invoke("wave_levels");
      if (Array.isArray(next)) heard = next;
    } catch {
      // Keep last levels if unavailable.
    } finally {
      asking = false;
    }
  }

  // ---- Waveform Drawing ----

  function drawWave(now) {
    if (!active) return;
    const rect = waveCanvas.getBoundingClientRect();
    const w = Math.max(rect.width, 1);
    const h = Math.max(rect.height, 1);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (waveCanvas.width !== Math.round(w * dpr) || waveCanvas.height !== Math.round(h * dpr)) {
      waveCanvas.width = Math.round(w * dpr);
      waveCanvas.height = Math.round(h * dpr);
    }

    const ctx = waveCanvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const ms = currentMs();
    const dur = track?.durationMs || 0;
    const share = scrubbing ?? (dur > 0 ? clamp(ms / dur) : 0);
    const playedCount = Math.round(share * BARS);

    elapsedEl.textContent = clock(scrubbing !== null ? scrubbing * dur : ms);
    durationEl.textContent = clock(dur);
    waveHit.setAttribute("aria-valuenow", String(Math.round(share * 100)));
    waveHit.setAttribute("aria-valuetext", clock(scrubbing !== null ? scrubbing * dur : ms));

    const dt = lastDrawAt ? clamp((now - lastDrawAt) / 1000, 0, 0.1) : 0.016;
    lastDrawAt = now;
    const live = Boolean(track?.playing) && !reduced.matches && !document.hidden;
    const hasSignal = heard.some((v) => v > 0.004);
    const timeSec = now / 1000;

    const pitch = w / BARS;
    const barW = clamp(pitch * 0.54, 1.8, 5);
    const radius = barW / 2;
    const midY = h / 2;
    const maxBarH = h * 0.88;
    const minBarH = Math.max(h * 0.24, 3);

    for (let i = 0; i < BARS; i += 1) {
      const played = i < playedCount;
      let target;

      if (played && live) {
        if (hasSignal) {
          // Map real spectrum smoothly across the played region with gentle envelope.
          const u = i / Math.max(playedCount - 1, 1);
          const pos = (1 - Math.abs(u * 2 - 1) * 0.65) * Math.max(heard.length - 1, 0);
          const lo = heard[Math.floor(pos)] ?? 0;
          const hi = heard[Math.ceil(pos)] ?? lo;
          const lvl = lo + (hi - lo) * (pos % 1);
          const ripple = 0.82 + 0.18 * Math.sin(timeSec * 5.2 + i * 0.65);
          target = clamp(0.22 + lvl * 0.92 * ripple, 0.22, 1);
        } else {
          // Calm rhythmic motion when audio levels aren't active.
          const env = 0.5 + 0.5 * Math.sin(timeSec * 3.4 - i * 0.42);
          const detail = 0.5 + 0.5 * Math.cos(timeSec * 5.1 + i * 0.87);
          target = clamp(0.28 + env * 0.34 + detail * 0.2, 0.24, 0.92);
        }
      } else {
        target = played ? clamp(baseShape[i] * 1.18, 0.28, 0.66) : baseShape[i] * 0.72;
      }

      if (reduced.matches || !live) {
        barHeights[i] = target;
      } else {
        const tau = target > barHeights[i] ? 0.065 : 0.11;
        barHeights[i] += (target - barHeights[i]) * (1 - Math.exp(-dt / tau));
      }

      const bh = minBarH + barHeights[i] * (maxBarH - minBarH);
      const x = i * pitch + (pitch - barW) / 2;
      const y = midY - bh / 2;

      ctx.fillStyle = played ? "rgba(255, 255, 255, 0.92)" : "rgba(255, 255, 255, 0.22)";
      ctx.beginPath();
      ctx.roundRect(x, y, barW, bh, radius);
      ctx.fill();
    }
  }

  function step(now) {
    raf = 0;
    if (!active || document.hidden) return;
    pollAudio();
    drawWave(now);
    if (track?.playing && !reduced.matches) {
      raf = requestAnimationFrame(step);
    }
  }

  function ensureLoop() {
    if (!active || document.hidden) {
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      return;
    }
    drawWave(performance.now());
    if (track?.playing && !reduced.matches && !raf) {
      lastDrawAt = performance.now();
      raf = requestAnimationFrame(step);
    } else if ((!track?.playing || reduced.matches) && raf) {
      cancelAnimationFrame(raf);
      raf = 0;
    }
  }

  // ---- Seeking ----

  function seekToShare(share) {
    if (!track?.durationMs) return;
    const ms = clamp(share) * track.durationMs;
    track = { ...track, positionMs: ms };
    receivedAt = performance.now();
    drawWave(receivedAt);
    invoke("seek", { positionMs: Math.round(ms) }).catch((err) => console.warn("seek failed:", err));
  }

  function pointerShare(event) {
    const box = waveHit.getBoundingClientRect();
    return clamp((event.clientX - box.left) / Math.max(box.width, 1));
  }

  waveHit.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 || !track?.durationMs) return;
    waveHit.setPointerCapture(event.pointerId);
    scrubbing = pointerShare(event);
    drawWave(performance.now());
  });
  waveHit.addEventListener("pointermove", (event) => {
    if (scrubbing === null) return;
    scrubbing = pointerShare(event);
    drawWave(performance.now());
  });
  waveHit.addEventListener("pointerup", () => {
    if (scrubbing === null) return;
    const target = scrubbing;
    scrubbing = null;
    seekToShare(target);
  });
  waveHit.addEventListener("pointercancel", () => {
    scrubbing = null;
    drawWave(performance.now());
  });
  waveHit.addEventListener("keydown", (event) => {
    const stepMs = { ArrowLeft: -5000, ArrowRight: 5000 }[event.key];
    if (!stepMs || !track?.durationMs) return;
    event.preventDefault();
    seekToShare((currentMs() + stepMs) / track.durationMs);
  });

  // ---- Lifecycle ----

  window.addEventListener("vinyldock:track", ({ detail }) => {
    track = detail?.title ? detail : null;
    receivedAt = performance.now();
    if (!track) scrubbing = null;
    if (active) {
      updateControls();
      ensureLoop();
    }
  });

  function syncActive() {
    const on = document.body.dataset.theme === "blueprint" && document.body.classList.contains("lp-over");
    if (on === active) return;
    active = on;
    if (!active) {
      scrubbing = null;
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      return;
    }
    updateControls();
    ensureLoop();
  }

  new MutationObserver(syncActive).observe(document.body, { attributeFilter: ["class", "data-theme"] });
  document.addEventListener("visibilitychange", ensureLoop);
  window.addEventListener("resize", () => active && drawWave(performance.now()));
  reduced.addEventListener("change", ensureLoop);

  syncActive();
})();
