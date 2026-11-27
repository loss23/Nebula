// In-game HUD, classic style: a menu bar top-left, a player-stats board top-right,
// big outlined banner text in the middle and a controls hint at the bottom. Plain DOM, updated only on change.
(function (root) {
  const NB = root.NB;
  const fmt = t => {
    const m = Math.floor(t / 60), s = t - m * 60;
    return `${m}:${s < 10 ? '0' : ''}${s.toFixed(1)}`;
  };
  let els = null, last = {};
  const set = (k, el, v) => { if (last[k] !== v) { last[k] = v; el.textContent = v; } };

  function mount(container) {
    container.innerHTML = `
      <div class="hud-bar"><button data-act="menu">Menu</button><button data-act="reset">Reset</button><button data-act="help">Help</button><span class="hud-title"></span></div>
      <table class="hud-board"><thead><tr><th>Player</th><th class="hud-stat-name">Stage</th><th>Wipeouts</th></tr></thead>
        <tbody><tr><td class="hud-name"></td><td class="hud-stat"></td><td class="hud-deaths"></td></tr></tbody>
        <tfoot><tr><td colspan="3"><span class="hud-goal"></span><span class="hud-time"></span></td></tr></tfoot></table>
      <div class="hud-meter"><i></i></div>
      <div class="hud-banner"></div>
      <div class="hud-hint"></div>
      <div class="hud-flash"></div>
      <div class="hud-help" hidden><h3>Controls</h3>
        <p><b>W A S D</b> move &nbsp; <b>Space</b> jump (hold for higher)</p>
        <p><b>Right-drag</b> or <b>Q / E</b> turn the camera &nbsp; <b>Mouse wheel</b> zoom</p>
        <p><b>R</b> reset character &nbsp; <b>M</b> mute &nbsp; <b>Esc</b> menu</p>
        <p class="hud-help-mode"></p><button data-act="help">Close</button></div>`;
    els = {};
    for (const k of ['title', 'name', 'stat-name', 'stat', 'deaths', 'goal', 'time', 'meter', 'banner', 'hint', 'flash', 'help', 'help-mode'])
      els[k] = container.querySelector('.hud-' + k);
    last = {};
  }

  const MODE_HELP = {
    race: 'Goal: reach the gold finish arch. Green flags are checkpoints.',
    collect: 'Goal: collect the coins. Spinning gold blocks are coins.',
    survive: 'Goal: stay alive until the timer fills. Dying restarts the count.',
  };

  function update(state) {
    if (!els) return;
    const { world: w, game, banner, player, hint, flash } = state;
    set('title', els.title, game.title);
    set('name', els.name, player || 'Guest');
    let statName = 'Stage', stat = `${Math.max(0, w.checkpoint + 1)}/${w.checkpoints.length}`, goal = '';
    if (w.mode === 'collect') { statName = 'Coins'; stat = `${w.coins}/${w.goal}`; goal = 'Collect the coins'; }
    else if (w.mode === 'survive') { statName = 'Survived'; stat = `${Math.floor(w.streak)}s`; goal = `Survive ${w.goal}s`; }
    else { goal = w.coinsTotal ? `Coins ${w.coins}/${w.coinsTotal}` : 'Reach the finish'; }
    set('stat-name', els['stat-name'], statName);
    set('stat', els.stat, stat);
    set('deaths', els.deaths, String(w.deaths));
    set('goal', els.goal, goal);
    set('time', els.time, fmt(w.finished ? w.finishTime : w.time));
    const pct = w.mode === 'survive' ? Math.min(100, (w.streak / w.goal) * 100) : -1;
    if (last.pct !== Math.round(pct)) {
      last.pct = Math.round(pct);
      els.meter.hidden = pct < 0;
      els.meter.firstChild.style.width = pct + '%';
    }
    set('banner', els.banner, banner && banner.t > 0 ? banner.text : '');
    els.banner.style.opacity = banner && banner.t > 0 ? Math.min(1, banner.t * 3) : 0;
    els.banner.style.color = (banner && banner.color) || '#fff';
    set('hint', els.hint, hint || '');
    els.flash.style.opacity = flash > 0 ? Math.min(0.6, flash * 2) : 0;
    set('help-mode', els['help-mode'], MODE_HELP[w.mode]);
  }

  function toggleHelp(on) { if (els) els.help.hidden = on == null ? !els.help.hidden : !on; return els && !els.help.hidden; }

  NB.HUD = { mount, update, fmt, toggleHelp };
})(window);
