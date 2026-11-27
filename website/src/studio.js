// ---------------- Nebula Studio: a 3D game editor running on the Nebula engine ----------------
const P = NB.Physics, SM = NB.M, H = NB.M.hex;
const STUDIO_COLORS = { block: '#a3a2a5', kill: '#ff3b2f', bounce: '#f5cd30', checkpoint: '#4b974b', finish: '#f5cd30', mover: '#0d69ac', vanish: '#da8541',
  conveyor: '#635f62', spinner: '#c4281c', deco: '#7c8a8e', coin: '#f5cd30', boost: '#a4bd47', teleport: '#55e6ff', zone: '#9fc3e9', button: '#c4281c' };
const PART_INFO = {
  block: ['Block', 'A solid brick.'], checkpoint: ['Checkpoint', 'Respawn here after touching it.'], finish: ['Finish', 'Touch it to win a race.'],
  kill: ['Lava', 'Touching it resets you.'], spinner: ['Spinner', 'A spinning deadly bar.'], mover: ['Mover', 'Slides back and forth and carries players.'],
  bounce: ['Bounce Pad', 'Launches players up.'], vanish: ['Vanishing', 'Disappears after you step on it.'], conveyor: ['Conveyor', 'Pushes anyone on it.'],
  boost: ['Speed Pad', 'Makes you run faster for a moment.'], coin: ['Coin', 'Collectible.'], teleport: ['Teleporter', 'Sends players to its target.'],
  zone: ['Gravity Zone', 'Low gravity inside.'], button: ['Button', 'Shows, hides or toggles parts with a tag.'], deco: ['Decoration', 'Scenery, no collision.'],
};
const DEFAULTS = {
  block: { size: [4, 1, 4] }, checkpoint: { size: [6, 1, 6] }, finish: { size: [8, 1, 8] }, kill: { size: [4, 0.6, 4] },
  spinner: { size: [8, 0.7, 0.7], speed: 1.5, lift: 0.9 }, mover: { size: [4, 1, 4], period: 4 }, bounce: { size: [4, 0.4, 4], power: 26 },
  vanish: { size: [3, 1, 3] }, conveyor: { size: [4, 1, 10], push: [0, 0, -4] }, boost: { size: [4, 0.3, 4] }, coin: { size: [0.9, 0.9, 0.9], lift: 1 },
  teleport: { size: [2.4, 0.2, 2.4] }, zone: { size: [6, 10, 6], gravity: 0.3 }, button: { size: [2, 0.3, 2], targets: ['door'], action: 'toggle' }, deco: { size: [2, 2, 2] },
};
const THEMES = {
  Day: { sky: '#2f7bd6', fog: '#cfe4f7', block: '#a3a2a5', accent: '#00a2ff', fogNear: 90, fogFar: 300, sun: [0.45, 1, 0.35], clouds: true },
  Sunset: { sky: '#3b6fc4', fog: '#f4b26b', block: '#da8541', accent: '#f5cd30', fogNear: 70, fogFar: 240, sun: [0.8, 0.45, 0.2], sunColor: '#ffd9a0', clouds: true },
  Night: { sky: '#070a18', fog: '#252c48', star: '#ffffff', block: '#a3a2a5', accent: '#a4bd47', fogNear: 70, fogFar: 230, sun: [-0.4, 0.8, 0.5], night: true },
  Space: { sky: '#0e0820', fog: '#35194f', star: '#9fe8ff', block: '#0d69ac', accent: '#ff66cc', fogNear: 45, fogFar: 160, sun: [0.3, 1, 0.6], night: true },
  Lava: { sky: '#3a1a40', fog: '#d8573a', star: '#ffd0a0', block: '#635f62', accent: '#f5cd30', fogNear: 45, fogFar: 170, sun: [0.2, 0.7, -0.4], sunColor: '#ffb27a', night: true },
};
const TEMPLATES = {
  baseplate: { name: 'Baseplate', blurb: 'A green baseplate and a spawn point. Build anything.', make: () => ({
    title: 'My Place', genre: 'Hangout', mode: 'hangout', maxPlayers: 16, spawn: [0, 0, 0], theme: Object.assign({}, THEMES.Day),
    physics: {}, parts: [{ type: 'block', pos: [0, -0.5, 0], size: [128, 1, 128], color: '#4b974b', material: 'grass' }] }) },
  obby: { name: 'Obby Starter', blurb: 'A short course with a checkpoint and a finish line.', make: () => ({
    title: 'My Obby', genre: 'Obby', mode: 'race', spawn: [0, 0, 0], theme: Object.assign({}, THEMES.Day), physics: {}, parts: [
      { type: 'block', pos: [0, -0.5, 0], size: [10, 1, 10] }, { type: 'block', pos: [0, 0.5, -10], size: [4, 1, 4] },
      { type: 'block', pos: [3, 1.5, -17], size: [4, 1, 4] }, { type: 'checkpoint', pos: [0, 1.5, -25], size: [6, 1, 6], index: 0 },
      { type: 'kill', pos: [0, -2, -33], size: [12, 0.6, 8] }, { type: 'block', pos: [-3, 1.5, -31], size: [2.5, 1, 2.5] }, { type: 'block', pos: [2, 1.5, -35], size: [2.5, 1, 2.5] },
      { type: 'finish', pos: [0, 1.5, -43], size: [8, 1, 8] }] }) },
  coins: { name: 'Coin Hunt', blurb: 'Collect mode: hide coins around a small island.', make: () => ({
    title: 'Coin Hunt', genre: 'Adventure', mode: 'collect', goal: 5, spawn: [0, 0, 0], theme: Object.assign({}, THEMES.Sunset), physics: {}, parts: [
      { type: 'block', pos: [0, -0.5, 0], size: [40, 1, 40], color: '#d7c59a', material: 'sand' },
      { type: 'block', pos: [10, 2, -8], size: [6, 4, 6], material: 'slate' }, { type: 'bounce', pos: [5, 0.2, -2], size: [3, 0.4, 3], power: 26 },
      ...[[6, 1, 6], [-8, 1, 4], [-12, 1, -10], [10, 5, -8], [0, 1, -15], [14, 1, 12]].map(p => ({ type: 'coin', pos: p, size: [0.9, 0.9, 0.9] }))] }) },
};

const studioStore = {
  all() { return store.get('studio.drafts', {}); },
  save(id, d) { const all = this.all(); all[id] = d; store.set('studio.drafts', all); },
  remove(id) { const all = this.all(); delete all[id]; store.set('studio.drafts', all); },
};
let S = null; // the open editor
let currentDraft = store.get('studio.current', null);
Object.defineProperty(window, 'S', { get: () => S, configurable: true }); // read-only handle for automated tests

function newDraft(tpl, game) {
  const id = 'd' + Date.now().toString(36) + Math.floor(Math.random() * 1e4).toString(36);
  const g = game || TEMPLATES[tpl].make();
  studioStore.save(id, { game: g, updated: Date.now(), publishedId: game && game.id && !String(game.id).startsWith('draft') ? game.id : null });
  currentDraft = id; store.set('studio.current', id);
  go('studio');
}

