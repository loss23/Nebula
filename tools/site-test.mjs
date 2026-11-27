// End-to-end: two players sign up on the website, dress up, press Play on Nebula Plaza, meet in the
// same server, see each other, chat (filtered) and emote; then one plays a race and gets paid.
// Needs the platform server (BASE) and the renderer served over http (ENGINE) for the dev-browser player.
import { chromium } from '/opt/npm-tools/node_modules/playwright/index.mjs';
import fs from 'fs';
const BASE = process.env.BASE || 'http://127.0.0.1:8080';
const ENGINE = process.env.ENGINE || 'http://127.0.0.1:8765/renderer/index.html';
const OUT = '/tmp/site'; fs.mkdirSync(OUT, { recursive: true });
let fails = 0;
const ok = (c, m) => { console.log((c ? '  ok   ' : '  FAIL ') + m); if (!c) fails++; };
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const errors = [];
const watch = (p, tag) => { p.on('pageerror', e => errors.push(tag + ': ' + e.message)); p.on('console', m => { if (m.type() === 'error' && !/404/.test(m.text())) errors.push(tag + ': ' + m.text()); }); };

async function account(tag, colour, hat) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  const page = await ctx.newPage(); watch(page, tag);
  const name = tag + Math.floor(Math.random() * 1e5);
  await page.goto(BASE + '/#signup');
  await page.waitForSelector('#au-name');
  await page.fill('#au-name', name); await page.fill('#au-pw', 'super secret 99');
  await page.click('#auth button[type=submit]');
  await page.waitForSelector('#stage canvas');
  if (hat) {
    await page.goto(BASE + '/#catalog'); await page.waitForSelector(`[data-buy="${hat}"]`);
    await page.click(`[data-buy="${hat}"]`); await page.click('#buynow'); await page.waitForSelector('.badge');
    await page.goto(BASE + '/#avatar'); await page.waitForSelector('[data-avtab]');
    await page.click(`[data-wear="hat"][data-id="${hat}"]`);
  } else { await page.goto(BASE + '/#avatar'); await page.waitForSelector('[data-avtab]'); }
  await page.click('[data-avtab="body"]'); await page.click('[data-limb="torso"]'); await page.click(`[data-color="${colour}"]`);
  await page.click('#save'); await page.waitForSelector('#savemsg:text("Saved!")');
  return { ctx, page, name };
}

async function pressPlay(acc, gameId) {
  const { page } = acc;
  await page.goto(`${BASE}/#game-${gameId}`); await page.reload();
  await page.waitForSelector('[data-play]');
  await page.route('nebula://**', r => r.abort());
  const resp = page.waitForResponse(r => r.url().includes('/api/play/ticket'));
  await page.click('[data-play]');
  const t = await (await resp).json();
  const u = new URL(t.url.replace('nebula://', 'http://x/'));
  const app = await acc.ctx.newPage(); watch(app, 'app-' + acc.name);
  await app.goto(`${ENGINE}?test=1&play=${gameId}&t=${encodeURIComponent(u.searchParams.get('t'))}&h=${encodeURIComponent(u.searchParams.get('h'))}`);
  await app.waitForFunction(() => window.NBTest && NBTest.session && NBTest.session.world, null, { timeout: 30000 });
  return { link: t.url, app };
}

console.log('website');
const A = await account('ana', '#c4281c', 'hat-cap');
const B = await account('ben', '#4b974b', null);
ok((await A.page.textContent('#acct')).includes('50'), 'A bought a cap (100 -> 50 Stardust)');
await A.page.screenshot({ path: `${OUT}/avatar.png` });
await A.page.goto(BASE + '/#home'); await A.page.waitForSelector('.gc'); await A.page.waitForTimeout(300);
await A.page.screenshot({ path: `${OUT}/home-user.png` });
await A.page.goto(BASE + '/#catalog'); await A.page.waitForSelector('.it'); await A.page.screenshot({ path: `${OUT}/catalog.png` });
// logged-out Play asks you to log in
const guest = await browser.newPage({ viewport: { width: 1280, height: 860 } }); watch(guest, 'guest');
await guest.goto(BASE + '/'); await guest.waitForSelector('.land'); await guest.screenshot({ path: `${OUT}/landing.png` });
await guest.goto(BASE + '/#game-plaza'); await guest.waitForSelector('[data-play]'); await guest.click('[data-play]');
ok(await guest.isVisible('text=Log in to play'), 'logged-out Play asks you to log in');

