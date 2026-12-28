// Gives the Studio and Share buttons icons, and tells the styles whether a song
// is playing. Load after studio.js and share.js, which make the buttons.
(() => {
  const ICONS = {
    "st-open": ["Studio", "M2 5h9 M14 5h2 M2 13h2 M7 13h9 M11 5a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0 M4 13a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0"],
    "vd-share-open": ["Share", "M9 11V2.5 M6 5.5l3-3 3 3 M5.5 8H4v8h10V8h-1.5"],
  };
  for (const [id, [label, path]] of Object.entries(ICONS)) {
    const button = document.getElementById(id);
    if (!button) continue;
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 18 18");
    svg.setAttribute("aria-hidden", "true");
    const line = document.createElementNS(svg.namespaceURI, "path");
    line.setAttribute("d", path);
    svg.append(line);
    button.title = label;
    button.setAttribute("aria-label", label);
    button.replaceChildren(svg);
  }

  const toggle = document.getElementById("toggle");
  window.addEventListener("vinyldock:track", ({ detail }) => {
    toggle.dataset.playing = String(Boolean(detail?.playing));
  });
})();
