// Chiptune audio: square/triangle blips for game events and a small looping tune per game.
(function (root) {
  let ctx = null, master = null, musicGain = null, musicTimer = null, muted = false;

  function ensure() {
    if (ctx) return ctx;
    const AC = root.AudioContext || root.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    master = ctx.createGain(); master.gain.value = 0.18; master.connect(ctx.destination);
    musicGain = ctx.createGain(); musicGain.gain.value = 0.5; musicGain.connect(master);
    return ctx;
  }

  function tone(freq, dur, type, when, dest, vol, slide) {
    const c = ensure(); if (!c) return;
    const t = (when || c.currentTime);
    const o = c.createOscillator(), g = c.createGain();
    o.type = type || 'square';
    o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(slide, t + dur);
    g.gain.setValueAtTime(vol || 0.6, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(dest || master);
    o.start(t); o.stop(t + dur + 0.02);
  }

  const SFX = {
    jump: () => tone(330, 0.12, 'square', 0, 0, 0.5, 660),
    doublejump: () => tone(500, 0.12, 'square', 0, 0, 0.5, 990),
    land: () => tone(120, 0.05, 'triangle', 0, 0, 0.5),
    bounce: () => tone(200, 0.25, 'square', 0, 0, 0.5, 900),
    death: () => tone(400, 0.4, 'sawtooth', 0, 0, 0.5, 60),
    checkpoint: () => { const c = ensure(); if (!c) return; [523, 659, 784].forEach((f, i) => tone(f, 0.12, 'square', c.currentTime + i * 0.07)); },
    finish: () => { const c = ensure(); if (!c) return; [523, 659, 784, 1047, 784, 1047].forEach((f, i) => tone(f, 0.16, 'square', c.currentTime + i * 0.09)); },
    click: () => tone(880, 0.04, 'square', 0, 0, 0.3),
    break: () => { const c = ensure(); if (!c) return; [520, 380, 610, 300, 450, 260].forEach((f, i) => tone(f, 0.07, 'square', c.currentTime + i * 0.035, 0, 0.35, f * 0.6)); },
    coin: () => { const c = ensure(); if (!c) return; tone(988, 0.06, 'square', c.currentTime, 0, 0.4); tone(1319, 0.14, 'square', c.currentTime + 0.06, 0, 0.4); },
    boost: () => tone(220, 0.3, 'sawtooth', 0, 0, 0.4, 880),
    teleport: () => tone(1200, 0.35, 'triangle', 0, 0, 0.5, 150),
    button: () => { const c = ensure(); if (!c) return; tone(300, 0.06, 'square', c.currentTime, 0, 0.5); tone(450, 0.1, 'square', c.currentTime + 0.07, 0, 0.5); },
  };

  // music: { root: midi note, scale: [semitones], bpm }
  function startMusic(m) {
    stopMusic();
    const c = ensure(); if (!c || !m) return;
    const hz = n => 440 * Math.pow(2, (n - 69) / 12);
    const scale = m.scale || [0, 3, 5, 7, 10];
    const step = 60 / (m.bpm || 132) / 2;
    const bass = [0, 0, 5, 3];
    const arp = [0, 2, 4, 2, 1, 3, 4, 3];
    let i = 0, next = c.currentTime + 0.1;
    musicTimer = setInterval(() => {
      while (next < c.currentTime + 0.25) {
        const bar = Math.floor(i / 8) % 4;
        const deg = (arp[i % 8] + bass[bar]) % scale.length;
        const oct = Math.floor((arp[i % 8] + bass[bar]) / scale.length);
        tone(hz(m.root + 12 + scale[deg] + oct * 12), step * 0.9, 'square', next, musicGain, 0.22);
        if (i % 4 === 0) tone(hz(m.root - 12 + scale[bass[bar] % scale.length]), step * 3.6, 'triangle', next, musicGain, 0.5);
        next += step; i++;
      }
    }, 60);
  }
  function stopMusic() { if (musicTimer) clearInterval(musicTimer); musicTimer = null; }

  function setMuted(v) { muted = v; ensure(); if (master) master.gain.value = v ? 0 : 0.18; }

  root.NB.Audio = {
    play: name => { if (!muted && SFX[name]) SFX[name](); },
    startMusic, stopMusic, setMuted,
    isMuted: () => muted,
    unlock: () => { const c = ensure(); if (c && c.state === 'suspended') c.resume(); },
  };
})(window);
