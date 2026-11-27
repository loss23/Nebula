// Blocky avatar model: turns an avatar config + pose into boxes for the renderer.
// Shared by Nebula Player and the website's avatar editor.
(function (root) {
  const NB = root.NB, M = NB.M, hex = M.hex;

  // base: model matrix at the feet, already rotated to face; pose: { swing, air }
  function draw(r, base, cfg, pose) {
    const av = NB.Items.sanitizeAvatar(cfg, NB.Items.ITEMS.map(i => i.id));
    const swing = pose.swing || 0, armLift = pose.air ? 2.4 : 0;
    const limb = (x, y, z, sx, sy, sz, rot, pivotY, col) => {
      r.box(M.chain(base, M.T(x, pivotY, z), M.RX(rot), M.T(0, y - pivotY, 0), M.S(sx, sy, sz)), hex(col), { studs: false });
    };
    limb(-0.22, 0.45, 0, 0.42, 0.9, 0.42, swing, 0.9, av.pants);
    limb(0.22, 0.45, 0, 0.42, 0.9, 0.42, -swing, 0.9, av.pants);
    limb(0, 1.3, 0, 0.92, 0.8, 0.5, 0, 1.3, av.shirt);
    limb(-0.62, 1.32, 0, 0.3, 0.78, 0.36, -swing * 0.9 - armLift, 1.68, av.skin);
    limb(0.62, 1.32, 0, 0.3, 0.78, 0.36, swing * 0.9 - armLift, 1.68, av.skin);
    limb(0, 1.98, 0, 0.6, 0.56, 0.6, 0, 1.98, av.skin);
    const head = M.chain(base, M.T(0, 1.98, 0));
    for (const k of ['face', 'hat']) {
      const item = av[k] && NB.Items.byId[av[k]];
      if (!item) continue;
      for (const bx of item.boxes) {
        r.box(M.chain(head, M.T(bx.p[0], bx.p[1], bx.p[2]), M.S(bx.s[0], bx.s[1], bx.s[2])), hex(bx.c), { glow: bx.glow, studs: false });
      }
    }
  }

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

  NB.Avatar = { draw, Trail };
})(window);
