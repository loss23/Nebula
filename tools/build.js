#!/usr/bin/env node
// Builds generated assets for Nebula:
//  - engine/games/<id>/game.json     (the starter games, authored below as code)
//  - engine/games/index.json         (catalog used when the renderer runs in a plain browser)
// Then checks every course is jumpable with that game's physics.
const fs = require('fs');
const path = require('path');
const Physics = require('../engine/renderer/js/physics.js');

const ROOT = path.join(__dirname, '..');
const GAMES = path.join(ROOT, 'engine', 'games');

// ---------- course builder ----------
// Walks a cursor along -Z. Every plat() is a path platform the player must land on, in order.
class Course {
  constructor() { this.parts = []; this.path = []; this.x = 0; this.y = 0; this.z = 0; this.cp = 0; }
  add(p) { this.parts.push(p); return p; }
  plat(len, o = {}) {
    const w = o.w || 6, h = o.h || 1, gap = o.gap || 0, dy = o.dy || 0, dx = o.dx || 0;
    this.x += dx; this.y += dy;
    const zc = this.z - gap - len / 2;
    const p = { type: o.type || 'block', pos: [this.x, this.y - h / 2, zc], size: [w, h, len] };
    if (o.color) p.color = o.color;
    if (p.type === 'checkpoint') p.index = this.cp++;
    if (o.push) p.push = o.push;
    if (o.power) p.power = o.power;
    this.z = zc - len / 2;
    this.add(p);
    this.path.push({ part: p, skip: !!o.skip });
    return p;
  }
  // platform that shuttles along -Z across a void of `travel` units
  shuttle(len, travel, o = {}) {
    const p = this.plat(len, Object.assign({}, o, { type: 'mover' }));
    p.to = [p.pos[0], p.pos[1], p.pos[2] - travel];
    p.period = o.period || 4;
    this.z -= travel;
    this.path[this.path.length - 1].mover = true;
    return p;
  }
  lava(z0, z1, o = {}) { // kill floor between two z values, below the current level
    const top = (o.level != null ? o.level : this.y) - (o.depth || 1.4), w = o.w || 16;
    this.add({ type: 'kill', pos: [o.x != null ? o.x : this.x, top - 0.5, (z0 + z1) / 2], size: [w, 1, Math.abs(z1 - z0)] });
  }
  spinner(atZ, length, o = {}) {
    this.add({ type: 'spinner', pos: [o.x != null ? o.x : this.x, this.y + (o.height || 0.9), atZ], size: [length, 0.7, 0.7], speed: o.speed || 1.8, phase: o.phase || 0 });
  }
  deco(x, y, z, sx, sy, sz, color) { this.add({ type: 'deco', pos: [x, y, z], size: [sx, sy, sz], color }); }
  finish(len, o = {}) { const p = this.plat(len, Object.assign({ w: 10 }, o, { type: 'finish' })); return p; }
}

// ---------- reachability check ----------
function reach(phys) {
  const ph = Object.assign({}, Physics.DEFAULTS, phys || {});
  const up = ph.jumpVelocity / ph.gravity;
  const peak = (ph.jumpVelocity * ph.jumpVelocity) / (2 * ph.gravity);
  const jumps = ph.doubleJump ? 2 : 1;
  return { peak: peak * (jumps === 2 ? 1.75 : 1), run: ph.moveSpeed * (up + Math.sqrt((2 * peak) / (ph.gravity * 1.2))) * (jumps === 2 ? 1.6 : 1) };
}

function check(game, course) {
  const r = reach(game.physics);
  const problems = [];
  for (let i = 1; i < course.path.length; i++) {
    const a = course.path[i - 1], b = course.path[i];
    if (b.skip || a.mover) continue;
    const A = a.part, B = b.part;
    const gx = Math.max(0, Math.abs(B.pos[0] - A.pos[0]) - (A.size[0] + B.size[0]) / 2);
    const gz = Math.max(0, Math.abs(B.pos[2] - A.pos[2]) - (A.size[2] + B.size[2]) / 2);
    const gap = Math.hypot(gx, gz);
    const rise = (B.pos[1] + B.size[1] / 2) - (A.pos[1] + A.size[1] / 2);
    // keep a safety margin: 70% of the best-case jump, less distance when also climbing
    const okRise = rise <= r.peak * 0.7;
    const okGap = gap <= r.run * 0.62 * (rise > 0 ? 1 - (rise / r.peak) * 0.35 : 1);
    if (!okRise || !okGap) problems.push(`${game.id}: step ${i} gap ${gap.toFixed(1)} rise ${rise.toFixed(1)} (max gap ~${(r.run * 0.62).toFixed(1)}, max rise ${(r.peak * 0.7).toFixed(1)})`);
  }
  return problems;
}

