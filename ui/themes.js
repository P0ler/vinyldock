// Theme picker and scene animation. Load after the scripts that add to
// VinylScenes. Each theme's sound edge is in wave.js.
(() => {
  const THEMES = [
    ["constellation", "Constellation"],
    ["kinetic", "Kinetic Stage"],
    ["luna", "Luna"],
    ["rainy", "Rainy Night"],
    ["halo", "Halo"],
    ["orbit", "Orbit"],
    ["blueprint", "Blueprint"],
    ["grid", "Grid"],
  ];
  // Themes with moving words or light run at about 60 frames a second, the rest at 30.
  const SMOOTH = new Set(["kinetic", "constellation", "luna", "rainy", "halo", "orbit", "blueprint", "grid"]);

  const STORAGE_KEY = "vinyldock:look:2";
  const scenes = window.VinylScenes || {};
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  const look = { theme: "constellation" };
  let playing = false;
  let time = 0;
  let last = 0;
  let frame = 0;

  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (THEMES.some(([id]) => id === saved?.theme)) look.theme = saved.theme;
  } catch {
    // Missing or damaged storage: keep the defaults.
  }
  function element(tag, props = {}, ...children) {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children);
    return node;
  }

  const sceneCanvas = element("canvas", { id: "vd-scene" });
  sceneCanvas.setAttribute("aria-hidden", "true");
  document.body.append(sceneCanvas);

  // ---- Picker ----

  const choices = [];

  function choice(label, onPick, isActive) {
    const button = element("button", { type: "button", className: "vd-choice", textContent: label });
    button.addEventListener("click", onPick);
    if (isActive) choices.push([button, isActive]);
    return button;
  }

  function group(title, buttons) {
    return element("section", {}, element("h2", { textContent: title }), element("div", { className: "vd-grid" }, ...buttons));
  }

  // A small drawing of each theme, 160 by 90.
  const lines = (d, stroke, width, more = "") => `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="${width}" stroke-linecap="round" ${more}/>`;
  const fill = (color) => `<rect width="160" height="90" fill="${color}"/>`;
  const PREVIEWS = {
    orbit: fill("#020204") + lines("M14 50A94 94 0 0 1 128 9", "#e8eaee", 2.5) + `<circle cx="80" cy="47" r="19" fill="none" stroke="#ffe9be" stroke-width="10" stroke-dasharray="1.6 1.72"/>` +
      `<circle cx="80" cy="47" r="14" fill="#d5150f"/>` + lines("M140 9h12", "#ffffffaa", 4),
    halo: fill("#d5150f") + lines("M-4 36h0M164 36h0", "#b98ad0aa", 26) + `<path d="M50 38Q78 8 112 38Q80 58 50 38Z" fill="#cfeaf0"/>` +
      lines("M81 35h0", "#15303a", 17) + lines("M81 35h0", "#cfeaf0", 6) + `<path d="M0 56H160V90H0Z" fill="#0006"/>` +
      lines("M62 68h36", "#fff", 5) + lines("M69 77h22", "#ffffff99", 3) + lines("M70 2H158V60", "#ff7082", 4),
    rainy: fill("#040406") + lines("M46 30h68", "#fff", 11) + lines("M34 47h92", "#4cf0ff", 13) + lines("M56 64h48", "#e060ec", 9) +
      lines("M22 8v20M138 40v26M118 6v14M30 52v12", "#dce6ff55", 1.5) + lines("M22 31h0M138 70h0M62 76h0M128 22h0", "#dce6ff99", 3),
    luna: fill("#1b1b20") + lines("M-6 70C40 40 90 96 166 58", "#ffffff1f", 16) + lines("M24 38h52M34 54h32", "#fff", 8) +
      lines("M126 45h0", "#ffffff55", 46) + lines("M126 45h0", "#2a2a30", 36),
    constellation: fill("#101a3c") + lines("M26 62L58 34L96 56L134 26", "#cfe0ff", 1.2) +
      lines("M26 62h0M58 34h0M96 56h0M134 26h0", "#fff", 5) + lines("M42 22h20M102 70h22", "#fff", 6),
    kinetic: fill("#5a2c14") + lines("M42 50h70", "#f26a1b", 22, 'transform="translate(-4 4)"') + lines("M42 50h70", "#f6f4f1", 22) +
      lines("M60 24h30", "#8a3f1c", 11),
    blueprint: fill("#09080b") +
      `<circle cx="62" cy="52" r="46" fill="#8f1337" opacity="0.55"/>` +
      `<circle cx="94" cy="36" r="32" fill="#c99442" opacity="0.45"/>` +
      `<text x="80" y="76" text-anchor="middle" font-family="sans-serif" font-size="38" font-weight="500" fill="none" stroke="#ffffff14" stroke-width="1">TITLE</text>` +
      `<text x="80" y="42" text-anchor="middle" font-family="sans-serif" font-size="22" font-weight="600" fill="#ffffff90" stroke="#ffffff" stroke-width="1">WORD</text>` +
      lines("M32 62h42", "#ffffff26", 8) +
      `<rect x="54" y="77" width="9" height="9" rx="2" fill="#ffffff55"/>` +
      lines("M67 82h20", "#ffffffe6", 2.5) + lines("M89 82h17", "#ffffff38", 2.5),
    grid: `<defs><radialGradient id="vd-gp" cx="50%" cy="50%" r="72%"><stop offset="0%" stop-color="#c99df4"/><stop offset="48%" stop-color="#7c61ba"/><stop offset="100%" stop-color="#1f2138"/></radialGradient></defs>` +
      `<rect width="160" height="90" fill="url(#vd-gp)"/>` +
      lines("M0 24Q80 12 160 24M0 45Q80 45 160 45M0 66Q80 78 160 66", "#1a1348", 1, 'opacity="0.65"') +
      lines("M32 0Q18 45 32 90M64 0Q58 45 64 90M96 0Q102 45 96 90M128 0Q142 45 128 90", "#1a1348", 1, 'opacity="0.65"') +
      `<text x="80" y="54" text-anchor="middle" font-family="Montserrat,sans-serif" font-size="24" font-weight="800" fill="#5f0c11">ROaD</text>` +
      `<text x="36" y="29" text-anchor="middle" font-family="Montserrat,sans-serif" font-size="11" font-weight="700" fill="#030308" transform="rotate(-10 36 29)">The</text>`,
  };

  function card([id, label]) {
    const button = choice("", () => apply({ theme: id }), () => look.theme === id);
    button.classList.add("vd-card");
    const art = element("span", { className: "vd-art" });
    art.setAttribute("aria-hidden", "true");
    // Fixed markup from the table above.
    art.innerHTML = `<svg viewBox="0 0 160 90" preserveAspectRatio="xMidYMid slice">${PREVIEWS[id]}</svg>`;
    button.append(art, element("span", { className: "vd-name", textContent: label }));
    return button;
  }

  const open = element("button", { id: "vd-open", type: "button", textContent: "Themes" });
  const close = element("button", { type: "button", className: "vd-close", textContent: "✕", title: "Close" });
  close.setAttribute("aria-label", "Close");
  close.addEventListener("click", () => showPanel(false));
  const panel = element(
    "div",
    { id: "vd-panel", hidden: true },
    element("section", {},
      element("header", {}, element("h2", { textContent: "Themes" }), close),
      element("div", { className: "vd-grid" }, ...THEMES.map(card))),
  );
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-label", "Themes");
  open.setAttribute("aria-expanded", "false");
  document.body.append(open, panel);

  function showPanel(show, refocus = true) {
    panel.hidden = !show;
    open.setAttribute("aria-expanded", String(show));
    if (!show && refocus) open.focus();
  }
  open.addEventListener("click", () => showPanel(panel.hidden));
  window.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !panel.hidden) showPanel(false);
  });
  // A click anywhere else puts the picker away.
  window.addEventListener("pointerdown", (event) => {
    if (!panel.hidden && !panel.contains(event.target) && !open.contains(event.target)) showPanel(false, false);
  });

  // ---- The desktop ----

  // These themes, while they show over the lyrics, can be overlays, which the
  // lyrics page switches on and off: the window lies on the desktop under every other app and the page is see-through
  // (set_overlay, wallpaper.rs). window.VinylOverlay says it is, so their scenes
  // paint no backdrop.
  const OVERLAYS = new Set(["kinetic", "halo", "orbit"]);
  const OVERLAY_KEY = "vinyldock:overlay";
  let allowed = true;
  try {
    allowed = localStorage.getItem(OVERLAY_KEY) !== "off";
  } catch {
    // No storage: overlays stay on.
  }
  let wanted = false;
  function place() {
    const next = allowed && OVERLAYS.has(document.body.dataset.theme) && document.body.classList.contains("lp-over");
    if (next === wanted) return;
    wanted = next;
    window.__TAURI__.core
      .invoke("set_overlay", { enabled: next })
      .then((done) => {
        // Not while the window is the live wallpaper, which keeps its picture.
        window.VinylOverlay = wanted && done !== false;
        document.documentElement.classList.toggle("vd-overlay", window.VinylOverlay);
        redraw();
      })
      .catch((error) => console.warn("set_overlay failed:", error));
  }
  new MutationObserver(place).observe(document.body, { attributeFilter: ["class", "data-theme"] });

  window.vdOverlay = {
    themes: OVERLAYS,
    get allowed() {
      return allowed;
    },
    set allowed(on) {
      allowed = on;
      try {
        localStorage.setItem(OVERLAY_KEY, on ? "on" : "off");
      } catch {
        // The choice just will not survive a restart.
      }
      place();
    },
  };

  function apply(change) {
    Object.assign(look, change);
    document.body.dataset.theme = look.theme;
    for (const [button, isActive] of choices) button.setAttribute("aria-pressed", String(isActive()));
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(look));
    } catch {
      // The choice just will not survive a restart.
    }
    redraw();
  }

  // ---- Drawing ----

  // Sizes the backing store to the window and returns a context in CSS pixels.
  function prepare(canvas) {
    const scale = Math.min(window.devicePixelRatio || 1, 2);
    const w = window.innerWidth;
    const h = window.innerHeight;
    if (canvas.width !== Math.round(w * scale) || canvas.height !== Math.round(h * scale)) {
      canvas.width = Math.round(w * scale);
      canvas.height = Math.round(h * scale);
    }
    const ctx = canvas.getContext("2d");
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.clearRect(0, 0, w, h);
    return [ctx, w, h];
  }

  let failure = ""; // The last one reported, so that it is not logged every frame.
  function draw() {
    const [ctx, w, h] = prepare(sceneCanvas);
    try {
      scenes[look.theme]?.(ctx, w, h, time, playing);
    } catch (error) {
      // One bad frame must not stop the ones after it, or leave its clip behind.
      ctx.reset();
      const message = `${look.theme} scene failed: ${error}`;
      if (message !== failure) console.error(message, error);
      failure = message;
    }
  }

  // The library's pages (app.js) are solid and lie over the theme, so drawing
  // it then only slows their clicks.
  const covered = () => {
    const app = document.getElementById("app");
    return Boolean(app) && !app.hidden;
  };
  window.VinylCovered = covered;
  new MutationObserver(() => redraw()).observe(document.body, { attributeFilter: ["data-page"] });

  function animating() {
    if (document.hidden || reduced.matches || covered()) return false;
    return Boolean(scenes[look.theme]);
  }

  // The limits sit just under 1/60 and 1/30 of a second, to allow for timer jitter.
  function tick(now) {
    frame = 0;
    if (!animating()) return;
    // Kinetic's big words step visibly at 60, so it follows a fast screen (up to 165).
    const least = look.theme === "kinetic" ? 5.5 : SMOOTH.has(look.theme) ? 15 : 30;
    if (now - last >= least) {
      time += Math.min(now - last, 100) / 1000;
      last = now;
      draw();
    }
    frame = requestAnimationFrame(tick);
  }

  // Draw one frame now, then keep going only if something is moving.
  function redraw() {
    if (document.hidden) return;
    draw();
    if (!frame && animating()) {
      last = performance.now();
      frame = requestAnimationFrame(tick);
    }
  }

  // With reduced motion nothing animates, so new words or a new cover need a redraw.
  function redrawStill() {
    if (reduced.matches) redraw();
  }
  let lineKey = "";
  window.addEventListener("vinyldock:line", ({ detail }) => {
    const key = detail ? JSON.stringify([detail.startMs, detail.text, detail.nextText]) : "";
    if (key === lineKey) return;
    lineKey = key;
    redrawStill();
  });
  let title = "";
  window.addEventListener("vinyldock:track", ({ detail }) => {
    if ((detail?.title ?? "") === title) return;
    title = detail?.title ?? "";
    redrawStill();
  });
  const art = document.getElementById("art");
  art.addEventListener("load", redrawStill);
  new MutationObserver(redrawStill).observe(art, { attributeFilter: ["hidden"] });

  window.addEventListener("vinyldock:track", (event) => {
    const now = Boolean(event.detail?.playing);
    if (now === playing) return;
    playing = now;
    document.body.classList.toggle("vd-playing", playing);
    redraw();
  });
  window.addEventListener("resize", redraw);
  // A scene asks for a frame this way when something changed while nothing moves.
  window.addEventListener("vinyldock:redraw", () => {
    if (!covered()) redraw();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      cancelAnimationFrame(frame);
      frame = 0;
    } else {
      redraw();
    }
  });
  reduced.addEventListener("change", redraw);

  apply({});
})();
