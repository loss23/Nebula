#!/usr/bin/env node
// Checks the new mechanics and the three new games with the real physics:
// buttons/tags, lasers, doors, teleporters, boost jumps, updrafts, coins, collect and survive modes.
const path = require('path');
const P = require('../engine/renderer/js/physics.js');
const load = id => require(path.join(__dirname, '..', 'engine', 'games', id, 'game.json'));
const DT = 1 / 120;
let fails = 0;
const ok = (cond, msg) => { console.log((cond ? '  ok   ' : '  FAIL ') + msg); if (!cond) fails++; };

const clone = o => JSON.parse(JSON.stringify(o));
const top = p => p.pos[1] + p.size[1] / 2;
function place(world, part, dx = 0, dz = 0) {
  const pl = world.player;
  pl.pos = [part.pos[0] + dx, top(part), part.pos[2] + dz]; pl.vel = [0, 0, 0];
  pl.grounded = true; pl.ground = part;
}
// run a controller until done() or timeout; returns true if done() became true
function run(world, ctl, done, secs = 6) {
  for (let t = 0; t < secs; t += DT) {
    const ev = P.step(world, DT, ctl(world, t));
    if (done(world, ev)) return true;
  }
  return false;
}
const toward = (w, x, z) => { const p = w.player.pos; const dx = x - p[0], dz = z - p[2], l = Math.hypot(dx, dz) || 1; return l < 0.3 ? { x: 0, z: 0 } : { x: dx / l, z: dz / l }; };
// run toward a point, jump when leaving the ground (or at the given trigger), hold jump
function jumpTo(w, target, opts = {}) {
  let jumped = false;
  return run(w, (w2) => {
    const pl = w2.player, d = toward(w2, target.pos[0], target.pos[2]);
    let jump = false;
    // jump when running off an edge, or when close to a target that is higher than us
    const gx = Math.max(0, Math.abs(target.pos[0] - pl.pos[0]) - target.size[0] / 2), gz = Math.max(0, Math.abs(target.pos[2] - pl.pos[2]) - target.size[2] / 2);
    const nearHigher = pl.grounded && top(target) - pl.pos[1] > 0.4 && Math.hypot(gx, gz) < 1.6;
    if (!jumped && (!pl.grounded || nearHigher || (opts.jumpNow && opts.jumpNow(w2)))) { jump = true; jumped = true; }
    return { x: d.x, z: d.z, jump, jumpHeld: true };
  }, (w2) => w2.player.ground === target, opts.secs || 5);
}

