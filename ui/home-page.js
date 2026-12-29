// The Home page, laid out like Spotify's desktop app: chips, up to eight shortcut
// tiles, then rows of cards. app.js hands over its helpers in `app`.
(() => {
  const TILES = 8;
  // The liked list already has its own tile, under whichever name a service gives it.
  const isLikes = (it) => /:collection$|^(VL)?LL$/.test(it.id) || /^liked (songs|music)$/i.test(it.name ?? it.title ?? "");

  const isPodcast = (it) => it.kind === "show" || it.kind === "episode" || /^spotify:(show|episode):/.test(it.id);
  // Whether the chosen chip lets an item through.
  const shown = (it) => filter === "all" || isPodcast(it) === (filter === "podcasts");

  let app = null; // The helpers of the latest render.
  let filter = "all";
  const expanded = new Set(); // Titles of the shelves shown as grids.
  const colours = new Map(); // Picture address → its colour.
  let hovered = ""; // The latest tile pointed at.

  // ---- The colour wash ----

  // A picture's own colour, favouring its vivid parts. Fails for pictures that
  // may not be read back.
  function colourOf(url) {
    if (!colours.has(url)) {
      colours.set(url, new Promise((done) => {
        const image = new Image();
        image.crossOrigin = "anonymous";
        image.onerror = () => done(null);
        image.onload = () => {
          try {
            const canvas = Object.assign(document.createElement("canvas"), { width: 8, height: 8 });
            const paint = canvas.getContext("2d", { willReadFrequently: true });
            paint.drawImage(image, 0, 0, 8, 8);
            const data = paint.getImageData(0, 0, 8, 8).data;
            const sum = [0, 0, 0];
            let weights = 0;
            for (let i = 0; i < data.length; i += 4) {
              const rgb = [data[i], data[i + 1], data[i + 2]];
              const weight = Math.max(...rgb) - Math.min(...rgb) + 1;
              rgb.forEach((value, n) => (sum[n] += value * weight));
              weights += weight;
            }
            done(`rgb(${sum.map((value) => Math.round(value / weights)).join(" ")})`);
          } catch {
            done(null);
          }
        };
        image.src = url;
      }));
    }
    return colours.get(url);
  }

  async function wash(entry) {
    const page = app.view;
    hovered = entry.id;
    const fallback = entry.id === "liked" ? "#5038a0" : `hsl(${app.hue(entry.id)} 55% 38%)`;
    const colour = (entry.picture && (await colourOf(entry.picture))) || fallback;
    if (hovered === entry.id) page.style.setProperty("--wash", colour);
  }

  // ---- Shortcut tiles ----

  // Liked songs, then what was played or kept lately, then your playlists.
  function shortcuts() {
    const { library, account, spotify } = app.data();
    const entries = [{ id: "liked", name: "Liked Songs", art: app.likedCover, open: () => app.open("liked"),
      play: app.playLiked }];
    const seen = new Set(["liked"]);
    const add = (entry) => {
      if (entries.length < TILES && shown(entry) && !seen.has(entry.id) && !isLikes(entry)) entries.push(entry);
      seen.add(entry.id);
    };
    const addCard = (it) => add({ id: it.id, name: it.title, picture: it.cover,
      open: () => app.openCard(it), play: () => app.playCard(it) });
    library.recentCards.forEach(addCard);
    for (const song of library.recent.slice(0, 4)) {
      const start = () => app.play([song], 0, `shelf:${song.id}`);
      add({ id: song.id, name: song.title, picture: song.cover, open: start, play: start });
    }
    for (const playlist of library.playlists) {
      add({ id: playlist.id, name: playlist.name, picture: playlist.songs[0]?.cover,
        open: () => app.open("playlist", { id: playlist.id }),
        play: playlist.songs.length ? () => app.play(playlist.songs, 0, playlist.id) : null });
    }
    [...library.saved, ...account, ...spotify].forEach(addCard);
    // Liked Songs is music, and there is no podcast tile.
    return filter === "podcasts" ? [] : entries;
  }

  function tile(entry) {
    const art = entry.art ? entry.art() : app.cover(entry.picture);
    const node = app.element("div", { className: "hm-tile" },
      app.button("hm-tile-body", "", entry.open, art,
        app.element("span", { className: "va-name", textContent: entry.name })),
      entry.play ? app.button("va-play hm-tile-play", `Play ${entry.name}`, entry.play, app.icon("play")) : null);
    node.addEventListener("pointerenter", () => wash(entry));
    node.addEventListener("focusin", () => wash(entry));
    return node;
  }

  // Also called when playlists arrive after the page was drawn.
  function tiles() {
    const grid = app?.view.querySelector(".hm-tiles");
    if (!grid) return;
    const entries = shortcuts();
    const key = entries.map((it) => `${it.id} ${it.name} ${it.picture} ${Boolean(it.play)}`).join("\n");
    if (grid.dataset.key === key) return;
    grid.dataset.key = key;
    grid.hidden = !entries.length;
    grid.replaceChildren(...entries.map(tile));
    if (!entries.length) return;
    wash(entries[0]);
    grid.onpointerleave = () => wash(entries[0]);
  }

  // ---- Shelves ----

  function shelf(title, items) {
    const { element, button, icon } = app;
    const songs = items.filter((item) => !app.isCard(item));
    const row = element("div", { className: "hm-row" }, ...items.map((item) => app.card(item, songs)));
    const arrow = (sign, name, side) => button(`hm-arrow hm-${side}`, `Scroll ${title} ${side}`,
      () => row.scrollBy({ left: sign * row.clientWidth * 0.9, behavior: "smooth" }), icon(name));
    const left = arrow(-1, "back", "left");
    const right = arrow(1, "forward", "right");
    const all = button("hm-all", "", () => {
      if (!expanded.delete(title)) expanded.add(title);
      paint();
    });
    const update = () => {
      const open = expanded.has(title);
      left.hidden = open || row.scrollLeft <= 1;
      right.hidden = open || row.scrollLeft + row.clientWidth >= row.scrollWidth - 1;
      all.hidden = !open && row.scrollWidth <= row.clientWidth + 1;
    };
    const paint = () => {
      const open = expanded.has(title);
      row.classList.toggle("hm-grid", open);
      all.textContent = open ? "Show less" : "Show all";
      update();
    };
    paint();
    row.addEventListener("scroll", update, { passive: true });
    new ResizeObserver(update).observe(row);
    return element("section", { className: "va-section hm-section" },
      element("div", { className: "va-section-head" }, element("h2", { textContent: title }), all),
      element("div", { className: "hm-track" }, left, row, right));
  }

  // ---- The page ----

  async function render(helpers, fresh) {
    app = helpers;
    const { view, element, button, list } = app;
    view.classList.add("va-home");
    const body = element("div", {});
    const chips = [["all", "All"], ["music", "Music"], ["podcasts", "Podcasts"]].map(([id, label]) => {
      const chip = button("va-chip", "", () => {
        filter = id;
        view.replaceChildren();
        render(app, fresh);
      });
      chip.textContent = label;
      chip.setAttribute("aria-pressed", String(filter === id));
      return chip;
    });
    view.append(element("div", { className: "hm-wash", ariaHidden: "true" }),
      element("div", { className: "va-chips hm-chips" }, ...chips),
      element("div", { className: "hm-tiles" }), body);
    tiles();

    const recent = app.data().library.recent.filter(shown);
    if (recent.length) body.append(shelf("Recently played", recent.slice(0, 20)));
    const loading = app.note("Loading…");
    body.append(loading);
    try {
      const sections = await app.fetched("home", "yt_home");
      if (!fresh() || !body.isConnected) return;
      // A shelf the chip empties is left out.
      const shelves = list(sections)
        .map((section) => ({ title: section.title, items: list(section.items).filter(shown) }))
        .filter((section) => section.items.length);
      loading.replaceWith(...shelves.map((section) => shelf(section.title, section.items)));
      if (!shelves.length) body.append(app.note("Nothing to show yet. Search for something to play."));
    } catch (error) {
      if (!fresh() || !body.isConnected) return;
      console.warn("yt_home failed:", error);
      loading.replaceWith(app.note(app.reason(error, "Home could not be loaded."), app.retry));
    }
  }

  window.vdHome = { render, tiles };
})();