// ---------- the games ----------
const games = [];

// 1. LAUNCHPAD OBBY — the classic first obby
{
  const c = new Course();
  c.z = 6; c.plat(12, { w: 12 });
  // stairs
  c.plat(4, { w: 5, gap: 3, dy: 1 }); c.plat(4, { w: 5, gap: 3, dy: 1, dx: 2 }); c.plat(4, { w: 5, gap: 3.5, dy: 1, dx: -3 });
  c.plat(4, { w: 5, gap: 3.5, dx: 2 });
  c.plat(6, { gap: 3, type: 'checkpoint' });
  // lava steps
  const lz0 = c.z;
  for (let i = 0; i < 5; i++) c.plat(2.5, { w: 2.5, gap: 2.6, dx: i % 2 ? 2 : -2 });
  c.plat(6, { gap: 2.6, dx: 0 });
  c.lava(lz0, c.z + 6);
  // shuttles across the void
  c.shuttle(4, 7, { w: 4, gap: 1, period: 4 });
  c.plat(5, { gap: 1 });
  c.shuttle(4, 8, { w: 4, gap: 1, period: 3.4 });
  c.plat(6, { gap: 1, type: 'checkpoint' });
  // spinner floor
  const sz = c.z;
  c.plat(22, { w: 12, gap: 2.5 });
  c.spinner(sz - 2.5 - 6, 11, { speed: 1.7 });
  c.spinner(sz - 2.5 - 16, 11, { speed: -2.1, phase: 0.7 });
  // bounce to the upper deck
  c.plat(4, { w: 4, gap: 3, type: 'bounce', power: 26 });
  c.plat(8, { w: 8, gap: 3, dy: 6.5, type: 'checkpoint', skip: true });
  // vanishing tiles
  for (let i = 0; i < 6; i++) c.plat(3, { w: 3, gap: 2.5, dx: i % 3 === 1 ? 2.5 : i % 3 === 2 ? -2.5 : 0, type: 'vanish' });
  c.plat(5, { gap: 2.5 });
  // conveyor bridge pushes you sideways
  c.plat(18, { w: 4, gap: 0, type: 'conveyor', push: [3.5, 0, 0] });
  c.plat(5, { gap: 0 });
  c.finish(10, { gap: 3 });
  // station decor: pylons along the route
  for (let z = 0; z > c.z; z -= 18) {
    c.deco(-16, -6, z, 2, 24, 2, '#635f62'); c.deco(16, -4, z - 9, 2, 28, 2, '#635f62');
    c.deco(-16, 6.5, z, 3, 1, 3, '#f5cd30'); c.deco(16, 10.5, z - 9, 3, 1, 3, '#f5cd30');
  }
  const g = {
    id: 'launchpad', title: 'Launchpad Obby', author: 'Nebula Team', genre: 'Obby', difficulty: 1,
    blurb: 'The classic first course. Stairs, lava steps, shuttles, spinners and a bounce pad off the station deck.',
    spawn: [0, 0, 0], cameraYaw: 0,
    theme: { sky: '#2f7bd6', fog: '#cfe4f7', block: '#a3a2a5', accent: '#0d69ac', fogNear: 90, fogFar: 300, sun: [0.5, 1, 0.35], clouds: true },
    music: { root: 57, scale: [0, 3, 5, 7, 10], bpm: 132 },
    physics: {},
    parts: c.parts,
  };
  games.push([g, c]);
}

