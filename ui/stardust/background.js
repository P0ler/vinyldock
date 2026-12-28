// Kinetic Stardust background: the cover enlarged and blurred inside a rounded
// screen, lit from the middle in its own colours, with song progress on the
// bottom edge. Every colour comes from state.palette or the cover.
(() => {
  const SIZE = 160;
  const FADE_S = 1.2;
  const EMPTY_AFTER_S = 2.5;

  const VERTEX = `#version 300 es
void main() {
  gl_Position = vec4(vec2((gl_VertexID << 1) & 2, gl_VertexID & 2) * 2.0 - 1.0, 0.0, 1.0);
}`;

  const FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D uOld, uNew;
uniform vec2 uSize, uPointer;
uniform vec3 uFirst, uSecond;
uniform float uDpr, uMix, uTime, uEnergy, uProgress;
out vec4 color;

const float HALF_PI = 1.5707963;

float box(vec2 p, vec2 half_, float r) {
  vec2 q = abs(p) - half_ + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

vec3 screenBlend(vec3 a, vec3 b) { return 1.0 - (1.0 - a) * (1.0 - b); }

void main() {
  vec2 p = vec2(gl_FragCoord.x, uSize.y * uDpr - gl_FragCoord.y) / uDpr;
  float inset = clamp(min(uSize.x, uSize.y) * 0.025, 8.0, 18.0);
  float radius = inset * 2.4;
  vec2 centre = uSize * 0.5;
  vec2 halfSize = centre - inset;
  float d = box(p - centre, halfSize, radius);
  vec2 n = (p - centre) / halfSize;

  // The enlarged cover, over a palette gradient that shows when there is none.
  float side = max(uSize.x, uSize.y) * (1.3 + 0.04 * sin(uTime * 0.07));
  vec2 drift = vec2(sin(uTime * 0.061), cos(uTime * 0.047)) * 0.035;
  vec2 uv = (p - centre) / side + 0.5 + drift + uPointer * 0.022;
  uv += 0.015 * vec2(sin(uv.y * 5.0 + uTime * 0.13), cos(uv.x * 4.0 - uTime * 0.11)) * min(uTime, 1.0);
  vec4 art = mix(texture(uOld, uv), texture(uNew, uv), uMix);
  vec3 gradient = mix(uFirst, uSecond, smoothstep(0.1, 0.9, uv.x * 0.6 + uv.y * 0.4)) * 0.55;
  vec3 c = art.rgb + gradient * (1.0 - art.a);
  float lum = dot(c, vec3(0.299, 0.587, 0.114));
  c = max(mix(vec3(lum), c, 1.65), 0.0);
  c *= 0.95 / (1.0 + 0.5 * lum); // Bright covers are held back so words stay readable.

  // Coloured light around the middle.
  float aspect = uSize.x / uSize.y;
  vec2 m = (p - centre) / min(uSize.x, uSize.y) - uPointer * 0.04;
  vec2 orbit = vec2(cos(uTime * 0.17) * 0.22 * max(aspect, 1.0), sin(uTime * 0.23) * 0.14);
  float one = exp(-dot(m - orbit, m - orbit) * 5.0);
  float two = exp(-dot(m + orbit, m + orbit) * 4.0);
  c = screenBlend(c, clamp((uFirst * one * 0.34 + uSecond * two * 0.3) * uEnergy, 0.0, 1.0));
  c *= 1.0 - 0.5 * smoothstep(0.35, 1.35, length(n));

  // Outside the screen: near black, with the colours spilling a little.
  vec3 spill = mix(uFirst, uSecond, clamp(p.x / uSize.x, 0.0, 1.0));
  vec3 outside = spill * (0.025 + 0.2 * exp(-max(d, 0.0) / (inset * 0.55)) * uEnergy);
  float inside = clamp(0.5 - d * uDpr, 0.0, 1.0);
  vec3 result = mix(outside, c, inside);
  result += spill * 0.16 * (1.0 - smoothstep(0.0, 1.2, abs(d + 0.6))); // Rim.

  // Progress follows the bottom edge and both lower corners.
  float left = inset, right = uSize.x - inset, bottom = uSize.y - inset;
  float straight = right - left - radius * 2.0;
  float cy = bottom - radius;
  if (uProgress >= 0.0 && p.y >= cy) {
    float along;
    if (p.x < left + radius) along = radius * atan(p.y - cy, left + radius - p.x);
    else if (p.x > right - radius) along = radius * (HALF_PI + atan(p.x - right + radius, p.y - cy)) + straight;
    else along = radius * HALF_PI + p.x - left - radius;
    float total = straight + radius * HALF_PI * 2.0;
    float done = uProgress * total;
    float edge = abs(d + 1.5);
    vec3 paint = mix(uSecond, uFirst, along / total);
    float filled = clamp(done - along + 0.5, 0.0, 1.0);
    result = mix(result, paint, filled * clamp(1.75 - edge, 0.0, 1.0));
    result += paint * filled * 0.35 * exp(-edge / 4.0) * inside;
    float head = length(vec2(along - done, d + 1.5));
    result += paint * 0.6 * exp(-head / 4.0) * step(0.001, uProgress);
  }

  float grain = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
  color = vec4(clamp(result + (grain - 0.5) / 255.0, 0.0, 1.0), 1.0);
}`;

  // The blurred covers live in 2D canvases, so they survive a lost context.
  function surface() {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = SIZE;
    return canvas;
  }
  const previous = surface();
  const next = surface();
  let source = "";
  let missing = 0;
  let fade = 1;
  let energy = 1;
  let drawTime = 0;

  let program = null;
  let vao = null;
  let textures = [];
  let uniforms = {};

  // Swaps in a new cover (or none), starting from whatever is on screen now.
  function change(art) {
    const old = previous.getContext("2d");
    if (fade >= 1) old.clearRect(0, 0, SIZE, SIZE);
    old.globalAlpha = Math.min(fade, 1);
    old.drawImage(next, 0, 0);
    old.globalAlpha = 1;
    const ctx = next.getContext("2d");
    ctx.clearRect(0, 0, SIZE, SIZE);
    if (art) {
      // Drawn oversized so the blur has no dark border.
      ctx.filter = "blur(3px)";
      const scale = (SIZE * 1.2) / Math.min(art.naturalWidth, art.naturalHeight);
      const w = art.naturalWidth * scale;
      const h = art.naturalHeight * scale;
      ctx.drawImage(art, (SIZE - w) / 2, (SIZE - h) / 2, w, h);
      ctx.filter = "none";
    }
    fade = 0;
  }

  function upload(gl, texture, canvas) {
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  }

  function compile(gl, type, text) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, text);
    gl.compileShader(shader);
    return shader;
  }

  function init(gl) {
    const shaders = [compile(gl, gl.VERTEX_SHADER, VERTEX), compile(gl, gl.FRAGMENT_SHADER, FRAGMENT)];
    program = gl.createProgram();
    for (const shader of shaders) gl.attachShader(program, shader);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) {
      const log = [gl.getProgramInfoLog(program), ...shaders.map((s) => gl.getShaderInfoLog(s))].join("\n");
      throw new Error(log);
    }
    for (const shader of shaders) gl.deleteShader(shader);
    uniforms = {};
    for (const name of ["uOld", "uNew", "uSize", "uPointer", "uFirst", "uSecond", "uDpr", "uMix", "uTime", "uEnergy", "uProgress"]) {
      uniforms[name] = gl.getUniformLocation(program, name);
    }
    vao = gl.createVertexArray();
    textures = [previous, next].map((canvas) => {
      const texture = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, texture);
      for (const [key, value] of [
        [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
        [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
        [gl.TEXTURE_WRAP_S, gl.MIRRORED_REPEAT],
        [gl.TEXTURE_WRAP_T, gl.MIRRORED_REPEAT],
      ]) gl.texParameteri(gl.TEXTURE_2D, key, value);
      upload(gl, texture, canvas);
      return texture;
    });
  }

  function frame(gl, state) {
    missing = state.art ? 0 : missing + state.dt;
    const art = state.art;
    const wanted = art ? art.src : missing > EMPTY_AFTER_S || !state.trackKey ? "" : source;
    if (wanted !== source) {
      source = wanted;
      change(art);
      upload(gl, textures[0], previous);
      upload(gl, textures[1], next);
    }
    fade = Math.min(fade + state.dt / FADE_S, 1);
    energy += ((state.playing ? 1 : 0.6) - energy) * (1 - Math.exp(-state.dt * 2));
    if (!state.reduced) drawTime += state.dt;

    gl.useProgram(program);
    gl.bindVertexArray(vao);
    textures.forEach((texture, unit) => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, texture);
    });
    gl.uniform1i(uniforms.uOld, 0);
    gl.uniform1i(uniforms.uNew, 1);
    gl.uniform2f(uniforms.uSize, state.width, state.height);
    gl.uniform2f(uniforms.uPointer, state.pointer.x, state.pointer.y);
    gl.uniform3fv(uniforms.uFirst, state.palette[0]);
    gl.uniform3fv(uniforms.uSecond, state.palette[1]);
    gl.uniform1f(uniforms.uDpr, state.dpr);
    gl.uniform1f(uniforms.uMix, fade * fade * (3 - 2 * fade));
    gl.uniform1f(uniforms.uTime, drawTime);
    gl.uniform1f(uniforms.uEnergy, energy);
    gl.uniform1f(uniforms.uProgress, state.durationMs > 0 ? Math.min(state.positionMs / state.durationMs, 1) : -1);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  function dispose(gl) {
    for (const texture of textures) gl.deleteTexture(texture);
    gl.deleteVertexArray(vao);
    gl.deleteProgram(program);
    textures = [];
    vao = program = null;
  }

  window.Stardust?.add({ order: 0, init, frame, dispose });
})();
