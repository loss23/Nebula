// Headless playtest: opens the renderer in Chromium, plays each game for a moment with scripted
// input, checks for errors and saves screenshots (also used as thumbnails on the website).
import { chromium } from '/opt/npm-tools/node_modules/playwright/index.mjs';
import fs from 'fs';

const BASE = process.env.BASE || 'http://127.0.0.1:8765/renderer/index.html';
const OUT = process.env.OUT || '/home/claude/nebula/shots';
fs.mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('pageerror', e => errors.push('pageerror: ' + e.message));
page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });

// library screen
await page.goto(BASE + '?test=1');
await page.waitForSelector('#idle:not([hidden])');
await page.screenshot({ path: `${OUT}/idle.png` });

const games = JSON.parse(fs.readFileSync('/home/claude/nebula/engine/games/index.json', 'utf8'));
const report = {};
for (const g of games) {
  await page.goto(`${BASE}?test=1&play=${g.id}`);
  await page.waitForFunction(() => window.NBTest && window.NBTest.session && window.NBTest.session.world, null, { timeout: 15000 });
  await page.waitForTimeout(700);
  // nudge the camera for a nicer framing, then run forward and jump a few times
  await page.evaluate(() => { const s = NBTest.session; s.cam.yaw = 0.55; s.cam.pitch = 0.5; s.hintT = 0; });
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${OUT}/${g.id}-start.png` });
  await page.evaluate(() => { const i = NBTest.input; i.active = true; i.z = 1; i.x = 0; i.jumpHeld = true; });
  for (let k = 0; k < 3; k++) { await page.evaluate(() => { NBTest.input.jump = true; }); await page.waitForTimeout(450); }
  await page.evaluate(() => { NBTest.input.active = false; });
  await page.waitForTimeout(300);
  // jump to a mid-course view for the thumbnail: put the player on the 2nd checkpoint
  await page.evaluate(() => {
    const s = NBTest.session, w = s.world, cp = w.checkpoints[1] || w.checkpoints[0];
    const shots = { // hand-picked views for games without a useful checkpoint
      'coin-canyon': { at: [-14, 6, -21], yaw: 2.4, pitch: 0.3 },
      'rising-lava': { at: [0, 4.5, 16.5], yaw: 0.2, pitch: 0.45, time: 9 },
      'switchworks': { at: [0, 0, -40], yaw: 0.5, pitch: 0.35 },
      'plaza': { at: [6, 0.2, 14], yaw: 0.35, pitch: 0.32 },
    };
    const v = shots[s.game.id];
    w.player.freeze = 0; s.deathAt = null; s.debris = []; s.shield = 0; s.cam.dist = 14;
    if (v) { w.player.pos = v.at.slice(); if (v.time) w.time = v.time; }
    else w.player.pos = [cp.pos[0], cp.pos[1] + cp.size[1] / 2, cp.pos[2]];
    s.cam.target = w.player.pos.slice(); s.cam.target[1] += 1.6; s.cam.yaw = v ? v.yaw : 0.5; s.cam.pitch = v ? v.pitch : 0.38;
  });
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${OUT}/${g.id}-mid.png` });
  // clean thumbnail: no HUD, no banner
  await page.evaluate(() => { NBTest.session.banner.t = 0; document.querySelector('#hud').style.visibility = 'hidden'; });
  await page.waitForTimeout(150);
  await page.screenshot({ path: `${OUT}/${g.id}-thumb.png` });
  await page.evaluate(() => { document.querySelector('#hud').style.visibility = ''; });
  report[g.id] = await page.evaluate(() => {
    const s = NBTest.session, w = s.world;
    return { time: +w.time.toFixed(2), deaths: w.deaths, pos: w.player.pos.map(v => +v.toFixed(2)), canvas: [s.renderer.canvas.width, s.renderer.canvas.height] };
  });
}
// pause menu + finish screen
await page.keyboard.press('Escape');
await page.waitForTimeout(200);
await page.screenshot({ path: `${OUT}/pause.png` });
await page.keyboard.press('Escape');
await page.evaluate(() => {
  const w = NBTest.session.world, f = w.parts.find(p => p.type === 'finish');
  w.player.pos = [f.pos[0], f.pos[1] + f.size[1] / 2 + 1, f.pos[2]];
});
await page.waitForTimeout(1700);
await page.screenshot({ path: `${OUT}/finish.png` });
report.finishShown = await page.evaluate(() => !document.querySelector('#finish').hidden);

console.log(JSON.stringify(report, null, 1));
console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'no page errors');
await browser.close();
