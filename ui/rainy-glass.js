// The wet window for Rainy Night, worked out on the graphics card. Each drop is
// a little lens: it bends and flips what is behind it, darkens at its rim and
// catches a light. Big ones slide down and leave a clear, beaded trail. Load
// before rainy.js.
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

    // What one place on the glass is: the drop's surface slope, how much of a
    // drop it is, how large, and how wet a trail has left it.
    struct Water { vec2 slope; float body; float radius; float wet; float edge; };

    void place(inout Water water, vec2 d, float radius, float strength) {
      float m = length(d);
      float inside = smoothstep(1.0, 0.86, m) * strength;
      if (inside > water.body) {
        water.body = inside;
        water.slope = d;
        water.radius = radius;
      }
    }

    // Still drops scattered over the pane.
    void beads(inout Water water, vec2 p, float cell, float chance, float least, float most) {
      vec2 id = floor(p / cell);
      vec3 r = hash(id + cell);
      if (r.z > chance) return;
      vec3 s = hash(id * 1.7 + cell + 9.0);
      float radius = mix(least, most, s.x * s.x);
      vec2 centre = (id + 0.25 + 0.5 * r.xy) * cell;
      vec2 d = (p - centre) / radius;
      // Never quite round.
      d *= vec2(1.0 + 0.16 * (s.y - 0.5), 0.9 + 0.12 * s.z);
      d.x += 0.1 * sin(d.y * 3.0 + s.z * 6.0);
      place(water, d, radius, 1.0);
    }

    // Drops that run down, one to a column, catching and slipping.
    void slides(inout Water water, vec2 p, float column, float high, float seed) {
      float id = floor(p.x / column);
      vec3 r = hash(vec2(id, seed));
      float speed = 0.05 + 0.2 * r.x * r.x;
      float gone = time * speed + r.y * 1.6;
      float turn = floor(gone / 1.6);
      float t = gone - turn * 1.6;
      vec3 s = hash(vec2(id + turn * 17.0, seed + 3.0));
      float y = (t + sin(t * 15.0 + r.z * 6.0) / 21.0) * high * 1.2 - high * 0.1;
      float wobble = sin(p.y * 0.021 + s.x * 6.0) * 3.5 + sin(p.y * 0.067 + s.y * 6.0) * 1.4;
      float x = (id + 0.3 + 0.4 * s.z) * column + wobble;
      float radius = 9.0 + 7.0 * s.y;

      vec2 d = (p - vec2(x, y)) / radius;
      // Fat at the bottom, drawn out to a neck above.
      if (d.y < 0.0) { d.x *= 1.0 - d.y * 0.45; d.y *= 0.66; }
      place(water, d, radius, 1.0);

      float above = y - p.y;
      float trail = high * (0.16 + 0.3 * r.z);
      if (above > 0.0 && above < trail) {
        float left = 1.0 - above / trail;
        float across = abs(p.x - x) / (radius * 0.75);
        water.wet = max(water.wet, smoothstep(1.0, 0.35, across) * left);
        water.edge = max(water.edge, smoothstep(0.3, 0.0, abs(across - 0.72)) * left);
        // Little drops left behind along the way.
        float k = floor(p.y / 15.0);
        vec3 b = hash(vec2(k, id + turn * 5.0 + seed));
        float small = radius * (0.16 + 0.22 * b.x) * (0.35 + 0.65 * left);
        vec2 at = vec2(x + (b.y - 0.5) * radius, (k + 0.3 + 0.4 * b.z) * 15.0);
        if (at.y < y - radius * 1.8) place(water, (p - at) / small, small, step(0.35, b.z) * left);
      }
    }

    // The night outside: a few street lights, far out of focus, drifting a little.
    vec3 lights(vec2 q) {
      vec3 sum = vec3(0.012, 0.016, 0.028) * (0.4 + q.y);
      for (int i = 0; i < 9; i++) {
        vec3 r = hash(vec2(float(i), 71.0));
        vec3 s = hash(vec2(float(i), 113.0));
        vec2 centre = vec2(r.x, 0.3 + 0.65 * r.y) + 0.012 * vec2(sin(time * 0.11 + s.x * 6.0), cos(time * 0.09 + s.y * 6.0));
        float radius = 0.05 + 0.09 * r.z;
        float d = length((q - centre) * vec2(size.x / size.y, 1.0));
        vec3 hue = 0.55 + 0.45 * cos(6.283 * (s.z + vec3(0.0, 0.33, 0.67)));
        sum += hue * smoothstep(radius, radius * 0.25, d) * (0.035 + 0.045 * s.x);
      }
      return sum;
    }

    vec3 look(vec2 p) { return texture2D(behind, p / size).rgb + lights(p / size); }

    void main() {
      float unit = size.y / 700.0;
      vec2 p = uv * size / unit;
      float high = size.y / unit;

      Water water = Water(vec2(0.0), 0.0, 1.0, 0.0, 0.0);
      beads(water, p, 13.0, 0.16, 1.2, 2.6);
      beads(water, p, 31.0, 0.36, 2.6, 8.0);
      beads(water, p, 83.0, 0.36, 7.0, 16.0);
      slides(water, p, 118.0, high, 1.0);
      slides(water, p + vec2(41.0, 0.0), 197.0, high, 2.0);

      vec2 at = uv * size;
      // Glass a little misted, so the lettering seen through it is soft...
      float mist = 2.2 * unit;
      vec3 colour = (look(at) * 2.0 + look(at + vec2(mist, mist)) + look(at - vec2(mist, mist))
        + look(at + vec2(mist, -mist)) + look(at - vec2(mist, -mist))) / 6.0;
      // ...and sharp where water has just run.
      float across = fract(p.x * 0.09) - 0.5;
      colour = mix(colour, look(at + vec2(across * 2.5 * unit, 0.0)) * 1.05 + 0.012, water.wet);

      colour += water.edge * 0.075;

      if (water.body > 0.0) {
        vec2 n = water.slope;
        float m = min(length(n), 1.0);
        float z = sqrt(1.0 - m * m);
        // The lens: the far side is seen on the near side.
        vec2 bent = at - n * water.radius * unit * (1.6 + 2.2 * m);
        vec3 lens = look(bent) * 1.18;
        // Light gathered from all round keeps a drop visible against the dark.
        vec3 round = (look(at + vec2(70.0, 0.0) * unit) + look(at - vec2(70.0, 0.0) * unit)
          + look(at + vec2(0.0, 70.0) * unit) + look(at - vec2(0.0, 70.0) * unit)) * 0.25;
        lens += round * 0.55 + 0.018;
        lens *= 1.0 - 0.72 * smoothstep(0.55, 1.0, m);
        // A pool of light low in the drop, and a sharp glint high on it.
        float pool = smoothstep(0.15, 0.85, n.y) * smoothstep(1.0, 0.6, m);
        lens += (round * 1.3 + 0.16) * pool;
        float glint = pow(max(dot(vec3(n, z), normalize(vec3(-0.42, -0.6, 0.68))), 0.0), 36.0);
        lens += vec3(0.95, 0.97, 1.0) * glint * 0.9;
        colour = mix(colour, lens, water.body);
      }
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
