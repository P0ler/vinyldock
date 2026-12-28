// The floating pill: shows whatever line the main window says is being sung.
(() => {
  const { listen } = window.__TAURI__.event;
  const pill = document.getElementById("pill");
  const text = document.getElementById("pill-text");
  const title = document.getElementById("pill-title");

  listen("pill-line", ({ payload }) => {
    // With no line to show, the song title takes the main row.
    text.textContent = payload.text || payload.title || "vinyldock";
    title.textContent = payload.text ? payload.title : "";
    title.hidden = !title.textContent;
    pill.classList.toggle("paused", !payload.playing);
  }).catch((error) => {
    console.warn("pill-line listen failed:", error);
    text.textContent = "Lyrics unavailable";
  });
})();
