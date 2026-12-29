// The app's window: sidebar, top bar and the Home, Search and collection pages.
// Music comes from YouTube Music; the library is kept in localStorage. Text from
// the server is only ever written with textContent.
(() => {
  const STORE_KEY = "vinyldock:library";
  const RECENT_SONGS = 30;
  const RECENT_CARDS = 12;
  const SEARCH_DELAY_MS = 350;
  const KINDS = { album: "Album", playlist: "Playlist", artist: "Artist", show: "Show", episode: "Episode" };
  const ICONS = {
    user: "M12 4a4 4 0 1 0 0 8a4 4 0 0 0 0-8 M4.500 20c1-4 4-5.500 7.500-5.500s6.500 1.500 7.500 5.500",
    home: "M3 10.5 12 3l9 7.5V21h-6v-6H9v6H3z",
    search: "M10.5 3a7.5 7.5 0 1 0 0 15a7.5 7.5 0 0 0 0-15 M16 16l5 5",
    library: "M4 3v18 M9.5 3v18 M15 4l5 16",
    plus: "M12 4v16 M4 12h16",
    back: "M15 5l-7 7 7 7",
    forward: "M9 5l7 7-7 7",
    gear: "M12 8.5a3.5 3.5 0 1 0 0 7a3.5 3.5 0 0 0 0-7 M10.5 2.5h3l.5 2.6 1.7.7 2.2-1.5 2.1 2.1-1.5 2.2.7 1.7 2.3.5v3l-2.3.5-.7 1.7 1.5 2.2-2.1 2.1-2.2-1.5-1.7.7-.5 2.5h-3l-.5-2.5-1.7-.7-2.2 1.5-2.1-2.1 1.5-2.2-.7-1.7-2.5-.5v-3l2.5-.5.7-1.7-1.5-2.2 2.1-2.1 2.2 1.5 1.7-.7z",
    close: "M6 6l12 12 M18 6L6 18",
    play: "M7 4.5v15l13-7.5z",
    pause: "M6.5 4.5h4v15h-4z M13.5 4.5h4v15h-4z",
    shuffle: "M3 6h3.5l10 12H20 M3 18h3.5l2.8-3.4 M13.7 9.4 16.500 6H20 M17.500 3.500 20.500 6l-3 2.500 M17.500 15.500l3 2.500-3 2.500",
    heart: "M12 20S3.5 14.8 3.5 8.8A4.6 4.6 0 0 1 12 6.3a4.6 4.6 0 0 1 8.500 2.500C20.500 14.800 12 20 12 20z",
    more: "M4.500 12h1.200 M11.400 12h1.200 M18.300 12h1.200",
    clock: "M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18 M12 7v5l3.500 2",
    speaker: "M4 9h4l5-4v14l-5-4H4z M16 9a4 4 0 0 1 0 6 M18.500 6.500a8 8 0 0 1 0 11",
  };

  // ---- Small helpers ----

  function element(tag, properties = {}, ...children) {
    const node = Object.assign(document.createElement(tag), properties);
    node.append(...children.filter((child) => child !== null && child !== undefined && child !== false));
    return node;
  }

  function icon(name) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("class", `va-icon va-icon-${name}`);
    const path = document.createElementNS(svg.namespaceURI, "path");
    path.setAttribute("d", ICONS[name]);
    svg.append(path);
    return svg;
  }

  function button(className, label, onClick, ...children) {
    const node = element("button", { type: "button", className }, ...children);
    if (label) {
      node.title = label;
      node.setAttribute("aria-label", label);
    }
    node.addEventListener("click", onClick);
    return node;
  }

  // Fails as a rejected promise when the app or the command is missing.
  const invoke = async (command, args) => window.__TAURI__.core.invoke(command, args);
  const emit = (name, detail) => window.dispatchEvent(new CustomEvent(name, { detail }));
  const reason = (error, fallback) => (typeof error === "string" && error ? error : fallback);
  const list = (value) => (Array.isArray(value) ? value : []);

  function time(seconds) {
    if (!(seconds > 0)) return "";
    const whole = Math.round(seconds);
    return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
  }

  function total(songs) {
    const count = songs.length === 1 ? "1 song" : `${songs.length} songs`;
    const minutes = Math.round(songs.reduce((sum, song) => sum + (song.duration || 0), 0) / 60);
    if (!minutes) return count;
    return `${count}, ${minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} hr ${minutes % 60} min`}`;
  }

  // Each name keeps its own colour, for the gradient behind a heading.
  const hue = (text) => [...String(text)].reduce((sum, c) => (sum * 31 + c.codePointAt(0)) % 360, 7);

  function cover(url, glyph = "♪", className = "") {
    const tile = element("span", { className: `va-cover ${className}`, textContent: glyph });
    tile.setAttribute("aria-hidden", "true");
    if (url) {
      const image = element("img", { alt: "", loading: "lazy", decoding: "async", draggable: false });
      image.addEventListener("error", () => image.remove());
      image.src = url;
      tile.append(image);
    }
    return tile;
  }

  const likedCover = () => {
    const tile = element("span", { className: "va-cover va-liked-cover" }, icon("heart"));
    tile.setAttribute("aria-hidden", "true");
    return tile;
  };

  // ---- Library (kept on this computer) ----

  function readLibrary() {
    let saved = null;
    try {
      saved = JSON.parse(localStorage.getItem(STORE_KEY));
    } catch (error) {
      console.warn("The library could not be read:", error);
    }
    const songs = (value) => list(value).filter((song) => song?.id);
    return {
      liked: songs(saved?.liked),
      saved: list(saved?.saved).filter((card) => card?.id && KINDS[card.kind]),
      playlists: list(saved?.playlists).filter((it) => it?.id).map((it) => ({ ...it, songs: songs(it.songs) })),
      recent: songs(saved?.recent),
      recentCards: list(saved?.recentCards).filter((card) => card?.id),
    };
  }

  const library = readLibrary();

  function store() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(library));
    } catch (error) {
      console.warn("The library could not be saved:", error);
      say("Your library could not be saved.");
    }
  }

  function changed(detail = {}) {
    store();
    renderSidebar();
    emit("vinyldock:library", detail);
  }

  // Spotify's Liked Songs are shown in the same list, after your own. They are
  // looked up the first time the list is opened.
  let spotifyLiked = null; // Spotify's card for them.
  let spotifyLikes = null; // Their songs, once looked up.
  let likedUris = new Set(); // Spotify's own addresses of what is liked there.

  function likedSongs() {
    const seen = new Set(library.liked.map((song) => song.id));
    return library.liked.concat((spotifyLikes ?? []).filter((song) => !seen.has(song.id) && seen.add(song.id)));
  }

  async function loadLikes() {
    const card = spotifyLiked;
    if (!card || spotifyLikes) return false;
    const found = await tracks(card.id);
    if (spotifyLiked !== card) return false;
    spotifyLikes = list(found?.songs);
    renderSidebar();
    return true;
  }

  const likedCount = () => {
    const count = likedSongs().length;
    const words = count === 1 ? "1 song" : `${count} songs`;
    return spotifyLiked && !spotifyLikes ? `${words} + Spotify` : words;
  };
  const likedOnSpotify = (id) => likedUris.has(id) || (spotifyLikes ?? []).some((song) => song.id === id);
  const isLiked = (id) => library.liked.some((song) => song.id === id) || likedOnSpotify(id);
  const isSaved = (id) => library.saved.some((card) => card.id === id);
  const playlistById = (id) => library.playlists.find((playlist) => playlist.id === id);

  // Writes to Spotify's Liked Songs, and keeps vinyldock's own list in step.
  const liking = new Set();
  async function likeOnSpotify(song) {
    if (liking.has(song.id)) return;
    liking.add(song.id);
    const liked = !isLiked(song.id);
    try {
      const uri = await invoke("spotify_like", { id: song.id, title: song.title ?? "", artist: song.artist ?? "", liked });
      const other = (it) => it.id !== song.id && it.id !== uri;
      library.liked = library.liked.filter(other);
      if (spotifyLikes) spotifyLikes = spotifyLikes.filter(other);
      if (liked) {
        likedUris.add(uri).add(song.id);
        library.liked = [{ ...song }, ...library.liked];
      } else {
        likedUris.delete(uri);
        likedUris.delete(song.id);
      }
      cache.delete(`tracks:${spotifyLiked?.id}`);
      changed({ id: song.id, liked });
      say(liked ? "Added to Liked Songs" : "Removed from Liked Songs");
      renderSidebar();
      refresh(current().name === "liked");
    } catch (error) {
      console.warn("spotify_like failed:", error);
      say(reason(error, "Spotify did not take the change."));
    } finally {
      liking.delete(song.id);
    }
  }

  async function loadLikedUris() {
    try {
      likedUris = new Set(spotifyLiked ? list(await invoke("spotify_liked_ids")) : []);
      changed({});
    } catch (error) {
      console.warn("spotify_liked_ids failed:", error);
    }
  }

  function toggleLike(song) {
    if (!song?.id) return;
    if (spotifyLiked) return likeOnSpotify(song);
    const liked = !isLiked(song.id);
    library.liked = liked ? [{ ...song }, ...library.liked] : library.liked.filter((it) => it.id !== song.id);
    changed({ id: song.id, liked });
    say(liked ? "Added to Liked Songs" : "Removed from Liked Songs");
    refresh(current().name === "liked");
  }

  function toggleSaved(card) {
    const save = !isSaved(card.id);
    library.saved = save ? [{ ...card }, ...library.saved] : library.saved.filter((it) => it.id !== card.id);
    changed();
    say(save ? "Added to Your Library" : "Removed from Your Library");
    refresh(false);
  }

  function createPlaylist(song) {
    let number = library.playlists.length + 1;
    while (library.playlists.some((it) => it.name === `My Playlist #${number}`)) number += 1;
    const playlist = { id: `local:${Date.now().toString(36)}`, name: `My Playlist #${number}`, songs: song ? [{ ...song }] : [] };
    library.playlists.unshift(playlist);
    changed();
    if (song) say(`Added to ${playlist.name}`);
    else open("playlist", { id: playlist.id });
  }

  function addToPlaylist(playlist, song) {
    if (playlist.songs.some((it) => it.id === song.id)) return say(`Already in ${playlist.name}`);
    playlist.songs.push({ ...song });
    changed();
    say(`Added to ${playlist.name}`);
    refresh(current().id === playlist.id);
  }

  // ---- The frame ----

  const navItem = (name, label) => {
    const item = button("va-nav", "", () => go(name), icon(name), element("span", { textContent: label }));
    item.dataset.go = name;
    return item;
  };
  const navs = [navItem("home", "Home"), navItem("search", "Search")];

  let libraryKind = ""; // "" shows everything.
  const chips = element("div", { className: "va-chips" });
  const sideList = element("ul", { className: "va-side-list" });
  // A playlist added from its link.
  const linkInput = element("input", { className: "va-addlink", type: "text", placeholder: "YouTube or Spotify link, then Enter", hidden: true, spellcheck: false });
  linkInput.setAttribute("aria-label", "Playlist link");
  const linkBox = linkInput;
  let spotify = []; // Spotify's playlists, not stored here either.
  let spotifySignedIn = false;
  let account = []; // The signed-in account's playlists, not stored here.
  let signedIn = false;

  const sidebar = element("aside", { className: "va-side" },
    element("div", { className: "va-pane va-side-nav" }, ...navs),
    element("div", { className: "va-pane va-side-library" },
      element("div", { className: "va-side-head" },
        icon("library"), element("h2", { textContent: "Your Library" }),
        button("va-round", "Add a playlist", (event) => addMenu(event), icon("plus"))),
      chips, linkBox, sideList));

  const backButton = button("va-history", "Go back", () => back(), icon("back"));
  const forwardButton = button("va-history", "Go forward", () => forward(), icon("forward"));
  const query = element("input", { type: "text", autocomplete: "off", spellcheck: false, placeholder: "What do you want to play?" });
  query.setAttribute("aria-label", "Search");
  const clear = button("va-clear", "Clear search", () => {
    query.value = "";
    typed();
    query.focus();
  }, icon("close"));
  clear.hidden = true;
  const gear = button("va-round va-gear", "Settings", () => emit("vinyldock:settings"), icon("gear"));
  gear.id = "app-settings";
  const accountMenuButton = button("va-round va-account", "Account", (event) => accountMenu(event), icon("user"));
  const spacer = element("div", { className: "va-spacer" });
  const top = element("header", { className: "va-top" },
    backButton, forwardButton,
    element("div", { className: "va-search" }, icon("search"), query, clear),
    spacer, accountMenuButton, gear);
  for (const node of [top, spacer]) node.setAttribute("data-tauri-drag-region", "");

  const view = element("div", { className: "va-view" });
  const scroller = element("div", { className: "va-scroll" }, view);
  const toast = element("p", { className: "va-toast" });
  toast.setAttribute("role", "status");
  const main = element("div", { className: "va-pane va-main" }, scroller, top, toast);

  const root = element("div", { id: "app" }, sidebar, main);
  // The window's shortcuts skip anything inside [contenteditable], whatever its
  // value, which keeps Space and the arrows with this view.
  root.setAttribute("contenteditable", "false");
  document.body.append(root);

  let toastTimer = 0;
  // A duration of 0 keeps the message until the next one.
  function say(text, duration = 3500) {
    toast.textContent = text;
    clearTimeout(toastTimer);
    if (duration) toastTimer = setTimeout(() => (toast.textContent = ""), duration);
  }

  // ---- History ----

  const history = [{ name: "home" }];
  let position = 0;
  const current = () => history[position];

  function route() {
    closeMenu();
    const page = current();
    document.body.dataset.page = page.name;
    emit("vinyldock:route", { page: page.name });
    root.hidden = page.name === "lyrics"; // Another script draws the lyrics.
    arrows();
    for (const item of navs) {
      if (item.dataset.go === page.name) item.setAttribute("aria-current", "page");
      else item.removeAttribute("aria-current");
    }
    if (page.name === "lyrics") return;
    query.value = page.name === "search" ? page.query ?? "" : "";
    clear.hidden = !query.value;
    render();
    markSidebar();
    scroller.scrollTop = page.scroll ?? 0;
    shade();
  }

  function arrows() {
    backButton.disabled = position === 0;
    forwardButton.disabled = position === history.length - 1;
  }

  // Drops pages from the history, and says whether the shown one was among them.
  function forget(gone) {
    const shown = current();
    for (let i = history.length - 1; i >= 0; i -= 1) {
      if (!gone(history[i])) continue;
      history.splice(i, 1);
      if (i <= position) position -= 1;
    }
    if (position < 0) {
      history.unshift({ name: "home" });
      position = 0;
    }
    return current() !== shown;
  }

  function open(name, extra = {}) {
    const page = current();
    if (page.name === name && page.id === extra.id) return;
    if (!root.hidden) page.scroll = scroller.scrollTop;
    history.splice(position + 1, Infinity, { name, ...extra });
    position = history.length - 1;
    route();
  }

  function move(step) {
    if (!history[position + step]) return;
    if (!root.hidden) current().scroll = scroller.scrollTop;
    position += step;
    route();
  }

  const back = () => move(-1);
  const forward = () => move(1);

  function go(name) {
    if (name === "back") return back();
    if (!["home", "search", "lyrics", "liked"].includes(name)) return;
    open(name);
    if (name === "search") query.focus();
  }

  // An episode has no page of its own: it plays.
  const openCard = (card) => (card.kind === "episode" ? playCard(card) : open(card.kind, { id: card.id, card }));

  // ---- Songs from the server, kept so that going back is instant ----

  const cache = new Map();
  let premium = false; // With Spotify Premium, Home and Search are Spotify's.

  // Spotify's own "spotify:…" ids, unlike the library's "sp:…", play as they are.
  function fetched(key, command, args) {
    let reply = cache.get(key);
    if (!reply) {
      const own = args?.id ? String(args.id).startsWith("spotify:") : premium;
      reply = !own ? invoke(command, args) : invoke(command.replace("yt_", "sp_"), args).catch((error) => {
        console.warn(`${command.replace("yt_", "sp_")} failed:`, error);
        return invoke(command, args).catch(() => { throw error; });
      });
      cache.set(key, reply);
      reply.catch(() => cache.delete(key));
      if (cache.size > 60) cache.delete(cache.keys().next().value);
    }
    return reply;
  }

  const tracks = (id) => fetched(`tracks:${id}`, "yt_tracks", { id });

  // Spotify's songs are each looked up on YouTube, which can take minutes.
  const isSpotify = (id) => String(id).startsWith("sp:");
  const SPOTIFY_WAIT = "Finding each song on YouTube. The first time can take a minute or more…";

  function forgetTracks(spotify) {
    for (const key of cache.keys()) {
      if (key.startsWith("tracks:sp:") === spotify) cache.delete(key);
    }
  }

  // Home and search results, and Spotify's song lists, belong to who is signed in.
  function forgetShelves() {
    for (const key of cache.keys()) {
      if (key === "home" || key.startsWith("search:") || key.startsWith("tracks:spotify:")) cache.delete(key);
    }
  }

  // ---- Playing ----

  let queueContext = ""; // Which page the queue came from.
  let playing = null; // { id, title, artist } of the song being heard.
  let paused = false;
  let lastTrack = "";
  let plays = 0; // Only the latest click may set the queue.

  async function play(songs, index, context, card) {
    if (!songs.length) return;
    const request = ++plays;
    const queue = songs.slice();
    main.setAttribute("aria-busy", "true");
    try {
      await invoke("youtube_play", { queue, index });
      if (request !== plays) return;
      queueContext = context;
      const song = queue[index];
      library.recent = [song, ...library.recent.filter((it) => it.id !== song.id)].slice(0, RECENT_SONGS);
      if (card) {
        library.recentCards = [card, ...library.recentCards.filter((it) => it.id !== card.id)].slice(0, RECENT_CARDS);
      }
      store();
      paused = false;
      window.vdQueue = { songs: queue, index };
      emit("vinyldock:queue", window.vdQueue);
    } catch (error) {
      if (request !== plays) return;
      console.warn("youtube_play failed:", error);
      say(reason(error, "That song could not be played."));
    }
    main.removeAttribute("aria-busy");
  }

  async function toggle() {
    try {
      await invoke("control", { action: "toggle" });
      paused = !paused;
      mark();
    } catch (error) {
      console.warn("control failed:", error);
      say("Playback could not be changed.");
    }
  }

  function shuffled(songs) {
    const copy = songs.slice();
    for (let i = copy.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  async function playCard(card) {
    const request = ++plays; // A later click wins, however long this one takes.
    const slow = isSpotify(card.id);
    main.setAttribute("aria-busy", "true");
    if (slow) say(SPOTIFY_WAIT, 0);
    try {
      const found = await tracks(card.id);
      if (slow && toast.textContent === SPOTIFY_WAIT) say("");
      if (request !== plays) return;
      if (list(found?.songs).length) return await play(found.songs, 0, card.id, card);
      say("No songs found.");
    } catch (error) {
      console.warn("yt_tracks failed:", error);
      if (slow && toast.textContent === SPOTIFY_WAIT) say("");
      if (request !== plays) return;
      say(reason(error, "The songs could not be loaded."));
    }
    main.removeAttribute("aria-busy");
  }

  const isPlaying = (song) => Boolean(playing)
    && (playing.id ? song.id === playing.id : song.title === playing.title && song.artist === playing.artist);

  // Marks the playing row, sidebar entry and play button without redrawing.
  function mark() {
    for (const row of view.querySelectorAll(".va-row")) {
      const on = isPlaying(row.song);
      row.classList.toggle("va-playing", on);
      row.classList.toggle("va-sounding", on && !paused);
      if (on) row.setAttribute("aria-current", "true");
      else row.removeAttribute("aria-current");
    }
    const big = view.querySelector(".va-play-big");
    if (big) {
      const on = big.dataset.context === queueContext && !paused;
      big.replaceChildren(icon(on ? "pause" : "play"));
      big.title = on ? "Pause" : "Play";
      big.setAttribute("aria-label", big.title);
    }
    markSidebar();
  }

  window.addEventListener("vinyldock:queue", () => {
    const song = window.vdQueue?.songs?.[window.vdQueue.index];
    if (!song) return;
    playing = { id: song.id, title: song.title, artist: song.artist };
    mark();
  });

  window.addEventListener("vinyldock:track", ({ detail }) => {
    const key = detail ? `${detail.title}\n${detail.artist}` : "";
    const isNew = key !== lastTrack;
    const wasPaused = paused;
    lastTrack = key;
    if (detail) paused = !detail.playing;
    if (isNew && detail) {
      const queued = window.vdQueue?.songs?.find((song) => song.title === detail.title);
      playing = { id: queued?.id, title: detail.title, artist: detail.artist };
    }
    if (isNew || wasPaused !== paused) mark();
  });

  // ---- Sidebar ----

  function sideEntry(entry) {
    const item = button("va-item", "", entry.open,
      entry.art,
      element("span", { className: "va-names" },
        element("span", { className: "va-name", textContent: entry.name }),
        element("span", { className: "va-sub", textContent: entry.detail })),
      icon("speaker"));
    item.title = entry.name;
    item.dataset.id = entry.id;
    return element("li", {}, item);
  }

  function renderSidebar() {
    const entries = [];
    if (!libraryKind || libraryKind === "playlist") {
      entries.push({ id: "liked", name: "Liked Songs", detail: `Playlist • ${likedCount()}`,
        art: likedCover(), open: () => open("liked") });
      for (const playlist of library.playlists) {
        entries.push({ id: playlist.id, name: playlist.name, detail: "Playlist • You",
          art: cover(playlist.songs[0]?.cover), open: () => open("playlist", { id: playlist.id }) });
      }
    }
    for (const card of library.saved) {
      if (libraryKind && card.kind !== libraryKind) continue;
      entries.push({ id: card.id, name: card.title,
        detail: card.kind === "artist" || !card.subtitle ? KINDS[card.kind] : `${KINDS[card.kind]} • ${card.subtitle}`,
        art: cover(card.cover, "♪", card.kind === "artist" ? "va-circle" : ""), open: () => openCard(card) });
    }
    if (!libraryKind || libraryKind === "playlist") {
      for (const card of account) {
        if (library.saved.some((it) => it.id === card.id)) continue;
        entries.push({ id: card.id, name: card.title, detail: card.subtitle ? `Playlist • ${card.subtitle}` : "Playlist",
          art: cover(card.cover), open: () => openCard(card) });
      }
      for (const card of spotify) {
        if (library.saved.some((it) => it.id === card.id)) continue;
        entries.push({ id: card.id, name: card.title, detail: card.subtitle ? `Playlist • ${card.subtitle}` : "Playlist • Spotify",
          art: cover(card.cover), open: () => openCard(card) });
      }
    }
    sideList.replaceChildren(...entries.map(sideEntry));
    if (!entries.length) {
      sideList.append(element("li", { className: "va-empty", textContent: `Saved ${libraryKind}s show up here.` }));
    }

    accountMenuButton.classList.toggle("va-linked", signedIn || spotifySignedIn);
    chips.replaceChildren(...["playlist", "album", "artist"].map((kind) => {
      const chip = button("va-chip", "", () => {
        libraryKind = libraryKind === kind ? "" : kind;
        renderSidebar();
      });
      chip.textContent = `${KINDS[kind]}s`;
      chip.setAttribute("aria-pressed", String(libraryKind === kind));
      return chip;
    }));
    markSidebar();
    window.vdHome?.tiles(); // Its shortcuts list playlists too.
  }

  function markSidebar() {
    const page = current();
    const shown = page.name === "liked" ? "liked" : page.id;
    for (const item of sideList.querySelectorAll(".va-item")) {
      if (item.dataset.id === shown) item.setAttribute("aria-current", "page");
      else item.removeAttribute("aria-current");
      item.classList.toggle("va-playing", item.dataset.id === queueContext);
    }
  }

  // ---- Your account and links ----

  function accountMenu(event) {
    event.stopPropagation();
    const box = event.currentTarget.getBoundingClientRect();
    showMenu(box.right - 320, box.bottom + 8, [
      accountRow("Spotify", "va-spotify", spotifySignedIn, "Connected", "Playlists and likes. Unofficial.", () => spotifyClicked()),
      accountRow("YouTube Music", "va-youtube", signedIn, "Signed in with Google", "Your YouTube playlists", () => accountClicked()),
    ]);
    menu.classList.add("va-accounts");
    menu.prepend(element("p", { className: "va-accounts-title", textContent: "Accounts" }));
  }

  // One service in the account menu: what it is, how it stands, and the one thing to do.
  function accountRow(name, mark, on, connected, offer, run) {
    const action = on ? "Sign out" : "Sign in";
    return {
      run,
      label: `${action}: ${name}`,
      parts: [
        element("span", { className: `va-service ${mark}`, textContent: name[0] }),
        element("span", { className: "va-service-words" },
          element("b", { textContent: name }),
          element("small", { className: on ? "va-on" : "", textContent: on ? connected : offer })),
        element("span", { className: on ? "va-service-action" : "va-service-action va-primary", textContent: action }),
      ],
    };
  }

  function addMenu(event) {
    const box = event.currentTarget.getBoundingClientRect();
    showMenu(box.left, box.bottom + 4, [
      { label: "New playlist", run: () => createPlaylist() },
      { label: "Add from a link", run: () => {
        linkInput.hidden = false;
        linkInput.focus();
      } },
    ]);
  }

  // A public Spotify playlist is copied into one of this computer's own.
  let importing = false;

  async function addSpotify(link) {
    if (importing) return say("Still copying the last one.");
    importing = true;
    say("Copying from Spotify. This can take a minute…");
    try {
      const found = await invoke("spotify_import", { link });
      if (!list(found?.songs).length) return say("None of its songs were found.");
      const playlist = { id: `local:${Date.now().toString(36)}`, name: found.title, songs: found.songs };
      library.playlists.unshift(playlist);
      changed();
      linkInput.value = "";
      linkInput.hidden = true;
      open("playlist", { id: playlist.id });
      const missed = found.missed ? `, ${found.missed} not found` : "";
      say(`Copied ${found.songs.length} songs${missed}.`);
    } catch (error) {
      console.warn("spotify_import failed:", error);
      say(reason(error, "That playlist could not be copied."));
    } finally {
      importing = false;
    }
  }

  async function addLink(text) {
    if (/spotify[.:]/.test(text)) return addSpotify(text.trim());
    const listId = /[?&]list=([\w-]+)/.exec(text)?.[1];
    if (!listId) return say("That is not a playlist link.");
    const id = listId.startsWith("VL") ? listId : `VL${listId}`;
    say("Adding the playlist…");
    try {
      const found = await tracks(id);
      if (!list(found?.songs).length) return say("No songs found. Is the playlist private?");
      const card = { id, kind: "playlist", title: found.title || "Playlist", subtitle: "YouTube Music", cover: found.cover };
      if (!isSaved(id)) toggleSaved(card);
      linkInput.value = "";
      linkInput.hidden = true;
      openCard(card);
    } catch (error) {
      console.warn("adding a playlist failed:", error);
      say(reason(error, "That playlist could not be added."));
    }
  }

  linkInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.isComposing) addLink(linkInput.value);
    else if (event.key === "Escape") linkInput.hidden = true;
  });

  async function loadAccount() {
    try {
      signedIn = await invoke("account_status");
      account = signedIn ? list(await invoke("account_playlists")) : [];
    } catch (error) {
      console.warn("account failed:", error);
      say(reason(error, "Your playlists could not be loaded."));
    }
    renderSidebar();
  }

  // Offered once when the app opens, until signed in or skipped.
  const SKIP_KEY = "vinyldock:signin-skipped";
  let welcome = null;

  function closeWelcome() {
    welcome?.remove();
    welcome = null;
  }

  function showWelcome(title, words, action, run, skipLabel, skipped) {
    closeWelcome();
    const go = button("va-chip va-welcome-go", "", run);
    go.textContent = action;
    const skip = button("va-welcome-skip", "", () => {
      skipped?.();
      closeWelcome();
    });
    skip.textContent = skipLabel;
    welcome = element("div", { className: "va-welcome" },
      element("div", { className: "va-welcome-card" },
        element("h2", { textContent: title }),
        element("p", { textContent: words }),
        go, skip));
    root.append(welcome);
  }

  function offerSignIn() {
    if (signedIn || welcome || localStorage.getItem(SKIP_KEY)) return;
    showWelcome("Sign in for your playlists",
      "You pick your Google account in your own browser. You can also skip and just search.",
      "Sign in with Google", () => accountClicked(), "Skip for now",
      () => localStorage.setItem(SKIP_KEY, "1"));
  }

  // Shown when the app was built without a Google client of its own.
  function offerSetup() {
    showWelcome("One-time Google setup",
      "In Google Cloud Console: enable “YouTube Data API v3”, create an OAuth client of type “Desktop app”, download its file, then choose it here.",
      "Choose the client file", async () => {
        try {
          if (await invoke("account_add_client")) {
            closeWelcome();
            await accountClicked();
          }
        } catch (error) {
          say(reason(error, "That file could not be used."));
        }
      }, "Not now");
  }

  async function accountClicked() {
    try {
      if (signedIn) return await invoke("account_sign_out");
      const next = await invoke("account_sign_in");
      if (next === "setup") offerSetup();
      else say("Finish signing in in your browser.");
    } catch (error) {
      console.warn("sign-in failed:", error);
      say(reason(error, "That did not work."));
    }
  }

  window.__TAURI__.event.listen("account-failed", ({ payload }) => say(reason(payload, "Sign-in failed.")));

  window.__TAURI__.event.listen("account-changed", async () => {
    forgetTracks(false);
    forgetShelves();
    closeWelcome();
    await loadAccount();
    render();
    if (signedIn) say(`Signed in. ${account.length} playlists.`);
  });

  // ---- Spotify (optional, and apart from the Google account) ----

  let spotifyLoads = 0; // Only the latest reply counts.

  async function loadSpotify(changedSignIn = false) {
    const request = ++spotifyLoads;
    let on = false;
    let found = [];
    try {
      on = Boolean(await invoke("spotify_status"));
      if (request !== spotifyLoads) return false;
      spotifySignedIn = on;
      renderSidebar();
      const paid = on && Boolean(await invoke("sp_premium").catch((error) => console.warn("sp_premium failed:", error)));
      if (request !== spotifyLoads) return false;
      if (paid !== premium || changedSignIn) {
        premium = paid;
        forgetShelves();
        if (["home", "search"].includes(current().name)) refresh(true);
      }
      if (on) found = list(await invoke("spotify_playlists"));
    } catch (error) {
      console.warn("spotify failed:", error);
      if (on && request === spotifyLoads) say(reason(error, "Your Spotify playlists could not be loaded."));
    }
    if (request !== spotifyLoads) return false;
    const isLikes = (it) => it.id.endsWith(":collection");
    const cards = found.filter((card) => card?.id);
    spotifyLiked = cards.find(isLikes) ?? null;
    spotify = cards.filter((card) => !isLikes(card));
    addSpotifyCovers();
    loadLikedUris();
    renderSidebar();
    if (current().name === "liked") refresh(true);
    return true;
  }

  // Pictures the listing lacked arrive after it.
  const spotifyCovers = {};

  function addSpotifyCovers() {
    for (const card of spotify) card.cover ||= spotifyCovers[card.id] ?? "";
  }

  window.__TAURI__.event.listen("spotify-covers", ({ payload }) => {
    Object.assign(spotifyCovers, payload);
    addSpotifyCovers();
    renderSidebar();
  });

  async function spotifyChanged() {
    forgetTracks(true);
    spotify = [];
    spotifyLiked = null;
    spotifyLikes = null;
    likedUris = new Set();
    if (!(await loadSpotify(true))) return;
    if (!spotifySignedIn) {
      if (forget((page) => isSpotify(page.id ?? ""))) route();
      else arrows();
    } else {
      if (isSpotify(current().id ?? "")) refresh(true);
      say(`Spotify connected. ${spotify.length} playlists${spotifyLiked ? " and your likes" : ""}.`);
    }
  }

  async function spotifyClicked() {
    try {
      if (spotifySignedIn) {
        await invoke("spotify_sign_out");
        await spotifyChanged();
      } else {
        say("Finish signing in to Spotify in your browser.");
        await invoke("spotify_sign_in");
      }
    } catch (error) {
      console.warn("spotify sign-in failed:", error);
      say(reason(error, "That did not work."));
    }
  }

  window.__TAURI__.event.listen("spotify-failed", ({ payload }) => say(reason(payload, "Spotify sign-in failed.")));
  window.__TAURI__.event.listen("spotify-changed", () => spotifyChanged());

  // ---- The row menu ----

  let menu = null;

  function closeMenu() {
    menu?.remove();
    menu = null;
  }

  // items: [{ label, run, stay, parts }]; "stay" keeps the menu open for a second
  // step, and "parts" is shown in place of the label.
  function showMenu(x, y, items) {
    closeMenu();
    menu = element("div", { className: "va-menu" }, ...items.map(({ label, run, stay, parts }) => {
      const item = button("va-menu-item", "", (event) => {
        event.stopPropagation();
        if (!stay) closeMenu();
        run(item);
      });
      if (parts) {
        item.replaceChildren(...parts);
        item.title = label;
        item.setAttribute("aria-label", label);
      } else {
        item.textContent = label;
      }
      return item;
    }));
    root.append(menu);
    const box = menu.getBoundingClientRect();
    const bounds = root.getBoundingClientRect();
    menu.style.left = `${Math.max(8, Math.min(x, bounds.right - box.width - 8))}px`;
    menu.style.top = `${Math.max(8, Math.min(y, bounds.bottom - box.height - 8))}px`;
    menu.querySelector("button")?.focus();
  }

  function songMenu(x, y, song, playlist) {
    const items = [
      { label: "Add to playlist  ›", stay: true, run: () => showMenu(x, y, [
        { label: "New playlist", run: () => createPlaylist(song) },
        ...library.playlists.map((it) => ({ label: it.name, run: () => addToPlaylist(it, song) })),
      ]) },
      { label: isLiked(song.id) ? "Remove from Liked Songs" : "Save to Liked Songs", run: () => toggleLike(song) },
    ];
    if (playlist) {
      items.push({ label: "Remove from this playlist", run: () => {
        playlist.songs = playlist.songs.filter((it) => it.id !== song.id);
        changed();
        refresh(true);
      } });
    }
    if (song.artistId) items.push({ label: "Go to artist", run: () => open("artist", { id: song.artistId }) });
    if (song.albumId) items.push({ label: "Go to album", run: () => open("album", { id: song.albumId }) });
    showMenu(x, y, items);
  }

  // ---- Song table ----

  function heart(song) {
    const node = button("va-heart", "", () => toggleLike(song), icon("heart"));
    node.dataset.id = song.id;
    paintHeart(node);
    return node;
  }

  function paintHeart(node) {
    const liked = isLiked(node.dataset.id);
    node.setAttribute("aria-pressed", String(liked));
    node.title = liked ? "Remove from Liked Songs" : "Save to Liked Songs";
    node.setAttribute("aria-label", node.title);
  }

  function link(text, id, kind, className) {
    if (!id || !text) return element("span", { className, textContent: text });
    const node = button(`va-link ${className}`, "", (event) => {
      event.stopPropagation();
      open(kind, { id });
    });
    node.textContent = text;
    return node;
  }

  // options: { context, card, playlist, art, album, header }
  function songTable(songs, options) {
    const { art = true, album = true, header = true } = options;
    const table = element("div", { className: `va-table${album ? "" : " va-no-album"}` });
    if (header) {
      table.append(element("div", { className: "va-columns" },
        element("span", { className: "va-number", textContent: "#" }),
        element("span", { textContent: "Title" }),
        element("span", { className: "va-album", textContent: album ? "Album" : "" }),
        element("span"), element("span", { className: "va-time", title: "Duration" }, icon("clock")), element("span")));
    }
    table.append(...songs.map((song, index) => {
      const start = () => play(songs, index, options.context, options.card);
      const more = button("va-more", `More options for ${song.title}`, (event) => {
        event.stopPropagation();
        const box = more.getBoundingClientRect();
        songMenu(box.right - 220, box.bottom + 4, song, options.playlist);
      }, icon("more"));
      const row = element("div", { className: "va-row", tabIndex: 0 },
        element("span", { className: "va-number" },
          element("span", { className: "va-index", textContent: String(index + 1) }),
          icon("play"),
          element("span", { className: "va-bars" }, element("i"), element("i"), element("i"))),
        element("span", { className: "va-song" }, art ? cover(song.cover) : null,
          element("span", { className: "va-names" },
            element("span", { className: "va-name", textContent: song.title }),
            link(song.artist, song.artistId, "artist", "va-sub"))),
        element("span", { className: "va-album" }, album ? link(song.album, song.albumId, "album", "va-sub") : null),
        heart(song),
        element("span", { className: "va-time", textContent: time(song.duration) }),
        more);
      row.song = song;
      row.addEventListener("click", (event) => {
        if (!event.target.closest("button")) start();
      });
      row.addEventListener("keydown", (event) => {
        if (event.target !== row || (event.key !== "Enter" && event.key !== " ")) return;
        event.preventDefault();
        start();
      });
      row.addEventListener("contextmenu", (event) => {
        event.preventDefault();
        songMenu(event.clientX, event.clientY, song, options.playlist);
      });
      return row;
    }));
    return table;
  }

  // ---- Cards and shelves ----

  // A Card opens its page; a Song plays from its place among the shelf's songs.
  function card(item, songs) {
    const isCard = Boolean(KINDS[item.kind]);
    const act = () => (isCard ? openCard(item) : play(songs, songs.indexOf(item), `shelf:${item.id}`));
    const start = () => (isCard ? playCard(item) : act());
    const sub = isCard ? item.subtitle || KINDS[item.kind] : item.artist;
    const body = button("va-card-body", "", act,
      cover(item.cover, "♪", item.kind === "artist" ? "va-circle" : ""),
      element("span", { className: "va-name", textContent: item.title }),
      element("span", { className: "va-sub", textContent: sub }));
    body.title = item.title;
    return element("div", { className: "va-card" }, body,
      button("va-play va-card-play", `Play ${item.title}`, start, icon("play")));
  }

  function shelf(title, items, { wrap = false } = {}) {
    const songs = items.filter((item) => !KINDS[item.kind]);
    const row = element("div", { className: wrap ? "va-grid" : "va-shelf" }, ...items.map((item) => card(item, songs)));
    const scroll = (sign) => row.scrollBy({ left: sign * row.clientWidth * 0.9, behavior: "smooth" });
    const arrows = element("div", { className: "va-arrows" },
      button("va-round", `Scroll ${title} left`, () => scroll(-1), icon("back")),
      button("va-round", `Scroll ${title} right`, () => scroll(1), icon("forward")));
    arrows.hidden = true;
    const section = element("section", { className: "va-section" },
      element("div", { className: "va-section-head" }, element("h2", { textContent: title }), arrows), row);
    if (!wrap) new ResizeObserver(() => (arrows.hidden = row.scrollWidth <= row.clientWidth + 1)).observe(row);
    return section;
  }

  function note(text, retry) {
    const box = element("div", { className: "va-note" }, element("p", { textContent: text }));
    if (retry) {
      const again = button("va-chip", "", retry);
      again.textContent = "Try again";
      box.append(again);
    }
    return box;
  }

  // ---- Pages ----

  let renders = 0; // A reply for an earlier page is dropped.

  function render() {
    renders += 1;
    const page = current();
    view.replaceChildren();
    view.className = "va-view";
    view.style.removeProperty("--hue");
    main.style.removeProperty("--hue");
    if (page.name === "home") renderHome(renders);
    else if (page.name === "search") renderSearch(page, renders);
    else renderCollection(page, renders);
  }

  // Redraws after the library changed. Pages that only show hearts and a save
  // button are patched instead, so that they do not jump.
  function refresh(redraw) {
    if (root.hidden) return;
    if (redraw) {
      const top = scroller.scrollTop;
      render();
      scroller.scrollTop = top;
      return;
    }
    for (const node of view.querySelectorAll(".va-heart")) paintHeart(node);
    const save = view.querySelector(".va-save");
    if (save) paintSave(save);
  }

  function setTint(value) {
    view.classList.add("va-tinted");
    view.style.setProperty("--hue", value);
    main.style.setProperty("--hue", value);
  }

  // The Home page is drawn by home-page.js.
  function renderHome(request) {
    window.vdHome.render({
      view, element, button, icon, cover, likedCover, card, note, reason, list, hue,
      open, openCard, play, playCard, fetched,
      isCard: (item) => Boolean(KINDS[item.kind]),
      data: () => ({ library, account, spotify }),
      get playLiked() {
        return library.liked.length || spotifyLiked
          ? () => loadLikes().catch((error) => say(reason(error, "Your Spotify likes could not be loaded.")))
            .then(() => play(likedSongs(), 0, "liked"))
          : null;
      },
      retry: render,
    }, () => request === renders);
  }

  // search-page.js draws it.
  function renderSearch(page, request) {
    const text = page.query ?? "";
    window.vdSearchPage.render({ view, text, state: page,
      fetch: () => fetched(`search:${text.trim()}`, "yt_search", { query: text.trim() }),
      isCurrent: () => request === renders,
      rerender: () => {
        render();
        scroller.scrollTop = 0;
      },
      songTable, shelf, note, play, playCard, reason, mark });
  }

  // Liked songs, the user's own playlists, and albums, playlists and artists.
  async function renderCollection(page, request) {
    if (page.name === "liked") {
      drawCollection(page, { kind: "Playlist", title: "Liked Songs", songs: likedSongs(), art: likedCover(), tint: 250 });
      if (!spotifyLiked || spotifyLikes) return;
      const waiting = note(`Adding your Spotify likes. ${SPOTIFY_WAIT}`);
      waiting.setAttribute("role", "status");
      view.append(waiting);
      try {
        if ((await loadLikes()) && request === renders) refresh(true);
      } catch (error) {
        console.warn("yt_tracks failed:", error);
        if (request === renders) waiting.textContent = reason(error, "Your Spotify likes could not be loaded.");
      }
      return;
    }
    if (page.id.startsWith("local:")) {
      const playlist = playlistById(page.id);
      if (!playlist) return void view.append(note("This playlist was deleted."));
      drawCollection(page, { kind: "Playlist", title: playlist.name, songs: playlist.songs, playlist,
        art: cover(playlist.songs[0]?.cover), tint: hue(playlist.id) });
      return;
    }
    // artist-page.js draws Spotify's artists; if that fails, the page below does.
    if (page.id.startsWith("spotify:artist:")) {
      const waiting = note("Loading artist…");
      view.append(waiting);
      try {
        const data = await fetched(`artist:${page.id}`, "sp_artist", { id: page.id });
        if (request !== renders) return;
        waiting.remove();
        setTint(hue(data.name));
        window.vdArtistPage.render({ view, scroller, id: page.id, button, icon, cover, card, shelf, heart,
          songMenu, showMenu, play, toggle, time, shuffled, isSaved, toggleSaved, mark,
          context: () => queueContext }, data);
        scroller.scrollTop = page.scroll ?? 0;
        return;
      } catch (error) {
        if (request !== renders) return;
        console.warn("sp_artist failed:", error);
        view.replaceChildren();
        view.className = "va-view";
      }
    }
    const slow = isSpotify(page.id);
    const loading = note(slow ? SPOTIFY_WAIT : "Loading songs…");
    if (slow) {
      loading.classList.add("va-waiting");
      loading.setAttribute("role", "status");
      const title = (page.card ?? spotify.find((it) => it.id === page.id))?.title;
      if (title) loading.prepend(element("h2", { textContent: title }));
    }
    view.append(loading);
    try {
      const found = await tracks(page.id);
      if (request !== renders) return;
      const saved = page.card ?? library.saved.find((it) => it.id === page.id);
      const info = {
        id: page.id,
        kind: page.name,
        title: found?.title || saved?.title || "",
        subtitle: saved?.subtitle || found?.subtitle || "",
        cover: found?.cover || saved?.cover || "",
      };
      loading.remove();
      drawCollection(page, { kind: KINDS[page.name], title: info.title, subtitle: found?.subtitle || info.subtitle,
        songs: list(found?.songs), card: info, tint: hue(info.title),
        art: cover(info.cover, "♪", page.name === "artist" ? "va-circle" : "") });
    } catch (error) {
      if (request !== renders) return;
      console.warn("yt_tracks failed:", error);
      loading.replaceWith(note(reason(error, "The songs could not be loaded."), render));
    }
  }

  function paintSave(node) {
    const saved = isSaved(node.dataset.id);
    node.setAttribute("aria-pressed", String(saved));
    node.title = saved ? "Remove from Your Library" : "Save to Your Library";
    node.setAttribute("aria-label", node.title);
  }

  function rename(playlist, heading) {
    const input = element("input", { className: "va-rename", type: "text", value: playlist.name, maxLength: 100 });
    input.setAttribute("aria-label", "Playlist name");
    let done = false;
    const finish = (keep) => {
      if (done) return;
      done = true;
      const name = input.value.trim();
      if (keep && name) {
        playlist.name = name;
        changed();
      }
      if (input.isConnected) refresh(true);
    };
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter" && !event.isComposing) finish(true);
      else if (event.key === "Escape") finish(false);
    });
    input.addEventListener("blur", () => finish(true));
    heading.replaceWith(input);
    input.select();
  }

  function deletePlaylist(playlist) {
    library.playlists = library.playlists.filter((it) => it !== playlist);
    // No history entry may lead back to it.
    forget((page) => page.id === playlist.id);
    changed();
    route();
  }

  function drawCollection(page, data) {
    const { songs, playlist } = data;
    const context = page.name === "liked" ? "liked" : page.id;
    setTint(data.tint);

    const length = data.title.length > 40 ? "va-long" : data.title.length > 22 ? "va-medium" : "";
    const heading = element("h1", { className: length, textContent: data.title, title: data.title });
    if (playlist) {
      heading.classList.add("va-editable");
      heading.tabIndex = 0;
      heading.title = "Rename playlist";
      heading.addEventListener("click", () => rename(playlist, heading));
      heading.addEventListener("keydown", (event) => event.key === "Enter" && rename(playlist, heading));
    }
    const meta = [data.subtitle, songs.length ? total(songs) : ""].filter(Boolean).join(" • ");
    const hero = element("div", { className: "va-hero" }, data.art,
      element("div", { className: "va-heading" },
        element("p", { textContent: data.kind }), heading,
        element("p", { className: "va-meta", textContent: meta })));

    const actions = element("div", { className: "va-actions" });
    if (songs.length) {
      const big = button("va-play va-play-big", "Play", () => {
        if (queueContext === context) toggle();
        else play(songs, 0, context, data.card);
      }, icon("play"));
      big.dataset.context = context;
      actions.append(big, button("va-action", "Shuffle play", () => play(shuffled(songs), 0, context, data.card), icon("shuffle")));
    }
    if (data.card) {
      const save = button("va-action va-save", "", () => toggleSaved(data.card), icon("heart"));
      save.dataset.id = data.card.id;
      paintSave(save);
      actions.append(save);
    }
    if (playlist) {
      const more = button("va-action", "Playlist options", (event) => {
        event.stopPropagation();
        const box = more.getBoundingClientRect();
        showMenu(box.left, box.bottom + 4, [
          { label: "Rename", run: () => rename(playlist, view.querySelector(".va-heading h1")) },
          { label: "Delete playlist", stay: true, run: (item) => {
            if (item.dataset.sure) {
              closeMenu();
              deletePlaylist(playlist);
              return;
            }
            item.dataset.sure = "yes";
            item.textContent = "Click again to delete";
          } },
        ]);
      }, icon("more"));
      actions.append(more);
    }

    const table = songTable(songs, { context, card: data.card, playlist,
      art: page.name !== "album", album: page.name !== "album" });
    const none = note("No songs match your filter.");
    const apply = () => {
      const wanted = (page.filter ?? "").trim().toLowerCase();
      let shown = 0;
      for (const row of table.querySelectorAll(".va-row")) {
        const { title, artist, album } = row.song;
        row.hidden = Boolean(wanted) && ![title, artist, album].some((it) => it?.toLowerCase().includes(wanted));
        if (!row.hidden) shown += 1;
      }
      none.hidden = !wanted || shown > 0;
    };
    if (songs.length) {
      const filter = element("input", { type: "text", placeholder: "Filter", value: page.filter ?? "", spellcheck: false });
      filter.setAttribute("aria-label", "Filter songs");
      filter.addEventListener("input", () => {
        page.filter = filter.value;
        apply();
      });
      actions.append(element("label", { className: "va-filter" }, icon("search"), filter));
    }

    const empty = playlist ? "Add songs from the ••• menu on any song."
      : page.name === "liked" ? "Songs you save by pressing the heart appear here." : "No songs found.";
    view.append(hero, actions, ...(songs.length ? [table, none] : [note(empty)]));
    apply();
    mark();
  }

  // ---- Search box, scrolling and keys ----

  let searchTimer = 0;

  function runSearch() {
    clearTimeout(searchTimer);
    const text = query.value;
    const page = current();
    if (page.name !== "search") {
      if (text.trim()) open("search", { query: text });
      return;
    }
    if (page.query === text) return;
    page.query = text;
    render();
    scroller.scrollTop = 0;
  }

  function typed() {
    clear.hidden = !query.value;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(runSearch, SEARCH_DELAY_MS);
  }

  window.vdSearchPage.init({ input: query, play, openCard, cover, icon,
    look: (text) => fetched(`search:${text}`, "yt_search", { query: text }),
    open: () => open("search"),
    search: (text) => {
      query.value = text;
      clear.hidden = false;
      runSearch();
    } });

  query.addEventListener("input", typed);
  query.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.isComposing) runSearch();
  });
  query.addEventListener("focus", () => {
    if (current().name !== "search" && !query.value) open("search");
  });

  // The top bar takes on the page's colour as the content passes under it.
  function shade() {
    main.style.setProperty("--solid", String(Math.min(scroller.scrollTop / 200, 1)));
    main.classList.toggle("va-scrolled", scroller.scrollTop > 0);
  }

  scroller.addEventListener("scroll", () => {
    closeMenu();
    shade();
  }, { passive: true });

  root.addEventListener("keydown", (event) => {
    if (event.key === "Escape") closeMenu();
    else if (!event.ctrlKey && !event.altKey) event.stopPropagation(); // Typing stays here.
  });
  window.addEventListener("pointerdown", (event) => {
    if (menu && !menu.contains(event.target)) closeMenu();
  }, true);
  window.addEventListener("resize", closeMenu);
  window.addEventListener("keydown", (event) => {
    if (!event.altKey) return;
    const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (!step) return;
    event.preventDefault();
    move(step);
  });
  window.addEventListener("mouseup", (event) => {
    if (event.button === 3) back();
    else if (event.button === 4) forward();
  });

  window.vdApp = { go, back };
  window.vdLibrary = { isLiked, toggle: toggleLike };

  renderSidebar();
  route();
  loadAccount().then(offerSignIn);
  loadSpotify();
})();
