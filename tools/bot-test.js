#!/usr/bin/env node
// Jump bot: for every pair of consecutive path platforms, runs the real engine physics
// with a simple strategy (run, jump at the edge, steer at the target, double jump at the apex)
// and reports any jump it can't make. Shuttles and bounce launches are skipped.
const fs = require('fs');
const path = require('path');
const P = require('../engine/renderer/js/physics.js');

const GAMES = path.join(__dirname, '..', 'engine', 'games');
const index = JSON.parse(fs.readFileSync(path.join(GAMES, 'index.json'), 'utf8'));
const DT = 1 / 120;
let failures = 0;

function tryJump(game, A, B) {
  const world = P.makeWorld({ spawn: [0, 0, 0], parts: [A, B], physics: game.physics });
  const top = A.pos[1] + A.size[1] / 2;
  let dx = B.pos[0] - A.pos[0], dz = B.pos[2] - A.pos[2];
  const dl = Math.hypot(dx, dz) || 1; dx /= dl; dz /= dl;
  // start at the back of A (run-up), inside its footprint
  const hx = A.size[0] / 2 - 0.6, hz = A.size[2] / 2 - 0.6;
  const k = Math.min(hx / Math.max(1e-6, Math.abs(dx)), hz / Math.max(1e-6, Math.abs(dz)));
  world.player.pos = [A.pos[0] - dx * k, top, A.pos[2] - dz * k];
  world.player.grounded = true; world.player.ground = world.parts[0];
  let jumped = false, doubled = false, held = false;
  for (let t = 0; t < 5; t += DT) {
    const pl = world.player;
    let tx = B.pos[0] - pl.pos[0], tz = B.pos[2] - pl.pos[2];
    const l = Math.hypot(tx, tz) || 1;
    let jump = false;
    if (!jumped && !pl.grounded) { jump = true; jumped = true; held = true; } // coyote jump right off the edge
    if (!jumped && l < 0.8 && pl.grounded) { jump = true; jumped = true; held = true; } // already over the target
    if (jumped && !doubled && game.physics.doubleJump && pl.vel[1] < 0) { jump = true; doubled = true; }
    const ev = P.step(world, DT, { x: tx / l, z: tz / l, jump, jumpHeld: held });
    if (world.player.ground === world.parts[1]) return true;
    if (ev.includes('death') || world.player.pos[1] < top - 25) return false;
  }
  return false;
}

for (const meta of index) {
  const game = JSON.parse(fs.readFileSync(path.join(GAMES, meta.id, 'game.json'), 'utf8'));
  game.physics = game.physics || {};
  // this bot follows the authored part order, which only matches the route in linear race courses
  if ((game.mode || 'race') !== 'race' || game.parts.some(p => ['button', 'teleport', 'zone', 'boost'].includes(p.type))) { console.log(`${game.id}: skipped (non-linear; covered by feature-test.js)`); continue; }
  const SOLIDS = ['block', 'checkpoint', 'finish', 'vanish', 'conveyor', 'bounce', 'mover'];
  // reconstruct the course order: solid parts in authored order, skipping the tower column
  const route = game.parts.filter(p => SOLIDS.includes(p.type) && !(p.size[1] > 15));
  let ok = 0, skipped = 0;
  for (let i = 1; i < route.length; i++) {
    const A = route[i - 1], B = route[i];
    if (A.type === 'mover' || B.type === 'mover' || A.type === 'bounce') { skipped++; continue; }
    const a = Object.assign({}, A, { type: 'block' }), b = Object.assign({}, B, { type: 'block' });
    if (tryJump(game, a, b)) ok++;
    else { failures++; console.log(`  FAIL ${game.id} #${i}: ${A.type}@${A.pos.map(v => v.toFixed(1))} -> ${B.type}@${B.pos.map(v => v.toFixed(1))}`); }
  }
  console.log(`${game.id}: ${ok} jumps ok, ${skipped} skipped (shuttles/bounces)`);
}
process.exit(failures ? 1 : 0);
