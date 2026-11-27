// Nebula physics: a deterministic box world with an AABB character.
// Pure logic (no DOM), so it runs in the app, on the server (validation) and in Node tests.
//
// Part types
//   block, checkpoint, finish, bounce, conveyor, vanish, mover, button, boost  - solid
//   kill, spinner                                                              - hazards
//   coin, teleport, zone                                                       - triggers (no collision)
//   deco                                                                       - scenery
// Any part may also have: to + period (it moves back and forth), tag + hidden (switched by buttons).
// Game modes: race (touch the finish), collect (pick up `goal` coins), survive (last `goal` seconds in a row),
// hangout (no goal: an online social space).
// Parts may set material: plastic (default), studs, neon, grass, wood, slate, sand.
(function (root) {
  const SOLID = { block: 1, bounce: 1, checkpoint: 1, finish: 1, mover: 1, vanish: 1, conveyor: 1, button: 1, boost: 1 };
  const TYPES = ['block', 'checkpoint', 'finish', 'bounce', 'conveyor', 'vanish', 'mover', 'button', 'boost',
    'kill', 'spinner', 'coin', 'teleport', 'zone', 'deco'];
  const MODES = ['race', 'collect', 'survive', 'hangout'];
  const MATERIALS = ['plastic', 'studs', 'neon', 'grass', 'wood', 'slate', 'sand'];
  const PLAYER = { w: 1.0, h: 2.0 }; // collision box: 1 x 2 x 1, feet at pos.y

  const DEFAULTS = {
    gravity: 42, jumpVelocity: 15, moveSpeed: 12, groundAccel: 90, airAccel: 45,
    doubleJump: false, coyoteTime: 0.1, jumpBuffer: 0.12, killY: -30, bouncePower: 26,
  };
  const PHYS_LIMITS = {
    gravity: [5, 120], jumpVelocity: [4, 40], moveSpeed: [4, 40], groundAccel: [10, 300], airAccel: [5, 300],
    coyoteTime: [0, 0.3], jumpBuffer: [0, 0.3], killY: [-500, 0], bouncePower: [5, 80],
  };

  // ---------- validation (untrusted game packages) ----------
  const isNum = v => typeof v === 'number' && Number.isFinite(v);
  const vec = (v, lim) => Array.isArray(v) && v.length === 3 && v.every(n => isNum(n) && Math.abs(n) <= lim);
  const HEX = /^#[0-9a-fA-F]{6}$/;
  const ID = /^[a-z0-9-]{1,48}$/;
  const TAG = /^[A-Za-z0-9_-]{1,32}$/;

  function validateGame(g) {
    const errors = [];
    const bad = m => { if (errors.length < 20) errors.push(m); };
    if (!g || typeof g !== 'object') return { ok: false, errors: ['not an object'] };
    if (!ID.test(g.id || '')) bad('id must be lowercase letters, digits and dashes');
    if (typeof g.title !== 'string' || !g.title.trim() || g.title.length > 60) bad('title is required (max 60 chars)');
    if (!vec(g.spawn, 10000)) bad('spawn must be [x, y, z]');
    if (g.mode != null && !MODES.includes(g.mode)) bad('mode must be one of ' + MODES.join(', '));
    if (g.goal != null && !(isNum(g.goal) && g.goal > 0 && g.goal <= 10000)) bad('goal must be a positive number');
    if (!Array.isArray(g.parts) || g.parts.length < 1 || g.parts.length > 5000) { bad('parts must be a list of 1 to 5000 parts'); return { ok: false, errors }; }
    if (g.physics != null) {
      if (typeof g.physics !== 'object') bad('physics must be an object');
      else for (const [k, v] of Object.entries(g.physics)) {
        if (k === 'doubleJump') { if (typeof v !== 'boolean') bad('physics.doubleJump must be true or false'); continue; }
        const lim = PHYS_LIMITS[k];
        if (!lim) bad('unknown physics setting ' + k);
        else if (!isNum(v) || v < lim[0] || v > lim[1]) bad(`physics.${k} must be between ${lim[0]} and ${lim[1]}`);
      }
    }
    if (g.theme != null && g.theme.material != null && !MATERIALS.includes(g.theme.material)) bad('theme.material must be one of ' + MATERIALS.join(', '));
    if (g.maxPlayers != null && !(Number.isInteger(g.maxPlayers) && g.maxPlayers >= 1 && g.maxPlayers <= 30)) bad('maxPlayers must be 1 to 30');
    if (g.theme != null) for (const k of ['sky', 'fog', 'star', 'block', 'accent']) if (g.theme[k] != null && !HEX.test(g.theme[k])) bad(`theme.${k} must be a #rrggbb colour`);
    g.parts.forEach((p, i) => {
      if (errors.length >= 20) return;
      const at = `part ${i}`;
      if (!p || typeof p !== 'object') return bad(at + ' is not an object');
      if (p.type != null && !TYPES.includes(p.type)) bad(`${at}: unknown type "${String(p.type).slice(0, 20)}"`);
      if (!vec(p.pos, 10000)) bad(at + ': pos must be [x, y, z]');
      if (!vec(p.size, 1000) || p.size.some(n => n <= 0)) bad(at + ': size must be 3 positive numbers');
      if (p.to != null && !vec(p.to, 10000)) bad(at + ': to must be [x, y, z]');
      if (p.target != null && !vec(p.target, 10000)) bad(at + ': target must be [x, y, z]');
      if (p.push != null && !vec(p.push, 50)) bad(at + ': push must be [x, y, z]');
      if (p.color != null && !HEX.test(p.color)) bad(at + ': color must be #rrggbb');
      if (p.material != null && !MATERIALS.includes(p.material)) bad(at + ': material must be one of ' + MATERIALS.join(', '));
      for (const k of ['period', 'speed', 'phase', 'power', 'index', 'gravity', 'boost'])
        if (p[k] != null && (!isNum(p[k]) || Math.abs(p[k]) > 1000)) bad(`${at}: ${k} must be a number`);
      if (p.period != null && p.period < 0.2) bad(at + ': period must be at least 0.2');
      if (p.tag != null && !TAG.test(p.tag)) bad(at + ': tag must be letters, digits, - or _');
      if (p.targets != null && !(Array.isArray(p.targets) && p.targets.length <= 16 && p.targets.every(t => TAG.test(t)))) bad(at + ': targets must be a list of tags');
      if (p.action != null && !['toggle', 'show', 'hide'].includes(p.action)) bad(at + ': action must be toggle, show or hide');
      if (p.type === 'teleport' && !p.target) bad(at + ': a teleport needs a target');
    });
    if ((g.mode || 'race') === 'race' && !g.parts.some(p => p && p.type === 'finish')) bad('race mode needs a finish part');
    if (g.mode === 'collect' && !g.parts.some(p => p && p.type === 'coin')) bad('collect mode needs coins');
    if (g.mode === 'survive' && !isNum(g.goal)) bad('survive mode needs a goal in seconds');
    return { ok: errors.length === 0, errors };
  }

  // ---------- world ----------
  function makeWorld(game) {
    const phys = Object.assign({}, DEFAULTS, game.physics || {});
    const parts = game.parts.map((p, i) => ({
      i, type: p.type || 'block',
      base: p.pos.slice(), pos: p.pos.slice(), size: p.size.slice(),
      color: p.color, material: p.material, to: p.to, period: p.period || 4, phase: p.phase || 0,
      push: p.push || [0, 0, 0], power: p.power, speed: p.speed != null ? p.speed : 1.5,
      index: p.index, target: p.target, gravity: p.gravity, boost: p.boost,
      tag: p.tag, targets: p.targets || [], action: p.action || 'toggle',
      delta: [0, 0, 0], active: !p.hidden, timer: 0, angle: 0, taken: false, lit: 0,
    }));
    const checkpoints = parts.filter(p => p.type === 'checkpoint').sort((a, b) => a.index - b.index);
    const coins = parts.filter(p => p.type === 'coin').length;
    const mode = MODES.includes(game.mode) ? game.mode : 'race';
    const world = {
      phys, parts, checkpoints, mode, time: 0,
      goal: mode === 'collect' ? Math.min(game.goal || coins, coins) : mode === 'survive' ? game.goal : 0,
      coinsTotal: coins, coins: 0, streak: 0,
      player: null, spawnPoint: game.spawn.slice(), checkpoint: -1, respawn: null,
      deaths: 0, finished: false, finishTime: 0,
    };
    world.player = newPlayer(world.spawnPoint, phys);
    return world;
  }

  function newPlayer(at, phys) {
    return {
      pos: at.slice(), vel: [0, 0, 0], grounded: false, ground: null,
      coyote: 0, buffer: 0, jumpsLeft: phys.doubleJump ? 1 : 0, jumping: false,
      facing: 0, freeze: 0, boost: 0, tpCool: 0,
    };
  }

  const minOf = p => [p.pos[0] - p.size[0] / 2, p.pos[1] - p.size[1] / 2, p.pos[2] - p.size[2] / 2];
  const maxOf = p => [p.pos[0] + p.size[0] / 2, p.pos[1] + p.size[1] / 2, p.pos[2] + p.size[2] / 2];
  const pMin = pl => [pl.pos[0] - PLAYER.w / 2, pl.pos[1], pl.pos[2] - PLAYER.w / 2];
  const pMax = pl => [pl.pos[0] + PLAYER.w / 2, pl.pos[1] + PLAYER.h, pl.pos[2] + PLAYER.w / 2];

  function overlaps(aMin, aMax, bMin, bMax, eps) {
    return aMin[0] < bMax[0] - eps && aMax[0] > bMin[0] + eps &&
           aMin[1] < bMax[1] - eps && aMax[1] > bMin[1] + eps &&
           aMin[2] < bMax[2] - eps && aMax[2] > bMin[2] + eps;
  }

  function updateParts(world, dt) {
    const t = world.time;
    for (const p of world.parts) {
      p.delta[0] = p.delta[1] = p.delta[2] = 0;
      if (p.to) { // any part can travel back and forth
        const k = 0.5 - 0.5 * Math.cos((2 * Math.PI * (t + p.phase)) / p.period);
        for (let a = 0; a < 3; a++) {
          const n = p.base[a] + (p.to[a] - p.base[a]) * k;
          p.delta[a] = n - p.pos[a];
          p.pos[a] = n;
        }
      }
      if (p.type === 'spinner' || p.type === 'coin') p.angle = (t + p.phase) * (p.type === 'coin' ? 2.5 : p.speed);
      if (p.type === 'vanish' && p.timer > 0) { // stood on: 0.6 s warning, then gone for 2.4 s
        p.timer -= dt;
        if (p.active && p.timer <= 2.4) p.active = false;
        if (p.timer <= 0) { p.timer = 0; p.active = true; }
      }
      if (p.lit > 0) p.lit -= dt;
    }
  }

  function setTagged(world, tags, action) {
    for (const p of world.parts) {
      if (!p.tag || !tags.includes(p.tag)) continue;
      p.active = action === 'show' ? true : action === 'hide' ? false : !p.active;
    }
  }

  function die(world, events) {
    const pl = world.player;
    world.deaths++;
    world.streak = 0;
    const at = world.checkpoint >= 0 && world.respawn ? world.respawn : world.spawnPoint;
    const fresh = newPlayer(at, world.phys);
    fresh.facing = pl.facing;
    fresh.freeze = 1.1; // time for the brick-break effect before you respawn
    world.player = fresh;
    events.push('death');
  }

  function win(world, events) {
    world.finished = true; world.finishTime = world.time;
    events.push('finish');
  }

  // input: { x, z } desired world-space move direction (length <= 1), jump (pressed this step), jumpHeld
  function step(world, dt, input) {
    const events = [];
    const ph = world.phys;
    world.time += dt;
    updateParts(world, dt);
    if (world.finished) return events;
    const pl = world.player;
    if (pl.freeze > 0) { pl.freeze -= dt; return events; }
    pl.tpCool = Math.max(0, pl.tpCool - dt);
    pl.boost = Math.max(0, pl.boost - dt);

    // gravity zones (strongest effect wins if zones overlap)
    let gScale = 1;
    {
      const aMin = pMin(pl), aMax = pMax(pl);
      for (const p of world.parts) {
        if (p.type === 'zone' && p.active && overlaps(aMin, aMax, minOf(p), maxOf(p), 0)) gScale = p.gravity != null ? p.gravity : 0.4;
      }
    }

    // ride moving platforms and conveyors
    if (pl.grounded && pl.ground) {
      const g = pl.ground;
      for (let a = 0; a < 3; a++) pl.pos[a] += g.delta[a] + g.push[a] * dt;
    }

    // horizontal control
    const speed = ph.moveSpeed * (pl.boost > 0 ? 1.7 : 1);
    const accel = pl.grounded ? ph.groundAccel : ph.airAccel;
    const tx = input.x * speed, tz = input.z * speed;
    const dx = tx - pl.vel[0], dz = tz - pl.vel[2];
    const dl = Math.hypot(dx, dz), maxd = accel * dt * (pl.boost > 0 ? 1.5 : 1);
    if (dl > maxd) { pl.vel[0] += (dx / dl) * maxd; pl.vel[2] += (dz / dl) * maxd; }
    else { pl.vel[0] = tx; pl.vel[2] = tz; }
    if (Math.hypot(input.x, input.z) > 0.1) pl.facing = Math.atan2(input.x, input.z);

    // jumping: coyote time + input buffer + optional double jump
    pl.buffer = input.jump ? ph.jumpBuffer : Math.max(0, pl.buffer - dt);
    pl.coyote = pl.grounded ? ph.coyoteTime : Math.max(0, pl.coyote - dt);
    if (pl.buffer > 0 && pl.coyote > 0) {
      pl.vel[1] = ph.jumpVelocity; pl.buffer = 0; pl.coyote = 0; pl.grounded = false; pl.ground = null;
      pl.jumping = true; events.push('jump');
    } else if (input.jump && !pl.grounded && pl.jumpsLeft > 0) {
      pl.vel[1] = ph.jumpVelocity * 0.92; pl.buffer = 0; pl.jumpsLeft--; pl.jumping = true;
      events.push('doublejump');
    }

    // gravity: releasing jump early cuts the arc short, falling is a bit heavier
    let g = ph.gravity * gScale;
    if (pl.vel[1] > 0 && pl.jumping && !input.jumpHeld) g *= 2.4;
    else if (pl.vel[1] < 0) g *= 1.2;
    pl.vel[1] = Math.max(pl.vel[1] - g * dt, -60);

    const solids = world.parts.filter(p => SOLID[p.type] && p.active);

    // move + resolve one axis at a time: x, z, then y
    for (const axis of [0, 2]) {
      pl.pos[axis] += pl.vel[axis] * dt;
      for (const s of solids) {
        const sMin = minOf(s), sMax = maxOf(s), aMin = pMin(pl), aMax = pMax(pl);
        if (!overlaps(aMin, aMax, sMin, sMax, 1e-4)) continue;
        const rise = sMax[1] - pl.pos[1];
        if (pl.grounded && rise > 0 && rise <= 0.45) { pl.pos[1] = sMax[1]; continue; } // step up small ledges
        if (pl.pos[axis] < s.pos[axis]) pl.pos[axis] = sMin[axis] - PLAYER.w / 2;
        else pl.pos[axis] = sMax[axis] + PLAYER.w / 2;
        pl.vel[axis] = 0;
      }
    }

    const prevY = pl.pos[1]; // after horizontal moves, so a step-up counts as standing on the ledge
    pl.pos[1] += pl.vel[1] * dt;
    const wasGrounded = pl.grounded, wasGround = pl.ground;
    pl.grounded = false; pl.ground = null;
    for (const s of solids) {
      const sMin = minOf(s), sMax = maxOf(s), aMin = pMin(pl), aMax = pMax(pl);
      if (!overlaps(aMin, aMax, sMin, sMax, 1e-4)) continue;
      if (pl.vel[1] <= 0 && prevY >= sMax[1] - 0.25 - Math.max(0, -s.delta[1])) {
        pl.pos[1] = sMax[1]; pl.vel[1] = 0; pl.grounded = true; pl.ground = s;
      } else if (pl.vel[1] > 0) {
        pl.pos[1] = sMin[1] - PLAYER.h; pl.vel[1] = 0;
      }
    }
    // standing on a platform that moved down this step: stay glued to it
    if (!pl.grounded && wasGrounded && pl.vel[1] <= 0) {
      for (const s of solids) {
        const sMin = minOf(s), sMax = maxOf(s), aMin = pMin(pl), aMax = pMax(pl);
        if (aMax[0] > sMin[0] && aMin[0] < sMax[0] && aMax[2] > sMin[2] && aMin[2] < sMax[2] &&
            pl.pos[1] - sMax[1] >= 0 && pl.pos[1] - sMax[1] < 0.3) {
          pl.pos[1] = sMax[1]; pl.vel[1] = 0; pl.grounded = true; pl.ground = s; break;
        }
      }
    }

    if (pl.grounded) {
      pl.jumping = false;
      pl.jumpsLeft = ph.doubleJump ? 1 : 0;
      const s = pl.ground, fresh = !wasGrounded || wasGround !== s;
      if (!wasGrounded) events.push('land');
      if (s.type === 'bounce') {
        pl.vel[1] = s.power || ph.bouncePower; pl.grounded = false; pl.ground = null; pl.jumping = false;
        events.push('bounce');
      } else if (s.type === 'checkpoint' && s.index > world.checkpoint) {
        world.checkpoint = s.index;
        world.respawn = [s.pos[0], s.pos[1] + s.size[1] / 2, s.pos[2]];
        events.push('checkpoint');
      } else if (s.type === 'finish' && world.mode === 'race') {
        win(world, events);
      } else if (s.type === 'vanish' && s.timer === 0) {
        s.timer = 3.0;
      } else if (s.type === 'boost') {
        if (pl.boost <= 0) events.push('boost');
        pl.boost = s.boost || 1.6;
      } else if (s.type === 'button' && fresh) {
        setTagged(world, s.targets, s.action);
        s.lit = 0.6;
        events.push('button');
      }
    }

    // triggers + hazards
    if (pl.pos[1] < ph.killY) { die(world, events); return events; }
    const aMin = pMin(pl), aMax = pMax(pl);
    for (const p of world.parts) {
      if (!p.active) continue;
      if (p.type === 'kill' && overlaps(aMin, aMax, minOf(p), maxOf(p), -0.02)) { die(world, events); return events; }
      if (p.type === 'spinner' && spinnerHits(p, pl)) { die(world, events); return events; }
      if (p.type === 'coin' && !p.taken && overlaps(aMin, aMax, minOf(p), maxOf(p), -0.15)) {
        p.taken = true; p.active = false; world.coins++;
        events.push('coin');
        if (world.mode === 'collect' && world.coins >= world.goal) { win(world, events); return events; }
      }
      if (p.type === 'teleport' && p.target && pl.tpCool <= 0 && overlaps(aMin, aMax, minOf(p), maxOf(p), 0)) {
        pl.pos = p.target.slice(); pl.vel = [0, 0, 0]; pl.grounded = false; pl.ground = null; pl.tpCool = 0.6;
        events.push('teleport');
        break;
      }
    }
    if (world.mode === 'survive') {
      world.streak += dt;
      if (world.streak >= world.goal) win(world, events);
    }
    return events;
  }

  // A spinner is a bar rotating around its centre's Y axis; test the player in the bar's local frame.
  function spinnerHits(p, pl) {
    const dx = pl.pos[0] - p.pos[0], dz = pl.pos[2] - p.pos[2];
    const c = Math.cos(-p.angle), s = Math.sin(-p.angle);
    const lx = dx * c + dz * s, lz = -dx * s + dz * c;
    const r = PLAYER.w / 2 - 0.1;
    return Math.abs(lx) < p.size[0] / 2 + r && Math.abs(lz) < p.size[2] / 2 + r &&
           pl.pos[1] < p.pos[1] + p.size[1] / 2 && pl.pos[1] + PLAYER.h > p.pos[1] - p.size[1] / 2;
  }

  // Highest solid surface under (x, z) below height y — used for the blob shadow.
  function groundBelow(world, x, z, y) {
    let best = -Infinity;
    for (const p of world.parts) {
      if (!SOLID[p.type] || !p.active) continue;
      const sMin = minOf(p), sMax = maxOf(p);
      if (x > sMin[0] && x < sMax[0] && z > sMin[2] && z < sMax[2] && sMax[1] <= y + 0.01 && sMax[1] > best) best = sMax[1];
    }
    return best;
  }

  // reset button: break the character and respawn at the last checkpoint
  function reset(world) { const ev = []; if (!world.finished && world.player.freeze <= 0) die(world, ev); return ev; }

  const api = { makeWorld, step, groundBelow, validateGame, reset, MATERIALS, PLAYER, DEFAULTS, SOLID, TYPES, MODES };
  root.NB = root.NB || {};
  root.NB.Physics = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