// 2. MOONROCK LEAP — low gravity and a double jump
{
  const c = new Course();
  c.z = 6; c.plat(12, { w: 12 });
  c.plat(5, { w: 5, gap: 6 }); c.plat(5, { w: 5, gap: 7, dy: 2, dx: 3 }); c.plat(5, { w: 5, gap: 7, dy: 2, dx: -4 });
  c.plat(8, { w: 8, gap: 6, type: 'checkpoint' });
  // crater wall climb: tall pillars
  for (let i = 0; i < 5; i++) c.plat(3, { w: 3, h: 12, gap: 5, dy: 2.5, dx: i % 2 ? 3 : -3, color: '#94b0c2' });
  c.plat(8, { w: 8, gap: 5, type: 'checkpoint' });
  // drifting rocks over the void
  c.shuttle(4, 12, { w: 4, gap: 2, period: 5 });
  c.plat(4, { w: 4, gap: 2 });
  c.shuttle(4, 12, { w: 4, gap: 2, period: 4.2 });
  c.plat(6, { gap: 2 });
  // long double-jump gaps
  c.plat(3, { w: 3, gap: 11 }); c.plat(3, { w: 3, gap: 11, dx: 4 }); c.plat(3, { w: 3, gap: 11, dx: -4 });
  c.plat(8, { w: 8, gap: 8, type: 'checkpoint' });
  c.spinner(c.z - 9, 14, { speed: 1.2 });
  c.plat(14, { w: 10, gap: 2 });
  c.finish(10, { gap: 8, dy: 3 });
  // moon decor: boulders and a distant planet
  let s = 3;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 26; i++) {
    const side = i % 2 ? 1 : -1, sz = 2 + rnd() * 5;
    c.deco(side * (18 + rnd() * 20), -14 + rnd() * 8, -rnd() * 220, sz, sz, sz, i % 3 ? '#566c86' : '#94b0c2');
  }
  c.deco(70, 60, -160, 40, 40, 40, '#3b5dc9');
  const g = {
    id: 'moonrock', title: 'Moonrock Leap', author: 'Nebula Team', genre: 'Obby', difficulty: 2,
    blurb: 'Low gravity on a grey moon. Learn the double jump, climb the crater wall and ride the drifting rocks.',
    spawn: [0, 0, 0], cameraYaw: 0,
    theme: { sky: '#070a18', fog: '#252c48', star: '#ffffff', block: '#a3a2a5', accent: '#a4bd47', fogNear: 70, fogFar: 230, sun: [-0.4, 0.8, 0.5], night: true },
    music: { root: 50, scale: [0, 2, 3, 7, 8], bpm: 104 },
    physics: { gravity: 20, jumpVelocity: 12, moveSpeed: 11, doubleJump: true, airAccel: 35 },
    parts: c.parts,
  };
  games.push([g, c]);
}

// 3. NEON TOWER — a spiral climb around a glowing column
{
  const c = new Course();
  const R = 8.5;
  c.add({ type: 'block', pos: [0, -0.5, 13], size: [6, 1, 6] }); // spawn pad, outside the ring
  c.path.push({ part: c.parts[0] });
  c.add({ type: 'block', pos: [0, 0, 0], size: [6, 1, 6], color: '#257179' }); // the column, sized below
  let a = Math.PI / 2, y = 0, cp = 0;
  const spot = (i, o = {}) => {
    a -= o.step || 0.62; y += o.rise != null ? o.rise : 1.45;
    const s = o.size || 3.4;
    const p = { type: o.type || 'block', pos: [Math.cos(a) * R, y - 0.4, Math.sin(a) * R], size: [s, 0.8, s] };
    if (p.type === 'checkpoint') p.index = cp++;
    if (o.power) p.power = o.power;
    c.add(p); c.path.push({ part: p, skip: !!o.skip });
    return p;
  };
  // first ring starts from the base edge
  for (let i = 0; i < 6; i++) spot(i);
  spot(6, { type: 'checkpoint', size: 5 });
  c.add({ type: 'spinner', pos: [0, y + 0.9, 0], size: [2 * R + 6, 0.7, 0.7], speed: 1.1 });
  for (let i = 0; i < 6; i++) spot(i, { type: i % 2 ? 'vanish' : 'block', step: 0.66 });
  spot(0, { type: 'checkpoint', size: 5 });
  for (let i = 0; i < 3; i++) spot(i, { step: 0.7 });
  spot(0, { type: 'bounce', rise: 0.6 });
  spot(0, { type: 'checkpoint', size: 5, rise: 5.5, step: 0.62, skip: true });
  c.add({ type: 'spinner', pos: [0, y + 0.9, 0], size: [2 * R + 6, 0.7, 0.7], speed: -1.3 });
  for (let i = 0; i < 7; i++) spot(i, { type: i === 3 ? 'vanish' : 'block', step: 0.72, size: 3 });
  // finish on the column top
  y += 1.4;
  const top = { type: 'finish', pos: [0, y - 0.5, 0], size: [10, 1, 10] };
  c.add(top);
  c.path.push({ part: top });
  c.parts[1].size[1] = y - 1 + 20; c.parts[1].pos[1] = (y - 1 - 20) / 2; // column: from below to the top deck
  // neon rings
  for (let h = 4; h < y; h += 8) {
    c.deco(0, h, -15, 30, 0.4, 0.4, '#73eff7'); c.deco(0, h, 15, 30, 0.4, 0.4, '#73eff7');
    c.deco(-15, h, 0, 0.4, 0.4, 30, '#b13e53'); c.deco(15, h, 0, 0.4, 0.4, 30, '#b13e53');
  }
  const g = {
    id: 'neon-tower', title: 'Neon Tower', author: 'Nebula Team', genre: 'Tower', difficulty: 3,
    blurb: 'A spiral climb around a glowing column. Sweeping lasers, vanishing steps and one big bounce near the top.',
    spawn: [0, 0, 13], cameraYaw: 0,
    theme: { sky: '#0e0820', fog: '#35194f', star: '#9fe8ff', block: '#0d69ac', accent: '#ff66cc', fogNear: 45, fogFar: 150, sun: [0.3, 1, 0.6], night: true },
    music: { root: 52, scale: [0, 3, 5, 6, 7, 10], bpm: 148 },
    physics: {},
    parts: c.parts,
  };
  games.push([g, c]);
}

