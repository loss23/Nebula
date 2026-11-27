// Nebula Player — Electron main process.
// Owns the window, the nebula:// protocol (so the website's Play button can launch a game),
// installed game packages, and every network call to a Nebula platform server.
const { app, BrowserWindow, ipcMain, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const Physics = require('./renderer/js/physics.js');

const PROTOCOL = 'nebula';
const BUNDLED_GAMES = path.join(__dirname, 'games');
const USER_GAMES = () => path.join(app.getPath('userData'), 'games'); // games downloaded from a platform
const GAME_ID = /^[a-z0-9-]{1,48}$/;
const TICKET = /^[A-Za-z0-9_-]{20,100}$/;
const MAX_GAME_BYTES = 2 * 1024 * 1024;
const MAX_THUMB_BYTES = 512 * 1024;

// ---- trusted platform hosts ------------------------------------------------
// Only these servers may hand the app a ticket, a game or an avatar. Edit platform.json
// (or set NEBULA_HOSTS="https://a.example,https://b.example") to add your deployment.
function trustedHosts() {
  let list = [];
  try { list = JSON.parse(fs.readFileSync(path.join(__dirname, 'platform.json'), 'utf8')).hosts || []; } catch { /* none */ }
  if (process.env.NEBULA_HOSTS) list = list.concat(process.env.NEBULA_HOSTS.split(','));
  return list.map(normalizeHost).filter(Boolean);
}
function normalizeHost(h) {
  try {
    const u = new URL(String(h).trim());
    const local = u.hostname === 'localhost' || u.hostname === '127.0.0.1';
    if (u.protocol !== 'https:' && !(u.protocol === 'http:' && local)) return null; // plain http only for local dev
    return u.origin;
  } catch { return null; }
}
const isTrusted = h => { const n = normalizeHost(h); return !!n && trustedHosts().includes(n); };

let win = null;
let pendingLaunch = null; // launch request that arrived before the window was ready

// ---- protocol registration -------------------------------------------------
if (process.defaultApp && process.argv.length >= 2) {
  app.setAsDefaultProtocolClient(PROTOCOL, process.execPath, [path.resolve(process.argv[1])]);
} else {
  app.setAsDefaultProtocolClient(PROTOCOL);
}

// nebula://play/<game-id>?t=<ticket>&h=<platform origin>
function parseLaunchUrl(raw) {
  try {
    const u = new URL(raw);
    if (u.protocol !== PROTOCOL + ':') return null;
    const parts = (u.host + u.pathname).split('/').filter(Boolean);
    if (parts[0] !== 'play' || !GAME_ID.test(parts[1] || '')) return null;
    const req = { id: parts[1] };
    const t = u.searchParams.get('t'), h = u.searchParams.get('h');
    if (t && h && TICKET.test(t)) {
      if (isTrusted(h)) { req.ticket = t; req.host = normalizeHost(h); }
      else req.notice = 'This link came from a server Nebula Player does not trust, so you are playing offline.';
    }
    return req;
  } catch { return null; }
}

function findLaunchArg(argv) {
  const hit = argv.find(a => typeof a === 'string' && a.startsWith(PROTOCOL + '://'));
  return hit ? parseLaunchUrl(hit) : null;
}

function requestLaunch(req) {
  if (!req) return;
  if (win && !win.webContents.isLoading()) {
    if (win.isMinimized()) win.restore();
    win.focus();
    win.webContents.send('launch', req);
  } else {
    pendingLaunch = req;
  }
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', (_e, argv) => requestLaunch(findLaunchArg(argv)));
  app.on('open-url', (e, url) => { e.preventDefault(); requestLaunch(parseLaunchUrl(url)); }); // macOS
  pendingLaunch = findLaunchArg(process.argv);
  app.whenReady().then(createWindow);
}

function createWindow() {
  win = new BrowserWindow({
    width: 1280, height: 760, minWidth: 800, minHeight: 500,
    backgroundColor: '#1a1c2c',
    title: 'Nebula Player',
    icon: path.join(__dirname, 'build', 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.webContents.on('did-finish-load', () => {
    if (pendingLaunch) { win.webContents.send('launch', pendingLaunch); pendingLaunch = null; }
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', e => e.preventDefault());
  if (process.argv.includes('--dev')) win.webContents.openDevTools({ mode: 'detach' });
}

app.on('window-all-closed', () => app.quit());

// ---- local game packages ---------------------------------------------------
function gameDirs() {
  const dirs = [BUNDLED_GAMES];
  if (fs.existsSync(USER_GAMES())) dirs.push(USER_GAMES());
  return dirs;
}

function findGame(id) {
  if (!GAME_ID.test(id)) throw new Error('bad game id');
  // downloaded copies win over bundled ones (they are newer)
  for (const dir of gameDirs().slice().reverse()) {
    const file = path.join(dir, id, 'game.json');
    if (fs.existsSync(file)) return { dir: path.join(dir, id), game: JSON.parse(fs.readFileSync(file, 'utf8')) };
  }
  return null;
}

function readGame(id) {
  const hit = findGame(id);
  if (!hit) throw new Error('game not installed: ' + id);
  return hit.game;
}

ipcMain.handle('games:list', () => {
  const ids = new Set();
  for (const dir of gameDirs()) for (const id of fs.readdirSync(dir)) if (GAME_ID.test(id)) ids.add(id);
  const out = [];
  for (const id of ids) {
    try {
      const { dir, game: g } = findGame(id);
      const thumbFile = path.join(dir, 'thumb.png');
      const thumb = fs.existsSync(thumbFile) ? 'data:image/png;base64,' + fs.readFileSync(thumbFile).toString('base64') : null;
      out.push({ id: g.id, title: g.title, author: g.author, blurb: g.blurb, genre: g.genre, mode: g.mode || 'race', theme: g.theme, thumb });
    } catch { /* skip broken package */ }
  }
  return out;
});

ipcMain.handle('games:load', (_e, id) => readGame(String(id)));

// ---- platform ----------------------------------------------------------------
async function fetchCapped(url, opts, cap) {
  const res = await fetch(url, Object.assign({ redirect: 'error', signal: AbortSignal.timeout(15000) }, opts));
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > cap) throw new Error('response too large');
  return { res, buf };
}

async function api(host, route, body) {
  const { res, buf } = await fetchCapped(host + route, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  }, 256 * 1024);
  const data = JSON.parse(buf.toString('utf8') || '{}');
  if (!res.ok) throw new Error(data.error || 'server error ' + res.status);
  return data;
}

// Download (or update) a game package from a trusted platform, validating it before it touches disk.
async function installGame(host, id, version) {
  const local = findGame(id);
  if (local && (local.game.version || 1) >= (version || 1)) return local.game;
  const { res, buf } = await fetchCapped(`${host}/games/${id}/game.json`, {}, MAX_GAME_BYTES);
  if (!res.ok) throw new Error('could not download the game');
  const game = JSON.parse(buf.toString('utf8'));
  const check = Physics.validateGame(game);
  if (!check.ok || game.id !== id) throw new Error('the downloaded game is not valid: ' + check.errors.slice(0, 3).join('; '));
  const dir = path.join(USER_GAMES(), id);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'game.json'), JSON.stringify(game));
  try {
    const t = await fetchCapped(`${host}/games/${id}/thumb.png`, {}, MAX_THUMB_BYTES);
    if (t.res.ok && t.buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) fs.writeFileSync(path.join(dir, 'thumb.png'), t.buf);
  } catch { /* thumbnail is optional */ }
  return game;
}

// Start a game. With a ticket from a trusted host: sign in, fetch the avatar, install/update the game.
ipcMain.handle('platform:start', async (_e, req) => {
  const id = String(req && req.id || '');
  if (!GAME_ID.test(id)) throw new Error('bad game id');
  if (req.ticket && req.host && isTrusted(req.host) && TICKET.test(req.ticket)) {
    try {
      const host = normalizeHost(req.host);
      const s = await api(host, '/api/play/session', { ticket: req.ticket, gameId: id });
      const game = await installGame(host, id, s.gameVersion);
      return { game, online: true, user: s.user, avatar: s.avatar, host, ticket: req.ticket };
    } catch (err) {
      const local = findGame(id);
      if (!local) throw new Error('Could not reach the Nebula server and the game is not installed: ' + err.message);
      return { game: local.game, online: false, notice: 'Playing offline: ' + err.message };
    }
  }
  return { game: readGame(id), online: false, notice: req.notice };
});

ipcMain.handle('platform:result', async (_e, r) => {
  if (!r || !isTrusted(r.host) || !TICKET.test(String(r.ticket))) throw new Error('not signed in');
  return api(normalizeHost(r.host), '/api/play/result', {
    ticket: r.ticket, gameId: String(r.gameId), time: Number(r.time), deaths: Number(r.deaths) | 0, coins: Number(r.coins) | 0,
  });
});
