// Grid theme renderer: WebGL2 barrel/fisheye lens over an infinite flat
// square grid with crisp-edged disc bokeh DoF, vertex-subdivided curved words
// with sub-frame motion blur (words only — grid stays razor sharp), and the
// screen-fixed circular lavender->indigo->navy radial lighting multiply.
// Includes a 2D canvas fallback if WebGL2 is unavailable or lost.
// Registers on window.VinylScenes; load after grid-lyrics.js, before themes.js.
(() => {
  const LENS_K = 0.74;
  const GRID_M = 20; // Subdivisions along word width for exact barrel curve
  const GRID_N = 6;  // Subdivisions along word height
  const MAX_WORD_TEX = 120; // Keep GPU memory tidy on long songs

  // Measured circular radial light stops (centre #c99df4 -> corner #1f2138).
  const VIGNETTE_STOPS = [
    [0.00, [0.788, 0.616, 0.957]], // #c99df4
    [0.11, [0.773, 0.600, 0.949]], // #c599f2
    [0.22, [0.718, 0.553, 0.902]], // #b78de6
    [0.33, [0.612, 0.475, 0.831]], // #9c79d4
    [0.44, [0.486, 0.380, 0.729]], // #7c61ba
    [0.55, [0.373, 0.306, 0.616]], // #5f4e9d
    [0.66, [0.259, 0.243, 0.475]], // #423e79
    [0.77, [0.196, 0.200, 0.361]], // #32335c
    [0.88, [0.157, 0.161, 0.278]], // #282947
    [1.00, [0.122, 0.129, 0.220]], // #1f2138
  ];

  // ---- WebGL2 Shaders ----

  const WORD_VERT = `#version 300 es
precision highp float;

in vec2 a_local; // [-0.5 .. +0.5] x [-0.5 .. +0.5], y down

uniform vec2 u_res;       // CSS px (w, h)
uniform float u_unitPx;   // min(w, h) * 0.5
uniform vec2 u_camPos;    // (cu, cv)
uniform float u_pitch;    // px per cell at centre
uniform vec2 u_tilt;      // (tx, ty)
uniform vec2 u_wordPos;   // (cx, cy)
uniform vec2 u_wordSize;  // (quadW, quadH) in cells, pre-scaled by scale(t)
uniform vec2 u_wordRot;   // (cos, sin) clockwise

out vec2 v_uv;
out float v_clip;

vec2 distort(vec2 q) {
  float m = length(q);
  if (m < 1e-4) return q;
  float r = atan(${LENS_K} * m) / ${LENS_K};
  return q * (r / m);
}

void main() {
  v_uv = a_local + 0.5;
  vec2 p = a_local * u_wordSize;
  // Clockwise rotation on y-down plane:
  vec2 rotP = vec2(
    p.x * u_wordRot.x - p.y * u_wordRot.y,
    p.x * u_wordRot.y + p.y * u_wordRot.x
  );
  vec2 world = u_wordPos + rotP;
  vec2 d = world - u_camPos;
  float a = u_unitPx / max(u_pitch, 1.0);
  float denom = a - u_tilt.x * d.x - u_tilt.y * d.y;
  v_clip = denom;
  float safeDenom = max(denom, 0.08);
  vec2 XpYp = d / safeDenom;
  vec2 XY = XpYp * u_unitPx;
  vec2 q = XY / (u_res * 0.5);
  vec2 n = distort(q);
  // Flip y from y-down CSS space to y-up WebGL NDC:
  gl_Position = vec4(n.x, -n.y, 0.0, 1.0);
}
`;

  const WORD_FRAG = `#version 300 es
precision highp float;

in vec2 v_uv;
in float v_clip;

uniform sampler2D u_tex;
uniform vec3 u_color;
uniform float u_weight;

out vec4 fragColor;

void main() {
  if (v_clip <= 0.1) discard;
  float a = texture(u_tex, v_uv).a;
  if (a < 0.002) discard;
  // Premultiplied colour scaled by sample weight (1/N) for motion blur accumulation.
  fragColor = vec4(u_color * a, a) * u_weight;
}
`;

  const FINAL_VERT = `#version 300 es
precision highp float;

in vec2 a_pos;
void main() {
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

  const FINAL_FRAG = `#version 300 es
precision highp float;

uniform vec2 u_res;       // backing store px (renderW, renderH)
uniform float u_dpr;
uniform vec2 u_cssRes;    // CSS px (w, h)
uniform float u_unitPx;   // min(w, h) * 0.5
uniform vec2 u_camPos;    // (cu, cv)
uniform float u_pitch;    // px per cell at centre
uniform vec2 u_tilt;      // (tx, ty)
uniform float u_zoomBlur; // focus-pull CoC in CSS px
uniform float u_calm;     // 1.0 under reduced motion
uniform sampler2D u_wordTex;

out vec4 fragColor;

const vec3 CENTER_BG = vec3(0.788, 0.616, 0.957); // #c99df4
const vec3 GRID_INK = vec3(0.075, 0.055, 0.220);  // near-black indigo

vec2 undistort(vec2 n) {
  float r = length(n);
  if (r < 1e-4) return n;
  float kr = min(${LENS_K} * r, 1.32);
  float s = tan(kr) / kr;
  return n * s;
}

vec3 vignetteColor(float t) {
  t = clamp(t, 0.0, 1.0);
  if (t < 0.11) return mix(vec3(0.788, 0.616, 0.957), vec3(0.773, 0.600, 0.949), t / 0.11);
  if (t < 0.22) return mix(vec3(0.773, 0.600, 0.949), vec3(0.718, 0.553, 0.902), (t - 0.11) / 0.11);
  if (t < 0.33) return mix(vec3(0.718, 0.553, 0.902), vec3(0.612, 0.475, 0.831), (t - 0.22) / 0.11);
  if (t < 0.44) return mix(vec3(0.612, 0.475, 0.831), vec3(0.486, 0.380, 0.729), (t - 0.33) / 0.11);
  if (t < 0.55) return mix(vec3(0.486, 0.380, 0.729), vec3(0.373, 0.306, 0.616), (t - 0.44) / 0.11);
  if (t < 0.66) return mix(vec3(0.373, 0.306, 0.616), vec3(0.259, 0.243, 0.475), (t - 0.55) / 0.11);
  if (t < 0.77) return mix(vec3(0.259, 0.243, 0.475), vec3(0.196, 0.200, 0.361), (t - 0.66) / 0.11);
  if (t < 0.88) return mix(vec3(0.196, 0.200, 0.361), vec3(0.157, 0.161, 0.278), (t - 0.77) / 0.11);
  return mix(vec3(0.157, 0.161, 0.278), vec3(0.122, 0.129, 0.220), (t - 0.88) / 0.12);
}

// 13-tap flat disc bokeh sampling for defocused words.
vec4 sampleWordBokeh(vec2 uv, float radiusCssPx) {
  if (radiusCssPx < 0.75) {
    return texture(u_wordTex, uv);
  }
  vec2 stepUv = (radiusCssPx * u_dpr) / u_res;
  vec4 acc = texture(u_wordTex, uv);
  // Inner ring (4 taps @ 0.48r)
  acc += texture(u_wordTex, uv + vec2( 0.48,  0.00) * stepUv);
  acc += texture(u_wordTex, uv + vec2(-0.48,  0.00) * stepUv);
  acc += texture(u_wordTex, uv + vec2( 0.00,  0.48) * stepUv);
  acc += texture(u_wordTex, uv + vec2( 0.00, -0.48) * stepUv);
  // Outer ring (8 taps @ 0.92r)
  acc += texture(u_wordTex, uv + vec2( 0.92,  0.00) * stepUv);
  acc += texture(u_wordTex, uv + vec2(-0.92,  0.00) * stepUv);
  acc += texture(u_wordTex, uv + vec2( 0.00,  0.92) * stepUv);
  acc += texture(u_wordTex, uv + vec2( 0.00, -0.92) * stepUv);
  acc += texture(u_wordTex, uv + vec2( 0.65,  0.65) * stepUv);
  acc += texture(u_wordTex, uv + vec2(-0.65,  0.65) * stepUv);
  acc += texture(u_wordTex, uv + vec2( 0.65, -0.65) * stepUv);
  acc += texture(u_wordTex, uv + vec2(-0.65, -0.65) * stepUv);
  return acc * (1.0 / 13.0);
}

void main() {
  // CSS pixel coordinate with y DOWN (matching world layout).
  vec2 cssPx = vec2(gl_FragCoord.x, u_res.y - gl_FragCoord.y) / u_dpr;
  vec2 halfCss = u_cssRes * 0.5;
  vec2 n = (cssPx - halfCss) / halfCss;

  // Inverse elliptical barrel/fisheye lens.
  vec2 q = undistort(n);
  vec2 XY = q * halfCss;
  vec2 XpYp = XY / max(u_unitPx, 1.0);

  // Perspective tilt plane intersection.
  float w = max(1.0 + u_tilt.x * XpYp.x + u_tilt.y * XpYp.y, 0.25);
  float a = u_unitPx / max(u_pitch, 1.0);
  vec2 worldUV = u_camPos + (a * XpYp) / w;

  // Continuous derivatives for crisp uniform pixel-space line thickness.
  vec2 fw = fwidth(worldUV);

  // Depth-of-field circle of confusion (diameter in CSS px):
  // Flat box/disc ribbon taper on tilted sheet + zoom-transition focus pull.
  float scaleRef = u_unitPx / 360.0;
  float tiltCoc = 108.0 * (u_pitch / max(328.0 * scaleRef, 1.0)) * abs(w - 1.0) * scaleRef;
  float cocPx = (u_calm > 0.5) ? 0.0 : min(tiltCoc + u_zoomBlur * scaleRef, 44.0 * scaleRef);

  // Analytical square grid line (sharp in focus, crisp-edged ribbon when defocused).
  vec2 distCell = abs(fract(worldUV + 0.5) - 0.5);
  vec2 distPx = distCell / max(fw * u_dpr, vec2(1e-5)); // CSS px distance to nearest integer line

  float corePx = clamp(u_pitch * 0.0075 + 0.95, 1.15, 4.2);
  float coreHalf = corePx * 0.5;
  float blurHalf = max(coreHalf, cocPx * 0.5);
  float aa = 0.72;
  float covX = 1.0 - smoothstep(blurHalf - aa, blurHalf + aa, distPx.x);
  float covY = 1.0 - smoothstep(blurHalf - aa, blurHalf + aa, distPx.y);

  // Ink conservation: defocused lines widen into paler mauve-violet ribbons.
  float baseInk = 0.76;
  float inkScale = pow(min(1.0, coreHalf / max(blurHalf, 1e-4)), 0.78);
  float ink = baseInk * inkScale;
  float gridDark = 1.0 - (1.0 - covX * ink) * (1.0 - covY * ink);

  // Words composited over grid (already warped by barrel lens & motion-blurred in word FBO).
  vec2 screenUV = gl_FragCoord.xy / u_res;
  vec4 wordSample = sampleWordBokeh(screenUV, cocPx * 0.42);
  // Guard alpha bounds on additive floating-point accumulation.
  float wa = clamp(wordSample.a, 0.0, 1.0);
  vec3 wrgb = (wordSample.a > 1.0) ? (wordSample.rgb / wordSample.a) : wordSample.rgb;

  vec3 sceneUnlit = mix(CENTER_BG, GRID_INK, gridDark);

  // Circular screen-fixed radial light/vignette multiply over EVERYTHING (including text!).
  float halfDiag = length(halfCss);
  float rNorm = length(cssPx - halfCss) / max(halfDiag, 1.0);
  vec3 vig = vignetteColor(rNorm);
  vec3 lightMul = vig / CENTER_BG;

  // Slightly soften the darkest rim darkening on glyphs so maroon/teal hues stay readable.
  vec3 wordLight = pow(max(lightMul, vec3(0.0)), vec3(0.86));
  vec3 bgLit = sceneUnlit * lightMul;
  vec3 finalColor = wrgb * wordLight + bgLit * (1.0 - wa);

  // Subtle +/- 0.5/255 dither prevents banding in smooth radial gradient.
  float dither = (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) * (1.0 / 255.0);
  fragColor = vec4(clamp(finalColor + dither, 0.0, 1.0), 1.0);
}
`;

  // ---- WebGL2 Engine State ----

  const glCanvas = document.createElement("canvas");
  let gl = null;
  let glFailed = false;
  let isFloatFBO = false;

  let wordProg = null;
  let wordLoc = null;
  let wordVAO = null;
  let wordVertCount = 0;

  let finalProg = null;
  let finalLoc = null;
  let finalVAO = null;

  let wordFBO = null;
  let wordFBOTex = null;
  let fboW = 0;
  let fboH = 0;

  let cachedWorldVersion = -1;
  const wordTexCache = new Map(); // word.id -> { tex, lastUsed }
  let frameCounter = 0;

  function compileShader(type, src) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(sh) || "shader compile failed";
      gl.deleteShader(sh);
      throw new Error(log);
    }
    return sh;
  }

  function linkProgram(vsSrc, fsSrc) {
    const vs = compileShader(gl.VERTEX_SHADER, vsSrc);
    const fs = compileShader(gl.FRAGMENT_SHADER, fsSrc);
    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      const log = gl.getProgramInfoLog(prog) || "program link failed";
      gl.deleteProgram(prog);
      throw new Error(log);
    }
    return prog;
  }

  function buildWordGridVAO() {
    const verts = [];
    for (let j = 0; j < GRID_N; j += 1) {
      const y0 = j / GRID_N - 0.5;
      const y1 = (j + 1) / GRID_N - 0.5;
      for (let i = 0; i < GRID_M; i += 1) {
        const x0 = i / GRID_M - 0.5;
        const x1 = (i + 1) / GRID_M - 0.5;
        verts.push(x0, y0, x1, y0, x1, y1);
        verts.push(x0, y0, x1, y1, x0, y1);
      }
    }
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(verts), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(wordProg, "a_local");
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
    wordVertCount = verts.length / 2;
    return vao;
  }

  function buildQuadVAO() {
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(finalProg, "a_pos");
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
    return vao;
  }

  function initGL() {
    if (gl) return true;
    if (glFailed) return false;
    try {
      const ctx = glCanvas.getContext("webgl2", {
        alpha: false,
        antialias: false,
        depth: false,
        stencil: false,
        premultipliedAlpha: false,
        powerPreference: "high-performance",
      });
      if (!ctx) {
        glFailed = true;
        return false;
      }
      gl = ctx;
      isFloatFBO = Boolean(gl.getExtension("EXT_color_buffer_float") || gl.getExtension("EXT_color_buffer_half_float"));

      wordProg = linkProgram(WORD_VERT, WORD_FRAG);
      wordLoc = {
        res: gl.getUniformLocation(wordProg, "u_res"),
        unitPx: gl.getUniformLocation(wordProg, "u_unitPx"),
        camPos: gl.getUniformLocation(wordProg, "u_camPos"),
        pitch: gl.getUniformLocation(wordProg, "u_pitch"),
        tilt: gl.getUniformLocation(wordProg, "u_tilt"),
        wordPos: gl.getUniformLocation(wordProg, "u_wordPos"),
        wordSize: gl.getUniformLocation(wordProg, "u_wordSize"),
        wordRot: gl.getUniformLocation(wordProg, "u_wordRot"),
        tex: gl.getUniformLocation(wordProg, "u_tex"),
        color: gl.getUniformLocation(wordProg, "u_color"),
        weight: gl.getUniformLocation(wordProg, "u_weight"),
      };
      wordVAO = buildWordGridVAO();

      finalProg = linkProgram(FINAL_VERT, FINAL_FRAG);
      finalLoc = {
        res: gl.getUniformLocation(finalProg, "u_res"),
        dpr: gl.getUniformLocation(finalProg, "u_dpr"),
        cssRes: gl.getUniformLocation(finalProg, "u_cssRes"),
        unitPx: gl.getUniformLocation(finalProg, "u_unitPx"),
        camPos: gl.getUniformLocation(finalProg, "u_camPos"),
        pitch: gl.getUniformLocation(finalProg, "u_pitch"),
        tilt: gl.getUniformLocation(finalProg, "u_tilt"),
        zoomBlur: gl.getUniformLocation(finalProg, "u_zoomBlur"),
        calm: gl.getUniformLocation(finalProg, "u_calm"),
        wordTex: gl.getUniformLocation(finalProg, "u_wordTex"),
      };
      finalVAO = buildQuadVAO();

      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      return true;
    } catch (err) {
      console.warn("Grid WebGL2 init failed, using 2D fallback:", err);
      gl = null;
      glFailed = true;
      return false;
    }
  }

  glCanvas.addEventListener("webglcontextlost", (event) => {
    event.preventDefault();
    gl = null;
    wordFBO = null;
    wordFBOTex = null;
    fboW = fboH = 0;
    cachedWorldVersion = -1;
    wordTexCache.clear();
  });

  function ensureFBO(renderW, renderH) {
    if (wordFBO && fboW === renderW && fboH === renderH) return;
    if (wordFBO) gl.deleteFramebuffer(wordFBO);
    if (wordFBOTex) gl.deleteTexture(wordFBOTex);
    fboW = renderW;
    fboH = renderH;

    const createWithFormat = (internalFormat, type) => {
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, renderW, renderH, 0, gl.RGBA, type, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

      const fbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      if (!ok) {
        gl.deleteFramebuffer(fbo);
        gl.deleteTexture(tex);
        return null;
      }
      return { fbo, tex };
    };

    let made = isFloatFBO ? createWithFormat(gl.RGBA16F, gl.HALF_FLOAT) : null;
    if (!made) {
      isFloatFBO = false;
      made = createWithFormat(gl.RGBA8, gl.UNSIGNED_BYTE);
    }
    if (made) {
      wordFBO = made.fbo;
      wordFBOTex = made.tex;
    }
  }

  function clearWordTextures() {
    if (!gl) {
      wordTexCache.clear();
      return;
    }
    for (const entry of wordTexCache.values()) {
      gl.deleteTexture(entry.tex);
    }
    wordTexCache.clear();
  }

  function releaseResources() {
    clearWordTextures();
    if (gl) {
      if (wordFBO) gl.deleteFramebuffer(wordFBO);
      if (wordFBOTex) gl.deleteTexture(wordFBOTex);
      wordFBO = null;
      wordFBOTex = null;
      fboW = fboH = 0;
      cachedWorldVersion = -1;
    }
  }

  new MutationObserver(() => {
    if (document.body.dataset.theme !== "grid") {
      releaseResources();
    }
  }).observe(document.body, { attributeFilter: ["data-theme"] });

  function getWordTexture(wd) {
    const existing = wordTexCache.get(wd.id);
    if (existing) {
      existing.lastUsed = frameCounter;
      return existing.tex;
    }
    if (wordTexCache.size >= MAX_WORD_TEX) {
      let oldestKey = null;
      let oldestFrame = Infinity;
      for (const [k, v] of wordTexCache) {
        if (v.lastUsed < oldestFrame) {
          oldestFrame = v.lastUsed;
          oldestKey = k;
        }
      }
      if (oldestKey !== null) {
        gl.deleteTexture(wordTexCache.get(oldestKey).tex);
        wordTexCache.delete(oldestKey);
      }
    }
    const bmp = window.VinylGridLyrics.rasterizeWord(wd);
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bmp);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.generateMipmap(gl.TEXTURE_2D);
    wordTexCache.set(wd.id, { tex, lastUsed: frameCounter });
    return tex;
  }

  function estimateMaxMotionPx(frame, w, h) {
    if (frame.calm || !frame.prevCamera) return 0;
    const c0 = frame.prevCamera;
    const c1 = frame.camera;
    const du = Math.abs(c1.cu - c0.cu) * c1.pitch;
    const dv = Math.abs(c1.cv - c0.cv) * c1.pitch;
    const dZoom = Math.abs(Math.log(c1.pitch / Math.max(c0.pitch, 1))) * Math.hypot(w, h) * 0.25;
    let maxPx = Math.hypot(du, dv) + dZoom;
    for (let i = 0; i < frame.words.length; i += 1) {
      const { wd, sNow, sPrev } = frame.words[i];
      if (Math.abs(sNow - sPrev) > 0.01) {
        const radial = Math.abs(sNow - sPrev) * wd.metrics.quadW * 0.5 * c1.pitch;
        maxPx = Math.max(maxPx, radial);
      }
    }
    return maxPx;
  }

  function isWordPotentiallyVisible(wd, cam, scale, w, h) {
    if (scale <= 0.004) return false;
    const p = Math.max(cam.pitch, 1);
    const maxCellsX = (w * 1.55) / p + wd.rw * scale * 0.75;
    const maxCellsY = (h * 1.55) / p + wd.rh * scale * 0.75;
    return Math.abs(wd.cx - cam.cu) <= maxCellsX && Math.abs(wd.cy - cam.cv) <= maxCellsY;
  }

  function renderWebGL(ctx, w, h, frame) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const renderW = Math.max(1, Math.round(w * dpr));
    const renderH = Math.max(1, Math.round(h * dpr));

    if (glCanvas.width !== renderW || glCanvas.height !== renderH) {
      glCanvas.width = renderW;
      glCanvas.height = renderH;
    }
    ensureFBO(renderW, renderH);
    if (!wordFBO) return false;

    if (frame.worldVersion !== cachedWorldVersion) {
      cachedWorldVersion = frame.worldVersion;
      clearWordTextures();
    }
    frameCounter += 1;

    const unitPx = Math.min(w, h) * 0.5;
    const cam = frame.camera;

    // 1. Pass 1: Render words into screen-space FBO with exact forward barrel lens
    //    and sub-frame motion blur (words only; grid is untouched).
    gl.bindFramebuffer(gl.FRAMEBUFFER, wordFBO);
    gl.viewport(0, 0, renderW, renderH);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);

    if (!frame.empty && frame.words.length > 0) {
      const motionPx = estimateMaxMotionPx(frame, w, h);
      let samples = 1;
      if (motionPx >= 1.2) {
        samples = isFloatFBO ? (motionPx >= 14 ? 15 : 7) : 5;
      }

      gl.useProgram(wordProg);
      gl.bindVertexArray(wordVAO);
      gl.uniform2f(wordLoc.res, w, h);
      gl.uniform1f(wordLoc.unitPx, unitPx);
      gl.activeTexture(gl.TEXTURE0);
      gl.uniform1i(wordLoc.tex, 0);

      gl.enable(gl.BLEND);
      if (samples === 1) {
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        gl.uniform1f(wordLoc.weight, 1.0);
      } else {
        gl.blendFunc(gl.ONE, gl.ONE);
        gl.uniform1f(wordLoc.weight, 1.0 / samples);
      }

      const shutter = frame.shutterMs;
      for (let s = 0; s < samples; s += 1) {
        const frac = samples === 1 ? 1.0 : s / (samples - 1);
        const sampleMs = frame.ms - shutter * (1.0 - frac);
        const sCam = samples === 1 ? cam : frame.sampleCamera(sampleMs);

        gl.uniform2f(wordLoc.camPos, sCam.cu, sCam.cv);
        gl.uniform1f(wordLoc.pitch, sCam.pitch);
        gl.uniform2f(wordLoc.tilt, sCam.tx, sCam.ty);

        for (let i = 0; i < frame.words.length; i += 1) {
          const item = frame.words[i];
          const wd = item.wd;
          const sc = samples === 1 ? item.sNow : frame.wordScaleAt(wd, sampleMs);
          if (!isWordPotentiallyVisible(wd, sCam, sc, w, h)) continue;

          const tex = getWordTexture(wd);
          gl.bindTexture(gl.TEXTURE_2D, tex);
          gl.uniform2f(wordLoc.wordPos, wd.cx, wd.cy);
          gl.uniform2f(wordLoc.wordSize, wd.metrics.quadW * sc, wd.metrics.quadH * sc);
          gl.uniform2f(wordLoc.wordRot, Math.cos(wd.rotRad), Math.sin(wd.rotRad));
          gl.uniform3f(wordLoc.color, wd.color[0], wd.color[1], wd.color[2]);
          gl.drawArrays(gl.TRIANGLES, 0, wordVertCount);
        }
      }
      gl.disable(gl.BLEND);
      gl.bindVertexArray(null);
    }

    // 2. Pass 2: Fullscreen analytical grid (unblurred by motion, crisp disc bokeh DoF),
    //    word composite with DoF, and screen-fixed radial lavender->navy multiply.
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, renderW, renderH);
    gl.useProgram(finalProg);
    gl.bindVertexArray(finalVAO);

    const zoomBlur = frame.calm ? 0 : Math.min(Math.abs(cam.logZoomVel) * 5.8, 16.0);
    gl.uniform2f(finalLoc.res, renderW, renderH);
    gl.uniform1f(finalLoc.dpr, dpr);
    gl.uniform2f(finalLoc.cssRes, w, h);
    gl.uniform1f(finalLoc.unitPx, unitPx);
    gl.uniform2f(finalLoc.camPos, cam.cu, cam.cv);
    gl.uniform1f(finalLoc.pitch, cam.pitch);
    gl.uniform2f(finalLoc.tilt, cam.tx, cam.ty);
    gl.uniform1f(finalLoc.zoomBlur, zoomBlur);
    gl.uniform1f(finalLoc.calm, frame.calm ? 1.0 : 0.0);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, wordFBOTex);
    gl.uniform1i(finalLoc.wordTex, 0);

    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindVertexArray(null);

    ctx.drawImage(glCanvas, 0, 0, w, h);
    return true;
  }

  // ---- 2D Canvas Fallback (if WebGL2 is unavailable) ----

  function projectPoint2D(u, v, cam, w, h, unitPx) {
    const dX = u - cam.cu;
    const dY = v - cam.cv;
    const a = unitPx / Math.max(cam.pitch, 1);
    const denom = a - cam.tx * dX - cam.ty * dY;
    if (denom <= 0.1) return null;
    const qx = ((dX / denom) * unitPx) / (w * 0.5);
    const qy = ((dY / denom) * unitPx) / (h * 0.5);
    const m = Math.hypot(qx, qy);
    const k = m < 1e-4 ? 1 : (Math.atan(LENS_K * m) / LENS_K) / m;
    return [w * 0.5 * (1 + qx * k), h * 0.5 * (1 + qy * k)];
  }

  function renderFallback2D(ctx, w, h, frame) {
    const halfDiag = Math.hypot(w * 0.5, h * 0.5);
    const grad = ctx.createRadialGradient(w * 0.5, h * 0.5, 0, w * 0.5, h * 0.5, halfDiag);
    for (const [stop, rgb] of VIGNETTE_STOPS) {
      grad.addColorStop(stop, `rgb(${Math.round(rgb[0] * 255)}, ${Math.round(rgb[1] * 255)}, ${Math.round(rgb[2] * 255)})`);
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    const unitPx = Math.min(w, h) * 0.5;
    const cam = frame.camera;
    const range = Math.ceil((Math.hypot(w, h) / Math.max(cam.pitch, 20)) * 1.15);
    const u0 = Math.floor(cam.cu - range);
    const u1 = Math.ceil(cam.cu + range);
    const v0 = Math.floor(cam.cv - range);
    const v1 = Math.ceil(cam.cv + range);

    ctx.strokeStyle = "rgba(19, 14, 56, 0.55)";
    ctx.lineWidth = Math.max(1, Math.min(2.6, cam.pitch * 0.009));
    ctx.beginPath();
    for (let u = u0; u <= u1; u += 1) {
      let started = false;
      for (let v = v0; v <= v1; v += 0.25) {
        const pt = projectPoint2D(u, v, cam, w, h, unitPx);
        if (!pt) { started = false; continue; }
        if (!started) { ctx.moveTo(pt[0], pt[1]); started = true; }
        else ctx.lineTo(pt[0], pt[1]);
      }
    }
    for (let v = v0; v <= v1; v += 1) {
      let started = false;
      for (let u = u0; u <= u1; u += 0.25) {
        const pt = projectPoint2D(u, v, cam, w, h, unitPx);
        if (!pt) { started = false; continue; }
        if (!started) { ctx.moveTo(pt[0], pt[1]); started = true; }
        else ctx.lineTo(pt[0], pt[1]);
      }
    }
    ctx.stroke();

    if (!frame.empty) {
      ctx.textAlign = "center";
      ctx.textBaseline = "alphabetic";
      for (const { wd, sNow } of frame.words) {
        if (!isWordPotentiallyVisible(wd, cam, sNow, w, h)) continue;
        const pt = projectPoint2D(wd.cx, wd.cy, cam, w, h, unitPx);
        if (!pt) continue;
        const dX = wd.cx - cam.cu;
        const dY = wd.cy - cam.cv;
        const a = unitPx / Math.max(cam.pitch, 1);
        const denom = a - cam.tx * dX - cam.ty * dY;
        if (denom <= 0.1) continue;
        const perspPitch = cam.pitch * Math.min(Math.max(a / denom, 0.25), 2.5);
        const pxSize = wd.sizeCells * sNow * perspPitch;
        if (pxSize < 2) continue;
        const r = Math.round(wd.color[0] * 255);
        const g = Math.round(wd.color[1] * 255);
        const b = Math.round(wd.color[2] * 255);
        ctx.save();
        ctx.translate(pt[0], pt[1]);
        ctx.rotate(wd.rotRad);
        ctx.fillStyle = `rgb(${r},${g},${b})`;
        ctx.font = `${wd.weight} ${pxSize.toFixed(1)}px ${window.VinylGridLyrics.FONT}`;
        const baseOffset = (wd.metrics.ascCells - wd.metrics.descCells) * 0.5 * sNow * perspPitch;
        ctx.fillText(wd.text, 0, baseOffset);
        ctx.restore();
      }
    }
  }

  // ---- Scene Entry Point ----

  function grid(ctx, w, h) {
    const api = window.VinylGridLyrics;
    if (!api) return;
    const frame = api.getFrame(w, h, performance.now());
    if (initGL() && renderWebGL(ctx, w, h, frame)) return;
    renderFallback2D(ctx, w, h, frame);
  }

  window.VinylScenes = Object.assign(window.VinylScenes || {}, { grid });
})();