// 4. LAVA RUSH — a fast red course full of hazards
{
  const c = new Course();
  c.z = 6; c.plat(10, { w: 10 });
  const z0 = c.z;
  c.plat(14, { w: 3, gap: 0 });
  c.plat(3, { w: 3, gap: 3, dx: 3 }); c.plat(3, { w: 3, gap: 3, dx: -3 }); c.plat(3, { w: 3, gap: 3, dx: 3 });
  c.plat(6, { gap: 3, dx: -3, type: 'checkpoint' });
  c.shuttle(3, 9, { w: 3, gap: 1, period: 3 });
  c.plat(3, { w: 3, gap: 1 });
  c.shuttle(3, 9, { w: 3, gap: 1, period: 2.6 });
  c.plat(6, { gap: 1, type: 'checkpoint' });
  const sz = c.z;
  c.plat(26, { w: 10, gap: 0 });
  c.spinner(sz - 5, 9, { speed: 2.2 }); c.spinner(sz - 13, 9, { speed: -2.4 }); c.spinner(sz - 21, 9, { speed: 2.6, phase: 1 });
  for (let i = 0; i < 5; i++) c.plat(2.5, { w: 2.5, gap: 2.8, dx: i % 2 ? 2.5 : -2.5, type: i % 2 ? 'vanish' : 'block' });
  c.plat(6, { gap: 2.8, type: 'checkpoint' });
  c.plat(4, { w: 4, gap: 2, type: 'bounce', power: 24 });
  c.plat(6, { w: 6, gap: 4, dy: 5, skip: true });
  c.plat(16, { w: 5, gap: 0, type: 'conveyor', push: [-3.5, 0, 0] });
  c.finish(10, { gap: 3 });
  c.lava(z0 + 4, c.z - 6, { w: 60, depth: 3, level: 0 });
  const g = {
    id: 'lava-rush', title: 'Lava Rush', author: 'Nebula Team', genre: 'Obby', difficulty: 3,
    blurb: 'A fast run over a lava sea. Narrow beams, quick shuttles and three spinners in a row.',
    spawn: [0, 0, 0], cameraYaw: 0,
    theme: { sky: '#3a1a40', fog: '#d8573a', star: '#ffd0a0', block: '#635f62', accent: '#f5cd30', fogNear: 45, fogFar: 170, sun: [0.2, 0.7, -0.4], sunColor: '#ffb27a', night: true },
    music: { root: 55, scale: [0, 1, 4, 5, 7, 8, 10], bpm: 160 },
    physics: {},
    parts: c.parts,
  };
  games.push([g, c]);
}