// Create hub: templates, drafts, published games, reference
function createPage() {
  const drafts = Object.entries(studioStore.all()).sort((a, b) => b[1].updated - a[1].updated);
  return `<section class="welcome" style="grid-template-columns:minmax(0,1fr)"><div>
      <h1>Nebula Studio</h1><p class="muted" style="margin-top:6px;max-width:62ch">Build worlds right here in your browser with the same 3D engine Nebula Player uses. Insert parts, shape them, test-play instantly, then publish so everyone can play.</p>
    </div></section>
    <section class="sec"><div class="sec-h"><h2>Start something new</h2></div>
      <div class="items">${Object.entries(TEMPLATES).map(([k, t]) => `<button class="it tilt" data-new="${k}" style="border:1px solid var(--edge);padding:0;cursor:pointer;text-align:left;font:inherit"><span class="glare"></span>
        <div class="pic" style="font-size:40px;color:#cfd6ff">${k === 'baseplate' ? '▦' : k === 'obby' ? '⚑' : '◎'}</div><div class="n">${t.name}</div><div class="p small muted" style="color:var(--muted)">${t.blurb}</div></button>`).join('')}
        <label class="it tilt" style="border:1px solid var(--edge);cursor:pointer"><span class="glare"></span><div class="pic" style="font-size:34px;color:#cfd6ff">⇪</div><div class="n">Import JSON</div><div class="p small muted" style="color:var(--muted)">Open a game.json file.</div><input type="file" id="importfile" accept=".json,application/json" hidden></label>
      </div></section>
    <section class="sec"><div class="sec-h"><h2>My drafts</h2><span class="muted small">saved in this browser</span></div>
      ${drafts.length ? `<div class="items">${drafts.map(([id, d]) => `<div class="it"><div class="pic" style="font-size:13px;padding:10px;text-align:center"><span class="mode ${esc(d.game.mode || 'race')}">${MODE[d.game.mode || 'race']}</span><br>${(d.game.parts || []).length} parts</div>
        <div class="n">${esc(d.game.title || 'Untitled')}</div><div class="p small muted" style="color:var(--muted)">${new Date(d.updated).toLocaleString()}${d.publishedId ? ' · published' : ''}</div>
        <div class="act" style="display:flex;gap:6px"><button class="btn blue" data-edit="${esc(id)}" style="flex:1">Edit</button><button class="btn" data-deldraft="${esc(id)}" aria-label="Delete draft">✕</button></div></div>`).join('')}</div>` : '<p class="muted">No drafts yet. Pick a template above.</p>'}</section>
    <section class="sec"><div class="sec-h"><h2>Published</h2></div><div id="mine" class="muted">${user ? (Api.mode === 'demo' ? 'Publishing needs the Nebula server.' : 'Loading...') : '<a href="#login">Log in</a> to publish games.'}</div></section>
    <section class="sec"><details><summary style="cursor:pointer;font-weight:700">Part reference</summary>
      <table class="ref" style="margin-top:10px"><tr><th>Part</th><th>What it does</th></tr>${Object.entries(PART_INFO).map(([k, [n, d]]) => `<tr><td><b>${n}</b> <code>${k}</code></td><td>${esc(d)}</td></tr>`).join('')}</table></details></section>`;
}
async function fillMine() {
  const el = $('#mine'); if (!el || !user || Api.mode !== 'server') return;
  try {
    const list = (await Api.call('GET', '/api/studio/mine')).games;
    el.classList.remove('muted');
    el.innerHTML = list.length ? `<div class="items">${list.map(g => `<div class="it"><div class="pic"><img src="/games/${esc(g.id)}/thumb.png?v=${g.version}" alt="" onerror="this.remove()"></div>
      <div class="n">${esc(g.title)}</div><div class="p small" style="color:var(--muted)">version ${g.version}</div>
      <div class="act" style="display:grid;gap:6px"><a class="btn green" href="#game-${esc(g.id)}">Game page</a><button class="btn blue" data-editpub="${esc(g.id)}">Edit</button><button class="btn" data-unpub="${esc(g.id)}">Unpublish</button></div></div>`).join('')}</div>`
      : '<p class="muted">Nothing published yet. Open a draft and press Publish.</p>';
    el._list = list;
  } catch (e) { el.textContent = e.message; }
}

// ---------- editor shell ----------
function studioPage() {
  const d = currentDraft && studioStore.all()[currentDraft];
  if (!d) return createPage();
  return `<div class="studio" id="studio">
    <div class="st-bar">
      <a class="btn" href="#create" title="Back to Create">←</a>
      <input class="t st-title" id="st-title" maxlength="40" aria-label="Game title">
      <span class="st-sep"></span>
      <button class="btn" data-st="undo" title="Undo (Ctrl+Z)">↶</button><button class="btn" data-st="redo" title="Redo (Ctrl+Y)">↷</button>
      <span class="st-sep"></span>
      <div class="viewtoggle" role="group" aria-label="Tool">${['select', 'move', 'scale'].map((t, i) => `<button data-tool="${t}" title="${t} (${i + 1})">${t[0].toUpperCase() + t.slice(1)}</button>`).join('')}</div>
      <label class="small muted">Snap <select id="st-snap" class="st-sel"><option value="1">1</option><option value="0.5">0.5</option><option value="0.25">0.25</option><option value="0">off</option></select></label>
      <button class="btn" data-st="dup" title="Duplicate (Ctrl+D)">Duplicate</button><button class="btn" data-st="del" title="Delete">Delete</button>
      <span class="st-grow"></span>
      <span class="small muted" id="st-saved"></span>
      <button class="btn" data-st="export">Export</button>
      <button class="btn green" data-st="test">▶ Test</button>
      <button class="btn blue" data-st="publish">Publish</button>
    </div>
    <div class="st-body">
      <aside class="st-left">
        <h3>Insert</h3><div class="st-palette">${Object.entries(PART_INFO).map(([k, [n]]) => `<button class="st-pal" data-insert="${k}" title="${esc(PART_INFO[k][1])}"><i style="background:${STUDIO_COLORS[k]}"></i>${n}</button>`).join('')}</div>
        <h3 style="margin-top:14px">Explorer</h3><div class="st-explorer" id="st-explorer"></div>
      </aside>
      <div class="st-view" id="st-view"><canvas id="st-canvas" tabindex="0" aria-label="3D viewport"></canvas>
        <div class="st-help small">Right-drag orbit · Middle-drag pan · Wheel zoom · WASD fly · Click select · Drag move · Shift-drag up/down · F focus</div>
        <div class="st-test" id="st-test" hidden><div class="st-testbar"><b id="st-teststat"></b><button class="btn" data-st="stop">■ Stop (Esc)</button></div><div class="st-banner" id="st-banner"></div></div>
      </div>
      <aside class="st-right" id="st-props"></aside>
    </div></div>`;
}

function mountStudio() {
  const d = studioStore.all()[currentDraft]; if (!d) return;
  const canvas = $('#st-canvas');
  let renderer;
  try { renderer = new NB.Renderer(canvas); } catch { $('#st-view').innerHTML = '<div class="nogl" style="padding:40px">Nebula Studio needs WebGL2, which this browser could not start.</div>'; return; }
  S = { draftId: currentDraft, game: d.game, publishedId: d.publishedId, sel: -1, tool: 'move', snap: 1, renderer, canvas, raf: 0,
    cam: { yaw: 0.7, pitch: 0.62, dist: 46, target: [0, 0, -12] }, undo: [], redo: [], drag: null, keys: new Set(), test: null, t0: performance.now() };
  S.game.parts = S.game.parts || [];
  $('#st-title').value = S.game.title || '';
  paintTools(); paintExplorer(); paintProps();
  wireStudio();
  const loop = now => {
    if (!canvas.isConnected) { S = null; return; }
    S.dt = Math.min(0.05, (now - (S.last || now)) / 1000); S.last = now;
    if (S.test) testFrame(); else editFrame();
    S.raf = requestAnimationFrame(loop);
  };
  S.raf = requestAnimationFrame(loop);
}

