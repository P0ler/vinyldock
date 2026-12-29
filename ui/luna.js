// Luna: the line being sung on the left, the cover glowing on the right, over
// grey smoke that now and then gives way to a mirror ball. Load before themes.js.
(() => {
  const FONT = '"Segoe UI Variable Display", "Segoe UI", "Arial", sans-serif';
  const LINE_IN_MS = 380;
  const SWITCH_MS = 800;
  const SCENE_MS = 9000; // About how long each backdrop stays.
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");

  const clamp = (t) => Math.min(Math.max(t, 0), 1);
  const ease = (t) => 1 - (1 - clamp(t)) ** 3;
  const noise = (n) => {
    const x = Math.sin(n * 127.1 + 11.7) * 43758.5453;
    return x - Math.floor(x);
  };

  let line = null; // { text, words, startMs, endMs, positionMs, playing, nextText }
  let before = ""; // The line sung last.
  let receivedAt = 0;
  let lineAt = 0;
  const heard = new Set(); // Lines of this song, so a chorus coming back is known.
  let party = false;
  let partyAt = -1e9;

  window.addEventListener("vinyldock:line", ({ detail }) => {
    const next = detail?.text ? detail : null;
    receivedAt = performance.now();
    if (next && next.startMs !== line?.startMs) {
      before = line?.text ?? "";
      lineAt = receivedAt;
      // The ball comes out for a line heard before, and otherwise by turns.
      const wanted = heard.has(next.text) || Math.floor(next.startMs / SCENE_MS) % 2 === 1;
      heard.add(next.text);
      if (wanted !== party) {
        party = wanted;
        partyAt = receivedAt;
      }
    }
    line = next;
  });

  let song = "";
  window.addEventListener("vinyldock:track", ({ detail }) => {
    const name = detail ? `${detail.title}|${detail.artist}` : "";
    if (!name || name === song) return;
    song = name;
    heard.clear();
    before = "";
    party = false;
  });

  // ---- Backdrops ----

  // Drawn small and stretched, which blurs it for nothing.
  const small = document.createElement("canvas");
  small.width = 192;
  small.height = 108;
  const smokeCtx = small.getContext("2d");

  function smoke(ctx, w, h, time) {
    const s = smokeCtx;
    const [sw, sh] = [small.width, small.height];
    s.globalAlpha = 1;
    s.fillStyle = "#17171a";
    s.fillRect(0, 0, sw, sh);
    s.lineCap = "round";
    s.filter = "none";
    s.fillRect(0, 0, sw, sh);
    s.filter = "blur(2.5px)";
    // Folds of pale cloth, wide and faint under narrow and brighter.
    for (let i = 0; i < 22; i += 1) {
      const wide = i < 9;
      const y = noise(i) * sh * 1.4 - sh * 0.2;
      const sway = (k) => Math.sin(time * (0.12 + noise(i + k) * 0.22) + noise(i + k + 7) * 6.3) * sh * 0.34;
      s.strokeStyle = noise(i + 2) < 0.28 ? "#000" : "#e8e8ee";
      s.globalAlpha = wide ? 0.05 : 0.09;
      s.lineWidth = wide ? 18 + noise(i + 3) * 16 : 2 + noise(i + 3) * 6;
      s.beginPath();
      s.moveTo(-20, y + sway(1));
      s.bezierCurveTo(sw * 0.3, y + sway(2) * 1.7, sw * 0.65, y + sway(3) * 1.7, sw + 20, y + sway(4));
      s.stroke();
    }
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(small, 0, 0, w, h);
  }

  const TINTS = ["#ffffff", "#cdb8ff", "#8fe3ff", "#ff9fdc", "#ffe9a8", "#7a6bd6"];

  function mirrorBall(ctx, w, h, time) {
    ctx.fillStyle = "#07040d";
    ctx.fillRect(0, 0, w, h);
    const cx = w * 0.34;
    const cy = h * 0.14;
    const r = Math.min(w, h) * 0.11;

    // Spots of light thrown round the room.
    for (let i = 0; i < 300; i += 1) {
      const far = r * 1.25 + noise(i) * Math.max(w, h) * 0.75;
      const angle = noise(i + 1) * Math.PI * 2 + time * 0.11;
      const x = cx + Math.cos(angle) * far;
      const y = cy + Math.sin(angle) * far * 0.62;
      const size = 3 + noise(i + 2) * 12 * (far / (w * 0.5));
      ctx.globalAlpha = 0.25 + 0.7 * Math.abs(Math.sin(time * (0.8 + noise(i + 3)) + i));
      ctx.fillStyle = TINTS[i % TINTS.length];
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(angle);
      ctx.fillRect(-size / 2, -size / 4, size, size / 2);
      ctx.restore();
    }

    // The ball: rows of tiles, turning.
    ctx.globalAlpha = 1;
    ctx.strokeStyle = "#b9b2d055";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx, 0);
    ctx.lineTo(cx, cy - r);
    ctx.stroke();
    const rows = 13;
    for (let row = 0; row < rows; row += 1) {
      const top = -Math.PI / 2 + (row * Math.PI) / rows;
      const bottom = top + Math.PI / rows;
      const [y0, y1] = [Math.sin(top) * r, Math.sin(bottom) * r];
      const half = Math.cos((top + bottom) / 2) * r;
      const count = Math.max(6, Math.round((half / r) * 24));
      for (let i = 0; i < count; i += 1) {
        const a = (i / count) * Math.PI * 2 + time * 0.45;
        const b = a + (Math.PI * 2) / count;
        const mid = (a + b) / 2;
        if (Math.cos(mid) <= 0) continue; // The far side.
        const id = row * 37 + i;
        const flash = Math.max(0, Math.sin(time * 2.4 + noise(id) * 40)) ** 8;
        const light = 16 + Math.cos(mid - 0.6) * 34 + noise(id + 5) * 16 + flash * 45;
        ctx.fillStyle = `hsl(${250 + noise(id + 9) * 90} ${28 + flash * 40}% ${Math.min(light, 94)}%)`;
        const x0 = Math.sin(a) * half;
        const x1 = Math.sin(b) * half;
        ctx.fillRect(cx + x0 + 0.6, cy + y0 + 0.6, Math.max(x1 - x0 - 1.2, 0), Math.max(y1 - y0 - 1.2, 0));
      }
    }

    // Purple light on the floor.
    const floor = ctx.createLinearGradient(0, h * 0.68, 0, h);
    floor.addColorStop(0, "rgba(120,70,220,0)");
    floor.addColorStop(1, "rgba(140,90,240,0.5)");
    ctx.fillStyle = floor;
    ctx.fillRect(0, h * 0.68, w, h * 0.32);
    ctx.fillStyle = "#d7c2ff";
    for (let i = 0; i < 70; i += 1) {
      const depth = noise(i + 40);
      const x = ((((noise(i + 41) * w + time * (8 + depth * 30)) % w) + w) % w);
      ctx.globalAlpha = 0.15 + 0.45 * depth;
      ctx.fillRect(x, h * (0.76 + 0.22 * depth), 3 + depth * 14, 1 + depth * 2.5);
    }
    ctx.globalAlpha = 1;
  }

  // ---- The cover ----

  function cover(ctx, w, h) {
    const art = document.getElementById("art");
    const side = Math.min(h * 0.54, w * 0.32);
    const x = w * 0.77 - side / 2;
    const y = h * 0.47 - side / 2;
    const round = side * 0.045;
    ctx.save();
    ctx.shadowColor = "rgba(255,255,255,0.95)";
    ctx.fillStyle = "#1b1b1f";
    for (const blur of [side * 0.3, side * 0.14, side * 0.05]) {
      ctx.shadowBlur = blur;
      ctx.beginPath();
      ctx.roundRect(x, y, side, side, round);
      ctx.fill();
    }
    ctx.shadowColor = "transparent";
    ctx.beginPath();
    ctx.roundRect(x, y, side, side, round);
    ctx.clip();
    if (art && !art.hidden && art.complete && art.naturalWidth) {
      const cut = Math.min(art.naturalWidth, art.naturalHeight);
      ctx.drawImage(art, (art.naturalWidth - cut) / 2, (art.naturalHeight - cut) / 2, cut, cut, x, y, side, side);
    } else {
      ctx.fillStyle = "#ffffff99";
      ctx.font = `600 ${side * 0.3}px ${FONT}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("♪", x + side / 2, y + side / 2);
    }
    ctx.restore();
  }

  // ---- The words ----

  // Rows of word numbers no wider than `width`.
  function wrap(ctx, texts, width) {
    const rows = [[]];
    texts.forEach((text, i) => {
      const row = rows[rows.length - 1];
      const wider = [...row.map((j) => texts[j]), text].join(" ");
      if (row.length && ctx.measureText(wider).width > width) rows.push([i]);
      else row.push(i);
    });
    return rows;
  }

  // Each word of the line and when it starts, in ms from the line's start.
  // Without word timings the starts are guessed from the letters.
  function words() {
    if (line.words?.length) {
      return line.words
        .map((word) => ({ text: word.text.trim(), at: word.timeMs - line.startMs }))
        .filter((word) => word.text);
    }
    const list = line.text.split(/\s+/).filter(Boolean);
    const total = list.reduce((sum, text) => sum + text.length + 1.5, 0);
    const span = Math.max(Math.min(line.endMs - line.startMs, total * 115), 1);
    let done = 0;
    return list.map((text) => {
      const word = { text, at: (done / total) * span };
      done += text.length + 1.5;
      return word;
    });
  }

  // A neighbouring line: small, faint and out of focus.
  function aside(ctx, text, x, y, size, width, alpha, upward) {
    if (!text) return;
    ctx.save();
    ctx.font = `700 ${size}px ${FONT}`;
    ctx.filter = `blur(${size * 0.055}px)`;
    ctx.fillStyle = "#fff";
    ctx.globalAlpha = alpha;
    const texts = text.split(/\s+/);
    const rows = wrap(ctx, texts, width).slice(0, 2);
    rows.forEach((row, r) => {
      const at = upward ? r - (rows.length - 1) : r;
      ctx.fillText(row.map((i) => texts[i]).join(" "), x, y + at * size * 1.15);
    });
    ctx.restore();
  }

  function lyrics(ctx, w, h, now, glitter) {
    const x = w * 0.34;
    const y = h * 0.47;
    const width = w * 0.5;
    const list = words();
    const texts = list.map((word) => word.text);
    let size = Math.min(w * 0.052, h * 0.105);
    let rows;
    for (;;) {
      ctx.font = `800 ${size}px ${FONT}`;
      rows = wrap(ctx, texts, width);
      if (rows.length <= 3 || size <= 20) break;
      size *= 0.92;
    }
    const arrived = reduced.matches ? 1 : ease((now - lineAt) / LINE_IN_MS);
    const elapsed = line.positionMs - line.startMs + (line.playing ? now - receivedAt : 0);
    const gap = size * 1.14;
    const half = (rows.length * gap) / 2;
    const lift = (1 - arrived) * size * 1.3;

    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    aside(ctx, before, x, y - half - size * 0.55 + lift, size * 0.52, width * 0.8, 0.34 * arrived, true);
    aside(ctx, line.nextText, x, y + half + size * 0.55 + lift, size * 0.52, width * 0.8, 0.3 * arrived, false);

    // In the party the letters take on the colours of the lights.
    let fill = "#fff";
    if (glitter) {
      fill = ctx.createLinearGradient(x - width / 2, y - half, x + width / 2, y + half);
      ["#ffffff", "#c9a8ff", "#ffffff", "#8fe3ff", "#ffb3e1", "#ffffff"].forEach((c, i) => fill.addColorStop(i / 5, c));
    }
    ctx.textAlign = "left";
    ctx.font = `800 ${size}px ${FONT}`;
    const space = ctx.measureText(" ").width;
    rows.forEach((row, r) => {
      let left = x - ctx.measureText(row.map((i) => texts[i]).join(" ")).width / 2;
      const rowY = y - half + (r + 0.5) * gap + lift;
      for (const i of row) {
        const own = ctx.measureText(texts[i]).width;
        // A word swells and brightens as it is sung.
        const sung = reduced.matches ? 1 : ease((elapsed - list[i].at) / 240);
        ctx.save();
        ctx.translate(left + own / 2, rowY);
        ctx.scale(0.86 + 0.14 * sung, 0.86 + 0.14 * sung);
        ctx.globalAlpha = arrived * (0.5 + 0.5 * sung);
        ctx.shadowColor = glitter ? "rgba(30,0,60,0.9)" : "rgba(255,255,255,0.45)";
        ctx.shadowBlur = glitter ? size * 0.3 : size * 0.22 * sung;
        ctx.fillStyle = fill;
        ctx.fillText(texts[i], -own / 2, 0);
        ctx.restore();
        left += own + space;
      }
    });
  }

  function luna(ctx, w, h, time) {
    const now = performance.now();
    const mixed = reduced.matches ? 1 : ease((now - partyAt) / SWITCH_MS);
    const ball = party ? mixed : 1 - mixed;
    if (ball < 1) smoke(ctx, w, h, time);
    if (ball > 0) {
      ctx.save();
      // The spots and tiles set their own strength, so the fade is done on a copy.
      if (ball < 1) {
        const layer = fader(ctx);
        mirrorBall(layer.getContext("2d"), layer.width, layer.height, time);
        ctx.globalAlpha = ball;
        ctx.drawImage(layer, 0, 0, w, h);
      } else {
        mirrorBall(ctx, w, h, time);
      }
      ctx.restore();
    }
    // Darker round the edges, so the words and cover stand out.
    const shade = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.3, w / 2, h / 2, Math.max(w, h) * 0.66);
    shade.addColorStop(0, "rgba(0,0,0,0.1)");
    shade.addColorStop(1, "rgba(0,0,0,0.82)");
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, w, h);
    cover(ctx, w, h);
    if (line) lyrics(ctx, w, h, now, ball > 0.5); // No lyrics: just the cover.
  }

  let copy = null;
  function fader(ctx) {
    copy ??= document.createElement("canvas");
    const wide = Math.round(ctx.canvas.clientWidth || window.innerWidth);
    const high = Math.round(ctx.canvas.clientHeight || window.innerHeight);
    if (copy.width !== wide || copy.height !== high) [copy.width, copy.height] = [wide, high];
    return copy;
  }

  window.VinylScenes = Object.assign(window.VinylScenes || {}, { luna });
})();
