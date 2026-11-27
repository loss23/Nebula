// Nebula Player: game library, game session, camera, effects and menus.
(function (root) {
  const NB = root.NB, M = NB.M, P = NB.Physics, hex = M.hex;
  const STEP = 1 / 120;
  // classic brick colours for parts that don't set their own
  const PART_COLORS = {
    block: '#a3a2a5', kill: '#ff3b2f', bounce: '#f5cd30', checkpoint: '#4b974b', finish: '#f5cd30',
    mover: '#0d69ac', vanish: '#da8541', conveyor: '#635f62', spinner: '#c4281c', deco: '#7c8a8e',
    coin: '#f5cd30', boost: '#a4bd47', teleport: '#55e6ff', zone: '#9fc3e9', button: '#c4281c',
  };
  const $ = s => document.querySelector(s);
  const qs = new URLSearchParams(location.search);

  // ---------- storage + settings ----------
  const store = {
    get(k, d) { try { const v = localStorage.getItem('nebula.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem('nebula.' + k, JSON.stringify(v)); } catch { /* ignore */ } },
  };
  const settings = Object.assign({ style: 'classic', shadows: true }, store.get('settings', {}));
  if (qs.get('style')) settings.style = qs.get('style');
  const saveSettings = () => { store.set('settings', settings); paintSettings(); };

  // ---------- data source: Electron bridge, or plain fetch when opened in a dev browser ----------
  const source = root.nebula || {
    listGames: () => fetch('../games/index.json').then(r => r.json()),
    async start(req) {
      if (req.ticket && req.host) { // dev only: the Electron build does this in the main process, with a host allowlist
        const r = await fetch(req.host + '/api/play/session', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ticket: req.ticket, gameId: req.id }) });
        const s = await r.json();
        if (!r.ok) throw new Error(s.error);
        const game = await (await fetch(`${req.host}/games/${req.id}/game.json`)).json();
        return { game, online: true, user: s.user, avatar: s.avatar, host: req.host, ticket: req.ticket };
      }
      return { game: await (await fetch(`../games/${req.id}/game.json`)).json(), online: false };
    },
    async report(r) {
      const res = await fetch(r.host + '/api/play/result', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(r) });
      const d = await res.json(); if (!res.ok) throw new Error(d.error); return d;
    },
    onLaunch: () => {},
  };

  // ---------- themes ----------
  function prepTheme(t) {
    const th = Object.assign({ sky: '#4f8fd6', fog: '#cfe4f7', fogNear: 80, fogFar: 260, sun: [0.45, 1, 0.3], star: '#ffffff', accent: '#0d69ac' }, t || {});
    const top = hex(th.skyTop || th.sky);
    th.night = th.night != null ? th.night : (0.3 * top[0] + 0.59 * top[1] + 0.11 * top[2]) < 0.22;
    th.skyTopRGB = top; th.fogRGB = hex(th.fog); th.starRGB = hex(th.star);
    th.sunRGB = th.sunColor ? hex(th.sunColor) : th.night ? [0.55, 0.6, 0.8] : [1.0, 0.95, 0.85];
    th.skyAmbRGB = th.night ? [0.32, 0.32, 0.45] : [0.5, 0.55, 0.62];
    th.groundAmbRGB = th.night ? [0.18, 0.16, 0.22] : [0.32, 0.3, 0.28];
    th.shadows = settings.shadows;
    return th;
  }

  function makeClouds(seed) {
    let s = seed;
    const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
    const out = [];
    for (let i = 0; i < 16; i++) {
      const a = rnd() * Math.PI * 2, r = 110 + rnd() * 90, y = 55 + rnd() * 35;
      const n = 2 + Math.floor(rnd() * 3), cx = Math.cos(a) * r, cz = Math.sin(a) * r;
      for (let k = 0; k < n; k++) out.push({ pos: [cx + (rnd() - 0.5) * 30, y + rnd() * 4, cz + (rnd() - 0.5) * 20], size: [16 + rnd() * 26, 5 + rnd() * 4, 12 + rnd() * 16] });
    }
    return out;
  }

  // ---------- screens ----------
  function show(id) { for (const el of document.querySelectorAll('.screen')) el.hidden = el.id !== id; }
  const MODE_LABEL = { race: 'Race', collect: 'Collect', survive: 'Survive' };

  async function showLibrary() {
    stopSession();
    show('library');
    $('#stardust').textContent = store.get('stardust', 0);
    const who = store.get('user', null);
    $('#who').textContent = who ? who : 'Guest';
    const grid = $('#games');
    grid.innerHTML = '';
    let games = [];
    try { games = await source.listGames(); } catch (e) { grid.textContent = 'Could not read installed games.'; return; }
    for (const g of games) {
      const card = document.createElement('button');
      card.className = 'card';
      card.innerHTML = `<div class="thumb"></div><div class="card-title"></div><div class="card-meta"></div><div class="card-best"></div>`;
      const src = g.thumb || (!root.nebula && g.hasThumb ? `../games/${g.id}/thumb.png` : null);
      if (src) { const img = new Image(); img.alt = ''; img.src = src; card.querySelector('.thumb').appendChild(img); }
      card.querySelector('.card-title').textContent = g.title;
      card.querySelector('.card-meta').textContent = `${MODE_LABEL[g.mode || 'race']} · ${g.genre}`;
      const best = store.get('best.' + g.id, null);
      card.querySelector('.card-best').textContent = best ? `Best: ${NB.HUD.fmt(best)}` : 'Not cleared yet';
      card.addEventListener('click', () => { NB.Audio.unlock(); NB.Audio.play('click'); launch({ id: g.id }); });
      grid.appendChild(card);
    }
  }

  // ---------- session ----------
  let session = null;

  async function launch(req) {
    stopSession();
    show('loading');
    $('#loading-title').textContent = req.ticket ? 'Signing in...' : 'Loading...';
    $('#loading-note').textContent = '';
    let s;
    try { s = await source.start(req); }
    catch (e) { $('#loading-title').textContent = 'Could not start the game'; $('#loading-note').textContent = String(e.message || e); setTimeout(showLibrary, 3500); return; }
    if (s.online && s.user) { store.set('user', s.user.name); store.set('avatar', s.avatar); }
    $('#loading-title').textContent = s.game.title;
    $('#loading-note').textContent = s.notice || (s.online ? `Signed in as ${s.user.name}` : '');
    await new Promise(r => setTimeout(r, s.notice ? 1600 : 500));
    startSession(s);
  }

  function startSession(start) {
    const game = start.game;
    show('play');
    const canvas = $('#view');
    const theme = prepTheme(game.theme);
    const renderer = (session && session.renderer) || new NB.Renderer(canvas);
    const world = P.makeWorld(game);
    const avatar = start.online ? start.avatar : (store.get('avatar', null) || NB.Items.DEFAULT_AVATAR);
    NB.HUD.mount($('#hud'));
    session = {
      start, game, theme, world, renderer, avatar,
      player: start.online && start.user ? start.user.name : store.get('user', null),
      trail: new NB.Avatar.Trail(avatar && avatar.trail),
      clouds: theme.clouds ? makeClouds(41) : [],
      cam: { yaw: game.cameraYaw || 0, pitch: 0.42, dist: 14, target: world.player.pos.slice(), eye: [0, 0, 0] },
      acc: 0, last: performance.now(), raf: 0, paused: false, walk: 0, pendingJump: false,
      banner: { text: '', t: 0 }, flash: 0, hint: 'WASD move · Space jump · Right-drag turn · Wheel zoom · Esc menu', hintT: 7,
      debris: [], shield: 1.6, deathAt: null,
    };
    if (world.mode === 'collect') session.banner = { text: `Collect ${world.goal} coins!`, t: 2.4, color: '#f5cd30' };
    if (world.mode === 'survive') session.banner = { text: `Survive ${world.goal} seconds!`, t: 2.4, color: '#ff8a5c' };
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

  // the character breaks into its bricks, which tumble and bounce
  function breakApart(s, pl) {
    const av = NB.Items.sanitizeAvatar(s.avatar, NB.Items.ITEMS.map(i => i.id));
    const c = Math.cos(pl.facing), sn = Math.sin(pl.facing);
    const parts = [[0, 1.98, 0.6, 0.56, 0.6, av.skin], [0, 1.3, 0.92, 0.8, 0.5, av.shirt], [-0.62, 1.32, 0.3, 0.78, 0.36, av.skin],
      [0.62, 1.32, 0.3, 0.78, 0.36, av.skin], [-0.22, 0.45, 0.42, 0.9, 0.42, av.pants], [0.22, 0.45, 0.42, 0.9, 0.42, av.pants]];
    for (const [x, y, sx, sy, sz, col] of parts) {
      const wx = pl.pos[0] + x * c, wz = pl.pos[2] - x * sn;
      s.debris.push({ p: [wx, pl.pos[1] + y, wz], v: [x * 6 + (Math.random() - 0.5) * 5, 5 + Math.random() * 5, (Math.random() - 0.5) * 5],
        r: [Math.random() * 6, Math.random() * 6], a: [0, 0], s: [sx, sy, sz], c: hex(col), life: 2.4 });
    }
  }

  function updateDebris(s, dt) {
    for (const d of s.debris) {
      d.v[1] -= 40 * dt;
      for (let k = 0; k < 3; k++) d.p[k] += d.v[k] * dt;
      d.a[0] += d.r[0] * dt; d.a[1] += d.r[1] * dt;
      const g = P.groundBelow(s.world, d.p[0], d.p[2], d.p[1] + 0.5);
      if (g > -Infinity && d.p[1] - 0.2 < g) { d.p[1] = g + 0.2; d.v[1] = Math.abs(d.v[1]) * 0.35; d.v[0] *= 0.7; d.v[2] *= 0.7; d.r[0] *= 0.6; d.r[1] *= 0.6; }
      d.life -= dt;
    }
    s.debris = s.debris.filter(d => d.life > 0);
  }

  function onEvents(ev, prev) {
    const s = session;
    for (const e of ev) {
      NB.Audio.play(e === 'death' ? 'break' : e);
      if (e === 'checkpoint') s.banner = { text: 'Checkpoint!', t: 1.4, color: '#7dff7a' };
      if (e === 'death') { s.flash = 0.25; breakApart(s, prev); s.deathAt = prev.pos.slice(); }
      if (e === 'boost') s.banner = { text: 'Boost!', t: 0.8, color: '#c8ff6e' };
      if (e === 'button') s.banner = { text: 'Switch!', t: 0.9, color: '#7fe9ff' };
      if (e === 'coin' && s.world.mode !== 'collect') s.banner = { text: `+1 coin`, t: 0.7, color: '#f5cd30' };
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
      cam.pitch = Math.min(1.25, Math.max(0.05, cam.pitch + inp.lookY * 0.003));
      cam.dist = Math.min(32, Math.max(5, cam.dist * Math.exp(inp.zoom * 0.0012)));
      const sy = Math.sin(cam.yaw), cy = Math.cos(cam.yaw);
      const x = -sy * inp.fwd + cy * inp.right, z = -cy * inp.fwd - sy * inp.right;
      s.pendingJump = s.pendingJump || inp.jump;
      s.acc += dt;
      const frozeBefore = s.world.player.freeze > 0;
      while (s.acc >= STEP) {
        const prev = s.world.player;
        onEvents(P.step(s.world, STEP, { x, z, jump: s.pendingJump, jumpHeld: inp.jumpHeld }), prev);
        s.pendingJump = false;
        s.acc -= STEP;
      }
      if (inp.reset) { const prev = s.world.player; onEvents(P.reset(s.world), prev); }
      const pl = s.world.player;
      if (frozeBefore && pl.freeze <= 0) { s.shield = 1.6; s.deathAt = null; } // respawned
      const speed = Math.hypot(pl.vel[0], pl.vel[2]);
      s.walk += speed * dt * 0.9;
      if (pl.freeze <= 0) s.trail.update(dt, pl.pos, speed > 1 || !pl.grounded);
      updateDebris(s, dt);
      s.shield = Math.max(0, s.shield - dt);
      s.banner.t = Math.max(0, s.banner.t - dt);
      s.flash = Math.max(0, s.flash - dt);
      s.hintT -= dt;
    }
    draw(s);
    NB.HUD.update({ world: s.world, game: s.game, banner: s.banner, player: s.player, hint: s.hintT > 0 ? s.hint : '', flash: s.flash });
    s.raf = requestAnimationFrame(frame);
  }

  const partColor = (s, p) => hex(p.color || (p.type === 'block' && s.theme.block) || PART_COLORS[p.type] || PART_COLORS.block);

  function draw(s) {
    const r = s.renderer, w = s.world, pl = w.player, cam = s.cam, t = w.time;
    r.resize(settings.style);
    s.theme.shadows = settings.shadows;

    // camera: follows the player (or stays on the wreck while you respawn)
    const focus = s.deathAt && pl.freeze > 0 ? s.deathAt : pl.pos;
    const goal = [focus[0], focus[1] + 1.6, focus[2]];
    const follow = 1 - Math.exp(-14 * (s.dt || 1 / 60));
    for (let a = 0; a < 3; a++) cam.target[a] += (goal[a] - cam.target[a]) * follow;
    const cp = Math.cos(cam.pitch);
    cam.eye = [cam.target[0] + Math.sin(cam.yaw) * cp * cam.dist, cam.target[1] + Math.sin(cam.pitch) * cam.dist, cam.target[2] + Math.cos(cam.yaw) * cp * cam.dist];
    r.begin(cam, s.theme, cam.target);

    for (const c of s.clouds) r.box(M.chain(M.T(...c.pos), M.S(...c.size)), [1, 1, 1], { glow: 0.55, shadow: false });

    for (const p of w.parts) {
      const col = partColor(s, p);
      const at = M.T(p.pos[0], p.pos[1], p.pos[2]), size = M.S(p.size[0], p.size[1], p.size[2]);
      if (!p.active) {
        // switched-off parts (doors, bridges, lasers) show as a faint ghost so players know they exist
        if (p.tag && p.type !== 'coin') r.box(M.chain(at, size), col, { alpha: 0.18, studs: false });
        continue;
      }
      if (p.type === 'zone') { r.box(M.chain(at, size), col, { alpha: 0.16, studs: false, glow: 0.4 }); continue; }
      if (p.type === 'teleport') {
        r.box(M.chain(at, size), col, { glow: 0.5 + 0.3 * Math.sin(t * 5), studs: false });
        r.box(M.chain(M.T(p.pos[0], p.pos[1] + 1.6, p.pos[2]), M.S(p.size[0] * 0.8, 3, p.size[2] * 0.8)), col, { alpha: 0.2, glow: 0.8, studs: false });
        continue;
      }
      if (p.type === 'coin') {
        const bob = Math.sin(t * 3 + p.i) * 0.15;
        r.box(M.chain(M.T(p.pos[0], p.pos[1] + bob, p.pos[2]), M.RY(p.angle), M.S(p.size[0], p.size[1], p.size[2] * 0.3)), col, { glow: 0.45, studs: false });
        continue;
      }
      let model = M.chain(at, size), glow = 0;
      if (p.type === 'spinner') model = M.chain(at, M.RY(p.angle), size);
      if (p.type === 'kill' || p.type === 'spinner') glow = 0.55 + 0.25 * Math.sin(t * 6);
      if (p.type === 'vanish' && p.timer > 2.4) glow = Math.sin(t * 40) > 0 ? 0.8 : 0;
      if (p.type === 'finish') glow = 0.15;
      if (p.type === 'boost') glow = 0.25 + 0.25 * Math.sin(t * 8);
      if (p.type === 'button') glow = p.lit > 0 ? 0.9 : 0.1;
      r.box(model, col, { glow, studs: p.type !== 'kill' && p.type !== 'spinner', alpha: p.type === 'vanish' && p.timer > 2.4 ? 0.7 : 1 });
      if (p.type === 'checkpoint') drawFlag(r, p, p.index <= w.checkpoint);
      if (p.type === 'finish' && w.mode === 'race') drawArch(r, p, t);
      if (p.type === 'boost') drawArrow(r, p);
    }

    if (!settings.shadows || settings.style === 'pixel') { // blob shadow when real shadows are off
      const gy = P.groundBelow(w, pl.pos[0], pl.pos[2], pl.pos[1]);
      if (gy > -Infinity && pl.freeze <= 0) {
        const k = Math.max(0.3, 1 - (pl.pos[1] - gy) / 12);
        r.box(M.chain(M.T(pl.pos[0], gy + 0.03, pl.pos[2]), M.S(1.1 * k, 0.02, 1.1 * k)), [0.05, 0.05, 0.1], { alpha: 0.5, studs: false });
      }
    }
    if (pl.freeze <= 0) {
      const moving = Math.hypot(pl.vel[0], pl.vel[2]) > 0.5 && pl.grounded;
      NB.Avatar.draw(r, M.chain(M.T(pl.pos[0], pl.pos[1], pl.pos[2]), M.RY(pl.facing)), s.avatar,
        { swing: pl.grounded ? (moving ? Math.sin(s.walk * 1.6) * 0.8 : 0) : -0.5, air: !pl.grounded });
      s.trail.draw(r);
      if (s.shield > 0) { // spawn shield: a shimmering bubble while you get your bearings
        const a = 0.12 + 0.08 * Math.sin(t * 18);
        r.box(M.chain(M.T(pl.pos[0], pl.pos[1] + 1.15, pl.pos[2]), M.S(1.9, 2.7, 1.9)), [0.45, 0.8, 1], { alpha: a, glow: 1, studs: false });
      }
    }
    for (const d of s.debris) {
      r.box(M.chain(M.T(...d.p), M.RX(d.a[0]), M.RY(d.a[1]), M.S(...d.s)), d.c, { studs: false, alpha: d.life < 0.4 ? d.life / 0.4 : 1 });
    }
    r.end();
  }

  function drawFlag(r, p, reached) {
    const top = p.pos[1] + p.size[1] / 2, x = p.pos[0] + p.size[0] / 2 - 0.6, z = p.pos[2];
    r.box(M.chain(M.T(x, top + 2, z), M.S(0.2, 4, 0.2)), hex('#f2f3f3'), { studs: false });
    r.box(M.chain(M.T(x - 0.8, top + 3.4, z), M.S(1.4, 1, 0.12)), hex(reached ? '#4b974b' : '#c4281c'), { glow: reached ? 0.4 : 0, studs: false });
  }
  function drawArch(r, p, t) {
    const top = p.pos[1] + p.size[1] / 2, hw = p.size[0] / 2 - 0.4, gold = hex('#f5cd30');
    r.box(M.chain(M.T(p.pos[0] - hw, top + 2.5, p.pos[2]), M.S(0.8, 5, 0.8)), gold);
    r.box(M.chain(M.T(p.pos[0] + hw, top + 2.5, p.pos[2]), M.S(0.8, 5, 0.8)), gold);
    r.box(M.chain(M.T(p.pos[0], top + 5.4, p.pos[2]), M.S(hw * 2 + 0.8, 0.8, 0.8)), gold, { glow: 0.3 + 0.2 * Math.sin(t * 4) });
  }
  function drawArrow(r, p) {
    const top = p.pos[1] + p.size[1] / 2 + 0.02, c = hex('#ffffff');
    for (let i = -1; i <= 1; i++) r.box(M.chain(M.T(p.pos[0], top, p.pos[2] + i * p.size[2] * 0.28), M.S(p.size[0] * 0.5, 0.04, 0.25)), c, { glow: 0.6, studs: false, shadow: false });
  }

  // ---------- menus ----------
  function pause(on) {
    if (!session || session.dead) return;
    session.paused = on;
    $('#pause').hidden = !on;
    if (on && document.pointerLockElement) document.exitPointerLock();
  }

  async function finish() {
    const s = session; if (!s || s.dead) return;
    const w = s.world, id = s.game.id, time = w.finishTime;
    s.paused = true;
    if (document.pointerLockElement) document.exitPointerLock();
    const best = store.get('best.' + id, null);
    const isBest = best == null || time < best;
    if (isBest) store.set('best.' + id, time);
    $('#finish-title').textContent = w.mode === 'survive' ? 'You survived!' : w.mode === 'collect' ? 'All coins collected!' : 'Course complete!';
    $('#finish-time').textContent = NB.HUD.fmt(time);
    $('#finish-deaths').textContent = w.deaths;
    $('#finish-best').textContent = isBest ? 'New best!' : NB.HUD.fmt(best);
    $('#finish-dust').textContent = '...';
    $('#finish-note').textContent = '';
    $('#finish').hidden = false;
    if (s.start.online) {
      try {
        const r = await source.report({ host: s.start.host, ticket: s.start.ticket, gameId: id, time, deaths: w.deaths, coins: w.coins });
        $('#finish-dust').textContent = '+' + r.earned;
        $('#finish-note').textContent = r.rank ? `Rank #${r.rank} on the leaderboard · ${r.balance} Stardust` : `${r.balance} Stardust`;
        store.set('stardust', r.balance);
        s.start.online = false; // the ticket is spent; replays are offline until the next Play from the site
      } catch (e) {
        $('#finish-dust').textContent = '+0';
        $('#finish-note').textContent = 'Not saved: ' + String(e.message || e);
      }
    } else {
      $('#finish-dust').textContent = '+0';
      $('#finish-note').textContent = 'Sign in on the website and press Play there to earn Stardust.';
    }
  }

  function restart() {
    if (!session || !session.game) return;
    $('#finish').hidden = true; $('#pause').hidden = true;
    cancelAnimationFrame(session.raf);
    NB.Audio.stopMusic();
    startSession(session.start);
  }

  function paintSettings() {
    for (const el of document.querySelectorAll('[data-set=style]')) el.textContent = 'Graphics: ' + (settings.style === 'pixel' ? 'Pixel' : 'Classic');
    for (const el of document.querySelectorAll('[data-set=shadows]')) el.textContent = 'Shadows: ' + (settings.shadows ? 'On' : 'Off');
  }

  addEventListener('keydown', e => {
    if (e.code === 'Escape' && session && session.game && !session.dead && $('#finish').hidden) pause(!session.paused);
    if (e.code === 'KeyM') NB.Audio.setMuted(!NB.Audio.isMuted());
  });

  function wire() {
    $('#btn-resume').onclick = () => pause(false);
    $('#btn-restart').onclick = restart;
    $('#btn-quit').onclick = showLibrary;
    $('#btn-again').onclick = restart;
    $('#btn-library').onclick = showLibrary;
    document.addEventListener('click', e => {
      const set = e.target.closest('[data-set]');
      if (set) { if (set.dataset.set === 'style') settings.style = settings.style === 'pixel' ? 'classic' : 'pixel'; else settings.shadows = !settings.shadows; saveSettings(); }
      const act = e.target.closest('[data-act]');
      if (act && session && !session.dead) {
        if (act.dataset.act === 'menu') pause(true);
        if (act.dataset.act === 'reset') NB.Input.scripted.reset = true;
        if (act.dataset.act === 'help') NB.HUD.toggleHelp();
      }
    });
    addEventListener('pointerdown', () => NB.Audio.unlock(), { once: true });
    source.onLaunch(req => launch(req));
    paintSettings();
  }

  // ---------- boot ----------
  wire();
  if (qs.get('play')) launch({ id: qs.get('play'), ticket: qs.get('t'), host: qs.get('h') }); else showLibrary();
  if (qs.get('test')) root.NBTest = { get session() { return session; }, input: NB.Input.scripted, P, launch, settings };
})(window);
