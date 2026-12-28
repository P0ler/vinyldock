// Full-window lyrics on a solid colour from the cover, after Spotify's. Listens
// for "vinyldock:lyrics", "vinyldock:line" and "vinyldock:track". Load last: after
// wave.js (the colour) and after shortcuts.js, so that Escape closes this view
// without also leaving full screen.
(() => {
  const { invoke } = window.__TAURI__.core;
  const SCROLL_PAUSE_MS = 4000;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");

  const view = document.createElement("div");
  view.id = "lv";
  view.hidden = true;
  view.setAttribute("role", "dialog");
  view.setAttribute("aria-label", "Full-screen lyrics");
  const scroller = document.createElement("div");
  scroller.id = "lv-scroll";
  scroller.tabIndex = -1;
  const column = document.createElement("div");
  column.id = "lv-lines";
  scroller.append(column);
  view.append(scroller);

  const open = document.createElement("button");
  Object.assign(open, { id: "lv-open", type: "button", title: "Full-screen lyrics" });
  open.setAttribute("aria-label", "Full-screen lyrics");
  open.setAttribute("aria-pressed", "false");
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 18 18");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(svg.namespaceURI, "path");
  // A hand microphone, tilted: round head, tapering handle, cable.
  path.setAttribute(
    "d",
    "M8.6 6.2a3.6 3.6 0 1 0 7.200 0a3.6 3.6 0 1 0-7.200 0 M9.200 8.100L3.300 13.200l1.500 1.5 5.100-5.900 M4 14l-2 2",
  );
  svg.append(path);
  open.append(svg);
  document.body.append(view, open);

  let timed = [];
  let nodes = [];
  let current = -1;
  let startMs = null;
  let pausedUntil = 0;

  // The cover's first accent, darkened until white text reads well on it and
  // still light enough for near-black text.
  let accent = "";
  function tint() {
    const next = window.VinylAccent?.[0] ?? "";
    if (next === accent && view.style.backgroundColor) return;
    accent = next;
    const match = /hsl\((\d+)/.exec(next);
    const grey = next.toLowerCase() === "#ffffff"; // A black and white cover.
    const hue = match ? Number(match[1]) : 212;
    const saturation = grey ? 0 : 0.55;
    const channel = (lightness, n) => {
      const k = (n + hue / 30) % 12;
      const a = saturation * Math.min(lightness, 1 - lightness);
      return lightness - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    };
    const linear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    const luminance = (l) =>
      0.2126 * linear(channel(l, 0)) + 0.7152 * linear(channel(l, 8)) + 0.0722 * linear(channel(l, 4));
    // Find the lightness that looks equally bright for every hue.
    let low = 0;
    let high = 1;
    for (let i = 0; i < 16; i += 1) {
      const middle = (low + high) / 2;
      if (luminance(middle) < 0.16) low = middle;
      else high = middle;
    }
    view.style.backgroundColor = `hsl(${hue} ${saturation * 100}% ${(low * 100).toFixed(1)}%)`;
  }

  // Stop above the player bar, however tall the theme or window makes it.
  function fit() {
    const bar = document.querySelector("main")?.getBoundingClientRect();
    const space = bar && bar.top > innerHeight / 2 ? innerHeight - bar.top : 100;
    view.style.setProperty("--lv-bottom", `${Math.round(space)}px`);
  }

  function scroll(jump = false) {
    if (view.hidden || (!jump && performance.now() < pausedUntil)) return;
    const node = nodes[current];
    const top = node ? node.offsetTop - scroller.clientHeight / 3 + Math.min(node.offsetHeight / 2, 40) : 0;
    scroller.scrollTo({ top, behavior: jump || reduced.matches ? "auto" : "smooth" });
  }

  function mark() {
    nodes.forEach((node, i) => {
      node.classList.toggle("past", i < current);
      node.classList.toggle("current", i === current);
      if (i === current) node.setAttribute("aria-current", "true");
      else node.removeAttribute("aria-current");
    });
  }

  function follow(force = false) {
    const index = startMs === null ? -1 : timed.findLastIndex((line) => line.timeMs <= startMs);
    if (index === current && !force) return;
    current = index;
    mark();
    scroll();
  }

  window.addEventListener("vinyldock:lyrics", ({ detail }) => {
    timed = detail?.lines ?? [];
    nodes = timed.map((line) => {
      const node = document.createElement("button");
      node.type = "button";
      node.className = "lv-line";
      node.textContent = line.text.trim() || "♪";
      node.addEventListener("click", () => {
        pausedUntil = 0;
        invoke("seek", { positionMs: Math.max(Math.round(line.timeMs), 0) }).catch((error) =>
          console.warn("seek failed:", error),
        );
      });
      return node;
    });
    column.replaceChildren(...nodes);
    if (!nodes.length) {
      startMs = null;
      pausedUntil = 0;
      scroller.scrollTop = 0;
    }
    current = -1;
    follow(true);
  });

  window.addEventListener("vinyldock:line", ({ detail }) => {
    startMs = detail?.startMs ?? null;
    if (view.hidden) return;
    tint();
    follow();
  });

  window.addEventListener("vinyldock:track", () => !view.hidden && tint());
  document.getElementById("art")?.addEventListener("load", () => !view.hidden && tint());

  function show(on) {
    view.hidden = !on;
    document.body.classList.toggle("lv-open", on);
    open.setAttribute("aria-pressed", String(on));
    if (!on) return;
    pausedUntil = 0;
    tint();
    fit();
    follow(true);
    scroll(true);
  }

  open.addEventListener("click", () => {
    if (view.hidden) document.querySelector('#br-open[aria-expanded="true"]')?.click();
    show(view.hidden);
  });

  // Capture phase, so an open theme panel or other dialog is still seen as open
  // and takes this Escape for itself.
  window.addEventListener(
    "keydown",
    (event) => {
      if (event.key !== "Escape" || view.hidden) return;
      const above = [...document.querySelectorAll('[role="dialog"], dialog[open]')];
      if (above.some((dialog) => dialog !== view && dialog.checkVisibility())) return;
      show(false);
    },
    true,
  );

  // Leave the lines where the reader put them for a few seconds.
  const pause = () => (pausedUntil = performance.now() + SCROLL_PAUSE_MS);
  for (const type of ["wheel", "touchstart", "touchmove"]) scroller.addEventListener(type, pause, { passive: true });
  scroller.addEventListener("keydown", (event) => /^(Page|Home|End|ArrowUp|ArrowDown)/.test(event.key) && pause());

  window.addEventListener("resize", () => {
    if (view.hidden) return;
    fit();
    scroll(true);
  });
})();
