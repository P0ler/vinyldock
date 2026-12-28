// Stardust layer: the lyric words as objects flying toward the camera.
// The whole timeline comes from the "vinyldock:lyrics" window event, with
// detail {lines: [{timeMs, text}]} or null. Motion depends only on
// state.positionMs, so seeking and pausing need no extra handling.
//
// The lyric sources give LINE timestamps only. Every WORD time below is an
// ESTIMATE, shared out from the line's time by length and syllables.
(() => {
  const FONT = "'Segoe UI Variable Display', 'Segoe UI', system-ui, sans-serif";
  const MS_PER_BEAT = 280; // Typical singing time for one syllable.
  const GAP_MS = 2200; // A longer silence clears the stage.
  const LINGER_MS = 600; // How long the last word stays before such a gap.
  const MOVE_MS = 320; // Longest flight from one word to the next.
  const DRIFT = 0.12; // Depth covered slowly while a word is being sung.
  const SHUTTER_MS = 9; // Motion blur covers this much of the flight.
  const CACHE_SIZE = 32;
  const BUILDS_PER_FRAME = 2;

  // --- Timeline --------------------------------------------------------------

  let nodes = []; // Words in order, with empty "rest" slots at silences.
  let lineList = []; // Sung lines, for reduced motion.
  let changedAt = 0;

  const segmenter = Intl.Segmenter ? new Intl.Segmenter(undefined, { granularity: "word" }) : null;
  const CJK = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/;

  function split(text) {
    const words = [];
    for (const token of text.split(/\s+/)) {
      if (!token) continue;
      // Japanese and Chinese have no spaces to split on.
      if (token.length > 6 && CJK.test(token) && segmenter) {
        let part = "";
        for (const { segment, isWordLike } of segmenter.segment(token)) {
          if (isWordLike && part.length >= 2) {
            words.push(part);
            part = "";
          }
          part += segment;
        }
        if (part) words.push(part);
      } else {
        words.push(token);
      }
    }
    return words;
  }

  function beats(word) {
    const bare = word.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, "");
    let count;
    if (CJK.test(bare)) {
      count = bare.length;
    } else {
      const groups = bare.match(/[aeiouyàáâäãåæèéêëìíîïòóôöõøùúûü]+/g);
      if (groups) {
        count = groups.length;
        if (count > 1 && /[^aeiouyl]e$/.test(bare)) count -= 1; // Silent e.
      } else {
        count = Math.max(1, bare.length * 0.45); // Other scripts.
      }
    }
    return count + 0.35 + (/[,.;:!?…]$/.test(word) ? 0.6 : 0);
  }

  function build(lines) {
    nodes = [];
    lineList = [];
    const timed = (lines ?? [])
      .filter((line) => line && Number.isFinite(line.timeMs))
      .sort((a, b) => a.timeMs - b.timeMs);
    let silentFrom = null; // End of the previous sung line.
    for (let i = 0; i < timed.length; i += 1) {
      const start = timed[i].timeMs;
      const text = String(timed[i].text ?? "").replace(/[♪♫]/g, " ").trim();
      const words = split(text);
      if (!words.length) continue; // Blank lines only end the line before.
      const sung = timed[i].words;
      if (sung?.length) {
        if (silentFrom !== null && start - silentFrom > GAP_MS) rest(silentFrom + LINGER_MS);
        for (const word of sung) nodes.push({ text: word.text, t0: word.timeMs });
        silentFrom = Math.min(sung.at(-1).timeMs + 900, timed[i + 1]?.timeMs ?? Infinity);
        lineList.push({ text, t0: start, t1: silentFrom });
        continue;
      }
      let total = 0;
      const weights = words.map((word) => {
        const weight = beats(word);
        total += weight;
        return weight;
      });
      const room = i + 1 < timed.length ? (timed[i + 1].timeMs - start) * 0.96 : Infinity;
      // Capped, so a line before a long break is not stretched across it.
      const span = Math.max(1, Math.min(room, total * MS_PER_BEAT * 1.4 + 300));
      if (silentFrom !== null && start - silentFrom > GAP_MS) rest(silentFrom + LINGER_MS);
      let used = 0;
      for (let w = 0; w < words.length; w += 1) {
        nodes.push({ text: words[w], t0: start + (used / total) * span });
        used += weights[w];
      }
      silentFrom = start + span;
      lineList.push({ text, t0: start, t1: silentFrom });
    }
    if (silentFrom !== null) rest(silentFrom + 1500);
  }

  function rest(t0) {
    nodes.push({ text: "", t0 });
  }

  window.addEventListener("vinyldock:lyrics", ({ detail }) => {
    build(detail?.lines);
    changedAt = performance.now();
  });

  // Index of the last item that has started, or -1.
  function lastAt(list, ms) {
    let low = 0;
    let high = list.length - 1;
    while (low <= high) {
      const middle = (low + high) >> 1;
      if (list[middle].t0 <= ms) low = middle + 1;
      else high = middle - 1;
    }
    return high;
  }

  const clamp = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
  const smooth = (from, to, x) => {
    const t = clamp((x - from) / (to - from));
    return t * t * (3 - 2 * t);
  };

  // Where the camera is, counted in words. It reaches word i as that word starts.
  function cameraAt(ms) {
    const i = lastAt(nodes, ms);
    if (i < 0) return -1 + smooth(nodes[0].t0 - MOVE_MS, nodes[0].t0, ms);
    if (i + 1 >= nodes.length) return i;
    const from = nodes[i].t0;
    const to = nodes[i + 1].t0;
    const leave = to - Math.min(MOVE_MS, (to - from) * 0.6);
    if (ms < leave) return i + (DRIFT * (ms - from)) / (leave - from);
    return i + DRIFT + (1 - DRIFT) * smooth(leave, to, ms);
  }

  // --- Word textures ---------------------------------------------------------

  const cache = new Map(); // text -> {texture, width, height, used}
  const board = document.createElement("canvas");
  const pen = board.getContext("2d");
  let program = null;
  let vao = null;
  let uRect, uAlpha, uBlur, uLod, uTaps, uTint;
  let viewW = 1;
  let viewH = 1;
  let ratio = 1; // Device pixels per CSS pixel.
  let hero = 120; // Size of the sung word, CSS pixels.
  let frameNo = 0;
  let builds = 0;
  let maxTexture = 4096;

  function clearCache(gl) {
    for (const entry of cache.values()) gl.deleteTexture(entry.texture);
    cache.clear();
  }

  function evict(gl) {
    let oldestKey = null;
    let oldest = Infinity;
    for (const [key, entry] of cache) {
      if (entry.used < oldest) {
        oldest = entry.used;
        oldestKey = key;
      }
    }
    gl.deleteTexture(cache.get(oldestKey).texture);
    cache.delete(oldestKey);
  }

  // Greedy wrap into rows no wider than the limit.
  function wrap(text, limit) {
    const rows = [];
    let row = "";
    for (const word of text.split(/\s+/)) {
      const next = row ? `${row} ${word}` : word;
      if (row && pen.measureText(next).width > limit) {
        rows.push(row);
        row = word;
      } else {
        row = next;
      }
    }
    rows.push(row);
    return rows;
  }

  // phrase: a whole line or title, which may wrap. Otherwise a single word.
  function render(gl, text, phrase) {
    // A little oversize, so the word stays sharp while it drifts closer.
    let size = hero * (phrase ? 0.36 : 1) * ratio * 1.06;
    const limit = Math.min(viewW * ratio * (phrase ? 0.84 : 0.8), maxTexture * 0.85);
    pen.font = `650 ${size}px ${FONT}`;
    let rows = phrase ? wrap(text, limit) : [text];
    let widest = 1;
    for (const row of rows) widest = Math.max(widest, pen.measureText(row).width);
    const fit = Math.min(1, limit / widest, (viewH * ratio * 0.7) / (rows.length * size * 1.2));
    size *= fit;
    widest *= fit;

    const pad = Math.ceil(size * 0.45);
    board.width = Math.min(maxTexture, Math.ceil(widest) + pad * 2);
    board.height = Math.min(maxTexture, Math.ceil(rows.length * size * 1.2) + pad * 2);
    pen.font = `650 ${size}px ${FONT}`;
    pen.textAlign = "center";
    pen.textBaseline = "middle";
    // White letters over a red glow: green then holds the letters alone, so
    // the shader can tint the glow and keep the letters white.
    pen.fillStyle = "#fff";
    pen.shadowColor = "rgba(255, 0, 0, 0.5)";
    pen.shadowBlur = size * 0.22;
    for (let i = 0; i < rows.length; i += 1) {
      pen.fillText(rows[i], board.width / 2, pad + size * 1.2 * (i + 0.5));
    }

    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    const premultiplied = gl.getParameter(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL);
    const flipped = gl.getParameter(gl.UNPACK_FLIP_Y_WEBGL);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, board);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, premultiplied);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, flipped);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const scale = ratio * 1.06;
    return { texture, width: board.width / scale, height: board.height / scale, used: frameNo };
  }

  // Cached texture for the text, or null if this frame has no time to make it.
  function get(gl, text, phrase) {
    let entry = cache.get(text);
    if (!entry) {
      if (builds >= BUILDS_PER_FRAME) return null;
      builds += 1;
      if (cache.size >= CACHE_SIZE) evict(gl);
      entry = render(gl, text, phrase);
      cache.set(text, entry);
    }
    entry.used = frameNo;
    return entry;
  }

  // --- Drawing ---------------------------------------------------------------

  const VERTEX = `#version 300 es
  uniform vec4 uRect; // Centre and half size in clip space.
  out vec2 vUv;
  void main() {
    vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1);
    vUv = vec2(corner.x, 1.0 - corner.y);
    gl_Position = vec4(uRect.xy + (corner * 2.0 - 1.0) * uRect.zw, 0.0, 1.0);
  }`;

  const FRAGMENT = `#version 300 es
  precision mediump float;
  uniform sampler2D uText;
  uniform float uAlpha, uBlur, uLod;
  uniform int uTaps;
  uniform vec3 uTint;
  in vec2 vUv;
  out vec4 colour;
  void main() {
    vec4 sum = vec4(0.0);
    // Motion along Z smears outward from the centre of the word.
    for (int i = 0; i < uTaps; i++) {
      float step = uTaps > 1 ? float(i) / float(uTaps - 1) - 0.5 : 0.0;
      sum += texture(uText, 0.5 + (vUv - 0.5) * (1.0 + uBlur * step), uLod);
    }
    sum /= float(uTaps);
    float letters = sum.g;
    float glow = max(sum.a - letters, 0.0);
    colour = vec4(vec3(letters) + uTint * glow, sum.a) * uAlpha;
  }`;

  function compile(gl, type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }

  // x and y are CSS pixels from the middle of the view, y upward.
  function draw(gl, entry, x, y, scale, alpha, blur, lod, taps) {
    if (!entry || alpha < 0.004) return;
    gl.bindTexture(gl.TEXTURE_2D, entry.texture);
    gl.uniform4f(
      uRect,
      (x * 2) / viewW,
      (y * 2) / viewH - 0.1, // A little below the middle.
      (entry.width * scale) / viewW,
      (entry.height * scale) / viewH,
    );
    gl.uniform1f(uAlpha, alpha);
    gl.uniform1f(uBlur, blur);
    gl.uniform1f(uLod, lod);
    gl.uniform1i(uTaps, blur > 0.004 ? taps : 1);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  // How big a word looks at a depth: 0 is the sung word, positive is farther.
  const sizeAt = (depth) =>
    depth >= 0 ? 1 / (1 + depth * 0.9) : 1 / (1 - 0.75 * Math.min(1, -depth));

  function drawFlight(gl, state, fade) {
    const ms = state.positionMs;
    const camera = cameraAt(ms);
    const speed = state.playing ? camera - cameraAt(ms - SHUTTER_MS) : 0;
    const low = state.quality === "low" || (typeof state.quality === "number" && state.quality < 0.5);
    const taps = low ? 4 : 8;
    const first = Math.max(0, Math.floor(camera));
    const last = Math.min(nodes.length - 1, Math.ceil(camera) + (low ? 2 : 4));

    // Make textures nearest first, so the sung word never waits for a far one.
    const sung = Math.max(0, Math.round(camera));
    for (let i = sung; i <= last; i += 1) {
      if (nodes[i].text) get(gl, nodes[i].text, false);
    }

    for (let i = last; i >= first; i -= 1) {
      const node = nodes[i];
      if (!node.text) continue;
      const depth = i - camera;
      const scale = sizeAt(depth);
      const side = ((i * 0.618034) % 1) - 0.5; // Stable spread, left to right.
      let x = 0;
      let y = 0;
      let alpha;
      let passed = 0;
      if (depth >= 0) {
        const away = 1 - scale;
        x = side * viewW * 0.24 * away;
        y = viewH * 0.34 * away;
        alpha = depth < 1 ? 1 - 0.55 * depth : 0.45 * Math.pow(0.6, depth - 1);
        alpha *= 1 - smooth(3, 4, depth);
        // Words that are still seconds away stay out of an instrumental break.
        alpha *= 1 - smooth(2500, 3800, node.t0 - ms);
      } else {
        passed = Math.min(1, -depth);
        x = side * viewW * 0.3 * passed * passed;
        y = -viewH * 0.28 * passed * passed;
        alpha = 1 - smooth(0.15, 0.75, passed);
      }
      if (alpha < 0.004) continue;
      const smear = Math.min(0.3, Math.abs(sizeAt(depth + speed) / scale - 1));
      const lod = -0.3 + 3.2 * smooth(0.15, 0.8, passed) + Math.max(0, depth - 1) * 0.35;
      draw(gl, get(gl, node.text, false), x, y, scale, alpha * fade,
        smear + 0.12 * smooth(0.2, 1, passed), lod, taps);
    }
  }

  // Reduced motion: whole lines, standing still, crossfading.
  function drawStill(gl, state, fade) {
    const ms = state.positionMs;
    const i = lastAt(lineList, ms);
    if (i < 0) return;
    const line = lineList[i];
    const arrive = smooth(0, 450, ms - line.t0);
    const before = lineList[i - 1];
    if (before && arrive < 1 && line.t0 - before.t1 <= GAP_MS) {
      draw(gl, get(gl, before.text, true), 0, 0, 1, (1 - arrive) * fade, 0, 0, 1);
    }
    const next = lineList[i + 1];
    const silent = !next || next.t0 - line.t1 > GAP_MS;
    const stay = silent ? 1 - smooth(line.t1 + LINGER_MS, line.t1 + LINGER_MS + 800, ms) : 1;
    draw(gl, get(gl, line.text, true), 0, 0, 1, arrive * stay * fade, 0, 0, 1);
  }

  let title = "";
  let titleAt = 0;

  // No lyrics: the title, breathing very slowly.
  function drawTitle(gl, state, now) {
    if (state.title !== title) {
      title = state.title;
      titleAt = now;
    }
    if (!title) return;
    const scale = state.reduced ? 1 : 1 + 0.03 * Math.sin(state.positionMs / 2600);
    const fade = Math.min(smooth(0, 900, now - titleAt), smooth(0, 900, now - changedAt));
    draw(gl, get(gl, title, true), 0, 0, scale, 0.85 * fade, 0, 0, 1);
  }

  const layer = {
    order: 2,

    init(gl) {
      cache.clear(); // Textures from a lost context are already gone.
      program = gl.createProgram();
      compile(gl, gl.VERTEX_SHADER, VERTEX);
      compile(gl, gl.FRAGMENT_SHADER, FRAGMENT);
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) {
        console.warn("stardust words:", gl.getProgramInfoLog(program));
        gl.deleteProgram(program);
        program = null;
        return;
      }
      uRect = gl.getUniformLocation(program, "uRect");
      uAlpha = gl.getUniformLocation(program, "uAlpha");
      uBlur = gl.getUniformLocation(program, "uBlur");
      uLod = gl.getUniformLocation(program, "uLod");
      uTaps = gl.getUniformLocation(program, "uTaps");
      uTint = gl.getUniformLocation(program, "uTint");
      vao = gl.createVertexArray();
      maxTexture = Math.min(4096, gl.getParameter(gl.MAX_TEXTURE_SIZE));
    },

    frame(gl, state) {
      if (!program) return;
      const canvas = gl.canvas;
      const width = canvas.clientWidth || state.width;
      const height = canvas.clientHeight || state.height;
      if (!(width > 0 && height > 0)) return;
      const density = Math.min(2, gl.drawingBufferWidth / width);
      if (width !== viewW || height !== viewH || density !== ratio) {
        viewW = width;
        viewH = height;
        ratio = density;
        hero = Math.max(32, Math.min(200, height * 0.165));
        clearCache(gl);
      }
      frameNo += 1;
      builds = 0;

      gl.useProgram(program);
      gl.bindVertexArray(vao);
      gl.activeTexture(gl.TEXTURE0);
      // The glow takes the first palette colour, lifted toward white.
      const colour = state.palette?.[0];
      if (colour) {
        const unit = colour[0] > 1 || colour[1] > 1 || colour[2] > 1 ? 1 / 255 : 1;
        gl.uniform3f(uTint, 0.3 + 0.7 * colour[0] * unit, 0.3 + 0.7 * colour[1] * unit,
          0.3 + 0.7 * colour[2] * unit);
      } else {
        gl.uniform3f(uTint, 1, 1, 1);
      }

      const now = performance.now();
      if (!nodes.length) {
        drawTitle(gl, state, now);
      } else {
        const fade = smooth(0, 500, now - changedAt);
        if (state.reduced) drawStill(gl, state, fade);
        else drawFlight(gl, state, fade);
      }
      gl.bindTexture(gl.TEXTURE_2D, null);
      gl.bindVertexArray(null);
    },

    dispose(gl) {
      clearCache(gl);
      gl.deleteProgram(program);
      gl.deleteVertexArray(vao);
      program = null;
      vao = null;
      viewW = viewH = 1;
    },
  };

  window.Stardust?.add(layer);
})();
