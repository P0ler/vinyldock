// Kinetic Stardust core: one WebGL2 canvas behind the page, shared state and a
// single animation loop for the layers registered with window.Stardust.add().
// Load before the layers. Active while body[data-theme="stardust"].
(() => {
  const SEEK_MS = 700; // A bigger disagreement with the player is a seek.
  const SLEW = 0.1; // Small corrections are absorbed at 10% of playback speed.

  const state = {
    width: 0, // CSS pixels; the backing store is width * dpr.
    height: 0,
    dpr: 1,
    time: 0,
    dt: 0,
    playing: false,
    positionMs: 0,
    durationMs: 0,
    trackKey: "",
    title: "",
    artist: "",
    palette: [[0.5, 0.5, 0.5], [0.3, 0.3, 0.3]],
    art: null,
    reduced: false,
    quality: 1,
    pointer: { x: 0, y: 0 }, // -1..1, y grows downwards like screen coordinates.
  };

  const layers = [];
  const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const pointerTarget = { x: 0, y: 0 };
  let canvas = null;
  let gl = null;
  let active = false;
  let lost = false;
  let frameId = 0;
  let last = 0;
  let interval = 1000 / 60; // Smoothed frame time.
  let qualityHold = 0;

  // ---- Playback clock ----

  const clock = { position: 0, at: 0, offset: 0, playing: false };

  function position(now) {
    const elapsed = clock.playing ? Math.max(now - clock.at, 0) : 0;
    const offset = Math.sign(clock.offset) * Math.max(Math.abs(clock.offset) - elapsed * SLEW, 0);
    const live = clock.position + elapsed + offset;
    return Math.max(state.durationMs > 0 ? Math.min(live, state.durationMs) : live, 0);
  }

  window.addEventListener("vinyldock:track", ({ detail }) => {
    const now = performance.now();
    const shown = position(now);
    const track = detail?.title ? detail : null;
    const key = track ? JSON.stringify([track.title, track.artist, track.album]) : "";
    const playing = Boolean(track?.playing);
    const report = track?.positionMs ?? 0;
    const gap = shown - report;
    const smooth = key === state.trackKey && playing && clock.playing && Math.abs(gap) < SEEK_MS;
    Object.assign(clock, { position: report, at: now, playing, offset: smooth ? gap : 0 });
    state.trackKey = key;
    state.title = track?.title ?? "";
    state.artist = track?.artist ?? "";
    state.playing = playing;
    state.durationMs = track?.durationMs ?? 0;
    state.positionMs = position(now);
  });

  // ---- Cover and palette ----

  const sample = document.createElement("canvas");
  sample.width = sample.height = 32;
  const sampler = sample.getContext("2d", { willReadFrequently: true });
  let artSource = "";
  let artPalette = null;
  let artMissing = 0;
  let target = state.palette.map((c) => c.slice());

  function hsv(r, g, b) {
    const max = Math.max(r, g, b);
    const d = max - Math.min(r, g, b);
    let h = 0;
    if (d) h = max === r ? (g - b) / d : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return [(h / 6 + 1) % 1, max ? d / max : 0, max];
  }

  function rgb(h, s, v) {
    return [5, 3, 1].map((n) => {
      const k = (n + h * 6) % 6;
      return v - v * s * Math.max(0, Math.min(k, 4 - k, 1));
    });
  }

  const vivid = ([h, s, v]) => rgb(h, Math.min(Math.max(s * 1.3, 0.65), 0.95), Math.min(Math.max(v * 1.25, 0.8), 1));

  // The two strongest hues of the cover; a grey cover stays grey.
  function extract(art) {
    sampler.clearRect(0, 0, 32, 32);
    sampler.drawImage(art, 0, 0, 32, 32);
    const data = sampler.getImageData(0, 0, 32, 32).data;
    const bins = Array.from({ length: 24 }, () => [0, 0, 0, 0]); // weight, r, g, b
    let light = 0;
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i] / 255;
      const g = data[i + 1] / 255;
      const b = data[i + 2] / 255;
      const [h, s, v] = hsv(r, g, b);
      light += v;
      const weight = s > 0.18 && v > 0.15 ? s * s * v : 0;
      const bin = bins[Math.floor(h * 24) % 24];
      bin[0] += weight;
      bin[1] += r * weight;
      bin[2] += g * weight;
      bin[3] += b * weight;
    }
    light /= data.length / 4;
    const score = (i) => bins[(i + 23) % 24][0] / 2 + bins[i][0] + bins[(i + 1) % 24][0] / 2;
    const order = bins.map((_, i) => i).filter((i) => bins[i][0] > 0).sort((a, b) => score(b) - score(a));
    const total = bins.reduce((sum, bin) => sum + bin[0], 0);
    if (total < 2) {
      const high = Math.min(Math.max(light * 1.4, 0.65), 0.95);
      return [[high, high, high], [high * 0.55, high * 0.55, high * 0.55]];
    }
    const colour = (i) => vivid(hsv(bins[i][1] / bins[i][0], bins[i][2] / bins[i][0], bins[i][3] / bins[i][0]));
    const first = order[0];
    const other = order.find((i) => {
      const apart = Math.abs(i - first);
      return Math.min(apart, 24 - apart) >= 3 && bins[i][0] > total * 0.03;
    });
    // A one-hue cover gets a neighbouring shade of that hue.
    const [h, s, v] = hsv(...colour(first));
    return [colour(first), other === undefined ? rgb((h + 0.08) % 1, s, v * 0.85) : colour(other)];
  }

  // Songs without a cover get colours of their own, derived from their name.
  function fromName(key) {
    if (!key) return [[0.5, 0.5, 0.5], [0.3, 0.3, 0.3]];
    let hash = 2166136261;
    for (let i = 0; i < key.length; i += 1) hash = Math.imul(hash ^ key.charCodeAt(i), 16777619);
    const hue = (hash >>> 0) / 4294967296;
    return [rgb(hue, 0.75, 0.95), rgb((hue + 0.17) % 1, 0.8, 0.85)];
  }

  function updateArt(dt) {
    const img = document.getElementById("art");
    state.art = img && !img.hidden && img.complete && img.naturalWidth ? img : null;
    if (state.art) {
      artMissing = 0;
      if (state.art.src !== artSource) {
        artSource = state.art.src;
        try {
          artPalette = extract(state.art);
        } catch (error) {
          console.warn("stardust palette failed:", error);
          artPalette = null;
        }
      }
      target = artPalette ?? fromName(state.trackKey);
    } else {
      // The next cover often arrives a few seconds late, so hold the colours.
      artMissing += dt;
      if (artMissing > 2.5 || !state.trackKey) target = fromName(state.trackKey);
    }
    const k = 1 - Math.exp(-dt * 3);
    state.palette.forEach((colour, i) => colour.forEach((v, c) => (colour[c] = v + (target[i][c] - v) * k)));
  }

  // ---- Layers ----

  // Puts the shared GL state back so no layer depends on what ran before it.
  function reset() {
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindVertexArray(null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.disable(gl.SCISSOR_TEST);
    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendEquation(gl.FUNC_ADD);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.activeTexture(gl.TEXTURE0);
  }

  // A broken layer is dropped from the picture without stopping the others.
  function run(entry, method) {
    if (method !== "dispose" && entry.failed) return;
    try {
      if (method !== "dispose") reset();
      entry.layer[method]?.(gl, state);
    } catch (error) {
      entry.failed = true;
      console.error(`stardust layer ${entry.layer.order} ${method} failed:`, error);
    }
  }

  function initLayer(entry) {
    entry.failed = false;
    entry.ready = true;
    run(entry, "init");
  }

  function disposeLayers() {
    for (const entry of [...layers].reverse()) {
      if (!entry.ready) continue;
      run(entry, "dispose");
      entry.ready = false;
    }
  }

  function add(layer) {
    const entry = { layer, ready: false, failed: false };
    layers.push(entry);
    layers.sort((a, b) => a.layer.order - b.layer.order);
    if (active && !lost) initLayer(entry);
  }

  // ---- Loop ----

  function resize() {
    const limit = state.quality > 0.6 ? 2 : state.quality > 0.3 ? 1.5 : 1;
    state.dpr = Math.min(window.devicePixelRatio || 1, limit);
    state.width = window.innerWidth;
    state.height = window.innerHeight;
    const w = Math.max(Math.round(state.width * state.dpr), 1);
    const h = Math.max(Math.round(state.height * state.dpr), 1);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
  }

  // Drops quality after a second of slow frames and restores it more carefully.
  function adapt(elapsed) {
    if (elapsed <= 0 || elapsed > 250) return;
    interval += (elapsed - interval) * 0.05;
    qualityHold += elapsed;
    if (interval > 22 && qualityHold > 1000) {
      state.quality = Math.max(state.quality - 0.15, 0);
      qualityHold = 0;
    } else if (interval < 18 && qualityHold > 4000) {
      state.quality = Math.min(state.quality + 0.1, 1);
      qualityHold = 0;
    }
  }

  function tick(now) {
    frameId = requestAnimationFrame(tick);
    const elapsed = last ? now - last : 0;
    last = now;
    adapt(elapsed);
    state.dt = Math.min(Math.max(elapsed / 1000, 0), 0.1);
    state.time += state.dt;
    state.reduced = motion.matches;
    state.positionMs = position(performance.now());
    const k = 1 - Math.exp(-state.dt * 5);
    state.pointer.x += ((state.reduced ? 0 : pointerTarget.x) - state.pointer.x) * k;
    state.pointer.y += ((state.reduced ? 0 : pointerTarget.y) - state.pointer.y) * k;
    updateArt(state.dt);
    resize();
    reset();
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    for (const entry of layers) if (entry.ready) run(entry, "frame");
  }

  function schedule() {
    const wanted = active && !lost && !document.hidden && !window.VinylCovered?.();
    if (wanted && !frameId) {
      last = 0;
      frameId = requestAnimationFrame(tick);
    } else if (!wanted && frameId) {
      cancelAnimationFrame(frameId);
      frameId = 0;
    }
  }

  // ---- Activation ----

  function createCanvas() {
    canvas = document.createElement("canvas");
    canvas.id = "sd-canvas";
    canvas.setAttribute("aria-hidden", "true");
    canvas.style.cssText = "position:fixed;inset:0;width:100%;height:100%;z-index:-1;pointer-events:none";
    gl = canvas.getContext("webgl2", { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false });
    if (!gl) {
      console.warn("stardust: WebGL2 is not available");
      return;
    }
    canvas.addEventListener("webglcontextlost", (event) => {
      event.preventDefault();
      lost = true;
      schedule();
    });
    canvas.addEventListener("webglcontextrestored", () => {
      lost = false;
      disposeLayers(); // Lets layers forget the dead handles.
      if (active) layers.forEach(initLayer);
      schedule();
    });
    document.body.append(canvas);
  }

  function sync() {
    const wanted = document.body.dataset.theme === "stardust";
    if (wanted === active) return;
    if (wanted && !canvas) createCanvas();
    if (!gl) return;
    active = wanted;
    canvas.style.display = active ? "block" : "none";
    if (active) {
      resize();
      // Start on the right colours rather than fading in from the last visit.
      updateArt(10);
      if (!lost) layers.forEach(initLayer);
    } else {
      disposeLayers();
      canvas.width = canvas.height = 1; // Free the backing store.
    }
    schedule();
  }

  window.addEventListener("pointermove", ({ clientX, clientY }) => {
    pointerTarget.x = Math.max(-1, Math.min((clientX / window.innerWidth) * 2 - 1, 1));
    pointerTarget.y = Math.max(-1, Math.min((clientY / window.innerHeight) * 2 - 1, 1));
  }, { passive: true });
  document.documentElement.addEventListener("pointerleave", () => (pointerTarget.x = pointerTarget.y = 0));
  document.addEventListener("visibilitychange", schedule);
  new MutationObserver(schedule).observe(document.body, { attributeFilter: ["data-page"] });
  new MutationObserver(sync).observe(document.body, { attributes: true, attributeFilter: ["data-theme"] });

  window.Stardust = { add };
  sync();
})();
