// Puts every app button in one row on the player bar, so the top of the window
// only has the window buttons. Load last, after the scripts that make them.
(() => {
  const bar = document.querySelector("main");
  const nav = document.createElement("div");
  nav.id = "vd-nav";
  const romanize = document.querySelector("main .lyrics");
  const ids = ["br-open", "lv-open", "st-open", "vd-share-open", "vd-open"];
  nav.append(...[romanize, ...ids.map((id) => document.getElementById(id))].filter(Boolean));
  bar.append(nav);
})();
