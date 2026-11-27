// Realtime client for hangout games: connects to the platform's /ws with a play token,
// sends our state ~12 times a second and keeps an interpolated copy of everyone else.
(function (root) {
  const NB = root.NB;
  const DELAY = 0.12; // render others this far in the past so motion stays smooth between updates

  function Net(host, token, events) {
    this.players = new Map(); // id -> remote player
    this.events = events || {};
    this.me = null; this.room = null; this.open = false; this.lastSend = 0; this.last = '';
    const url = host.replace(/^http/, 'ws') + '/ws?token=' + encodeURIComponent(token);
    const ws = this.ws = new WebSocket(url);
    ws.onopen = () => { this.open = true; };
    ws.onclose = () => { this.open = false; if (this.events.close) this.events.close(); };
    ws.onerror = () => {};
    ws.onmessage = e => { let m; try { m = JSON.parse(e.data); } catch { return; } this.handle(m); };
  }

  Net.prototype.handle = function (m) {
    const now = performance.now() / 1000;
    if (m.t === 'welcome') {
      this.me = m.id; this.room = m.room;
      for (const p of m.players) if (p.id !== m.id) this.add(p);
      if (this.events.welcome) this.events.welcome(m);
    } else if (m.t === 'join') {
      this.add(m.player);
    } else if (m.t === 'leave') {
      const p = this.players.get(m.id);
      if (p && this.events.leave) this.events.leave(p);
      this.players.delete(m.id);
    } else if (m.t === 'snap') {
      for (const [id, x, y, z, f, a, e] of m.s) {
        if (id === this.me) continue;
        const p = this.players.get(id);
        if (!p) continue;
        p.buf.push({ t: now, p: [x, y, z], f, a, e });
        if (p.buf.length > 20) p.buf.shift();
      }
    } else if (m.t === 'chat') {
      const p = m.id === this.me ? { id: this.me, name: null } : this.players.get(m.id);
      if (this.events.chat) this.events.chat(p, m.m, m.id === this.me);
    } else if (m.t === 'sys') {
      if (this.events.sys) this.events.sys(m.m);
    }
  };

  Net.prototype.add = function (info) {
    this.players.set(info.id, { id: info.id, name: info.name, avatar: info.avatar, buf: [], pos: null, facing: 0, anim: 'idle', emote: '',
      animator: new NB.Avatar.Animator(), trail: new NB.Avatar.Trail(info.avatar && info.avatar.trail), bubble: null });
  };

  // Interpolate everyone to (now - DELAY). Call once per frame.
  Net.prototype.update = function (dt) {
    const t = performance.now() / 1000 - DELAY;
    for (const p of this.players.values()) {
      const b = p.buf;
      if (!b.length) continue;
      while (b.length > 2 && b[1].t <= t) b.shift();
      const a = b[0], c = b[1] || b[0];
      const k = c === a ? 1 : Math.min(1, Math.max(0, (t - a.t) / (c.t - a.t)));
      const prev = p.pos ? p.pos.slice() : null;
      p.pos = [a.p[0] + (c.p[0] - a.p[0]) * k, a.p[1] + (c.p[1] - a.p[1]) * k, a.p[2] + (c.p[2] - a.p[2]) * k];
      let df = c.f - a.f; while (df > Math.PI) df -= 2 * Math.PI; while (df < -Math.PI) df += 2 * Math.PI;
      p.facing = a.f + df * k;
      p.anim = c.a; p.emote = c.e;
      const speed = prev && dt > 0 ? Math.hypot(p.pos[0] - prev[0], p.pos[2] - prev[2]) / dt : 0;
      p.speed = Math.min(speed, 40);
      p.animator.update(dt, p.speed, p.anim !== 'air');
      p.trail.update(dt, p.pos, p.speed > 1);
    }
  };

  // Our own state; sent at ~12 Hz, or right away when the animation changes.
  Net.prototype.send = function (pl, anim, emote) {
    if (!this.open) return;
    const now = performance.now();
    const key = anim + emote;
    if (now - this.lastSend < 80 && key === this.last) return;
    this.lastSend = now; this.last = key;
    this.ws.send(JSON.stringify({ t: 'state', p: pl.pos, f: pl.facing, a: anim, e: emote || '' }));
  };
  Net.prototype.chat = function (text) { if (this.open) this.ws.send(JSON.stringify({ t: 'chat', m: text })); };
  Net.prototype.close = function () { try { this.ws.close(); } catch { /* ignore */ } };

  NB.Net = Net;
})(window);
