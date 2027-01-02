// The lyrics page, after Spotify's full-screen lyrics. "Classic" draws the cover
// and the lines itself; any other chip leaves this page see-through, so that
// theme (themes.js) shows with its own lyric animation. Shown while
// body[data-page="lyrics"]. Load after lyrics.js, themes.js, wave.js and
// shortcuts.js.
(() => {
  const { invoke } = window.__TAURI__.core;
  const SCROLL_PAUSE_MS = 4000;
  const STORAGE_KEY = "vinyldock:lyricspage";
  // In the order of the theme cards in themes.js.
  const THEMES = [
    ["constellation", "Constellation"],
    ["kinetic", "Kinetic"],
    ["luna", "Luna"],
    ["rainy", "Rainy Night"],
    ["halo", "Halo"],
    ["orbit", "Orbit"],
    ["blueprint", "Blueprint"],
    ["grid", "Grid"],
  ];
  const CHOICES = [["classic", "Classic"], ...THEMES];
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  const art = document.getElementById("art");

  function element(tag, props = {}, ...children) {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children);
    return node;
  }

  // ---- The page ----

  const view = element("div", { id: "lp", hidden: true });
  view.setAttribute("role", "dialog");
  view.setAttribute("aria-label", "Lyrics");

  const chips = element("div", { className: "lp-chips" });
  chips.setAttribute("role", "group");
  chips.setAttribute("aria-label", "Lyrics style");
  const buttons = CHOICES.map(([id, label]) => {
    const button = element("button", { type: "button", className: "lp-chip", textContent: label });
    button.addEventListener("click", () => choose(id));
    chips.append(button);
    return [id, button];
  });

  // Stands in for the hidden panel's button, which lyrics.js owns.
  const source = document.querySelector(".lyrics-romanize");
  const romanize = element("button", {
    type: "button",
    className: "lp-chip lp-romanize",
    textContent: "Romanize",
    title: "Romanize lyrics",
  });
  const mirrorRomanize = () => romanize.setAttribute("aria-pressed", source.getAttribute("aria-pressed"));
  mirrorRomanize();
  // The settings menu can change it too.
  new MutationObserver(mirrorRomanize).observe(source, { attributeFilter: ["aria-pressed"] });
  romanize.addEventListener("click", () => {
    const top = scroller.scrollTop;
    source.click();
    // Plain lines are drawn afresh; keep the reader's place.
    if (!timed.length) scroller.scrollTop = top;
  });

  const full = element("button", {
    type: "button",
    className: "lp-chip lp-full",
    textContent: "Full screen",
    title: "Full screen (F)",
  });
  const toggleFull = (exitOnly) => invoke("toggle_fullscreen", { exitOnly });
  full.addEventListener("click", () => toggleFull(false).catch((error) => console.warn("fullscreen failed:", error)));
  // The F key and the player bar change it too; each resizes the window.
  async function mirrorFull() {
    const on = await window.__TAURI__.window.getCurrentWindow().isFullscreen();
    full.setAttribute("aria-pressed", String(on));
    full.textContent = on ? "Exit full screen" : "Full screen";
  }
  window.addEventListener("resize", () => mirrorFull().catch((error) => console.warn("fullscreen not read:", error)));

  // Whether the themes that can are drawn over the desktop (themes.js).
  const overlay = element("button", {
    type: "button",
    className: "lp-chip lp-overlay",
    textContent: "Overlay",
    title: "Float over the desktop",
    hidden: true,
  });
  const markOverlay = () => overlay.setAttribute("aria-pressed", String(window.vdOverlay.allowed));
  markOverlay();
  overlay.addEventListener("click", () => {
    window.vdOverlay.allowed = !window.vdOverlay.allowed;
    markOverlay();
  });

  const collapse = element("button", { type: "button", className: "lp-collapse", title: "Close lyrics" });
  collapse.setAttribute("aria-label", "Close lyrics");
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(svg.namespaceURI, "path");
  // Four arrows pointing inwards.
  path.setAttribute(
    "d",
    "M2 2l4 4 M6 2.5V6H2.5 M14 2l-4 4 M10 2.5V6h3.500 M2 14l4-4 M2.500 10H6v3.500 M14 14l-4-4 M13.500 10H10v3.500",
  );
  svg.append(path);
  collapse.append(svg);
  collapse.addEventListener("click", leave);

  const header = element(
    "header",
    { className: "lp-head" },
    element("h2", { textContent: "Lyrics" }),
    chips,
    romanize,
    overlay,
    full,
    collapse,
  );
  for (const node of [header, chips]) node.setAttribute("data-tauri-drag-region", "");

  const cover = element("img", { alt: "", hidden: true });
  const songTitle = element("p", { className: "lp-title" });
  const songArtist = element("p", { className: "lp-artist" });
  const side = element(
    "div",
    { className: "lp-side" },
    element("div", { className: "lp-cover" }, cover),
    songTitle,
    songArtist,
  );
  const column = element("div", { id: "lp-lines" });
  const scroller = element("div", { id: "lp-scroll", tabIndex: -1 }, column);
  view.append(header, element("div", { className: "lp-body" }, side, scroller));
  document.body.append(view);

  // ---- Cover and colour ----

  function mirrorCover() {
    const source = art && !art.hidden ? art.getAttribute("src") : null;
    cover.hidden = !source;
    if (source && cover.getAttribute("src") !== source) cover.src = source;
  }

  // The cover's first accent, darkened until white text reads well on it.
  let accent = null;
  function tint() {
    const next = window.VinylAccent?.[0] ?? "";
    if (next === accent) return;
    accent = next;
    const match = /hsl\((\d+)/.exec(next);
    const grey = next.toLowerCase() === "#ffffff"; // A black and white cover.
    const hue = match ? Number(match[1]) : 215;
    const saturation = grey ? 0 : 0.5;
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
      if (luminance(middle) < 0.032) low = middle;
      else high = middle;
    }
    view.style.setProperty("--lp-tint", `hsl(${hue} ${saturation * 100}% ${(low * 100).toFixed(1)}%)`);
  }

  // wave.js picks the accent on the same load event, and was there first.
  function refresh() {
    if (view.hidden) return;
    mirrorCover();
    tint();
  }
  art?.addEventListener("load", refresh);
  if (art) new MutationObserver(refresh).observe(art, { attributeFilter: ["src", "hidden"] });

  function song(title, artist) {
    songTitle.textContent = title;
    songArtist.textContent = artist;
  }
  song(
    document.getElementById("title")?.textContent ?? "",
    document.getElementById("artist")?.textContent ?? "",
  );
  window.addEventListener("vinyldock:track", ({ detail }) => {
    song(detail?.title || "Nothing playing", detail?.artist ?? "");
    refresh();
  });

  // ---- Lines ----

  let timed = [];
  let nodes = [];
  let current = -1;
  let startMs = null;
  let pausedUntil = 0;

  function scroll(jump = false) {
    if (view.hidden || (!jump && performance.now() < pausedUntil)) return;
    const node = nodes[current];
    const top = node ? node.offsetTop - scroller.clientHeight / 4 : 0;
    scroller.scrollTo({ top, behavior: jump || reduced.matches ? "auto" : "smooth" });
  }

  function follow(force = false) {
    const index = startMs === null ? -1 : timed.findLastIndex((line) => line.timeMs <= startMs);
    if (index === current && !force) return;
    current = index;
    nodes.forEach((node, i) => {
      node.classList.toggle("lp-current", i === current);
      if (i === current) node.setAttribute("aria-current", "true");
      else node.removeAttribute("aria-current");
    });
    scroll();
  }

  function seek(timeMs) {
    pausedUntil = 0;
    invoke("seek", { positionMs: Math.max(Math.round(timeMs), 0) }).catch((error) =>
      console.warn("seek failed:", error),
    );
  }

  // Without timings, lyrics.js still holds the plain lines or says why not.
  function untimed() {
    if (timed.length) return;
    const plain = [...document.querySelectorAll(".lyrics-panel .lyrics-line")].map((line) =>
      element("p", { className: "lp-line lp-plain", textContent: line.textContent }),
    );
    const message = document.querySelector(".lyrics-panel .lyrics-message")?.textContent;
    column.replaceChildren(
      ...(plain.length
        ? plain
        : [element("p", { className: "lp-note", textContent: message || "Lyrics appear here when a song plays." })]),
    );
  }

  window.addEventListener("vinyldock:lyrics", ({ detail }) => {
    timed = detail?.lines ?? [];
    nodes = timed.map((line) => {
      const node = element("button", { type: "button", className: "lp-line", textContent: line.text.trim() || "♪" });
      node.addEventListener("click", () => seek(line.timeMs));
      return node;
    });
    column.replaceChildren(...nodes);
    current = -1;
    if (!timed.length) {
      startMs = null;
      pausedUntil = 0;
      scroller.scrollTop = 0;
      // lyrics.js sends this just before it fills its panel.
      queueMicrotask(untimed);
      return;
    }
    follow(true);
  });

  window.addEventListener("vinyldock:line", ({ detail }) => {
    startMs = detail?.startMs ?? null;
    if (view.hidden) return;
    tint();
    follow();
  });

  // Leave the lines where the reader put them for a few seconds.
  const pause = () => (pausedUntil = performance.now() + SCROLL_PAUSE_MS);
  for (const type of ["wheel", "touchstart", "touchmove"]) scroller.addEventListener(type, pause, { passive: true });
  scroller.addEventListener("keydown", (event) => /^(Page|Home|End|ArrowUp|ArrowDown)/.test(event.key) && pause());

  // ---- Styles ----

  let choice = "classic";
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (CHOICES.some(([id]) => id === saved)) choice = saved;
  } catch (error) {
    console.warn("lyrics style not read:", error);
  }

  function show() {
    view.dataset.choice = choice;
    view.classList.toggle("lp-theme", choice !== "classic");
    overlay.hidden = !window.vdOverlay.themes.has(choice);
    for (const [id, button] of buttons) button.setAttribute("aria-pressed", String(id === choice));
    if (choice === "classic") {
      mirrorCover();
      tint();
      follow(true);
      scroll(true);
    }
  }

  function remember(id) {
    choice = id;
    try {
      localStorage.setItem(STORAGE_KEY, id);
    } catch (error) {
      console.warn("lyrics style not saved:", error);
    }
  }

  // Picks a theme through its card, so themes.js does everything it usually does.
  function useTheme() {
    const index = THEMES.findIndex(([id]) => id === choice);
    if (index >= 0 && document.body.dataset.theme !== choice) document.querySelectorAll(".vd-card")[index]?.click();
  }

  function choose(id) {
    remember(id);
    pausedUntil = 0;
    useTheme();
    show();
  }

  // The theme can also change from elsewhere, by a shortcut for one.
  new MutationObserver(() => {
    const theme = document.body.dataset.theme;
    if (view.hidden || choice === "classic" || theme === choice) return;
    if (!THEMES.some(([id]) => id === theme)) return;
    remember(theme);
    show();
  }).observe(document.body, { attributeFilter: ["data-theme"] });

  // ---- Coming and going ----

  function sync() {
    const on = document.body.dataset.page === "lyrics";
    if (on !== view.hidden) return;
    view.hidden = !on;
    document.body.classList.toggle("lv-open", on);
    if (!on) return;
    pausedUntil = 0;
    useTheme();
    if (!timed.length) untimed();
    show();
  }

  // The router (app.js) keeps its own history, not the window's.
  function leave() {
    window.vdApp?.back();
    // Nothing to go back to.
    if (document.body.dataset.page === "lyrics") window.vdApp?.go("home");
  }

  new MutationObserver(sync).observe(document.body, { attributeFilter: ["data-page"] });

  // Capture phase, so an open theme panel or other dialog is still seen as open
  // and takes this Escape for itself.
  window.addEventListener(
    "keydown",
    (event) => {
      if (event.key !== "Escape" || view.hidden || event.repeat || event.defaultPrevented) return;
      const above = [...document.querySelectorAll('[role="dialog"], dialog[open]')];
      if (above.some((dialog) => dialog !== view && dialog.checkVisibility())) return;
      event.preventDefault();
      // Out of full screen first; a second press closes the lyrics.
      toggleFull(true).then((was) => was || leave(), leave);
    },
    true,
  );

  window.addEventListener("resize", () => scroll(true));

  sync();

  // ---- The player bar over a theme ----

  // Left alone, it fades away; moving the pointer or typing brings it back.
  const AWAY_MS = 3000;
  let awayTimer = 0;

  function wake() {
    const body = document.body.classList;
    body.remove("lp-away");
    clearTimeout(awayTimer);
    body.toggle("lp-over", !view.hidden && choice !== "classic");
    if (!body.contains("lp-over")) return;
    awayTimer = setTimeout(() => {
      // Not from under the pointer, a keyboard user or an open panel.
      const busy = document.querySelector("#vd-bar:hover, #vd-bar :focus-visible, .vdk-panel:not([hidden]), #vd-panel:not([hidden])");
      if (busy) wake();
      else body.add("lp-away");
    }, AWAY_MS);
  }

  for (const name of ["pointermove", "pointerdown", "keydown"]) window.addEventListener(name, wake, true);
  new MutationObserver(wake).observe(view, { attributeFilter: ["hidden", "data-choice"] });
  wake();
})();
