// Library and search, full window: Spotify playlists, and songs from Spotify or
// YouTube Music. Load after themes.js, which makes the theme panel. Names come
// from the internet, so they are only written with textContent.
(() => {
  const POLL_MS = 1000;
  const APPS = { spotify: "vinyldock", youtube: "YouTube Music" }; // As the track event names them.
  const ICONS = {
    library: "M4 3v14 M9 3v14 M13 4l4 13",
    close: "M5 5l10 10 M15 5L5 15",
    search: "M9 3.5a5.5 5.5 0 1 0 0 11a5.5 5.5 0 1 0 0-11 M13 13l4 4",
  };

  let source = "spotify"; // Where the search box looks.
  let status = { state: "off" };
  let playlists = null; // Loaded once each time Spotify becomes ready.
  let libraryError = "";
  let page = null; // What the main pane shows.
  let now = null; // The last vinyldock:track.
  let loading = null; // The row button of the song being started.
  let timer = 0;
  let session = 0; // Replies from an earlier connection are dropped.
  let pages = 0; // Only the latest page, and the latest play,
  let plays = 0; // may change what is shown.
  let actions = 0; // Lets a click win over an older status reply.
  let busy = false; // A connect or disconnect is in flight.

  function element(tag, properties = {}, ...children) {
    const node = Object.assign(document.createElement(tag), properties);
    node.append(...children);
    return node;
  }

  function button(className, properties, ...children) {
    return element("button", { type: "button", className, ...properties }, ...children);
  }

  function icon(name) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 20 20");
    svg.setAttribute("aria-hidden", "true");
    const path = document.createElementNS(svg.namespaceURI, "path");
    path.setAttribute("d", ICONS[name]);
    svg.append(path);
    return svg;
  }

  // Fails as a rejected promise when the app or the command is missing.
  async function invoke(command, args) {
    return window.__TAURI__.core.invoke(command, args);
  }

  const reason = (error, fallback) => (typeof error === "string" && error ? error : fallback);

  function time(seconds) {
    if (!(seconds > 0)) return "";
    const whole = Math.round(seconds);
    return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
  }

  const songCount = (count) => (count === 1 ? "1 song" : `${count} songs`);
  const isLiked = (playlist) => playlist.uri.endsWith(":collection");

  // Each name keeps its own colour, for tiles and page headings.
  const hue = (text) => [...text].reduce((sum, c) => (sum * 31 + c.codePointAt(0)) % 360, 7);

  // A square picture, with a plain tile under it for songs that have none.
  function cover(url, liked = false) {
    const tile = element("span", { className: "br-cover", textContent: liked ? "♥" : "♪" });
    tile.setAttribute("aria-hidden", "true");
    if (liked) tile.classList.add("br-liked");
    if (url) {
      const image = element("img", { alt: "", loading: "lazy", decoding: "async" });
      image.addEventListener("error", () => image.remove());
      image.src = url;
      tile.append(image);
    }
    return tile;
  }

  // ---- The frame ----

  const open = button("", { id: "br-open", title: "Your Library and search" }, icon("library"));
  open.setAttribute("aria-label", "Your Library and search");
  open.setAttribute("aria-expanded", "false");

  const input = element("input", { id: "br-query", type: "search", autocomplete: "off", spellcheck: false });
  const pills = Object.entries({ spotify: "Spotify", youtube: "YouTube Music" }).map(([id, label]) => {
    const pill = button("br-pill", { textContent: label });
    pill.addEventListener("click", () => choose(id));
    return [id, pill];
  });
  const close = button("br-close", { title: "Close" }, icon("close"));
  close.setAttribute("aria-label", "Close");

  const drag = element("div", { className: "br-drag" });
  drag.setAttribute("data-tauri-drag-region", "");
  const top = element("header", { className: "br-top" },
    element("label", { className: "br-search" }, icon("search"), input),
    element("div", { className: "br-pills" }, ...pills.map(([, pill]) => pill)),
    close);

  const library = element("ul", { className: "br-library" });
  const sideNote = element("p", { className: "br-note" });
  const disconnect = button("br-link", { textContent: "Disconnect Spotify", hidden: true });
  const side = element("aside", { className: "br-pane br-side" },
    element("h2", { textContent: "Your Library" }), sideNote, library, disconnect);

  const main = element("div", { className: "br-pane br-main" });
  const announce = element("p", { className: "br-note br-announce" });
  announce.setAttribute("role", "status");

  const root = element("div", { id: "br", hidden: true }, drag, top, side, main, announce);
  root.setAttribute("role", "dialog");
  root.setAttribute("aria-label", "Library and search");
  // The app's shortcuts listen in the capture phase, so stopping the event here
  // is too late for them. They skip anything inside [contenteditable], whatever
  // its value, which keeps Space and the arrows with this view.
  root.setAttribute("contenteditable", "false");
  document.body.append(open, root);

  // ---- Pages ----

  // A page is { kind: "playlist" | "search", ... }; null is the start page.
  function show(next) {
    page = next;
    pages += 1;
    loading = null;
    announce.textContent = "";
    main.scrollTop = 0;
    render();
    markLibrary();
  }

  function message(text, action, label) {
    const box = element("div", { className: "br-message" }, element("p", { textContent: text }));
    if (action) {
      const again = button("br-primary", { textContent: label });
      again.addEventListener("click", action);
      box.append(again);
    }
    return box;
  }

  const needsSpotify = () => status.state !== "ready" && (page ? page.source : source) === "spotify";

  function connectBox() {
    const connecting = status.state === "connecting";
    const text = {
      connecting: status.message || "Connecting…",
      error: status.message || "Spotify could not connect.",
    }[status.state] ?? "Your playlists and Spotify search need Spotify Premium.";
    return message(text, () => connect(!connecting), connecting ? "Cancel" : "Connect Spotify");
  }

  function render() {
    if (needsSpotify()) return main.replaceChildren(connectBox());
    if (!page) {
      const text = source === "youtube" ? "Search YouTube Music for a song, then press Enter."
        : "Pick a playlist, or search for a song and press Enter.";
      return main.replaceChildren(message(text));
    }

    const songs = page.songs;
    const head = element("div", { className: "br-head" });
    if (page.kind === "playlist") {
      const count = songs ? songCount(songs.length) : page.count > 0 ? songCount(page.count) : "";
      head.append(cover(page.cover, page.liked),
        element("div", { className: "br-heading" },
          element("p", { textContent: "Playlist" }),
          element("h1", { textContent: page.name }),
          element("p", { className: "br-meta", textContent: count })));
    } else {
      head.classList.add("br-plain");
      head.append(element("div", { className: "br-heading" },
        element("p", { textContent: page.source === "youtube" ? "YouTube Music" : "Spotify" }),
        element("h1", { textContent: `Results for “${page.query}”` })));
    }
    head.style.setProperty("--hue", page.liked ? 250 : hue(page.name ?? page.query));
    const parts = [head];

    if (page.error) parts.push(message(page.error, () => load(page), "Try again"));
    else if (!songs) parts.push(message(page.kind === "search" ? "Searching…" : "Loading songs…"));
    else if (!songs.length) parts.push(message("No songs found."));
    else {
      const first = button("br-play", { title: "Play" });
      first.setAttribute("aria-label", "Play");
      first.addEventListener("click", () => play(0));
      parts.push(element("div", { className: "br-actions" }, first), table(songs));
    }
    main.replaceChildren(...parts);
    markSongs();
  }

  function table(songs) {
    const albums = page.source === "spotify";
    const columns = element("div", { className: "br-columns" },
      element("span", { textContent: "#" }), element("span", { textContent: "Title" }),
      element("span", { className: "br-album", textContent: albums ? "Album" : "" }),
      element("span", { textContent: "Time" }));
    const list = element("ol", { className: "br-songs" }, ...songs.map((song, index) => {
      const art = page.source === "youtube"
        ? `https://i.ytimg.com/vi/${encodeURIComponent(song.id)}/mqdefault.jpg` : song.cover;
      const row = button("br-row", {},
        element("span", { className: "br-number" }, element("span", { textContent: String(index + 1) })),
        element("span", { className: "br-song" }, cover(art),
          element("span", { className: "br-names" },
            element("span", { className: "br-title", textContent: song.title }),
            element("span", { className: "br-artist", textContent: song.artist }))),
        element("span", { className: "br-album", textContent: albums ? song.album ?? "" : "" }),
        element("span", { className: "br-time", textContent: time(song.duration) }));
      row.addEventListener("click", () => play(index));
      return element("li", {}, row);
    }));
    return element("div", { className: "br-table" }, columns, list);
  }

  function markSongs() {
    if (!page?.songs) return;
    main.querySelectorAll(".br-row").forEach((row, index) => {
      const song = page.songs[index];
      const playing = now?.app === APPS[page.source] && now.title === song.title && now.artist === song.artist;
      row.classList.toggle("br-playing", playing);
      row.classList.toggle("br-loading", row === loading);
      row.setAttribute("aria-busy", String(row === loading));
      if (playing) row.setAttribute("aria-current", "true");
      else row.removeAttribute("aria-current");
    });
  }

  // Fetches the songs of a playlist or search page.
  async function load(target) {
    target.songs = null;
    target.error = "";
    show(target);
    const request = pages;
    const connection = session;
    const [command, args] = target.kind === "playlist"
      ? ["spotify_tracks", { uri: target.uri }]
      : [`${target.source}_search`, { query: target.query }];
    try {
      const songs = await invoke(command, args);
      if (target.source === "spotify" && connection !== session) return;
      target.songs = songs;
    } catch (error) {
      console.warn(`${command} failed:`, error);
      target.error = reason(error, "The songs could not be loaded.");
    }
    if (request === pages) render();
  }

  function openPlaylist(playlist) {
    load({ ...playlist, kind: "playlist", source: "spotify", liked: isLiked(playlist) });
  }

  function search() {
    const query = input.value.trim();
    if (!query) return;
    const next = { kind: "search", source, query };
    if (source === "spotify" && status.state !== "ready") show(next);
    else load(next);
  }

  async function play(index) {
    const { songs, kind, uri } = page;
    const from = page.source;
    const row = main.querySelectorAll(".br-row")[index];
    if (row === loading) return;
    const request = ++plays;
    loading = row;
    announce.textContent = "";
    markSongs();
    try {
      if (from === "youtube") await invoke("youtube_play", { queue: songs, index });
      else {
        const context = kind === "playlist" ? uri : null;
        await invoke("spotify_play", { context, uris: songs.map((song) => song.uri), index });
      }
    } catch (error) {
      if (request !== plays) return;
      console.warn(`${from} play failed:`, error);
      announce.textContent = reason(error, "That song could not be played.");
    }
    if (request !== plays) return;
    loading = null;
    markSongs();
  }

  // ---- Library ----

  function renderLibrary() {
    const ready = status.state === "ready";
    disconnect.hidden = !ready;
    sideNote.textContent = !ready ? "Connect Spotify to see your playlists."
      : libraryError || (playlists ? "" : "Loading playlists…");
    const entries = (playlists ?? []).map((playlist) => {
      const detail = playlist.count > 0 ? `Playlist • ${songCount(playlist.count)}` : "Playlist";
      const item = button("br-item", { title: playlist.name },
        cover(playlist.cover, isLiked(playlist)),
        element("span", { className: "br-names" },
          element("span", { className: "br-title", textContent: playlist.name }),
          element("span", { className: "br-artist", textContent: detail })));
      item.dataset.uri = playlist.uri;
      item.addEventListener("click", () => openPlaylist(playlist));
      return element("li", {}, item);
    });
    findCovers();
    if (libraryError) {
      const again = button("br-link", { textContent: "Try again" });
      again.addEventListener("click", loadLibrary);
      entries.push(element("li", {}, again));
    }
    library.replaceChildren(...entries);
    markLibrary();
  }

  // Most playlists come without a picture; theirs is found one at a time and
  // put in place as it arrives.
  async function findCovers() {
    const connection = session;
    const list = playlists ?? [];
    for (const playlist of list) {
      if (playlist.cover || playlist.looked || isLiked(playlist)) continue;
      playlist.looked = true;
      let url = "";
      try {
        url = await invoke("spotify_cover", { uri: playlist.uri });
      } catch (error) {
        console.warn("spotify cover failed:", error);
      }
      if (connection !== session) return;
      if (!url) continue;
      playlist.cover = url;
      const item = [...library.querySelectorAll(".br-item")].find((it) => it.dataset.uri === playlist.uri);
      item?.querySelector(".br-cover").replaceWith(cover(url));
      if (page?.uri === playlist.uri) {
        page.cover = url;
        main.querySelector(".br-head .br-cover")?.replaceWith(cover(url));
      }
    }
  }

  function markLibrary() {
    for (const item of library.querySelectorAll(".br-item")) {
      if (item.dataset.uri === page?.uri) item.setAttribute("aria-current", "page");
      else item.removeAttribute("aria-current");
    }
  }

  async function loadLibrary() {
    const connection = session;
    libraryError = "";
    renderLibrary();
    try {
      const found = await invoke("spotify_playlists");
      if (connection !== session) return;
      playlists = found;
      renderLibrary();
      if (!page && source === "spotify" && playlists.length) openPlaylist(playlists[0]);
    } catch (error) {
      if (connection !== session) return;
      console.warn("spotify playlists failed:", error);
      libraryError = reason(error, "Spotify could not list your playlists.");
      renderLibrary();
    }
  }

  // ---- Spotify connection ----

  function update(next) {
    const state = ["off", "connecting", "ready", "error"].includes(next?.state) ? next.state : "off";
    if (state === status.state && next?.message === status.message) return;
    const was = status.state === "ready";
    status = { state, message: next?.message };
    if (was !== (state === "ready")) {
      session += 1;
      playlists = null;
      libraryError = "";
      if (state === "ready") {
        // A search typed before connecting runs now.
        if (page?.source === "spotify") load(page);
        else render();
        loadLibrary();
        return;
      }
      if (page?.source === "spotify") show(null);
    }
    renderLibrary();
    if (needsSpotify() || !page) render();
  }

  async function poll() {
    if (busy) return;
    const before = actions;
    try {
      const reply = await invoke("spotify_status");
      if (before === actions) update(reply);
    } catch (error) {
      // Keep what is shown; a click reports its own failure.
      console.debug("spotify status is unavailable:", error);
    }
  }

  async function connect(on) {
    if (busy) return;
    busy = true;
    actions += 1;
    try {
      await invoke(on ? "spotify_connect" : "spotify_disconnect");
      update({ state: on ? "connecting" : "off" });
    } catch (error) {
      console.warn("spotify command failed:", error);
      const fallback = on ? "Spotify could not connect." : "Spotify could not disconnect.";
      if (on) update({ state: "error", message: reason(error, fallback) });
      else announce.textContent = reason(error, fallback);
    }
    busy = false;
  }

  // ---- Opening, closing and keys ----

  function choose(next) {
    source = next;
    for (const [id, pill] of pills) pill.setAttribute("aria-pressed", String(id === source));
    const label = source === "youtube" ? "Search YouTube Music" : "Search Spotify";
    input.placeholder = `${label}, then press Enter`;
    input.setAttribute("aria-label", label);
    if (input.value.trim()) search();
    else if (!page || needsSpotify()) show(null);
  }

  // The view stops above the player bar, wherever the window size puts it.
  function fit() {
    const dock = document.querySelector("body > main");
    if (root.hidden || !dock) return;
    const space = window.innerHeight - dock.getBoundingClientRect().top;
    root.style.paddingBottom = `${Math.max(space, 0) + 8}px`;
  }

  function showView(on) {
    root.hidden = !on;
    open.setAttribute("aria-expanded", String(on));
    document.body.classList.toggle("br-open", on);
    clearInterval(timer);
    if (!on) return open.focus();
    fit();
    poll();
    timer = setInterval(poll, POLL_MS);
    input.focus();
  }

  open.addEventListener("click", () => {
    // One full screen at a time: leaving this one must not uncover the lyrics.
    if (root.hidden) document.querySelector('#lv-open[aria-pressed="true"]')?.click();
    showView(root.hidden);
  });
  close.addEventListener("click", () => showView(false));
  disconnect.addEventListener("click", () => connect(false));
  window.addEventListener("resize", fit);

  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.isComposing) {
      event.preventDefault();
      search();
    }
  });
  // Typing must not reach the window's shortcuts. Escape goes on to close.
  root.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") event.stopPropagation();
  });

  // Escape closes the theme panel first when both are open.
  let panelWasOpen = false;
  window.addEventListener("keydown", () => {
    panelWasOpen = document.getElementById("vd-panel")?.hidden === false;
  }, true);
  window.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !root.hidden && !panelWasOpen) showView(false);
  });

  window.addEventListener("vinyldock:track", ({ detail }) => {
    const changed = detail?.title !== now?.title || detail?.artist !== now?.artist || detail?.app !== now?.app;
    now = detail;
    if (changed && !root.hidden) markSongs();
  });

  choose(source);
  renderLibrary();
})();
