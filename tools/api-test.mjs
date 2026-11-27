// API test: run against a fresh server (BASE=http://127.0.0.1:8080). Covers accounts, shop, avatar,
// tickets, results, anti-cheat checks, leaderboards, CSRF and rate limits.
const BASE = process.env.BASE || 'http://127.0.0.1:8080';
let fails = 0;
const ok = (c, m) => { console.log((c ? '  ok   ' : '  FAIL ') + m); if (!c) fails++; };

function client() {
  let cookie = '';
  return async (method, path, body, extra = {}) => {
    const headers = { origin: BASE, ...(extra.headers || {}) };
    if (body !== undefined) headers['content-type'] = 'application/json';
    if (cookie) headers.cookie = cookie;
    const r = await fetch(BASE + path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
    const sc = r.headers.get('set-cookie');
    if (sc) cookie = sc.split(';')[0].endsWith('=') ? '' : sc.split(';')[0];
    let data = null; try { data = await r.json(); } catch { /* not json */ }
    return { status: r.status, data, headers: r.headers };
  };
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
const name = 'tester' + Math.floor(Math.random() * 1e6);

const a = client();
console.log('accounts');
ok((await a('GET', '/api/me')).data.user === null, 'logged out by default');
ok((await a('POST', '/api/signup', { name: 'x', password: 'password123' })).status === 400, 'rejects a short username');
ok((await a('POST', '/api/signup', { name, password: 'short' })).status === 400, 'rejects a short password');
ok((await a('POST', '/api/signup', { name: 'admin', password: 'password123' })).status === 400, 'rejects reserved names');
let r = await a('POST', '/api/signup', { name, password: 'correct horse battery' });
ok(r.status === 200 && r.data.user.name === name && r.data.user.stardust === 100, 'signs up with 100 Stardust');
ok(/HttpOnly/.test(r.headers.get('set-cookie')) && /SameSite=Lax/.test(r.headers.get('set-cookie')), 'session cookie is HttpOnly + SameSite');
ok((await a('POST', '/api/signup', { name: name.toUpperCase(), password: 'another pass 1' })).status === 409, 'usernames are unique regardless of case');
ok((await a('GET', '/api/me')).data.user.name === name, 'stays logged in');
await a('POST', '/api/logout', {});
ok((await a('GET', '/api/me')).data.user === null, 'logs out');
ok((await a('POST', '/api/login', { name, password: 'wrong password' })).status === 401, 'wrong password refused');
ok((await a('POST', '/api/login', { name, password: 'correct horse battery' })).status === 200, 'logs back in');

console.log('csrf');
ok((await a('POST', '/api/shop/buy', { itemId: 'hat-cap' }, { headers: { origin: 'https://evil.example' } })).status === 403, 'cross-site POST blocked');
const raw = await fetch(BASE + '/api/logout', { method: 'POST', headers: { origin: BASE, 'content-type': 'text/plain' }, body: '{}' });
ok(raw.status === 415, 'non-JSON body refused');

console.log('shop + avatar');
r = await a('GET', '/api/items');
ok(r.data.items.length >= 15 && r.data.palette.length === 24, 'catalog lists items and palette');
r = await a('POST', '/api/shop/buy', { itemId: 'hat-cap' });
ok(r.status === 200 && r.data.user.stardust === 50 && r.data.user.owned.includes('hat-cap'), 'buys the cap for 50');
ok((await a('POST', '/api/shop/buy', { itemId: 'hat-cap' })).status === 409, 'cannot buy twice');
ok((await a('POST', '/api/shop/buy', { itemId: 'hat-crown' })).status === 402, 'cannot afford the crown');
ok((await a('POST', '/api/shop/buy', { itemId: 'hat-nope' })).status === 404, 'unknown item refused');
r = await a('PUT', '/api/avatar', { avatar: { skin: '#c4281c', shirt: '#4b974b', pants: '#1b2a35', hat: 'hat-cap', face: 'face-smile', trail: 'trail-rainbow' } });
ok(r.data.user.avatar.hat === 'hat-cap' && r.data.user.avatar.skin === '#c4281c', 'saves owned hat and colours');
ok(r.data.user.avatar.trail === null, 'ignores items you do not own');
r = await a('PUT', '/api/avatar', { avatar: { skin: '<script>', shirt: 'red' } });
ok(r.data.user.avatar.skin === '#f5cd30', 'rejects junk colours');

console.log('play');
ok((await client()('POST', '/api/play/ticket', { gameId: 'launchpad' })).status === 401, 'guests cannot get a ticket');
r = await a('POST', '/api/play/ticket', { gameId: 'launchpad' });
ok(r.status === 200 && r.data.url.startsWith('nebula://play/launchpad?t='), 'ticket link for the app');
const ticket = r.data.ticket;
const app = client(); // the desktop app: no cookies
r = await app('POST', '/api/play/session', { ticket, gameId: 'launchpad' }, { headers: { origin: 'null' } });
ok(r.status === 200 && r.data.user.name === name && r.data.avatar.face === 'face-smile', 'app signs in with the ticket and gets the avatar');
ok(r.headers.get('access-control-allow-origin') === '*', 'play endpoints allow the app origin');
ok((await app('POST', '/api/play/session', { ticket, gameId: 'launchpad' })).status === 409, 'ticket cannot start twice');
ok((await app('POST', '/api/play/result', { ticket, gameId: 'launchpad', time: 1, deaths: 0, coins: 0 })).status === 422, 'impossibly fast time rejected');
ok((await app('POST', '/api/play/result', { ticket, gameId: 'launchpad', time: 500, deaths: 0, coins: 0 })).status === 422, 'time longer than the session rejected');
// wait so a believable time fits inside the session
await sleep(9000);
r = await app('POST', '/api/play/result', { ticket, gameId: 'launchpad', time: 8.5, deaths: 2, coins: 0 });
ok(r.status === 200 && r.data.earned === 20 + 24 + 100 && r.data.balance === 50 + 144 && r.data.rank === 1, `first clear pays ${r.data && r.data.earned} and ranks #1`);
ok((await app('POST', '/api/play/result', { ticket, gameId: 'launchpad', time: 8.5, deaths: 0, coins: 0 })).status === 409, 'a ticket pays out once');
r = await a('GET', '/api/leaderboard?game=launchpad');
ok(r.data.rows.length >= 1 && r.data.rows[0].name === name, 'leaderboard shows the run');
r = await a('GET', '/api/games');
const lp = r.data.games.find(g => g.id === 'launchpad');
ok(lp.plays >= 1 && lp.clears >= 1 && r.data.games.length === 7, 'game list carries plays and clears');
// collect game needs the coins
r = await a('POST', '/api/play/ticket', { gameId: 'coin-canyon' });
await app('POST', '/api/play/session', { ticket: r.data.ticket, gameId: 'coin-canyon' });
await sleep(10500);
ok((await app('POST', '/api/play/result', { ticket: r.data.ticket, gameId: 'coin-canyon', time: 10, deaths: 0, coins: 3 })).status === 422, 'collect mode needs the coin goal');

console.log('static');
ok((await fetch(BASE + '/games/launchpad/game.json')).status === 200, 'serves game packages');
ok((await fetch(BASE + '/games/../server/server.js')).status === 404, 'no path traversal');
const home = await fetch(BASE + '/');
ok(home.status === 200 && /frame-ancestors 'none'/.test(home.headers.get('content-security-policy')), 'site served with CSP');

console.log('rate limit');
let limited = false;
for (let i = 0; i < 12; i++) { const x = await client()('POST', '/api/login', { name: 'nobody_here', password: 'whatever123' }); if (x.status === 429) { limited = true; break; } }
ok(limited, 'login attempts are rate limited');

process.exit(fails ? 1 : 0);
