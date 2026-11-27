// Nebula realtime: a small WebSocket server (RFC 6455, text frames only) and hangout rooms.
// Players connect with a play token from /api/play/session. The server relays positions at 10 Hz,
// moderates chat, and keeps rooms of up to maxPlayers.
'use strict';
const crypto = require('crypto');

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX_FRAME = 4096;
const TICK_MS = 100;
const ANIMS = new Set(['idle', 'walk', 'air']);
const EMOTES = new Set(['dance', 'wave', 'cheer', 'sit']);

// ---------- chat moderation ----------
// A starter filter. For a real launch use a moderation service: this catches common words, links,
// emails and phone numbers, which matters most for a young audience.
const BAD = ['fuck', 'shit', 'bitch', 'cunt', 'dick', 'cock', 'pussy', 'asshole', 'bastard', 'slut', 'whore', 'fag', 'nigg', 'retard', 'porn', 'sex', 'nude', 'kys', 'kill yourself'];
const INVISIBLE = new RegExp('[\\u0000-\\u001f\\u007f-\\u009f\\u200b-\\u200f\\u2028-\\u202e]', 'g');
const LEET = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '@': 'a', '$': 's', '!': 'i' };
function filterChat(raw) {
  let m = String(raw || '').replace(INVISIBLE, '').replace(/\s+/g, ' ').trim().slice(0, 120);
  if (!m) return '';
  // links, emails, phone-like numbers: blocked outright
  m = m.replace(/\b(?:https?:\/\/|www\.)\S+/gi, '####').replace(/\S+@\S+\.\S+/g, '####').replace(/\b\S+\.(?:com|net|org|gg|io|co|xyz|me|tv)\b\S*/gi, '####');
  m = m.replace(/(?:\d[\s\-.()]*){7,}/g, '####');
  // words: compare a normalised copy, mask the matching span in the original
  const norm = m.toLowerCase().replace(/[013457@$!]/g, c => LEET[c]);
  const mask = Array.from(m);
  for (const w of BAD) {
    let i = norm.indexOf(w);
    while (i !== -1) { for (let k = i; k < i + w.length; k++) mask[k] = '#'; i = norm.indexOf(w, i + 1); }
  }
  return mask.join('');
}

// ---------- WebSocket framing ----------
function accept(req, socket) {
  const key = req.headers['sec-websocket-key'];
  if (!key || String(req.headers.upgrade).toLowerCase() !== 'websocket') { socket.destroy(); return null; }
  const hash = crypto.createHash('sha1').update(key + GUID).digest('base64');
  socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + hash + '\r\n\r\n');
  socket.setNoDelay(true);
  return new Conn(socket);
}

class Conn {
  constructor(socket) {
    this.socket = socket; this.buf = Buffer.alloc(0); this.open = true; this.handlers = {};
    socket.on('data', d => this.feed(d));
    socket.on('close', () => this.closed());
    socket.on('error', () => this.closed());
  }
  on(ev, fn) { this.handlers[ev] = fn; }
  feed(d) {
    this.buf = Buffer.concat([this.buf, d]);
    if (this.buf.length > MAX_FRAME * 4) return this.close(1009);
    while (this.buf.length >= 2) {
      const b0 = this.buf[0], b1 = this.buf[1], op = b0 & 0x0f, masked = b1 & 0x80;
      let len = b1 & 0x7f, off = 2;
      if (!masked) return this.close(1002); // clients must mask
      if (len === 126) { if (this.buf.length < 4) return; len = this.buf.readUInt16BE(2); off = 4; }
      else if (len === 127) return this.close(1009);
      if (len > MAX_FRAME) return this.close(1009);
      if (this.buf.length < off + 4 + len) return;
      const mask = this.buf.subarray(off, off + 4), data = Buffer.from(this.buf.subarray(off + 4, off + 4 + len));
      for (let i = 0; i < data.length; i++) data[i] ^= mask[i & 3];
      this.buf = this.buf.subarray(off + 4 + len);
      if (!(b0 & 0x80)) return this.close(1003); // no fragmented messages
      if (op === 0x1) { if (this.handlers.message) this.handlers.message(data.toString('utf8')); }
      else if (op === 0x8) return this.close(1000);
      else if (op === 0x9) this.frame(0xA, data);
      else if (op !== 0xA) return this.close(1003);
    }
  }
  frame(op, payload) {
    if (!this.open) return;
    const n = payload.length;
    const head = n < 126 ? Buffer.from([0x80 | op, n]) : Buffer.from([0x80 | op, 126, n >> 8, n & 255]);
    if (n > 65535) return;
    this.socket.write(Buffer.concat([head, payload]));
  }
  send(obj) { this.frame(0x1, Buffer.from(JSON.stringify(obj))); }
  close(code) {
    if (!this.open) return;
    const p = Buffer.alloc(2); p.writeUInt16BE(code || 1000);
    try { this.frame(0x8, p); } catch { /* ignore */ }
    this.socket.end(); this.closed();
  }
  closed() { if (!this.open) return; this.open = false; if (this.handlers.close) this.handlers.close(); }
}