// 5. COIN CANYON — collect mode: explore a sunset canyon for coins
{
  const c = new Course();
  const coin = (x, y, z) => c.add({ type: 'coin', pos: [x, y + 0.9, z], size: [0.9, 0.9, 0.9] });
  c.add({ type: 'block', pos: [0, -0.5, -18], size: [44, 1, 64] }); // canyon floor
  c.path.push({ part: c.parts[0] });
  // floor coins
  coin(-14, 0, 4); coin(15, 0, -2); coin(-6, 0, -30); coin(10, 0, -44); coin(0, 0, -20); coin(-18, 0, -48);
  // stairs up to the west mesa (top y = 6)
  c.add({ type: 'block', pos: [-12, 0.75, -6], size: [4, 1.5, 4] });
  c.add({ type: 'block', pos: [-15, 1.5, -11], size: [4, 3, 4] });
  c.add({ type: 'block', pos: [-12, 2.25, -16], size: [4, 4.5, 4] });
  c.add({ type: 'block', pos: [-14, 3, -24], size: [10, 6, 10], color: '#b13e53' });
  coin(-14, 6, -24);
  // boost pad on the mesa, coin over the gap, east mesa
  c.add({ type: 'boost', pos: [-11, 6.15, -24], size: [3, 0.3, 4] });
  coin(-4, 7.6, -24);
  c.add({ type: 'block', pos: [5, 3, -24], size: [8, 6, 8], color: '#b13e53' });
  coin(5, 6, -24);
  // teleporter on the floor -> spire top (y = 18) with two coins
  c.add({ type: 'teleport', pos: [4, 0.1, -8], size: [2.4, 0.2, 2.4], target: [0, 18.2, -52] });
  c.add({ type: 'block', pos: [0, 8.5, -52], size: [7, 19, 7], color: '#5d275d' });
  coin(-2, 18, -51); coin(2, 18, -53);
  // updraft: a low-gravity column by the north cliff with coins going up
  c.add({ type: 'zone', pos: [16, 9, -40], size: [5, 18, 5], gravity: 0.18 });
  coin(16, 5, -40); coin(16, 10, -40); coin(16, 14.5, -40);
  c.add({ type: 'block', pos: [16, 7.5, -46.5], size: [8, 16, 8], color: '#5d275d' });
  // a shuttle carrying a coin across the floor
  c.add({ type: 'mover', pos: [-14, 1.5, -40], size: [4, 1, 4], to: [-2, 1.5, -40], period: 6 });
  coin(-14, 2, -40);
  // canyon walls for scale
  for (let z = 8; z > -60; z -= 12) {
    c.deco(-26, 6, z, 6, 16 + (z % 24 ? 4 : 0), 12, '#5d275d'); c.deco(26, 5, z - 6, 6, 14 + (z % 24 ? 0 : 6), 12, '#5d275d');
  }
  const g = {
    id: 'coin-canyon', title: 'Coin Canyon', author: 'Nebula Team', genre: 'Adventure', difficulty: 1,
    mode: 'collect', goal: 12,
    blurb: 'Explore a sunset canyon and grab 12 of the 15 coins. Boost pads, a teleporter to a spire and an updraft you can float in.',
    spawn: [0, 0, 8], cameraYaw: 0,
    theme: { sky: '#3b6fc4', fog: '#f4b26b', block: '#da8541', accent: '#f5cd30', fogNear: 70, fogFar: 240, sun: [0.8, 0.45, 0.2], sunColor: '#ffd9a0', clouds: true },
    music: { root: 57, scale: [0, 2, 4, 7, 9], bpm: 120 },
    physics: {},
    parts: c.parts,
  };
  games.push([g, c]);
}

// 6. RISING LAVA — survive mode: the lava tide rises and falls; stay on high ground
{
  const c = new Course();
  c.add({ type: 'block', pos: [0, -0.5, 0], size: [8, 1, 8] }); // centre island, top 0
  c.path.push({ part: c.parts[0] });
  // tide: top goes from -1.5 to 3.5 and back every 24 s
  c.add({ type: 'kill', pos: [0, -4.5, 0], size: [90, 6, 90], to: [0, 0.5, 0], period: 24, color: '#ff004d' });
  // rings of pillars stepping up: tops 1.5 (floods), 3 (floods), 4.5 and 6 (safe)
  const ring = (r, n, top, size, a0, extra) => {
    for (let i = 0; i < n; i++) {
      const a = a0 + (i / n) * Math.PI * 2;
      c.add(Object.assign({ type: 'block', pos: [Math.cos(a) * r, top - 4, Math.sin(a) * r], size: [size, 8, size] }, extra ? extra(i) : {}));
    }
  };
  ring(7.5, 8, 1.5, 3, 0);
  ring(12, 8, 3, 3, Math.PI / 8);
  ring(16.5, 6, 4.5, 3.2, Math.PI / 2, i => (i % 3 === 0 ? {} : i % 2 ? { type: 'vanish', color: '#b13e53' } : {}));
  // the high ground: two summit platforms, each with a catch
  c.add({ type: 'block', pos: [0, 2, -22], size: [5, 8, 5], color: '#29366f' });
  c.add({ type: 'spinner', pos: [0, 6.9, -22], size: [5.5, 0.7, 0.7], speed: 1.5 });
  c.add({ type: 'block', pos: [0, 2, 22], size: [5, 8, 5], color: '#29366f' });
  c.add({ type: 'block', pos: [0, 6.5, 19.9], size: [5, 1, 1.2], to: [0, 6.5, 24.1], period: 3.4, color: '#ef7d57' }); // sweeper bar
  const g = {
    id: 'rising-lava', title: 'Rising Lava', author: 'Nebula Team', genre: 'Survival', difficulty: 2,
    mode: 'survive', goal: 45,
    blurb: 'The lava tide rises every 24 seconds. Climb to safe ground and stay alive for 45 seconds in a row.',
    spawn: [0, 0, 0], cameraYaw: 0,
    theme: { sky: '#160b1a', fog: '#4a1d24', star: '#ff9a7a', block: '#a3a2a5', accent: '#ff8a3c', fogNear: 50, fogFar: 160, sun: [0.3, 1, 0.4], night: true },
    music: { root: 50, scale: [0, 1, 3, 5, 7, 8, 10], bpm: 150 },
    physics: { killY: -10 },
    parts: c.parts,
  };
  games.push([g, c]);
}

