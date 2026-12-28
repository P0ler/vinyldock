// YouTube Music: search and play songs inside vinyldock. Load after spotify.js,
// so this section is the last one in the theme panel. Result text comes from the
// internet, so it is only ever written with textContent.
(() => {
  const panel = document.getElementById("vd-panel");
  if (!panel) return;

  let results = [];
  let rows = []; // The row button for each result.
  let loading = null; // The song being fetched.
  let current = null; // The song last started.
  let searches = 0; // Only the latest search, and the latest play or stop,
  let plays = 0; // may change what is shown.

  const element = (tag, properties) => Object.assign(document.createElement(tag), properties);

  const heading = element("h2", { textContent: "YouTube Music" });
  const input = element("input", {
    id: "vd-youtube-query",
    type: "search",
    placeholder: "Search songs, then press Enter",
    autocomplete: "off",
    spellcheck: false,
  });
  input.setAttribute("aria-label", "Search YouTube Music");
  const list = element("ul", { id: "vd-youtube-results", hidden: true });
  const status = element("p", { id: "vd-youtube-status" });
  status.setAttribute("role", "status");
  const stop = element("button", { id: "vd-youtube-stop", type: "button", className: "vd-choice", textContent: "Stop", hidden: true });
  const section = element("section", {});
  section.append(heading, input, list, status, stop);
  panel.append(section);

  // Fails as a rejected promise when the app or the command is missing.
  async function invoke(command, args) {
    return window.__TAURI__.core.invoke(command, args);
  }

  function say(text) {
    if (status.textContent !== text) status.textContent = text;
  }

  function reason(error, fallback) {
    return typeof error === "string" && error ? error : fallback;
  }

  function time(seconds) {
    if (!(seconds > 0)) return "";
    const whole = Math.round(seconds);
    return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
  }

  function mark() {
    rows.forEach((row, index) => {
      const { id } = results[index];
      const state = id === loading?.id ? "loading" : id === current?.id ? "playing" : "";
      row.dataset.state = state;
      row.setAttribute("aria-busy", String(state === "loading"));
      if (state === "playing") row.setAttribute("aria-current", "true");
      else row.removeAttribute("aria-current");
      const note = { loading: "Loading…", playing: "Playing", "": time(results[index].duration) }[state];
      row.lastElementChild.textContent = note;
    });
  }

  function row(item, index) {
    const button = element("button", { type: "button", className: "vd-song" });
    const names = element("span", { className: "vd-song-names" });
    names.append(
      element("span", { className: "vd-song-title", textContent: item.title }),
      element("span", { className: "vd-song-artist", textContent: item.artist }),
    );
    button.append(names, element("span", { className: "vd-song-time" }));
    button.addEventListener("click", () => play(index));
    const entry = element("li", {});
    entry.append(button);
    rows.push(button);
    return entry;
  }

  async function search() {
    const query = input.value.trim();
    if (!query) return;
    const request = ++searches;
    say("Searching…");
    try {
      const found = await invoke("youtube_search", { query });
      if (request !== searches) return;
      results = found;
      rows = [];
      list.replaceChildren(...results.map(row));
      list.scrollTop = 0;
      list.hidden = results.length === 0;
      mark();
      say(results.length ? "" : "No songs found.");
    } catch (error) {
      if (request !== searches) return;
      console.warn("youtube search failed:", error);
      say(reason(error, "YouTube Music could not search."));
    }
  }

  async function play(index) {
    const item = results[index];
    if (loading?.id === item.id) return;
    const request = ++plays;
    loading = item;
    stop.hidden = false; // Also cancels a song that is still loading.
    say("");
    mark();
    try {
      await invoke("youtube_play", { queue: results, index });
      if (request !== plays) return;
      current = item;
    } catch (error) {
      if (request !== plays) return;
      console.warn("youtube play failed:", error);
      say(reason(error, "That song could not be played."));
    }
    loading = null;
    mark();
  }

  input.addEventListener("keydown", (event) => {
    // Typing must not reach the window's shortcuts. Escape still closes the panel.
    if (event.key !== "Escape") event.stopPropagation();
    if (event.key === "Enter" && !event.isComposing) {
      event.preventDefault();
      search();
    }
  });

  stop.addEventListener("click", async () => {
    const request = ++plays;
    loading = null;
    mark();
    say("");
    try {
      await invoke("youtube_stop");
      if (request !== plays) return;
      current = null;
      mark();
    } catch (error) {
      if (request !== plays) return;
      console.warn("youtube stop failed:", error);
      say(reason(error, "YouTube Music could not stop."));
    }
  });

  // The queue moves on by itself and with Next and Previous, so follow the song.
  window.addEventListener("vinyldock:track", ({ detail }) => {
    if (detail?.app !== "YouTube Music") return;
    if (current?.title === detail.title && current?.artist === detail.artist) return;
    const item = results.find((r) => r.title === detail.title && r.artist === detail.artist);
    if (!item) return;
    current = item;
    mark();
  });
})();