// ---------- rooms ----------
function createRealtime({ games }) {
  const tokens = new Map(); // playToken -> { userId, name, avatar, gameId, expires }
  const rooms = new Map();  // gameId -> [room]
  let nextRoom = 1, nextPlayer = 1;

  function issue(user, avatar, gameId) {
    const t = crypto.randomBytes(24).toString('base64url');
    tokens.set(t, { userId: user.id, name: user.name, avatar, gameId, expires: Date.now() + 6 * 3600e3 });
    return t;
  }
  setInterval(() => { const now = Date.now(); for (const [k, v] of tokens) if (v.expires < now) tokens.delete(k); }, 60e3).unref();

  function roomFor(gameId, userId) {
    const g = games.get(gameId), max = g.maxPlayers || 16;
    const list = rooms.get(gameId) || [];
    rooms.set(gameId, list);
    // never two copies of the same account in one room
    let room = list.find(r => r.players.size < max && ![...r.players.values()].some(p => p.userId === userId));
    if (!room) { room = { id: nextRoom++, gameId, players: new Map(), max }; list.push(room); }
    return room;
  }

  function broadcast(room, msg, except) { for (const p of room.players.values()) if (p !== except) p.conn.send(msg); }

  setInterval(() => {
    for (const list of rooms.values()) for (const room of list) {
      if (!room.players.size) continue;
      const s = [...room.players.values()].filter(p => p.state).map(p => [p.id, ...p.state]);
      broadcast(room, { t: 'snap', s });
    }
  }, TICK_MS).unref();

  function handleUpgrade(req, socket, url) {
    const info = tokens.get(url.searchParams.get('token') || '');
    const g = info && games.get(info.gameId);
    if (!info || info.expires < Date.now() || !g || g.mode !== 'hangout') { socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n'); return socket.destroy(); }
    const conn = accept(req, socket);
    if (!conn) return;
    const room = roomFor(info.gameId, info.userId);
    const me = { id: nextPlayer++, userId: info.userId, name: info.name, avatar: info.avatar, conn, state: null, chat: [], lastState: 0 };
    room.players.set(me.id, me);
    conn.send({ t: 'welcome', id: me.id, room: room.id, players: [...room.players.values()].map(p => ({ id: p.id, name: p.name, avatar: p.avatar })) });
    broadcast(room, { t: 'join', player: { id: me.id, name: me.name, avatar: me.avatar } }, me);
    broadcast(room, { t: 'sys', m: `${me.name} joined the game.` }, me);

    conn.on('message', text => {
      let m; try { m = JSON.parse(text); } catch { return; }
      if (!m || typeof m !== 'object') return;
      if (m.t === 'state') {
        const now = Date.now();
        if (now - me.lastState < 40) return; // at most 25 updates a second
        me.lastState = now;
        const p = m.p;
        if (!Array.isArray(p) || p.length !== 3 || !p.every(v => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) < 5000)) return;
        const f = Number(m.f) || 0;
        const a = ANIMS.has(m.a) ? m.a : 'idle', e = EMOTES.has(m.e) ? m.e : '';
        me.state = [Math.round(p[0] * 100) / 100, Math.round(p[1] * 100) / 100, Math.round(p[2] * 100) / 100, Math.round(f * 100) / 100, a, e];
      } else if (m.t === 'chat') {
        const now = Date.now();
        me.chat = me.chat.filter(x => now - x < 8000);
        if (me.chat.length >= 4) return conn.send({ t: 'sys', m: 'You are chatting too fast. Wait a moment.' });
        const clean = filterChat(m.m);
        if (!clean) return;
        me.chat.push(now);
        broadcast(room, { t: 'chat', id: me.id, m: clean });
      }
    });
    conn.on('close', () => {
      room.players.delete(me.id);
      broadcast(room, { t: 'leave', id: me.id });
      broadcast(room, { t: 'sys', m: `${me.name} left the game.` });
      if (!room.players.size) { const list = rooms.get(room.gameId); list.splice(list.indexOf(room), 1); }
    });
  }

  function servers(gameId) {
    return (rooms.get(gameId) || []).map(r => ({ id: r.id, max: r.max, players: [...r.players.values()].map(p => p.name) }));
  }
  function playing(gameId) { return (rooms.get(gameId) || []).reduce((n, r) => n + r.players.size, 0); }

  return { issue, handleUpgrade, servers, playing };
}

module.exports = { createRealtime, filterChat };
