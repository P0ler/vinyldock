// Constellation theme: over the cover art, each sung word becomes a star joined
// to the one before by a bent line that draws itself. A new lyric line fades the
// old figure out and starts again. Load before themes.js.
(() => {
  const FONT = '"Segoe UI Variable Display", "Segoe UI", sans-serif';
  const PER_FIGURE = 7;
  const APPEAR_MS = 260;
  const FADE_MS = 420;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  let line = null; // { text, startMs, endMs, positionMs, playing }
  let receivedAt = 0;
  let figure = null; // { key, words, points, born: ms per shown word }
  let leaving = null; // { figure, since }
  const view = { x: 0, y: 0, at: 0 }; // Where the figure has glided to, in screen shares.
  const aim = { x: 0, y: 0 };
  // Each word gives a push that swells in and dies away, never jumping.
  const beat = { drive: 0, swell: 0, at: 0 };
  const kicked = () => (reduced.matches ? 0 : Math.min(beat.swell * 1.6, 1));

  function pulse() {
    const now = performance.now();
    const passed = Math.min(now - beat.at, 100);
    beat.at = now;
    beat.drive *= Math.exp(-passed / 300);
    beat.swell += (beat.drive - beat.swell) * (1 - Math.exp(-passed / 110));
  }

  // The figure leans towards the word being sung, so it is always on the move.
  // It is eased twice over, so that it also starts off gently.
  function glide(time) {
    const now = performance.now();
    const step = 1 - Math.exp(-Math.min(now - view.at, 100) / 230);
    view.at = now;
    if (reduced.matches) return;
    const spot = figure?.points[figure.born.length - 1];
    const x = (spot ? (0.5 - spot.x) * 0.2 : 0) + Math.sin(time * 0.37) * 0.014;
    const y = (spot ? (0.5 - spot.y) * 0.13 : 0) + Math.sin(time * 0.53) * 0.012;
    aim.x += (x - aim.x) * step;
    aim.y += (y - aim.y) * step;
    view.x += (aim.x - view.x) * step;
    view.y += (aim.y - view.y) * step;
  }

  window.addEventListener("vinyldock:line", ({ detail }) => {
    line = detail?.text ? detail : null;
    receivedAt = performance.now();
  });

  const clamp = (x) => Math.min(Math.max(x, 0), 1);
  const ease = (x) => 1 - (1 - clamp(x)) ** 3;

  // Small seeded generator, so a line always draws the same shape.
  function random(seed) {
    let state = 2166136261;
    for (const char of seed) state = Math.imul(state ^ char.codePointAt(0), 16777619);
    return () => {
      state = Math.imul(state ^ (state >>> 15), 2246822507);
      state = Math.imul(state ^ (state >>> 13), 3266489909);
      return ((state ^= state >>> 16) >>> 0) / 4294967296;
    };
  }

  // Each line wanders its own way: a random start, then random steps that keep
  // clear of the earlier stars so their words do not collide.
  function layout(words) {
    const next = random(words.join(" "));
    const points = [];
    // The nearer of the two gaps that matter; above 1 means the labels are clear.
    const room = (a) => Math.min(...points.map((b) => Math.max(Math.abs(a.x - b.x) / 0.2, Math.abs(a.y - b.y) / 0.24)), 9);
    for (let i = 0; i < words.length; i += 1) {
      const last = points.at(-1);
      let best = null;
      for (let attempt = 0; attempt < 30; attempt += 1) {
        const angle = next() * Math.PI * 2;
        const reach = 0.22 + next() * 0.3;
        const spot = last
          ? { x: clamp(last.x + Math.cos(angle) * reach), y: clamp(last.y + Math.sin(angle) * reach * 1.3) }
          : { x: 0.1 + next() * 0.8, y: 0.1 + next() * 0.8 };
        spot.x = Math.min(Math.max(spot.x, 0.08), 0.92);
        if (!best || room(spot) > room(best)) best = spot;
        if (room(best) >= 1) break;
      }
      // Some joins are straight, the rest bend at their own height.
      best.bend = next() < 0.35 ? 0 : 0.25 + next() * 0.5;
      points.push(best);
    }
    return points;
  }

  // Lyric sources time whole lines, so each word's start is estimated: the line's
  // own length, shared out by syllables and capped across instrumental breaks.
  function schedule(words) {
    // Real word timings, when the lyrics have them.
    if (line?.words?.length) {
      return line.words.map((word, i) => ({
        start: word.timeMs - line.startMs,
        length: Math.max((line.words[i + 1]?.timeMs ?? Math.min(line.endMs, word.timeMs + 700)) - word.timeMs, 1),
      }));
    }
    const beats = words.map((word) => {
      const bare = word.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, "");
      const vowels = bare.match(/[aeiouyàáâäãåæèéêëìíîïòóôöõøùúûü]+/g);
      const count = vowels ? vowels.length : Math.max(1, bare.length * 0.45);
      return count + 0.35 + (/[,.;:!?…]$/.test(word) ? 0.6 : 0);
    });
    const total = beats.reduce((sum, beat) => sum + beat, 0);
    const room = line ? (line.endMs - line.startMs) * 0.96 : Infinity;
    const span = Math.max(1, Math.min(room, total * 390 + 300));
    let used = 0;
    return beats.map((beat) => {
      const start = (used / total) * span;
      used += beat;
      return { start, length: (beat / total) * span };
    });
  }

  function sungIndex(words) {
    if (reduced.matches) return words.length - 1;
    const elapsed = line.positionMs - line.startMs + (line.playing ? performance.now() - receivedAt : 0);
    return Math.max(schedule(words).findLastIndex((word) => word.start <= elapsed), 0);
  }

  function update() {
    // Only real lyrics make stars: during intros and pauses the cover stands alone.
    const spoken = line?.words?.map((word) => word.text) ?? (line?.text ?? "").split(/\s+/);
    const words = spoken.filter((word) => line?.words || /[\p{L}\p{N}]/u.test(word));
    if (words.length === 0) {
      if (figure) leaving = { figure, since: performance.now() };
      figure = null;
      return;
    }
    let index = Math.min(sungIndex(words), words.length - 1);
    // Long lines are shown as several figures in turn.
    const page = Math.floor(index / PER_FIGURE);
    const shown = words.slice(page * PER_FIGURE, (page + 1) * PER_FIGURE);
    index -= page * PER_FIGURE;
    const key = `${line.startMs}|${shown.join(" ")}`;
    const now = performance.now();
    if (key !== figure?.key) {
      if (figure) leaving = { figure, since: now };
      const first = page * PER_FIGURE;
      figure = { key, words: shown, points: layout(shown), born: [], times: schedule(words).slice(first, first + PER_FIGURE) };
    }
    // Words that have been sung stay; seeking back removes the later ones.
    figure.born.length = Math.min(figure.born.length, index + 1);
    if (figure.born.length <= index) beat.drive = 1;
    while (figure.born.length <= index) {
      figure.born.push(reduced.matches ? 0 : now - (figure.born.length < index ? APPEAR_MS : 0));
    }
  }

  // Draws a three-part bent line from a to b, up to the given fraction.
  function connect(ctx, a, b, share) {
    const dx = b.x - a.x;
    const mid = a.y + (b.y - a.y) * b.bend;
    const path = b.bend ? [a, { x: a.x + dx * 0.28, y: mid }, { x: a.x + dx * 0.66, y: mid }, b] : [a, b];
    const lengths = path.slice(1).map((p, i) => Math.hypot(p.x - path[i].x, p.y - path[i].y));
    let left = lengths.reduce((sum, length) => sum + length, 0) * share;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    for (let i = 0; i < lengths.length && left > 0; i += 1) {
      const part = Math.min(left / Math.max(lengths[i], 1), 1);
      ctx.lineTo(path[i].x + (path[i + 1].x - path[i].x) * part, path[i].y + (path[i + 1].y - path[i].y) * part);
      left -= lengths[i];
    }
    ctx.stroke();
  }

  // Four-point twinkle on the word being sung.
  function sparkle(ctx, x, y, size) {
    ctx.beginPath();
    for (let point = 0; point < 8; point += 1) {
      const angle = (point * Math.PI) / 4;
      const reach = point % 2 ? size * 0.18 : size;
      ctx.lineTo(x + Math.cos(angle) * reach, y + Math.sin(angle) * reach);
    }
    ctx.fill();
  }

  function drawFigure(ctx, w, h, shape, alpha) {
    const top = h * 0.23;
    const height = Math.max(h * 0.8 - top - 40, 120);
    const count = shape.born.length;
    if (count === 0) return;
    const now = performance.now();
    // A new figure slides in; an old one keeps going as it fades. Each star
    // also floats a little by itself.
    const still = reduced.matches;
    const enter = still ? 0 : (1 - ease((now - shape.born[0]) / 600)) * w * 0.07;
    const exit = still ? 0 : (1 - alpha) * -w * 0.09;
    const swell = 1 + 0.015 * kicked();
    const float = (i, speed) => (still ? 0 : Math.sin((now / 1000) * speed + i * 2.3) * h * 0.007);
    const points = shape.points.map((p, i) => ({
      x: w / 2 + (p.x - 0.5) * w * swell + view.x * w + enter + exit + float(i, 1.1),
      y: top + height / 2 + (p.y - 0.5) * height * swell + view.y * h + float(i + 3, 0.9),
      bend: p.bend,
    }));
    const size = Math.max(22, Math.min(w * 0.032, h * 0.056, 64));
    ctx.strokeStyle = "#eef1ff";
    ctx.lineWidth = 1.3;
    for (let i = 1; i < count; i += 1) {
      ctx.globalAlpha = alpha * Math.max(0.75 - (count - 1 - i) * 0.08, 0.28);
      connect(ctx, points[i - 1], points[i], 1);
    }
    // The line runs ahead, arriving as the next word is sung.
    if (count < points.length && !reduced.matches) {
      const sung = shape.times[count - 1].length;
      ctx.globalAlpha = alpha * 0.75;
      connect(ctx, points[count - 1], points[count], clamp((now - shape.born[count - 1]) / sung));
    }
    for (let i = 0; i < count; i += 1) {
      const age = count - 1 - i;
      const shown = ease((now - shape.born[i]) / APPEAR_MS);
      if (shown <= 0) continue;
      const { x, y } = points[i];
      const current = age === 0;
      ctx.save();
      ctx.globalAlpha = alpha * shown * Math.max(1 - age * 0.2, 0.35);
      ctx.shadowColor = "#cfe0ff";
      ctx.shadowBlur = current ? 22 : 6;
      ctx.fillStyle = "#fff";
      if (current) sparkle(ctx, x, y, 8 + 10 * (1 - shown) + Math.sin(now / 130) * 1.5);
      else sparkle(ctx, x, y, 4);
      // Older words dim and soften; their size does not change.
      ctx.globalAlpha = alpha * shown * (current ? 1 : Math.max(0.7 - (age - 1) * 0.2, 0.18));
      ctx.font = `600 ${size}px ${FONT}`;
      ctx.shadowColor = current ? "rgba(255,255,255,0.7)" : "rgba(0,0,0,0.75)";
      ctx.shadowBlur = current ? 16 : 8;
      const width = ctx.measureText(shape.words[i]).width;
      const left = Math.min(Math.max(x - width / 2, 16), Math.max(w - width - 16, 16));
      ctx.textAlign = "left";
      // Above the star in the upper half of the figure, below it in the lower.
      const rise = shape.points[i].y < 0.5 ? -size * 0.55 : size * 1.05;
      const wide = Math.min(width, w - 32);
      // The sung word pops as it arrives.
      const pop = current && !reduced.matches ? 1 + 0.2 * Math.sin(Math.PI * clamp((now - shape.born[i]) / 420)) : 1;
      ctx.translate(left + wide / 2, y + rise + (1 - shown) * 10);
      ctx.scale(pop, pop);
      let from = -wide / 2;
      if (age > 1) {
        // Out of focus: only the word's shadow is drawn, the word itself being
        // moved off the screen. A blur filter costs far more.
        const away = 8000;
        ctx.shadowColor = "#fff";
        ctx.shadowBlur = Math.min((age - 1) * 5, 14);
        ctx.shadowOffsetX = away;
        from -= away / ctx.getTransform().a;
      }
      ctx.fillText(shape.words[i], from, 0, w - 32);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }

  // The cover flows like water, worked out on the graphics card: calm between
  // words, a slosh and a split of colours on each one.
  const water = document.createElement("canvas");
  const VERTEX = `attribute vec2 corner; varying vec2 p;
    void main() { p = vec2(corner.x + 1.0, 1.0 - corner.y) / 2.0; gl_Position = vec4(corner, 0.0, 1.0); }`;
  const FRAGMENT = `precision highp float; varying vec2 p;
    uniform sampler2D art; uniform vec4 place; uniform float time, kick, tall;
    void main() {
      float amp = 0.0016 + 0.0065 * kick;
      float push = kick * 1.5;
      vec2 q = p;
      q.x += amp * (sin(p.y / 0.055 + time * 1.15 - push) + 0.6 * sin(p.y / 0.023 - time * 0.7 - push));
      q.y += amp * tall * (sin(p.x / 0.045 + time * 0.95 - push) + 0.6 * sin(p.x / 0.019 - time * 1.4 - push));
      vec2 uv = (q - place.xy) / place.zw;
      vec2 split = vec2(0.0035 * kick, 0.0);
      vec3 colour = vec3(texture2D(art, uv + split).r, texture2D(art, uv).g, texture2D(art, uv - split).b);
      gl_FragColor = vec4(colour * (1.0 + 0.16 * kick), 1.0);
    }`;
  let gl = null;
  let uniform = null;
  let shownArt = "";

  function prepare() {
    gl = water.getContext("webgl", { antialias: false, alpha: false });
    if (!gl) return false;
    const program = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return false;
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const corner = gl.getAttribLocation(program, "corner");
    gl.enableVertexAttribArray(corner);
    gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    for (const side of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, side, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    uniform = Object.fromEntries(["place", "time", "kick", "tall"].map((name) => [name, gl.getUniformLocation(program, name)]));
    return true;
  }

  // Draws the cover, placed at x, y, width and height, rippling. False if the
  // graphics card cannot do it, and the caller draws it still.
  function flow(ctx, w, h, time, art, x, y, width, height) {
    if (reduced.matches || (!gl && !prepare()) || gl.isContextLost()) return false;
    const k = Math.min(ctx.getTransform().a, 1.5);
    const [wide, high] = [Math.round(w * k), Math.round(h * k)];
    if (water.width !== wide || water.height !== high) [water.width, water.height] = [wide, high];
    if (art.src !== shownArt) {
      try {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, art);
      } catch {
        return false; // A picture from elsewhere that may not be read.
      }
      shownArt = art.src;
    }
    gl.viewport(0, 0, wide, high);
    gl.uniform4f(uniform.place, x / w, y / h, width / w, height / h);
    gl.uniform1f(uniform.time, time);
    gl.uniform1f(uniform.kick, kicked());
    gl.uniform1f(uniform.tall, w / h);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    ctx.drawImage(water, 0, 0, w, h);
    return true;
  }

  function picture(ctx, art, w, h, time) {
    const zoom = 1.08 + 0.02 * Math.sin(time * 0.11) + 0.018 * kicked();
    const scale = Math.max(w / art.naturalWidth, h / art.naturalHeight) * zoom;
    const width = art.naturalWidth * scale;
    const height = art.naturalHeight * scale;
    ctx.imageSmoothingQuality = "high";
    // Shifts against the figure, which gives the two some depth.
    const x = (w - width) / 2 - view.x * w * 0.12;
    // Album covers fill even a full screen; the flow hides some softness.
    if (scale <= 4.2) {
      const y = (h - height) / 2 - view.y * h * 0.12;
      if (!flow(ctx, w, h, time, art, x, y, width, height)) ctx.drawImage(art, x, y, width, height);
    } else {
      // Too small to fill the screen sharply (videos, unknown songs): a dim
      // backdrop with the picture itself at a size it can hold.
      ctx.save();
      ctx.filter = "blur(40px) brightness(0.55)";
      ctx.drawImage(art, x, (h - height) / 2, width, height);
      ctx.restore();
      const fit = Math.min((h * 0.62) / art.naturalHeight, (w * 0.62) / art.naturalWidth, 3.5);
      const fw = art.naturalWidth * fit;
      const fh = art.naturalHeight * fit;
      ctx.drawImage(art, (w - fw) / 2, (h - fh) / 2, fw, fh);
    }
  }

  function backdrop(ctx, w, h, time) {
    ctx.fillStyle = "#05060c";
    ctx.fillRect(0, 0, w, h);
    const art = document.getElementById("art");
    if (art && !art.hidden && art.complete && art.naturalWidth) {
      picture(ctx, art, w, h, time);
    }
    const shade = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.2, w / 2, h / 2, Math.max(w, h) * 0.7);
    shade.addColorStop(0, "rgba(6,8,18,0.08)");
    shade.addColorStop(1, "rgba(4,5,12,0.44)");
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, w, h);
    rim(ctx, w, h, time);
  }

  // A thin lit line around the screen, like the laptop's edge in the reference.
  function rim(ctx, w, h, time) {
    const breathe = line?.playing && !reduced.matches ? 0.85 + 0.15 * Math.sin(time * 3) : 0.85;
    ctx.save();
    ctx.beginPath();
    // Windows rounds the window's own corners by about this much.
    ctx.roundRect(1, 1, w - 2, h - 2, 8);
    ctx.globalAlpha = breathe;
    const tint = window.VinylAccent?.[0] ?? "#6fb2ff";
    ctx.shadowColor = tint;
    ctx.shadowBlur = 9;
    ctx.strokeStyle = tint;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();
  }

  function draw(ctx, w, h, time) {
    update();
    pulse();
    glide(time);
    backdrop(ctx, w, h, time);
    if (leaving) {
      const gone = (performance.now() - leaving.since) / FADE_MS;
      if (gone >= 1 || reduced.matches) leaving = null;
      else drawFigure(ctx, w, h, leaving.figure, 1 - ease(gone));
    }
    if (figure) drawFigure(ctx, w, h, figure, 1);
  }

  window.VinylScenes = Object.assign(window.VinylScenes || {}, { constellation: draw });
})();