// ---------- helpers ----------
const snapV = v => S.snap ? Math.round(v / S.snap) * S.snap : Math.round(v * 100) / 100;
const clone = o => JSON.parse(JSON.stringify(o));
function commit(label) {
  S.undo.push(JSON.stringify(S.prev || S.game)); if (S.undo.length > 120) S.undo.shift();
  S.redo = []; S.prev = null; save(label);
}
function beginChange() { S.prev = clone(S.game); }
let saveTimer = 0;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => { if (!S) return; studioStore.save(S.draftId, { game: S.game, updated: Date.now(), publishedId: S.publishedId }); const el = $('#st-saved'); if (el) el.textContent = 'Saved'; }, 300);
  const el = $('#st-saved'); if (el) el.textContent = 'Saving...';
}
function history(dir) {
  const from = dir < 0 ? S.undo : S.redo, to = dir < 0 ? S.redo : S.undo;
  if (!from.length) return;
  to.push(JSON.stringify(S.game)); S.game = JSON.parse(from.pop());
  if (S.sel >= S.game.parts.length) S.sel = -1;
  $('#st-title').value = S.game.title || '';
  save(); paintExplorer(); paintProps();
}
function studioTheme() {
  const th = Object.assign({ sky: '#4f8fd6', fog: '#cfe4f7', fogNear: 80, fogFar: 260, sun: [0.45, 1, 0.3], star: '#ffffff' }, S.game.theme || {});
  const top = H(th.skyTop || th.sky);
  th.night = th.night != null ? th.night : (0.3 * top[0] + 0.59 * top[1] + 0.11 * top[2]) < 0.22;
  th.skyTopRGB = top; th.fogRGB = H(th.fog); th.starRGB = H(th.star || '#ffffff');
  th.sunRGB = th.sunColor ? H(th.sunColor) : th.night ? [0.55, 0.6, 0.8] : [1.0, 0.95, 0.85];
  th.skyAmbRGB = th.night ? [0.4, 0.4, 0.55] : [0.55, 0.6, 0.66]; th.groundAmbRGB = th.night ? [0.22, 0.2, 0.28] : [0.34, 0.32, 0.3];
  th.fogNear = Math.max(th.fogNear, 120); th.fogFar = Math.max(th.fogFar, 420); // see further while editing
  th.shadows = true;
  return th;
}
const colorOf = p => H(p.color || (p.type === 'block' || !p.type ? (S.game.theme && S.game.theme.block) || STUDIO_COLORS.block : STUDIO_COLORS[p.type]) || STUDIO_COLORS.block);

// ---------- drawing ----------
function drawPartBox(r, p, opts) {
  const at = SM.T(...p.pos), sz = SM.S(...p.size);
  const type = p.type || 'block', col = colorOf(p);
  const material = type === 'kill' || type === 'spinner' ? 'neon' : p.material || (S.game.theme && S.game.theme.material) || 'plastic';
  if (type === 'zone') return r.box(SM.chain(at, sz), col, { alpha: 0.18, glow: 0.4 });
  if (type === 'teleport') return r.box(SM.chain(at, sz), col, { glow: 0.6 });
  if (type === 'coin') return r.box(SM.chain(at, SM.RY((opts && opts.t) * 2.5 || 0), SM.S(p.size[0], p.size[1], p.size[2] * 0.3)), col, { glow: 0.45 });
  if (type === 'spinner') return r.box(SM.chain(at, SM.RY((opts && opts.spin) || 0), sz), col, { glow: 0.5, material });
  r.box(SM.chain(at, sz), col, { glow: type === 'kill' ? 0.55 : type === 'boost' ? 0.3 : type === 'finish' ? 0.15 : 0, material, alpha: p.hidden ? 0.35 : 1 });
}
function viewCamera(cam) {
  const cp = Math.cos(cam.pitch);
  cam.eye = [cam.target[0] + Math.sin(cam.yaw) * cp * cam.dist, cam.target[1] + Math.sin(cam.pitch) * cam.dist, cam.target[2] + Math.cos(cam.yaw) * cp * cam.dist];
  return cam;
}
function editFrame() {
  const r = S.renderer, cam = S.cam, t = (performance.now() - S.t0) / 1000;
  // WASD fly
  if (document.activeElement === S.canvas) {
    const k = c => S.keys.has(c), sp = cam.dist * 0.9 * S.dt;
    const f = (k('KeyW') ? 1 : 0) - (k('KeyS') ? 1 : 0), rt = (k('KeyD') ? 1 : 0) - (k('KeyA') ? 1 : 0), up = (k('KeyE') ? 1 : 0) - (k('KeyQ') ? 1 : 0);
    const sy = Math.sin(cam.yaw), cy = Math.cos(cam.yaw);
    cam.target[0] += (-sy * f + cy * rt) * sp; cam.target[2] += (-cy * f - sy * rt) * sp; cam.target[1] += up * sp;
  }
  r.resize('classic');
  r.begin(viewCamera(cam), studioTheme(), cam.target);
  const g = S.game;
  g.parts.forEach((p, i) => {
    drawPartBox(r, p, { t, spin: t * (p.speed || 1.5) });
    if (p.to) r.box(SM.chain(SM.T(...p.to), SM.S(...p.size)), colorOf(p), { alpha: 0.25, glow: 0.3 }); // where a mover goes
    if (p.type === 'teleport' && p.target) r.box(SM.chain(SM.T(p.target[0], p.target[1] + 1, p.target[2]), SM.S(1, 2, 1)), H('#55e6ff'), { alpha: 0.3, glow: 0.8 });
    if (i === S.sel) r.box(SM.chain(SM.T(...p.pos), SM.S(p.size[0] + 0.25, p.size[1] + 0.25, p.size[2] + 0.25)), H('#4fd1ff'), { alpha: 0.28, glow: 1 });
  });
  // spawn point: a ghost avatar on a pad
  const sp = g.spawn || [0, 0, 0];
  r.box(SM.chain(SM.T(sp[0], sp[1] + 0.05, sp[2]), SM.S(2.2, 0.1, 2.2)), H('#19d27a'), { glow: 0.6, alpha: 0.6 });
  NB.Avatar.draw(r, SM.T(...sp), (user && user.avatar) || Items.DEFAULT_AVATAR, { t });
  if (S.sel === -2) r.box(SM.chain(SM.T(sp[0], sp[1] + 1.1, sp[2]), SM.S(1.6, 2.6, 1.6)), H('#4fd1ff'), { alpha: 0.25, glow: 1 });
  // grid
  if (S.grid !== false) for (let i = -16; i <= 16; i++) {
    r.box(SM.chain(SM.T(i * 4, 0.02, 0), SM.S(0.04, 0.02, 128)), [1, 1, 1], { alpha: 0.12, glow: 1, shadow: false });
    r.box(SM.chain(SM.T(0, 0.02, i * 4), SM.S(128, 0.02, 0.04)), [1, 1, 1], { alpha: 0.12, glow: 1, shadow: false });
  }
  r.end();
}

