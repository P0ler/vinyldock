// Keys inside the window, and the global shortcuts that need the page.
// Load last: it presses the buttons the other scripts create.
(() => {
  const { invoke } = window.__TAURI__.core;
  const { listen } = window.__TAURI__.event;

  // Disabled buttons ignore click(), so nothing happens with no song.
  const press = (selector) => document.querySelector(selector)?.click();

  function nextTheme() {
    const group = [...document.querySelectorAll("#vd-panel section")].find(
      (section) => section.querySelector("h2")?.textContent === "Themes",
    );
    const themes = [...(group?.querySelectorAll(".vd-choice") ?? [])];
    const current = themes.findIndex((button) => button.getAttribute("aria-pressed") === "true");
    themes[(current + 1) % themes.length]?.click();
  }

  listen("shortcut", ({ payload }) => {
    if (payload === "toggle-pill") press(".lyrics-toggle");
    else if (payload === "next-theme") nextTheme();
  }).catch((error) => console.warn("shortcut listen failed:", error));

  function fullscreen(exitOnly) {
    invoke("toggle_fullscreen", { exitOnly }).catch((error) => console.warn("fullscreen failed:", error));
  }

  // Someone tabbing to a button expects Space to press that button. After a
  // mouse click, Space should still mean play or pause.
  let tabbing = false;
  window.addEventListener("pointerdown", () => (tabbing = false), true);

  const keys = {
    Space: () => press("#toggle"),
    ArrowRight: () => press("#next"),
    ArrowLeft: () => press("#previous"),
    KeyF: () => fullscreen(false),
  };

  // Capture phase, so Escape sees an open panel before its own script closes it.
  window.addEventListener(
    "keydown",
    (event) => {
      if (event.key === "Tab") tabbing = true;
      if (document.querySelector("dialog[open]")) return; // Its own buttons and Escape come first.
      if (event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return;
      if (event.key === "Escape") {
        if (!document.querySelector('[role="dialog"]:not([hidden])')) fullscreen(true);
        return;
      }
      const action = keys[event.code];
      if (!action || event.target.closest?.("input, select, textarea, [contenteditable]")) return;
      if (event.target.closest?.("#vo-menu")) return; // Orbit's menu takes its own keys.
      // On the song bar the arrows move within the song, not between songs.
      if (event.code.startsWith("Arrow") && event.target.closest?.('[role="slider"]')) return;
      if (event.code === "Space" && event.target.closest?.("button")) {
        if (tabbing) return;
        event.target.blur(); // Otherwise releasing Space presses it as well.
      }
      event.preventDefault();
      if (!event.repeat) action();
    },
    true,
  );
})();
