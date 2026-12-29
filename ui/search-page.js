// The Search screen, laid out like Spotify's desktop app: "Browse all" tiles,
// recent searches under the box, and the results. app.js hands in its helpers.
(() => {
  const STORE_KEY = "vinyldock:searches";
  const KEEP = 8;
  const CATEGORIES = [
    ["Music", "#dc148c"], ["Podcasts", "#006450"], ["Live Events", "#8400e7"], ["Made For You", "#1e3264"],
    ["New Releases", "#608108"], ["Hindi", "#e8115b"], ["Punjabi", "#b02897"], ["Tamil", "#a56752"],
    ["Telugu", "#d84000"], ["Pop", "#477d95"], ["Hip-Hop", "#ba5d07"], ["Bollywood", "#e13300"],
    ["Charts", "#8d67ab"], ["Indie", "#e91429"], ["Trending", "#27856a"], ["Love", "#e61e32"],
    ["Mood", "#e1118c"], ["Party", "#537aa1"], ["Devotional", "#148a08"], ["Rock", "#006450"],
    ["Dance / Electronic", "#0d73ec"], ["Chill", "#d84000"], ["Workout", "#777777"], ["Sleep", "#1e3264"],
    ["Focus", "#503750"], ["K-pop", "#148a08"], ["Romance", "#8c1932"], ["Decades", "#7358ff"],
  ];
  const FILTERS = [["all", "All"], ["songs", "Songs"], ["artists", "Artists"], ["albums", "Albums"], ["playlists", "Playlists"]];
  const LABELS = { song: "Song", album: "Album", playlist: "Playlist", artist: "Artist" };

  let app = null; // What app.js gives init().

  const el = (tag, className, textContent) =>
    Object.assign(document.createElement(tag), { className, textContent: textContent ?? "" });

  // ---- Recent searches ----

  function recent() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORE_KEY));
      return Array.isArray(saved) ? saved.filter((entry) => entry?.item?.id) : [];
    } catch {
      return [];
    }
  }

  function save(entries) {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(entries.slice(0, KEEP)));
    } catch (error) {
      console.warn("The recent searches could not be saved:", error);
    }
  }

  const kindOf = (item) => (LABELS[item.kind] ? item.kind : "song");

  function subtitle(item) {
    const kind = kindOf(item);
    const by = kind === "song" ? item.artist : kind === "artist" ? "" : item.subtitle;
    return by && by !== LABELS[kind] ? `${LABELS[kind]} • ${by}` : LABELS[kind];
  }

  function remember(item) {
    if (item?.id) save([{ item }, ...recent().filter((entry) => entry.item.id !== item.id)]);
  }

  // ---- The box and its dropdown ----

  // options: { input, search(text), open(), play, openCard, cover, icon }
  function init(options) {
    app = options;
    const { input } = app;
    const box = input.closest(".va-search");
    const hint = el("kbd", "vs-hint", "Ctrl L");
    input.after(hint);
    const drop = el("div", "vs-drop");
    drop.hidden = true;
    box.append(drop);

    const close = () => (drop.hidden = true);

    function draw() {
      const entries = recent();
      drop.hidden = Boolean(input.value) || !entries.length || document.activeElement !== input;
      if (drop.hidden) return;
      const rows = entries.map(({ item }) => {
        const row = el("div", "vs-recent");
        const pick = el("button", "vs-pick");
        pick.type = "button";
        const names = el("span", "va-names");
        names.append(el("span", "va-name", item.title), el("span", "va-sub", subtitle(item)));
        pick.append(app.cover(item.cover, "♪", item.kind === "artist" ? "va-circle" : ""), names);
        pick.addEventListener("click", () => {
          remember(item);
          close();
          input.blur();
          if (kindOf(item) === "song") app.play([item], 0, `shelf:${item.id}`);
          else app.openCard(item);
        });
        const remove = el("button", "vs-remove");
        remove.type = "button";
        remove.setAttribute("aria-label", `Remove ${item.title} from recent searches`);
        remove.append(app.icon("close"));
        remove.addEventListener("click", () => {
          save(recent().filter((entry) => entry.item.id !== item.id));
          input.focus();
          draw();
        });
        row.append(pick, remove);
        return row;
      });
      drop.replaceChildren(el("h3", "", "Recent searches"), ...rows);
    }

    input.addEventListener("focus", draw);
    input.addEventListener("click", draw);
    input.addEventListener("input", draw);
    // A press inside the dropdown must not take the focus from the box.
    drop.addEventListener("mousedown", (event) => event.preventDefault());
    box.addEventListener("focusout", (event) => {
      if (!box.contains(event.relatedTarget)) close();
    });
    box.addEventListener("keydown", (event) => {
      if (event.key === "Escape") close();
    });
    window.addEventListener("keydown", (event) => {
      if (!event.ctrlKey || event.altKey || event.shiftKey || event.key.toLowerCase() !== "l") return;
      event.preventDefault();
      app.open();
      input.focus();
      input.select();
      draw();
    });
  }

  // ---- Browse all ----

  // Each tile wears the cover of the first playlist its search finds.
  const ART_KEY = "vinyldock:tiles";
  const AT_ONCE = 4;
  let covers = null;
  let busy = 0;
  const waiting = [];

  function savedCovers() {
    try {
      return JSON.parse(localStorage.getItem(ART_KEY)) ?? {};
    } catch {
      return {};
    }
  }

  function picture(art, url) {
    const image = el("img", "");
    image.alt = "";
    image.referrerPolicy = "no-referrer";
    image.src = url;
    art.replaceChildren(image);
  }

  async function next() {
    if (busy >= AT_ONCE || !waiting.length) return;
    busy += 1;
    const [name, art] = waiting.shift();
    try {
      const found = await app.look(name);
      const taken = new Set(Object.values(covers));
      const all = [...(found?.playlists ?? []), ...(found?.albums ?? [])].map((card) => card.cover).filter(Boolean);
      const url = all.find((cover) => !taken.has(cover)) ?? all[0];
      if (url) {
        covers[name] = url;
        picture(art, url);
        localStorage.setItem(ART_KEY, JSON.stringify(covers));
      }
    } catch (error) {
      console.warn(`No picture for ${name}:`, error);
    }
    busy -= 1;
    next();
  }

  function dress(name, art) {
    covers ??= savedCovers();
    if (covers[name]) return picture(art, covers[name]);
    waiting.push([name, art]);
    next();
  }

  function browse(view) {
    const grid = el("div", "vs-browse");
    waiting.length = 0;
    grid.append(...CATEGORIES.map(([name, colour]) => {
      const tile = el("button", "vs-category");
      tile.type = "button";
      tile.style.background = colour;
      const art = el("span", "vs-art");
      art.setAttribute("aria-hidden", "true");
      tile.append(el("span", "vs-title", name), art);
      tile.addEventListener("click", () => app.search(name));
      dress(name, art);
      return tile;
    }));
    view.append(el("h2", "vs-heading", "Browse all"), grid);
  }

  // ---- Results ----

  // Notes what was picked from a row of cards or songs.
  function watch(section, selector, items) {
    section.querySelectorAll(selector).forEach((node, index) => {
      node.addEventListener("click", () => remember(node.song ?? items[index]), true);
    });
    return section;
  }

  function topResult(found, text, page) {
    const wanted = text.toLowerCase();
    const named = (items) => items?.find((item) => item.title?.toLowerCase() === wanted);
    const item = named(found.artists) ?? named(found.songs) ?? found.songs?.[0]
      ?? found.artists?.[0] ?? found.albums?.[0] ?? found.playlists?.[0];
    const song = kindOf(item) === "song";
    const start = () => {
      remember(item);
      if (song) page.play([item], 0, `shelf:${item.id}`);
      else page.playCard(item);
    };
    const open = el("button", "vs-top-body");
    open.type = "button";
    open.append(app.cover(item.cover, "♪", item.kind === "artist" ? "va-circle" : ""),
      el("span", "vs-top-name", item.title), el("span", "va-sub", subtitle(item)));
    open.addEventListener("click", () => {
      if (song) return start();
      remember(item);
      app.openCard(item);
    });
    const play = el("button", "va-play vs-top-play");
    play.type = "button";
    play.setAttribute("aria-label", `Play ${item.title}`);
    play.append(app.icon("play"));
    play.addEventListener("click", start);
    const card = el("div", "vs-top-card");
    card.append(open, play);
    return card;
  }

  function section(title, ...children) {
    const node = el("section", "va-section");
    const head = el("div", "va-section-head");
    head.append(el("h2", "", title));
    node.append(head, ...children);
    return node;
  }

  // page: { view, text, state, fetch(), isCurrent(), rerender(), songTable, shelf,
  //   note, play, playCard, reason, mark() }
  async function render(page) {
    const { view, state } = page;
    const text = page.text.trim();
    if (!text) return browse(view);

    state.filter ??= "all";
    const chips = el("div", "va-chips va-filters");
    chips.append(...FILTERS.map(([id, label]) => {
      const chip = el("button", "va-chip", label);
      chip.type = "button";
      chip.setAttribute("aria-pressed", String(state.filter === id));
      chip.addEventListener("click", () => {
        state.filter = id;
        page.rerender();
      });
      return chip;
    }));
    const loading = page.note("Searching…");
    view.append(chips, loading);
    let found;
    try {
      found = (await page.fetch()) ?? {};
    } catch (error) {
      if (!page.isCurrent()) return;
      console.warn("The search failed:", error);
      loading.replaceWith(page.note(page.reason(error, "The search could not be done."), page.rerender));
      return;
    }
    if (!page.isCurrent()) return;

    const all = state.filter === "all";
    const songs = found.songs ?? [];
    const context = `search:${text}`;
    const sections = [];
    const any = FILTERS.slice(1).some(([id]) => found[id]?.length);
    if (all && any) {
      const top = el("div", "vs-top");
      top.append(section("Top result", topResult(found, text, page)));
      if (songs.length) {
        const table = page.songTable(songs.slice(0, 4), { context, header: false, album: false });
        top.append(watch(section("Songs", table), ".va-row", songs));
      }
      sections.push(top);
    }
    for (const [id, label] of FILTERS.slice(1)) {
      const items = found[id] ?? [];
      if ((!all && state.filter !== id) || !items.length) continue;
      if (id !== "songs") sections.push(watch(page.shelf(label, items, { wrap: !all }), ".va-card", items));
      else if (!all) {
        const table = page.songTable(items, { context, header: true, album: true });
        sections.push(watch(section(label, table), ".va-row", items));
      }
    }
    loading.replaceWith(...(sections.length ? sections : [page.note(`No results for “${text}”.`)]));
    page.mark();
  }

  window.vdSearchPage = { init, render };
})();