// ---------- picking ----------
function rayAt(ev) {
  const b = S.canvas.getBoundingClientRect();
  const x = ((ev.clientX - b.left) / b.width) * 2 - 1, y = 1 - ((ev.clientY - b.top) / b.height) * 2;
  const inv = SM.invert(S.renderer.lastVP);
  const un = (z) => { const v = [x, y, z, 1], o = [0, 0, 0, 0]; for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) o[r] += inv[c * 4 + r] * v[c]; return [o[0] / o[3], o[1] / o[3], o[2] / o[3]]; };
  const a = un(-1), bb = un(1), d = [bb[0] - a[0], bb[1] - a[1], bb[2] - a[2]], l = Math.hypot(...d);
  return { o: a, d: d.map(v => v / l) };
}
function hitBox(ray, pos, size) {
  let t0 = -Infinity, t1 = Infinity;
  for (let k = 0; k < 3; k++) {
    const mn = pos[k] - size[k] / 2, mx = pos[k] + size[k] / 2;
    if (Math.abs(ray.d[k]) < 1e-9) { if (ray.o[k] < mn || ray.o[k] > mx) return null; continue; }
    let a = (mn - ray.o[k]) / ray.d[k], b = (mx - ray.o[k]) / ray.d[k];
    if (a > b) [a, b] = [b, a];
    t0 = Math.max(t0, a); t1 = Math.min(t1, b);
    if (t0 > t1) return null;
  }
  return t1 < 0 ? null : Math.max(t0, 0);
}
function pick(ray) {
  let best = { i: -1, t: Infinity };
  const sp = S.game.spawn || [0, 0, 0];
  const ts = hitBox(ray, [sp[0], sp[1] + 1, sp[2]], [1.4, 2.2, 1.4]);
  if (ts != null) best = { i: -2, t: ts };
  S.game.parts.forEach((p, i) => { const t = hitBox(ray, p.pos, p.size); if (t != null && t < best.t) best = { i, t }; });
  return best;
}
const planeHit = (ray, y) => { if (Math.abs(ray.d[1]) < 1e-6) return null; const t = (y - ray.o[1]) / ray.d[1]; return t < 0 ? null : [ray.o[0] + ray.d[0] * t, y, ray.o[2] + ray.d[2] * t]; };
const selPos = () => S.sel === -2 ? S.game.spawn : S.sel >= 0 ? S.game.parts[S.sel].pos : null;

// ---------- input ----------
function wireStudio() {
  const c = S.canvas;
  c.addEventListener('contextmenu', e => e.preventDefault());
  c.addEventListener('pointerdown', e => {
    c.focus(); c.setPointerCapture(e.pointerId);
    if (S.test) { if (e.button === 2) S.test.look = { x: e.clientX, y: e.clientY }; return; }
    if (e.button === 2 || (e.button === 0 && e.altKey)) { S.drag = { kind: 'orbit', x: e.clientX, y: e.clientY }; return; }
    if (e.button === 1) { e.preventDefault(); S.drag = { kind: 'pan', x: e.clientX, y: e.clientY }; return; }
    const ray = rayAt(e), hit = pick(ray);
    if (hit.i !== S.sel) { S.sel = hit.i; paintExplorer(); paintProps(); }
    if (hit.i === -1 || S.tool === 'select') { S.drag = null; return; }
    const pos = selPos();
    beginChange();
    if (S.tool === 'move' || hit.i === -2) {
      const at = planeHit(ray, pos[1]) || pos;
      S.drag = { kind: 'move', off: [at[0] - pos[0], at[2] - pos[2]], y: pos[1], sy: e.clientY, start: pos.slice(), moved: false };
    } else {
      S.drag = { kind: 'scale', x: e.clientX, y: e.clientY, start: S.game.parts[S.sel].size.slice(), moved: false };
    }
  });
  c.addEventListener('pointermove', e => {
    if (S.test) { if (S.test.look) { S.test.cam.yaw -= (e.clientX - S.test.look.x) * 0.005; S.test.cam.pitch = Math.min(1.2, Math.max(0.05, S.test.cam.pitch + (e.clientY - S.test.look.y) * 0.004)); S.test.look = { x: e.clientX, y: e.clientY }; } return; }
    const d = S.drag; if (!d) return;
    const cam = S.cam;
    if (d.kind === 'orbit') { cam.yaw -= (e.clientX - d.x) * 0.006; cam.pitch = Math.min(1.45, Math.max(-0.2, cam.pitch + (e.clientY - d.y) * 0.005)); d.x = e.clientX; d.y = e.clientY; return; }
    if (d.kind === 'pan') {
      const k = cam.dist * 0.0016, sy = Math.sin(cam.yaw), cy = Math.cos(cam.yaw), dx = e.clientX - d.x, dy = e.clientY - d.y;
      cam.target[0] -= (cy * dx - sy * dy) * k; cam.target[2] -= (-sy * dx - cy * dy) * k; d.x = e.clientX; d.y = e.clientY; return;
    }
    const pos = selPos(); if (!pos) return;
    if (d.kind === 'move') {
      if (e.shiftKey) { pos[1] = snapV(d.start[1] + (d.sy - e.clientY) * cam.dist * 0.0022); }
      else { const at = planeHit(rayAt(e), d.y); if (at) { pos[0] = snapV(at[0] - d.off[0]); pos[2] = snapV(at[2] - d.off[1]); } }
      d.moved = true;
      if (S.sel >= 0) { const p = S.game.parts[S.sel]; if (p.to && d.lastPos) for (let k = 0; k < 3; k++) p.to[k] += pos[k] - d.lastPos[k]; d.lastPos = pos.slice(); }
    } else if (d.kind === 'scale') {
      const p = S.game.parts[S.sel], k = cam.dist * 0.004, m = v => Math.max(0.2, S.snap ? Math.round(v / (S.snap / 2)) * (S.snap / 2) : Math.round(v * 100) / 100);
      if (e.shiftKey) p.size[1] = m(d.start[1] + (d.y - e.clientY) * k);
      else { p.size[0] = m(d.start[0] + (e.clientX - d.x) * k); p.size[2] = m(d.start[2] + (e.clientY - d.y) * k); }
      d.moved = true;
    }
    paintProps(true);
  });
  const end = () => { if (S.test) { S.test.look = null; return; } if (S.drag && S.drag.moved) commit(); S.drag = null; };
  c.addEventListener('pointerup', end); c.addEventListener('pointercancel', end);
  c.addEventListener('wheel', e => { e.preventDefault(); const cam = S.test ? S.test.cam : S.cam; cam.dist = Math.min(S.test ? 30 : 260, Math.max(S.test ? 5 : 4, cam.dist * Math.exp(e.deltaY * 0.0012))); }, { passive: false });
  c.addEventListener('keydown', e => {
    S.keys.add(e.code);
    if (S.test) { if (e.code === 'Space') { S.test.jumpQueued = true; e.preventDefault(); } if (e.code === 'Escape') stopTest(); return; }
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.code === 'KeyZ') { e.preventDefault(); history(e.shiftKey ? 1 : -1); }
    else if (mod && e.code === 'KeyY') { e.preventDefault(); history(1); }
    else if (mod && e.code === 'KeyD') { e.preventDefault(); act('dup'); }
    else if (e.code === 'Delete' || e.code === 'Backspace') { e.preventDefault(); act('del'); }
    else if (e.code === 'Escape') { S.sel = -1; paintExplorer(); paintProps(); }
    else if (e.code === 'KeyF') { const p = selPos(); if (p) S.cam.target = p.slice(); }
    else if (e.code === 'Digit1') setTool('select'); else if (e.code === 'Digit2') setTool('move'); else if (e.code === 'Digit3') setTool('scale');
    else if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'PageUp', 'PageDown'].includes(e.code) && selPos()) {
      e.preventDefault(); beginChange();
      const p = selPos(), st = S.snap || 0.1, sy = Math.sin(S.cam.yaw), cy = Math.cos(S.cam.yaw);
      const f = e.code === 'ArrowUp' ? 1 : e.code === 'ArrowDown' ? -1 : 0, rt = e.code === 'ArrowRight' ? 1 : e.code === 'ArrowLeft' ? -1 : 0;
      // nudge along whichever world axis is closest to the camera's forward/right
      const fx = -sy * f + cy * rt, fz = -cy * f - sy * rt;
      if (Math.abs(fx) > Math.abs(fz)) p[0] = snapV(p[0] + Math.sign(fx) * st); else if (fz) p[2] = snapV(p[2] + Math.sign(fz) * st);
      if (e.code === 'PageUp') p[1] = snapV(p[1] + st); if (e.code === 'PageDown') p[1] = snapV(p[1] - st);
      commit(); paintProps(true);
    }
  });
  c.addEventListener('keyup', e => S.keys.delete(e.code));
  c.addEventListener('blur', () => S.keys.clear());
  $('#st-title').addEventListener('change', e => { beginChange(); S.game.title = e.target.value.trim(); commit(); });
  $('#st-snap').addEventListener('change', e => { S.snap = +e.target.value; });
}

