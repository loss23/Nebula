#!/usr/bin/env node
// Nebula platform server: website, game packages and the API (accounts, avatar, shop, play tickets,
// rewards, leaderboards). Node 22+ standard library only; data in SQLite (node:sqlite).
//
// Env: PORT (8080), DATA_DIR (./data), PUBLIC_URL (e.g. https://nebula.onrender.com), STARTING_STARDUST (100)
'use strict';
process.removeAllListeners('warning'); // node:sqlite prints an "experimental" warning on every start
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { DatabaseSync } = require('node:sqlite');

const ROOT = path.join(__dirname, '..');
const Physics = require(path.join(ROOT, 'engine/renderer/js/physics.js'));
const Items = require(path.join(ROOT, 'engine/renderer/js/items.js'));
const { createRealtime, filterChat } = require('./realtime.js');

const PORT = Number(process.env.PORT) || 8080;
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const SITE = path.join(ROOT, 'website', 'index.html');
const GAMES_DIR = path.join(ROOT, 'engine', 'games');
const START_DUST = Number(process.env.STARTING_STARDUST) || 100;
const SESSION_DAYS = 30;
const TICKET_HOURS = 6;
const DAILY_REWARDED_CLEARS = 5;

// ---------- games (validated at startup) ----------
const games = new Map();
for (const id of fs.readdirSync(GAMES_DIR)) {
  const file = path.join(GAMES_DIR, id, 'game.json');
  if (!fs.existsSync(file)) continue;
  const g = JSON.parse(fs.readFileSync(file, 'utf8'));
  const v = Physics.validateGame(g);
  if (!v.ok) { console.warn(`skipping ${id}: ${v.errors.join('; ')}`); continue; }
  games.set(g.id, gameMeta(g, { builtIn: true, hasThumb: fs.existsSync(path.join(GAMES_DIR, id, 'thumb.png')) }));
}
function gameMeta(g, extra) {
  return Object.assign({
    id: g.id, title: g.title, author: g.author, genre: g.genre || 'Obby', blurb: g.blurb || '', mode: g.mode || 'race', goal: g.goal || null,
    difficulty: g.difficulty || 1, version: g.version || 1, minTime: g.minTime || 3, maxPlayers: g.maxPlayers || (g.mode === 'hangout' ? 16 : 1),
    coins: g.parts.filter(p => p.type === 'coin').length, checkpoints: g.parts.filter(p => p.type === 'checkpoint').length,
    parts: g.parts.length, doubleJump: !!(g.physics && g.physics.doubleJump), lowGravity: !!(g.physics && g.physics.gravity < 30),
    accent: g.theme && g.theme.accent, fog: g.theme && g.theme.fog,
  }, extra);
}

const realtime = createRealtime({ games });

// ---------- database ----------
fs.mkdirSync(DATA_DIR, { recursive: true });
const db = new DatabaseSync(path.join(DATA_DIR, 'nebula.db'));
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE, pw TEXT NOT NULL,
    created INTEGER NOT NULL, stardust INTEGER NOT NULL DEFAULT 0, avatar TEXT NOT NULL DEFAULT '{}');
  CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS owned (user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, item_id TEXT NOT NULL, bought INTEGER NOT NULL, PRIMARY KEY (user_id, item_id));
  CREATE TABLE IF NOT EXISTS tickets (token TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, game_id TEXT NOT NULL,
    created INTEGER NOT NULL, started INTEGER, used INTEGER);
  CREATE TABLE IF NOT EXISTS results (user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, game_id TEXT NOT NULL,
    best REAL, clears INTEGER NOT NULL DEFAULT 0, last INTEGER, PRIMARY KEY (user_id, game_id));
  CREATE TABLE IF NOT EXISTS rewards (user_id INTEGER NOT NULL, game_id TEXT NOT NULL, day TEXT NOT NULL, n INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (user_id, game_id, day));
  CREATE TABLE IF NOT EXISTS plays (game_id TEXT PRIMARY KEY, n INTEGER NOT NULL DEFAULT 0);
  CREATE INDEX IF NOT EXISTS results_board ON results (game_id, best);
  CREATE TABLE IF NOT EXISTS user_games (id TEXT PRIMARY KEY, owner INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    json TEXT NOT NULL, thumb BLOB, version INTEGER NOT NULL DEFAULT 1, created INTEGER NOT NULL, updated INTEGER NOT NULL);
