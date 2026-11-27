// In-game HUD, 2016 style: a menu button and chat toggle top-left, a chat window under them,
// the player list top-right, name tags + chat bubbles over heads, emote buttons, banners.
// Plain DOM; text is always set with textContent.
(function (root) {
  const NB = root.NB;
  const fmt = t => { const m = Math.floor(t / 60), s = t - m * 60; return `${m}:${s < 10 ? '0' : ''}${s.toFixed(1)}`; };
  const NAME_COLORS = ['#fd2943', '#01a2ff', '#02b857', '#a75ec9', '#f5a623', '#e8a2ff', '#ff6b18', '#d7c59a'];
  const nameColor = n => { let h = 0; for (const c of String(n)) h = (h * 31 + c.charCodeAt(0)) | 0; return NAME_COLORS[Math.abs(h) % NAME_COLORS.length]; };
  let els = null, last = {}, opts = {}, tags = new Map();
  const set = (k, el, v) => { if (last[k] !== v) { last[k] = v; el.textContent = v; } };

  function mount(container, o) {
    opts = o || {};
    const hang = opts.mode === 'hangout';
    container.innerHTML = `
      <div class="h-top"><button class="h-icon" data-act="menu" aria-label="Menu"><i></i><i></i><i></i></button>
        <button class="h-icon h-chaticon" data-act="chat" aria-label="Toggle chat">Chat</button>
        <button class="h-pill" data-act="reset">Reset</button><button class="h-pill" data-act="help">Help</button></div>
      <div class="h-chat"><div class="h-log" aria-live="polite"></div>
        <input class="h-input" maxlength="120" placeholder="To chat click here or press &quot;/&quot; key" aria-label="Chat message" autocomplete="off"></div>
      <div class="h-list"><div class="h-list-head"><span class="h-title"></span><span class="h-statname"></span></div><div class="h-rows"></div><div class="h-foot"><span class="h-goal"></span><span class="h-time"></span></div></div>
      <div class="h-meter"><i></i></div>
      <div class="h-tags"></div>
      <div class="h-emotes"${hang ? '' : ' hidden'}><button data-emote="wave">Wave</button><button data-emote="dance">Dance</button><button data-emote="cheer">Cheer</button><button data-emote="sit">Sit</button></div>
      <div class="h-banner"></div>
      <div class="h-hint"></div>
      <div class="h-flash"></div>
      <div class="h-help" hidden><h3>Controls</h3>
        <p><b>W A S D</b> move &nbsp; <b>Space</b> jump</p>
        <p><b>Right-drag</b> or <b>Q / E</b> turn the camera &nbsp; <b>Wheel</b> zoom</p>
        <p><b>/</b> chat &nbsp; <b>/e dance</b>, <b>/e wave</b>, <b>/e cheer</b>, <b>/e sit</b> emotes</p>
        <p><b>R</b> reset character &nbsp; <b>M</b> mute &nbsp; <b>Esc</b> menu</p>
        <p class="h-helpmode"></p><button data-act="help">Close</button></div>`;
    els = {};
    for (const k of ['chat', 'log', 'input', 'list', 'title', 'statname', 'rows', 'goal', 'time', 'meter', 'tags', 'banner', 'hint', 'flash', 'help', 'helpmode'])
      els[k] = container.querySelector('.h-' + k);
    last = {}; tags = new Map();
    els.chat.hidden = !hang && !opts.chat;
    els.input.addEventListener('keydown', e => {
      e.stopPropagation();
      if (e.key === 'Enter') { const v = els.input.value.trim(); els.input.value = ''; els.input.blur(); if (v && opts.onChat) opts.onChat(v); }
      if (e.key === 'Escape') { els.input.value = ''; els.input.blur(); }
    });
    els.input.addEventListener('keyup', e => e.stopPropagation());
  }

  const MODE_HELP = {
    race: 'Goal: reach the gold finish arch. Green flags are checkpoints.',
    collect: 'Goal: collect the coins. Spinning gold blocks are coins.',
    survive: 'Goal: stay alive until the timer fills. Dying restarts the count.',
    hangout: 'Hang out: explore, chat and use emotes. There is no goal.',
  };

  // state: { world, game, banner, player, others: [names], hint, flash }
  function update(state) {
    if (!els) return;
    const { world: w, game, banner, player, hint, flash } = state;
    set('title', els.title, game.title);
    let statName = 'Stage', stat = `${Math.max(0, w.checkpoint + 1)}/${w.checkpoints.length}`, goal = '';
    if (w.mode === 'collect') { statName = 'Coins'; stat = `${w.coins}/${w.goal}`; goal = 'Collect the coins'; }
    else if (w.mode === 'survive') { statName = 'Survived'; stat = `${Math.floor(w.streak)}s`; goal = `Survive ${w.goal}s`; }
    else if (w.mode === 'hangout') { statName = ''; goal = `${1 + (state.others || []).length} in this server`; }
    else goal = w.coinsTotal ? `Coins ${w.coins}/${w.coinsTotal}` : 'Reach the finish';
    set('statname', els.statname, statName);
    set('goal', els.goal, goal);
    set('time', els.time, w.mode === 'hangout' ? '' : fmt(w.finished ? w.finishTime : w.time));
    const rows = [[player || 'Guest', statName ? stat : '', true], ...(state.others || []).map(n => [n, '', false])];
    const key = JSON.stringify(rows);
    if (last.rows !== key) {
      last.rows = key;
      els.rows.replaceChildren(...rows.map(([n, s, me]) => {
        const r = document.createElement('div'); r.className = 'h-row' + (me ? ' me' : '');
        const a = document.createElement('span'); a.textContent = n;
        const b = document.createElement('span'); b.textContent = s;
        r.append(a, b); return r;
      }));
    }
    const pct = w.mode === 'survive' ? Math.min(100, (w.streak / w.goal) * 100) : -1;
    if (last.pct !== Math.round(pct)) { last.pct = Math.round(pct); els.meter.hidden = pct < 0; els.meter.firstChild.style.width = pct + '%'; }
    set('banner', els.banner, banner && banner.t > 0 ? banner.text : '');
    els.banner.style.opacity = banner && banner.t > 0 ? Math.min(1, banner.t * 3) : 0;
    els.banner.style.color = (banner && banner.color) || '#fff';
    set('hint', els.hint, hint || '');
    els.flash.style.opacity = flash > 0 ? Math.min(0.5, flash * 2) : 0;
    set('helpmode', els.helpmode, MODE_HELP[w.mode]);
  }

  function chatLine(name, text, sys) {
    if (!els) return;
    const line = document.createElement('div');
    line.className = 'h-line' + (sys ? ' sys' : '');
    if (name) { const n = document.createElement('b'); n.textContent = `[${name}]: `; n.style.color = nameColor(name); line.appendChild(n); }
    line.appendChild(document.createTextNode(text));
    els.log.appendChild(line);
    while (els.log.childNodes.length > 40) els.log.firstChild.remove();
    els.log.scrollTop = els.log.scrollHeight;
  }

  // list: [{ key, name, x, y, visible, bubble, me }]; x/y in CSS px over the canvas
  function placeTags(list) {
    if (!els) return;
    const seen = new Set();
    for (const t of list) {
      seen.add(t.key);
      let el = tags.get(t.key);
      if (!el) {
        el = document.createElement('div'); el.className = 'h-tag';
        el.innerHTML = '<div class="h-bubble"></div><div class="h-name"></div>';
        els.tags.appendChild(el); tags.set(t.key, el);
      }
      el.hidden = !t.visible;
      if (!t.visible) continue;
      el.style.transform = `translate(${Math.round(t.x)}px, ${Math.round(t.y)}px) translate(-50%, -100%)`;
      const nm = el.lastChild, bb = el.firstChild;
      if (nm.textContent !== (t.me ? '' : t.name)) nm.textContent = t.me ? '' : t.name;
      const bubble = t.bubble || '';
      if (bb.textContent !== bubble) bb.textContent = bubble;
      bb.hidden = !bubble;
    }
    for (const [k, el] of tags) if (!seen.has(k)) { el.remove(); tags.delete(k); }
  }

  const focusChat = () => { if (els && !els.chat.hidden) { els.input.focus(); return true; } return false; };
  const isTyping = () => !!els && document.activeElement === els.input;
  function toggleHelp(on) { if (els) els.help.hidden = on == null ? !els.help.hidden : !on; return els && !els.help.hidden; }
  function toggleChat() { if (els) els.chat.hidden = !els.chat.hidden; }

  NB.HUD = { mount, update, fmt, toggleHelp, toggleChat, chatLine, placeTags, focusChat, isTyping, nameColor };
})(window);