function setTool(t) { S.tool = t; paintTools(); }
function paintTools() { for (const b of document.querySelectorAll('[data-tool]')) b.setAttribute('aria-pressed', String(b.dataset.tool === S.tool)); }

function insertPart(type) {
  const def = DEFAULTS[type], cam = S.cam;
  // drop it where the middle of the view meets the ground (or on top of the selected part)
  const b = S.canvas.getBoundingClientRect();
  const ray = rayAt({ clientX: b.left + b.width / 2, clientY: b.top + b.height / 2 });
  const hit = pick(ray);
  let at;
  if (hit.i >= 0) { const q = S.game.parts[hit.i]; const pt = [ray.o[0] + ray.d[0] * hit.t, 0, ray.o[2] + ray.d[2] * hit.t]; at = [pt[0], q.pos[1] + q.size[1] / 2, pt[2]]; }
  else at = planeHit(ray, 0) || [cam.target[0], 0, cam.target[2]];
  const p = { type, pos: [snapV(at[0]), snapV(at[1] + def.size[1] / 2 + (def.lift || 0)), snapV(at[2])], size: def.size.slice() };
  for (const k of ['speed', 'power', 'period', 'gravity', 'action']) if (def[k] != null) p[k] = def[k];
  if (def.push) p.push = def.push.slice();
  if (def.targets) p.targets = def.targets.slice();
  if (type === 'checkpoint') p.index = S.game.parts.filter(q => q.type === 'checkpoint').length;
  if (type === 'mover') p.to = [p.pos[0], p.pos[1], p.pos[2] - 8];
  if (type === 'teleport') p.target = [p.pos[0], p.pos[1] + 0.2, p.pos[2] - 10];
  beginChange(); S.game.parts.push(p); S.sel = S.game.parts.length - 1; commit();
  paintExplorer(); paintProps(); S.canvas.focus();
}

function act(a) {
  if (!S) return;
  if (a === 'undo') return history(-1);
  if (a === 'redo') return history(1);
  if (a === 'dup' && S.sel >= 0) {
    beginChange(); const p = clone(S.game.parts[S.sel]); p.pos[0] = snapV(p.pos[0] + (S.snap || 1) * 2);
    if (p.to) p.to[0] += (S.snap || 1) * 2; if (p.type === 'checkpoint') p.index = S.game.parts.filter(q => q.type === 'checkpoint').length;
    S.game.parts.push(p); S.sel = S.game.parts.length - 1; commit(); paintExplorer(); paintProps();
  }
  if (a === 'del' && S.sel >= 0) { beginChange(); S.game.parts.splice(S.sel, 1); S.sel = -1; commit(); paintExplorer(); paintProps(); }
  if (a === 'test') startTest();
  if (a === 'stop') stopTest();
  if (a === 'export') exportGame();
  if (a === 'publish') publish();
}

