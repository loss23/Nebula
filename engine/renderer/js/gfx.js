// Nebula renderer: WebGL2, one cube mesh, flat shading, stud grid, fog,
// then a retro pass baked into the shader: colour posterize + 4x4 Bayer dither.
// The canvas renders at a low internal resolution and is scaled up with nearest-neighbour.
(function (root) {
  const M = root.NB.M;

  const VS = `#version 300 es
  in vec3 aPos; in vec3 aNrm;
  uniform mat4 uVP; uniform mat4 uM;
  out vec3 vN; out vec3 vW;
  void main() {
    vec4 w = uM * vec4(aPos, 1.0);
    vW = w.xyz; vN = mat3(uM) * aNrm;
    gl_Position = uVP * w;
  }`;

  const FS = `#version 300 es
  precision mediump float;
  in vec3 vN; in vec3 vW;
  uniform vec3 uColor; uniform vec3 uSun; uniform vec3 uFog; uniform vec3 uCam;
  uniform float uFogNear; uniform float uFogFar; uniform float uLevels; uniform float uAlpha;
  uniform float uGlow; uniform float uStuds;
  out vec4 o;
  float bayer(vec2 p) {
    int x = int(mod(p.x, 4.0)); int y = int(mod(p.y, 4.0));
    int m[16] = int[16](0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5);
    return float(m[x + y * 4]) / 16.0 - 0.5;
  }
  void main() {
    vec3 n = normalize(vN);
    float d = max(dot(n, normalize(uSun)), 0.0);
    vec3 c = uColor * (0.42 + 0.12 * n.y + 0.62 * d);
    if (uStuds > 0.5 && n.y > 0.5) {               // classic stud grid on top faces
      vec2 g = fract(vW.xz);
      c *= 1.0 - 0.14 * step(0.92, max(g.x, g.y));
    }
    c = mix(c, uColor * 1.15, uGlow);
    float f = smoothstep(uFogNear, uFogFar, length(vW - uCam));
    c = mix(c, uFog, f * (1.0 - uGlow * 0.6));
    c += bayer(gl_FragCoord.xy) / uLevels;
    c = floor(c * uLevels + 0.5) / uLevels;
    o = vec4(c, uAlpha);
  }`;

  const SVS = `#version 300 es
  in vec3 aPos; uniform mat4 uVP; uniform vec3 uCam;
  void main() { gl_Position = uVP * vec4(uCam + aPos, 1.0); gl_PointSize = 1.0; }`;
  const SFS = `#version 300 es
  precision mediump float; out vec4 o; uniform vec3 uStar; void main() { o = vec4(uStar, 1.0); }`;

  function compile(gl, vs, fs) {
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const u = {};
    const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) { const name = gl.getActiveUniform(p, i).name; u[name] = gl.getUniformLocation(p, name); }
    return { p, u };
  }

  function cube() {
    const F = [ // normal, then 4 corners
      [[1,0,0],  [[.5,-.5,.5],[.5,-.5,-.5],[.5,.5,-.5],[.5,.5,.5]]],
      [[-1,0,0], [[-.5,-.5,-.5],[-.5,-.5,.5],[-.5,.5,.5],[-.5,.5,-.5]]],
      [[0,1,0],  [[-.5,.5,.5],[.5,.5,.5],[.5,.5,-.5],[-.5,.5,-.5]]],
      [[0,-1,0], [[-.5,-.5,-.5],[.5,-.5,-.5],[.5,-.5,.5],[-.5,-.5,.5]]],
      [[0,0,1],  [[-.5,-.5,.5],[.5,-.5,.5],[.5,.5,.5],[-.5,.5,.5]]],
      [[0,0,-1], [[.5,-.5,-.5],[-.5,-.5,-.5],[-.5,.5,-.5],[.5,.5,-.5]]],
    ];
    const v = [], idx = [];
    F.forEach(([n, cs], f) => {
      cs.forEach(c => v.push(...c, ...n));
      const b = f * 4; idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
    });
    return { v: new Float32Array(v), i: new Uint16Array(idx) };
  }

  function Renderer(canvas) {
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, preserveDrawingBuffer: true });
    if (!gl) throw new Error('WebGL2 is not available on this computer.');
    this.gl = gl; this.canvas = canvas;
    this.prog = compile(gl, VS, FS);
    this.star = compile(gl, SVS, SFS);

    const c = cube();
    this.vao = gl.createVertexArray(); gl.bindVertexArray(this.vao);
    const vb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, c.v, gl.STATIC_DRAW);
    const ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, c.i, gl.STATIC_DRAW);
    const aPos = gl.getAttribLocation(this.prog.p, 'aPos'), aNrm = gl.getAttribLocation(this.prog.p, 'aNrm');
    gl.enableVertexAttribArray(aPos); gl.vertexAttribPointer(aPos, 3, gl.FLOAT, false, 24, 0);
    gl.enableVertexAttribArray(aNrm); gl.vertexAttribPointer(aNrm, 3, gl.FLOAT, false, 24, 12);

    // starfield: fixed points on a sphere around the camera
    const stars = new Float32Array(900);
    let seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 300; i++) {
      const u = rnd() * 2 - 1, t = rnd() * Math.PI * 2, r = Math.sqrt(1 - u * u);
      stars.set([r * Math.cos(t) * 180, Math.abs(u) * 180 - 20, r * Math.sin(t) * 180], i * 3);
    }
    this.starVao = gl.createVertexArray(); gl.bindVertexArray(this.starVao);
    const sb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, sb); gl.bufferData(gl.ARRAY_BUFFER, stars, gl.STATIC_DRAW);
    const sPos = gl.getAttribLocation(this.star.p, 'aPos');
    gl.enableVertexAttribArray(sPos); gl.vertexAttribPointer(sPos, 3, gl.FLOAT, false, 12, 0);
    gl.bindVertexArray(null);
  }

  // Low internal resolution: 240 lines tall, width follows the window.
  Renderer.prototype.resize = function (lines) {
    const h = lines || 240, w = Math.round(h * (this.canvas.clientWidth / Math.max(1, this.canvas.clientHeight)));
    if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; }
    return [w, h];
  };

  Renderer.prototype.begin = function (cam, theme) {
    const gl = this.gl, [w, h] = [this.canvas.width, this.canvas.height];
    gl.viewport(0, 0, w, h);
    const sky = theme.skyRGB;
    gl.clearColor(sky[0], sky[1], sky[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const proj = M.perspective(1.05, w / h, 0.1, 400);
    const view = M.lookAt(cam.eye, cam.target, [0, 1, 0]);
    this.vp = M.mul(proj, view);
    // stars first, no depth
    gl.disable(gl.DEPTH_TEST);
    gl.useProgram(this.star.p);
    gl.uniformMatrix4fv(this.star.u.uVP, false, this.vp);
    gl.uniform3fv(this.star.u.uCam, cam.eye);
    gl.uniform3fv(this.star.u.uStar, theme.starRGB);
    gl.bindVertexArray(this.starVao);
    gl.drawArrays(gl.POINTS, 0, 300);

    gl.enable(gl.DEPTH_TEST); gl.enable(gl.CULL_FACE);
    gl.useProgram(this.prog.p);
    const u = this.prog.u;
    gl.uniformMatrix4fv(u.uVP, false, this.vp);
    gl.uniform3fv(u.uSun, theme.sun);
    gl.uniform3fv(u.uFog, theme.fogRGB);
    gl.uniform3fv(u.uCam, cam.eye);
    gl.uniform1f(u.uFogNear, theme.fogNear);
    gl.uniform1f(u.uFogFar, theme.fogFar);
    gl.uniform1f(u.uLevels, 7);
    gl.uniform1f(u.uAlpha, 1);
    gl.uniform1f(u.uGlow, 0);
    gl.uniform1f(u.uStuds, 1);
    gl.bindVertexArray(this.vao);
  };

  // model: Float32Array(16); rgb: [r,g,b]; opts: { glow, alpha, studs }
  Renderer.prototype.box = function (model, rgb, opts) {
    const gl = this.gl, u = this.prog.u;
    const glow = (opts && opts.glow) || 0, alpha = opts && opts.alpha != null ? opts.alpha : 1;
    gl.uniformMatrix4fv(u.uM, false, model);
    gl.uniform3fv(u.uColor, rgb);
    gl.uniform1f(u.uGlow, glow);
    gl.uniform1f(u.uStuds, opts && opts.studs === false ? 0 : 1);
    if (alpha < 1) {
      gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
      gl.uniform1f(u.uAlpha, alpha);
    }
    gl.drawElements(gl.TRIANGLES, 36, gl.UNSIGNED_SHORT, 0);
    if (alpha < 1) { gl.disable(gl.BLEND); gl.depthMask(true); gl.uniform1f(u.uAlpha, 1); }
  };

  root.NB.Renderer = Renderer;
})(window);
