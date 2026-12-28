// Stands in for the Windows title bar: a strip to drag by and three buttons.
(() => {
  const appWindow = window.__TAURI__.window.getCurrentWindow();

  const bar = document.createElement("div");
  bar.id = "tb-drag";
  bar.setAttribute("data-tauri-drag-region", "");

  const buttons = document.createElement("div");
  buttons.id = "tb-buttons";
  for (const [id, glyph, label, act] of [
    ["tb-min", "–", "Minimize", () => appWindow.minimize()],
    ["tb-max", "□", "Maximize", () => appWindow.toggleMaximize()],
    ["tb-close", "×", "Close to tray", () => appWindow.close()],
  ]) {
    const button = document.createElement("button");
    Object.assign(button, { id, type: "button", textContent: glyph, title: label });
    button.setAttribute("aria-label", label);
    button.addEventListener("click", act);
    buttons.append(button);
  }
  document.body.append(bar, buttons);
})();