console.log('hangout: two players in Nebula Plaza');
const a = await pressPlay(A, 'plaza');
ok(/^nebula:\/\/play\/plaza\?t=.+&h=/.test(a.link), 'Play makes a nebula:// link with a ticket');
const b = await pressPlay(B, 'plaza');
await a.app.waitForFunction(() => NBTest.session.net && NBTest.session.net.players.size === 1, null, { timeout: 15000 }).catch(() => {});
await b.app.waitForFunction(() => NBTest.session.net && NBTest.session.net.players.size === 1, null, { timeout: 15000 }).catch(() => {});
const seen = await Promise.all([a.app, b.app].map(p => p.evaluate(() => { const n = NBTest.session.net; return { room: n.room, others: [...n.players.values()].map(o => o.name), hat: [...n.players.values()].map(o => o.avatar.hat) }; })));
ok(seen[0].room === seen[1].room && seen[0].others[0] === B.name && seen[1].others[0] === A.name, `both players share server #${seen[0].room} and see each other`);
ok(seen[1].hat[0] === 'hat-cap', 'B sees the cap A bought on the website');
// B walks; A should see B move
const before = await a.app.evaluate(() => [...NBTest.session.net.players.values()][0].pos);
const bStart = await b.app.evaluate(() => NBTest.session.world.player.pos.slice());
await b.app.bringToFront();
await b.app.evaluate(() => { const i = NBTest.input; i.active = true; i.z = -1; i.x = 0.4; }); // away from the fountain
await b.app.waitForFunction(s0 => { const p = NBTest.session.world.player.pos; return Math.hypot(p[0] - s0[0], p[2] - s0[2]) > 4; }, bStart, { timeout: 30000 }).catch(() => {});
await b.app.evaluate(() => { NBTest.input.active = false; });
const bEnd = await b.app.evaluate(() => NBTest.session.world.player.pos.slice());
await a.app.bringToFront();
await a.app.waitForFunction(b0 => { const o = [...NBTest.session.net.players.values()][0]; return o && o.pos && Math.hypot(o.pos[0] - b0[0], o.pos[2] - b0[2]) > 2; }, before, { timeout: 15000 }).catch(() => {});
const after = await a.app.evaluate(() => [...NBTest.session.net.players.values()][0].pos);
console.log('     B moved', Math.hypot(bEnd[0] - bStart[0], bEnd[2] - bStart[2]).toFixed(1), 'A saw', before && after ? Math.hypot(after[0] - before[0], after[2] - before[2]).toFixed(1) : 'n/a');
ok(before && after && Math.hypot(after[0] - before[0], after[2] - before[2]) > 2, 'A sees B walk across the plaza');
// chat with the filter, and an emote
await a.app.evaluate(() => NBTest.sendChat('hi ben! what the fuck lol, call me 555-123-4567'));
await b.app.waitForFunction(() => document.querySelector('.h-log').textContent.includes('hi ben'), null, { timeout: 5000 }).catch(() => {});
const log = await b.app.textContent('.h-log');
ok(log.includes('hi ben!') && !/fuck|555/.test(log) && log.includes('####'), 'chat arrives with swearing and phone numbers masked');
ok(await b.app.evaluate(() => [...document.querySelectorAll('.h-bubble')].some(x => !x.hidden && x.textContent.includes('hi ben'))), 'chat bubble shows over A for B');
await a.app.evaluate(() => NBTest.sendChat('/e dance'));
await b.app.waitForFunction(() => [...NBTest.session.net.players.values()][0].emote === 'dance', null, { timeout: 4000 }).catch(() => {});
ok(await b.app.evaluate(() => [...NBTest.session.net.players.values()][0].emote === 'dance'), 'B sees A dance');
// frame a nice shot from B's view
await b.app.evaluate(() => { const s = NBTest.session, o = [...s.net.players.values()][0]; s.cam.yaw = Math.atan2(s.world.player.pos[0] - o.pos[0], s.world.player.pos[2] - o.pos[2]) + 0.5; s.cam.dist = 9; s.cam.pitch = 0.3; s.hintT = 0; });
await a.app.evaluate(() => NBTest.sendChat('come dance with me!'));
await b.app.waitForTimeout(900);
await b.app.screenshot({ path: `${OUT}/plaza-two-players.png` });
// servers tab + live counts on the website
await A.page.goto(BASE + '/#game-plaza'); await A.page.reload(); await A.page.waitForSelector('[data-tab="servers"]');
await A.page.click('[data-tab="servers"]'); await A.page.waitForSelector('.srv');
const srv = await A.page.textContent('.srv');
ok(srv.includes('2 of 16') && srv.includes(A.name) && srv.includes(B.name), 'Servers tab lists the live server with both players');
await A.page.screenshot({ path: `${OUT}/game-servers.png` });
const live = await A.page.evaluate(() => fetch('/api/games').then(r => r.json()).then(d => d.games.find(g => g.id === 'plaza').playing));
ok(live === 2, 'live player count is 2');
await b.app.close();
await a.app.waitForFunction(() => NBTest.session.net.players.size === 0, null, { timeout: 5000 }).catch(() => {});
ok(await a.app.evaluate(() => NBTest.session.net.players.size === 0 && document.querySelector('.h-log').textContent.includes('left the game')), 'A sees B leave');
await a.app.close();

console.log('race: result + reward');
const r = await pressPlay(A, 'launchpad');
await r.app.waitForFunction(() => NBTest.session.world.time > 9, null, { timeout: 90000 });
await r.app.evaluate(() => { const w = NBTest.session.world, f = w.parts.find(p => p.type === 'finish'); w.player.pos = [f.pos[0], f.pos[1] + f.size[1] / 2 + 0.5, f.pos[2]]; w.player.freeze = 0; });
await r.app.waitForSelector('#finish:not([hidden])', { timeout: 8000 });
await r.app.waitForFunction(() => /^\+\d{2,}$/.test(document.querySelector('#finish-dust').textContent), null, { timeout: 8000 }).catch(() => {});
ok(/^\+\d{2,}$/.test(await r.app.textContent('#finish-dust')), 'clearing a race pays Stardust: ' + await r.app.textContent('#finish-dust'));
await r.app.screenshot({ path: `${OUT}/finish.png` });
await A.page.goto(BASE + '/#game-launchpad'); await A.page.reload(); await A.page.click('[data-tab="board"]'); await A.page.waitForSelector('table.lb');
ok((await A.page.textContent('table.lb')).includes(A.name), 'leaderboard shows the run');

const phone = await browser.newPage({ viewport: { width: 390, height: 844 } }); watch(phone, 'phone');
await phone.goto(BASE + '/#games'); await phone.waitForSelector('.gc');
ok(await phone.evaluate(() => document.documentElement.scrollWidth <= 390), 'no sideways scroll on a phone');
await phone.screenshot({ path: `${OUT}/phone.png` });

console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'no page errors');
await browser.close();
process.exit(fails || errors.length ? 1 : 0);
