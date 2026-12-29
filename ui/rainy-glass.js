// The wet window for Rainy Night, worked out on the graphics card, after the
// look of a lyric short: fine spray, half-moon drops and thin runs of water
// falling, all seen only against the light of the words. Load before rainy.js.
(() => {
  const VERTEX = `attribute vec2 corner; varying vec2 uv;
    void main() { uv = vec2(corner.x + 1.0, 1.0 - corner.y) / 2.0; gl_Position = vec4(corner, 0.0, 1.0); }`;

  // Lengths are in units of a seven-hundredth of the window's height.
  const FRAGMENT = `precision highp float;
    varying vec2 uv;
    uniform sampler2D behind;
    uniform vec2 size;
    uniform float time;

    vec3 hash(vec2 p) {
      vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
      q += dot(q, q.yxz + 33.33);
      return fract((q.xxy + q.yzz) * q.zyx);
    }

    vec3 look(vec2 p) { return texture2D(behind, p / size).rgb; }

    // Water is clear: it only bends and blocks the light behind it, so on plain
    // black there is nothing to see. d is the place within the drop, -1 to 1.
    void drop(inout vec3 colour, vec2 at, vec2 d, float radius, float unit) {
      // Water clings unevenly: no two drops the same outline.
      float turn = atan(d.y, d.x);
      float seed = radius * 37.0;
      float m = length(d) * (1.0 + 0.16 * sin(turn * 2.0 + seed) + 0.09 * sin(turn * 3.0 - seed * 2.0));
      if (m > 1.0) return;
      // The light from a little way off, seen upside down through the drop.
      vec3 bent = look(at - d * radius * unit * 3.0);
      vec3 near = (look(at + vec2(0.0, 26.0 * unit)) + look(at - vec2(0.0, 26.0 * unit))
        + look(at + vec2(26.0 * unit, 0.0)) + look(at - vec2(26.0 * unit, 0.0))) * 0.25;
      // Dark in the upper part, a bright half moon along the bottom.
      float moon = smoothstep(0.55, 0.95, length(d - vec2(0.0, -0.45))) * smoothstep(0.0, 0.4, d.y);
      vec3 inside = bent * mix(0.12, 0.75, smoothstep(-0.2, 0.7, d.y));
      inside += (near * 1.3 + bent * 0.7) * moon;
      colour = mix(colour, inside, smoothstep(1.0, 0.72, m));
    }

    // Fine spray: one tiny uneven speck in some of the cells.
    void specks(inout vec3 colour, vec2 at, vec2 p, float cell, float chance, float least, float most, float unit) {
      vec2 id = floor(p / cell);
      vec3 r = hash(id + cell);
      if (r.z > chance) return;
      vec3 s = hash(id * 1.7 + cell + 9.0);
      float radius = mix(least, most, s.x * s.x);
      vec2 d = (p - (id + 0.25 + 0.5 * r.xy) * cell) / radius;
      d *= vec2(0.8 + 0.6 * s.y, 0.8 + 0.6 * s.z);
      drop(colour, at, d, radius, unit);
    }

    // A thin wavy run of water falling down its column, a drop at its foot.
    void streaks(inout vec3 colour, vec2 at, vec2 p, float column, float high, float seed, float unit) {
      float id = floor(p.x / column);
      vec3 r = hash(vec2(id, seed));
      float gone = time * (0.16 + 0.42 * r.x) + r.y * 1.7;
      float turn = floor(gone / 1.7);
      vec3 s = hash(vec2(id + turn * 17.0, seed + 3.0));
      if (s.x > 0.4) return; // Few runs at once, as on a real pane.
      float t = gone - turn * 1.7;
      float y = (t + sin(t * 13.0 + r.z * 6.0) / 24.0) * high * 1.25 - high * 0.2;
      float tail = high * (0.05 + 0.13 * s.y);
      float x = (id + 0.25 + 0.5 * s.z) * column;
      x += sin(p.y * 0.045 + s.x * 9.0) * 3.0 + sin(p.y * 0.13 + s.y * 9.0) * 1.2;
      float above = y - p.y;
      if (above > 0.0 && above < tail) {
        float left = 1.0 - above / tail;
        float wide = 1.8 + 3.0 * left;
        float across = (p.x - x) / wide;
        if (abs(across) < 1.0) {
          // A dark side and a lit side, as a ridge of water has.
          vec3 lit = look(at - vec2(22.0 * unit, 0.0)) + look(at + vec2(22.0 * unit, 0.0));
          vec3 ridge = colour * (across < 0.1 ? 0.2 : 1.0) + lit * 0.9 * smoothstep(0.35, 0.0, abs(across - 0.45));
          colour = mix(colour, ridge, (1.0 - across * across) * smoothstep(0.0, 0.5, left));
        }
      }
      float radius = 4.0 + 5.0 * s.y;
      drop(colour, at, (p - vec2(x, y)) / (radius * vec2(1.0, 1.15)), radius, unit);
    }

    void main() {
      float unit = size.y / 700.0;
      vec2 p = uv * size / unit;
      float high = size.y / unit;
      vec2 at = uv * size;
      vec3 colour = look(at);

      specks(colour, at, p, 8.0, 0.22, 0.7, 1.7, unit);
      specks(colour, at, p + 3.0, 21.0, 0.3, 1.2, 3.2, unit);
      specks(colour, at, p + 11.0, 79.0, 0.3, 4.0, 11.0, unit);
      streaks(colour, at, p, 71.0, high, 1.0, unit);
      streaks(colour, at, p + vec2(41.0, 0.0), 127.0, high, 2.0, unit);
      gl_FragColor = vec4(colour, 1.0);
    }`;

  const canvas = document.createElement("canvas");
  let gl = null;
  let uniform = null;
  let broken = false;

  function prepare() {
    gl = canvas.getContext("webgl", { antialias: false, alpha: false });
    if (!gl) return false;
    const program = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) console.warn("rain:", gl.getShaderInfoLog(shader));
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
    uniform = { size: gl.getUniformLocation(program, "size"), time: gl.getUniformLocation(program, "time") };
    return true;
  }

  // Puts the wet pane over what `ctx` already shows. False if it cannot.
  function glass(ctx, time) {
    if (broken || (!gl && !prepare())) {
      broken = true;
      return false;
    }
    if (gl.isContextLost()) return false;
    const { width, height } = ctx.canvas;
    if (canvas.width !== width || canvas.height !== height) [canvas.width, canvas.height] = [width, height];
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, ctx.canvas);
    gl.viewport(0, 0, width, height);
    gl.uniform2f(uniform.size, width, height);
    gl.uniform1f(uniform.time, time);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(canvas, 0, 0);
    ctx.restore();
    return true;
  }

  window.RainGlass = glass;
})();