`);
const q = sql => db.prepare(sql);
const SQL = {
  userByName: q('SELECT * FROM users WHERE name = ?'),
  userById: q('SELECT * FROM users WHERE id = ?'),
  addUser: q('INSERT INTO users (name, pw, created, stardust, avatar) VALUES (?, ?, ?, ?, ?)'),
  addSession: q('INSERT INTO sessions (token, user_id, expires) VALUES (?, ?, ?)'),
  session: q('SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ? AND s.expires > ?'),
  dropSession: q('DELETE FROM sessions WHERE token = ?'),
  pruneSessions: q('DELETE FROM sessions WHERE expires < ?'),
  owned: q('SELECT item_id FROM owned WHERE user_id = ?'),
  own: q('INSERT OR IGNORE INTO owned (user_id, item_id, bought) VALUES (?, ?, ?)'),
  spend: q('UPDATE users SET stardust = stardust - ? WHERE id = ? AND stardust >= ?'),
  earn: q('UPDATE users SET stardust = stardust + ? WHERE id = ?'),
  setAvatar: q('UPDATE users SET avatar = ? WHERE id = ?'),
  addTicket: q('INSERT INTO tickets (token, user_id, game_id, created) VALUES (?, ?, ?, ?)'),
  ticket: q('SELECT * FROM tickets WHERE token = ?'),
  startTicket: q('UPDATE tickets SET started = ? WHERE token = ? AND started IS NULL'),
  useTicket: q('UPDATE tickets SET used = ? WHERE token = ? AND used IS NULL'),
  pruneTickets: q('DELETE FROM tickets WHERE created < ?'),
  result: q('SELECT * FROM results WHERE user_id = ? AND game_id = ?'),
  upsertResult: q(`INSERT INTO results (user_id, game_id, best, clears, last) VALUES (?, ?, ?, 1, ?)
    ON CONFLICT (user_id, game_id) DO UPDATE SET best = MIN(best, excluded.best), clears = clears + 1, last = excluded.last`),
  rewardsToday: q('SELECT n FROM rewards WHERE user_id = ? AND game_id = ? AND day = ?'),
  bumpRewards: q(`INSERT INTO rewards (user_id, game_id, day, n) VALUES (?, ?, ?, 1) ON CONFLICT (user_id, game_id, day) DO UPDATE SET n = n + 1`),
  board: q(`SELECT u.name, r.best, r.clears FROM results r JOIN users u ON u.id = r.user_id WHERE r.game_id = ? ORDER BY r.best ASC, r.last ASC LIMIT 10`),
  rank: q('SELECT COUNT(*) + 1 AS rank FROM results WHERE game_id = ? AND best < ?'),
  bumpPlays: q('INSERT INTO plays (game_id, n) VALUES (?, 1) ON CONFLICT (game_id) DO UPDATE SET n = n + 1'),
  plays: q('SELECT game_id, n FROM plays'),
  clears: q('SELECT game_id, SUM(clears) AS n, COUNT(*) AS players FROM results GROUP BY game_id'),
};
const UG = {
  all: q('SELECT g.id, g.json, g.version, g.thumb IS NOT NULL AS hasThumb, u.name AS author FROM user_games g JOIN users u ON u.id = g.owner'),
  get: q('SELECT * FROM user_games WHERE id = ?'),
  mine: q('SELECT id, version, updated, json FROM user_games WHERE owner = ? ORDER BY updated DESC'),
  count: q('SELECT COUNT(*) AS n FROM user_games WHERE owner = ?'),
  insert: q('INSERT INTO user_games (id, owner, json, thumb, version, created, updated) VALUES (?, ?, ?, ?, 1, ?, ?)'),
  update: q('UPDATE user_games SET json = ?, thumb = COALESCE(?, thumb), version = version + 1, updated = ? WHERE id = ? AND owner = ?'),
  remove: q('DELETE FROM user_games WHERE id = ? AND owner = ?'),
  thumb: q('SELECT thumb FROM user_games WHERE id = ?'),
  json: q('SELECT json FROM user_games WHERE id = ?'),
};
for (const r of UG.all.all()) {
  try { const g = JSON.parse(r.json); g.version = r.version; games.set(r.id, gameMeta(g, { builtIn: false, ugc: true, author: r.author, hasThumb: !!r.hasThumb })); }
  catch { console.warn('skipping broken user game', r.id); }
}

function tx(fn) {
  db.exec('BEGIN IMMEDIATE');
  try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
}

// ---------- helpers ----------
const now = () => Date.now();
const sha = s => crypto.createHash('sha256').update(s).digest('hex');
const token = () => crypto.randomBytes(32).toString('base64url');
const NAME = /^[A-Za-z0-9_]{3,20}$/;
const RESERVED = /^(admin|administrator|mod|moderator|nebula|system|support|staff|guest)$/i;

function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const key = crypto.scryptSync(pw, salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$${salt.toString('base64')}$${key.toString('base64')}`;
}
function checkPassword(pw, stored) {
  const [, salt, key] = String(stored).split('$');
  if (!salt || !key) return false;
  const want = Buffer.from(key, 'base64');
  const got = crypto.scryptSync(pw, Buffer.from(salt, 'base64'), want.length, { N: 16384, r: 8, p: 1 });
  return crypto.timingSafeEqual(want, got);
}
const DUMMY_HASH = hashPassword(crypto.randomBytes(12).toString('hex')); // equal work for unknown names

