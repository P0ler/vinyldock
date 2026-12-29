// The player bar, laid out like Spotify's: cover, song and heart on the left,
// transport over the song bar in the middle; lyrics, queue, volume and full
// screen on the right. Also the queue and settings panels. Load after
// themes.js, studio.js and share.js, which make the buttons Settings presses.
(() => {
  const { invoke } = window.__TAURI__.core;
  const VOLUME_KEY = "vinyldock:volume";
  const AUDIBLE_KEY = "vinyldock:volume-audible"; // Outlasts a restart while muted.
  const MODE_KEY = "vinyldock:mode";
  const REPEATS = ["off", "all", "one"];
  const REPEAT_LABELS = { off: "Enable repeat", all: "Enable repeat one", one: "Disable repeat" };
  const bar = document.querySelector("main");
  const $ = (id) => document.getElementById(id);

  const ICONS = {
    shuffle: "M10.8 2.2L13.5 4.7L10.8 7.2 M10.8 8.8L13.5 11.3L10.8 13.8 M1.5 11.3h2.2c3.6 0 4-6.6 7.6-6.6h2 M1.5 4.7h2.2c3.6 0 4 6.600 7.6 6.600h2",
    repeat: "M5 12H4.5a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3h7a3 3 0 0 1 3 3v2a3 3 0 0 1-3 3H8.500 M10.500 10L8.500 12l2 2",
    heart: "M8 13.8C3.500 10.600 1.500 8.300 1.500 5.700C1.500 3.800 3 2.400 4.700 2.400C6.100 2.400 7.300 3.200 8 4.400C8.700 3.200 9.900 2.400 11.300 2.400C13 2.400 14.500 3.800 14.500 5.700C14.500 8.300 12.500 10.600 8 13.8z",
    mic: "M5.5 4a2.5 2.5 0 0 1 5 0v3.500a2.5 2.5 0 0 1-5 0z M3 7.500a5 5 0 0 0 10 0 M8 12.500V15 M5.5 15h5",
    queue: "M1.5 2.500h13 M1.500 6.500h13 M1.500 10h5.500 M1.500 13.500h5.500 M10 9.300l4.500 2.700L10 14.700z",
    volume: "M1.500 5.800h2.500L8 2.500v11L4 10.200H1.500z M10.500 5.500a3.500 3.500 0 0 1 0 5 M12.500 3.500a6.300 6.300 0 0 1 0 9",
    low: "M1.500 5.800h2.500L8 2.500v11L4 10.200H1.500z M10.500 5.500a3.500 3.500 0 0 1 0 5",
    mute: "M1.500 5.800h2.500L8 2.500v11L4 10.200H1.500z M10.500 6l4 4 M14.500 6l-4 4",
    full: "M9.500 2h4.500v4.500 M14 2L9.500 6.500 M6.500 14H2V9.500 M2 14l4.500-4.500",
  };

  function element(tag, props = {}, ...children) {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children);
    return node;
  }

  function icon(name) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 16 16");
    svg.setAttribute("aria-hidden", "true");
    const path = document.createElementNS(svg.namespaceURI, "path");
    path.setAttribute("d", ICONS[name]);
    svg.append(path);
    return svg;
  }

  function label(button, text) {
    button.title = text;
    button.setAttribute("aria-label", text);
  }

  function iconButton(id, name, text, onClick) {
    const button = element("button", { id, type: "button", className: "vdk-icon" }, icon(name));
    label(button, text);
    button.addEventListener("click", onClick);
    return button;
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

  const call = (command, args) =>
    invoke(command, args).catch((error) => console.warn(`${command} failed:`, error));

  // ---- The queue the pages keep ----

  let track = null;
  const songs = () => window.vdQueue?.songs ?? [];

  // The player moves along the queue by itself, so prefer the song that is
  // actually playing over the index last chosen.
  function currentIndex() {
    const list = songs();
    const index = window.vdQueue?.index ?? -1;
    const same = (song) => song?.title === track?.title && song?.artist === track?.artist;
    if (!track || same(list[index])) return index;
    const found = list.findIndex(same);
    return found < 0 ? index : found;
  }

  // ---- Left ----

  const heart = iconButton("vdk-heart", "heart", "Add to Liked Songs", () => {
    const song = songs()[currentIndex()];
    if (!song) return;
    window.vdLibrary?.toggle(song);
    markHeart();
  });

  function markHeart() {
    const song = songs()[currentIndex()];
    heart.hidden = !song || !window.vdLibrary;
    const liked = !heart.hidden && Boolean(window.vdLibrary.isLiked(song.id));
    heart.setAttribute("aria-pressed", String(liked));
    label(heart, liked ? "Remove from Liked Songs" : "Add to Liked Songs");
  }

  const left = element("div", { className: "vdk-left" }, $("record"), bar.querySelector(".info"), heart);

  // ---- Centre ----

  const mode = { shuffle: false, repeat: "off" };
  try {
    const saved = JSON.parse(read(MODE_KEY));
    mode.shuffle = saved?.shuffle === true;
    if (REPEATS.includes(saved?.repeat)) mode.repeat = saved.repeat;
  } catch {
    // Damaged storage: keep the defaults.
  }

  const shuffle = iconButton("vdk-shuffle", "shuffle", "Enable shuffle", () => setMode({ shuffle: !mode.shuffle }));
  const repeat = iconButton("vdk-repeat", "repeat", "Enable repeat", () =>
    setMode({ repeat: REPEATS[(REPEATS.indexOf(mode.repeat) + 1) % REPEATS.length] }),
  );

  function markMode() {
    shuffle.setAttribute("aria-pressed", String(mode.shuffle));
    label(shuffle, mode.shuffle ? "Disable shuffle" : "Enable shuffle");
    repeat.setAttribute("aria-pressed", String(mode.repeat !== "off"));
    repeat.dataset.mode = mode.repeat;
    label(repeat, REPEAT_LABELS[mode.repeat]);
  }

  async function setMode(change) {
    const before = { ...mode };
    Object.assign(mode, change);
    markMode();
    try {
      await invoke("youtube_mode", { ...mode });
      save(MODE_KEY, JSON.stringify(mode));
    } catch (error) {
      console.warn("youtube_mode failed:", error);
      Object.assign(mode, before);
      markMode();
    }
  }

  markMode();
  if (mode.shuffle || mode.repeat !== "off") call("youtube_mode", { ...mode });

  const nav = bar.querySelector("nav");
  nav.prepend(shuffle);
  nav.append(repeat);
  const centre = element("div", { className: "vdk-centre" }, nav, bar.querySelector(".timeline"));

  // ---- Right ----

  const mic = iconButton("vdk-mic", "mic", "Lyrics", () => {
    const app = window.vdApp;
    if (!app) return $("lv-open")?.click();
    if (document.body.dataset.page !== "lyrics") app.go("lyrics");
    else if (app.back) app.back();
    else app.go("home");
  });
  const markMic = () => mic.setAttribute("aria-pressed", String(document.body.dataset.page === "lyrics"));

  const queueButton = iconButton("vdk-queue", "queue", "Queue", () => showQueue(queuePanel.hidden));

  const slider = element("input", { id: "vdk-volume", type: "range", min: "0", max: "1", step: "0.01" });
  slider.setAttribute("aria-label", "Volume");
  let audible = 1; // What unmuting goes back to.
  const mute = iconButton("vdk-mute", "volume", "Mute", () => setVolume(Number(slider.value) > 0 ? 0 : audible));

  function setVolume(volume) {
    slider.value = String(volume);
    slider.style.setProperty("--v", `${volume * 100}%`);
    if (volume > 0) save(AUDIBLE_KEY, String((audible = volume)));
    mute.replaceChildren(icon(volume === 0 ? "mute" : volume < 0.5 ? "low" : "volume"));
    label(mute, volume === 0 ? "Unmute" : "Mute");
    save(VOLUME_KEY, String(volume));
    // Hearing is not linear: cubed, the slider sounds even, and halfway is quiet.
    call("app_volume", { volume: volume ** 3 });
  }

  slider.addEventListener("input", () => setVolume(Number(slider.value)));
  const last = Number(read(AUDIBLE_KEY));
  if (last > 0 && last <= 1) audible = last;
  const stored = read(VOLUME_KEY);
  const level = stored === null ? 1 : Number(stored);
  setVolume(level >= 0 && level <= 1 ? level : 1);

  const full = iconButton("vdk-full", "full", "Full screen", () => call("toggle_fullscreen", { exitOnly: false }));
  const right = element("div", { className: "vdk-right" }, mic, queueButton, mute, slider, full);

  bar.id = "vd-bar";
  bar.prepend(left, centre, right);

  // ---- Panels ----

  function panel(id, title) {
    const close = element("button", { type: "button", className: "vdk-close", textContent: "✕" });
    label(close, "Close");
    const body = element("div", { className: "vdk-body" });
    const node = element("aside", { id, className: "vdk-panel", hidden: true },
      element("header", {}, element("h2", { textContent: title }), close), body);
    node.setAttribute("role", "dialog");
    node.setAttribute("aria-label", title);
    node.setAttribute("contenteditable", "false");
    close.addEventListener("click", () => (node === queuePanel ? showQueue(false) : showSettings(false)));
    document.body.append(node);
    return [node, body];
  }

  const [queuePanel, queueBody] = panel("vdk-queue-panel", "Queue");
  const [settingsPanel, settingsBody] = panel("vdk-settings", "Settings");

  function songRow(song, index, current) {
    const text = element("span", { className: "vdk-text" },
      element("span", { className: "vdk-title", textContent: song.title ?? "" }),
      element("span", { className: "vdk-artist", textContent: song.artist ?? "" }));
    const row = element("button", { type: "button", className: "vdk-row" }, text);
    const cover = song.cover || song.thumbnail;
    if (typeof cover === "string") row.prepend(element("img", { src: cover, alt: "" }));
    if (current) row.setAttribute("aria-current", "true");
    row.addEventListener("click", async () => {
      const list = songs();
      try {
        await invoke("youtube_play", { queue: list, index });
      } catch (error) {
        console.warn("youtube_play failed:", error);
        return;
      }
      window.vdQueue = { ...window.vdQueue, songs: list, index };
      window.dispatchEvent(new CustomEvent("vinyldock:queue"));
    });
    return row;
  }

  function drawQueue() {
    if (queuePanel.hidden) return;
    const list = songs();
    const current = currentIndex();
    const nodes = [];
    const heading = (text) => element("h3", { textContent: text });
    if (list[current]) nodes.push(heading("Now playing"), songRow(list[current], current, true));
    const next = list.map((song, index) => (index > current ? songRow(song, index) : null)).filter(Boolean);
    if (next.length) nodes.push(heading("Next up"), ...next);
    if (!nodes.length) nodes.push(element("p", { textContent: "The queue is empty." }));
    queueBody.replaceChildren(...nodes);
  }

  function showQueue(show) {
    queuePanel.hidden = !show;
    queueButton.setAttribute("aria-pressed", String(show));
    queueButton.setAttribute("aria-expanded", String(show));
    if (show) {
      showSettings(false);
      drawQueue();
    }
  }
  showQueue(false);

  const SETTINGS = [
    ["Themes", "#vd-open"],
    ["Studio", "#st-open"],
    ["Share", "#vd-share-open"],
    ["Romanize lyrics", ".lyrics-romanize"],
  ];

  function drawSettings() {
    const rows = [];
    for (const [text, selector] of SETTINGS) {
      const target = document.querySelector(selector);
      if (!target) continue;
      const row = element("button", { type: "button", className: "vdk-row" },
        element("span", { className: "vdk-title", textContent: text }));
      row.disabled = target.disabled;
      const toggles = selector === ".lyrics-romanize";
      if (toggles) {
        const on = target.getAttribute("aria-pressed") === "true";
        row.setAttribute("aria-pressed", String(on));
        row.append(element("span", { className: "vdk-state", textContent: on ? "On" : "Off" }));
      }
      row.addEventListener("click", () => {
        if (toggles) {
          target.click();
          drawSettings();
          settingsBody.lastElementChild?.focus();
        } else {
          showSettings(false);
          target.click();
        }
      });
      rows.push(row);
    }
    settingsBody.replaceChildren(...rows);
  }

  let settingsClosedAt = -Infinity;
  function showSettings(show) {
    settingsPanel.hidden = !show;
    if (show) {
      showQueue(false);
      drawSettings();
    }
  }

  window.addEventListener("vinyldock:settings", () => {
    // The button that asks for Settings has just closed it: leave it closed.
    if (performance.now() - settingsClosedAt < 500) return void (settingsClosedAt = -Infinity);
    showSettings(settingsPanel.hidden);
  });

  // A click elsewhere puts a panel away. This listens to the press, so the click
  // that opens a panel cannot also close it.
  window.addEventListener("pointerdown", ({ target }) => {
    if (!queuePanel.hidden && !queuePanel.contains(target) && !queueButton.contains(target)) showQueue(false);
    if (!settingsPanel.hidden && !settingsPanel.contains(target)) {
      showSettings(false);
      settingsClosedAt = performance.now();
    }
  });
  // A click that did not ask for Settings again forgets that it was just closed.
  window.addEventListener("click", () => (settingsClosedAt = -Infinity));
  window.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    showQueue(false);
    showSettings(false);
  });

  // ---- Following along ----

  let songKey = null;
  window.addEventListener("vinyldock:track", ({ detail }) => {
    track = detail?.title ? detail : null;
    $("toggle").dataset.playing = String(Boolean(track?.playing));
    bar.classList.toggle("vdk-empty", !track);
    const key = track ? JSON.stringify([track.title, track.artist]) : "";
    if (key === songKey) return;
    songKey = key;
    markHeart();
    drawQueue();
  });
  window.addEventListener("vinyldock:queue", () => {
    markHeart();
    drawQueue();
  });
  window.addEventListener("vinyldock:library", markHeart);
  window.addEventListener("vinyldock:route", markMic);
  bar.classList.add("vdk-empty");
  markHeart();
  markMic();
})();
