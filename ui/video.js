// Optional video backdrop: a looping, muted video from the user's own disk,
// shown behind the themes. Load after themes.js: it adds to the theme panel.
// The CSP must allow "media-src 'self' blob:".
(() => {
  const panel = document.getElementById("vd-panel");
  if (!panel) return;

  const DB_NAME = "vinyldock-video";
  const STORE = "files";
  const KEY = "backdrop";
  // Bigger files still play, but are not copied into the app's storage.
  const KEEP_LIMIT = 500 * 1024 * 1024;

  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  let url = "";
  let picks = 0; // Lets a new pick or removal win over a slow restore.

  const video = Object.assign(document.createElement("video"), {
    id: "vd-video",
    muted: true,
    defaultMuted: true,
    loop: true,
    playsInline: true,
    preload: "auto",
    disablePictureInPicture: true,
    hidden: true,
  });
  video.setAttribute("aria-hidden", "true");
  video.tabIndex = -1;
  document.body.prepend(video);

  // ---- Controls ----

  function button(label, onClick) {
    const node = Object.assign(document.createElement("button"), {
      type: "button",
      className: "vd-choice",
      textContent: label,
    });
    node.addEventListener("click", onClick);
    return node;
  }

  const input = Object.assign(document.createElement("input"), { type: "file", accept: "video/*", hidden: true });
  const choose = button("Choose video", () => input.click());
  const remove = button("Remove video", clear);
  remove.disabled = true;

  const heading = Object.assign(document.createElement("h2"), { textContent: "Video backdrop" });
  const grid = Object.assign(document.createElement("div"), { className: "vd-grid" });
  grid.append(choose, remove);
  const status = Object.assign(document.createElement("p"), { id: "vd-video-status" });
  status.setAttribute("role", "status");
  const section = document.createElement("section");
  section.append(heading, grid, input, status);
  // The panel ends with its Close button.
  panel.insertBefore(section, panel.lastElementChild);

  // ---- Playback ----

  // Paused while the window is hidden or reduced motion is on (a still frame).
  function sync() {
    if (!url) return;
    if (document.hidden || reduced.matches) video.pause();
    else video.play().catch((error) => console.warn("video backdrop did not play:", error));
  }

  function unload() {
    video.pause();
    video.hidden = true;
    document.body.classList.remove("vd-has-video");
    video.removeAttribute("src");
    video.load();
    if (url) URL.revokeObjectURL(url);
    url = "";
  }

  function show(blob) {
    unload();
    url = URL.createObjectURL(blob);
    video.src = url;
    video.hidden = false;
    remove.disabled = false;
    sync();
  }

  video.addEventListener("loadeddata", () => document.body.classList.add("vd-has-video"));
  video.addEventListener("error", () => {
    if (!url) return; // Fired by unloading.
    unload();
    status.textContent = "This video cannot be played. Try an MP4 or WebM file.";
  });
  document.addEventListener("visibilitychange", sync);
  reduced.addEventListener("change", sync);

  // ---- Storage ----

  // Runs one request against the store and resolves when it has committed.
  function store(mode, request) {
    return new Promise((resolve, reject) => {
      const opening = indexedDB.open(DB_NAME, 1);
      opening.onupgradeneeded = () => opening.result.createObjectStore(STORE);
      opening.onerror = () => reject(opening.error);
      opening.onsuccess = () => {
        const db = opening.result;
        const transaction = db.transaction(STORE, mode);
        const result = request(transaction.objectStore(STORE));
        transaction.oncomplete = () => {
          db.close();
          resolve(result.result);
        };
        transaction.onabort = () => {
          db.close();
          reject(transaction.error);
        };
      };
    });
  }

  const forget = () => store("readwrite", (files) => files.delete(KEY));

  input.addEventListener("change", async () => {
    const file = input.files[0];
    input.value = ""; // So the same file can be picked again.
    if (!file) return;
    picks += 1;
    status.textContent = "";
    show(file);
    try {
      if (file.size > KEEP_LIMIT) {
        await forget();
        status.textContent = "Over 500 MB, so it will not be kept after a restart.";
      } else {
        await store("readwrite", (files) => files.put(file, KEY));
      }
    } catch (error) {
      console.warn("video backdrop was not saved:", error);
      status.textContent = "The video could not be saved for the next start.";
      // Do not bring an older video back on the next start.
      forget().catch(() => {});
    }
  });

  async function clear() {
    picks += 1;
    unload();
    remove.disabled = true;
    choose.focus(); // The focused button has just been disabled.
    status.textContent = "";
    try {
      await forget();
    } catch (error) {
      console.warn("video backdrop was not removed:", error);
      status.textContent = "The saved video could not be removed.";
    }
  }

  async function restore() {
    const before = picks;
    try {
      const blob = await store("readonly", (files) => files.get(KEY));
      if (blob && picks === before) show(blob);
    } catch (error) {
      console.warn("video backdrop was not restored:", error);
    }
  }

  restore();
})();