// ---------------- Switchworks ----------------
console.log('switchworks');
{
  const g = load('switchworks'), w = P.makeWorld(g), parts = w.parts;
  const bridge = parts.find(p => p.tag === 'bridge');
  const laser = parts.find(p => p.tag === 'laser');
  const door = parts.find(p => p.tag === 'door');
  const buttons = parts.filter(p => p.type === 'button');
  ok(!bridge.active && laser.active && door.active, 'bridge starts hidden, laser and door start on');
  // step onto the first button
  const p1 = parts[1];
  place(w, p1, -2, 0);
  ok(run(w, (w2) => ({ ...toward(w2, buttons[0].pos[0], buttons[0].pos[2]), jump: false, jumpHeld: false }), (w2, ev) => ev.includes('button'), 3), 'walking onto button 1 presses it');
  ok(bridge.active, 'button 1 shows the bridge');
  ok(jumpTo(w, bridge), 'can cross onto the bridge');
  // laser: walking into it kills
  const p2 = parts.find(p => p.pos[2] < bridge.pos[2] && p.size[2] === 18);
  place(w, p2, 0, 6);
  const d0 = w.deaths;
  run(w, (w2) => ({ ...toward(w2, 0, p2.pos[2] - 8), jump: false, jumpHeld: false }), (w2) => w2.deaths > d0, 3);
  ok(w.deaths > d0, 'the laser wall kills');
  // side ledge with button 2
  const ledge = parts.find(p => p.color === '#29366f' && p.pos[0] === 7.5);
  place(w, p2, 0, 3);
  ok(jumpTo(w, ledge) || run(w, (w2) => ({ ...toward(w2, ledge.pos[0], ledge.pos[2]), jump: false, jumpHeld: false }), (w2) => w2.player.ground === buttons[1], 2) || w.player.ground === buttons[1], 'can reach the side ledge');
  run(w, (w2) => ({ ...toward(w2, buttons[1].pos[0], buttons[1].pos[2]), jump: false, jumpHeld: false }), (w2, ev) => ev.includes('button'), 3);
  ok(!laser.active, 'button 2 switches the laser off');
  place(w, p2, 0, 6);
  ok(run(w, (w2) => ({ ...toward(w2, 0, p2.pos[2] - 8), jump: false, jumpHeld: false }), (w2) => w2.player.pos[2] < p2.pos[2] - 6, 3) && w.deaths === d0 + 1, 'the corridor is safe with the laser off');
  // teleporter -> balcony -> button 3 opens the door
  const tp = parts.find(p => p.type === 'teleport');
  const p3 = parts.find(p => Math.abs(p.pos[2] - (tp.pos[2] - 3)) < 0.01 && p.size[2] === 14);
  place(w, p3, 0, 5);
  ok(run(w, (w2) => ({ ...toward(w2, tp.pos[0], tp.pos[2]), jump: false, jumpHeld: false }), (w2, ev) => ev.includes('teleport'), 3), 'teleporter fires');
  const balcony = parts.find(p => p.pos[0] === -9 && p.type === 'block');
  ok(run(w, () => ({ x: 0, z: 0, jump: false, jumpHeld: false }), (w2) => w2.player.ground === balcony || w2.player.ground === buttons[2], 2), 'teleporter lands on the balcony');
  run(w, (w2) => ({ ...toward(w2, buttons[2].pos[0], buttons[2].pos[2]), jump: false, jumpHeld: false }), (w2, ev) => ev.includes('button'), 3);
  ok(!door.active, 'button 3 opens the door');
  ok(run(w, (w2) => ({ ...toward(w2, 0, p3.pos[2] - 4), jump: false, jumpHeld: false }), (w2) => w2.player.ground === p3, 4), 'can drop from the balcony back to the path');
  // boost jump over the long gap
  const boost = parts.find(p => p.type === 'boost');
  const p4 = parts.find(p => p.pos[2] === boost.pos[2] && p.type === 'block');
  const landing = parts[parts.indexOf(p4) + 2];
  place(w, p4, 0, 3.5);
  ok(jumpTo(w, landing), 'boost pad carries you over the 10-unit gap');
  // updraft to the finish
  const wz = P.makeWorld(g);
  const zone = wz.parts.find(p => p.type === 'zone');
  const fin = wz.parts.find(p => p.type === 'finish');
  const p5 = wz.parts.find(p => p.type === 'block' && Math.abs(p.pos[2] - (zone.pos[2] + 1)) < 0.01);
  place(wz, p5, 0, 3);
  let jumped = 0;
  const reached = run(wz, (w2) => {
    const pl = w2.player;
    // walk to the middle of the updraft, stop, jump, then steer onto the deck once above it
    const atZone = Math.hypot(pl.pos[0] - zone.pos[0], pl.pos[2] - zone.pos[2]) < 0.35;
    let jump = false;
    if (!jumped && atZone && pl.grounded) { jump = true; jumped = 1; }
    if (!jumped) return { ...toward(w2, zone.pos[0], zone.pos[2]), jump, jumpHeld: true };
    if (pl.pos[1] > top(fin) + 0.5) return { ...toward(w2, fin.pos[0], fin.pos[2]), jump, jumpHeld: true };
    return { x: 0, z: 0, jump, jumpHeld: true };
  }, (w2, ev) => ev.includes('finish'), 8);
  ok(reached, 'the updraft lifts you to the finish deck');
}

