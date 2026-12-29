// The right-hand "now playing" panel: the cover, the song, a peek at the lyrics
// and what comes next. Load after dock.js; it only listens to what lyrics.js,
// main.js and the queue already send.
(() => {
  const { invoke } = window.__TAURI__.core;
  const STORAGE_KEY = "vinyldock:nowpanel";
  const NEXT_SONGS = 10;
  const wide = window.matchMedia("(min-width: 1201px)");
  const art = document.getElementById("art");

  function element(tag, props = {}, ...children) {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children);
    return node;
  }
  const button = (className, title, run, ...children) => {
    const node = element("button", { type: "button", className, title }, ...children);
    node.setAttribute("aria-label", title);
    node.addEventListener("click", run);
    return node;
  };
  function icon(d) {
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 16 16");
    svg.setAttribute("aria-hidden", "true");
    const path = document.createElementNS(ns, "path");
    path.setAttribute("d", d);
    svg.append(path);
    return svg;
  }
  const CLOSE = "M3.5 3.5l9 9 M12.5 3.5l-9 9";
  const HEART = "M8 13.5S2 10 2 5.8C2 4 3.4 2.7 5 2.7c1.3 0 2.4.8 3 1.9.6-1.1 1.7-1.9 3-1.9 1.6 0 3 1.3 3 3.1 0 4.2-6 7.7-6 7.7z";
  const PANEL = "M2 2.5h12v11H2z M10 2.5v11";

  // ---- The panel ----

  const heading = element("h2");
  const cover = element("img", { alt: "", hidden: true });
  const title = element("p", { className: "np-title" });
  const artist = element("p", { className: "np-artist" });
  const heart = button("np-heart", "Save to Liked Songs", () => {
    const song = currentSong();
    if (!song) return;
    window.vdLibrary?.toggle(song);
    markHeart();
  }, icon(HEART));

  const now = element("p", { className: "np-line np-now" });
  const next = element("p", { className: "np-line" });
  const lyrics = button("np-lyrics", "Open lyrics", () => window.vdApp?.go("lyrics"),
    element("span", { className: "np-label", textContent: "Lyrics preview" }), now, next);

  const list = element("div", { className: "np-list" });
  const queue = element("section", { className: "np-queue" },
    element("h3", { textContent: "Next in queue" }), list);

  const panel = element("aside", { id: "np", hidden: true },
    element("header", {}, heading, button("np-close", "Hide now playing", () => setShown(false), icon(CLOSE))),
    element("div", { className: "np-body" },
      element("div", { className: "np-cover" }, cover),
      element("div", { className: "np-song" }, element("div", { className: "np-names" }, title, artist), heart),
      lyrics,
      queue));
  panel.setAttribute("aria-label", "Now playing");
  document.body.append(panel);

  // ---- Showing and hiding ----

  let track = null;
  let fullscreen = false;
  let shown = true;
  try {
    shown = localStorage.getItem(STORAGE_KEY) !== "0";
  } catch (error) {
    console.warn("now playing setting not read:", error);
  }

  const opener = button("np-toggle", "Now playing view", () => setShown(!shown), icon(PANEL));
  document.querySelector("#vd-bar .vdk-right")?.prepend(opener);

  function sync() {
    const app = document.getElementById("app");
    const on = Boolean(track) && shown && wide.matches && !fullscreen
      && document.body.dataset.page !== "lyrics" && Boolean(app) && !app.hidden;
    opener.setAttribute("aria-pressed", String(shown));
    document.body.classList.toggle("np-open", on);
    if (panel.hidden !== on) return;
    panel.hidden = !on;
    if (on) paint();
  }

  function setShown(value) {
    shown = value;
    try {
      localStorage.setItem(STORAGE_KEY, value ? "1" : "0");
    } catch (error) {
      console.warn("now playing setting not saved:", error);
    }
    sync();
  }

  async function readFullscreen() {
    fullscreen = await window.__TAURI__.window.getCurrentWindow().isFullscreen();
    sync();
  }
  const watchFullscreen = () => readFullscreen().catch((error) => console.warn("fullscreen not read:", error));
  window.addEventListener("resize", () => {
    sync();
    watchFullscreen();
  });
  new MutationObserver(sync).observe(document.body, { attributeFilter: ["data-page"] });
  const app = document.getElementById("app");
  if (app) new MutationObserver(sync).observe(app, { attributeFilter: ["hidden"] });

  // ---- Song and cover ----

  const songs = () => window.vdQueue?.songs ?? [];
  const same = (song) => song?.title === track?.title && song?.artist === track?.artist;

  // The player moves along the queue by itself, so prefer the song heard.
  function currentIndex() {
    const index = window.vdQueue?.index ?? -1;
    if (!track || same(songs()[index])) return index;
    const found = songs().findIndex(same);
    return found >= 0 ? found : songs()[index]?.title === track.title ? index : -1;
  }
  const currentSong = () => songs()[currentIndex()];

  function markHeart() {
    const song = currentSong();
    heart.hidden = !song || !window.vdLibrary;
    const liked = !heart.hidden && Boolean(window.vdLibrary.isLiked(song.id));
    heart.setAttribute("aria-pressed", String(liked));
    heart.title = liked ? "Remove from Liked Songs" : "Save to Liked Songs";
    heart.setAttribute("aria-label", heart.title);
  }

  function paintCover() {
    const source = art && !art.hidden ? art.getAttribute("src") : null;
    cover.hidden = !source;
    if (source && cover.getAttribute("src") !== source) cover.src = source;
    tint();
  }
  function tint() {
    const accent = window.VinylAccent?.[0];
    if (accent) panel.style.setProperty("--np-accent", accent.toLowerCase() === "#ffffff" ? "#777" : accent);
  }
  art?.addEventListener("load", paintCover);
  if (art) new MutationObserver(paintCover).observe(art, { attributeFilter: ["src", "hidden"] });

  // ---- Next in queue ----

  function row(song, index) {
    const thumb = element("span", { className: "np-thumb" });
    const source = song.cover || song.thumbnail;
    if (typeof source === "string" && source) thumb.append(element("img", { src: source, alt: "", loading: "lazy" }));
    return button("np-row", `Play ${song.title ?? ""}`, async () => {
      const all = songs();
      try {
        await invoke("youtube_play", { queue: all, index });
      } catch (error) {
        console.warn("youtube_play failed:", error);
        return;
      }
      window.vdQueue = { ...window.vdQueue, songs: all, index };
      window.dispatchEvent(new CustomEvent("vinyldock:queue"));
    }, thumb, element("span", { className: "np-names" },
      element("span", { className: "np-name", textContent: song.title ?? "" }),
      element("span", { className: "np-sub", textContent: song.artist ?? "" })));
  }

  function drawQueue() {
    const index = currentIndex();
    const coming = index < 0 ? [] : songs().slice(index + 1, index + 1 + NEXT_SONGS);
    queue.hidden = !coming.length;
    list.replaceChildren(...coming.map((song, i) => row(song, index + 1 + i)));
  }

  function paint() {
    if (!track) return;
    heading.textContent = track.album || track.title;
    title.textContent = track.title;
    artist.textContent = track.artist ?? "";
    paintCover();
    markHeart();
    drawQueue();
  }

  // ---- Lyrics preview ----

  let timed = [];

  function preview(first, second) {
    lyrics.hidden = !first;
    now.textContent = first;
    next.textContent = second;
  }
  const words = (line) => (line ? line.text.trim() || "♪" : "");

  // Without timings, lyrics.js still holds the plain lines.
  function untimed() {
    if (timed.length) return;
    const plain = document.querySelectorAll(".lyrics-panel .lyrics-line");
    preview(plain[0]?.textContent ?? "", plain[1]?.textContent ?? "");
  }

  window.addEventListener("vinyldock:lyrics", ({ detail }) => {
    timed = detail?.lines ?? [];
    if (timed.length) preview(words(timed[0]), words(timed[1]));
    // lyrics.js sends this just before it fills its panel.
    else queueMicrotask(untimed);
  });
  window.addEventListener("vinyldock:line", ({ detail }) => {
    if (!detail) return;
    const text = detail.text || "♪";
    if (now.textContent !== text || next.textContent !== detail.nextText) preview(text, detail.nextText);
  });

  // ---- What changes it ----

  let songKey = "";
  window.addEventListener("vinyldock:track", ({ detail }) => {
    track = detail?.title ? detail : null;
    const key = track ? JSON.stringify([track.title, track.artist, track.album]) : "";
    const changed = key !== songKey;
    songKey = key;
    sync();
    if (changed && !panel.hidden) paint();
    tint(); // wave.js picks the accent a moment after the cover.
  });
  window.addEventListener("vinyldock:queue", () => {
    if (panel.hidden) return;
    markHeart();
    drawQueue();
  });
  window.addEventListener("vinyldock:library", markHeart);

  preview("", "");
  queue.hidden = true;
  watchFullscreen();
})();
