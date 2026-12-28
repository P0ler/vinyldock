// Theme picker, scene animation and neon edge lights. Load after the scripts
// that add to VinylScenes.
(() => {
  const THEMES = [
    ["cinema", "Cinematic Glass"],
    ["stardust", "Kinetic Stardust"],
    ["constellation", "Constellation"],
    ["kinetic", "Kinetic Stage"],
    ["glass", "Night Glass"],
    ["matte", "Matte Glass"],
  ];
  const EDGES = [
    ["off", "Off"],
    ["wave", "Sound wave"],
    ["pulse", "Pulse"],
    ["chase", "Chase"],
    ["rainbow", "Rainbow"],
  ];
  // Themes with moving words or light run at about 60 frames a second, the rest at 30.
  const SMOOTH = new Set(["glass", "matte", "kinetic", "cinema", "constellation"]);

  const STORAGE_KEY = "vinyldock:look:2";
  const scenes = window.VinylScenes || {};
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  const look = { theme: "constellation", edge: "wave" };
  let playing = false;
  let time = 0;
  let last = 0;
  let frame = 0;

  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (THEMES.some(([id]) => id === saved?.theme)) look.theme = saved.theme;
    if (EDGES.some(([id]) => id === saved?.edge)) look.edge = saved.edge;
  } catch {
    // Missing or damaged storage: keep the defaults.
  }
  try {
    // Show the wave once to people who saved a choice before it existed.
    if (!localStorage.getItem("vinyldock:wave-added")) {
      look.edge = "wave";
      localStorage.setItem("vinyldock:wave-added", "1");
    }
  } catch {
    // Without storage the default already applies.
  }

  function element(tag, props = {}, ...children) {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children);
    return node;
  }

  const sceneCanvas = element("canvas", { id: "vd-scene" });
  const edgeCanvas = element("canvas", { id: "vd-edge" });
  for (const node of [sceneCanvas, edgeCanvas]) node.setAttribute("aria-hidden", "true");
  document.body.append(sceneCanvas, edgeCanvas);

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

  const open = element("button", { id: "vd-open", type: "button", textContent: "Themes" });
  const panel = element(
    "div",
    { id: "vd-panel", hidden: true },
    group("Themes", THEMES.map(([id, label]) =>
      choice(label, () => apply({ theme: id }), () => look.theme === id))),
    group("Edge lights (while playing)", EDGES.map(([id, label]) =>
      choice(label, () => apply({ edge: id }), () => look.edge === id))),
    choice("Close", () => showPanel(false))
  );
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-label", "Themes");
  open.setAttribute("aria-expanded", "false");
  document.body.append(open, panel);

  function showPanel(show) {
    panel.hidden = !show;
    open.setAttribute("aria-expanded", String(show));
    if (!show) open.focus();
  }
  open.addEventListener("click", () => showPanel(panel.hidden));
  window.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !panel.hidden) showPanel(false);
  });

  function apply(change) {
    Object.assign(look, change);
    document.body.dataset.theme = look.theme;
    document.body.dataset.edge = look.edge;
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

  // There is no audio data yet, so the "beat" is a fixed 112 BPM timer.
  function beat(offset = 0) {
    const phase = (time * (112 / 60) + offset) % 1;
    return Math.pow(1 - phase, 3);
  }

  function drawEdge() {
    const lit = look.edge !== "off" && look.edge !== "wave" && playing && getComputedStyle(edgeCanvas).display !== "none";
    if (!lit) {
      if (edgeCanvas.width) edgeCanvas.width = 0; // Clears it and frees its memory.
      return;
    }
    const [ctx, w, h] = prepare(edgeCanvas);
    const style = getComputedStyle(document.body);
    const accent = style.getPropertyValue("--accent").trim() || "#ff7a59";
    const hit = reduced.matches ? 0.4 : beat();

    const glow = (color, strength) => {
      ctx.strokeStyle = color;
      for (const [width, alpha] of [[22, 0.1], [12, 0.18], [5, 0.45], [2, 1]]) {
        ctx.lineWidth = width;
        ctx.globalAlpha = alpha * strength;
        ctx.strokeRect(1, 1, w - 2, h - 2);
      }
    };

    if (look.edge === "pulse") {
      glow(accent, 0.3 + 0.7 * hit);
    } else if (look.edge === "chase") {
      ctx.setLineDash([90, 130]);
      ctx.lineDashOffset = -time * 220;
      glow(accent, 0.7 + 0.3 * hit);
      ctx.lineDashOffset = -time * 220 + 110;
      glow("#4de1ff", 0.7);
    } else {
      const g = ctx.createConicGradient(time * 0.9, w / 2, h / 2);
      for (let i = 0; i <= 6; i++) g.addColorStop(i / 6, `hsl(${i * 60} 100% 62%)`);
      glow(g, 0.55 + 0.45 * hit);
    }
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
  }

  function draw() {
    const [ctx, w, h] = prepare(sceneCanvas);
    scenes[look.theme]?.(ctx, w, h, time, playing);
    drawEdge();
  }

  function animating() {
    if (document.hidden || reduced.matches) return false;
    return Boolean(scenes[look.theme]) || (playing && look.edge !== "off");
  }

  // The limits sit just under 1/60 and 1/30 of a second, to allow for timer jitter.
  function tick(now) {
    frame = 0;
    if (!animating()) return;
    if (now - last >= (SMOOTH.has(look.theme) ? 15 : 30)) {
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

  // Keeps the Constellation clock current when nothing else redraws.
  setInterval(() => look.theme === "constellation" && redrawStill(), 10000);
})();
