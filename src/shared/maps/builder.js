// Bausteine fuer Karten als reine Daten (ohne three.js): Quader, Waende mit Oeffnungen, Einrichtung.
// Jede Karte rechnet im eigenen Planmass (px nach Osten, py nach Norden) und gibt W/Z fuer die Welt vor.

export function rng(seed) {
  let a = seed >>> 0;
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

export const KIND = {
  wall: { col: true, solid: true, see: true, vis: true },
  floor: { col: true, solid: true, see: true, vis: true },
  prop: { col: true, solid: true, see: true, vis: true },
  wood: { col: true, solid: false, see: true, vis: true },
  bush: { col: false, solid: false, see: true, vis: false },
  fence: { col: true, solid: false, see: false, vis: false },
  rail: { col: true, solid: false, see: false, vis: true },
  bound: { col: true, solid: false, see: false, vis: false },
  ghost: { col: true, solid: true, see: true, vis: false },
  ghostwood: { col: true, solid: false, see: true, vis: false },
  deco: { col: false, solid: false, see: false, vis: true },
};

export function makeBuilder(W, Z) {
  const BOXES = [], PROPS = [], WALLS = [];
  function pbox(px0, py0, px1, py1, y0, y1, mat, kind = 'wall', extra = null) {
    const b = {
      min: [Math.min(W(px0), W(px1)), y0, Math.min(Z(py0), Z(py1))],
      max: [Math.max(W(px0), W(px1)), y1, Math.max(Z(py0), Z(py1))],
      mat, kind, ...KIND[kind],
    };
    if (extra) Object.assign(b, extra);
    BOXES.push(b);
    return b;
  }
  function wall(axis, c, a, b, y0, top, t, mat, { holes = [], crown = null, seed = 1, kind = 'wall' } = {}) {
    WALLS.push({ axis, c, a, b, y0, top, t, mat, holes, kind, crown: !!crown });
    const r = rng(seed);
    const cuts = new Set([a, b]);
    for (const [h0, h1] of holes) { cuts.add(Math.max(a, h0)); cuts.add(Math.min(b, h1)); }
    if (crown) for (let s = a + 0.6 + r() * 0.8; s < b - 0.3; s += 0.7 + r() * 1.1) cuts.add(s);
    const xs = [...cuts].filter((v) => v >= a && v <= b).sort((p, q) => p - q);
    for (let i = 0; i < xs.length - 1; i++) {
      const s0 = xs[i], s1 = xs[i + 1];
      if (s1 - s0 < 0.01) continue;
      const mid = (s0 + s1) / 2;
      const colTop = crown ? crown[0] + r() * (crown[1] - crown[0]) : top;
      const opens = holes.filter(([h0, h1]) => mid > h0 && mid < h1).map(([, , u, o]) => [u, o]).sort((p, q) => p[0] - q[0]);
      let y = y0;
      const segs = [];
      for (const [u, o] of opens) { if (u > y) segs.push([y, Math.min(u, colTop)]); y = Math.max(y, o); }
      if (colTop > y) segs.push([y, colTop]);
      for (const [u, o] of segs) {
        if (o - u < 0.02) continue;
        if (axis === 'x') pbox(s0, c - t / 2, s1, c + t / 2, u, o, mat, kind);
        else pbox(c - t / 2, s0, c + t / 2, s1, u, o, mat, kind);
      }
    }
  }
  function prop(id, px0, py0, px1, py1, y0, h, kind = 'ghost', mat = null) {
    const b = pbox(px0, py0, px1, py1, y0, y0 + h, mat, mat ? (kind === 'ghost' ? 'prop' : kind === 'ghostwood' ? 'wood' : kind) : kind);
    PROPS.push({ id, box: b });
    return b;
  }
  // gerade Treppe aus Stufen-Quadern. dir: 'x+','x-','y+','y-' (Laufrichtung im Plan)
  function stairs(px0, py0, px1, py1, yFrom, yTo, n, dir, mat = 'concrete', solid = true) {
    for (let i = 0; i < n; i++) {
      const k0 = i / n, k1 = (i + 1) / n, top = yFrom + (yTo - yFrom) * k1;
      const bot = solid ? Math.min(yFrom, top) : Math.max(Math.min(yFrom, yTo), top - 0.3);
      if (dir === 'x+') pbox(px0 + (px1 - px0) * k0, py0, px0 + (px1 - px0) * k1, py1, bot, top, mat, 'floor');
      if (dir === 'x-') pbox(px1 - (px1 - px0) * k1, py0, px1 - (px1 - px0) * k0, py1, bot, top, mat, 'floor');
      if (dir === 'y+') pbox(px0, py0 + (py1 - py0) * k0, px1, py0 + (py1 - py0) * k1, bot, top, mat, 'floor');
      if (dir === 'y-') pbox(px0, py1 - (py1 - py0) * k1, px1, py1 - (py1 - py0) * k0, bot, top, mat, 'floor');
    }
  }
  return { BOXES, PROPS, WALLS, pbox, wall, prop, stairs };
}