class ApiError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const fail = (status, msg) => { throw new ApiError(status, msg); };

// in-memory rate limiter: key -> timestamps within the window
const hits = new Map();
function limit(key, max, windowMs) {
  const t = now(), list = (hits.get(key) || []).filter(x => t - x < windowMs);
  if (list.length >= max) fail(429, 'Too many tries. Wait a minute and try again.');
  list.push(t); hits.set(key, list);
}
setInterval(() => {
  const t = now();
  for (const [k, v] of hits) if (!v.some(x => t - x < 15 * 60 * 1000)) hits.delete(k);
  SQL.pruneSessions.run(t);
  SQL.pruneTickets.run(t - 7 * 24 * 3600 * 1000);
}, 10 * 60 * 1000).unref();

function me(user) {
  if (!user) return null;
  const owned = SQL.owned.all(user.id).map(r => r.item_id);
  return { name: user.name, stardust: user.stardust, avatar: Items.sanitizeAvatar(JSON.parse(user.avatar || '{}'), owned), owned };
}

function publicOrigin(req) {
  if (process.env.PUBLIC_URL) return new URL(process.env.PUBLIC_URL).origin;
  const proto = (req.headers['x-forwarded-proto'] || '').split(',')[0].trim() || (req.socket.encrypted ? 'https' : 'http');
  return `${proto}://${req.headers.host}`;
}
const isHttps = req => publicOrigin(req).startsWith('https:');

function cookies(req) {
  const out = {};
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('='); if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}
function setSessionCookie(res, req, value, maxAge) {
  const flags = [`nb_session=${value}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${maxAge}`];
  if (isHttps(req)) flags.push('Secure');
  res.setHeader('Set-Cookie', flags.join('; '));
}
function currentUser(req) {
  const t = cookies(req).nb_session;
  if (!t || t.length > 100) return null;
  return SQL.session.get(sha(t), now()) || null;
}
function startSession(res, req, user) {
  const t = token();
  SQL.addSession.run(sha(t), user.id, now() + SESSION_DAYS * 864e5);
  setSessionCookie(res, req, t, SESSION_DAYS * 86400);
}

