// Marks the page idle so a theme and the window can hide their controls.
(() => {
  const IDLE_MS = 3000;
  let timer = 0;

  function wake() {
    document.body.classList.remove("sd-idle");
    clearTimeout(timer);
    timer = setTimeout(() => document.body.classList.add("sd-idle"), IDLE_MS);
  }

  for (const type of ["pointermove", "pointerdown", "keydown"]) {
    window.addEventListener(type, wake, { passive: true });
  }
  wake();
})();
