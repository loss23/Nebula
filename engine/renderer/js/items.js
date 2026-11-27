// Shop catalog + avatar rules, shared by the engine, the website and the server.
// Hat and face boxes are in head space: origin at the head's centre, +z is the face, units are studs.
(function (root) {
  // classic brick colours: what the avatar editor offers for skin, shirt and pants
  const PALETTE = ['#f2f3f3', '#e5e4df', '#a3a2a5', '#635f62', '#1b2a35', '#c4281c', '#7b2e2f', '#da8541',
    '#f5cd30', '#fdea8d', '#a4bd47', '#4b974b', '#287f47', '#55a5af', '#9fc3e9', '#0d69ac',
    '#002060', '#6b327c', '#e8bac8', '#ff66cc', '#7c5c46', '#d7c59a', '#ccaa88', '#8a6d5a'];
  const K = '#1a1c2c';
  const b = (x, y, z, sx, sy, sz, c, glow) => ({ p: [x, y, z], s: [sx, sy, sz], c, glow: glow || 0 });

  const ITEMS = [
    // faces
    { id: 'face-smile', kind: 'face', name: 'Smile', price: 0, boxes: [
      b(-0.13, 0.04, 0.31, 0.08, 0.12, 0.03, K), b(0.13, 0.04, 0.31, 0.08, 0.12, 0.03, K),
      b(0, -0.13, 0.31, 0.2, 0.05, 0.03, K), b(-0.12, -0.1, 0.31, 0.05, 0.05, 0.03, K), b(0.12, -0.1, 0.31, 0.05, 0.05, 0.03, K)] },
    { id: 'face-wow', kind: 'face', name: 'Wow', price: 40, boxes: [
      b(-0.13, 0.06, 0.31, 0.1, 0.15, 0.03, K), b(0.13, 0.06, 0.31, 0.1, 0.15, 0.03, K), b(0, -0.14, 0.31, 0.1, 0.1, 0.03, K)] },
    { id: 'face-shades', kind: 'face', name: 'Cool Shades', price: 75, boxes: [
      b(0, 0.05, 0.31, 0.52, 0.06, 0.03, K), b(-0.13, 0.02, 0.32, 0.18, 0.12, 0.03, K), b(0.13, 0.02, 0.32, 0.18, 0.12, 0.03, K),
      b(0.03, -0.13, 0.31, 0.18, 0.05, 0.03, K)] },
    { id: 'face-visor', kind: 'face', name: 'Space Visor', price: 120, boxes: [
      b(0, 0.02, 0.31, 0.52, 0.22, 0.04, '#73eff7', 0.5)] },
    { id: 'face-robot', kind: 'face', name: 'Robot', price: 150, boxes: [
      b(-0.13, 0.05, 0.31, 0.12, 0.12, 0.03, '#b13e53', 0.7), b(0.13, 0.05, 0.31, 0.12, 0.12, 0.03, '#b13e53', 0.7),
      b(0, -0.14, 0.31, 0.32, 0.08, 0.03, '#94b0c2')] },
    // hats
    { id: 'hat-cap', kind: 'hat', name: 'Blue Cap', price: 50, boxes: [
      b(0, 0.34, 0, 0.64, 0.14, 0.64, '#3b5dc9'), b(0, 0.29, 0.4, 0.6, 0.05, 0.32, '#29366f')] },
    { id: 'hat-antenna', kind: 'hat', name: 'Antenna', price: 60, boxes: [
      b(0, 0.5, 0, 0.06, 0.42, 0.06, '#94b0c2'), b(0, 0.75, 0, 0.16, 0.16, 0.16, '#b13e53', 0.6)] },
    { id: 'hat-cone', kind: 'hat', name: 'Traffic Cone', price: 80, boxes: [
      b(0, 0.34, 0, 0.66, 0.08, 0.66, '#ef7d57'), b(0, 0.52, 0, 0.44, 0.28, 0.44, '#ef7d57'),
      b(0, 0.56, 0, 0.46, 0.08, 0.46, '#f4f4f4'), b(0, 0.76, 0, 0.24, 0.2, 0.24, '#ef7d57')] },
    { id: 'hat-tophat', kind: 'hat', name: 'Top Hat', price: 150, boxes: [
      b(0, 0.32, 0, 0.86, 0.06, 0.86, K), b(0, 0.62, 0, 0.56, 0.56, 0.56, K), b(0, 0.42, 0, 0.58, 0.1, 0.58, '#b13e53')] },
    { id: 'hat-viking', kind: 'hat', name: 'Viking Helm', price: 250, boxes: [
      b(0, 0.36, 0, 0.68, 0.2, 0.68, '#94b0c2'), b(-0.42, 0.42, 0, 0.18, 0.12, 0.12, '#f4f4f4'), b(0.42, 0.42, 0, 0.18, 0.12, 0.12, '#f4f4f4'),
      b(-0.5, 0.58, 0, 0.1, 0.22, 0.1, '#f4f4f4'), b(0.5, 0.58, 0, 0.1, 0.22, 0.1, '#f4f4f4')] },
    { id: 'hat-wizard', kind: 'hat', name: 'Wizard Hat', price: 300, boxes: [
      b(0, 0.32, 0, 0.92, 0.06, 0.92, '#29366f'), b(0, 0.5, 0, 0.56, 0.3, 0.56, '#29366f'), b(0, 0.76, 0, 0.36, 0.24, 0.36, '#29366f'),
      b(0.06, 0.96, 0, 0.18, 0.18, 0.18, '#29366f'), b(0, 0.5, 0.29, 0.12, 0.12, 0.03, '#ffcd75', 0.6)] },
    { id: 'hat-halo', kind: 'hat', name: 'Halo', price: 400, boxes: [
      b(0, 0.62, -0.3, 0.6, 0.06, 0.08, '#ffcd75', 0.8), b(0, 0.62, 0.3, 0.6, 0.06, 0.08, '#ffcd75', 0.8),
      b(-0.3, 0.62, 0, 0.08, 0.06, 0.6, '#ffcd75', 0.8), b(0.3, 0.62, 0, 0.08, 0.06, 0.6, '#ffcd75', 0.8)] },
    { id: 'hat-crown', kind: 'hat', name: 'Crown', price: 500, boxes: [
      b(0, 0.36, 0, 0.66, 0.16, 0.66, '#ffcd75', 0.2), b(-0.26, 0.52, -0.26, 0.14, 0.18, 0.14, '#ffcd75', 0.2),
      b(0.26, 0.52, -0.26, 0.14, 0.18, 0.14, '#ffcd75', 0.2), b(-0.26, 0.52, 0.26, 0.14, 0.18, 0.14, '#ffcd75', 0.2),
      b(0.26, 0.52, 0.26, 0.14, 0.18, 0.14, '#ffcd75', 0.2), b(0, 0.36, 0.34, 0.12, 0.1, 0.04, '#b13e53', 0.5)] },
    // trails
    { id: 'trail-ghost', kind: 'trail', name: 'Ghost Trail', price: 150, colors: ['#94b0c2', '#f4f4f4'] },
    { id: 'trail-sparkle', kind: 'trail', name: 'Sparkle Trail', price: 200, colors: ['#ffcd75', '#73eff7', '#f4f4f4'] },
    { id: 'trail-ember', kind: 'trail', name: 'Ember Trail', price: 250, colors: ['#ef7d57', '#b13e53', '#ffcd75'] },
    { id: 'trail-rainbow', kind: 'trail', name: 'Rainbow Trail', price: 600, colors: ['#b13e53', '#ef7d57', '#ffcd75', '#a7f070', '#41a6f6', '#5d275d'] },
  ];
  const byId = Object.fromEntries(ITEMS.map(i => [i.id, i]));
  const DEFAULT_AVATAR = { skin: '#f5cd30', shirt: '#0d69ac', pants: '#a4bd47', face: 'face-smile', hat: null, trail: null };
  const FREE = ITEMS.filter(i => i.price === 0).map(i => i.id);

  // Keep only values that are valid and owned; anything else falls back to the default.
  function sanitizeAvatar(cfg, owned) {
    const have = new Set([...(owned || []), ...FREE]);
    const out = Object.assign({}, DEFAULT_AVATAR);
    if (!cfg || typeof cfg !== 'object') return out;
    for (const k of ['skin', 'shirt', 'pants']) if (PALETTE.includes(cfg[k])) out[k] = cfg[k];
    for (const k of ['face', 'hat', 'trail']) {
      const v = cfg[k];
      if (v === null && k !== 'face') out[k] = null;
      else if (typeof v === 'string' && byId[v] && byId[v].kind === k && have.has(v)) out[k] = v;
    }
    return out;
  }

  const api = { PALETTE, ITEMS, byId, DEFAULT_AVATAR, FREE, sanitizeAvatar };
  root.NB = root.NB || {};
  root.NB.Items = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