function readJson(req, limit) {
  return new Promise((resolve, reject) => {
    if (!/^application\/json\b/i.test(req.headers['content-type'] || '')) return reject(new ApiError(415, 'Send JSON.'));
    let size = 0; const chunks = [];
    req.on('data', c => { size += c.length; if (size > (limit || 16 * 1024)) { reject(new ApiError(413, 'Too big.')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); } catch { reject(new ApiError(400, 'Bad JSON.')); } });
    req.on('error', reject);
  });
}

// Cookie-authenticated writes must come from our own pages (CSRF defence on top of SameSite=Lax).
function sameOrigin(req) {
  const o = req.headers.origin;
  if (!o) return true; // non-browser clients; the JSON content-type requirement still blocks simple form posts
  return o === publicOrigin(req);
}

// ---------- API ----------
const routes = {
  'GET /api/health': () => ({ ok: true, games: games.size }),

  'GET /api/me': ({ user }) => ({ user: me(user) }),

  'POST /api/signup': async ({ req, res, body, ip }) => {
    limit('signup:' + ip, 5, 60 * 60 * 1000);
    const name = String(body.name || '').trim(), pw = String(body.password || '');
    if (!NAME.test(name)) fail(400, 'Usernames are 3 to 20 letters, numbers or underscores.');
    if (RESERVED.test(name)) fail(400, 'That username is reserved.');
    if (pw.length < 8 || pw.length > 200) fail(400, 'Passwords need at least 8 characters.');
    if (pw.toLowerCase().includes(name.toLowerCase())) fail(400, 'Your password should not contain your username.');
    if (SQL.userByName.get(name)) fail(409, 'That username is taken.');
    const user = tx(() => {
      const r = SQL.addUser.run(name, hashPassword(pw), now(), START_DUST, JSON.stringify(Items.DEFAULT_AVATAR));
      return SQL.userById.get(r.lastInsertRowid);
    });
    startSession(res, req, user);
    return { user: me(user) };
  },

  'POST /api/login': async ({ req, res, body, ip }) => {
    const name = String(body.name || '').trim(), pw = String(body.password || '');
    limit('login:' + ip, 10, 60 * 1000);
    limit('login-name:' + name.toLowerCase(), 10, 15 * 60 * 1000);
    const user = NAME.test(name) ? SQL.userByName.get(name) : null;
    const good = checkPassword(pw, user ? user.pw : DUMMY_HASH) && !!user;
    if (!good) fail(401, 'Wrong username or password.');
    startSession(res, req, user);
    return { user: me(user) };
  },

  'POST /api/logout': ({ req, res }) => {
    const t = cookies(req).nb_session;
    if (t) SQL.dropSession.run(sha(t));
    setSessionCookie(res, req, '', 0);
    return { user: null };
  },

  'GET /api/items': () => ({ items: Items.ITEMS.map(({ id, kind, name, price, boxes, colors }) => ({ id, kind, name, price, boxes, colors })), palette: Items.PALETTE }),

  'POST /api/shop/buy': ({ user, body }) => {
    if (!user) fail(401, 'Log in to buy items.');
    const item = Items.byId[String(body.itemId)];
    if (!item) fail(404, 'No such item.');
    tx(() => {
      if (SQL.owned.all(user.id).some(r => r.item_id === item.id)) fail(409, 'You already own this.');
      if (item.price > 0 && SQL.spend.run(item.price, user.id, item.price).changes !== 1) fail(402, 'Not enough Stardust.');
      SQL.own.run(user.id, item.id, now());
    });
    return { user: me(SQL.userById.get(user.id)) };
  },

  'PUT /api/avatar': ({ user, body }) => {
    if (!user) fail(401, 'Log in to change your character.');
    const owned = SQL.owned.all(user.id).map(r => r.item_id);
    const clean = Items.sanitizeAvatar(body.avatar, owned);
    SQL.setAvatar.run(JSON.stringify(clean), user.id);
    return { user: me(SQL.userById.get(user.id)) };
  },

  'GET /api/games': () => {
    const plays = Object.fromEntries(SQL.plays.all().map(r => [r.game_id, r.n]));
    const clears = Object.fromEntries(SQL.clears.all().map(r => [r.game_id, r]));
    return { games: [...games.values()].map(g => ({ ...g, plays: plays[g.id] || 0, clears: clears[g.id] ? clears[g.id].n : 0, players: clears[g.id] ? clears[g.id].players : 0, playing: realtime.playing(g.id) })) };
  },

  'GET /api/leaderboard': ({ url }) => {
    const g = games.get(url.searchParams.get('game'));
    if (!g) fail(404, 'No such game.');
    return { game: g.id, mode: g.mode, rows: SQL.board.all(g.id).map((r, i) => ({ rank: i + 1, name: r.name, best: r.best, clears: r.clears })) };
  },

  // ---------- Nebula Studio: publish your own games ----------
  'GET /api/studio/mine': ({ user }) => {
    if (!user) fail(401, 'Log in to see your games.');
    return { games: UG.mine.all(user.id).map(r => { const g = JSON.parse(r.json); return { id: r.id, title: g.title, mode: g.mode, version: r.version, updated: r.updated, game: g }; }) };
  },

  'POST /api/studio/publish': ({ user, body }) => {
    if (!user) fail(401, 'Log in to publish games.');
    limit('publish:' + user.id, 12, 60 * 60 * 1000);
    const g = body.game;
    if (!g || typeof g !== 'object' || Array.isArray(g)) fail(400, 'Send a game.');
    const title = String(g.title || '').replace(/\s+/g, ' ').trim().slice(0, 40);
    if (title.length < 3) fail(400, 'Give your game a title (at least 3 characters).');
    if (filterChat(title) !== title) fail(400, 'That title is not allowed. Try another one.');
    const blurb = filterChat(String(g.blurb || '').slice(0, 300));
    const GENRES = ['Obby', 'Tower', 'Adventure', 'Survival', 'Puzzle Obby', 'Hangout', 'Racing', 'Other'];
    let id = String(body.id || '');
    const existing = id ? UG.get.get(id) : null;
    if (id && (!existing || existing.owner !== user.id)) fail(403, 'You can only update your own games.');
    if (!existing) {
      if (UG.count.get(user.id).n >= 20) fail(429, 'You can publish up to 20 games. Unpublish one first.');
      const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 28) || 'game';
      do { id = `${slug}-${crypto.randomBytes(3).toString('hex')}`; } while (games.has(id) || UG.get.get(id));
    }
    const clean = {
      id, title, author: user.name, genre: GENRES.includes(g.genre) ? g.genre : 'Other', blurb,
      difficulty: Math.min(3, Math.max(1, Math.round(Number(g.difficulty) || 1))),
      mode: g.mode, goal: g.goal, maxPlayers: g.mode === 'hangout' ? Math.min(16, Math.max(2, Math.round(Number(g.maxPlayers) || 16))) : undefined,
      spawn: g.spawn, cameraYaw: Number(g.cameraYaw) || 0, theme: g.theme, music: g.music, physics: g.physics, parts: g.parts,
      minTime: 1,
    };
    if (Array.isArray(clean.parts) && clean.parts.length > 3000) fail(400, 'Games can have up to 3000 parts.');
    const v = Physics.validateGame(clean);
    if (!v.ok) fail(422, 'Your game has problems: ' + v.errors.slice(0, 4).join('; '));
    let thumb = null;
    if (body.thumb) {
      const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(String(body.thumb));
      thumb = m ? Buffer.from(m[1], 'base64') : null;
      if (!thumb || thumb.length > 600 * 1024 || !thumb.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) fail(400, 'The thumbnail must be a PNG under 600 KB.');
    }
    const json = JSON.stringify(clean), t = now();
    if (existing) UG.update.run(json, thumb, t, id, user.id); else UG.insert.run(id, user.id, json, thumb, t, t);
    const row = UG.get.get(id);
    clean.version = row.version;
    games.set(id, gameMeta(clean, { builtIn: false, ugc: true, author: user.name, hasThumb: row.thumb != null }));
    return { id, version: row.version, url: '#game-' + id };
  },

  'POST /api/studio/unpublish': ({ user, body }) => {
    if (!user) fail(401, 'Log in first.');
    const id = String(body.id || '');
    if (UG.remove.run(id, user.id).changes !== 1) fail(404, 'That is not one of your games.');
    games.delete(id);
    return { ok: true };
  },

  'GET /api/servers': ({ url }) => {
    const g = games.get(url.searchParams.get('game'));
    if (!g) fail(404, 'No such game.');
    return { game: g.id, servers: realtime.servers(g.id) };
  },

  // Website -> app hand-off: a one-time ticket inside the nebula:// link.
  'POST /api/play/ticket': ({ req, user, body }) => {
    if (!user) fail(401, 'Log in to play online.');
    limit('ticket:' + user.id, 30, 60 * 1000);
    const g = games.get(String(body.gameId));
    if (!g) fail(404, 'No such game.');
    const t = token();
    SQL.addTicket.run(sha(t), user.id, g.id, now());
    SQL.bumpPlays.run(g.id);
    const host = publicOrigin(req);
    return { ticket: t, url: `nebula://play/${g.id}?t=${encodeURIComponent(t)}&h=${encodeURIComponent(host)}` };
  },
};

