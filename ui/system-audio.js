// Studio section for effects on other apps: they play into a virtual audio cable,
// Rust processes the sound and plays it on a real device. Load after studio.js.
(() => {
  const drawer = document.getElementById("st-drawer");
  const invoke = window.__TAURI__?.core?.invoke;
  if (!drawer) return;

  const STORE = "vinyldock.systemAudio";
  const BANDS = ["31", "62", "125", "250", "500", "1k", "2k", "4k", "8k", "16k"];
  const PRESETS = [
    ["Flat", [0, 0, 0, 0, 0, 0, 0, 0, 0, 0]],
    ["Bass boost", [6, 5, 4, 2, 0, 0, 0, 0, 0, 0]],
    ["Treble boost", [0, 0, 0, 0, 0, 1, 2, 4, 5, 6]],
    ["Vocal", [-3, -2, -1, 1, 3, 4, 3, 2, 0, -1]],
    ["Loudness", [5, 3, 0, 0, -2, 0, -1, -3, 4, 2]],
  ];
  const VOCALS = [["off", "Normal"], ["reduce", "Reduce"], ["focus", "Focus"]];
  const BAR_COUNT = 28;

  const defaults = () => ({
    enabled: true,
    volume: 1,
    eq: { gains: Array(10).fill(0), preamp: 0 },
    vocal: { mode: "off", amount: 1 },
    spatial: { enabled: false, azimuth: 0, elevation: 0, orbit: 0.1, mix: 1 },
    crossfeed: { enabled: false, cutoff: 700, level: -6 },
    reverb: { enabled: false, room: 0.4, damping: 0.5, mix: 0.2 },
    compressor: false,
  });

  // Takes from `saved` only what has the same shape as `base`; the rest stays.
  function merge(base, saved) {
    if (Array.isArray(base)) {
      return base.map((value, i) => merge(value, saved?.[i]));
    }
    if (base && typeof base === "object") {
      return Object.fromEntries(Object.entries(base).map(([key, value]) => [key, merge(value, saved?.[key])]));
    }
    if (typeof saved !== typeof base || (typeof saved === "number" && !Number.isFinite(saved))) return base;
    return saved;
  }

  function parse(saved) {
    const next = merge(defaults(), saved);
    if (!VOCALS.some(([mode]) => mode === next.vocal.mode)) next.vocal.mode = "off";
    return next;
  }

  // ---- Saved settings, one set per output device ----

  let store = { output: null, profiles: {} };
  try {
    const saved = JSON.parse(localStorage.getItem(STORE));
    if (saved?.profiles) store = saved;
  } catch {
    // Unreadable or blocked storage: start fresh.
  }

  function persist() {
    try {
      localStorage.setItem(STORE, JSON.stringify(store));
    } catch {
      // Settings still apply until the app closes.
    }
  }

  // ---- State ----

  let settings = defaults();
  let bound = null; // Output ID that `settings` belongs to.
  let devices = null;
  let status = null;
  let failure = ""; // Last command failure.
  let working = false; // Start or stop in progress.
  let listing = false;
  let timer = 0;
  let generation = 0;
  let statusDue = 0;

  const running = () => Boolean(status) && status.state !== "stopped";
  const visible = () => !drawer.hidden && !document.hidden;

  async function call(command, args) {
    if (!invoke) throw new Error("this only works inside vinyldock");
    return invoke(command, args);
  }

  function fail(error) {
    failure = String(error?.message ?? error);
    renderStatus();
  }

  // ---- Sending settings ----

  // One request in flight; whatever changed meanwhile goes in the next one.
  let dirty = false;
  let sending = null;

  function push() {
    dirty = true;
    sending ??= (async () => {
      try {
        while (dirty) {
          dirty = false;
          await call("system_audio_set", { settings });
        }
      } catch (error) {
        dirty = false;
        fail(error);
      } finally {
        sending = null;
      }
    })();
    return sending;
  }

  function changed() {
    if (bound) {
      store.profiles[bound] = settings;
      persist();
    }
    push();
  }

  // Loads the settings of an output device and puts them into use.
  function bind(id) {
    if (!id || id === bound) return sending;
    bound = id;
    const saved = store.profiles[id];
    // A route that is already running keeps its settings if none were saved.
    const current = running() && status.output?.id === id ? status.settings : null;
    settings = parse(saved ?? current);
    showSettings();
    return push();
  }

  // ---- Building blocks (styled by studio.css) ----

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

  const controls = []; // Each one redraws itself from `settings`.

  function slider(label, { min, max, step, show, get, set, className = "st-row" }) {
    const input = element("input", { type: "range", min, max, step });
    input.setAttribute("aria-label", `${label}, other apps`);
    const output = element("output");
    input.addEventListener("input", () => {
      set(Number(input.value));
      output.textContent = show(Number(input.value));
      changed();
    });
    controls.push(() => {
      input.value = get();
      output.textContent = show(get());
    });
    return element("label", { className }, element("span", { textContent: label }), input, output);
  }

  function checkbox(label, get, set) {
    const input = element("input", { type: "checkbox" });
    input.addEventListener("change", () => {
      set(input.checked);
      changed();
    });
    controls.push(() => (input.checked = get()));
    return element("label", { className: "st-check" }, input, label);
  }

  function choices(labels, pressed, pick) {
    const buttons = labels.map((label, index) =>
      button(label, () => {
        pick(index);
        showSettings();
        changed();
      }));
    controls.push(() => buttons.forEach((node, i) => node.setAttribute("aria-pressed", String(pressed(i)))));
    return element("div", { className: "st-chips" }, ...buttons);
  }

  function showSettings() {
    controls.forEach((draw) => draw());
  }

  const percent = (v) => `${Math.round(v * 100)}%`;
  const decibels = (v) => `${v > 0 ? "+" : ""}${v} dB`;
  const degrees = (v) => `${Math.round(v)}°`;
  const turns = (v) => (v === 0 ? "Still" : `${v.toFixed(2)} Hz`);

  // A slider for settings[group][key].
  const field = (label, group, key, min, max, step, show) =>
    slider(label, {
      min, max, step, show,
      get: () => settings[group][key],
      set: (v) => (settings[group][key] = v),
    });
  const toggle = (label, group) =>
    checkbox(label, () => settings[group].enabled, (v) => (settings[group].enabled = v));

  // ---- Route controls ----

  const outputs = element("select", { className: "sa-select", id: "sa-output" });
  outputs.addEventListener("change", () => {
    store.output = outputs.value;
    persist();
    if (!running()) bind(outputs.value);
    renderStatus();
  });

  const startButton = button("Start", start, "st-btn st-main");
  const stopButton = button("Stop", stop);
  const refreshButton = button("Refresh devices", () => {
    failure = "";
    listDevices();
  });

  const statusLine = element("p", { className: "sa-status" });
  statusLine.setAttribute("role", "status");
  const detail = element("p", { className: "st-hint sa-detail" });
  const notice = element("p", { className: "st-notice", hidden: true });
  notice.setAttribute("role", "alert");

  const steps = element(
    "div",
    { className: "sa-setup", hidden: true },
    element("p", { textContent: "No virtual audio cable was found. To set one up:" }),
    element("ol", {},
      element("li", { textContent: "Install VB-CABLE yourself from vb-audio.com/Cable, and restart Windows if it asks." }),
      element("li", { textContent: "In Windows Settings, System, Sound, Volume mixer, set the output of the app you want to change to CABLE Input." }),
      element("li", { textContent: "In Privacy & security, Microphone, let desktop apps use the microphone. Windows treats the cable as one." }),
      element("li", { textContent: "Press Refresh devices, choose your headphones or speakers, then Start." }))
  );

  const spectrum = element("canvas", { className: "st-spectrum", width: 560, height: 120 });
  spectrum.setAttribute("aria-hidden", "true");

  const editing = element("p", { className: "st-hint" });

  const effects = element(
    "details",
    { className: "sa-effects" },
    element("summary", { textContent: "Effects for other apps" }),
    editing,
    checkbox("Effects on (off leaves only volume and the limiter)",
      () => settings.enabled, (v) => (settings.enabled = v)),
    slider("Volume", {
      min: 0, max: 1, step: 0.01, show: percent,
      get: () => settings.volume, set: (v) => (settings.volume = v),
    }),
    element("h3", { textContent: "Equalizer" }),
    choices(PRESETS.map(([name]) => name),
      (i) => PRESETS[i][1].every((gain, band) => settings.eq.gains[band] === gain),
      (i) => (settings.eq.gains = PRESETS[i][1].slice())),
    element("div", { className: "st-eq" }, ...BANDS.map((label, i) =>
      slider(label, {
        min: -15, max: 15, step: 1, className: "st-band",
        show: (v) => (v > 0 ? `+${v}` : `${v}`),
        get: () => settings.eq.gains[i],
        set: (v) => {
          settings.eq.gains[i] = v;
          showSettings(); // Updates which preset is pressed.
        },
      }))),
    field("Preamp", "eq", "preamp", -24, 24, 1, decibels),
    element("h3", { textContent: "Voice" }),
    choices(VOCALS.map(([, name]) => name),
      (i) => settings.vocal.mode === VOCALS[i][0],
      (i) => (settings.vocal.mode = VOCALS[i][0])),
    field("Amount", "vocal", "amount", 0, 1, 0.05, percent),
    element("h3", { textContent: "Space" }),
    toggle("Spatial audio", "spatial"),
    field("Direction", "spatial", "azimuth", 0, 355, 5, degrees),
    field("Height", "spatial", "elevation", -90, 90, 5, degrees),
    field("Orbit", "spatial", "orbit", -2, 2, 0.05, turns),
    field("Mix", "spatial", "mix", 0, 1, 0.05, percent),
    toggle("Headphone crossfeed", "crossfeed"),
    field("Cutoff", "crossfeed", "cutoff", 200, 2000, 50, (v) => `${Math.round(v)} Hz`),
    field("Level", "crossfeed", "level", -24, -1, 1, decibels),
    element("h3", { textContent: "Reverb and dynamics" }),
    toggle("Reverb", "reverb"),
    field("Room", "reverb", "room", 0, 1, 0.05, percent),
    field("Damping", "reverb", "damping", 0, 1, 0.05, percent),
    field("Reverb mix", "reverb", "mix", 0, 1, 0.05, percent),
    checkbox("Compressor", () => settings.compressor, (v) => (settings.compressor = v)),
    element("div", { className: "st-chips" }, button("Reset effects", () => {
      settings = defaults();
      showSettings();
      changed();
    }))
  );

  const section = element(
    "section",
    { className: "st-section", id: "sa-section" },
    element("h2", { textContent: "Other apps" }),
    steps,
    element("label", { className: "sa-output", htmlFor: "sa-output" },
      element("span", { textContent: "Play on" }), outputs),
    element("div", { className: "st-chips" }, startButton, stopButton, refreshButton),
    statusLine,
    detail,
    notice,
    spectrum,
    effects
  );
  drawer.append(section);

  // ---- Devices and status ----

  async function listDevices() {
    if (listing) return;
    listing = true;
    try {
      devices = await call("system_audio_devices");
      renderDevices();
      if (!running() && !working) bind(outputs.value);
    } catch (error) {
      fail(error);
    } finally {
      listing = false;
      renderStatus();
    }
  }

  function renderDevices() {
    const real = (devices?.outputs ?? []).filter((device) => !device.isCable);
    const wanted = [outputs.value, running() ? status.output?.id : null, store.output]
      .find((id) => id && real.some((device) => device.id === id));
    // The device the user last chose wins over a fallback picked while it was gone.
    const saved = real.find((device) => device.id === store.output);
    const choice = saved?.id ?? wanted ?? (real.find((device) => device.isDefault) ?? real[0])?.id;
    outputs.replaceChildren(...real.map((device) =>
      element("option", {
        value: device.id,
        textContent: device.isDefault ? `${device.name} (Windows default)` : device.name,
      })));
    if (choice) outputs.value = choice;
  }

  function describeState() {
    if (working) return "Working...";
    if (!status) return "Checking...";
    if (status.state === "stopped") return "Stopped";
    const route = `${status.source?.name ?? "cable"} to ${status.output?.name ?? "output"}`;
    return status.state === "running" ? `Running: ${route}` : `Waiting for audio: ${route}`;
  }

  function describeDetail() {
    if (working || !running()) return "";
    if (status.state === "waiting") {
      return "Nothing is arriving. Set the app's output to CABLE Input in the Windows volume mixer and play something.";
    }
    const parts = [];
    if (status.latencyMs != null) parts.push(`${Math.round(status.latencyMs)} ms added delay`);
    if (status.sourceRate && status.outputRate) parts.push(`${status.sourceRate} to ${status.outputRate} Hz`);
    if (status.dropouts) parts.push(`${status.dropouts} interruptions`);
    return parts.join(", ");
  }

  // Only writes changes, so screen readers are not told the same thing each poll.
  function text(node, value) {
    if (node.textContent !== value) node.textContent = value;
    node.hidden = !value;
  }

  function renderStatus() {
    text(statusLine, describeState());
    text(detail, describeDetail());
    text(notice, failure || status?.error || "");
    const noCable = Boolean(devices) && !devices.cable;
    steps.hidden = !noCable;
    const switching = running() && outputs.value && outputs.value !== status.output?.id;
    startButton.textContent = switching ? "Switch output" : "Start";
    startButton.disabled = working || !devices?.cable || !outputs.value || (running() && !switching);
    stopButton.disabled = working || !running();
    refreshButton.disabled = working;
    outputs.disabled = working || outputs.options.length === 0;
    spectrum.hidden = !running();
    const name = devices?.outputs.find((device) => device.id === bound)?.name;
    text(editing, name ? `Saved for ${name}.` : "");
  }

  async function start() {
    const output = outputs.value;
    if (!output || working) return;
    working = true;
    failure = "";
    renderStatus();
    const before = { bound, settings };
    try {
      // The new route must begin with that device's settings.
      bind(output);
      await sending;
      status = await call("system_audio_start", { output });
      store.output = output;
      persist();
    } catch (error) {
      failure = String(error?.message ?? error);
      // A refused switch leaves the old route running: give it its settings back.
      if (running()) {
        ({ bound, settings } = before);
        showSettings();
        push();
      }
    }
    working = false;
    await refresh();
  }

  async function stop() {
    if (working) return;
    working = true;
    failure = "";
    renderStatus();
    try {
      await call("system_audio_stop");
      status = null;
    } catch (error) {
      failure = String(error?.message ?? error);
    }
    working = false;
    await refresh();
  }

  async function poll() {
    const was = running();
    const next = await call("system_audio_status");
    if (working) return;
    status = next;
    if (was && !running()) {
      // A device may have gone away.
      await listDevices();
    } else if (running() && !was && status.output?.id) {
      outputs.value = status.output.id;
    }
    bind(running() ? status.output?.id : outputs.value);
    renderStatus();
  }

  function drawSpectrum(levels) {
    const ctx = spectrum.getContext("2d");
    const { width, height } = spectrum;
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = getComputedStyle(document.body).getPropertyValue("--accent").trim() || "#ff7a59";
    const slot = width / BAR_COUNT;
    for (let i = 0; i < BAR_COUNT; i++) {
      const level = Math.min(1, Math.max(0, Number(levels?.[i]) || 0));
      const bar = Math.max(3, level * height);
      ctx.fillRect(i * slot + 3, height - bar, slot - 6, bar);
    }
  }

  // Polls only while the drawer is open: status once a second, spectrum faster.
  async function refresh() {
    clearTimeout(timer);
    const mine = ++generation;
    statusDue = 0;
    await tick(mine);
  }

  async function tick(mine) {
    if (mine !== generation || !visible()) return;
    let delay = 1000;
    try {
      if (Date.now() >= statusDue) {
        statusDue = Date.now() + 1000;
        await poll();
      }
      if (mine !== generation) return;
      if (running()) {
        drawSpectrum(await call("system_audio_spectrum"));
        delay = 80;
      }
    } catch (error) {
      fail(error);
      delay = 3000;
    }
    if (mine !== generation) return;
    timer = setTimeout(tick, delay, mine);
  }

  async function wake() {
    if (!visible()) {
      generation += 1;
      clearTimeout(timer);
      return;
    }
    // Status first, so a running route is known before settings are bound.
    try {
      status = await call("system_audio_status");
    } catch (error) {
      fail(error);
    }
    await listDevices();
    await refresh();
  }

  new MutationObserver(wake).observe(drawer, { attributes: true, attributeFilter: ["hidden"] });
  document.addEventListener("visibilitychange", wake);
  showSettings();
  renderStatus();
  wake();
})();
