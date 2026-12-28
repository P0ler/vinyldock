// Spotify Connect: play Spotify inside vinyldock. Load after video.js, so this
// section is the last one in the theme panel. Status is read only while the
// panel is open.
(() => {
  const panel = document.getElementById("vd-panel");
  if (!panel) return;

  const POLL_MS = 1000;
  const OFF = "Needs Spotify Premium.";

  let state = "off";
  let timer = 0;
  let busy = false; // A connect or disconnect is in flight.
  let actions = 0; // Lets a click win over an older status reply.
  let failure = ""; // Why the last click failed.

  const toggle = Object.assign(document.createElement("button"), {
    type: "button",
    className: "vd-choice",
    textContent: "Connect Spotify",
  });
  const heading = Object.assign(document.createElement("h2"), { textContent: "Spotify" });
  const grid = Object.assign(document.createElement("div"), { className: "vd-grid" });
  grid.append(toggle);
  const status = Object.assign(document.createElement("p"), { id: "vd-spotify-status", textContent: OFF });
  status.setAttribute("role", "status");
  const section = document.createElement("section");
  section.append(heading, grid, status);
  panel.append(section);

  // Fails as a rejected promise when the app or the command is missing.
  async function invoke(command) {
    return window.__TAURI__.core.invoke(command);
  }

  function show(next, message) {
    state = next;
    const on = state === "connecting" || state === "ready";
    const label = on ? "Disconnect" : "Connect Spotify";
    const text = {
      off: failure || OFF,
      connecting: message || "Connecting…",
      ready: "Pick “vinyldock” in Spotify’s device list.",
      error: message || "Spotify could not connect.",
    }[state];
    // Written only on change, so a screen reader is not told every second.
    if (toggle.textContent !== label) toggle.textContent = label;
    if (status.textContent !== text) status.textContent = text;
  }

  async function poll() {
    if (busy) return;
    const before = actions;
    try {
      const reply = await invoke("spotify_status");
      if (before !== actions) return;
      const known = ["off", "connecting", "ready", "error"].includes(reply?.state);
      show(known ? reply.state : "off", reply?.message);
    } catch (error) {
      // Keep what is shown; a click reports its own failure.
      console.debug("spotify status is unavailable:", error);
    }
  }

  toggle.addEventListener("click", async () => {
    if (busy) return;
    const connect = state === "off" || state === "error";
    busy = true;
    actions += 1;
    failure = "";
    try {
      await invoke(connect ? "spotify_connect" : "spotify_disconnect");
      show(connect ? "connecting" : "off");
    } catch (error) {
      console.warn("spotify command failed:", error);
      failure = connect ? "Spotify could not connect." : "Spotify could not disconnect.";
      show(connect ? "error" : state, failure);
      if (!connect) status.textContent = failure;
    }
    busy = false;
  });

  // The panel is shown and hidden through its hidden attribute.
  function watch() {
    clearInterval(timer);
    if (panel.hidden) return;
    poll();
    timer = setInterval(poll, POLL_MS);
  }

  new MutationObserver(watch).observe(panel, { attributeFilter: ["hidden"] });
  watch();
})();