// ---------- panels ----------
function paintExplorer() {
  const el = $('#st-explorer'); if (!el || !S) return;
  const rows = [`<button class="st-row${S.sel === -2 ? ' on' : ''}" data-pick="-2"><i style="background:#19d27a"></i>Spawn Point</button>`]
    .concat(S.game.parts.map((p, i) => `<button class="st-row${i === S.sel ? ' on' : ''}" data-pick="${i}"><i style="background:${esc(p.color || STUDIO_COLORS[p.type || 'block'])}"></i>${esc(PART_INFO[p.type || 'block'][0])}${p.tag ? ` <span class="muted">#${esc(p.tag)}</span>` : ''}</button>`));
  el.innerHTML = rows.join('');
  const on = el.querySelector('.on'); if (on) on.scrollIntoView({ block: 'nearest' });
}
const num = (label, key, v, step, extra) => `<label class="st-f"><span>${label}</span><input type="number" step="${step || 0.5}" data-k="${key}" value="${v}" ${extra || ''}></label>`;
const vec3 = (label, key, v, step) => `<div class="st-v"><span>${label}</span>${[0, 1, 2].map(i => `<input type="number" step="${step || 0.5}" data-k="${key}" data-i="${i}" value="${+v[i].toFixed(2)}" aria-label="${label} ${'XYZ'[i]}">`).join('')}</div>`;
function paintProps(valuesOnly) {
  const el = $('#st-props'); if (!el || !S) return;
  if (valuesOnly && S.sel !== -1) { // live update the numbers while dragging, without rebuilding the form
    const src = S.sel === -2 ? { pos: S.game.spawn } : S.game.parts[S.sel];
    for (const inp of el.querySelectorAll('input[data-i]')) { const arr = src[inp.dataset.k]; if (arr && document.activeElement !== inp) inp.value = +arr[+inp.dataset.i].toFixed(2); }
    return;
  }
  if (S.sel === -2) {
    el.innerHTML = `<h3>Spawn Point</h3><p class="small muted">Where players appear.</p>${vec3('Position', 'pos', S.game.spawn)}`;
    return;
  }
  if (S.sel >= 0) {
    const p = S.game.parts[S.sel], t = p.type || 'block';
    const colors = Items.PALETTE.concat(['#ff3b2f', '#55e6ff', '#ffffff']);
    let extra = '';
    if (t === 'checkpoint') extra += num('Order', 'index', p.index || 0, 1);
    if (t === 'spinner') extra += num('Spin speed', 'speed', p.speed != null ? p.speed : 1.5, 0.1);
    if (t === 'bounce') extra += num('Power', 'power', p.power || 26, 1);
    if (t === 'conveyor') extra += vec3('Push', 'push', p.push || [0, 0, -4], 0.5);
    if (t === 'teleport') extra += vec3('Target', 'target', p.target || p.pos, 0.5);
    if (t === 'zone') extra += num('Gravity ×', 'gravity', p.gravity != null ? p.gravity : 0.3, 0.05);
    if (t === 'boost') extra += num('Boost seconds', 'boost', p.boost || 1.6, 0.1);
    if (t === 'button') extra += `<label class="st-f"><span>Tags to switch</span><input data-k="targets" value="${esc((p.targets || []).join(', '))}" placeholder="door, bridge"></label>
      <label class="st-f"><span>Action</span><select data-k="action">${['toggle', 'show', 'hide'].map(a => `<option ${p.action === a ? 'selected' : ''}>${a}</option>`).join('')}</select></label>`;
    el.innerHTML = `<h3>${esc(PART_INFO[t][0])}</h3><p class="small muted">${esc(PART_INFO[t][1])}</p>
      <label class="st-f"><span>Type</span><select data-k="type">${Object.keys(PART_INFO).map(k => `<option value="${k}" ${k === t ? 'selected' : ''}>${PART_INFO[k][0]}</option>`).join('')}</select></label>
      ${vec3('Position', 'pos', p.pos)}${vec3('Size', 'size', p.size)}
      <div class="st-f"><span>Color</span><div class="st-colors">${colors.map(c => `<button class="swatch${(p.color || '') === c ? ' on' : ''}" data-color2="${c}" style="background:${c}" aria-label="${c}"></button>`).join('')}<button class="chip" data-color2="" title="Use the default colour">auto</button></div></div>
      <label class="st-f"><span>Material</span><select data-k="material"><option value="">default</option>${P.MATERIALS.map(m => `<option ${p.material === m ? 'selected' : ''}>${m}</option>`).join('')}</select></label>
      ${extra}
      <label class="st-f st-check"><input type="checkbox" data-k="moves" ${p.to ? 'checked' : ''}><span>Moves back and forth</span></label>
      ${p.to ? vec3('Moves to', 'to', p.to) + num('Seconds per trip', 'period', p.period || 4, 0.5) : ''}
      <label class="st-f"><span>Tag</span><input data-k="tag" value="${esc(p.tag || '')}" maxlength="32" placeholder="for buttons, e.g. door"></label>
      <label class="st-f st-check"><input type="checkbox" data-k="hidden" ${p.hidden ? 'checked' : ''}><span>Starts hidden</span></label>
      <div style="display:flex;gap:6px;margin-top:10px"><button class="btn" data-st="dup" style="flex:1">Duplicate</button><button class="btn" data-st="del" style="flex:1">Delete</button></div>`;
    return;
  }
  // game settings
  const g = S.game, th = g.theme || {}, ph = g.physics || {};
  el.innerHTML = `<h3>Game Settings</h3><p class="small muted">Select a part to edit it. Nothing selected shows these.</p>
    <label class="st-f"><span>Description</span><textarea data-g="blurb" rows="3" maxlength="300">${esc(g.blurb || '')}</textarea></label>
    <label class="st-f"><span>Mode</span><select data-g="mode">${['race', 'collect', 'survive', 'hangout'].map(m => `<option value="${m}" ${(g.mode || 'race') === m ? 'selected' : ''}>${MODE[m]}</option>`).join('')}</select></label>
    ${g.mode === 'collect' ? `<label class="st-f"><span>Coins to collect</span><input type="number" min="1" data-g="goal" value="${g.goal || 1}"></label>` : ''}
    ${g.mode === 'survive' ? `<label class="st-f"><span>Seconds to survive</span><input type="number" min="5" data-g="goal" value="${g.goal || 30}"></label>` : ''}
    ${g.mode === 'hangout' ? `<label class="st-f"><span>Players per server</span><input type="number" min="2" max="16" data-g="maxPlayers" value="${g.maxPlayers || 16}"></label>` : ''}
    <label class="st-f"><span>Genre</span><select data-g="genre">${['Obby', 'Tower', 'Adventure', 'Survival', 'Puzzle Obby', 'Hangout', 'Racing', 'Other'].map(x => `<option ${g.genre === x ? 'selected' : ''}>${x}</option>`).join('')}</select></label>
    <label class="st-f"><span>Difficulty</span><select data-g="difficulty">${[1, 2, 3].map(x => `<option value="${x}" ${(g.difficulty || 1) === x ? 'selected' : ''}>${'★'.repeat(x)}</option>`).join('')}</select></label>
    <h3 style="margin-top:14px">Sky</h3><div class="chips">${Object.keys(THEMES).map(n => `<button class="chip" data-theme="${n}">${n}</button>`).join('')}</div>
    <div class="st-v" style="margin-top:8px"><span>Sky / Horizon</span><input type="color" data-t="sky" value="${th.sky || '#2f7bd6'}" aria-label="Sky colour"><input type="color" data-t="fog" value="${th.fog || '#cfe4f7'}" aria-label="Horizon colour"></div>
    <label class="st-f st-check"><input type="checkbox" data-t="clouds" ${th.clouds ? 'checked' : ''}><span>Clouds</span></label>
    <label class="st-f st-check"><input type="checkbox" data-t="night" ${th.night ? 'checked' : ''}><span>Night (stars)</span></label>
    <label class="st-f"><span>Default material</span><select data-t="material"><option value="">plastic</option>${P.MATERIALS.filter(m => m !== 'plastic').map(m => `<option ${th.material === m ? 'selected' : ''}>${m}</option>`).join('')}</select></label>
    <h3 style="margin-top:14px">Physics</h3>
    <label class="st-f"><span>Gravity</span><input type="number" min="5" max="120" step="1" data-p="gravity" value="${ph.gravity || 42}"></label>
    <label class="st-f"><span>Jump power</span><input type="number" min="4" max="40" step="0.5" data-p="jumpVelocity" value="${ph.jumpVelocity || 15}"></label>
    <label class="st-f"><span>Walk speed</span><input type="number" min="4" max="40" step="0.5" data-p="moveSpeed" value="${ph.moveSpeed || 12}"></label>
    <label class="st-f st-check"><input type="checkbox" data-p="doubleJump" ${ph.doubleJump ? 'checked' : ''}><span>Double jump</span></label>
    <div id="st-problems" class="small" style="margin-top:12px"></div>`;
}

// property edits (delegated)
document.addEventListener('change', e => {
  if (!S || !e.target.closest('#st-props')) return;
  const t = e.target, g = S.game;
  beginChange();
  if (t.dataset.g) { const k = t.dataset.g; g[k] = t.type === 'number' || k === 'difficulty' ? +t.value : t.value; if (k === 'mode') { if (t.value === 'collect') g.goal = g.goal || Math.max(1, g.parts.filter(p => p.type === 'coin').length); if (t.value === 'survive') g.goal = g.goal || 30; if (t.value === 'hangout') g.maxPlayers = g.maxPlayers || 16; } commit(); paintProps(); return; }
  if (t.dataset.t) { g.theme = g.theme || {}; const k = t.dataset.t; if (t.type === 'checkbox') g.theme[k] = t.checked; else if (t.value) g.theme[k] = t.value; else delete g.theme[k]; commit(); return; }
  if (t.dataset.p) { g.physics = g.physics || {}; const k = t.dataset.p; if (t.type === 'checkbox') g.physics[k] = t.checked; else g.physics[k] = +t.value; commit(); return; }
  const k = t.dataset.k; if (!k) return;
  const target = S.sel === -2 ? null : g.parts[S.sel];
  if (S.sel === -2 && k === 'pos') { g.spawn[+t.dataset.i] = +t.value; commit(); return; }
  if (!target) return;
  if (t.dataset.i != null) { target[k] = target[k] || [0, 0, 0]; target[k][+t.dataset.i] = k === 'size' ? Math.max(0.1, +t.value) : +t.value; }
  else if (k === 'type') { target.type = t.value; Object.assign(target, Object.fromEntries(Object.entries(DEFAULTS[t.value]).filter(([x]) => !['size', 'lift'].includes(x) && target[x] == null).map(([x, v]) => [x, clone(v)]))); if (t.value === 'teleport' && !target.target) target.target = [target.pos[0], target.pos[1], target.pos[2] - 10]; if (t.value === 'checkpoint' && target.index == null) target.index = 0; }
  else if (k === 'moves') { if (t.checked) { target.to = [target.pos[0], target.pos[1], target.pos[2] - 8]; target.period = target.period || 4; } else { delete target.to; } }
  else if (k === 'hidden') { if (t.checked) target.hidden = true; else delete target.hidden; }
  else if (k === 'material') { if (t.value) target.material = t.value; else delete target.material; }
  else if (k === 'tag') { const v = t.value.trim().replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32); if (v) target.tag = v; else delete target.tag; }
  else if (k === 'targets') target.targets = t.value.split(',').map(x => x.trim().replace(/[^A-Za-z0-9_-]/g, '')).filter(Boolean).slice(0, 16);
  else if (k === 'action') target.action = t.value;
  else target[k] = +t.value;
  commit(); paintExplorer(); if (['type', 'moves'].includes(k)) paintProps();
});

// ---------- test play (runs right in the browser) ----------
function buildGame(forPublish) {
  const g = clone(S.game);
  g.id = 'my-game'; g.title = (g.title || '').trim() || 'Untitled';
  g.author = user ? user.name : 'you'; g.spawn = g.spawn || [0, 0, 0];
  if (g.theme) for (const k of Object.keys(g.theme)) if (g.theme[k] === '' || g.theme[k] == null) delete g.theme[k];
  if (g.mode !== 'hangout') delete g.maxPlayers;
  if (g.mode !== 'collect' && g.mode !== 'survive') delete g.goal;
  return g;
}
function problems(g) {
  const v = P.validateGame(g);
  const el = $('#st-problems');
  if (el) el.innerHTML = v.ok ? '<span class="ok">No problems found.</span>' : `<b style="color:#ff8a9a">Fix these first:</b><ul style="margin:4px 0 0;padding-left:18px">${v.errors.map(x => `<li>${esc(x)}</li>`).join('')}</ul>`;
  return v;
}
function startTest() {
  const g = buildGame();
  const v = problems(g);
  if (!v.ok) { S.sel = -1; paintProps(); problems(g); return; }
  const world = P.makeWorld(g);
  S.test = { world, theme: studioTheme(), acc: 0, cam: { yaw: g.cameraYaw || 0, pitch: 0.4, dist: 14, target: world.player.pos.slice() }, anim: new NB.Avatar.Animator(), banner: '', bannerT: 0, jumpQueued: false };
  S.test.theme.fogNear = (g.theme && g.theme.fogNear) || 80; S.test.theme.fogFar = (g.theme && g.theme.fogFar) || 260;
  $('#st-test').hidden = false; document.querySelector('.studio').classList.add('testing');
  S.canvas.focus();
}
function stopTest() { if (!S || !S.test) return; S.test = null; $('#st-test').hidden = true; document.querySelector('.studio').classList.remove('testing'); }
function testFrame() {
  const T = S.test, w = T.world, dt = S.dt, k = c => S.keys.has(c), cam = T.cam;
  const fwd = (k('KeyW') || k('ArrowUp') ? 1 : 0) - (k('KeyS') || k('ArrowDown') ? 1 : 0), right = (k('KeyD') ? 1 : 0) - (k('KeyA') ? 1 : 0);
  cam.yaw -= ((k('KeyE') || k('ArrowRight') ? 1 : 0) - (k('KeyQ') || k('ArrowLeft') ? 1 : 0)) * 2.2 * dt;
  const sy = Math.sin(cam.yaw), cy = Math.cos(cam.yaw), l = Math.hypot(fwd, right) || 1;
  const x = (-sy * fwd + cy * right) / l, z = (-cy * fwd - sy * right) / l;
  T.acc += dt; let jump = T.jumpQueued;
  while (T.acc >= 1 / 120) {
    const ev = P.step(w, 1 / 120, { x, z, jump, jumpHeld: k('Space') }); jump = false; T.acc -= 1 / 120;
    for (const e of ev) {
      if (e === 'checkpoint') { T.banner = 'Checkpoint!'; T.bannerT = 1.2; }
      if (e === 'coin') { T.banner = `Coin ${w.coins}${w.mode === 'collect' ? '/' + w.goal : ''}`; T.bannerT = 0.8; }
      if (e === 'death') { T.banner = 'Oof! Respawning...'; T.bannerT = 1; }
      if (e === 'finish') { T.banner = `You win! ${w.finishTime.toFixed(1)}s`; T.bannerT = 99; }
    }
  }
  T.jumpQueued = false;
  const pl = w.player, speed = Math.hypot(pl.vel[0], pl.vel[2]);
  T.anim.update(dt, speed, pl.grounded);
  for (let a = 0; a < 3; a++) cam.target[a] += ([pl.pos[0], pl.pos[1] + 1.6, pl.pos[2]][a] - cam.target[a]) * Math.min(1, dt * 12);
  const r = S.renderer; r.resize('classic');
  r.begin(viewCamera(cam), T.theme, cam.target);
  for (const p of w.parts) {
    if (!p.active) { if (p.tag) r.box(SM.chain(SM.T(...p.pos), SM.S(...p.size)), colorOf(p), { alpha: 0.18 }); continue; }
    drawPartBox(r, Object.assign({}, p, { hidden: false }), { t: w.time, spin: p.angle });
  }
  if (pl.freeze <= 0) NB.Avatar.draw(r, SM.chain(SM.T(...pl.pos), SM.RY(pl.facing)), (user && user.avatar) || Items.DEFAULT_AVATAR, { swing: T.anim.swing, air: !pl.grounded, t: w.time });
  r.end();
  T.bannerT -= dt;
  const stat = w.mode === 'collect' ? `Coins ${w.coins}/${w.goal}` : w.mode === 'survive' ? `Survived ${Math.floor(w.streak)}/${w.goal}s` : w.mode === 'hangout' ? 'Hangout' : `Stage ${Math.max(0, w.checkpoint + 1)}/${w.checkpoints.length}`;
  $('#st-teststat').textContent = `${stat} · ${w.time.toFixed(1)}s · Wipeouts ${w.deaths} · WASD move, Space jump, right-drag look`;
  $('#st-banner').textContent = T.bannerT > 0 ? T.banner : '';
}

// ---------- export / import / publish ----------
function exportGame() {
  const g = buildGame(), json = JSON.stringify(g, null, 1);
  modal(`<h2>Export</h2><p class="small muted">Your game as a game.json file.</p><textarea id="st-json" rows="10" style="width:100%;font:12px Consolas,monospace;background:rgba(0,0,0,.35);color:var(--ink);border:1px solid var(--edge);border-radius:10px;padding:8px" readonly>${esc(json)}</textarea>
    <button class="btn blue" id="st-copy">Copy JSON</button><a class="btn" id="st-dl" download="${esc((g.title || 'game').toLowerCase().replace(/[^a-z0-9]+/g, '-'))}.json" href="data:application/json;charset=utf-8,${encodeURIComponent(json)}">Download</a><button class="btn" data-close>Close</button>`);
}
document.addEventListener('click', e => {
  if (e.target.id === 'st-copy') {
    const t = $('#st-json'); t.select();
    try { navigator.clipboard.writeText(t.value).then(() => { e.target.textContent = 'Copied!'; }, () => { e.target.textContent = 'Press Ctrl+C to copy'; }); } catch { e.target.textContent = 'Press Ctrl+C to copy'; }
  }
});
document.addEventListener('change', e => {
  if (e.target.id !== 'importfile' || !e.target.files[0]) return;
  const f = e.target.files[0];
  if (f.size > 2e6) { modal('<h2>Too big</h2><p>Game files can be up to 2 MB.</p><button class="btn" data-close>OK</button>'); return; }
  f.text().then(txt => {
    let g; try { g = JSON.parse(txt); } catch { g = null; }
    if (!g || !Array.isArray(g.parts)) { modal('<h2>Not a game file</h2><p>That file is not a Nebula game.json.</p><button class="btn" data-close>OK</button>'); return; }
    delete g.id; newDraft(null, g);
  });
});
function thumbnail() {
  // render the current editor view into a 480x270 PNG
  const src = S.canvas, c = document.createElement('canvas'); c.width = 480; c.height = 270;
  const sw = src.width, sh = src.height, k = Math.max(480 / sw, 270 / sh), w = 480 / k, h = 270 / k;
  c.getContext('2d').drawImage(src, (sw - w) / 2, (sh - h) / 2, w, h, 0, 0, 480, 270);
  return c.toDataURL('image/png');
}
async function publish() {
  if (!user) { modal('<h2>Log in to publish</h2><p>Publishing puts your game on Nebula for everyone.</p><a class="btn green" href="#login" data-close>Log In</a><button class="btn" data-close>Cancel</button>'); return; }
  if (Api.mode !== 'server') { modal('<h2>Needs the Nebula server</h2><p>This page is running in demo mode, so it can\'t publish. Your draft is saved in this browser; export it or open Nebula Studio on your Nebula site.</p><button class="btn" data-close>OK</button>'); return; }
  const g = buildGame();
  S.sel = -1; paintProps();
  const v = problems(g);
  if (!v.ok) { modal(`<h2>Not ready yet</h2><p>Fix the problems listed under Game Settings, then publish again.</p><button class="btn" data-close>OK</button>`); return; }
  editFrame(); // make sure the canvas holds a fresh frame for the thumbnail
  const thumb = thumbnail();
  modal(`<span class="orb spin" aria-hidden="true" style="width:46px;height:46px"></span><h2>Publishing ${esc(g.title)}...</h2>`);
  try {
    const r = await Api.call('POST', '/api/studio/publish', { id: S.publishedId || undefined, game: g, thumb });
    S.publishedId = r.id; save();
    await refreshCommunity();
    modal(`<h2>Published!</h2><p><b>${esc(g.title)}</b> is live (version ${r.version}). Anyone can find it and press Play.</p>
      <a class="btn green" href="#game-${esc(r.id)}" data-close>Open game page</a><button class="btn" data-close>Keep building</button>`);
  } catch (err) { modal(`<h2>Could not publish</h2><p>${esc(err.message)}</p><button class="btn" data-close>OK</button>`); }
}

// community games from the server join the catalog
function ugcFallbackThumb(g) {
  const c = document.createElement('canvas'); c.width = 240; c.height = 240; const x = c.getContext('2d');
  const gr = x.createLinearGradient(0, 0, 240, 240); gr.addColorStop(0, g.accent || '#7c5cff'); gr.addColorStop(1, g.fog || '#0b1030');
  x.fillStyle = gr; x.fillRect(0, 0, 240, 240); x.fillStyle = 'rgba(255,255,255,.9)'; x.font = 'bold 96px Segoe UI, Arial'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText((g.title || '?')[0].toUpperCase(), 120, 128); return c.toDataURL('image/png');
}
async function refreshCommunity() {
  if (Api.mode !== 'server') return;
  try { stats = await Api.stats(); } catch { return; }
  for (let i = GAMES.length - 1; i >= 0; i--) if (GAMES[i].ugc) GAMES.splice(i, 1);
  for (const g of Object.values(stats)) {
    if (!g.ugc) continue;
    const pic = g.hasThumb ? `/games/${encodeURIComponent(g.id)}/thumb.png?v=${g.version}` : ugcFallbackThumb(g);
    GAMES.push(Object.assign({}, g, { img: pic, hero: pic, sq: pic, ugc: true }));
  }
}

// studio clicks
document.addEventListener('click', e => {
  const t = e.target;
  const nw = t.closest('[data-new]'); if (nw) newDraft(nw.dataset.new);
  const ed = t.closest('[data-edit]'); if (ed) { currentDraft = ed.dataset.edit; store.set('studio.current', currentDraft); go('studio'); }
  const dd = t.closest('[data-deldraft]'); if (dd) { studioStore.remove(dd.dataset.deldraft); render(); }
  const ep = t.closest('[data-editpub]');
  if (ep) { const item = ($('#mine')._list || []).find(x => x.id === ep.dataset.editpub); if (item) { const found = Object.entries(studioStore.all()).find(([, d]) => d.publishedId === item.id); if (found) { currentDraft = found[0]; store.set('studio.current', currentDraft); go('studio'); } else newDraft(null, item.game); } }
  const up = t.closest('[data-unpub]');
  if (up) modal(`<h2>Unpublish this game?</h2><p>Players won't be able to find or play it any more. Your draft stays in this browser.</p>
      <button class="btn blue" data-unpubyes="${esc(up.dataset.unpub)}">Unpublish</button><button class="btn" data-close>Cancel</button>`);
  const uy = t.closest('[data-unpubyes]');
  if (uy) { Api.call('POST', '/api/studio/unpublish', { id: uy.dataset.unpubyes }).then(refreshCommunity).then(() => { closeModal(); render(); }).catch(err => modal(`<h2>Could not unpublish</h2><p>${esc(err.message)}</p><button class="btn" data-close>OK</button>`)); }
  if (!S) return;
  const ins = t.closest('[data-insert]'); if (ins) insertPart(ins.dataset.insert);
  const st = t.closest('[data-st]'); if (st) act(st.dataset.st);
  const tl = t.closest('[data-tool]'); if (tl) setTool(tl.dataset.tool);
  const pk = t.closest('[data-pick]'); if (pk) { S.sel = +pk.dataset.pick; paintExplorer(); paintProps(); const p = selPos(); if (p) S.cam.target = p.slice(); }
  const c2 = t.closest('[data-color2]'); if (c2 && S.sel >= 0) { beginChange(); const p = S.game.parts[S.sel]; if (c2.dataset.color2) p.color = c2.dataset.color2; else delete p.color; commit(); paintExplorer(); paintProps(); }
  const th = t.closest('[data-theme]'); if (th) { beginChange(); const keep = S.game.theme && S.game.theme.material; S.game.theme = Object.assign({}, THEMES[th.dataset.theme]); if (keep) S.game.theme.material = keep; commit(); paintProps(); }
});
