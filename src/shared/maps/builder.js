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


// Treppe aus Quadern, ohne Luft zwischen den Stufen. Wird auch von ruine.js benutzt (eigener pbox).
//   Beton oder solid = true: massiver Lauf (jede Stufe als Block bis zum Boden `opt.base`, Standard = tiefster Punkt).
//     Metall + solid: gleicher Block, dazu Riffelblech-Trittplatte (iron), Wangen und Gelaender.
//   Metall + solid = false: Z-Treppe aus Stufenbloecken (Dicke = Steigung + 9 cm, damit Setzstufen und Unterseite geschlossen sind),
//     Riffelblech-Trittplatten, Wangen links/rechts, Gelaender. Darunter bleibt Platz (kein Block bis zum Boden).
//   opt: { base, rails: [seite0, seite1], wangen, post }  seite0 = kleinere Plan-Koordinate quer zum Lauf, seite1 = groessere.
export function stairsInto(pbox, px0, py0, px1, py1, yFrom, yTo, n, dir, mat = 'concrete', solid = true, opt = {}) {
  const alongX = dir === 'x+' || dir === 'x-', rev = dir === 'x-' || dir === 'y-';
  const a0 = alongX ? px0 : py0, a1 = alongX ? px1 : py1;
  const c0 = alongX ? py0 : px0, c1 = alongX ? py1 : px1;
  const run = (a1 - a0) / n, rise = (yTo - yFrom) / n;
  const metal = mat === 'metal';
  const open = metal && !solid;
  const base = opt.base ?? Math.min(yFrom, yTo);
  const rails = opt.rails || (metal ? [true, true] : [false, false]);
  const wangen = opt.wangen ?? metal;
  const box = (s0, s1, d0, d1, y0, y1, m, k = 'floor') => (alongX ? pbox(s0, d0, s1, d1, y0, y1, m, k) : pbox(d0, s0, d1, s1, y0, y1, m, k));
  const seg = (i) => (rev ? [a1 - run * (i + 1), a1 - run * i] : [a0 + run * i, a0 + run * (i + 1)]);
  const T = rise + 0.09, PL = 0.05;                              // Dicke des Stufenbandes, Dicke der Trittplatte
  for (let i = 0; i < n; i++) {
    const [s0, s1] = seg(i), top = yFrom + rise * (i + 1);
    if (open) {
      box(s0, s1, c0, c1, Math.max(yFrom - 0.02, top - T), top - PL, 'metal');
      box(s0, s1, c0, c1, top - PL, top, 'iron');
    } else if (metal) {
      box(s0, s1, c0, c1, base, top - PL, 'metal');
      box(s0, s1, c0, c1, top - PL, top, 'iron');
    } else box(s0, s1, c0, c1, base, top, mat);
    if (wangen) for (const [d0, d1] of [[c0, c0 + 0.05], [c1 - 0.05, c1]]) box(s0, s1, d0, d1, Math.max(yFrom - 0.02, top - T - 0.04), top + 0.05, 'metal');
  }
  // Gelaender: Handlauf entlang der Nasenlinie (zwei Stuecke je Stufe), Mittelstange je Stufe, Pfosten an Anfang, Ende und jeder zweiten Stufe
  const line = (t) => yFrom + rise + (yTo - yFrom) * t;           // Hoehe der Stufenvorderkanten bei Laufanteil t (0 = unten)
  const pos = (t) => (rev ? a1 - (a1 - a0) * t : a0 + (a1 - a0) * t);
  const span = (t0, t1) => { const u = pos(t0), v = pos(t1); return [Math.min(u, v), Math.max(u, v)]; };
  [[c0, c0 + 0.05], [c1 - 0.05, c1]].forEach(([d0, d1], k) => {
    if (!rails[k]) return;
    for (let i = 0; i < n; i++) {
      for (const h of [0, 1]) {
        const t0 = (i + h * 0.5) / n, t1 = (i + h * 0.5 + 0.5) / n, y = line((t0 + t1) / 2) + 0.9;
        const [s0, s1] = span(t0, t1);
        box(s0, s1, d0, d1, y - 0.025, y + 0.025, 'metal', 'rail');
      }
      const [s0, s1] = span(i / n, (i + 1) / n), ym = line((i + 0.5) / n) + 0.45;
      box(s0, s1, d0, d1, ym - 0.015, ym + 0.015, 'metal', 'rail');
      if (i % 2 === 0) { const [p0] = span(i / n, i / n + 0.02); box(p0 - 0.02, p0 + 0.02, d0, d1, yFrom + rise * i, line(i / n) + 0.93, 'metal', 'rail'); }
    }
    const [e0] = span(1, 1);
    box(e0 - 0.02, e0 + 0.02, d0, d1, yTo - 0.3, yTo + 0.93, 'metal', 'rail');
  });
}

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
        const ex = crown && o === colTop ? { crown: true } : null;      // oberstes Stueck einer abgebrochenen Mauer (Brocken in Dress.js)
      if (axis === 'x') pbox(s0, c - t / 2, s1, c + t / 2, u, o, mat, kind, ex);
        else pbox(c - t / 2, s0, c + t / 2, s1, u, o, mat, kind, ex);
      }
    }
  }
  function prop(id, px0, py0, px1, py1, y0, h, kind = 'ghost', mat = null) {
    const b = pbox(px0, py0, px1, py1, y0, y0 + h, mat, mat ? (kind === 'ghost' ? 'prop' : kind === 'ghostwood' ? 'wood' : kind) : kind);
    PROPS.push({ id, box: b });
    return b;
  }
  // gerade Treppe. dir: 'x+','x-','y+','y-' (Laufrichtung im Plan, aufwaerts). Siehe stairsInto.
  function stairs(px0, py0, px1, py1, yFrom, yTo, n, dir, mat = 'concrete', solid = true, opt = {}) {
    stairsInto(pbox, px0, py0, px1, py1, yFrom, yTo, n, dir, mat, solid, opt);
  }
  return { BOXES, PROPS, WALLS, pbox, wall, prop, stairs };
}
