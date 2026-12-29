// A Spotify artist's page, laid out like Spotify's desktop app. app.js hands in
// its helpers, and falls back to the plain artist page if sp_artist fails.
(() => {
  const el = (tag, className, textContent) =>
    Object.assign(document.createElement(tag), { className, textContent: textContent ?? "" });
  const box = (tag, className, ...children) => {
    const node = el(tag, className);
    node.append(...children.filter(Boolean));
    return node;
  };
  const list = (value) => (Array.isArray(value) ? value : []);
  const count = (value) => {
    const number = Number(String(value ?? "").replace(/,/g, ""));
    return value && Number.isFinite(number) ? number.toLocaleString("en-US") : "";
  };
  const image = (src) => Object.assign(el("img", ""), { src, alt: "", loading: "lazy" });
  const section = (title, ...children) => box("section", "va-section", box("div", "va-section-head", el("h2", "", title)), ...children);

  function popular(app, songs) {
    if (!songs.length) return null;
    const rows = songs.slice(0, 10).map((song, index) => {
      const start = () => app.play(songs, index, app.id, app.saved);
      const more = app.button("va-more", `More options for ${song.title}`, (event) => {
        event.stopPropagation();
        const at = more.getBoundingClientRect();
        app.songMenu(at.right - 220, at.bottom + 4, song);
      }, app.icon("more"));
      const row = box("div", "va-row vp-row",
        box("span", "va-number", el("span", "va-index", String(index + 1)), app.icon("play"),
          box("span", "va-bars", el("i"), el("i"), el("i"))),
        box("span", "va-song", app.cover(song.cover),
          box("span", "va-names", el("span", "va-name", song.title), el("span", "va-sub", song.artist))),
        el("span", "vp-plays", count(song.plays)),
        app.heart(song),
        el("span", "va-time", app.time(song.duration)),
        more);
      row.tabIndex = 0;
      row.song = song;
      row.hidden = index >= 5;
      row.addEventListener("click", (event) => event.target.closest("button") || start());
      row.addEventListener("keydown", (event) => {
        if (event.target !== row || (event.key !== "Enter" && event.key !== " ")) return;
        event.preventDefault();
        start();
      });
      row.addEventListener("contextmenu", (event) => {
        event.preventDefault();
        app.songMenu(event.clientX, event.clientY, song);
      });
      return row;
    });
    const table = box("div", "va-table", ...rows);
    if (rows.length <= 5) return section("Popular", table);
    let open = false;
    const toggle = app.button("vp-more", "", () => {
      open = !open;
      rows.forEach((row, index) => (row.hidden = !open && index >= 5));
      toggle.textContent = open ? "Show less" : "See more";
    });
    toggle.textContent = "See more";
    return section("Popular", table, toggle);
  }

  function discography(app, data) {
    const groups = [["Popular releases", list(data.releases)], ["Albums", list(data.albums)],
      ["Singles and EPs", list(data.singles)]].filter(([, items]) => items.length);
    if (!groups.length) return null;
    let chosen = groups[0][1];
    let all = false;
    const row = el("div", "va-shelf");
    const fill = () => {
      row.className = all ? "va-grid" : "va-shelf";
      row.replaceChildren(...chosen.map((item) => app.card(item, [])));
    };
    const show = app.button("vp-more", "", () => {
      all = !all;
      show.textContent = all ? "Show less" : "Show all";
      fill();
    });
    show.textContent = "Show all";
    const chips = box("div", "vp-chips", ...groups.map(([name, items], index) => {
      const chip = app.button("va-chip", "", () => {
        chosen = items;
        for (const other of chips.children) other.setAttribute("aria-pressed", String(other === chip));
        fill();
      });
      chip.textContent = name;
      chip.setAttribute("aria-pressed", String(!index));
      return chip;
    }));
    fill();
    const made = section("Discography", chips, row);
    made.firstChild.append(show);
    return made;
  }

  function tour(concerts) {
    const tiles = concerts.map((show) => {
      // Read without its zone, so it shows the time at the venue, not here.
      const timed = String(show.date).includes("T");
      const date = new Date(timed ? String(show.date).slice(0, 16) : `${show.date}T00:00`);
      if (Number.isNaN(date.getTime())) return null;
      const day = date.toLocaleDateString("en-US", { weekday: "short" });
      const at = timed ? ` ${date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}` : "";
      return box("div", "vp-date",
        box("div", "vp-day", el("span", "", date.toLocaleDateString("en-US", { month: "short" })), el("strong", "", String(date.getDate()))),
        box("div", "vp-where", el("strong", "", show.city || show.title),
          el("span", "", [`${day}${at}`, show.venue].filter(Boolean).join(" • "))));
    }).filter(Boolean);
    return tiles.length ? section("On Tour", box("div", "vp-tour", ...tiles)) : null;
  }

  function about(app, data) {
    const bio = new DOMParser().parseFromString(data.bio || "", "text/html").body.textContent.trim();
    const listeners = count(data.listeners);
    if (!bio && !listeners) return null;
    const picture = data.header || data.avatar;
    const card = app.button("vp-about", `About ${data.name}`, () => card.classList.toggle("vp-open"),
      ...[picture ? image(picture) : null,
        box("span", "vp-about-text", listeners ? el("strong", "", `${listeners} monthly listeners`) : null,
          el("span", "vp-bio", bio))].filter(Boolean));
    card.removeAttribute("aria-label");
    return section("About", card);
  }

  function hero(data) {
    const listeners = count(data.listeners);
    const node = box("header", "vp-hero",
      data.header ? Object.assign(image(data.header), { className: "vp-banner", loading: "eager" }) : null,
      !data.header && data.avatar ? Object.assign(image(data.avatar), { className: "vp-avatar" }) : null,
      box("div", "vp-title",
        data.verified ? box("p", "vp-verified", el("i", "", "✓"), el("span", "", "Verified by Spotify")) : null,
        el("h1", data.name.length > 18 ? "vp-long" : "", data.name),
        listeners ? el("p", "", `${listeners} monthly listeners`) : null));
    node.classList.toggle("vp-wash", !data.header);
    return node;
  }

  // app: view, scroller, id, button, icon, cover, card, shelf, heart, songMenu,
  // play, toggle, time, shuffled, showMenu, context(), isSaved, toggleSaved, mark
  function render(app, data) {
    if (!data?.name) throw new Error("No artist came back.");
    const songs = list(data.popular);
    app.saved = { id: app.id, kind: "artist", title: data.name, subtitle: "", cover: data.avatar || "" };

    const actions = el("div", "va-actions");
    const sticky = el("div", "vp-sticky");
    const bar = box("div", "vp-bar");
    if (songs.length) {
      const big = app.button("va-play va-play-big", "Play", () => {
        if (app.context() === app.id) app.toggle();
        else app.play(songs, 0, app.id, app.saved);
      }, app.icon("play"));
      big.dataset.context = app.id;
      actions.append(big, app.button("va-action", "Shuffle play",
        () => app.play(app.shuffled(songs), 0, app.id, app.saved), app.icon("shuffle")));
      const small = app.button("va-play vp-small", "Play", () => big.click(), app.icon("play"));
      // app.mark() swaps the big button's icon; the small one follows.
      new MutationObserver(() => {
        small.replaceChildren(...[...big.childNodes].map((child) => child.cloneNode(true)));
        small.title = big.title;
        small.setAttribute("aria-label", big.title);
      }).observe(big, { childList: true });
      bar.append(small);
    }
    bar.append(el("strong", "", data.name));
    sticky.append(bar);

    const follow = app.button("vp-follow", "", () => flip());
    const paint = () => (follow.textContent = app.isSaved(app.id) ? "Following" : "Follow");
    const flip = () => {
      app.toggleSaved(app.saved);
      paint();
    };
    paint();
    const more = app.button("va-action", `More options for ${data.name}`, (event) => {
      event.stopPropagation();
      const at = more.getBoundingClientRect();
      app.showMenu(at.left, at.bottom + 4, [{ label: app.isSaved(app.id) ? "Unfollow" : "Follow", run: flip }]);
    }, app.icon("more"));
    actions.append(follow, more);

    const shelf = (title, items) => (list(items).length ? app.shelf(title, items) : null);
    app.view.classList.add("vp-artist");
    app.view.append(sticky, hero(data), box("div", "vp-body", ...[actions,
      popular(app, songs),
      discography(app, data),
      shelf(`Featuring ${data.name}`, data.featuring),
      shelf("Fans also like", data.related),
      tour(list(data.concerts)),
      about(app, data),
      shelf("Discovered on", data.discovered),
    ].filter(Boolean)));

    new IntersectionObserver(([entry]) => {
      sticky.classList.toggle("vp-on", !entry.isIntersecting && entry.boundingClientRect.top < 200);
    }, { root: app.scroller, rootMargin: "-128px 0px 0px 0px" }).observe(actions);
    app.mark();
  }

  window.vdArtistPage = { render };
})();
