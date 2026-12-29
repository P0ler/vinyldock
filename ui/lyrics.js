// Lyrics panel for the main window. Listens for "vinyldock:track" from main.js,
// asks Rust for lyrics and tells the pill window which line is being sung.
(() => {
  const { invoke } = window.__TAURI__.core;
  const { emit, listen } = window.__TAURI__.event;

  const TICK_MS = 200;
  const RESEND_MS = 1000; // A pill shown a moment ago fills within this time.
  const RETRY_MS = 15000;
  const SCROLL_PAUSE_MS = 4000;
  const JITTER_MS = 300;
  const DURATION_SLACK_MS = 3000;
  const ROMANIZE_KEY = "vinyldock:romanize";
  const OFFSET_KEY = "vinyldock:lyric-offsets";

  let track = null;
  let receivedAt = 0;
  let trackKey = "";
  let requestId = 0;
  let requestedDuration = 0;
  let retryAt = 0;
  let lines = [];
  let synced = false;
  let current = -1;
  let scrolledAt = -Infinity;
  let pillVisible = false;
  let sent = "";
  let sentAt = 0;

  function element(tag, className, text) {
    const node = document.createElement(tag);
    node.className = className;
    if (text) node.textContent = text;
    return node;
  }

  const section = element("section", "lyrics");
  section.setAttribute("aria-label", "Lyrics");
  const header = element("div", "lyrics-header");
  const heading = element("h2", "lyrics-heading", "Lyrics");
  const badge = element("span", "lyrics-badge");
  const pillButton = element("button", "lyrics-toggle", "Show pill");
  pillButton.type = "button";
  pillButton.setAttribute("aria-pressed", "false");
  const romanizeButton = element("button", "lyrics-toggle lyrics-romanize", "Romanize");
  romanizeButton.type = "button";
  romanizeButton.title = "Romanize lyrics";
  // After the pill button: the pill shortcut presses the first ".lyrics-toggle".
  header.append(heading, badge, pillButton, romanizeButton);
  const panel = element("div", "lyrics-panel");
  panel.tabIndex = 0;
  section.append(header, panel);
  document.querySelector("main").append(section);

  // Themes that look ahead need every timed line, not only the current one.
  function shareTimeline(timed) {
    window.dispatchEvent(new CustomEvent("vinyldock:lyrics", { detail: timed && { lines: timed } }));
  }

  // The panel, pill and themes all get the text as it should be read.
  const readable = (text) => window.VinylRomanize?.(text) ?? text;
  const label = (text) => text.trim() || (synced ? "♪" : " ");
  const timeline = () => (synced ? lines.map(({ timeMs, text, words }) => ({ timeMs, text, words })) : null);

  function showMessage(state, message) {
    shareTimeline(null);
    lines = [];
    synced = false;
    current = -1;
    section.dataset.state = state;
    badge.textContent = "";
    panel.replaceChildren(element("p", "lyrics-message", message));
    panel.scrollTop = 0;
  }

  // Some songs have words but no timings. They are spread over the song by
  // length, leaving a little before and after, so the themes have lines to draw.
  function estimate(plain, durationMs) {
    const weight = ({ text }) => (text.trim() ? text.trim().length + 12 : 8);
    const total = plain.reduce((sum, line) => sum + weight(line), 0);
    const start = Math.min(durationMs * 0.08, 15000);
    const span = durationMs * 0.95 - start;
    let before = 0;
    return plain.map((line) => {
      const timeMs = Math.round(start + (span * before) / total);
      before += weight(line);
      return { ...line, timeMs };
    });
  }

  function showLyrics(result) {
    const all = result?.lines ?? [];
    let timed = result?.synced ? all.filter((line) => line.timeMs != null) : [];
    const guessed = !timed.length && track?.durationMs > 0 && all.some((line) => line.text.trim());
    if (guessed) timed = estimate(all, track.durationMs);
    synced = timed.length > 0;
    const shown = synced ? timed.sort((a, b) => a.timeMs - b.timeMs) : all;
    if (!shown.some((line) => line.text.trim())) {
      showMessage("none", "No lyrics found for this song.");
      return;
    }
    current = -1;
    section.dataset.state = synced ? "synced" : "unsynced";
    badge.textContent = guessed ? "Estimated timing" : synced ? "" : "Not synced";
    const shift = offsets()[trackKey] ?? 0;
    lines = shown.map(({ timeMs, text: original, words: timed }) => {
      const text = readable(original);
      const at = timeMs == null ? timeMs : timeMs - shift;
      const words = timed?.map((w) => ({ timeMs: w.timeMs - shift, original: w.text, text: readable(w.text) }));
      return { timeMs: at, original, text, words, node: element("p", "lyrics-line", label(text)) };
    });
    panel.replaceChildren(...lines.map((line) => line.node));
    shareTimeline(timeline());
    panel.scrollTop = 0;
    scrolledAt = -Infinity;
    tick();
  }

  async function load() {
    const id = ++requestId;
    const { title, artist, album, durationMs } = track;
    requestedDuration = durationMs;
    retryAt = 0;
    showMessage("loading", "Looking for lyrics…");
    try {
      const result = await invoke("lyrics", { title, artist, album, durationMs });
      if (id === requestId) showLyrics(result);
    } catch (error) {
      if (id !== requestId) return;
      console.warn("lyrics failed:", error);
      retryAt = performance.now() + RETRY_MS;
      showMessage("error", "Could not load lyrics. Trying again shortly.");
    }
  }

  window.__TAURI__?.event.listen("web-player-playing", () => track && load());

  // How far into a word-timed line the singing is: the word being sung and the
  // share of the line's letters. Null when only the line is timed.
  window.VinylSung = (line, elapsed) => {
    const words = line?.words;
    if (!words?.length) return null;
    const at = line.startMs + elapsed;
    const index = Math.max(words.findLastIndex((word) => word.timeMs <= at), 0);
    const size = (word) => word.text.replace(/\s+/g, "").length;
    const total = words.reduce((sum, word) => sum + size(word), 0);
    const before = words.slice(0, index).reduce((sum, word) => sum + size(word), 0);
    const until = words[index + 1]?.timeMs ?? line.endMs;
    const length = Math.max(Math.min(until - words[index].timeMs, 600), 1);
    const part = Math.min(Math.max((at - words[index].timeMs) / length, 0), 1);
    return { index, share: (before + part * size(words[index])) / Math.max(total, 1) };
  };

  function position(now) {
    const live = track.positionMs + (track.playing ? now - receivedAt : 0);
    return track.durationMs > 0 ? Math.min(live, track.durationMs) : live;
  }

  function lineAt(ms) {
    let index = -1;
    while (index + 1 < lines.length && lines[index + 1].timeMs <= ms) index += 1;
    // Small timing corrections must not make the highlight flicker backwards.
    if (index === current - 1 && lines[current].timeMs - ms < JITTER_MS) return current;
    return index;
  }

  function scrollToCurrent(jump = false) {
    const node = lines[current]?.node;
    const top = node ? node.offsetTop - (panel.clientHeight - node.offsetHeight) / 2 : 0;
    const smooth = !jump && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    panel.scrollTo({ top, behavior: smooth ? "smooth" : "auto" });
  }

  function highlight(index) {
    lines[current]?.node.classList.remove("current");
    lines[current]?.node.removeAttribute("aria-current");
    current = index;
    lines[current]?.node.classList.add("current");
    lines[current]?.node.setAttribute("aria-current", "true");
    if (performance.now() - scrolledAt > SCROLL_PAUSE_MS) scrollToCurrent();
  }

  function sendLine(now) {
    const payload = {
      text: synced ? (lines[current]?.text.trim() ?? "") : "",
      title: track?.title ?? "",
      playing: Boolean(track?.playing),
    };
    const key = JSON.stringify(payload);
    if (key === sent && now - sentAt < RESEND_MS) return;
    sent = key;
    sentAt = now;
    emit("pill-line", payload).catch((error) => console.warn("pill-line failed:", error));
  }

  // Themes that draw the words themselves need the line and its timing.
  function shareLine(now) {
    const line = synced ? lines[current] : null;
    const detail = line && {
      text: line.text.trim(),
      words: line.words,
      nextText: lines[current + 1]?.text.trim() ?? "",
      startMs: line.timeMs,
      endMs: lines[current + 1]?.timeMs ?? line.timeMs + 4000,
      positionMs: position(now) + lead(),
      playing: Boolean(track?.playing),
    };
    window.dispatchEvent(new CustomEvent("vinyldock:line", { detail }));
  }

  // A theme whose words take a moment to arrive asks to be told early.
  const lead = () => window.VinylLead?.() ?? 0;
  let due = 0; // A tick set for the moment the next line starts.

  function tick() {
    const now = performance.now();
    clearTimeout(due);
    if (track && synced) {
      const index = lineAt(position(now) + lead());
      if (index !== current) highlight(index);
      // Waiting for the next regular tick would start the line late.
      const wait = (lines[index + 1]?.timeMs ?? Infinity) - position(now) - lead();
      if (track.playing && wait > 0 && wait < TICK_MS) due = setTimeout(tick, wait + 1);
    }
    sendLine(now);
    shareLine(now);
  }

  window.addEventListener("vinyldock:track", ({ detail }) => {
    track = detail?.title ? detail : null;
    receivedAt = performance.now();
    const key = track ? JSON.stringify([track.title, track.artist, track.album]) : "";
    if (key !== trackKey) {
      trackKey = key;
      if (track) {
        load();
      } else {
        requestId += 1; // Drop any answer still on its way.
        retryAt = 0;
        showMessage("idle", "Lyrics appear here when a song plays.");
      }
    } else if (track) {
      // Players can report the length late, or the previous song's at first.
      const changed =
        track.durationMs > 0 &&
        Math.abs(track.durationMs - requestedDuration) > DURATION_SLACK_MS;
      if (changed || (retryAt && receivedAt >= retryAt)) load();
    }
    tick();
  });

  // Leave the panel where the reader put it for a few seconds.
  for (const type of ["wheel", "pointerdown", "touchstart", "keydown"]) {
    panel.addEventListener(type, () => (scrolledAt = performance.now()), { passive: true });
  }

  // Themes and short windows hide the panel, and a hidden panel cannot scroll.
  let panelShown = false;
  new ResizeObserver(() => {
    const shown = panel.clientHeight > 0;
    if (shown && !panelShown && lines[current]) scrollToCurrent(true);
    panelShown = shown;
  }).observe(panel);

  // Per-song correction for lyrics that run early or late.
  function offsets() {
    try {
      return JSON.parse(localStorage.getItem(OFFSET_KEY)) ?? {};
    } catch {
      return {};
    }
  }

  const notice = element("p", "lyrics-notice");
  notice.setAttribute("role", "status");
  notice.hidden = true;
  document.body.append(notice);
  let noticeTimer = 0;

  // Positive values show the words sooner.
  function nudge(ms) {
    if (!synced) return;
    const saved = offsets();
    const total = (saved[trackKey] ?? 0) + ms;
    saved[trackKey] = total;
    try {
      localStorage.setItem(OFFSET_KEY, JSON.stringify(saved));
    } catch (error) {
      console.warn("lyrics offset not saved:", error);
    }
    for (const line of lines) {
      line.timeMs -= ms;
      for (const word of line.words ?? []) word.timeMs -= ms;
    }
    shareTimeline(timeline());
    notice.textContent = total ? `Lyrics ${Math.abs(total) / 1000}s ${total > 0 ? "earlier" : "later"}` : "Lyrics timing reset";
    notice.hidden = false;
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => (notice.hidden = true), 1500);
    tick();
  }

  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.altKey || event.metaKey) return;
    if (event.key === "]") nudge(250);
    else if (event.key === "[") nudge(-250);
  });

  function setRomanize(on) {
    if (window.VinylRomanize) window.VinylRomanize.enabled = on;
    romanizeButton.setAttribute("aria-pressed", String(on));
  }

  romanizeButton.addEventListener("click", () => {
    const on = romanizeButton.getAttribute("aria-pressed") !== "true";
    setRomanize(on);
    try {
      localStorage.setItem(ROMANIZE_KEY, on ? "1" : "0");
    } catch (error) {
      console.warn("romanize setting not saved:", error);
    }
    if (!lines.length) return;
    for (const line of lines) {
      line.text = readable(line.original);
      line.node.textContent = label(line.text);
      for (const word of line.words ?? []) word.text = readable(word.original);
    }
    shareTimeline(timeline());
    // Line heights may have changed.
    if (lines[current] && performance.now() - scrolledAt > SCROLL_PAUSE_MS) scrollToCurrent(true);
    tick();
  });

  let romanize = true;
  try {
    romanize = localStorage.getItem(ROMANIZE_KEY) !== "0";
  } catch (error) {
    console.warn("romanize setting not read:", error);
  }
  setRomanize(romanize);

  function markPill(visible) {
    pillVisible = visible;
    pillButton.textContent = visible ? "Hide pill" : "Show pill";
    pillButton.setAttribute("aria-pressed", String(visible));
  }

  // The pill can also be closed from its own window, for example with Alt+F4.
  listen("pill-hidden", () => markPill(false)).catch((error) => console.warn("pill-hidden listen failed:", error));

  pillButton.addEventListener("click", async () => {
    const visible = !pillVisible;
    pillButton.disabled = true;
    try {
      await invoke("set_pill", { visible });
      markPill(visible);
      sent = ""; // Send the line again straight away.
      tick();
    } catch (error) {
      console.warn("set_pill failed:", error);
    } finally {
      pillButton.disabled = false;
    }
  });

  showMessage("idle", "Lyrics appear here when a song plays.");
  setInterval(tick, TICK_MS);
})();
