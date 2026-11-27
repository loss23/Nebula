// End-to-end website test against a running server: sign up, shop, dress up, play hand-off, then
// drive Nebula Player (renderer in dev-browser mode) with the ticket and report a result back.
import { chromium } from '/opt/npm-tools/node_modules/playwright/index.mjs';
const BASE = process.env.BASE || 'http://127.0.0.1:8080';
const ENGINE = process.env.ENGINE || 'http://127.0.0.1:8765/renderer/index.html';
const OUT = '/tmp/site';
import fs from 'fs'; fs.mkdirSync(OUT, { recursive: true });
let fails = 0;
const ok = (c, m) => { console.log((c ? '  ok   ' : '  FAIL ') + m); if (!c) fails++; };
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
const shot = n => page.screenshot({ path: `${OUT}/${n}.png` });
const name = 'kid' + Math.floor(Math.random() * 1e5);

await page.goto(BASE + '/');
await page.waitForSelector('.gcard');
ok(await page.locator('#demo').isHidden(), 'server mode (no demo banner)');
await shot('home-guest');
await page.click('a.btn.green[href="#signup"]');
await page.fill('#au-name', name); await page.fill('#au-pw', 'super secret 99');
await page.click('#auth button[type=submit]');
await page.waitForSelector('#stage canvas');
await page.waitForTimeout(500);
ok((await page.textContent('#acct')).includes(name), 'signed up and logged in');
await shot('character');
// buy the cap in the catalog
await page.click('#nav a[href="#catalog"]');
await page.waitForSelector('[data-buy="hat-cap"]');
await shot('catalog');
await page.click('[data-buy="hat-cap"]');
await page.click('#buynow');
await page.waitForSelector('.item .owned');
ok((await page.textContent('#acct')).includes('Stardust: 50'), 'bought the cap: 100 -> 50 Stardust');
// wear it, recolour, save
await page.click('#nav a[href="#character"]');
await page.click('[data-wear="hat"][data-id="hat-cap"]');
await page.click('[data-limb="torso"]'); await page.click('[data-color="#c4281c"]');
await page.click('#save');
await page.waitForSelector('#savemsg:text("Saved!")');
const me = await page.evaluate(() => fetch('/api/me').then(r => r.json()));
ok(me.user.avatar.hat === 'hat-cap' && me.user.avatar.shirt === '#c4281c', 'avatar saved on the server');
await page.waitForTimeout(400);
await shot('character-saved');
// games list, filters, search
await page.click('#nav a[href="#games"]');
await page.click('[data-filter="Survival"]');
ok((await page.locator('.gcard').count()) === 1, 'genre filter');
await page.fill('#q', 'tower'); await page.press('#q', 'Enter');
await page.waitForTimeout(200);
ok((await page.locator('.gcard').count()) === 1, 'search');
// game page + play hand-off: capture the nebula:// link instead of leaving the page
await page.goto(BASE + '/#game-launchpad');
await page.waitForSelector('[data-play]');
await page.evaluate(() => { window.__go = null; const d = Object.getOwnPropertyDescriptor(Location.prototype, 'href'); });
const ticketResp = page.waitForResponse(r => r.url().includes('/api/play/ticket'));
await page.route('nebula://**', r => r.abort());
await page.click('[data-play]');
const t = await (await ticketResp).json();
ok(/^nebula:\/\/play\/launchpad\?t=.+&h=/.test(t.url), 'Play asks for a ticket and opens a nebula:// link');
await page.waitForTimeout(300);
await shot('game-play-modal');

// Nebula Player (dev-browser mode) follows the link: signs in, plays, reports
const u = new URL(t.url.replace('nebula://', 'http://x/'));
const app = await ctx.newPage();
app.on('pageerror', e => errors.push('app: ' + e.message));
await app.goto(`${ENGINE}?test=1&play=launchpad&t=${encodeURIComponent(u.searchParams.get('t'))}&h=${encodeURIComponent(u.searchParams.get('h'))}`);
await app.waitForFunction(() => window.NBTest && NBTest.session && NBTest.session.world, null, { timeout: 20000 });
const online = await app.evaluate(() => ({ online: NBTest.session.start.online, player: NBTest.session.player, hat: NBTest.session.avatar.hat, shirt: NBTest.session.avatar.shirt }));
ok(online.online && online.player === name && online.hat === 'hat-cap' && online.shirt === '#c4281c', 'the app signs in with the ticket and wears the saved avatar');
await app.evaluate(() => { const s = NBTest.session; s.hintT = 0; s.cam.yaw = 2.6; s.cam.pitch = 0.25; s.cam.dist = 7; });
await app.waitForTimeout(600);
await app.screenshot({ path: `${OUT}/app-avatar.png` });
await app.waitForFunction(() => NBTest.session.world.time > 9, null, { timeout: 60000 }); // a believable time
await app.evaluate(() => { const w = NBTest.session.world, f = w.parts.find(p => p.type === 'finish'); w.player.pos = [f.pos[0], f.pos[1] + f.size[1] / 2 + 0.5, f.pos[2]]; w.player.freeze = 0; });
await app.waitForSelector('#finish:not([hidden])', { timeout: 5000 });
await app.waitForFunction(() => /^\+\d+$/.test(document.querySelector('#finish-dust').textContent) && document.querySelector('#finish-dust').textContent !== '+0', null, { timeout: 8000 }).catch(() => {});
const dust = await app.textContent('#finish-dust');
ok(/^\+\d{2,}$/.test(dust), `result reported, earned ${dust} Stardust`);
await app.screenshot({ path: `${OUT}/app-finish.png` });

await page.goto(BASE + '/#game-launchpad');
await page.reload();
await page.waitForSelector('table.lb');
ok((await page.textContent('table.lb')).includes(name), 'leaderboard shows the player');
await page.goto(BASE + '/#home');
await page.waitForSelector('#portrait img');
await shot('home-user');
// phone
const phone = await browser.newPage({ viewport: { width: 390, height: 844 } });
await phone.goto(BASE + '/#games'); await phone.waitForSelector('.gcard');
ok(await phone.evaluate(() => document.documentElement.scrollWidth <= 390), 'no sideways scroll on a phone');
await phone.screenshot({ path: `${OUT}/phone.png`, fullPage: true });

console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'no page errors');
await browser.close();
process.exit(fails || errors.length ? 1 : 0);