// ---------------- Coin Canyon ----------------
console.log('coin-canyon');
{
  const g = load('coin-canyon'), w = P.makeWorld(g), parts = w.parts;
  ok(w.mode === 'collect' && w.goal === 12 && w.coinsTotal === 15, `collect mode, goal 12 of ${w.coinsTotal} coins`);
  const tp = parts.find(p => p.type === 'teleport');
  place(w, parts[0], tp.pos[0], tp.pos[2] + 3 - parts[0].pos[2]);
  ok(run(w, (w2) => ({ ...toward(w2, tp.pos[0], tp.pos[2]), jump: false, jumpHeld: false }), (w2, ev) => ev.includes('teleport'), 3), 'teleporter fires');
  const spire = parts.find(p => p.size[1] === 19);
  ok(run(w, () => ({ x: 0, z: 0, jump: false, jumpHeld: false }), (w2) => w2.player.ground === spire, 2), 'teleporter lands on the spire');
  const before = w.coins;
  run(w, (w2, t) => ({ ...toward(w2, t < 1 ? -2 : 2, t < 1 ? -51 : -53), jump: false, jumpHeld: false }), () => false, 2);
  ok(w.coins - before === 2, 'both spire coins collected');
  // updraft column: one jump reaches the highest coin
  const zone = parts.find(p => p.type === 'zone');
  const w2 = P.makeWorld(g);
  place(w2, w2.parts[0], zone.pos[0] - w2.parts[0].pos[0], zone.pos[2] - w2.parts[0].pos[2]);
  let j = false, peak = 0;
  run(w2, () => { const jump = !j; j = true; return { x: 0, z: 0, jump, jumpHeld: true }; }, (ww) => { peak = Math.max(peak, ww.player.pos[1]); return false; }, 5);
  ok(w2.coins === 3, `one jump in the updraft collects all 3 column coins (peak ${peak.toFixed(1)})`);
  // stairs to the west mesa, boost across to the east mesa
  const stairs = parts.filter(p => p.type === 'block' && p.pos[0] < -10 && p.size[1] < 6 && p.pos[2] > -20);
  const mesaW = parts.find(p => p.color === '#b13e53' && p.pos[0] < 0), mesaE = parts.find(p => p.color === '#b13e53' && p.pos[0] > 0);
  const route = [parts[0], ...stairs, mesaW];
  let climb = true;
  for (let i = 1; i < route.length; i++) {
    const ww = P.makeWorld({ spawn: [0, 0, 0], parts: [clone(g.parts[parts.indexOf(route[i - 1])]), clone(g.parts[parts.indexOf(route[i])])], physics: {} });
    const a = ww.parts[0], b = ww.parts[1];
    const dir = [b.pos[0] - a.pos[0], b.pos[2] - a.pos[2]], l = Math.hypot(...dir);
    const back = i === 1 ? 4 : Math.min(a.size[0], a.size[2]) / 2 - 0.6;
    place(ww, a, (i === 1 ? b.pos[0] - a.pos[0] : 0) - (dir[0] / l) * back, (i === 1 ? b.pos[2] - a.pos[2] : 0) - (dir[1] / l) * back);
    if (!jumpTo(ww, b)) { climb = false; console.log('     stair step failed', i); }
  }
  ok(climb, 'the stairs reach the west mesa');
  const ww = P.makeWorld(g);
  place(ww, ww.parts[parts.indexOf(mesaW)], -3, 0);
  ok(jumpTo(ww, ww.parts[parts.indexOf(mesaE)]), 'boost pad carries you from the west mesa to the east mesa');
  // collecting the goal finishes the game
  const w3 = P.makeWorld(g);
  const coins = w3.parts.filter(p => p.type === 'coin');
  let fin = false;
  for (const c of coins) { place(w3, w3.parts[0]); w3.player.pos = c.pos.slice(); w3.player.pos[1] -= 1; const ev = P.step(w3, DT, { x: 0, z: 0, jump: false, jumpHeld: false }); if (ev.includes('finish')) { fin = true; break; } }
  ok(fin && w3.coins === 12, 'the 12th coin wins the game');
}

