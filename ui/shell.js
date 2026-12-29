// Rearranges the frame app.js builds into the Spotify desktop layout: one black
// top bar over the library, the pages and any third column. Load after app.js.
(() => {
  const root = document.getElementById("app");
  const top = root?.querySelector(".va-top");
  const side = root?.querySelector(".va-side");
  if (!top || !side) return;

  const ICONS = {
    more: "M4.5 12h1.2 M11.4 12h1.2 M18.3 12h1.2",
    browse: "M5 9h14v11H5z M7 5.500h10 M5 13h4l1 2h4l1-2h4",
    expand: "M14 4h6v6 M20 4l-7 7 M10 20H4v-6 M4 20l7-7",
    search: "M10.5 4a6.5 6.5 0 1 0 0 13a6.5 6.5 0 0 0 0-13 M15.500 15.500 20 20",
    list: "M9 6h11 M9 12h11 M9 18h11 M4 6h1 M4 12h1 M4 18h1",
    plus: "M12 5v14 M5 12h14",
  };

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

  function element(tag, props = {}, ...children) {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children);
    return node;
  }

  function button(className, label, onClick, ...children) {
    const node = element("button", { type: "button", className, title: label }, ...children);
    node.setAttribute("aria-label", label);
    if (onClick) node.addEventListener("click", onClick);
    return node;
  }

  // ---- Top bar ----

  // The settings button becomes the "..." in the corner, keeping what it does.
  const dots = top.querySelector(".va-gear");
  dots.replaceChildren(icon("more"));
  const home = side.querySelector('[data-go="home"]');
  home.title = "Home";
  home.setAttribute("aria-label", "Home");
  const pill = top.querySelector(".va-search");
  pill.append(button("va-browse", "Browse", () => window.vdApp?.go("search"), icon("browse")));

  const left = element("div", { className: "va-top-left" }, dots, ...top.querySelectorAll(".va-history"));
  const centre = element("div", { className: "va-top-centre" }, home, pill);
  const right = element("div", { className: "va-spacer" }, top.querySelector(".va-account"));
  for (const node of [left, centre, right]) node.setAttribute("data-tauri-drag-region", "");
  top.replaceChildren(left, centre, right);
  root.prepend(top);
  side.querySelector(".va-side-nav").remove();

  // ---- Your Library ----

  const head = side.querySelector(".va-side-head");
  const create = head.querySelector("button");
  create.className = "va-create";
  create.title = "Create";
  create.setAttribute("aria-label", "Create a playlist");
  create.replaceChildren(icon("plus"), element("span", { textContent: "Create" }));
  const expand = button("va-round", "Expand Your Library", () => {
    const wide = root.classList.toggle("va-wide");
    expand.title = wide ? "Collapse Your Library" : "Expand Your Library";
    expand.setAttribute("aria-label", expand.title);
  }, icon("expand"));
  head.append(expand);

  const list = side.querySelector(".va-side-list");
  let alphabetical = false;
  const filter = element("input", { type: "text", className: "va-side-filter", placeholder: "Search in Your Library", hidden: true, spellcheck: false });
  filter.setAttribute("aria-label", "Search in Your Library");

  // Hides and reorders the rows app.js drew, without touching them.
  function arrange() {
    const wanted = filter.value.trim().toLocaleLowerCase();
    const rows = [...list.children];
    const name = (row) => row.querySelector(".va-name")?.textContent ?? "";
    const sorted = alphabetical ? [...rows].sort((a, b) => name(a).localeCompare(name(b))) : rows;
    for (const row of rows) {
      row.style.order = alphabetical ? sorted.indexOf(row) : "";
      row.hidden = Boolean(wanted) && !row.textContent.toLocaleLowerCase().includes(wanted);
    }
  }

  const find = button("va-round", "Search in Your Library", () => {
    filter.hidden = !filter.hidden;
    if (filter.hidden) filter.value = "";
    else filter.focus();
    arrange();
  }, icon("search"));
  const sortName = element("span", { textContent: "Recents" });
  const sort = button("va-sort", "Sort by", () => {
    alphabetical = !alphabetical;
    sortName.textContent = alphabetical ? "Alphabetical" : "Recents";
    arrange();
  }, sortName, icon("list"));
  filter.addEventListener("input", arrange);
  filter.addEventListener("keydown", (event) => event.key === "Escape" && find.click());
  list.before(element("div", { className: "va-side-tools" }, find, filter, sort));
  new MutationObserver(arrange).observe(list, { childList: true });
})();
