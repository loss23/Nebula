// Nebula physics: a deterministic box world with a capsule-free AABB character.
// Pure logic (no DOM), so it runs in the app and in Node tests alike.
(function (root) {
  const SOLID = { block: 1, bounce: 1, checkpoint: 1, finish: 1, mover: 1, vanish: 1, conveyor: 1 };
  const PLAYER = { w: 1.0, h: 2.0 }; // collision box: 1 x 2 x 1, feet at pos.y

  const DEFAULTS = {
    gravity: 42,        // units/s^2
    jumpVelocity: 15,   // units/s  -> peak about 2.7 units
    moveSpeed: 12,      // units/s
    groundAccel: 90,
    airAccel: 45,
    doubleJump: false,
    coyoteTime: 0.1,
    jumpBuffer: 0.12,
    killY: -30,
    bouncePower: 26,
  };

  function makeWorld(game) {
    const phys = Object.assign({}, DEFAULTS, game.physics || {});
    const parts = game.parts.map((p, i) => {
      const part = {
        i, type: p.type || 'block',
        base: p.pos.slice(), pos: p.pos.slice(), size: p.size.slice(),
        color: p.color, to: p.to, period: p.period || 4, phase: p.phase || 0,
        push: p.push || [0, 0, 0], power: p.power, speed: p.speed || 1.5,
        index: p.index, delta: [0, 0, 0], active: true, timer: 0, angle: 0,
      };
      return part;
    });
    const checkpoints = parts.filter(p => p.type === 'checkpoint').sort((a, b) => a.index - b.index);
    const spawn = game.spawn.slice();
    const world = {
      phys, parts, checkpoints, time: 0,
      player: null, spawnPoint: spawn, checkpoint: -1,
      deaths: 0, finished: false, finishTime: 0,
    };
    world.player = newPlayer(spawn, phys);
    return world;
  }

  function newPlayer(at, phys) {
    return {
      pos: at.slice(), vel: [0, 0, 0], grounded: false, ground: null,
      coyote: 0, buffer: 0, jumpsLeft: phys.doubleJump ? 1 : 0, jumping: false,
      facing: 0, freeze: 0,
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
      if (p.type === 'mover' && p.to) {
        const k = 0.5 - 0.5 * Math.cos((2 * Math.PI * (t + p.phase)) / p.period);
        for (let a = 0; a < 3; a++) {
          const n = p.base[a] + (p.to[a] - p.base[a]) * k;
          p.delta[a] = n - p.pos[a];
          p.pos[a] = n;
        }
      } else if (p.type === 'spinner') {
        p.angle = (t + p.phase) * p.speed;
      } else if (p.type === 'vanish') {
        // stood on: 0.6 s warning, then gone for 2.4 s
        if (p.timer > 0) {
          p.timer -= dt;
          if (p.active && p.timer <= 2.4) p.active = false;
          if (p.timer <= 0) { p.timer = 0; p.active = true; }
        }
      }
    }
  }

  function die(world, events) {
    const pl = world.player;
    world.deaths++;
    const at = world.checkpoint >= 0 ? world.respawn : world.spawnPoint;
    const fresh = newPlayer(at, world.phys);
    fresh.facing = pl.facing;
    fresh.freeze = 0.35;
    world.player = fresh;
    events.push('death');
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

    // ride moving platforms and conveyors
    if (pl.grounded && pl.ground) {
      const g = pl.ground;
      for (let a = 0; a < 3; a++) pl.pos[a] += g.delta[a] + g.push[a] * dt;
    }

    // horizontal control
    const accel = pl.grounded ? ph.groundAccel : ph.airAccel;
    const tx = input.x * ph.moveSpeed, tz = input.z * ph.moveSpeed;
    const dx = tx - pl.vel[0], dz = tz - pl.vel[2];
    const dl = Math.hypot(dx, dz), maxd = accel * dt;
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
    let g = ph.gravity;
    if (pl.vel[1] > 0 && pl.jumping && !input.jumpHeld) g *= 2.4;
    else if (pl.vel[1] < 0) g *= 1.2;
    pl.vel[1] = Math.max(pl.vel[1] - g * dt, -60);

    const prevY = pl.pos[1];
    const solids = world.parts.filter(p => SOLID[p.type] && p.active);

    // move + resolve one axis at a time: x, z, then y
    for (const axis of [0, 2]) {
      pl.pos[axis] += pl.vel[axis] * dt;
      for (const s of solids) {
        const sMin = minOf(s), sMax = maxOf(s), aMin = pMin(pl), aMax = pMax(pl);
        if (!overlaps(aMin, aMax, sMin, sMax, 1e-4)) continue;
        // small ledge? step up instead of stopping
        const rise = sMax[1] - pl.pos[1];
        if (pl.grounded && rise > 0 && rise <= 0.4) { pl.pos[1] = sMax[1]; continue; }
        if (pl.pos[axis] < s.pos[axis]) pl.pos[axis] = sMin[axis] - PLAYER.w / 2;
        else pl.pos[axis] = sMax[axis] + PLAYER.w / 2;
        pl.vel[axis] = 0;
      }
    }

    pl.pos[1] += pl.vel[1] * dt;
    const wasGrounded = pl.grounded;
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
    // standing still on a platform that moved down this step: stay glued to it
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
      if (!wasGrounded) events.push('land');
      const s = pl.ground;
      if (s.type === 'bounce') {
        pl.vel[1] = s.power || ph.bouncePower; pl.grounded = false; pl.ground = null; pl.jumping = false;
        events.push('bounce');
      } else if (s.type === 'checkpoint' && s.index > world.checkpoint) {
        world.checkpoint = s.index;
        world.respawn = [s.pos[0], s.pos[1] + s.size[1] / 2, s.pos[2]];
        events.push('checkpoint');
      } else if (s.type === 'finish') {
        world.finished = true; world.finishTime = world.time;
        events.push('finish');
      } else if (s.type === 'vanish' && s.timer === 0) {
        s.timer = 3.0;
      }
    }

    // hazards
    if (pl.pos[1] < ph.killY) { die(world, events); return events; }
    const aMin = pMin(pl), aMax = pMax(pl);
    for (const p of world.parts) {
      if (p.type === 'kill' && overlaps(aMin, aMax, minOf(p), maxOf(p), -0.02)) { die(world, events); return events; }
      if (p.type === 'spinner' && spinnerHits(p, pl)) { die(world, events); return events; }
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

  const api = { makeWorld, step, groundBelow, PLAYER, DEFAULTS, SOLID };
  root.NB = root.NB || {};
  root.NB.Physics = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
