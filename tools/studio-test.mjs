// Nebula Studio end to end: start from a template, insert and edit parts in the 3D editor, undo/redo,
// test-play in the browser, publish, find it on the site, then play it in Nebula Player (dev-browser mode).
import { chromium } from '/opt/npm-tools/node_modules/playwright/index.mjs';
import fs from 'fs';
const BASE = process.env.BASE || 'http://127.0.0.1:8080';
const ENGINE = process.env.ENGINE || 'http://127.0.0.1:8765/renderer/index.html';
const OUT = '/tmp/studio'; fs.mkdirSync(OUT, { recursive: true });
let fails = 0;
const ok = (c, m) => { console.log((c ? '  ok   ' : '  FAIL ') + m); if (!c) fails++; };
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', e => errors.push('site: ' + e.message));
page.on('console', m => { if (m.type() === 'error' && !/404/.test(m.text())) errors.push('site: ' + m.text()); });
const name = 'maker' + Math.floor(Math.random() * 1e5);

await page.goto(BASE + '/#signup');
await page.fill('#au-name', name); await page.fill('#au-pw', 'super secret 99');
await page.click('#auth button[type=submit]'); await page.waitForSelector('#stage canvas');

console.log('editor');
await page.goto(BASE + '/#create'); await page.waitForSelector('[data-new="obby"]');
await page.screenshot({ path: `${OUT}/create.png` });
await page.click('[data-new="obby"]');
await page.waitForSelector('#st-canvas');
await page.waitForTimeout(1200);
const parts0 = await page.evaluate(() => S.game.parts.length);
ok(parts0 === 8, `obby template opens with ${parts0} parts`);
await page.fill('#st-title', 'Sky Sprint'); await page.press('#st-title', 'Enter'); await page.locator('#st-canvas').focus();
// insert a block from the palette, then edit it through the properties panel
await page.click('[data-insert="block"]');
ok(await page.evaluate(() => S.game.parts.length === 9 && S.sel === 8), 'Insert adds a block and selects it');
await page.fill('#st-props input[data-k="pos"][data-i="1"]', '3');
await page.dispatchEvent('#st-props input[data-k="pos"][data-i="1"]', 'change');
await page.click('#st-props [data-color2="#c4281c"]');
ok(await page.evaluate(() => S.game.parts[8].pos[1] === 3 && S.game.parts[8].color === '#c4281c'), 'properties panel edits position and colour');
// drag the selected part with the Move tool
const before = await page.evaluate(() => S.game.parts[8].pos.slice());
const box = await page.locator('#st-canvas').boundingBox();
// find where the part is on screen by projecting it
const scr = await page.evaluate(() => { const p = S.game.parts[8].pos, vp = S.renderer.lastVP, c = S.canvas.getBoundingClientRect();
  const x = vp[0] * p[0] + vp[4] * p[1] + vp[8] * p[2] + vp[12], y = vp[1] * p[0] + vp[5] * p[1] + vp[9] * p[2] + vp[13], w = vp[3] * p[0] + vp[7] * p[1] + vp[11] * p[2] + vp[15];
  return [c.left + (x / w * 0.5 + 0.5) * c.width, c.top + (1 - (y / w * 0.5 + 0.5)) * c.height]; });
await page.mouse.move(scr[0], scr[1]); await page.mouse.down(); await page.mouse.move(scr[0] + 120, scr[1] + 10, { steps: 8 }); await page.mouse.up();
const after = await page.evaluate(() => S.game.parts[8].pos.slice());
ok(Math.hypot(after[0] - before[0], after[2] - before[2]) >= 1 && after[1] === before[1], `drag moves the part (${before.map(v => v.toFixed(1))} -> ${after.map(v => v.toFixed(1))})`);
// a mover with a path, duplicate, delete, undo/redo
await page.click('[data-insert="mover"]');
ok(await page.evaluate(() => { const p = S.game.parts[S.sel]; return p.type === 'mover' && Array.isArray(p.to); }), 'Mover comes with a path');
await page.keyboard.press('Control+d');
const n1 = await page.evaluate(() => S.game.parts.length);
await page.keyboard.press('Delete');
const n2 = await page.evaluate(() => S.game.parts.length);
await page.keyboard.press('Control+z');
const n3 = await page.evaluate(() => S.game.parts.length);
await page.keyboard.press('Control+y');
const n4 = await page.evaluate(() => S.game.parts.length);
ok(n1 === 11 && n2 === 10 && n3 === 11 && n4 === 10, `duplicate, delete, undo, redo (${n1}, ${n2}, ${n3}, ${n4})`);
await page.click('[data-insert="coin"]');
await page.keyboard.press('Escape');
await page.waitForSelector('#st-props [data-g="mode"]');
await page.click('[data-theme="Sunset"]');
await page.waitForTimeout(600);
await page.screenshot({ path: `${OUT}/editor.png` });
// autosaved draft survives a reload
await page.reload(); await page.waitForSelector('#st-canvas'); await page.waitForTimeout(400);
ok(await page.evaluate(() => S.game.parts.length === 11 && S.game.title === 'Sky Sprint'), 'draft autosaves and reopens');

