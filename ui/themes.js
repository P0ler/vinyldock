// Theme picker, scene animation, neon edge lights and vibe presets.
// Load after themes-scenes.js.
(() => {
  const THEMES = [
    ["cinema", "Cinematic Glass"],
    ["stardust", "Kinetic Stardust"],
    ["constellation", "Constellation"],
    ["kinetic", "Kinetic Stage"],
    ["glass", "Night Glass"],
    ["matte", "Matte Glass"],
    ["classic", "Classic"],
    ["walnut", "Walnut Deck"],
    ["jewel", "Clear Case"],
    ["frost", "Frosted Pane"],
    ["sunset", "Neon Mile"],
    ["pixel", "Tiny Campfire"],
    ["rain", "Rainy Sill"],
    ["amp", "Warm Valve"],
    ["paper", "Quiet Paper"],
    ["aurora", "Polar Veil"],
    ["snow", "First Snow"],
    ["ocean", "Low Tide"],
    ["city", "Late Window"],
  ];
  const EDGES = [
    ["off", "Off"],
    ["pulse", "Pulse"],
    ["chase", "Chase"],
    ["rainbow", "Rainbow"],
  ];
  const VIBES = [
    ["Night drive", "sunset", "chase"],
    ["Study rain", "rain", "off"],
    ["Cabin evening", "pixel", "off"],
    ["Club night", "city", "rainbow"],
    ["Deep focus", "paper", "off"],
    ["Sea breeze", "ocean", "pulse"],
  ];

  // Themes with moving words or light run at about 60 frames a second, the rest at 30.
  const SMOOTH = new Set(["glass", "matte", "kinetic", "cinema", "constellation"]);

  const STORAGE_KEY = "vinyldock:look:2";
  const scenes = window.VinylScenes || {};
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  const look = { theme: "constellation", edge: "off" };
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

  function element(tag, props = {}, ...children) {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children);
    return node;
  }

  const sceneCanvas = element("canvas", { id: "vd-scene" });
  const edgeCanvas = element("canvas", { id: "vd-edge" });
  const meters = element("canvas", { id: "vd-meters", width: 640, height: 180 });
  const tonearm = element("div", { id: "vd-tonearm" });
  for (const node of [sceneCanvas, edgeCanvas, meters, tonearm]) node.setAttribute("aria-hidden", "true");
  document.body.append(sceneCanvas, edgeCanvas);
  document.getElementById("record").after(meters, tonearm);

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
    group("Vibes", VIBES.map(([label, theme, edge]) =>
      choice(label, () => apply({ theme, edge }), () => look.theme === theme && look.edge === edge))),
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
    const lit = look.edge !== "off" && playing && getComputedStyle(edgeCanvas).display !== "none";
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

  function drawMeters() {
    const ctx = meters.getContext("2d");
    ctx.clearRect(0, 0, 640, 180);
    ["LEFT", "RIGHT"].forEach((label, side) => {
      const x = side * 330;
      const face = ctx.createLinearGradient(0, 0, 0, 180);
      face.addColorStop(0, "#fff0c4");
      face.addColorStop(1, "#e9c47a");
      ctx.fillStyle = face;
      ctx.fillRect(x, 0, 310, 180);

      const cx = x + 155;
      const cy = 196;
      ctx.lineWidth = 3;
      ctx.strokeStyle = "#3a2a18";
      ctx.beginPath();
      ctx.arc(cx, cy, 140, Math.PI * 1.25, Math.PI * 1.65);
      ctx.stroke();
      ctx.strokeStyle = "#b3321f";
      ctx.beginPath();
      ctx.arc(cx, cy, 140, Math.PI * 1.65, Math.PI * 1.75);
      ctx.stroke();
      for (let i = 0; i <= 10; i++) {
        const a = Math.PI * (1.25 + i * 0.05);
        ctx.strokeStyle = i > 8 ? "#b3321f" : "#3a2a18";
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * 140, cy + Math.sin(a) * 140);
        ctx.lineTo(cx + Math.cos(a) * 154, cy + Math.sin(a) * 154);
        ctx.stroke();
      }

      // Simulated level: beat kick plus two slow wobbles.
      let level = 0;
      if (playing) {
        level = reduced.matches
          ? 0.5
          : 0.3 + 0.35 * beat(side * 0.08) + 0.15 * Math.sin(time * 5.3 + side * 2) + 0.1 * Math.sin(time * 11.7 + side);
      }
      const angle = Math.PI * (1.25 + 0.5 * Math.max(0, Math.min(1, level)));
      ctx.strokeStyle = "#1c120a";
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(angle) * 150, cy + Math.sin(angle) * 150);
      ctx.stroke();

      ctx.fillStyle = "#3a2a18";
      ctx.font = "600 20px 'Segoe UI', sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("VU", cx, 105);
      ctx.font = "14px 'Segoe UI', sans-serif";
      ctx.fillText(label, cx, 130);
      ctx.fillStyle = "#2a1c12";
      ctx.fillRect(x, 160, 310, 20);
    });
  }

  function draw() {
    const [ctx, w, h] = prepare(sceneCanvas);
    scenes[look.theme]?.(ctx, w, h, time, playing);
    drawEdge();
    if (look.theme === "amp") drawMeters();
  }

  function animating() {
    if (document.hidden || reduced.matches) return false;
    return Boolean(scenes[look.theme]) || (playing && (look.edge !== "off" || look.theme === "amp"));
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
