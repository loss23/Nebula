// Nebula renderer (WebGL2) — smooth plastic with procedural materials (plastic, studs, neon, grass, wood, slate, sand).
// Draws are queued during a frame, then rendered in passes:
//   1. sun shadow map (depth only)   2. sky dome (gradient, sun, stars)
//   3. opaque bricks: hemisphere light + sun + shadows + plastic specular,
//      studs on top faces, inlets underneath, dark outlined edges, fog
//   4. translucent parts
// "pixel" style renders at 240 lines with posterize + Bayer dither; "classic" renders at full resolution.
(function (root) {
  const M = root.NB.M;

  const VS = `#version 300 es
  in vec3 aPos; in vec3 aNrm;
  uniform mat4 uVP; uniform mat4 uM; uniform mat4 uLightVP;
  out vec3 vN; out vec3 vW; out vec3 vL; out vec4 vS;
  void main() {
    vec4 w = uM * vec4(aPos, 1.0);
    vW = w.xyz; vL = aPos; vN = mat3(uM) * aNrm;
    vS = uLightVP * w;
    gl_Position = uVP * w;
  }`;

  const FS = `#version 300 es
  precision highp float;
  precision highp sampler2DShadow;
  in vec3 vN; in vec3 vW; in vec3 vL; in vec4 vS;
  uniform vec3 uColor; uniform vec3 uSize; uniform vec3 uSun; uniform vec3 uSunCol;
  uniform vec3 uSkyAmb; uniform vec3 uGroundAmb; uniform vec3 uFog; uniform vec3 uCam;
  uniform float uFogNear; uniform float uFogFar; uniform float uAlpha; uniform float uGlow;
  uniform float uMat; uniform float uPixel; uniform float uShadows;
  uniform sampler2DShadow uShadowMap; uniform float uShadowTexel;
  out vec4 o;

  float bayer(vec2 p) {
    int x = int(mod(p.x, 4.0)); int y = int(mod(p.y, 4.0));
    int m[16] = int[16](0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5);
    return float(m[x + y * 4]) / 16.0 - 0.5;
  }
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  float shadow(vec3 n) {
    if (uShadows < 0.5) return 1.0;
    vec3 p = vS.xyz / vS.w * 0.5 + 0.5;
    if (p.x < 0.0 || p.x > 1.0 || p.y < 0.0 || p.y > 1.0 || p.z > 1.0) return 1.0;
    float bias = 0.0015 + 0.003 * (1.0 - max(dot(n, uSun), 0.0));
    float s = 0.0;
    for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++)
      s += texture(uShadowMap, vec3(p.xy + vec2(i, j) * uShadowTexel, p.z - bias));
    return s / 9.0;
  }
  void main() {
    vec3 n = normalize(vN);
    vec3 base = uColor;
    vec3 a = abs(vL);
    // which face are we on, and the two in-face axes in studs
    vec2 uv; vec2 sz;
    if (a.y >= a.x && a.y >= a.z) { uv = vL.xz; sz = uSize.xz; }
    else if (a.x >= a.z) { uv = vL.zy; sz = uSize.zy; }
    else { uv = vL.xy; sz = uSize.xy; }
    float shade = 1.0;
    vec2 e = (0.5 - abs(uv)) * sz;
    float edge = min(e.x, e.y);
    int mat = int(uMat + 0.5);
    if (mat == 1) {                                          // legacy studs
      vec2 st = (uv + 0.5) * sz;
      vec2 cell = fract(st) - 0.5;
      float r = length(cell);
      if (n.y > 0.5 && sz.x >= 0.99 && sz.y >= 0.99) {
        float lit = dot(normalize(cell + 1e-4), normalize(uSun.xz + 1e-4));
        float rim = smoothstep(0.26, 0.30, r) * (1.0 - smoothstep(0.34, 0.38, r));
        shade *= 1.0 + 0.07 * (1.0 - smoothstep(0.26, 0.30, r)) + rim * 0.22 * lit;
      } else if (n.y < -0.5 && sz.x >= 0.99 && sz.y >= 0.99) {
        shade *= 1.0 - 0.25 * (1.0 - smoothstep(0.24, 0.3, r));
      }
      shade *= mix(0.62, 1.0, smoothstep(0.03, 0.09, edge));
    } else if (mat == 3) {                                   // grass: two scales of patchy colour + speckle
      float nz = noise(vW.xz * 0.35) * 0.6 + noise(vW.xz * 2.2) * 0.3 + hash(floor(vW.xz * 9.0)) * 0.1;
      base *= mix(0.78, 1.14, nz);
      if (n.y < 0.5) base = mix(base, vec3(0.45, 0.33, 0.22), 0.55);   // dirt on the sides
    } else if (mat == 4) {                                   // wood: grain along the longest side
      float along = sz.x >= sz.y ? uv.y * sz.y : uv.x * sz.x;
      float g = sin(along * 9.0 + noise(vW.xz * 1.5 + vW.y) * 5.0);
      base *= 0.9 + 0.12 * g;
      shade *= mix(0.8, 1.0, smoothstep(0.0, 0.06, edge));
    } else if (mat == 5) {                                   // slate / concrete: mottled
      base *= mix(0.82, 1.08, noise(vW.xz * 0.8 + vW.y * 0.5) * 0.7 + hash(floor(vW.xz * 6.0 + vW.y * 6.0)) * 0.3);
      shade *= mix(0.86, 1.0, smoothstep(0.0, 0.08, edge));
    } else if (mat == 6) {                                   // sand: fine grain
      base *= 0.94 + 0.1 * hash(floor(vW.xz * 14.0 + vW.y * 14.0)) + 0.06 * noise(vW.xz * 0.5);
    } else if (mat != 2) {                                   // smooth plastic: soft bevel on edges
      shade *= mix(0.84, 1.0, smoothstep(0.0, 0.07, edge));
      shade *= 1.0 + 0.05 * (1.0 - smoothstep(0.0, 0.035, edge)) * max(n.y, 0.0);
    }
    float sh = shadow(n);
    float d = max(dot(n, uSun), 0.0) * sh;
    vec3 amb = mix(uGroundAmb, uSkyAmb, n.y * 0.5 + 0.5);
    vec3 v = normalize(uCam - vW);
    float spec = pow(max(dot(n, normalize(uSun + v)), 0.0), 40.0) * (mat == 0 || mat == 1 ? 0.28 : 0.06) * sh;
    if (mat == 2) { o = vec4(mix(base * 1.2 + 0.15, uFog, smoothstep(uFogNear, uFogFar, length(vW - uCam)) * 0.35), uAlpha); return; }
    vec3 c = base * shade * (amb + uSunCol * d) + uSunCol * spec;
    c = mix(c, base * 1.25 + 0.08, uGlow);
    float f = smoothstep(uFogNear, uFogFar, length(vW - uCam));
    c = mix(c, uFog, f * (1.0 - uGlow * 0.5));
    if (uPixel > 0.5) { c += bayer(gl_FragCoord.xy) / 7.0; c = floor(c * 7.0 + 0.5) / 7.0; }
    o = vec4(c, uAlpha);
  }`;

  const SHADOW_VS = `#version 300 es
  in vec3 aPos; uniform mat4 uLightVP; uniform mat4 uM;
  void main() { gl_Position = uLightVP * uM * vec4(aPos, 1.0); }`;
  const SHADOW_FS = `#version 300 es
  precision mediump float; out vec4 o; void main() { o = vec4(1.0); }`;

  // fullscreen sky: gradient by view direction, a sun disc, ground haze below the horizon
  const SKY_VS = `#version 300 es
  in vec2 aXY; out vec2 vXY;
  void main() { vXY = aXY; gl_Position = vec4(aXY, 0.9999, 1.0); }`;
  const SKY_FS = `#version 300 es
  precision highp float;
  in vec2 vXY; out vec4 o;
  uniform mat4 uInvVP; uniform vec3 uTop; uniform vec3 uHorizon; uniform vec3 uSun; uniform vec3 uSunCol; uniform float uSunSize; uniform float uPixel;
  float bayer(vec2 p) {
    int x = int(mod(p.x, 4.0)); int y = int(mod(p.y, 4.0));
    int m[16] = int[16](0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5);
    return float(m[x + y * 4]) / 16.0 - 0.5;
  }
  void main() {
    vec4 a = uInvVP * vec4(vXY, -1.0, 1.0), b = uInvVP * vec4(vXY, 1.0, 1.0);
    vec3 dir = normalize(b.xyz / b.w - a.xyz / a.w);
    float h = clamp(dir.y, -1.0, 1.0);
    vec3 c = h > 0.0 ? mix(uHorizon, uTop, pow(h, 0.55)) : mix(uHorizon, uHorizon * 0.82, min(1.0, -h * 4.0));
    float s = dot(dir, normalize(uSun));
    c += uSunCol * (smoothstep(1.0 - uSunSize, 1.0 - uSunSize * 0.6, s) * 1.2 + pow(max(s, 0.0), 64.0) * 0.25);
    if (uPixel > 0.5) { c += bayer(gl_FragCoord.xy) / 7.0; c = floor(c * 7.0 + 0.5) / 7.0; }
    o = vec4(c, 1.0);
  }`;

  const STAR_VS = `#version 300 es
  in vec3 aPos; uniform mat4 uVP; uniform vec3 uCam; uniform float uPt;
  void main() { gl_Position = uVP * vec4(uCam + aPos, 1.0); gl_Position.z = gl_Position.w * 0.9998; gl_PointSize = uPt; }`;
  const STAR_FS = `#version 300 es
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
    const F = [
      [[1,0,0],  [[.5,-.5,.5],[.5,-.5,-.5],[.5,.5,-.5],[.5,.5,.5]]],
      [[-1,0,0], [[-.5,-.5,-.5],[-.5,-.5,.5],[-.5,.5,.5],[-.5,.5,-.5]]],
      [[0,1,0],  [[-.5,.5,.5],[.5,.5,.5],[.5,.5,-.5],[-.5,.5,-.5]]],
      [[0,-1,0], [[-.5,-.5,-.5],[.5,-.5,-.5],[.5,-.5,.5],[-.5,-.5,.5]]],
      [[0,0,1],  [[-.5,-.5,.5],[.5,-.5,.5],[.5,.5,.5],[-.5,.5,.5]]],
      [[0,0,-1], [[.5,-.5,-.5],[-.5,-.5,-.5],[-.5,.5,-.5],[.5,.5,-.5]]],
    ];
    const v = [], idx = [];
    F.forEach(([n, cs], f) => { cs.forEach(c => v.push(...c, ...n)); const b = f * 4; idx.push(b, b + 1, b + 2, b, b + 2, b + 3); });
    return { v: new Float32Array(v), i: new Uint16Array(idx) };
  }

  const SHADOW_SIZE = 2048, SHADOW_SPAN = 46;
  const MATERIALS = { plastic: 0, studs: 1, neon: 2, grass: 3, wood: 4, slate: 5, sand: 6 };

  function Renderer(canvas) {
    const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, preserveDrawingBuffer: true });
    if (!gl) throw new Error('WebGL2 is not available on this computer.');
    this.gl = gl; this.canvas = canvas;
    this.prog = compile(gl, VS, FS);
    this.shadowProg = compile(gl, SHADOW_VS, SHADOW_FS);
    this.skyProg = compile(gl, SKY_VS, SKY_FS);
    this.starProg = compile(gl, STAR_VS, STAR_FS);
    this.queue = []; this.style = 'classic';

    const c = cube();
    const vb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, c.v, gl.STATIC_DRAW);
    const ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, c.i, gl.STATIC_DRAW);
    const mkVao = prog => {
      const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
      const aPos = gl.getAttribLocation(prog.p, 'aPos'), aNrm = gl.getAttribLocation(prog.p, 'aNrm');
      gl.enableVertexAttribArray(aPos); gl.vertexAttribPointer(aPos, 3, gl.FLOAT, false, 24, 0);
      if (aNrm >= 0) { gl.enableVertexAttribArray(aNrm); gl.vertexAttribPointer(aNrm, 3, gl.FLOAT, false, 24, 12); }
      return vao;
    };
    this.vao = mkVao(this.prog);
    this.shadowVao = mkVao(this.shadowProg);

    this.skyVao = gl.createVertexArray(); gl.bindVertexArray(this.skyVao);
    const sb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, sb);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const aXY = gl.getAttribLocation(this.skyProg.p, 'aXY');
    gl.enableVertexAttribArray(aXY); gl.vertexAttribPointer(aXY, 2, gl.FLOAT, false, 8, 0);

    const stars = new Float32Array(900);
    let seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 300; i++) {
      const u = rnd() * 2 - 1, t = rnd() * Math.PI * 2, r = Math.sqrt(1 - u * u);
      stars.set([r * Math.cos(t) * 180, Math.abs(u) * 180 - 10, r * Math.sin(t) * 180], i * 3);
    }
    this.starVao = gl.createVertexArray(); gl.bindVertexArray(this.starVao);
    const stb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, stb); gl.bufferData(gl.ARRAY_BUFFER, stars, gl.STATIC_DRAW);
    const sPos = gl.getAttribLocation(this.starProg.p, 'aPos');
    gl.enableVertexAttribArray(sPos); gl.vertexAttribPointer(sPos, 3, gl.FLOAT, false, 12, 0);
    gl.bindVertexArray(null);

    // shadow map: depth texture with hardware comparison (gives smooth PCF in the shader)
    this.shadowTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.shadowTex);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, SHADOW_SIZE, SHADOW_SIZE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
    this.shadowFb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.shadowTex, 0);
    gl.drawBuffers([gl.NONE]); gl.readBuffer(gl.NONE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  // style: 'classic' (full resolution) or 'pixel' (240 lines, dithered)
  Renderer.prototype.resize = function (style) {
    this.style = style || this.style;
    const cw = Math.max(1, this.canvas.clientWidth), ch = Math.max(1, this.canvas.clientHeight);
    let w, h;
    if (this.style === 'pixel') { h = 240; w = Math.round(h * cw / ch); }
    else { const dpr = Math.min(root.devicePixelRatio || 1, 1.5); w = Math.round(cw * dpr); h = Math.round(ch * dpr); }
    if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; }
    this.canvas.style.imageRendering = this.style === 'pixel' ? 'pixelated' : 'auto';
    return [w, h];
  };

  // cam: { eye, target }; theme: colours as RGB arrays (see app.js); focus: world point the shadow map follows
  Renderer.prototype.begin = function (cam, theme, focus) {
    this.cam = cam; this.theme = theme; this.focus = focus || cam.target;
    this.queue.length = 0;
  };

  // model: Float32Array(16); rgb: [r,g,b]; opts: { glow, alpha, material, shadow }
  Renderer.prototype.box = function (model, rgb, opts) {
    const m = model;
    const size = [Math.hypot(m[0], m[1], m[2]), Math.hypot(m[4], m[5], m[6]), Math.hypot(m[8], m[9], m[10])];
    const mat = MATERIALS[(opts && opts.material) || 'plastic'] || 0;
    this.queue.push({ m, rgb, size, mat, glow: (opts && opts.glow) || 0, alpha: opts && opts.alpha != null ? opts.alpha : 1,
      cast: !(opts && opts.shadow === false) && !(opts && opts.alpha < 1) });
  };

  Renderer.prototype.end = function () {
    const gl = this.gl, th = this.theme, cam = this.cam, pixel = this.style === 'pixel';
    const w = this.canvas.width, h = this.canvas.height;
    const proj = M.perspective(1.05, w / h, 0.1, 600);
    const vp = M.mul(proj, M.lookAt(cam.eye, cam.target, [0, 1, 0]));
    this.lastVP = vp;
    const sun = th.sun;
    const sl = Math.hypot(sun[0], sun[1], sun[2]), sd = [sun[0] / sl, sun[1] / sl, sun[2] / sl];

    // light camera: orthographic box around the focus, snapped to shadow texels to stop shimmering
    const f = this.focus, texel = (SHADOW_SPAN * 2) / SHADOW_SIZE;
    const lv = M.lookAt([f[0] + sd[0] * 120, f[1] + sd[1] * 120, f[2] + sd[2] * 120], f, Math.abs(sd[1]) > 0.99 ? [0, 0, 1] : [0, 1, 0]);
    lv[12] = Math.round(lv[12] / texel) * texel; lv[13] = Math.round(lv[13] / texel) * texel;
    const lightVP = M.mul(M.ortho(-SHADOW_SPAN, SHADOW_SPAN, -SHADOW_SPAN, SHADOW_SPAN, 1, 300), lv);
    const shadows = th.shadows !== false;

    // 1. shadow pass
    if (shadows) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFb);
      gl.viewport(0, 0, SHADOW_SIZE, SHADOW_SIZE);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE);
      gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1.5, 3);
      gl.useProgram(this.shadowProg.p);
      gl.uniformMatrix4fv(this.shadowProg.u.uLightVP, false, lightVP);
      gl.bindVertexArray(this.shadowVao);
      for (const d of this.queue) {
        if (!d.cast) continue;
        gl.uniformMatrix4fv(this.shadowProg.u.uM, false, d.m);
        gl.drawElements(gl.TRIANGLES, 36, gl.UNSIGNED_SHORT, 0);
      }
      gl.disable(gl.POLYGON_OFFSET_FILL);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }

    // 2. sky
    gl.viewport(0, 0, w, h);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE);
    gl.useProgram(this.skyProg.p);
    const su = this.skyProg.u;
    gl.uniformMatrix4fv(su.uInvVP, false, M.invert(vp));
    gl.uniform3fv(su.uTop, th.skyTopRGB); gl.uniform3fv(su.uHorizon, th.fogRGB);
    gl.uniform3fv(su.uSun, sd); gl.uniform3fv(su.uSunCol, th.sunRGB); gl.uniform1f(su.uSunSize, th.night ? 0.0004 : 0.0016);
    gl.uniform1f(su.uPixel, pixel ? 1 : 0);
    gl.bindVertexArray(this.skyVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (th.night) {
      gl.useProgram(this.starProg.p);
      gl.uniformMatrix4fv(this.starProg.u.uVP, false, vp);
      gl.uniform3fv(this.starProg.u.uCam, cam.eye);
      gl.uniform3fv(this.starProg.u.uStar, th.starRGB);
      gl.uniform1f(this.starProg.u.uPt, pixel ? 1 : Math.max(1, Math.round(h / 400)));
      gl.bindVertexArray(this.starVao);
      gl.drawArrays(gl.POINTS, 0, 300);
    }

    // 3. bricks
    gl.enable(gl.DEPTH_TEST); gl.enable(gl.CULL_FACE);
    gl.useProgram(this.prog.p);
    const u = this.prog.u;
    gl.uniformMatrix4fv(u.uVP, false, vp);
    gl.uniformMatrix4fv(u.uLightVP, false, lightVP);
    gl.uniform3fv(u.uSun, sd); gl.uniform3fv(u.uSunCol, th.sunRGB);
    gl.uniform3fv(u.uSkyAmb, th.skyAmbRGB); gl.uniform3fv(u.uGroundAmb, th.groundAmbRGB);
    gl.uniform3fv(u.uFog, th.fogRGB); gl.uniform3fv(u.uCam, cam.eye);
    gl.uniform1f(u.uFogNear, th.fogNear); gl.uniform1f(u.uFogFar, th.fogFar);
    gl.uniform1f(u.uPixel, pixel ? 1 : 0);
    gl.uniform1f(u.uShadows, shadows ? 1 : 0);
    gl.uniform1f(u.uShadowTexel, 1 / SHADOW_SIZE);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.shadowTex);
    gl.uniform1i(u.uShadowMap, 0);
    gl.bindVertexArray(this.vao);
    const draw = d => {
      gl.uniformMatrix4fv(u.uM, false, d.m);
      gl.uniform3fv(u.uColor, d.rgb); gl.uniform3fv(u.uSize, d.size);
      gl.uniform1f(u.uGlow, d.glow); gl.uniform1f(u.uMat, d.mat); gl.uniform1f(u.uAlpha, d.alpha);
      gl.drawElements(gl.TRIANGLES, 36, gl.UNSIGNED_SHORT, 0);
    };
    const later = [];
    for (const d of this.queue) { if (d.alpha < 1) later.push(d); else draw(d); }
    // 4. translucent, far to near
    if (later.length) {
      const e = cam.eye, dist = d => (d.m[12] - e[0]) ** 2 + (d.m[13] - e[1]) ** 2 + (d.m[14] - e[2]) ** 2;
      later.sort((a, b) => dist(b) - dist(a));
      gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
      for (const d of later) draw(d);
      gl.disable(gl.BLEND); gl.depthMask(true);
    }
    this.queue.length = 0;
  };

  Renderer.MATERIALS = Object.keys(MATERIALS);
  root.NB.Renderer = Renderer;
})(window);