// 7. SWITCHWORKS — race with buttons: reveal bridges, cut lasers, open doors
{
  const c = new Course();
  c.z = 6; c.plat(10, { w: 10 });
  const btn = (x, y, z, targets, action) => c.add({ type: 'button', pos: [x, y + 0.15, z], size: [2, 0.3, 2], targets, action });
  // 1) button shows a hidden bridge over the void
  const p1 = c.plat(8, { w: 8, gap: 2 });
  btn(2, 0, p1.pos[2], ['bridge'], 'show');
  const bridge = c.plat(10, { w: 3, gap: 0, skip: true });
  bridge.tag = 'bridge'; bridge.hidden = true; bridge.color = '#73eff7';
  const p2 = c.plat(18, { w: 8, gap: 0, skip: true });
  // 2) a laser wall; the button that cuts it sits on a side ledge
  c.add({ type: 'kill', pos: [0, 3, p2.pos[2] - 4], size: [8, 6, 0.4], tag: 'laser' });
  c.add({ type: 'block', pos: [7.5, 0.5, p2.pos[2] + 3], size: [4, 2, 4], color: '#29366f' });
  btn(7.5, 1.5, p2.pos[2] + 3, ['laser'], 'hide');
  // 3) a door; its button is up on a balcony you reach by teleporter
  const p3 = c.plat(14, { w: 8, gap: 2 });
  c.add({ type: 'block', pos: [0, 3, p3.pos[2] - 6], size: [8, 6, 1], tag: 'door', color: '#ef7d57' });
  c.add({ type: 'teleport', pos: [-2.5, 0.1, p3.pos[2] + 3], size: [2, 0.2, 2], target: [-9, 7.2, p3.pos[2] + 2] });
  c.add({ type: 'block', pos: [-9, 6.5, p3.pos[2] + 2], size: [5, 1, 5], color: '#29366f' });
  btn(-9, 7, p3.pos[2] + 0.5, ['door'], 'hide');
  c.plat(6, { w: 8, gap: 0, type: 'checkpoint', skip: true });
  // 4) boost pad over a long gap
  const p4 = c.plat(8, { w: 6, gap: 0 });
  c.add({ type: 'boost', pos: [0, 0.15, p4.pos[2]], size: [4, 0.3, 6] });
  c.plat(8, { w: 8, gap: 10, skip: true });
  // 5) updraft shaft to the finish deck above
  const p5 = c.plat(8, { w: 8, gap: 0 });
  c.add({ type: 'zone', pos: [0, 6, p5.pos[2] - 1], size: [4, 12, 4], gravity: 0.25 });
  c.finish(10, { gap: 1, dy: 8, skip: true });
  for (let z = 0; z > c.z; z -= 16) { c.deco(-12, 2, z, 1, 12, 1, '#73eff7'); c.deco(12, 2, z - 8, 1, 12, 1, '#73eff7'); }
  const g = {
    id: 'switchworks', title: 'Switchworks', author: 'Nebula Team', genre: 'Puzzle Obby', difficulty: 2,
    blurb: 'Hit the switches to build bridges, cut lasers and open doors. Then take a teleporter, a boost pad and an updraft to the top.',
    spawn: [0, 0, 0], cameraYaw: 0,
    theme: { sky: '#2f7bd6', fog: '#d8eefc', block: '#c7c7c7', accent: '#55a5af', fogNear: 90, fogFar: 300, sun: [0.4, 1, 0.5], clouds: true },
    music: { root: 60, scale: [0, 2, 4, 5, 7, 9, 11], bpm: 126 },
    physics: {},
    parts: c.parts,
  };
  games.push([g, c]);
}

