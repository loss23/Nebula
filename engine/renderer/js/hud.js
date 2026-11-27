// HUD drawn with the 5x7 bitmap font onto a low-res 2D canvas, so text stays pixel-crisp.
(function (root) {
  const NB = root.NB;

  function text(ctx, str, x, y, opts) {
    const s = (opts && opts.scale) || 1, color = (opts && opts.color) || '#f4f4f4';
    const shadow = !(opts && opts.shadow === false);
    const align = (opts && opts.align) || 'left';
    str = String(str).toUpperCase();
    const w = str.length * 6 * s - s;
    if (align === 'center') x -= Math.floor(w / 2);
    if (align === 'right') x -= w;
    const pass = (ox, oy, col) => {
      ctx.fillStyle = col;
      for (let i = 0; i < str.length; i++) {
        const g = NB.FONT[str[i]] || NB.FONT['?'];
        for (let r = 0; r < 7; r++) for (let c = 0; c < 5; c++)
          if (g[r] & (1 << (4 - c))) ctx.fillRect(x + ox + (i * 6 + c) * s, y + oy + r * s, s, s);
      }
    };
    if (shadow) pass(s, s, '#1a1c2c');
    pass(0, 0, color);
    return w;
  }

  function panel(ctx, x, y, w, h) {
    ctx.fillStyle = '#1a1c2c'; ctx.fillRect(x, y, w, h);
    ctx.fillStyle = '#333c57'; ctx.fillRect(x + 1, y + 1, w - 2, h - 2);
    ctx.fillStyle = '#1a1c2c'; ctx.fillRect(x + 2, y + 2, w - 4, h - 4);
  }

  const fmt = t => {
    const m = Math.floor(t / 60), s = t - m * 60;
    return `${m}:${s < 10 ? '0' : ''}${s.toFixed(2)}`;
  };

  function draw(ctx, w, h, state) {
    ctx.clearRect(0, 0, w, h);
    const { world, game, banner } = state;
    // top-left: title + checkpoint
    panel(ctx, 4, 4, 132, 30);
    text(ctx, game.title, 10, 9, { color: game.theme.accent });
    const total = world.checkpoints.length;
    text(ctx, `FLAG ${Math.max(0, world.checkpoint + 1)}/${total}`, 10, 21, { color: '#94b0c2' });
    // top-right: timer + deaths
    panel(ctx, w - 100, 4, 96, 30);
    text(ctx, fmt(world.finished ? world.finishTime : world.time), w - 10, 9, { align: 'right' });
    text(ctx, `X ${world.deaths}`, w - 10, 21, { align: 'right', color: '#ef7d57' });
    if (banner && banner.t > 0) {
      const a = Math.min(1, banner.t * 3);
      ctx.globalAlpha = a;
      text(ctx, banner.text, Math.floor(w / 2), Math.floor(h * 0.28), { align: 'center', scale: 2, color: banner.color || '#ffcd75' });
      ctx.globalAlpha = 1;
    }
    if (state.hint) text(ctx, state.hint, Math.floor(w / 2), h - 14, { align: 'center', color: '#94b0c2' });
  }

  NB.HUD = { draw, text, panel, fmt };
})(window);
