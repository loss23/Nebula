// Nebula Player: game library, game session, camera, drawing and menus.
(function (root) {
  const NB = root.NB, M = NB.M, P = NB.Physics, hex = M.hex;
  const STEP = 1 / 120;
  const PALETTE = {
    block: '#566c86', kill: '#ff004d', bounce: '#ffcd75', checkpoint: '#38b764', finish: '#ffcd75',
    mover: '#41a6f6', vanish: '#b13e53', conveyor: '#5d275d', spinner: '#ef7d57', deco: '#333c57',
  };
  const $ = s => document.querySelector(s);

  // ---------- storage ----------
  const store = {
    get(k, d) { try { const v = localStorage.getItem('nebula.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem('nebula.' + k, JSON.stringify(v)); } catch { /* ignore */ } },
  };

  // ---------- game packages: Electron bridge, or plain fetch when opened in a dev browser ----------
  const source = root.nebula || {
    listGames: () => fetch('../games/index.json').then(r => r.json()),
    loadGame: id => fetch(`../games/${id}/game.json`).then(r => r.json()),
    onLaunch: () => {},
  };

  // ---------- screens ----------
  function show(id) {
    for (const el of document.querySelectorAll('.screen')) el.hidden = el.id !== id;
  }

  function thumb(canvas, theme, seed) {
    const c = canvas.getContext('2d'), w = canvas.width, h = canvas.height;
    let s = seed;
    const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
    c.fillStyle = theme.sky; c.fillRect(0, 0, w, h);
    c.fillStyle = theme.fog; for (let y = h * 0.55; y < h; y += 2) c.fillRect(0, y, w, 1);
    c.fillStyle = theme.star; for (let i = 0; i < 40; i++) c.fillRect((rnd() * w) | 0, (rnd() * h * 0.6) | 0, 1, 1);
    const cols = [theme.block || PALETTE.block, PALETTE.mover, PALETTE.checkpoint, theme.accent];
    for (let i = 0; i < 7; i++) {
      const x = 4 + i * (w / 7), y = h * 0.75 - i * (h * 0.07) - rnd() * 6, bw = 8 + rnd() * 6;
      c.fillStyle = cols[i % cols.length]; c.fillRect(x | 0, y | 0, bw | 0, 4);
      c.fillStyle = '#1a1c2c'; c.fillRect(x | 0, (y + 4) | 0, bw | 0, 2);
    }
    c.fillStyle = theme.accent; c.fillRect(w - 14, h * 0.2, 2, 12); c.fillRect(w - 12, h * 0.2, 6, 4);
  }

  async function showLibrary() {
    stopSession();
    show('library');
    $('#stardust').textContent = store.get('stardust', 0);
    const grid = $('#games');
    grid.innerHTML = '';
    let games = [];
    try { games = await source.listGames(); } catch (e) { grid.textContent = 'Could not read installed games.'; return; }
    games.forEach((g, i) => {
      const card = document.createElement('button');
      card.className = 'card';
      card.innerHTML = `<canvas width="96" height="54"></canvas><div class="card-body"><div class="card-title"></div><div class="card-meta"></div><div class="card-best"></div></div>`;
      thumb(card.querySelector('canvas'), g.theme, 1000 + i * 77);
      const src = g.thumb || (!root.nebula && g.hasThumb ? `../games/${g.id}/thumb.png` : null);
      if (src) { // real screenshot shipped in the package; the drawn card is the fallback
        const img = new Image(); img.alt = '';
        img.onload = () => card.querySelector('canvas').replaceWith(img);
        img.src = src;
      }
      card.querySelector('.card-title').textContent = g.title;
      card.querySelector('.card-meta').textContent = `${g.genre} · by ${g.author}`;
      const best = store.get('best.' + g.id, null);
      card.querySelector('.card-best').textContent = best ? `BEST ${NB.HUD.fmt(best)}` : 'NOT CLEARED';
      card.addEventListener('click', () => { NB.Audio.unlock(); NB.Audio.play('click'); launch(g.id); });
      grid.appendChild(card);
    });
  }

  // ---------- session ----------
  let session = null;

  async function launch(id) {
    stopSession();
    show('loading');
    $('#loading-title').textContent = 'LOADING...';
    let game;
    try { game = await source.loadGame(id); }
    catch (e) { $('#loading-title').textContent = `GAME "${id}" IS NOT INSTALLED`; setTimeout(showLibrary, 2200); return; }
    $('#loading-title').textContent = game.title;
    await new Promise(r => setTimeout(r, 450)); // let the title card breathe
    startSession(game);
  }

  function startSession(game) {
    show('play');
    const canvas = $('#view'), hudCanvas = $('#hud');
    const theme = Object.assign({ fogNear: 40, fogFar: 140, sun: [0.4, 1, 0.3], star: '#f4f4f4' }, game.theme);
    theme.skyRGB = hex(theme.sky); theme.fogRGB = hex(theme.fog); theme.starRGB = hex(theme.star);
    const renderer = session && session.renderer || new NB.Renderer(canvas);
    const world = P.makeWorld(game);
    session = {
      game, theme, world, renderer, hudCanvas, hud: hudCanvas.getContext('2d'),
      cam: { yaw: game.cameraYaw || 0, pitch: 0.42, dist: 13, target: world.player.pos.slice(), eye: [0, 0, 0] },
      acc: 0, last: performance.now(), raf: 0, paused: false, walk: 0, pendingJump: false,
      banner: { text: '', t: 0 }, flash: 0, hint: 'WASD MOVE  SPACE JUMP  MOUSE LOOK  ESC MENU', hintT: 6,
    };
    NB.Input.attach(canvas);
    NB.Audio.startMusic(game.music);
    session.raf = requestAnimationFrame(frame);
  }

  function stopSession() {
    if (!session || session.dead) return;
    cancelAnimationFrame(session.raf);
    NB.Audio.stopMusic();
    if (document.pointerLockElement) document.exitPointerLock();
    $('#pause').hidden = true; $('#finish').hidden = true;
    session.dead = true; // the renderer (and its GL context) is reused by the next session
  }

  function onEvents(ev) {
    for (const e of ev) {
      NB.Audio.play(e);
      if (e === 'checkpoint') session.banner = { text: 'CHECKPOINT!', t: 1.4, color: '#a7f070' };
      if (e === 'death') session.flash = 0.25;
      if (e === 'finish') setTimeout(finish, 900);
    }
  }

  function frame(now) {
    const s = session;
    if (!s || s.dead) return;
    const dt = Math.min(0.05, (now - s.last) / 1000);
    s.last = now; s.dt = dt;
    const inp = NB.Input.poll();
    if (!s.paused) {
      const cam = s.cam;
      cam.yaw -= inp.lookX * 0.004 + inp.turn * 2.2 * dt;
      cam.pitch = Math.min(1.25, Math.max(0.08, cam.pitch + inp.lookY * 0.003));
      const sy = Math.sin(cam.yaw), cy = Math.cos(cam.yaw);
      const x = -sy * inp.fwd + cy * inp.right, z = -cy * inp.fwd - sy * inp.right;
      s.pendingJump = s.pendingJump || inp.jump;
      s.acc += dt;
      while (s.acc >= STEP) {
        onEvents(P.step(s.world, STEP, { x, z, jump: s.pendingJump, jumpHeld: inp.jumpHeld }));
        s.pendingJump = false;
        s.acc -= STEP;
      }
      const pl = s.world.player;
      const speed = Math.hypot(pl.vel[0], pl.vel[2]);
      s.walk += speed * dt * 0.9;
      s.banner.t = Math.max(0, s.banner.t - dt);
      s.flash = Math.max(0, s.flash - dt);
      s.hintT -= dt;
    }
    draw(s);
    s.raf = requestAnimationFrame(frame);
  }

  function partColor(s, p) {
    return hex(p.color || (p.type === 'block' && s.theme.block) || PALETTE[p.type]);
  }

  function draw(s) {
    const r = s.renderer, w = s.world, pl = w.player, cam = s.cam, t = w.time;
    const [vw, vh] = r.resize(240);
    if (s.hudCanvas.width !== vw || s.hudCanvas.height !== vh) { s.hudCanvas.width = vw; s.hudCanvas.height = vh; }

    // camera follows smoothly, orbiting the player
    const goal = [pl.pos[0], pl.pos[1] + 1.6, pl.pos[2]];
    const follow = 1 - Math.exp(-14 * (s.dt || 1 / 60));
    for (let a = 0; a < 3; a++) cam.target[a] += (goal[a] - cam.target[a]) * follow;
    const cp = Math.cos(cam.pitch);
    cam.eye = [cam.target[0] + Math.sin(cam.yaw) * cp * cam.dist, cam.target[1] + Math.sin(cam.pitch) * cam.dist, cam.target[2] + Math.cos(cam.yaw) * cp * cam.dist];
    r.begin(cam, s.theme);

    for (const p of w.parts) {
      if (p.type === 'vanish' && !p.active) continue;
      let model = M.chain(M.T(p.pos[0], p.pos[1], p.pos[2]), M.S(p.size[0], p.size[1], p.size[2]));
      let glow = 0;
      if (p.type === 'spinner') model = M.chain(M.T(p.pos[0], p.pos[1], p.pos[2]), M.RY(p.angle), M.S(p.size[0], p.size[1], p.size[2]));
      if (p.type === 'kill' || p.type === 'spinner') glow = 0.35 + 0.25 * Math.sin(t * 6);
      if (p.type === 'vanish' && p.timer > 2.4) glow = Math.sin(t * 40) > 0 ? 0.8 : 0;
      if (p.type === 'finish' || p.type === 'bounce') glow = 0.25;
      r.box(model, partColor(s, p), { glow });
      if (p.type === 'checkpoint') drawFlag(r, p, p.index <= w.checkpoint);
      if (p.type === 'finish') drawArch(r, p, t);
    }

    // blob shadow keeps jumps readable
    const gy = P.groundBelow(w, pl.pos[0], pl.pos[2], pl.pos[1]);
    if (gy > -Infinity) {
      const k = Math.max(0.3, 1 - (pl.pos[1] - gy) / 12);
      r.box(M.chain(M.T(pl.pos[0], gy + 0.03, pl.pos[2]), M.S(1.1 * k, 0.02, 1.1 * k)), [0.05, 0.05, 0.1], { alpha: 0.55, studs: false });
    }
    drawAvatar(r, s, pl);

    // HUD
    const banner = s.banner;
    NB.HUD.draw(s.hud, vw, vh, { world: w, game: s.game, banner, hint: s.hintT > 0 ? s.hint : '' });
    if (s.flash > 0) { s.hud.fillStyle = `rgba(255,0,77,${s.flash * 1.6})`; s.hud.fillRect(0, 0, vw, vh); }
  }

  function drawFlag(r, p, reached) {
    const top = p.pos[1] + p.size[1] / 2, x = p.pos[0] + p.size[0] / 2 - 0.6, z = p.pos[2];
    r.box(M.chain(M.T(x, top + 2, z), M.S(0.2, 4, 0.2)), hex('#f4f4f4'), { studs: false });
    r.box(M.chain(M.T(x - 0.8, top + 3.4, z), M.S(1.4, 1, 0.12)), hex(reached ? '#a7f070' : '#b13e53'), { glow: reached ? 0.4 : 0, studs: false });
  }

  function drawArch(r, p, t) {
    const top = p.pos[1] + p.size[1] / 2, hw = p.size[0] / 2 - 0.4;
    const gold = hex('#ffcd75');
    r.box(M.chain(M.T(p.pos[0] - hw, top + 2.5, p.pos[2]), M.S(0.8, 5, 0.8)), gold, { studs: false });
    r.box(M.chain(M.T(p.pos[0] + hw, top + 2.5, p.pos[2]), M.S(0.8, 5, 0.8)), gold, { studs: false });
    r.box(M.chain(M.T(p.pos[0], top + 5.4, p.pos[2]), M.S(hw * 2 + 0.8, 0.8, 0.8)), gold, { glow: 0.3 + 0.2 * Math.sin(t * 4), studs: false });
  }

  function drawAvatar(r, s, pl) {
    const av = Object.assign({ skin: '#ffcd75', shirt: '#3b5dc9', pants: '#29366f' }, s.game.theme.avatar || {});
    const base = M.chain(M.T(pl.pos[0], pl.pos[1], pl.pos[2]), M.RY(pl.facing));
    const moving = Math.hypot(pl.vel[0], pl.vel[2]) > 0.5 && pl.grounded;
    const swing = pl.grounded ? (moving ? Math.sin(s.walk * 1.6) * 0.8 : 0) : -0.5;
    const part = (x, y, z, sx, sy, sz, rot, pivotY, col) => {
      // rotate around a pivot at the top of the limb
      const m = M.chain(base, M.T(x, pivotY, z), M.RX(rot), M.T(0, y - pivotY, 0), M.S(sx, sy, sz));
      r.box(m, hex(col), { studs: false });
    };
    part(-0.22, 0.45, 0, 0.42, 0.9, 0.42, swing, 0.9, av.pants);
    part(0.22, 0.45, 0, 0.42, 0.9, 0.42, -swing, 0.9, av.pants);
    part(0, 1.3, 0, 0.92, 0.8, 0.5, 0, 1.3, av.shirt);
    part(-0.62, 1.32, 0, 0.3, 0.78, 0.36, -swing * 0.9 - (pl.grounded ? 0 : 2.4), 1.68, av.skin);
    part(0.62, 1.32, 0, 0.3, 0.78, 0.36, swing * 0.9 - (pl.grounded ? 0 : 2.4), 1.68, av.skin);
    part(0, 1.98, 0, 0.6, 0.56, 0.6, 0, 1.98, av.skin);
    part(-0.13, 2.02, 0.31, 0.08, 0.12, 0.03, 0, 2.02, '#1a1c2c'); // eyes face +z
    part(0.13, 2.02, 0.31, 0.08, 0.12, 0.03, 0, 2.02, '#1a1c2c');
  }

  // ---------- menus ----------
  function pause(on) {
    if (!session || session.dead) return;
    session.paused = on;
    $('#pause').hidden = !on;
    if (on && document.pointerLockElement) document.exitPointerLock();
  }

  function finish() {
    const s = session; if (!s || s.dead) return;
    const w = s.world, id = s.game.id, time = w.finishTime;
    const best = store.get('best.' + id, null);
    const isBest = best == null || time < best;
    if (isBest) store.set('best.' + id, time);
    const firstClear = best == null;
    const earned = 25 + Math.max(0, 50 - w.deaths * 5) + (firstClear ? 100 : 0);
    store.set('stardust', store.get('stardust', 0) + earned);
    if (document.pointerLockElement) document.exitPointerLock();
    $('#finish-time').textContent = NB.HUD.fmt(time);
    $('#finish-deaths').textContent = w.deaths;
    $('#finish-best').textContent = isBest ? 'NEW BEST!' : NB.HUD.fmt(best);
    $('#finish-dust').textContent = '+' + earned;
    $('#finish').hidden = false;
    s.paused = true;
  }

  function restart() {
    if (!session || !session.game) return;
    $('#finish').hidden = true; $('#pause').hidden = true;
    const g = session.game;
    cancelAnimationFrame(session.raf);
    NB.Audio.stopMusic();
    startSession(g);
  }

  addEventListener('keydown', e => {
    if (e.code === 'Escape' && session && session.game && !session.dead && $('#finish').hidden) pause(!session.paused);
    if (e.code === 'KeyR' && session && session.game && !session.paused) restart();
    if (e.code === 'KeyM') { NB.Audio.setMuted(!NB.Audio.isMuted()); }
  });
  document.addEventListener('pointerlockchange', () => {
    if (!document.pointerLockElement && session && session.game && !session.paused && $('#finish').hidden) { /* free mouse; keep playing */ }
  });

  function wire() {
    $('#btn-resume').onclick = () => pause(false);
    $('#btn-restart').onclick = restart;
    $('#btn-quit').onclick = showLibrary;
    $('#btn-again').onclick = restart;
    $('#btn-library').onclick = showLibrary;
    addEventListener('pointerdown', () => NB.Audio.unlock(), { once: true });
    source.onLaunch(id => launch(id));
  }

  // ---------- boot ----------
  wire();
  const qs = new URLSearchParams(location.search);
  if (qs.get('play')) launch(qs.get('play')); else showLibrary();

  // Test hook for automated playtests (dev builds only).
  if (qs.get('test')) root.NBTest = { get session() { return session; }, input: NB.Input.scripted, P, launch };
})(window);