// Called by Nebula Player (no cookies; the ticket is the credential), so these allow any origin.
const playRoutes = {
  'POST /api/play/session': ({ body }) => {
    const t = String(body.ticket || '');
    const row = t.length < 200 ? SQL.ticket.get(sha(t)) : null;
    if (!row || row.used || now() - row.created > TICKET_HOURS * 3600e3) fail(401, 'This play link has expired. Press Play on the website again.');
    if (row.game_id !== String(body.gameId)) fail(400, 'This ticket is for another game.');
    if (row.started) fail(409, 'This play link was already used. Press Play on the website again.');
    SQL.startTicket.run(now(), sha(t));
    const user = SQL.userById.get(row.user_id);
    const m = me(user), g = games.get(row.game_id);
    const out = { user: { name: m.name, stardust: m.stardust }, avatar: m.avatar, gameVersion: g.version };
    if (g.mode === 'hangout') out.playToken = realtime.issue(user, m.avatar, g.id); // for the realtime connection
    return out;
  },

  'POST /api/play/result': ({ body }) => {
    const t = String(body.ticket || '');
    const row = t.length < 200 ? SQL.ticket.get(sha(t)) : null;
    if (!row || !row.started) fail(401, 'Unknown ticket.');
    if (row.used) fail(409, 'This result was already saved.');
    const g = games.get(row.game_id);
    if (!g || g.id !== String(body.gameId)) fail(400, 'Wrong game.');
    const time = Number(body.time), deaths = Math.max(0, Math.floor(Number(body.deaths) || 0)), coins = Math.floor(Number(body.coins) || 0);
    const elapsed = (now() - row.started) / 1000;
    // the client is trusted only within what is physically believable
    if (!Number.isFinite(time) || time < g.minTime) fail(422, 'That time is faster than the course allows.');
    if (time > elapsed + 5) fail(422, 'That time is longer than the session.');
    if (coins < 0 || coins > g.coins || (g.mode === 'collect' && coins < g.goal)) fail(422, 'Coin count does not add up.');
    const user = SQL.userById.get(row.user_id);
    const day = new Date().toISOString().slice(0, 10);
    return tx(() => {
      if (SQL.useTicket.run(now(), sha(t)).changes !== 1) fail(409, 'This result was already saved.');
      const before = SQL.result.get(user.id, g.id);
      const done = (SQL.rewardsToday.get(user.id, g.id, day) || { n: 0 }).n;
      let earned = 0;
      if (done < DAILY_REWARDED_CLEARS && g.builtIn) { // community games give leaderboard spots, not Stardust
        earned = 20 + Math.max(0, 30 - deaths * 3) + (before ? 0 : 100) + Math.min(coins, 20) * 2;
        SQL.earn.run(earned, user.id);
        SQL.bumpRewards.run(user.id, g.id, day);
      }
      SQL.upsertResult.run(user.id, g.id, time, now());
      const best = SQL.result.get(user.id, g.id).best;
      const rank = SQL.rank.get(g.id, best).rank;
      return { earned, balance: SQL.userById.get(user.id).stardust, best, rank, firstClear: !before };
    });
  },
};