// ---------------- Rising Lava ----------------
console.log('rising-lava');
{
  const g = load('rising-lava'), parts = g.parts;
  const lava = parts.find(p => p.type === 'kill');
  const w = P.makeWorld(g);
  ok(w.mode === 'survive' && w.goal === 45, 'survive mode, 45 seconds');
  // standing on the centre island: survives the start, dies when the tide comes in
  place(w, w.parts[0]);
  let diedAt = null;
  run(w, () => ({ x: 0, z: 0, jump: false, jumpHeld: false }), (ww, ev) => { if (ev.includes('death')) { diedAt = ww.time; return true; } return false; }, 20);
  ok(diedAt && diedAt > 4 && diedAt < 12, `low ground floods (died at ${diedAt && diedAt.toFixed(1)} s)`);
  // a safe 4.5 pillar survives the whole cycle
  const w2 = P.makeWorld(g);
  const safe = w2.parts.find(p => p.type === 'block' && Math.abs(top(p) - 4.5) < 0.01);
  place(w2, safe);
  const won = run(w2, () => ({ x: 0, z: 0, jump: false, jumpHeld: false }), (ww, ev) => ev.includes('finish'), 50);
  ok(won && w2.deaths === 0, 'standing on a high pillar for 45 s wins');
  // climbing: each step of a route from the island to a safe pillar is jumpable
  const w3 = P.makeWorld(g);
  w3.parts.find(p => p.type === 'kill').to = null; // freeze the tide for the climb check
  const r1 = w3.parts.find(p => Math.abs(top(p) - 1.5) < 0.01), isl = w3.parts[0];
  place(w3, isl);
  ok(jumpTo(w3, r1), 'island -> first ring');
  const ring2 = w3.parts.filter(p => Math.abs(top(p) - 3) < 0.01);
  const safe3 = w3.parts.filter(p => Math.abs(top(p) - 4.5) < 0.01 && p.type === 'block');
  const dist = (a, b) => Math.hypot(a.pos[0] - b.pos[0], a.pos[2] - b.pos[2]);
  const r2 = ring2.slice().sort((a, b) => dist(a, r1) - dist(b, r1))[0];
  ok(jumpTo(w3, r2), 'first ring -> second ring');
  // every safe pillar must be reachable from its nearest second-ring pillar
  let all = true;
  for (const r3 of safe3) {
    const from = ring2.slice().sort((a, b) => dist(a, r3) - dist(b, r3))[0];
    place(w3, from);
    if (!jumpTo(w3, r3)) { all = false; console.log('     cannot reach safe pillar at', r3.pos.map(v => v.toFixed(1)).join(',')); }
  }
  const r3 = safe3[0]; place(w3, ring2.slice().sort((a, b) => dist(a, r3) - dist(b, r3))[0]);
  ok(all, 'every safe pillar is reachable from the second ring');
  ok(jumpTo(w3, r3), 'second ring -> safe third ring');
}

// ---------------- validation rejects junk ----------------
console.log('validation');
ok(!P.validateGame({ id: 'X!', title: '', spawn: [0], parts: [] }).ok, 'rejects a broken package');
ok(!P.validateGame({ id: 'a', title: 'a', spawn: [0, 0, 0], parts: [{ type: 'nuke', pos: [0, 0, 0], size: [1, 1, 1] }] }).ok, 'rejects unknown part types');
ok(!P.validateGame({ id: 'a', title: 'a', spawn: [0, 0, 0], physics: { gravity: 1e9 }, parts: [{ type: 'finish', pos: [0, 0, 0], size: [1, 1, 1] }] }).ok, 'rejects out-of-range physics');
ok(P.validateGame(load('launchpad')).ok, 'accepts a real game');

process.exit(fails ? 1 : 0);
