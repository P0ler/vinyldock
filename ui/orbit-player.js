// Orbit theme's player, after the reel: the cover as a turning disc half off the
// left edge, with the coming songs fanned out round it. It stands in for the
// player bar while the theme shows on the lyrics page, and presses that bar's
// buttons, which stay in the page. Sizes are in orbit-player.css, as shares of
// the disc's radius. Load after dock.js.
(() => {
  const { invoke } = window.__TAURI__.core;
  const SIZE_KEY = "vinyldock:orbit-size";
  const LIGHT_KEY = "vinyldock:orbit-light";
  const PIN_KEY = "vinyldock:orbit-pin";
  const LIGHTS = [1, 0.75, 0.5];
  const SMALLEST = 0.8;
  const LARGEST = 1.4;
  const ROWS = 6; // The last is only a ghost.
  const TILTS = [17, 7, -4, -16, -26, -37];
  const OPACITIES = [1, 1, 1, 0.95, 0.55, 0.12];
  const ARC = 117; // The rim shows from this many degrees above the right to as many below.
  const HIDE_MS = 400;
  const GAP_MS = 1500; // A player between two songs may report none for a moment.
  const PENDING_MS = 6000; // How long a chosen song may take to start.
  const $ = (id) => document.getElementById(id);
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  const art = $("art");
  const volume = $("vdk-volume");
  const clamp = (value, low = 0, high = 1) => Math.min(Math.max(value, low), high);

  // ---- Parts ----

  const ICONS = {
    repeat: "M12.700 6.200A5 5 0 0 0 3.800 5.200 M3.300 2.400v3.300h3.300 M3.300 9.800a5 5 0 0 0 8.900 1 M12.700 13.600v-3.300H9.400",
    sun: "M8 6.700a1.300 1.300 0 1 0 0 2.600a1.300 1.300 0 0 0 0-2.600z M8 1.800v2.400 M8 11.800v2.400 M1.800 8h2.400 M11.800 8h2.400 M3.600 3.600l1.700 1.700 M10.700 10.700l1.700 1.700 M12.400 3.600l-1.700 1.700 M5.300 10.700l-1.700 1.700",
    lock: "M3.700 7.300h8.600a1 1 0 0 1 1 1v4.200a1 1 0 0 1-1 1H3.700a1 1 0 0 1-1-1V8.300a1 1 0 0 1 1-1z M5 7.300V5.200a3 3 0 0 1 6 0v2.100 M6.500 10.400h3",
    cross: "M3.800 3.800l8.400 8.400 M12.200 3.800l-8.400 8.400",
    play: "M4.500 2.500v11l9-5.500z",
    pause: "M4 2.800h2.600v10.400H4z M9.400 2.800H12v10.400H9.400z",
    grip: "M2.500 13.500l7-7 M8 13.500l5.500-5.500",
  };

  function element(tag, props = {}, ...children) {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children);
    return node;
  }

  function drawing(tag, attributes, ...children) {
    const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
    node.append(...children);
    return node;
  }

  const icon = (name) =>
    drawing("svg", { viewBox: "0 0 16 16", "aria-hidden": "true" }, drawing("path", { d: ICONS[name] }));

  function label(node, text) {
    node.title = text;
    node.setAttribute("aria-label", text);
  }

  function slider(className, text, low, high) {
    const node = element("div", { className, tabIndex: 0 });
    node.setAttribute("role", "slider");
    node.setAttribute("aria-label", text);
    node.setAttribute("aria-valuemin", String(low));
    node.setAttribute("aria-valuemax", String(high));
    return node;
  }

  function read(key) {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  }

  function save(key, value) {
    try {
      localStorage.setItem(key, value);
    } catch (error) {
      console.warn(`${key} not saved:`, error);
    }
  }

  const press = (id) => $(id)?.click();

  // ---- State ----

  let shown = false;
  let track = null;
  let gapTimer = 0;
  let pending = null; // { index, until }: the song just chosen, until it starts.
  let rows = []; // { node, song, index, p }, p being how many songs away it is.

  const sameSong = (a, b) => Boolean(a && b) && a.title === b.title && a.artist === b.artist;
  const coverOf = (song) => [song?.cover, song?.thumbnail].find((url) => typeof url === "string" && url);

  // The player moves along the queue by itself, so prefer the song that is
  // actually playing over the index last chosen.
  function currentIndex(list) {
    if (pending) {
      const started = sameSong(list[pending.index], track);
      if (!started && performance.now() < pending.until && list[pending.index]) return pending.index;
      pending = null;
    }
    const index = window.vdQueue?.index ?? -1;
    return sameSong(list[index], track) ? index : list.findIndex((song) => sameSong(song, track));
  }

  // The songs to show, the current one first.
  function wanted() {
    if (!track) return [];
    const list = window.vdQueue?.songs ?? [];
    const current = currentIndex(list);
    if (current < 0) return [{ song: track, index: -1 }]; // From another app, say.
    const around = $("vdk-repeat")?.dataset.mode === "all";
    const count = Math.min(ROWS, around ? list.length : list.length - current);
    return Array.from({ length: count }, (_, i) => {
      const index = (current + i) % list.length;
      return { song: list[index], index };
    });
  }

  // ---- Disc ----

  const turning = element("div", { className: "vo-turning" });
  const rings = element("div", { className: "vo-rings" }, ...Array.from({ length: 4 }, () => element("i")));
  const flash = element("span", { className: "vo-flash" });
  const disc = element("button", { type: "button", className: "vo-disc" }, turning, rings, flash);
  disc.setAttribute("aria-keyshortcuts", "Space ArrowUp ArrowDown");

  function toggle() {
    if (!track) return;
    flash.replaceChildren(icon(track.playing ? "pause" : "play"));
    flash.getAnimations().forEach((animation) => animation.cancel());
    flash.animate({ opacity: [0, 1, 1, 0], scale: [0.8, 1, 1, 1] }, { duration: 500, easing: "ease-out" });
    press("toggle");
  }
  disc.addEventListener("click", toggle);

  let coverUrl = "";
  let coverTimer = 0;

  // Fades to a new cover. The disc keeps its angle, as only the pictures change.
  async function showCover(url) {
    clearTimeout(coverTimer);
    if (url === coverUrl) return;
    coverUrl = url;
    const old = [...turning.children];
    const drop = () => old.forEach((node) => node.remove());
    drawOwnCover();
    if (!url) return drop();
    const next = element("img", { src: url, alt: "", draggable: false });
    try {
      await next.decode();
    } catch {
      return; // A picture that will not load: keep the last one.
    }
    if (url !== coverUrl) return;
    turning.append(next);
    next.animate({ opacity: [0, 1] }, { duration: reduced.matches ? 150 : 500 }).finished.then(
      () => {
        while (next.previousSibling) next.previousSibling.remove();
      },
      () => {},
    );
  }

  // A song from another app has no cover of its own in the queue: use the disc's.
  function drawOwnCover() {
    const [row] = rows;
    if (!row || coverOf(row.song)) return;
    const pictures = coverUrl ? [element("img", { src: coverUrl, alt: "", draggable: false })] : [];
    row.node.querySelector(".vo-cover").replaceChildren(...pictures);
  }

  // wave.js lightens the cover's colour; the disc wants it strong, as printed.
  function tint() {
    const accent = window.VinylAccent?.[0] ?? "";
    const hue = /hsl\((\d+)/.exec(accent)?.[1];
    const colour = hue ? `hsl(${hue} 82% 52%)` : accent.toLowerCase() === "#ffffff" ? "hsl(0 0% 78%)" : "hsl(215 82% 60%)";
    if (root.style.getPropertyValue("--accent") !== colour) root.style.setProperty("--accent", colour);
  }

  function mirrorCover() {
    if (!shown) return;
    tint();
    if (!track) return void showCover("");
    if (!art.hidden && art.getAttribute("src")) return void showCover(art.src);
    // Between songs: the last cover stays until the next comes, or none does.
    clearTimeout(coverTimer);
    coverTimer = setTimeout(() => art.hidden && showCover(""), 3000);
  }
  // wave.js picks the colour on the same load event, and was there first.
  art.addEventListener("load", mirrorCover);
  new MutationObserver(mirrorCover).observe(art, { attributeFilter: ["src", "hidden"] });

  // ---- Rim: the place in the song, and the volume while it changes ----

  const point = (degrees) => {
    const angle = (degrees * Math.PI) / 180;
    return `${(Math.cos(angle) * 100).toFixed(3)} ${(-Math.sin(angle) * 100).toFixed(3)}`;
  };
  const arc = (className) =>
    drawing("path", { class: className, d: `M${point(ARC)} A100 100 0 1 1 ${point(-ARC)}`, pathLength: "1", "stroke-dasharray": "0 2" });
  const played = arc("vo-played");
  const loud = arc("vo-loud");
  const band = arc("vo-band");
  band.removeAttribute("stroke-dasharray");
  const rim = slider("vo-rim", "Position in song", 0, 100);
  rim.append(
    drawing("svg", { viewBox: "-110 -110 220 220", "aria-hidden": "true" },
      drawing("defs", {}, drawing("linearGradient", { id: "vo-shade", x1: "0", y1: "0", x2: "0", y2: "1" },
        drawing("stop", { offset: "0.05", class: "vo-pale" }), drawing("stop", { offset: "0.6", class: "vo-strong" }))),
      drawing("circle", { class: "vo-line", r: "100", stroke: "url(#vo-shade)" }), played, loud, band),
  );

  let scrubbing = null; // Where the pointer is, 0 to 1, while dragging.
  const fill = (path, share) => path.setAttribute("stroke-dasharray", `${share.toFixed(4)} 2`);
  const clock = (ms) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}`;

  function drawPlace() {
    const length = track?.durationMs || 0;
    const share = scrubbing ?? (length ? clamp(track.positionMs / length) : 0);
    fill(played, share);
    rim.setAttribute("aria-valuenow", String(Math.round(share * 100)));
    rim.setAttribute("aria-valuetext", clock(share * length));
    rim.setAttribute("aria-disabled", String(!length));
  }

  function seek(ms) {
    if (!track?.durationMs) return;
    track = { ...track, positionMs: clamp(ms, 0, track.durationMs) };
    drawPlace();
    invoke("seek", { positionMs: Math.round(track.positionMs) }).catch((error) => console.warn("seek failed:", error));
  }

  // From the disc's centre: the angle in degrees, up being positive, and the
  // distance as a share of the radius.
  function polar({ clientX, clientY }) {
    const box = disc.getBoundingClientRect();
    const x = clientX - box.left - box.width / 2;
    const y = box.top + box.height / 2 - clientY;
    return { angle: (Math.atan2(y, x) * 180) / Math.PI, distance: (Math.hypot(x, y) * 2) / box.width };
  }

  function scrub(event) {
    scrubbing = clamp((ARC - polar(event).angle) / (ARC * 2));
    drawPlace();
  }

  band.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 || !track?.durationMs) return;
    band.setPointerCapture(event.pointerId);
    scrub(event);
  });
  band.addEventListener("pointermove", (event) => scrubbing !== null && scrub(event));
  band.addEventListener("pointerup", () => {
    if (scrubbing === null) return;
    const share = scrubbing;
    scrubbing = null;
    if (track) seek(share * track.durationMs);
  });
  band.addEventListener("pointercancel", () => {
    scrubbing = null;
    drawPlace();
  });
  rim.addEventListener("keydown", (event) => {
    const step = { ArrowLeft: -5000, ArrowRight: 5000 }[event.key];
    if (!step || !track) return;
    event.preventDefault();
    seek(track.positionMs + step);
  });

  let loudTimer = 0;
  function changeVolume(steps) {
    volume.value = String(clamp(Number(volume.value) + steps * 0.05));
    volume.dispatchEvent(new Event("input", { bubbles: true })); // dock.js sets it and saves it.
    fill(loud, Number(volume.value));
    root.classList.add("vo-sounding");
    clearTimeout(loudTimer);
    loudTimer = setTimeout(() => root.classList.remove("vo-sounding"), 900);
  }
  disc.addEventListener("keydown", (event) => {
    const step = { ArrowUp: 1, ArrowDown: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    changeVolume(step);
  });

  // ---- Songs ----

  const fan = element("div", { className: "vo-fan" });
  fan.setAttribute("role", "group");
  fan.setAttribute("aria-label", "Now playing and next");

  async function play(row) {
    if (row.p === 0) return toggle();
    const list = window.vdQueue?.songs ?? [];
    const { index } = row;
    if (!list[index]) return;
    try {
      await invoke("youtube_play", { queue: list, index });
    } catch (error) {
      console.warn("youtube_play failed:", error);
      return;
    }
    pending = { index, until: performance.now() + PENDING_MS };
    window.vdQueue = { ...window.vdQueue, songs: list, index };
    window.dispatchEvent(new CustomEvent("vinyldock:queue"));
  }

  // Stands a row in its place on the wheel. Both turns are always there, so a
  // change of place runs round the disc instead of straight across.
  function place(row, p, opacity = OPACITIES[p] ?? 0) {
    const slot = 30 - 18 * p;
    const tilt = TILTS[p] ?? Math.round(slot * 0.62);
    row.p = p;
    row.node.style.transform = `rotate(${-slot}deg) translateX(var(--reach)) rotate(${slot - tilt}deg)`;
    row.node.style.opacity = String(opacity);
    row.node.style.setProperty("--end", p < 4 ? "1" : p === 4 ? "0.4" : "0");
    row.node.classList.toggle("vo-now", p === 0);
    row.node.classList.toggle("vo-ghost", p >= ROWS - 1);
  }

  function makeRow(song) {
    const picture = element("span", { className: "vo-cover" });
    const text = element("span", { className: "vo-text" },
      element("span", { className: "vo-label", textContent: "Now playing" }),
      element("span", { className: "vo-title", textContent: song.title ?? "" }),
      element("span", { className: "vo-artist", textContent: song.artist ?? "" }));
    const node = element("button", { type: "button", className: "vo-row" }, picture, text);
    const row = { node, song, index: -1, p: 0 };
    const url = coverOf(song);
    if (url) picture.append(element("img", { src: url, alt: "", draggable: false }));
    node.addEventListener("click", () => play(row));
    return row;
  }

  function nameRow(row) {
    const ghost = row.p >= ROWS - 1;
    const name = [row.song.title, row.song.artist].filter(Boolean).join(", ");
    row.node.setAttribute("aria-label", row.p === 0 ? `Now playing: ${name}` : `Play ${name}`);
    row.node.title = row.p === 0 ? "Play or pause" : name;
    row.node.tabIndex = ghost ? -1 : 0;
    row.node.setAttribute("aria-hidden", String(ghost));
    if (row.p === 0) row.node.setAttribute("aria-current", "true");
    else row.node.removeAttribute("aria-current");
  }

  function dismiss(row, ms) {
    row.node.classList.add("vo-gone");
    row.node.tabIndex = -1;
    row.node.setAttribute("aria-hidden", "true");
    setTimeout(() => row.node.remove(), ms);
  }

  // How many places the wheel has to turn, or null if these are other songs.
  function turnTo(next) {
    if (!next.length || !rows.length) return null;
    for (const turn of [0, 1, -1, 2, -2, 3, -3]) {
      const [before, after] = turn >= 0 ? [rows[turn], next[0]] : [rows[0], next[-turn]];
      if (before && after && sameSong(before.song, after.song)) return turn;
    }
    return null;
  }

  let drawn = "";
  function drawRows() {
    if (!shown) return;
    const next = wanted();
    const key = JSON.stringify(next.map(({ song, index }) => [song.title, song.artist, index, coverOf(song)]));
    if (key === drawn) return;
    drawn = key;
    const turn = turnTo(next);
    const old = rows;
    const kept = new Set();
    rows = next.map(({ song, index }, p) => {
      const same = turn === null ? null : old[p + turn];
      const row = same && sameSong(same.song, song) && coverOf(same.song) === coverOf(song) ? same : makeRow(song);
      row.index = index;
      if (row === same) kept.add(row);
      else if (turn) place(row, clamp(p + turn, -1, ROWS), 0);
      else place(row, p + 1, 0);
      return row;
    });
    // In reading order, without moving the ones already there, which may have focus.
    let after = null;
    for (const row of [...rows].reverse()) {
      if (!kept.has(row)) fan.insertBefore(row.node, after);
      after = row.node;
    }
    fan.offsetWidth; // Settle the new rows where they start from.
    for (const row of old) {
      if (kept.has(row)) continue;
      row.node.style.setProperty("--wait", "0ms");
      if (turn) place(row, clamp(row.p - turn, -1, ROWS), 0);
      else row.node.style.opacity = "0";
      dismiss(row, 700);
    }
    rows.forEach((row, p) => {
      row.node.style.setProperty("--wait", `${turn === null ? 120 + p * 40 : p * 25}ms`);
      place(row, p);
      nameRow(row);
    });
    drawOwnCover();
  }

  // ---- Buttons ----

  function control(name, text, onClick) {
    const node = element("button", { type: "button", className: "vo-button" }, icon(name));
    label(node, text);
    node.addEventListener("click", onClick);
    return node;
  }

  const repeat = control("repeat", "Repeat", () => press("vdk-repeat"));
  function markRepeat() {
    const mode = $("vdk-repeat")?.dataset.mode ?? "off";
    repeat.dataset.mode = mode;
    repeat.setAttribute("aria-pressed", String(mode !== "off"));
    label(repeat, { off: "Repeat: off", all: "Repeat: all", one: "Repeat: this song" }[mode]);
    drawRows();
  }

  let light = LIGHTS.includes(Number(read(LIGHT_KEY))) ? Number(read(LIGHT_KEY)) : 1;
  const sun = control("sun", "Brightness", () => {
    light = LIGHTS[(LIGHTS.indexOf(light) + 1) % LIGHTS.length];
    save(LIGHT_KEY, String(light));
    markLight();
  });
  function markLight() {
    $("vd-scene")?.style.setProperty("--vo-light", String(light));
    label(sun, `Scene brightness: ${light * 100}%`);
  }

  let pinned = read(PIN_KEY) === "true";
  const pin = control("lock", "Keep the controls showing", () => {
    pinned = !pinned;
    save(PIN_KEY, String(pinned));
    markPin();
  });
  function markPin() {
    pin.setAttribute("aria-pressed", String(pinned));
    root.classList.toggle("vo-pinned", pinned);
  }

  const leave = control("cross", "Close lyrics", () => press("vdk-mic"));
  const controls = element("div", { className: "vo-controls" }, repeat, sun, pin, leave);
  controls.setAttribute("role", "group");
  controls.setAttribute("aria-label", "View");

  // ---- Size ----

  const grip = slider("vo-grip", "Player size", SMALLEST * 100, LARGEST * 100);
  grip.title = "Drag to resize, double-click to reset";
  grip.append(icon("grip"));
  let size = 1;

  function resize(next) {
    size = clamp(next, SMALLEST, LARGEST);
    root.style.setProperty("--size", size.toFixed(3));
    grip.setAttribute("aria-valuenow", String(Math.round(size * 100)));
    grip.setAttribute("aria-valuetext", `${Math.round(size * 100)}%`);
  }
  const keep = () => save(SIZE_KEY, size.toFixed(3));

  let pull = null; // { size, reach }: as the drag began.
  const reach = ({ clientX, clientY }) => Math.hypot(clientX, window.innerHeight - clientY);
  grip.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    grip.setPointerCapture(event.pointerId);
    pull = { size, reach: reach(event) };
  });
  grip.addEventListener("pointermove", (event) => pull && resize((pull.size * reach(event)) / pull.reach));
  for (const name of ["pointerup", "pointercancel"]) {
    grip.addEventListener(name, () => {
      if (pull) keep();
      pull = null;
    });
  }
  grip.addEventListener("dblclick", () => {
    resize(1);
    keep();
  });
  grip.addEventListener("keydown", (event) => {
    const step = { ArrowLeft: -0.05, ArrowDown: -0.05, ArrowRight: 0.05, ArrowUp: 0.05 }[event.key];
    if (!step) return;
    event.preventDefault();
    resize(size + step);
    keep();
  });

  // ---- The widget ----

  const root = element("section", { id: "vo-player" }, element("div", { className: "vo-area" }), disc, rim, controls, fan, grip);
  root.setAttribute("aria-label", "Player");
  document.body.append(root);

  // The buttons show while the pointer or the keyboard is on the widget.
  let hideTimer = 0;
  let over = false;
  function reveal() {
    clearTimeout(hideTimer);
    root.classList.add("vo-active");
  }
  function conceal() {
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => {
      if (over || scrubbing !== null || pull || root.querySelector(":focus-visible") || !menu.hidden) return;
      root.classList.remove("vo-active");
    }, HIDE_MS);
  }
  root.addEventListener("pointerenter", () => {
    over = true;
    reveal();
  });
  root.addEventListener("pointerleave", () => {
    over = false;
    conceal();
  });
  root.addEventListener("focusin", ({ target }) => target.matches(":focus-visible") && reveal());
  root.addEventListener("focusout", conceal);

  // The wheel changes the volume over the disc and the song elsewhere.
  let rolled = 0;
  let lockedUntil = 0;
  root.addEventListener("wheel", (event) => {
    if (event.ctrlKey) return;
    event.preventDefault();
    const delta = event.deltaY * (event.deltaMode ? 33 : 1);
    if (rolled * delta < 0) rolled = 0;
    rolled += delta;
    if (Math.abs(rolled) < 50) return; // Touchpads send many small turns.
    const down = rolled > 0;
    rolled = 0;
    if (polar(event).distance <= 1.06) return changeVolume(down ? -1 : 1);
    if (performance.now() < lockedUntil) return;
    lockedUntil = performance.now() + 300;
    press(down ? "next" : "previous");
  }, { passive: false });

  // ---- Menu: the rest of the player bar ----

  const MENU = ["previous", "next", "vdk-heart", "vdk-shuffle", "vdk-mute", "vdk-queue", "vdk-full"];
  // A dialog, so that Escape closes it before the lyrics page (lyricspage.js).
  const menu = element("div", { id: "vo-menu", hidden: true });
  menu.setAttribute("role", "dialog");
  menu.setAttribute("aria-label", "Player actions");
  let opener = null;

  function closeMenu(refocus) {
    if (menu.hidden) return;
    menu.hidden = true;
    if (refocus) opener?.focus();
    conceal();
  }

  root.addEventListener("contextmenu", (event) => {
    event.preventDefault();
    opener = root.contains(document.activeElement) ? document.activeElement : disc;
    menu.replaceChildren(
      ...MENU.map($).filter((target) => target && !target.hidden).map((target) => {
        const item = element("button", {
          type: "button",
          textContent: target.title || target.getAttribute("aria-label"),
          disabled: target.disabled,
        });
        item.addEventListener("click", () => {
          closeMenu(true);
          target.click();
          if (target.id === "vdk-queue") document.querySelector("#vdk-queue-panel:not([hidden]) .vdk-close")?.focus();
        });
        return item;
      }),
    );
    menu.hidden = false;
    const { width, height } = menu.getBoundingClientRect();
    menu.style.left = `${clamp(event.clientX, 8, window.innerWidth - width - 8)}px`;
    menu.style.top = `${clamp(event.clientY, 8, window.innerHeight - height - 8)}px`;
    menu.querySelector("button:enabled")?.focus();
  });
  menu.addEventListener("contextmenu", (event) => event.preventDefault());
  menu.addEventListener("keydown", (event) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const items = [...menu.querySelectorAll("button:enabled")];
    items[(items.indexOf(document.activeElement) + step + items.length) % items.length]?.focus();
  });
  window.addEventListener("keydown", (event) => event.key === "Escape" && closeMenu(true));
  window.addEventListener("pointerdown", ({ target }) => menu.contains(target) || closeMenu(false));
  window.addEventListener("blur", () => closeMenu(false));
  document.body.append(menu);

  // ---- Following along ----

  function update() {
    root.classList.toggle("vo-playing", Boolean(track?.playing));
    root.classList.toggle("vo-empty", !track);
    disc.setAttribute("aria-disabled", String(!track));
    disc.setAttribute("aria-label", !track ? "Nothing playing" : track.playing ? "Pause" : "Play");
    if (!shown) return;
    drawPlace();
    drawRows();
    if (!track) mirrorCover();
  }

  window.addEventListener("vinyldock:track", ({ detail }) => {
    if (detail?.title) {
      clearTimeout(gapTimer);
      gapTimer = 0;
      const back = !track;
      if (!sameSong(track, detail)) scrubbing = null; // The drag was meant for the last song.
      track = detail;
      update();
      if (back) mirrorCover();
    } else if (track && !gapTimer) {
      gapTimer = setTimeout(() => {
        gapTimer = 0;
        track = null;
        scrubbing = null;
        update();
      }, GAP_MS);
    }
  });
  window.addEventListener("vinyldock:queue", drawRows);
  if ($("vdk-repeat")) new MutationObserver(markRepeat).observe($("vdk-repeat"), { attributeFilter: ["data-mode"] });

  // Only over the theme itself: not on the Classic page or in the library.
  function sync() {
    const { classList, dataset } = document.body;
    const on = dataset.theme === "orbit" && classList.contains("lp-over");
    if (on === shown) return;
    shown = on;
    if (!on) {
      // Hidden in the middle of a drag, it would never hear the end of it.
      scrubbing = null;
      pull = null;
      over = false;
      clearTimeout(hideTimer);
      root.classList.remove("vo-active");
      return closeMenu(false);
    }
    rows.forEach(({ node }) => node.remove());
    rows = [];
    drawn = "";
    update();
    mirrorCover();
  }
  new MutationObserver(sync).observe(document.body, { attributeFilter: ["class", "data-theme"] });

  const savedSize = Number(read(SIZE_KEY));
  resize(savedSize > 0 ? savedSize : 1);
  markRepeat();
  markLight();
  markPin();
  update();
  sync();
})();
