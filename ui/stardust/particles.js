// Stardust particle layer: bokeh, luminous motes, fine dust and radial warp streaks.
// Buffers are static; all motion is computed in the vertex shader.
(() => {
  'use strict';
  if (!window.Stardust) {
    console.warn('stardust/particles: window.Stardust is missing (load core.js first)');
    return;
  }

  // Draw order is back to front. speed = depth units per second while playing.
  const KINDS = [
    { id: 2, count: 1500, speed: 0.010 }, // tiny dust
    { id: 0, count: 46,   speed: 0.016 }, // soft bokeh
    { id: 1, count: 240,  speed: 0.020 }, // luminous stardust
    { id: 3, count: 64,   speed: 0.085 }, // warp streaks
  ];
  const PAUSED_PACE = 0.3;
  const WOBBLE_PERIOD = Math.PI * 200; // every wobble frequency is a multiple of 0.01

  const VERT = `#version 300 es
  precision highp float;
  layout(location = 0) in vec4 aSeed;
  uniform vec2 uRes;
  uniform float uKind, uTravel, uTime, uPace;
  uniform vec3 uTintA, uTintB;
  out vec2 vUv;
  out vec3 vColor;
  out float vAlpha;
  flat out int vKind;

  const vec2 CENTRE = vec2(0.0, 0.10); // vanishing point, clip space
  const float TAU = 6.2831853;

  void main() {
    int kind = int(uKind + 0.5);
    vec2 corner = vec2((gl_VertexID & 1) == 0 ? -1.0 : 1.0,
                       (gl_VertexID & 2) == 0 ? -1.0 : 1.0);
    float unit = min(uRes.x, uRes.y);
    float spread = 0.5 * max(uRes.x, uRes.y);
    float z = fract(aSeed.z - uTravel);          // 1 = far, 0 = near
    float depth = mix(0.22, 1.25, z);
    float fade = smoothstep(0.0, 0.14, z) * (1.0 - smoothstep(0.78, 1.0, z));
    float closeness = 1.0 - z;
    vec2 centrePx = (CENTRE * 0.5 + 0.5) * uRes;

    float rnd = fract(aSeed.w * 7.31);
    vec3 tint = mix(uTintA, uTintB, step(0.5, fract(aSeed.w * 13.7)));
    vColor = mix(vec3(1.0, 0.93, 0.83), tint, 0.08 + 0.24 * rnd);
    vKind = kind;
    vUv = corner;

    vec2 px;
    if (kind == 3) {
      float angle = aSeed.x * TAU;
      vec2 lateral = vec2(cos(angle), sin(angle)) * (0.22 + 1.05 * aSeed.y);
      float tail = depth + depth * (0.05 + 0.11 * uPace) * (0.6 + 0.8 * aSeed.w);
      vec2 head = centrePx + lateral * spread * 0.55 / depth;
      vec2 back = centrePx + lateral * spread * 0.55 / tail;
      vec2 along = head - back;
      vec2 dir = along / max(length(along), 0.001);
      float halfW = max(unit * 0.0009 / sqrt(depth), 0.9);
      float t = corner.x * 0.5 + 0.5;            // 0 = tail, 1 = head
      px = mix(back - dir * halfW, head + dir * halfW, t)
         + vec2(-dir.y, dir.x) * halfW * corner.y * mix(0.45, 1.0, t);
      // keep the middle of the screen calm
      float away = smoothstep(0.08, 0.34, length(head - centrePx) / unit);
      vAlpha = fade * away * mix(0.14, 0.48, closeness) * (0.55 + 0.45 * uPace);
    } else {
      vec2 lateral = (aSeed.xy * 2.0 - 1.0) * 1.35;
      float f1 = 0.01 * floor(6.0 + 22.0 * aSeed.w);
      float f2 = 0.01 * floor(5.0 + 17.0 * rnd);
      lateral += 0.022 * vec2(sin(uTime * f1 + aSeed.x * TAU),
                              cos(uTime * f2 + aSeed.y * TAU));
      vec2 centre = centrePx + lateral * spread * 0.72 / depth;

      float radius, alpha;
      if (kind == 0) {                           // bokeh
        radius = unit * (0.007 + 0.011 * rnd) / depth;
        alpha = mix(0.055, 0.15, rnd) * (1.0 - 0.35 * smoothstep(0.55, 1.0, closeness));
      } else if (kind == 1) {                    // luminous stardust
        radius = unit * (0.0022 + 0.0026 * rnd) / depth;
        alpha = mix(0.28, 0.85, closeness) * (0.6 + 0.4 * rnd);
        alpha *= 0.9 + 0.1 * sin(uTime * (f1 + 0.3) + aSeed.w * TAU);
      } else {                                   // dust
        radius = unit * (0.0007 + 0.0010 * rnd) / depth;
        alpha = mix(0.15, 0.55, closeness) * (0.4 + 0.6 * rnd);
      }
      // sprites under a pixel dim instead of shimmering
      float drawn = max(radius, 1.2);
      alpha *= mix(0.45, 1.0, min(radius / drawn, 1.0));
      px = centre + corner * drawn;
      vAlpha = alpha * fade;
    }
    gl_Position = vec4(px / uRes * 2.0 - 1.0, 0.0, 1.0);
  }`;

  const FRAG = `#version 300 es
  precision mediump float;
  in vec2 vUv;
  in vec3 vColor;
  in float vAlpha;
  flat in int vKind;
  out vec4 outColor;

  void main() {
    float a;
    if (vKind == 3) {
      float t = vUv.x * 0.5 + 0.5;
      a = t * t * (1.0 - smoothstep(0.9, 1.0, t)) * exp(-3.0 * vUv.y * vUv.y)
        * (1.0 - smoothstep(0.7, 1.0, abs(vUv.y)));
    } else {
      float r = length(vUv);
      if (r >= 1.0) discard;
      if (vKind == 0) {        // soft disc with a faint brighter rim
        a = (1.0 - smoothstep(0.55, 1.0, r)) * (0.75 + 0.25 * smoothstep(0.3, 0.75, r));
      } else if (vKind == 1) { // bright core, gentle halo
        a = (exp(-18.0 * r * r) + 0.28 * exp(-3.5 * r * r)) * (1.0 - smoothstep(0.75, 1.0, r));
      } else {
        a = 1.0 - smoothstep(0.2, 1.0, r);
      }
    }
    a *= vAlpha;
    // premultiplied, mostly additive
    outColor = vec4(vColor * a, a * 0.35);
  }`;

  let program = null;
  let uniforms = null;
  let sets = [];
  let travel = [];
  let wobble = 0;
  let pace = -1;
  const tintA = new Float32Array([1, 0.93, 0.83]);
  const tintB = new Float32Array([1, 0.93, 0.83]);

  function compile(gl, type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return shader;
    console.warn('stardust/particles shader:', gl.getShaderInfoLog(shader));
    gl.deleteShader(shader);
    return null;
  }

  function link(gl) {
    const vs = compile(gl, gl.VERTEX_SHADER, VERT);
    const fs = compile(gl, gl.FRAGMENT_SHADER, FRAG);
    let result = null;
    if (vs && fs) {
      result = gl.createProgram();
      gl.attachShader(result, vs);
      gl.attachShader(result, fs);
      gl.linkProgram(result);
      if (!gl.getProgramParameter(result, gl.LINK_STATUS)) {
        console.warn('stardust/particles link:', gl.getProgramInfoLog(result));
        gl.deleteProgram(result);
        result = null;
      }
    }
    if (vs) gl.deleteShader(vs);
    if (fs) gl.deleteShader(fs);
    return result;
  }

  // Fixed-seed generator, so the field looks the same after a context restore.
  function random(seed) {
    return () => {
      seed = (seed + 0x6D2B79F5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // Scaled to full brightness so dark art still reads as light.
  function setTint(out, rgb) {
    if (!rgb) return;
    const max = Math.max(rgb[0], rgb[1], rgb[2]);
    if (!(max > 0.09)) { out[0] = 1; out[1] = 0.93; out[2] = 0.83; return; }
    out[0] = rgb[0] / max;
    out[1] = rgb[1] / max;
    out[2] = rgb[2] / max;
  }

  const layer = {
    order: 1,

    init(gl) {
      program = link(gl);
      sets = [];
      travel = KINDS.map(() => 0);
      wobble = 0;
      pace = -1;
      if (!program) return;

      uniforms = {};
      for (const name of ['uRes', 'uKind', 'uTravel', 'uTime', 'uPace', 'uTintA', 'uTintB']) {
        uniforms[name] = gl.getUniformLocation(program, name);
      }

      sets = KINDS.map((kind, index) => {
        const next = random(0x5EED + index * 977);
        const data = new Float32Array(kind.count * 4);
        for (let i = 0; i < data.length; i++) data[i] = next();
        const vao = gl.createVertexArray();
        const buffer = gl.createBuffer();
        gl.bindVertexArray(vao);
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
        gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
        gl.enableVertexAttribArray(0);
        gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
        gl.vertexAttribDivisor(0, 1);
        return { vao, buffer };
      });
      gl.bindVertexArray(null);
      gl.bindBuffer(gl.ARRAY_BUFFER, null);
    },

    frame(gl, state) {
      if (!program) return;
      const width = gl.drawingBufferWidth;
      const height = gl.drawingBufferHeight;
      if (!width || !height) return;

      const reduced = !!state.reduced;
      const dt = state.dt > 0 ? Math.min(state.dt, 0.1) : 0; // seconds

      const target = state.playing ? 1 : PAUSED_PACE;
      pace = pace < 0 ? target : pace + (target - pace) * (1 - Math.exp(-dt * 1.6));
      if (!reduced) {
        wobble = (wobble + dt * (0.45 + 0.55 * pace)) % WOBBLE_PERIOD;
        for (let i = 0; i < KINDS.length; i++) {
          travel[i] = (travel[i] + dt * KINDS[i].speed * pace) % 1;
        }
      }

      const palette = state.palette;
      if (palette) {
        setTint(tintA, palette[0]);
        setTint(tintB, palette[1] || palette[0]);
      }

      const q = state.quality >= 0 ? Math.min(state.quality, 1) : 1;
      const density = 0.25 + 0.75 * q;

      gl.useProgram(program);
      gl.uniform2f(uniforms.uRes, width, height);
      gl.uniform1f(uniforms.uTime, reduced ? 0 : wobble);
      gl.uniform1f(uniforms.uPace, pace);
      gl.uniform3fv(uniforms.uTintA, tintA);
      gl.uniform3fv(uniforms.uTintB, tintB);

      for (let i = 0; i < KINDS.length; i++) {
        const kind = KINDS[i];
        if (reduced && kind.id !== 2) continue; // still dust only
        gl.uniform1f(uniforms.uKind, kind.id);
        gl.uniform1f(uniforms.uTravel, reduced ? 0 : travel[i]);
        gl.bindVertexArray(sets[i].vao);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, Math.round(kind.count * density));
      }
      gl.bindVertexArray(null);
    },

    dispose(gl) {
      for (const set of sets) {
        gl.deleteVertexArray(set.vao);
        gl.deleteBuffer(set.buffer);
      }
      if (program) gl.deleteProgram(program);
      sets = [];
      program = null;
      uniforms = null;
    },
  };

  window.Stardust.add(layer);
})();
