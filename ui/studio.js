// Studio drawer: local file player, equalizer, spatial and ambient controls.
// Talks to the Rust player; every command may be missing while it is being built.
(() => {
  const EQ_BANDS = ["31", "62", "125", "250", "500", "1k", "2k", "4k", "8k", "16k"];
  const EQ_PRESETS = [
    ["Flat", [0, 0, 0, 0, 0, 0, 0, 0, 0, 0]],
    ["Bass boost", [6, 5, 4, 2, 0, 0, 0, 0, 0, 0]],
    ["Treble boost", [0, 0, 0, 0, 0, 1, 2, 4, 5, 6]],
    ["Vocal", [-3, -2, -1, 1, 3, 4, 3, 2, 0, -1]],
    ["Rock", [5, 3, 1, -1, -2, -1, 1, 3, 4, 4]],
    ["Electronic", [5, 4, 1, 0, -2, 1, 0, 1, 4, 5]],
    ["Acoustic", [3, 3, 2, 1, 1, 1, 2, 3, 2, 1]],
    ["Loudness", [5, 3, 0, 0, -2, 0, -1, -3, 4, 2]],
  ];
  const SPATIAL = [
    ["Off", 0, 0],
    ["Front", 0.6, 0],
    ["8D orbit", 1, 0.15],
  ];
  const VOCALS = [
    ["off", "Normal"],
    ["reduce", "Reduce"],
    ["focus", "Focus"],
  ];
  const AMBIENT = [
    ["rain", "Rain"],
    ["brown", "Brown noise"],
    ["pink", "Pink noise"],
    ["crackle", "Vinyl crackle"],
    ["ocean", "Ocean"],
    ["wind", "Wind"],
    ["fire", "Fire"],
  ];
  const BAR_COUNT = 28;
  const UNAVAILABLE = "The local player is not available in this build yet.";

  const core = window.__TAURI__?.core;
  let eq = EQ_PRESETS[0][1].slice();
  let timer = 0;
  let generation = 0; // Bumped on close so a slow poll cannot restart the loop.
  let seeking = false;
  let playing = false;
  let queueKey = null;
  let statusMissing = false;

  // ---- Commands ----

  // Resolves to { ok, value }; failures are shown in the drawer instead of thrown.
  async function call(command, args) {
    try {
      if (!core) throw new Error("command not found");
      return { ok: true, value: await window.VinylPlayer(command, args) };
    } catch (error) {
      const text = String(error?.message ?? error);
      const missing = /command .*not (found|allowed)|command not found/i.test(text);
      say(missing ? UNAVAILABLE : `${command} failed: ${text}`);
      return { ok: false, missing };
    }
  }

  // Sliders fire faster than the backend answers: keep one request in flight per
  // setting and send only the newest value after it.
  const waiting = new Map();
  const busy = new Set();

  async function send(name, value, key = name) {
    waiting.set(key, { name, value });
    if (busy.has(key)) return;
    busy.add(key);
    while (waiting.has(key)) {
      const next = waiting.get(key);
      waiting.delete(key);
      await call("player_set", next);
    }
    busy.delete(key);
  }

  // ---- Building blocks ----

  function element(tag, props = {}, ...children) {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children);
    return node;
  }

  function button(label, onClick, className = "st-btn") {
    const node = element("button", { type: "button", className, textContent: label });
    node.addEventListener("click", onClick);
    return node;
  }

  function section(title, ...children) {
    return element("section", { className: "st-section" }, element("h2", { textContent: title }), ...children);
  }

  // A labelled range input. `show` turns the number into the text beside it.
  function slider(label, { min, max, step, value, show, onInput, className = "st-row" }) {
    const input = element("input", { type: "range", min, max, step });
    input.value = value;
    input.setAttribute("aria-label", label);
    const output = element("output");
    const set = (next) => {
      input.value = next;
      output.textContent = show(Number(input.value));
    };
    set(value);
    input.addEventListener("input", () => {
      set(input.value);
      onInput(Number(input.value));
    });
    const row = element("label", { className }, element("span", { textContent: label }), input, output);
    return { row, input, set };
  }

  // A row of buttons where one (or none) is pressed.
  function choices(labels, onPick) {
    const buttons = labels.map((label, index) =>
      button(label, () => {
        press(index);
        onPick(index);
      }));
    const press = (index) =>
      buttons.forEach((node, i) => node.setAttribute("aria-pressed", String(i === index)));
    return { row: element("div", { className: "st-chips" }, ...buttons), press };
  }

  const percent = (v) => `${Math.round(v * 100)}%`;
  const decibels = (v) => `${v > 0 ? "+" : ""}${v} dB`;
  const hertz = (v) => (v === 0 ? "Still" : `${v.toFixed(2)} Hz`);

  function clock(ms) {
    const seconds = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  }

  const fileName = (path) => String(path).split(/[\\/]/).pop();

  // ---- Player ----

  const notice = element("p", { className: "st-notice", hidden: true });
  notice.setAttribute("role", "status");

  function say(message) {
    notice.textContent = message;
    notice.hidden = !message;
  }

  const spectrum = element("canvas", { className: "st-spectrum", width: 560, height: 120 });
  spectrum.setAttribute("aria-hidden", "true");

  const trackTitle = element("p", { className: "st-track", textContent: "No file loaded" });
  const position = element("span", { textContent: "0:00" });
  const duration = element("span", { textContent: "0:00" });
  const seek = element("input", { type: "range", min: 0, max: 0, step: 500, value: 0, disabled: true });
  seek.setAttribute("aria-label", "Seek");
  seek.addEventListener("input", () => {
    seeking = true;
    position.textContent = clock(seek.value);
  });
  seek.addEventListener("change", async () => {
    await call("player_seek", { ms: Math.round(Number(seek.value)) });
    seeking = false;
  });
  seek.addEventListener("blur", () => (seeking = false));

  async function act(command, args) {
    const result = await call(command, args);
    if (result.ok) {
      say("");
      refresh();
    }
  }

  async function addFiles() {
    const picked = await call("pick_files");
    if (!picked.ok || !Array.isArray(picked.value) || picked.value.length === 0) return;
    await act("player_add", { paths: picked.value });
  }

  const toggle = button("Play", () => act(playing ? "player_pause" : "player_play"), "st-btn st-main");
  const transport = element(
    "div",
    { className: "st-transport" },
    button("Restart", () => act("player_seek", { ms: 0 })),
    toggle,
    button("Next", () => act("player_next")),
    button("Add files", addFiles)
  );

  const queue = element("ol", { className: "st-queue" });
  const emptyQueue = element("p", { className: "st-hint", textContent: "The queue is empty." });

  function renderQueue(paths, current) {
    const key = JSON.stringify([paths, current]);
    if (key === queueKey) return;
    queueKey = key;
    queue.replaceChildren(...paths.map((path) => {
      const name = fileName(path);
      const item = element("li", { textContent: name, title: String(path) });
      // The status has no queue index, so the current file is matched by name.
      const stem = name.replace(/\.[^.]+$/, "");
      item.classList.toggle("st-current", Boolean(current) && (name === current || stem === current));
      return item;
    }));
    emptyQueue.hidden = paths.length > 0;
  }

  function drawSpectrum(bands) {
    const ctx = spectrum.getContext("2d");
    const { width, height } = spectrum;
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = getComputedStyle(document.body).getPropertyValue("--accent").trim() || "#ff7a59";
    const slot = width / BAR_COUNT;
    for (let i = 0; i < BAR_COUNT; i++) {
      const level = Math.min(1, Math.max(0, Number(bands?.[i]) || 0));
      const bar = Math.max(3, level * height);
      ctx.fillRect(i * slot + 3, height - bar, slot - 6, bar);
    }
  }

  function render(status) {
    playing = Boolean(status?.playing);
    const paths = Array.isArray(status?.queue) ? status.queue : [];
    trackTitle.textContent = status?.title || "No file loaded";
    toggle.textContent = playing ? "Pause" : "Play";
    const total = Number(status?.durationMs) || 0;
    seek.disabled = total <= 0;
    seek.max = total;
    duration.textContent = clock(total);
    if (!seeking) {
      seek.value = Number(status?.positionMs) || 0;
      position.textContent = clock(status?.positionMs);
    }
    renderQueue(paths, status?.title);
    drawSpectrum(playing ? status.bands : null);
  }

  // Polls only while the drawer is open, one request at a time.
  async function refresh() {
    clearTimeout(timer);
    const mine = ++generation;
    const result = await call("player_status");
    if (mine !== generation || drawer.hidden) return;
    if (result.ok) {
      if (statusMissing) say("");
      statusMissing = false;
      render(result.value);
    } else {
      statusMissing = result.missing;
      render(null);
    }
    timer = setTimeout(refresh, !result.ok ? 3000 : playing ? 80 : 500);
  }

  // ---- Sound ----

  const preamp = slider("Preamp", {
    min: -12, max: 12, step: 1, value: 0, show: decibels,
    onInput: (v) => send("preamp", v),
  });
  const eqSliders = EQ_BANDS.map((label, i) =>
    slider(label, {
      min: -12, max: 12, step: 1, value: 0, show: (v) => (v > 0 ? `+${v}` : `${v}`), className: "st-band",
      onInput: (v) => {
        eq[i] = v;
        presets.press(-1);
        send("eq", eq.slice());
      },
    }));
  const presets = choices(EQ_PRESETS.map(([name]) => name), (index) => {
    eq = EQ_PRESETS[index][1].slice();
    eqSliders.forEach((band, i) => band.set(eq[i]));
    send("eq", eq.slice());
  });
  presets.press(0);

  const spatialMix = slider("Spatial mix", {
    min: 0, max: 1, step: 0.05, value: 0, show: percent,
    onInput: (v) => {
      spatialModes.press(-1);
      send("spatialMix", v);
    },
  });
  const orbit = slider("Orbit", {
    min: -1, max: 1, step: 0.05, value: 0, show: hertz,
    onInput: (v) => {
      spatialModes.press(-1);
      send("orbitHz", v);
    },
  });
  const spatialModes = choices(SPATIAL.map(([name]) => name), (index) => {
    const [, mix, hz] = SPATIAL[index];
    spatialMix.set(mix);
    orbit.set(hz);
    send("spatialMix", mix);
    send("orbitHz", hz);
  });
  spatialModes.press(0);

  const crossfeed = element("input", { type: "checkbox" });
  crossfeed.addEventListener("change", () => send("crossfeed", crossfeed.checked));

  const speed = slider("Speed", {
    min: 0.5, max: 1.5, step: 0.05, value: 1, show: (v) => `${v.toFixed(2)}x`,
    onInput: (v) => send("speed", v),
  });
  const vocals = choices(VOCALS.map(([, name]) => name), (index) => send("vocal", VOCALS[index][0]));
  vocals.press(0);
  const reverb = slider("Reverb", {
    min: 0, max: 1, step: 0.05, value: 0, show: percent,
    onInput: (v) => send("reverbMix", v),
  });
  const ambient = AMBIENT.map(([sound, label]) =>
    slider(label, {
      min: 0, max: 1, step: 0.05, value: 0, show: percent,
      onInput: (level) => send("ambient", { sound, level }, `ambient:${sound}`),
    }).row);

  // ---- Drawer ----

  const open = element("button", { id: "st-open", type: "button", textContent: "Studio" });
  const close = button("Close", () => showDrawer(false));
  const drawer = element(
    "aside",
    { id: "st-drawer", hidden: true },
    element("header", { className: "st-head" }, element("h2", { textContent: "Studio" }), close),
    notice,
    section("Local player", spectrum, trackTitle,
      element("div", { className: "st-seek" }, position, seek, duration),
      transport, queue, emptyQueue),
    section("Equalizer", presets.row,
      element("div", { className: "st-eq" }, ...eqSliders.map((band) => band.row)), preamp.row),
    section("Space", spatialModes.row, spatialMix.row, orbit.row,
      element("label", { className: "st-check" }, crossfeed, "Headphone crossfeed")),
    section("Voice and tone", speed.row, vocals.row, reverb.row),
    section("Ambient mixer", ...ambient)
  );
  drawer.setAttribute("role", "dialog");
  drawer.setAttribute("aria-label", "Studio");
  open.setAttribute("aria-expanded", "false");
  document.body.classList.add("st-on"); // Makes room for the button under the player.
  document.body.append(open, drawer);

  function showDrawer(show) {
    drawer.hidden = !show;
    open.setAttribute("aria-expanded", String(show));
    open.hidden = show;
    if (show) {
      close.focus();
      refresh();
    } else {
      generation += 1;
      clearTimeout(timer);
      open.focus();
    }
  }

  open.addEventListener("click", () => showDrawer(true));
  window.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !drawer.hidden) showDrawer(false);
  });
})();
