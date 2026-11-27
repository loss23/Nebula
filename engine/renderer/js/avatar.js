// Blocky avatar model: turns an avatar config + pose into boxes for the renderer.
// Shared by Nebula Player and the website's avatar editor.
(function (root) {
  const NB = root.NB, M = NB.M, hex = M.hex;

  // base: model matrix at the feet, already rotated to face
  // pose: { swing (walk cycle -1..1 scaled), air (bool), emote ('dance'|'wave'|'cheer'|'sit'|null), t (seconds) }
  function draw(r, base, cfg, pose) {
    const av = NB.Items.sanitizeAvatar(cfg, NB.Items.ITEMS.map(i => i.id));
    const t = pose.t || 0, swing = pose.swing || 0, em = pose.emote;
    // limb angles (rotation around X at the shoulder/hip; arms also around Z for waving)
    let lArm = swing * 0.9, rArm = -swing * 0.9, lLeg = swing, rLeg = -swing, lArmZ = 0, rArmZ = 0, bob = 0, twist = 0;
    if (!pose.air && !swing && !em) { lArm = Math.sin(t * 1.6) * 0.06; rArm = -lArm; bob = Math.sin(t * 1.6) * 0.015; } // idle breathing
    if (pose.air) { lArm = rArm = -2.9; lLeg = 0.25; rLeg = -0.15; }
    if (em === 'dance') {
      const b = Math.sin(t * 8);
      lArm = -2.4 + b * 0.7; rArm = -2.4 - b * 0.7; lLeg = b * 0.35; rLeg = -b * 0.35; bob = Math.abs(Math.sin(t * 8)) * 0.18; twist = Math.sin(t * 4) * 0.35;
    } else if (em === 'wave') {
      rArm = -2.7; rArmZ = 0.35 + Math.sin(t * 9) * 0.45;
    } else if (em === 'cheer') {
      lArm = rArm = -3.0; lArmZ = -0.35; rArmZ = 0.35; bob = Math.abs(Math.sin(t * 7)) * 0.35;
    } else if (em === 'sit') {
      lLeg = rLeg = -1.5; lArm = rArm = -0.4; bob = -0.9;
    }
    const body = M.chain(base, M.T(0, bob, 0), M.RY(twist));
    const limb = (x, y, z, sx, sy, sz, rot, rotZ, pivotY, col) => {
      r.box(M.chain(body, M.T(x, pivotY, z), M.RZ(rotZ || 0), M.RX(rot), M.T(0, y - pivotY, 0), M.S(sx, sy, sz)), hex(col), { material: 'plastic' });
    };
    limb(-0.22, 0.45, 0, 0.42, 0.9, 0.42, lLeg, 0, 0.9, av.pants);
    limb(0.22, 0.45, 0, 0.42, 0.9, 0.42, rLeg, 0, 0.9, av.pants);
    limb(0, 1.3, 0, 0.92, 0.8, 0.5, 0, 0, 1.3, av.shirt);
    limb(-0.62, 1.32, 0, 0.3, 0.78, 0.36, lArm, lArmZ, 1.68, av.skin);
    limb(0.62, 1.32, 0, 0.3, 0.78, 0.36, rArm, rArmZ, 1.68, av.skin);
    limb(0, 1.98, 0, 0.6, 0.56, 0.6, 0, 0, 1.98, av.skin);
    const head = M.chain(body, M.T(0, 1.98, 0));
    for (const k of ['face', 'hat']) {
      const item = av[k] && NB.Items.byId[av[k]];
      if (!item) continue;
      for (const bx of item.boxes) {
        r.box(M.chain(head, M.T(bx.p[0], bx.p[1], bx.p[2]), M.S(bx.s[0], bx.s[1], bx.s[2])), hex(bx.c), { glow: bx.glow, material: bx.glow > 0.4 ? 'neon' : 'plastic' });
      }
    }
  }

  // Smooth the walk cycle: blend limb swing toward the target so starts and stops don't snap.
  function Animator() { this.swing = 0; this.phase = 0; }
  Animator.prototype.update = function (dt, speed, grounded) {
    this.phase += speed * dt * 1.45;
    const target = grounded && speed > 0.5 ? Math.sin(this.phase) * Math.min(1, speed / 10) * 0.85 : 0;
    this.swing += (target - this.swing) * Math.min(1, dt * 14);
    return this.swing;
  };

  // Trail: a short list of fading cubes dropped behind a moving player.
  function Trail(itemId) {
    const item = itemId && NB.Items.byId[itemId];
    this.colors = item && item.colors ? item.colors.map(hex) : null;
    this.bits = []; this.t = 0; this.i = 0;
  }
  Trail.prototype.update = function (dt, pos, moving) {
    if (!this.colors) return;
    for (const b of this.bits) b.life -= dt;
    this.bits = this.bits.filter(b => b.life > 0);
    this.t += dt;
    if (moving && this.t > 0.035) {
      this.t = 0;
      this.bits.push({ p: [pos[0] + (Math.random() - 0.5) * 0.5, pos[1] + 0.3 + Math.random() * 1.2, pos[2] + (Math.random() - 0.5) * 0.5],
        c: this.colors[this.i++ % this.colors.length], life: 0.6 });
    }
  };
  Trail.prototype.draw = function (r) {
    for (const b of this.bits) {
      const s = 0.32 * (b.life / 0.6);
      r.box(M.chain(M.T(b.p[0], b.p[1], b.p[2]), M.S(s, s, s)), b.c, { glow: 0.6, studs: false });
    }
  };

  NB.Avatar = { draw, Trail, Animator };
})(window);