// ---------- static ----------
const SITE_CSP = "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'";
function sendFile(res, file, type, cache) {
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404, { 'content-type': 'text/plain' }); return res.end('Not found'); }
    res.writeHead(200, { 'content-type': type, 'content-length': st.size, 'cache-control': cache });
    fs.createReadStream(file).pipe(res);
  });
}

// ---------- server ----------
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  const key = `${req.method} ${url.pathname}`;

  try {
    if (url.pathname.startsWith('/api/')) {
      res.setHeader('Cache-Control', 'no-store');
      const isPlay = key in playRoutes || (req.method === 'OPTIONS' && url.pathname.startsWith('/api/play/') && url.pathname !== '/api/play/ticket');
      if (isPlay) {
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Access-Control-Allow-Headers', 'content-type');
        res.setHeader('Access-Control-Allow-Methods', 'POST');
        if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
      }
      const handler = routes[key] || playRoutes[key];
      if (!handler) fail(404, 'Not found.');
      const ctx = { req, res, url, ip, body: {}, user: null };
      if (req.method !== 'GET') {
        if (!(key in playRoutes)) {
          if (!sameOrigin(req)) fail(403, 'Cross-site request blocked.');
        } else limit('play:' + ip, 60, 60 * 1000);
        ctx.body = await readJson(req, key === 'POST /api/studio/publish' ? 1.5 * 1024 * 1024 : 16 * 1024);
        if (!ctx.body || typeof ctx.body !== 'object' || Array.isArray(ctx.body)) fail(400, 'Bad request.');
      }
      if (!(key in playRoutes)) ctx.user = currentUser(req);
      const out = await handler(ctx);
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
      return res.end(JSON.stringify(out));
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); return res.end(); }
    if (url.pathname === '/healthz') { res.writeHead(200, { 'content-type': 'text/plain' }); return res.end('ok'); }
    const m = url.pathname.match(/^\/games\/([a-z0-9-]{1,48})\/(game\.json|thumb\.png)$/);
    if (m && games.has(m[1]) && !games.get(m[1]).builtIn) {
      res.setHeader('Access-Control-Allow-Origin', '*');
      const id = m[1];
      if (m[2] === 'game.json') {
        const row = UG.json.get(id), g = JSON.parse(row.json); g.version = games.get(id).version;
        res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-cache' }); return res.end(JSON.stringify(g));
      }
      const row = UG.thumb.get(id);
      if (!row || !row.thumb) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'public, max-age=60' }); return res.end(row.thumb);
    }
    if (m && games.has(m[1])) {
      res.setHeader('Access-Control-Allow-Origin', '*');
      return sendFile(res, path.join(GAMES_DIR, m[1], m[2]), m[2].endsWith('.png') ? 'image/png' : 'application/json', 'public, max-age=300');
    }
    if (url.pathname === '/' || url.pathname === '/index.html') {
      res.setHeader('Content-Security-Policy', SITE_CSP);
      res.setHeader('X-Frame-Options', 'DENY');
      return sendFile(res, SITE, 'text/html; charset=utf-8', 'no-cache');
    }
    res.writeHead(404, { 'content-type': 'text/plain' }); res.end('Not found');
  } catch (err) {
    const status = err instanceof ApiError ? err.status : 500;
    if (status === 500) console.error(err);
    if (!res.headersSent) res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ error: status === 500 ? 'Something went wrong.' : err.message }));
  }
});

server.on('upgrade', (req, socket) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/ws') return realtime.handleUpgrade(req, socket, url);
  socket.destroy();
});

server.listen(PORT, () => console.log(`Nebula platform on :${PORT} with ${games.size} games (data in ${DATA_DIR})`));
const stop = () => { server.close(); db.close(); process.exit(0); };
process.on('SIGTERM', stop); process.on('SIGINT', stop);