console.log('test play');
await page.click('[data-st="test"]');
await page.waitForSelector('#st-test:not([hidden])');
await page.locator('#st-canvas').focus();
await page.keyboard.down('KeyW'); await page.waitForTimeout(1500); await page.keyboard.up('KeyW');
const tp = await page.evaluate(() => ({ t: S.test.world.time, z: S.test.world.player.pos[2] }));
ok(tp.t > 0.3 && tp.z < -1, `test play runs the real physics in the browser (walked to z=${tp.z.toFixed(1)})`);
await page.screenshot({ path: `${OUT}/testplay.png` });
await page.keyboard.press('Escape');
ok(await page.isHidden('#st-test'), 'Esc stops the test');

console.log('publish');
await page.click('[data-st="publish"]');
await page.waitForSelector('text=Published!', { timeout: 20000 });
const pubId = await page.evaluate(() => S.publishedId);
ok(/^sky-sprint-[0-9a-f]{6}$/.test(pubId), 'published as ' + pubId);
await page.screenshot({ path: `${OUT}/published.png` });
const listed = await page.evaluate(id => fetch('/api/games').then(r => r.json()).then(d => d.games.find(g => g.id === id)), pubId);
ok(listed && listed.ugc && listed.author === name && listed.hasThumb, 'it is in the catalog with a thumbnail and the author');
const thumb = await page.evaluate(id => fetch(`/games/${id}/thumb.png`).then(r => r.headers.get('content-type')), pubId);
ok(thumb === 'image/png', 'thumbnail served as PNG');
// republish bumps the version
await page.click('button[data-close]'); // Keep building
await page.click('[data-insert="block"]');
await page.click('[data-st="publish"]'); await page.waitForSelector('text=version 2', { timeout: 20000 });
ok(true, 'publishing again updates it to version 2');
await page.click('button[data-close]');
await page.goto(`${BASE}/#game-${pubId}`); await page.reload(); await page.waitForSelector('.btn.play');
ok((await page.textContent('#view')).includes('Community'), 'game page marks it as a community game');
await page.screenshot({ path: `${OUT}/gamepage.png` });
await page.goto(BASE + '/#create'); await page.waitForSelector('[data-unpub]');
ok((await page.locator('[data-unpub]').count()) === 1, 'Create page lists it under Published');

console.log('play it in Nebula Player');
await page.goto(`${BASE}/#game-${pubId}`); await page.reload(); await page.waitForSelector('[data-play]');
await page.route('nebula://**', r => r.abort());
const resp = page.waitForResponse(r => r.url().includes('/api/play/ticket'));
await page.click('[data-play]');
const t = await (await resp).json();
const u = new URL(t.url.replace('nebula://', 'http://x/'));
const app = await ctx.newPage(); app.on('pageerror', e => errors.push('app: ' + e.message));
await app.goto(`${ENGINE}?test=1&play=${pubId}&t=${encodeURIComponent(u.searchParams.get('t'))}&h=${encodeURIComponent(u.searchParams.get('h'))}`);
await app.waitForFunction(() => window.NBTest && NBTest.session && NBTest.session.world, null, { timeout: 30000 });
const ag = await app.evaluate(() => ({ title: NBTest.session.game.title, parts: NBTest.session.game.parts.length, version: NBTest.session.game.version, online: NBTest.session.start.online }));
ok(ag.title === 'Sky Sprint' && ag.parts === 12 && ag.version === 2 && ag.online, `the player downloads v${ag.version} with ${ag.parts} parts and signs in`);
await app.waitForFunction(() => NBTest.session.world.time > 2, null, { timeout: 60000 });
await app.evaluate(() => { const w = NBTest.session.world, f = w.parts.find(p => p.type === 'finish'); w.player.pos = [f.pos[0], f.pos[1] + f.size[1] / 2 + 0.5, f.pos[2]]; w.player.freeze = 0; });
await app.waitForSelector('#finish:not([hidden])', { timeout: 8000 });
await app.waitForFunction(() => /^\+\d+$/.test(document.querySelector('#finish-dust').textContent), null, { timeout: 8000 }).catch(() => {});
ok((await app.textContent('#finish-dust')) === '+0' && /Rank #1/.test(await app.textContent('#finish-note')), 'clearing it ranks on the leaderboard and pays no Stardust (community game)');
await app.screenshot({ path: `${OUT}/app.png` });

console.log('cleanup');
await page.goto(BASE + '/#create'); await page.waitForSelector('[data-unpub]');
await page.click('[data-unpub]'); await page.click('[data-unpubyes]'); await page.waitForTimeout(800);
const gone = await page.evaluate(id => fetch('/api/games').then(r => r.json()).then(d => !d.games.some(g => g.id === id)), pubId);
ok(gone, 'Unpublish removes it');

console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'no page errors');
await browser.close();
process.exit(fails || errors.length ? 1 : 0);
