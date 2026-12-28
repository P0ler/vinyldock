// Stands in for the Windows title bar: a strip to drag by and flat window
// controls in the corner, in the manner of Spotify's.
(() => {
  const appWindow = window.__TAURI__.window.getCurrentWindow();
  const ICONS = {
    min: "M1 6.5h11",
    max: "M1.5 1.5h10v10h-10z",
    restore: "M1.5 3.5h8v8h-8z M3.5 3.5v-2h8v8h-2",
    close: "M1.5 1.5l10 10 M11.5 1.5l-10 10",
    themes: "M2 2h5.5v5.5H2z M10.5 2H16v5.5h-5.5z M2 10.5h5.5V16H2z M10.5 10.5H16V16h-5.5z",
  };

  function icon(name, size) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", `0 0 ${size} ${size}`);
    svg.setAttribute("width", size);
    svg.setAttribute("height", size);
    svg.setAttribute("aria-hidden", "true");
    const path = document.createElementNS(svg.namespaceURI, "path");
    path.setAttribute("d", ICONS[name]);
    svg.append(path);
    return svg;
  }

  const bar = document.createElement("div");
  bar.id = "tb-drag";
  bar.setAttribute("data-tauri-drag-region", "");

  const buttons = document.createElement("div");
  buttons.id = "tb-buttons";
  const made = {};
  for (const [name, label, act] of [
    ["min", "Minimize", () => appWindow.minimize()],
    ["max", "Maximize", () => appWindow.toggleMaximize()],
    ["close", "Close to tray", () => appWindow.close()],
  ]) {
    const button = document.createElement("button");
    Object.assign(button, { id: `tb-${name}`, type: "button", title: label });
    button.setAttribute("aria-label", label);
    button.append(icon(name, 13));
    button.addEventListener("click", act);
    buttons.append((made[name] = button));
  }
  document.body.append(bar, buttons);

  // The picker's button (themes.js) becomes an icon beside the window controls.
  const themes = document.getElementById("vd-open");
  if (themes) {
    themes.title = "Themes";
    themes.setAttribute("aria-label", "Themes");
    themes.replaceChildren(icon("themes", 18));
  }

  // The middle button offers to restore while the window is maximized.
  async function sync() {
    const maximized = await appWindow.isMaximized();
    const label = maximized ? "Restore" : "Maximize";
    made.max.title = label;
    made.max.setAttribute("aria-label", label);
    made.max.replaceChildren(icon(maximized ? "restore" : "max", 13));
  }
  appWindow.onResized(sync);
  sync();
})();