// 8. NEBULA PLAZA — an online hangout: chat, emotes, trampolines, a lookout tower, a dance floor
{
  const c = new Course();
  const add = (type, pos, size, extra) => c.add(Object.assign({ type, pos, size }, extra || {}));
  const blk = (pos, size, color, material, extra) => add('block', pos, size, Object.assign({ color, material }, extra || {}));
  // ground + plaza
  blk([0, -0.5, 0], [160, 1, 160], '#4b974b', 'grass');
  c.path.push({ part: c.parts[0] });
  blk([0, 0.1, 0], [44, 0.2, 44], '#a3a2a5', 'slate');
  // running track around the plaza, with boost pads
  for (const [x, z, sx, sz] of [[0, 27, 62, 6], [0, -27, 62, 6], [27, 0, 6, 48], [-27, 0, 6, 48]]) blk([x, 0.1, z], [sx, 0.2, sz], '#d7c59a', 'sand');
  add('boost', [0, 0.25, 27], [4, 0.1, 5]); add('boost', [0, 0.25, -27], [4, 0.1, 5]);
  add('boost', [27, 0.25, 0], [5, 0.1, 4]); add('boost', [-27, 0.25, 0], [5, 0.1, 4]);
  // fountain
  for (const [x, z, sx, sz] of [[0, 6, 12, 1], [0, -6, 12, 1], [6, 0, 1, 12], [-6, 0, 1, 12]]) blk([x, 0.8, z], [sx, 1.2, sz], '#e5e4df', 'slate');
  add('block', [0, 0.45, 0], [11, 0.5, 11], { color: '#55a5af', material: 'plastic' });
  blk([0, 2, 0], [1.6, 3.6, 1.6], '#e5e4df', 'slate');
  blk([0, 4, 0], [4.5, 0.6, 4.5], '#e5e4df', 'slate');
  add('block', [0, 4.45, 0], [3.6, 0.3, 3.6], { color: '#9fc3e9', material: 'plastic' });
  // benches
  for (const [x, z, rot] of [[-14, -14, 0], [14, -14, 0], [-14, 14, 0], [14, 14, 0], [0, -17, 0], [0, 17, 0], [-17, 0, 1], [17, 0, 1]]) {
    const sx = rot ? 1.4 : 5, sz = rot ? 5 : 1.4;
    blk([x, 1.0, z], [sx, 0.3, sz], '#7c5c46', 'wood');
    blk([x + (rot ? 0 : -2), 0.55, z + (rot ? -2 : 0)], [rot ? 1.2 : 0.4, 0.7, rot ? 0.4 : 1.2], '#635f62', 'slate');
    blk([x + (rot ? 0 : 2), 0.55, z + (rot ? 2 : 0)], [rot ? 1.2 : 0.4, 0.7, rot ? 0.4 : 1.2], '#635f62', 'slate');
  }
  // lamp posts
  for (const [x, z] of [[-21, -21], [21, -21], [-21, 21], [21, 21]]) { blk([x, 3, z], [0.5, 6, 0.5], '#1b2a35', 'plastic'); add('deco', [x, 6.3, z], [1.2, 0.8, 1.2], { color: '#fdea8d', material: 'neon' }); }
  // trampolines (east)
  for (const [x, z, col] of [[40, -8, '#0d69ac'], [44, 0, '#c4281c'], [40, 8, '#f5cd30']]) {
    blk([x, 0.3, z], [5, 0.6, 5], '#1b2a35', 'plastic');
    add('bounce', [x, 0.7, z], [4, 0.2, 4], { color: col, power: 30 });
  }
  // dance floor + stage (south)
  for (let i = 0; i < 6; i++) for (let j = 0; j < 6; j++) {
    const cols = ['#ff66cc', '#55a5af', '#f5cd30', '#a4bd47', '#0d69ac', '#da8541'];
    add('block', [-7.5 + i * 3, 0.15, 38 + j * 3], [3, 0.3, 3], { color: cols[(i + j * 2) % 6], material: 'neon' });
  }
  blk([0, 1, 50], [22, 2, 6], '#1b2a35', 'plastic');
  blk([-8, 3.5, 51], [3, 3, 3], '#1b2a35', 'plastic'); blk([8, 3.5, 51], [3, 3, 3], '#1b2a35', 'plastic');
  add('deco', [-8, 3.5, 49.45], [1.6, 1.6, 0.1], { color: '#635f62' }); add('deco', [8, 3.5, 49.45], [1.6, 1.6, 0.1], { color: '#635f62' });
  // lookout tower (north-west) with a spiral stair and a float zone beside it
  const tx = -40, tz = -40;
  blk([tx, 9, tz], [4, 18, 4], '#7c5c46', 'wood');
  let a = 0;
  for (let k = 0; k < 24; k++) {
    a += Math.PI / 6; const r = 7.4, y = 0.74 * (k + 1);
    blk([tx + Math.cos(a) * r, y - 0.25, tz + Math.sin(a) * r], [2.6, 0.5, 2.6], '#d7c59a', 'wood');
  }
  blk([tx, 18.25, tz], [12, 0.5, 12], '#7c5c46', 'wood');
  for (const [x, z, sx, sz] of [[0, 6, 12, 0.4], [0, -6, 12, 0.4], [-6, 0, 0.4, 12]]) blk([tx + x, 19.1, tz + z], [sx, 1.2, sz], '#7c5c46', 'wood');
  add('zone', [tx + 12, 10, tz], [8, 20, 8], { gravity: 0.15 });
  add('teleport', [-22, 0.3, -22], [2.4, 0.2, 2.4], { target: [tx, 18.7, tz] });
  // trees
  let sd = 5;
  const rnd = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
  for (let k = 0; k < 22; k++) {
    const ang = rnd() * Math.PI * 2, d = 50 + rnd() * 22, x = Math.cos(ang) * d, z = Math.sin(ang) * d;
    if (x > 30 && Math.abs(z) < 16) continue;
    if (Math.abs(x) < 16 && z > 30) continue;
    const h = 4 + rnd() * 3;
    blk([x, h / 2, z], [1.2, h, 1.2], '#7c5c46', 'wood');
    add('deco', [x, h + 1.4, z], [5, 3.2, 5], { color: '#287f47', material: 'grass' });
    add('deco', [x, h + 3.2, z], [3, 1.6, 3], { color: '#4b974b', material: 'grass' });
  }
  const g = {
    id: 'plaza', title: 'Nebula Plaza', author: 'Nebula Team', genre: 'Hangout', difficulty: 1,
    mode: 'hangout', maxPlayers: 16,
    blurb: 'Hang out with other players. Chat, dance on the light-up floor, bounce on trampolines, race the boost track and float down from the lookout tower.',
    spawn: [0, 0.3, 12], cameraYaw: 0,
    theme: { sky: '#2f7bd6', fog: '#cfe4f7', block: '#a3a2a5', accent: '#00a2ff', fogNear: 90, fogFar: 320, sun: [0.45, 1, 0.35], clouds: true },
    music: { root: 60, scale: [0, 2, 4, 7, 9], bpm: 112 },
    physics: { killY: -20 },
    parts: c.parts,
  };
  games.unshift([g, c]);
}

