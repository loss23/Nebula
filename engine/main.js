// Nebula Player — Electron main process.
// Owns the window, the nebula:// protocol (so the website's Play button can launch a game),
// and read-only access to installed game packages.
const { app, BrowserWindow, ipcMain, shell } = require('electron');
const path = require('path');
const fs = require('fs');

const PROTOCOL = 'nebula';
const BUNDLED_GAMES = path.join(__dirname, 'games');
// Games downloaded from the platform later will live here; bundled games ship with the app.
const USER_GAMES = () => path.join(app.getPath('userData'), 'games');
const GAME_ID = /^[a-z0-9-]{1,48}$/;

let win = null;
let pendingLaunch = null; // game id requested before the window was ready

// ---- protocol registration -------------------------------------------------
if (process.defaultApp && process.argv.length >= 2) {
  // Running via `electron .` in dev: register with the script path so links work.
  app.setAsDefaultProtocolClient(PROTOCOL, process.execPath, [path.resolve(process.argv[1])]);
} else {
  app.setAsDefaultProtocolClient(PROTOCOL);
}

// nebula://play/<game-id>  →  "<game-id>" (or null if the link is malformed)
function parseLaunchUrl(raw) {
  try {
    const u = new URL(raw);
    if (u.protocol !== PROTOCOL + ':') return null;
    const parts = (u.host + u.pathname).split('/').filter(Boolean);
    if (parts[0] !== 'play' || !GAME_ID.test(parts[1] || '')) return null;
    return parts[1];
  } catch { return null; }
}

function findLaunchArg(argv) {
  const hit = argv.find(a => typeof a === 'string' && a.startsWith(PROTOCOL + '://'));
  return hit ? parseLaunchUrl(hit) : null;
}

function requestLaunch(id) {
  if (!id) return;
  if (win && !win.webContents.isLoading()) {
    if (win.isMinimized()) win.restore();
    win.focus();
    win.webContents.send('launch', id);
  } else {
    pendingLaunch = id;
  }
}

// One running copy: a second click on Play forwards the link to the open window.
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
    width: 1280,
    height: 760,
    minWidth: 800,
    minHeight: 500,
    backgroundColor: '#1a1c2c',
    title: 'Nebula Player',
    icon: path.join(__dirname, 'build', 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.webContents.on('did-finish-load', () => {
    if (pendingLaunch) { win.webContents.send('launch', pendingLaunch); pendingLaunch = null; }
  });
  // Links inside the app open in the user's browser, never inside the game window.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', e => e.preventDefault());
  if (process.argv.includes('--dev')) win.webContents.openDevTools({ mode: 'detach' });
}

app.on('window-all-closed', () => app.quit());

// ---- game packages ---------------------------------------------------------
function gameDirs() {
  const dirs = [BUNDLED_GAMES];
  if (fs.existsSync(USER_GAMES())) dirs.push(USER_GAMES());
  return dirs;
}

function readGame(id) {
  if (!GAME_ID.test(id)) throw new Error('bad game id');
  for (const dir of gameDirs()) {
    const file = path.join(dir, id, 'game.json');
    if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, 'utf8'));
  }
  throw new Error('game not installed: ' + id);
}

ipcMain.handle('games:list', () => {
  const out = [];
  for (const dir of gameDirs()) {
    for (const id of fs.readdirSync(dir)) {
      if (!GAME_ID.test(id)) continue;
      try {
        const g = readGame(id);
        const thumbFile = path.join(dir, id, 'thumb.png');
        const thumb = fs.existsSync(thumbFile) ? 'data:image/png;base64,' + fs.readFileSync(thumbFile).toString('base64') : null;
        out.push({ id: g.id, title: g.title, author: g.author, blurb: g.blurb, genre: g.genre, theme: g.theme, thumb });
      } catch { /* skip broken package */ }
    }
  }
  return out;
});

ipcMain.handle('games:load', (_e, id) => readGame(String(id)));
