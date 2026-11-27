// Keyboard, mouse-look and gamepad, merged into one input state per frame.
(function (root) {
  const keys = new Set();
  let jumpQueued = false, resetQueued = false, lookDX = 0, lookDY = 0, zoom = 0, dragging = false;
  const scripted = { active: false, x: 0, z: 0, jump: false, jumpHeld: false, reset: false }; // test hook + HUD buttons

  addEventListener('keydown', e => {
    if (e.code === 'Space' && !e.repeat) jumpQueued = true;
    if (e.code === 'KeyR' && !e.repeat) resetQueued = true;
    keys.add(e.code);
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
  });
  addEventListener('keyup', e => keys.delete(e.code));
  addEventListener('blur', () => keys.clear());

  let attached = null;
  function attach(canvas) {
    if (attached === canvas) return;
    attached = canvas;
    canvas.addEventListener('mousedown', e => {
      if (e.button === 2) dragging = true;
    });
    addEventListener('mouseup', e => { if (e.button === 2) dragging = false; });
    canvas.addEventListener('contextmenu', e => e.preventDefault());
    canvas.addEventListener('wheel', e => { zoom += e.deltaY; e.preventDefault(); }, { passive: false });
    addEventListener('mousemove', e => {
      if (document.pointerLockElement === canvas || dragging) { lookDX += e.movementX; lookDY += e.movementY; }
    });
  }

  let padJumpWas = false;
  function poll() {
    const k = c => keys.has(c);
    let fwd = (k('KeyW') || k('ArrowUp') ? 1 : 0) - (k('KeyS') || k('ArrowDown') ? 1 : 0);
    let right = (k('KeyD') ? 1 : 0) - (k('KeyA') ? 1 : 0);
    let turn = (k('ArrowRight') || k('KeyE') ? 1 : 0) - (k('ArrowLeft') || k('KeyQ') ? 1 : 0);
    let jump = jumpQueued, jumpHeld = k('Space');
    let lx = lookDX, ly = lookDY;
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const p of pads) {
      if (!p) continue;
      const dz = v => (Math.abs(v) < 0.18 ? 0 : v);
      right += dz(p.axes[0] || 0); fwd -= dz(p.axes[1] || 0);
      lx += dz(p.axes[2] || 0) * 14; ly += dz(p.axes[3] || 0) * 10;
      const b = p.buttons[0] && p.buttons[0].pressed;
      if (b && !padJumpWas) jump = true;
      if (b) jumpHeld = true;
      padJumpWas = b;
      break;
    }
    const z = zoom, reset = resetQueued || scripted.reset;
    jumpQueued = false; resetQueued = false; scripted.reset = false; lookDX = 0; lookDY = 0; zoom = 0;
    if (scripted.active) {
      fwd = scripted.z; right = scripted.x; jump = scripted.jump; jumpHeld = scripted.jumpHeld; scripted.jump = false;
    }
    const l = Math.hypot(fwd, right);
    if (l > 1) { fwd /= l; right /= l; }
    return { fwd, right, turn, jump, jumpHeld, lookX: lx, lookY: ly, zoom: z, reset };
  }

  root.NB.Input = { attach, poll, scripted, isDown: c => keys.has(c) };
})(window);