// ---------- write + check ----------
let problems = [];
const index = [];
for (const [g, c] of games) {
  const dir = path.join(GAMES, g.id);
  fs.mkdirSync(dir, { recursive: true });
  g.version = g.version || 1;
  g.mode = g.mode || 'race';
  // fastest believable clear, used by the server to reject impossible times
  if (g.mode === 'hangout') g.minTime = 0;
  else if (g.mode === 'survive') g.minTime = g.goal;
  else if (g.mode === 'collect') g.minTime = g.goal * 0.8;
  else {
    let d = 0;
    for (let i = 1; i < c.path.length; i++) { const a = c.path[i - 1].part.pos, b = c.path[i].part.pos; d += Math.hypot(b[0] - a[0], b[2] - a[2]); }
    g.minTime = d / 30; // well above any real player's top speed
  }
  g.minTime = Math.round(g.minTime * 10) / 10;
  const round = v => (typeof v === 'number' ? Math.round(v * 1000) / 1000 : v);
  g.parts = g.parts.map(p => JSON.parse(JSON.stringify(p, (k, v) => round(v))));
  const v = Physics.validateGame(g);
  if (!v.ok) problems.push(`${g.id}: invalid package: ${v.errors.join('; ')}`);
  fs.writeFileSync(path.join(dir, 'game.json'), JSON.stringify(g, null, 1));
  index.push({ id: g.id, title: g.title, author: g.author, blurb: g.blurb, genre: g.genre, mode: g.mode, goal: g.goal, theme: g.theme,
    difficulty: g.difficulty, version: g.version, maxPlayers: g.maxPlayers, hasThumb: fs.existsSync(path.join(dir, 'thumb.png')) });
  problems = problems.concat(check(g, c));
  console.log(`${g.id}: ${g.mode}, ${g.parts.length} parts, minTime ${g.minTime}s`);
}
fs.writeFileSync(path.join(GAMES, 'index.json'), JSON.stringify(index, null, 1));
if (problems.length) { console.error('PROBLEMS:\n' + problems.join('\n')); process.exit(1); }
console.log('all games are valid and pass the reachability check');
