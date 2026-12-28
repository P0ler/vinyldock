// Mirrors the cover art into a full-window backdrop.
(() => {
  const art = document.getElementById("art");
  const backdrop = document.createElement("img");
  backdrop.id = "backdrop";
  backdrop.alt = "";
  backdrop.hidden = true;
  document.body.prepend(backdrop);

  function sync() {
    const source = art.getAttribute("src");
    backdrop.hidden = art.hidden || !source;
    if (!backdrop.hidden) backdrop.src = source;
  }

  new MutationObserver(sync).observe(art, { attributeFilter: ["src", "hidden"] });
  sync();
})();
