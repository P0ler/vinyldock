// Lyric share card: a 1080x1350 picture of the cover and the line being sung.
// Listens for "vinyldock:track" and "vinyldock:line"; reads the cover from #art.
(() => {
  const W = 1080;
  const H = 1350;
  const EDGE = 90;
  const SANS = "'Segoe UI Variable Display', 'Segoe UI', sans-serif";
  const SERIF = "Georgia, 'Times New Roman', serif";

  let track = null;
  let trackKey = "";
  let line = ""; // The last words sung in this song, kept through short gaps.
  let blob = null;
  let fileName = "vinyldock.png";
  let renderId = 0;

  window.addEventListener("vinyldock:track", ({ detail }) => {
    track = detail?.title ? detail : null;
    const key = track ? JSON.stringify([track.title, track.artist]) : "";
    if (key !== trackKey) {
      trackKey = key;
      line = "";
    }
  });
  window.addEventListener("vinyldock:line", ({ detail }) => {
    if (detail?.text) line = detail.text;
  });

  function element(tag, props = {}, ...children) {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children);
    return node;
  }

  const open = element("button", { id: "vd-share-open", type: "button", textContent: "Share" });
  const canvas = element("canvas", { id: "vd-share-card", width: W, height: H });
  canvas.setAttribute("role", "img");
  const copy = element("button", { type: "button", textContent: "Copy image" });
  const save = element("button", { type: "button", textContent: "Save PNG" });
  const close = element("button", { type: "button", textContent: "Close" });
  const status = element("p", { id: "vd-share-status" });
  status.setAttribute("role", "status");
  const dialog = element(
    "dialog",
    { id: "vd-share" },
    canvas,
    element("div", { className: "vd-share-actions" }, copy, save, close),
    status
  );
  dialog.setAttribute("aria-label", "Share card");
  document.body.append(open, dialog);

  // ---- Drawing ----

  async function loadArt() {
    const art = document.getElementById("art");
    const source = art && !art.hidden ? art.getAttribute("src") : "";
    if (!source) return null;
    const image = new Image();
    image.src = source;
    try {
      await image.decode();
      return image;
    } catch {
      return null; // A cover that will not decode: draw the card without it.
    }
  }

  // Fills a box with the middle of the picture, like object-fit: cover.
  function cover(ctx, image, x, y, w, h) {
    const scale = Math.max(w / image.naturalWidth, h / image.naturalHeight);
    const sw = w / scale;
    const sh = h / scale;
    ctx.drawImage(image, (image.naturalWidth - sw) / 2, (image.naturalHeight - sh) / 2, sw, sh, x, y, w, h);
  }

  function circle(ctx, x, y, r) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
  }

  // Breaks text into lines no wider than max. Long unspaced runs break anywhere.
  function wrap(ctx, text, max) {
    const rows = [];
    let row = "";
    for (const word of text.split(/\s+/).filter(Boolean)) {
      const joined = row ? `${row} ${word}` : word;
      if (ctx.measureText(joined).width <= max) {
        row = joined;
        continue;
      }
      if (row) rows.push(row);
      row = "";
      for (const letter of word) {
        if (row && ctx.measureText(row + letter).width > max) {
          rows.push(row);
          row = "";
        }
        row += letter;
      }
    }
    if (row) rows.push(row);
    return rows;
  }

  function shorten(ctx, text, max) {
    if (ctx.measureText(text).width <= max) return text;
    const letters = [...text];
    while (letters.length && ctx.measureText(`${letters.join("")}…`).width > max) letters.pop();
    return `${letters.join("").trimEnd()}…`;
  }

  function drawBackground(ctx, image, accent) {
    ctx.fillStyle = "#17121f";
    ctx.fillRect(0, 0, W, H);
    if (image) {
      ctx.filter = "blur(60px) saturate(1.35)";
      cover(ctx, image, -160, -160, W + 320, H + 320); // Overscan hides the faded blur edge.
      ctx.filter = "none";
    } else {
      const glow = ctx.createRadialGradient(W * 0.75, H * 0.2, 0, W * 0.75, H * 0.2, H * 0.8);
      glow.addColorStop(0, accent);
      glow.addColorStop(1, "#17121f");
      ctx.globalAlpha = 0.55;
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, W, H);
      ctx.globalAlpha = 1;
    }
    const shade = ctx.createLinearGradient(0, 0, 0, H);
    shade.addColorStop(0, "#0000004d");
    shade.addColorStop(0.45, "#0000008c");
    shade.addColorStop(1, "#000000c7");
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, W, H);
  }

  // A square sleeve with the record sliding out of its right side.
  function drawSleeve(ctx, image, accent) {
    const size = 330;
    const cx = EDGE + size + 55;
    const cy = EDGE + size / 2;
    const r = size / 2 - 8;

    ctx.save();
    ctx.shadowColor = "#000000a6";
    ctx.shadowBlur = 40;
    ctx.shadowOffsetY = 16;
    ctx.fillStyle = "#0e0c11";
    circle(ctx, cx, cy, r);
    ctx.fill();
    ctx.restore();

    ctx.strokeStyle = "#ffffff14";
    ctx.lineWidth = 1.5;
    for (let groove = r - 10; groove > 62; groove -= 9) {
      circle(ctx, cx, cy, groove);
      ctx.stroke();
    }
    ctx.fillStyle = accent;
    circle(ctx, cx, cy, 52);
    ctx.fill();
    ctx.fillStyle = "#0e0c11";
    circle(ctx, cx, cy, 8);
    ctx.fill();

    ctx.save();
    ctx.shadowColor = "#000000b3";
    ctx.shadowBlur = 44;
    ctx.shadowOffsetY = 18;
    ctx.beginPath();
    ctx.roundRect(EDGE, EDGE, size, size, 18);
    ctx.fillStyle = "#2a2536";
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.beginPath();
    ctx.roundRect(EDGE, EDGE, size, size, 18);
    ctx.clip();
    if (image) {
      cover(ctx, image, EDGE, EDGE, size, size);
    } else {
      ctx.fillStyle = accent;
      ctx.font = `160px ${SERIF}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("♪", EDGE + size / 2, cy);
    }
    ctx.restore();
  }

  // The words, as large as they can be while fitting between sleeve and footer.
  function drawWords(ctx, words, accent) {
    const top = 500;
    const bottom = 1080;
    const max = W - EDGE * 2;
    ctx.textAlign = "left";
    ctx.textBaseline = "top";

    let size = 96;
    let rows = [];
    for (; size >= 40; size -= 4) {
      ctx.font = `600 ${size}px ${SERIF}`;
      rows = wrap(ctx, words, max);
      if (rows.length * size * 1.22 <= bottom - top) break;
    }
    size = Math.max(size, 40);
    const step = size * 1.22;
    const fit = Math.floor((bottom - top) / step);
    if (rows.length > fit) {
      rows = rows.slice(0, fit);
      rows[fit - 1] = shorten(ctx, `${rows[fit - 1]}…`, max);
    }

    const y = top + (bottom - top - rows.length * step) / 2;
    ctx.fillStyle = accent;
    ctx.fillRect(EDGE, y - 44, 96, 10);
    ctx.fillStyle = "#ffffff";
    ctx.shadowColor = "#00000080";
    ctx.shadowBlur = 18;
    rows.forEach((row, i) => ctx.fillText(row, EDGE, y + i * step));
    ctx.shadowBlur = 0;
    ctx.shadowColor = "transparent";
  }

  function drawFooter(ctx, title, artist, accent) {
    const max = W - EDGE * 2;
    ctx.fillStyle = "#ffffff33";
    ctx.fillRect(EDGE, 1130, max, 2);

    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    ctx.fillStyle = "#ffffff";
    ctx.font = `700 46px ${SANS}`;
    ctx.fillText(shorten(ctx, title, max), EDGE, 1202);
    ctx.fillStyle = "#ffffffb8";
    ctx.font = `32px ${SANS}`;
    ctx.fillText(shorten(ctx, artist, max - 240), EDGE, 1254);

    ctx.textAlign = "right";
    ctx.fillStyle = accent;
    ctx.font = `600 26px ${SANS}`;
    ctx.fillText("vinyldock", W - EDGE, 1254);
  }

  // ---- Actions ----

  async function render() {
    const id = ++renderId;
    blob = null;
    copy.disabled = save.disabled = true;
    status.textContent = "Making the card…";

    // Take the song and the words together, before waiting on the cover.
    const title = track?.title || "Nothing playing";
    const artist = track?.artist || "";
    const words = line;
    const image = await loadArt();
    if (id !== renderId) return;

    // Quiet Paper's accent is near black, which vanishes on the dark card.
    const themed = getComputedStyle(document.body).getPropertyValue("--accent").trim();
    const accent = document.body.dataset.theme === "paper" ? "#ff7a59" : themed || "#ff7a59";
    const ctx = canvas.getContext("2d");
    ctx.clearRect(0, 0, W, H);
    drawBackground(ctx, image, accent);
    drawSleeve(ctx, image, accent);
    drawWords(ctx, words || "♪", accent);
    drawFooter(ctx, title, artist, accent);
    canvas.setAttribute("aria-label", `${words || "No lyric line"}. ${title}${artist ? `, ${artist}` : ""}`);

    const safe = `${artist} ${title}`.replace(/[<>:"/\\|?*\x00-\x1f]+/g, " ").replace(/\s+/g, " ").trim();
    fileName = `vinyldock - ${safe.slice(0, 80)}.png`;

    const made = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
    if (id !== renderId) return;
    blob = made;
    copy.disabled = save.disabled = !blob;
    if (!blob) status.textContent = "Could not make the picture.";
    else status.textContent = words ? "" : "No synced lyric line yet, so the card shows a note.";
  }

  open.addEventListener("click", () => {
    if (dialog.open) return;
    dialog.showModal();
    render().catch((error) => {
      console.warn("share card failed:", error);
      status.textContent = "Could not make the card.";
    });
  });
  close.addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => {
    renderId += 1;
    blob = null;
  });

  // The picture is made in advance so the write happens directly on the click.
  copy.addEventListener("click", async () => {
    if (!blob) return;
    try {
      await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
      status.textContent = "Image copied.";
    } catch (error) {
      console.warn("copy failed:", error);
      status.textContent = "Could not copy the image. Try Save PNG.";
    }
  });

  save.addEventListener("click", () => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const link = element("a", { href: url, download: fileName });
    dialog.append(link); // Inside the dialog: the rest of the page is inert while it is open.
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    status.textContent = "Saving to your downloads.";
  });
})();
