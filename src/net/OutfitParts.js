// Selbst gebaute Low-Poly-Teile fuer die Charakter-Cosmetics. Nichts davon ist eine fremde Datei oder ein fremdes Modell.
// Alle Masse in Metern im "Figuren-Rahmen": x = links der Figur, y = oben (Sohle = 0), z = vorn. Outfit.js rechnet das in den Bind-Rahmen des Skeletts um.
// Jedes Teil bekommt: Knochen, Klasse (fab Stoff, hard Kunststoff, metal, glass, glow), Farbe und "Rolle" (welche Kleidungsfarbe es traegt).
// Rollen: 1 Helm, 2 Weste, 3 Zubehoer, 4 Haube/Tuch. Ist fuer die Rolle "Original" gewaehlt, gilt die Standardfarbe des Teils.
import * as THREE from 'three';
import { SLOT_INDEX as S, SKIN, HAIR, PATCH_COL } from '../shared/cosmetics.js';

const STD2BIND = new THREE.Matrix4().set(1, 0, 0, 0, 0, 0, -1, 0, 0, 1, 0, -1, 0, 0, 0, 1);
const _m = new THREE.Matrix4(), _e = new THREE.Euler(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3();

// ------------------------------------------------------------------ Grundkoerper (Einheitsgroesse, Masse ueber s = [x, y, z])
const G = {
  box: new THREE.BoxGeometry(1, 1, 1),
  sph: new THREE.SphereGeometry(1, 12, 8),
  sphL: new THREE.SphereGeometry(1, 8, 6),
  capTop: (t) => new THREE.SphereGeometry(1, 14, 8, 0, Math.PI * 2, 0, t),
  shell: (p0, p1, t0, t1) => new THREE.SphereGeometry(1, 14, 8, p0, p1, t0, t1),
  cyl: (rt = 1, rb = 1, seg = 10) => new THREE.CylinderGeometry(rt, rb, 1, seg, 1, false),
  tube: (rt = 1, rb = 1, seg = 14) => new THREE.CylinderGeometry(rt, rb, 1, seg, 1, true),
  cone: (seg = 8) => new THREE.ConeGeometry(1, 1, seg),
  torus: (tube = 0.18, seg = 8, rad = 14) => new THREE.TorusGeometry(1, tube, seg, rad),
  wedge: () => { const g = new THREE.CylinderGeometry(1, 1, 1, 3); g.rotateY(Math.PI / 2); return g; },   // Prisma (Dreiecksquerschnitt)
};
// Teilkugel von vorn gesehen: Breite w (Bogenmass) um die Vorderseite, Hoehenband von t0 bis t1 (0 = oben, PI = unten)
const frontArc = (w, t0, t1) => [Math.PI / 2 - w / 2, w, t0, t1 - t0];
// Stoffteil statt Kiste: abgerundete Kanten, leicht gepolstert, grosse Flaechen mit flachen Falten. Echte Masse in Metern.
function softBox(w, h, d) {
  const min = Math.min(w, h, d), r = Math.min(0.03, min * 0.42), n = (a) => (a > 0.24 ? 5 : a > 0.2 ? 4 : 3);
  const N = [n(w), n(h), n(d)], H = [w / 2, h / 2, d / 2], g = new THREE.BoxGeometry(1, 1, 1, ...N), P = g.attributes.position, Q = g.attributes.normal;
  const v = [0, 0, 0], q = [0, 0, 0], big = Math.max(w, h) > 0.24 && min > 0.03;
  for (let i = 0; i < P.count; i++) {
    let l = 0; const face = [Q.getX(i), Q.getY(i), Q.getZ(i)], fa = face.findIndex((x) => Math.abs(x) > 0.5);
    for (let a = 0; a < 3; a++) {
      const k = Math.round((P.getComponent(i, a) + 0.5) * N[a]);      // Randstreifen genau r breit, dazwischen gleichmaessig
      v[a] = k === 0 ? -H[a] : k === N[a] ? H[a] : -H[a] + r + (2 * H[a] - 2 * r) * (k - 1) / (N[a] - 2);
      q[a] = Math.max(-H[a] + r, Math.min(H[a] - r, v[a])); v[a] -= q[a]; l += v[a] * v[a];
    }
    l = Math.sqrt(l) || 1;
    // Polster: die Mitte jeder Flaeche woelbt sich nach aussen
    let puff = 0.13 * min; for (let a = 0; a < 3; a++) if (a !== fa) puff *= 1 - (q[a] / H[a]) ** 2;
    if (big) puff += Math.sin(q[0] * 46 + q[1] * 29) * Math.sin(q[1] * 37 - q[0] * 13 + 1) * 0.0045 * (l > r * 1.2 ? 0 : 1);
    P.setXYZ(i, q[0] + v[0] / l * r + face[0] * puff, q[1] + v[1] / l * r + face[1] * puff, q[2] + v[2] / l * r + face[2] * puff);
    Q.setXYZ(i, v[0] / l, v[1] / l, v[2] / l);
  }
  return g;
}
const cache = new Map();
const geo = (key, make) => { let g = cache.get(key); if (!g) { g = make(); cache.set(key, g); } return g; };

// Bind-Rahmen: x links, y = -(z vorn), z = Hoehe. Nach aussen hin zurueckbiegen, wie eine echte Weste um den Brustkorb
function wrapTorso(g) {
  const P = g.attributes.position, n = g.attributes.normal, K = 1.15;
  for (let i = 0; i < P.count; i++) {
    const x = Math.max(-0.2, Math.min(0.2, P.getX(i))), s = P.getY(i) < 0 ? 1 : -1;
    P.setY(i, P.getY(i) + s * K * x * x);
    const nx = n.getX(i), ny = n.getY(i), nz = n.getZ(i), t = -s * 2 * K * x * ny, l = Math.hypot(nx + t, ny, nz) || 1;
    n.setXYZ(i, (nx + t) / l, ny / l, nz / l);
  }
}

export class Parts {
  constructor(ctx) { this.items = []; this.ctx = ctx; }
  // bone: Knochenname, cls: Klasse, g: Grundkoerper, o: { p, r, s, c, role, sh, flat }
  put(bone, cls, g, o = {}) {
    const p = o.p || [0, 0, 0], r = o.r || [0, 0, 0], s = o.s || [1, 1, 1];
    _e.set(r[0], r[1], r[2], o.ord || 'YXZ'); _q.setFromEuler(_e); _p.set(p[0], p[1], p[2]); _s.set(s[0], s[1], s[2]);
    _m.compose(_p, _q, _s).premultiply(STD2BIND);
    let gg = g.index ? g.toNonIndexed() : g.clone();
    gg.applyMatrix4(_m);
    if (o.wrap) wrapTorso(gg);
    if (o.flat) gg.computeVertexNormals();
    this.items.push({ bone, cls, geo: gg, c: o.c || '#2a2d30', role: o.role || 0, sh: o.sh ?? 1, op: o.op ?? 0.5 });
    return this;
  }
  box(bone, cls, s, p, c, o = {}) {
    // Stoff ab Fingerdicke: gepolstert statt kantig. Teile vorn auf der Brust folgen der Rundung des Oberkoerpers.
    const wrap = cls === 'fab' && bone === 'Spine2' && !o.r && s[0] < 0.4 && s[2] < 0.12 && Math.abs(p[2]) > 0.17 && (o.role !== 3 || p[2] > 0);
    if (cls === 'fab' && Math.min(...s) >= 0.034 && Math.max(...s) >= 0.1 && [...s].sort((a, b) => a - b)[1] >= 0.04) return this.put(bone, cls, geo('soft' + s.join('_'), () => softBox(...s)), { ...o, s: [1, 1, 1], p, c, wrap });
    return this.put(bone, cls, wrap && s[0] > 0.15 ? geo('boxw', () => new THREE.BoxGeometry(1, 1, 1, 6, 1, 1)) : G.box, { ...o, s, p, c, wrap });
  }
  cyl(bone, cls, rt, rb, h, p, c, o = {}) { const seg = o.seg || 10; return this.put(bone, cls, geo('cyl' + rt + '_' + rb + '_' + seg, () => G.cyl(rt, rb, seg)), { ...o, s: o.s || [1, h, 1], p, c, flat: o.flat ?? seg <= 8 }); }
  // Zylinder mit Achse entlang x (ax='x') oder z (ax='z'): Laenge len, Radius r
  rod(bone, cls, ax, r, len, p, c, o = {}) {
    const rot = ax === 'x' ? [0, 0, Math.PI / 2] : ax === 'z' ? [Math.PI / 2, 0, 0] : [0, 0, 0];
    const k = ax === 'x' ? [r, len, r] : ax === 'z' ? [r, len, r] : [r, len, r];
    const rr = o.r ? [rot[0] + o.r[0], rot[1] + o.r[1], rot[2] + o.r[2]] : rot;
    return this.cyl(bone, cls, o.rt ?? 1, o.rb ?? 1, 1, p, c, { ...o, s: k, r: rr });
  }
  tube(bone, cls, rt, rb, h, p, c, o = {}) { return this.put(bone, cls, geo('tube' + rt + '_' + rb, () => G.tube(rt, rb, o.seg || 14)), { ...o, s: o.s || [1, h, 1], p, c }); }
  sph(bone, cls, s, p, c, o = {}) { return this.put(bone, cls, o.low ? G.sphL : G.sph, { ...o, s, p, c }); }
  cap(bone, cls, t, s, p, c, o = {}) { return this.put(bone, cls, geo('cap' + t, () => G.capTop(t)), { ...o, s, p, c }); }
  shell(bone, cls, a, s, p, c, o = {}) { return this.put(bone, cls, geo('shell' + a.join('_'), () => G.shell(...a)), { ...o, s, p, c }); }
  cone(bone, cls, s, p, c, o = {}) { return this.put(bone, cls, geo('cone' + (o.seg || 8), () => G.cone(o.seg || 8)), { ...o, s, p, c, flat: true }); }
  ring(bone, cls, s, p, c, o = {}) { return this.put(bone, cls, geo('torus' + (o.tube || 0.18), () => G.torus(o.tube || 0.18, 6, o.seg || 14)), { ...o, s, p, c }); }
  prism(bone, cls, s, p, c, o = {}) { return this.put(bone, cls, G.wedge(), { ...o, s, p, c, flat: true }); }
}

// ------------------------------------------------------------------ Farben
const K = {
  blk: '#101112', dk: '#1c1e21', nyl: '#262a2d', gry: '#44494e', lt: '#6b7177', tan: '#8a7048', oli: '#4b5232', webb: '#2e332a',
  met: '#51565c', chr: '#9aa1a8', glass: '#a8c8ff', lens: '#233044', lamp: '#fff6d6', red: '#ff2a14', grn: '#37ff7a', ir: '#b06bff', ora: '#e07a1c', ylw: '#d6b81c', wht: '#e4e7e8', rub: '#16171a',
};
export { K as COL };

// Kopf-Rahmen (Figuren-Rahmen): Mittelpunkt des Schaedels
export const HEAD = { x: 0, y: 1.86, z: 0.04, rx: 0.092, ry: 0.115, rz: 0.118 };
const hp = (dx = 0, dy = 0, dz = 0) => [HEAD.x + dx, HEAD.y + dy, HEAD.z + dz];

// Montagepunkt vorn oben je Helm (y, z) fuer Lampen, Kameras usw.
const MOUNT = [[1.975, 0.175], [1.94, 0.15], [1.94, 0.145], [1.96, 0.135], [1.955, 0.14], [1.935, 0.145], [1.98, 0.165], [1.975, 0.16], [1.98, 0.165], [1.99, 0.16], [1.99, 0.165], [1.98, 0.165], [1.965, 0.16]];
// Helm sitzt tief (Ohren verdeckt)?
const EARS_COVERED = new Set([0, 6, 11]);

// ------------------------------------------------------------------ Kopf
// liefert { hair: Haare sichtbar, ears: Ohren sichtbar }
function helmetParts(P, id, ctx) {
  const H = 'Head', R = 1;
  const rimz = (y) => 0.0;
  switch (id) {
    case 2: { // Strickmuetze
      P.cap(H, 'fab', Math.PI * 0.5, [0.104, 0.108, 0.128], hp(0, 0.03, -0.005), '#2c3a4a', { role: 4, sh: 1 });
      P.cyl(H, 'fab', 1, 1, 1, hp(0, 0.037, -0.005), '#2c3a4a', { s: [0.106, 0.04, 0.13], seg: 14, role: 4, sh: 0.9 });
      P.sph(H, 'fab', [0.012, 0.012, 0.012], hp(0, 0.145, -0.005), '#2c3a4a', { role: 4, low: true });
      return { hair: false };
    }
    case 3: { // Basecap
      P.cap(H, 'fab', Math.PI * 0.52, [0.1, 0.1, 0.122], hp(0, 0.035, -0.004), '#31402d', { role: 1, sh: 1 });
      P.box(H, 'fab', [0.19, 0.006, 0.1], hp(0, 0.03, 0.172), '#31402d', { role: 1, sh: 0.8, r: [0.16, 0, 0] });
      P.box(H, 'fab', [0.04, 0.005, 0.01], hp(0, 0.1, 0.09), '#e4e7e8', { r: [-0.5, 0, 0] });
      P.box(H, 'fab', [0.12, 0.014, 0.006], hp(0, 0.015, -0.125), '#31402d', { role: 1, sh: 0.8 });
      return { hair: false };
    }
    case 4: { // Buschhut
      P.cyl(H, 'fab', 0.93, 1, 1, hp(0, 0.065, 0.0), '#59603f', { s: [0.108, 0.1, 0.13], seg: 14, role: 1, sh: 1 });
      P.cap(H, 'fab', Math.PI * 0.5, [0.1, 0.03, 0.123], hp(0, 0.115, 0.0), '#59603f', { role: 1, sh: 1 });
      P.cyl(H, 'fab', 1, 1, 1, hp(0, 0.033, 0.0), '#59603f', { s: [0.2, 0.008, 0.215], seg: 18, role: 1, sh: 0.92, r: [0.02, 0, 0] });
      P.cyl(H, 'fab', 1.01, 1.01, 1, hp(0, 0.058, 0.0), '#2a2c22', { s: [0.11, 0.012, 0.133], seg: 14, role: 1, sh: 0.6 });
      return { hair: false };
    }
    case 5: { // Kopftuch
      P.cap(H, 'fab', Math.PI * 0.5, [0.098, 0.095, 0.122], hp(0, 0.045, -0.004), '#7a2c24', { role: 4, sh: 1 });
      P.cyl(H, 'fab', 1, 1, 1, hp(0, 0.044, -0.004), '#7a2c24', { s: [0.099, 0.03, 0.124], seg: 14, role: 4, sh: 0.85 });
      P.sph(H, 'fab', [0.03, 0.025, 0.03], hp(0, 0.01, -0.13), '#7a2c24', { role: 4, sh: 0.8, low: true });
      P.box(H, 'fab', [0.03, 0.1, 0.006], hp(0.018, -0.07, -0.135), '#7a2c24', { role: 4, sh: 0.75, r: [0.15, 0, 0.1] });
      P.box(H, 'fab', [0.03, 0.09, 0.006], hp(-0.02, -0.065, -0.133), '#7a2c24', { role: 4, sh: 0.75, r: [0.1, 0, -0.15] });
      return { hair: false };
    }
    case 6: { // Kampfhelm (rund, Netzbezug)
      P.cap(H, 'fab', Math.PI * 0.62, [0.126, 0.122, 0.142], hp(0, 0.025, 0.01), '#4a5233', { role: 1, sh: 1 });
      P.cyl(H, 'hard', 1, 1, 1, hp(0, -0.02, 0.01), '#23262a', { s: [0.13, 0.012, 0.147], seg: 16 });
      P.box(H, 'fab', [0.02, 0.07, 0.006], hp(0.108, -0.045, 0.04), '#1a1c1d', { r: [0, 0, 0.15] });
      P.box(H, 'fab', [0.02, 0.07, 0.006], hp(-0.108, -0.045, 0.04), '#1a1c1d', { r: [0, 0, -0.15] });
      P.box(H, 'hard', [0.085, 0.045, 0.012], hp(0, 0.045, 0.145), '#2a2d30');
      return { hair: false, ears: true };
    }
    case 7: { // Hochschnitt-Helm
      P.cap(H, 'hard', Math.PI * 0.55, [0.12, 0.112, 0.138], hp(0, 0.04, 0.01), '#3c4146', { role: 1, sh: 1 });
      P.box(H, 'hard', [0.09, 0.05, 0.014], hp(0, 0.062, 0.138), '#1f2225');
      for (const sx of [-1, 1]) {
        P.box(H, 'metal', [0.012, 0.03, 0.12], hp(sx * 0.12, 0.035, 0.02), '#2a2d30');
        P.box(H, 'metal', [0.01, 0.012, 0.1], hp(sx * 0.122, 0.07, 0.02), '#2a2d30');
      }
      P.box(H, 'hard', [0.1, 0.03, 0.02], hp(0, 0.0, -0.115), '#1f2225', { r: [0.3, 0, 0] });
      return { hair: false };
    }
    case 8: { // Springerhelm
      P.cap(H, 'hard', Math.PI * 0.6, [0.118, 0.108, 0.136], hp(0, 0.04, 0.008), '#2e3236', { role: 1, sh: 1 });
      P.cyl(H, 'hard', 1, 1, 1, hp(0, 0.0, 0.008), '#16181a', { s: [0.121, 0.012, 0.14], seg: 16 });
      P.box(H, 'hard', [0.07, 0.04, 0.02], hp(0, 0.055, 0.14), '#1b1d1f');
      P.box(H, 'metal', [0.012, 0.04, 0.09], hp(0.119, 0.03, 0.02), '#4a4e53');
      P.box(H, 'metal', [0.012, 0.04, 0.09], hp(-0.119, 0.03, 0.02), '#4a4e53');
      P.box(H, 'hard', [0.07, 0.03, 0.02], hp(0, 0.025, -0.135), '#1b1d1f');
      return { hair: false };
    }
    case 9: { // Visierhelm
      P.cap(H, 'hard', Math.PI * 0.58, [0.122, 0.112, 0.14], hp(0, 0.04, 0.01), '#1d2024', { role: 1, sh: 0.8 });
      P.cyl(H, 'hard', 1, 1, 1, hp(0, -0.005, 0.01), '#101112', { s: [0.125, 0.014, 0.143], seg: 16 });
      P.shell(H, 'glass', frontArc(Math.PI * 0.95, Math.PI * 0.34, Math.PI * 0.8), [0.14, 0.135, 0.13], hp(0, 0.0, 0.035), '#1b2638', { flat: false, op: 0.5 });
      P.box(H, 'metal', [0.016, 0.03, 0.03], hp(0.125, 0.04, 0.09), '#6b7177');
      P.box(H, 'metal', [0.016, 0.03, 0.03], hp(-0.125, 0.04, 0.09), '#6b7177');
      return { hair: false };
    }
    case 10: { // Bauhelm
      P.cap(H, 'hard', Math.PI * 0.55, [0.118, 0.104, 0.135], hp(0, 0.04, 0.006), '#e0b81c', { role: 1, sh: 1 });
      P.box(H, 'hard', [0.03, 0.012, 0.25], hp(0, 0.142, 0.006), '#e0b81c', { role: 1, sh: 0.9 });
      P.cyl(H, 'hard', 1, 1, 1, hp(0, 0.0, 0.006), '#e0b81c', { s: [0.123, 0.01, 0.14], seg: 16, role: 1, sh: 0.9 });
      P.box(H, 'hard', [0.185, 0.008, 0.07], hp(0, 0.002, 0.185), '#e0b81c', { role: 1, sh: 0.9, r: [0.18, 0, 0] });
      return { hair: false };
    }
    case 11: { // Gefechtshelm mit Ohrenschutz
      P.cap(H, 'hard', Math.PI * 0.64, [0.13, 0.12, 0.146], hp(0, 0.028, 0.012), '#3b4036', { role: 1, sh: 1 });
      P.cyl(H, 'hard', 1, 1, 1, hp(0, -0.018, 0.012), '#1a1c1d', { s: [0.133, 0.012, 0.15], seg: 16 });
      for (const sx of [-1, 1]) {
        P.box(H, 'hard', [0.03, 0.1, 0.12], hp(sx * 0.108, -0.03, 0.0), '#3b4036', { role: 1, sh: 0.9, r: [0, 0, sx * -0.1] });
        P.box(H, 'metal', [0.012, 0.03, 0.09], hp(sx * 0.13, 0.015, 0.02), '#2a2d30');
      }
      P.box(H, 'hard', [0.16, 0.06, 0.03], hp(0, -0.045, -0.13), '#3b4036', { role: 1, sh: 0.85, r: [0.25, 0, 0] });
      P.box(H, 'hard', [0.085, 0.045, 0.012], hp(0, 0.05, 0.15), '#1f2225');
      return { hair: false, ears: true };
    }
    case 12: { // Barett
      P.sph(H, 'fab', [0.128, 0.045, 0.124], hp(0.025, 0.1, 0.01), '#5a1f2a', { role: 4, sh: 1, r: [0.04, 0, -0.18] });
      P.cyl(H, 'fab', 1, 1, 1, hp(0, 0.05, 0.003), '#1a1b1c', { s: [0.099, 0.016, 0.123], seg: 14 });
      P.box(H, 'fab', [0.02, 0.026, 0.006], hp(0, 0.052, 0.126), '#c4a02a');
      P.sph(H, 'fab', [0.006, 0.006, 0.006], hp(0.02, 0.15, 0.01), '#1a1b1c', { low: true });
      return { hair: false };
    }
    default: return { hair: true };
  }
}

// Kopf ohne Original-Haube: Schaedel (Haut), Haare, Hals, Unterkiefer, Ohren
function headBase(P, ctx, o) {
  const H = 'Head', skin = SKIN[ctx.o[S.haut]].c, hair = HAIR[ctx.o[S.haar]].c;
  P.sph(H, 'fab', [HEAD.rx, HEAD.ry, HEAD.rz], hp(0, 0, -0.012), skin, { low: false });
  // Unterkiefer und Kinn: schliesst die Luecke unter der Augenpartie des Originalgesichts
  P.sph(H, 'fab', [0.074, 0.062, 0.088], hp(0, -0.078, 0.062), skin);
  P.sph(H, 'fab', [0.05, 0.04, 0.05], hp(0, -0.115, 0.1), skin, { low: true });
  P.sph(H, 'fab', [0.018, 0.026, 0.02], hp(0, -0.045, 0.13), skin, { low: true });       // Nase
  P.box(H, 'fab', [0.034, 0.006, 0.01], hp(0, -0.09, 0.135), '#8e4a45');                 // Mund
  P.tube(H, 'fab', 0.05, 0.058, 0.1, [0, 1.69, -0.01], skin, { s: [1, 0.11, 1], seg: 12 });
  if (o.ears !== true) for (const sx of [-1, 1]) P.sph(H, 'fab', [0.012, 0.032, 0.022], hp(sx * 0.093, -0.012, -0.005), skin, { low: true });
  if (hair && o.hair) {
    P.cap(H, 'fab', Math.PI * 0.62, [0.098, 0.118, 0.126], hp(0, 0.008, -0.022), hair, { r: [-0.18, 0, 0] });
    P.box(H, 'fab', [0.19, 0.075, 0.03], hp(0, -0.04, -0.1), hair, { r: [0.1, 0, 0] });
  }
}

// Gesicht-Auswahl: liefert { mask: Original-Haube sichtbar }
function facePart(P, id, ctx, helm) {
  const H = 'Head';
  const eyeY = -0.02, front = 0.158;
  const goggleStrap = (col = '#1c1e1f') => P.cyl(H, 'fab', 1, 1, 1, hp(0, 0.0, -0.012), col, { s: [0.104, 0.034, 0.126], seg: 16 });
  const arms = (col, y = 0.0) => { for (const sx of [-1, 1]) P.box(H, 'hard', [0.006, 0.008, 0.115], hp(sx * 0.096, y, 0.1), col); };
  switch (id) {
    case 0: return { mask: true, base: false };
    case 1: return { mask: false, base: true };
    case 2: { // Halstuch ueber Mund und Nase
      P.tube(H, 'fab', 0.088, 0.1, 0.1, [0, 1.74, 0.0], '#3a4034', { s: [1, 0.1, 1], seg: 14, role: 4, sh: 1 });
      P.sph(H, 'fab', [0.09, 0.07, 0.1], hp(0, -0.085, 0.06), '#3a4034', { role: 4, sh: 1 });
      P.sph(H, 'fab', [0.02, 0.03, 0.02], hp(0, -0.045, 0.138), '#3a4034', { role: 4, sh: 1, low: true });
      return { mask: false, base: true };
    }
    case 3: { // Schutzbrille
      P.box(H, 'hard', [0.16, 0.052, 0.036], hp(0, eyeY + 0.0, front - 0.005), '#16181a', { flat: true });
      P.box(H, 'glass', [0.145, 0.04, 0.012], hp(0, eyeY, front + 0.018), '#b8d8ff');
      goggleStrap();
      return { mask: false, base: true };
    }
    case 4: { // Schiessbrille
      for (const sx of [-1, 1]) P.sph(H, 'glass', [0.04, 0.026, 0.01], hp(sx * 0.037, eyeY, front + 0.006), '#3a2f1e', { low: true });
      P.box(H, 'hard', [0.1, 0.008, 0.012], hp(0, eyeY + 0.024, front + 0.003), '#16181a');
      arms('#16181a', eyeY + 0.01);
      return { mask: false, base: true };
    }
    case 5: { // Sonnenbrille
      for (const sx of [-1, 1]) { P.sph(H, 'glass', [0.036, 0.03, 0.008], hp(sx * 0.04, eyeY, front + 0.007), '#10141a', { low: true }); P.sph(H, 'hard', [0.04, 0.033, 0.006], hp(sx * 0.04, eyeY, front + 0.003), '#c6a64a', { low: true }); }
      P.box(H, 'metal', [0.02, 0.006, 0.006], hp(0, eyeY + 0.01, front + 0.008), '#c6a64a');
      arms('#c6a64a', eyeY + 0.008);
      return { mask: false, base: true };
    }
    case 6: { // Visierbrille (durchgehende Scheibe)
      P.shell(H, 'glass', frontArc(Math.PI * 0.62, Math.PI * 0.4, Math.PI * 0.62), [0.108, 0.115, 0.13], hp(0, 0.0, -0.002), '#ff9a3c', { op: 0.55 });
      P.box(H, 'hard', [0.176, 0.01, 0.008], hp(0, eyeY + 0.03, front - 0.005), '#16181a');
      goggleStrap();
      return { mask: false, base: true };
    }
    case 7: { // Gasmaske
      P.sph(H, 'hard', [0.1, 0.12, 0.1], hp(0, -0.03, 0.065), '#2a3022', { r: [0.0, 0, 0] });
      for (const sx of [-1, 1]) { P.sph(H, 'glass', [0.036, 0.034, 0.012], hp(sx * 0.04, eyeY + 0.005, front + 0.028), '#1b2a24', { low: true, op: 0.7 }); P.rod(H, 'hard', 'x', 0.036, 0.06, hp(sx * 0.1, -0.1, 0.1), '#1f241b', { seg: 10 }); }
      P.cyl(H, 'metal', 1, 1, 1, hp(0, -0.1, 0.158), '#555a50', { s: [0.026, 0.03, 0.026], r: [Math.PI / 2, 0, 0] });
      goggleStrap('#1a1d16');
      return { mask: false, base: true };
    }
    case 8: { // Halbmaske (Atemschutz)
      P.sph(H, 'hard', [0.078, 0.06, 0.07], hp(0, -0.085, 0.092), '#2b2e31');
      for (const sx of [-1, 1]) P.rod(H, 'hard', 'z', 0.036, 0.05, hp(sx * 0.062, -0.095, 0.152), '#d6b81c', { seg: 10 });
      P.box(H, 'fab', [0.19, 0.012, 0.012], hp(0, -0.04, -0.01), '#16181a');
      return { mask: false, base: true };
    }
    case 9: { // Zahnmaske (Halbmaske mit aufgemalten Zaehnen)
      P.sph(H, 'fab', [0.082, 0.062, 0.088], hp(0, -0.085, 0.07), '#0e0f10');
      for (let i = -3; i <= 3; i++) P.box(H, 'fab', [0.0095, 0.034, 0.006], hp(i * 0.0115, -0.092, 0.152 - Math.abs(i) * 0.0045), '#e4e7e8');
      P.box(H, 'fab', [0.17, 0.008, 0.006], hp(0, -0.074, 0.15), '#0e0f10');
      return { mask: false, base: true };
    }
    case 10: { // Schweisserbrille (zwei runde Glaeser)
      for (const sx of [-1, 1]) { P.rod(H, 'metal', 'z', 0.03, 0.03, hp(sx * 0.037, eyeY, front + 0.01), '#2a2c2e', { seg: 12 }); P.rod(H, 'glass', 'z', 0.024, 0.01, hp(sx * 0.037, eyeY, front + 0.027), '#162a1c', { seg: 12 }); }
      P.box(H, 'hard', [0.04, 0.012, 0.014], hp(0, eyeY, front + 0.005), '#16181a');
      goggleStrap('#3a2f22');
      return { mask: false, base: true };
    }
    case 11: { // Haube mit Brille
      P.box(H, 'hard', [0.16, 0.05, 0.034], hp(0, eyeY + 0.0, front - 0.004), '#1b1d1f', { flat: true });
      P.box(H, 'glass', [0.142, 0.038, 0.012], hp(0, eyeY, front + 0.016), '#9fc4ff');
      P.cyl(H, 'fab', 1, 1, 1, hp(0, 0.0, -0.012), '#1c1e1f', { s: [0.106, 0.036, 0.128], seg: 16 });
      return { mask: true, base: false };
    }
    case 12: { // Vollvisier
      P.shell(H, 'glass', frontArc(Math.PI * 0.95, Math.PI * 0.3, Math.PI * 0.88), [0.12, 0.15, 0.135], hp(0, -0.03, 0.03), '#a8c4de', { op: 0.35 });
      P.box(H, 'hard', [0.19, 0.016, 0.02], hp(0, 0.065, 0.14), '#1a1c1e');
      P.box(H, 'hard', [0.016, 0.1, 0.02], hp(0.12, 0.0, 0.07), '#1a1c1e');
      P.box(H, 'hard', [0.016, 0.1, 0.02], hp(-0.12, 0.0, 0.07), '#1a1c1e');
      return { mask: true, base: false };
    }
    default: return { mask: true, base: false };
  }
}

// Headset-Teile (an den Ohren)
function headsetParts(P, id, ctx, helm) {
  const H = 'Head';
  if (id === 0) return;
  const cups = (col, r = 0.04, w = 0.03, y = -0.012, z = -0.003, bandCol = '#1c1e1f') => {
    for (const sx of [-1, 1]) { P.rod(H, 'hard', 'x', r, w, hp(sx * 0.108, y, z), col, { seg: 12 }); P.rod(H, 'fab', 'x', r * 0.86, 0.006, hp(sx * 0.122, y, z), '#0c0d0e', { seg: 12 }); }
    P.tube(H, 'hard', 0.1, 0.1, 0.012, hp(0, 0.075, -0.012), bandCol, { s: [1, 0.012, 1], seg: 14 });
  };
  switch (id) {
    case 1: cups('#1e2124'); break;
    case 2: cups('#1e2124'); P.box(H, 'hard', [0.006, 0.006, 0.1], hp(-0.12, -0.04, 0.055), '#1c1e1f', { r: [0, -0.35, 0] }); P.sph(H, 'hard', [0.011, 0.011, 0.011], hp(-0.1, -0.075, 0.115), '#222', { low: true }); break;
    case 3: for (const sx of [-1, 1]) { P.sph(H, 'hard', [0.011, 0.016, 0.011], hp(sx * 0.093, -0.025, 0.0), '#2a2d30', { low: true }); } P.box(H, 'hard', [0.004, 0.004, 0.26], hp(0.093, -0.06, -0.04), '#16181a', { r: [0, 0, 0.0] }); break;
    case 4: cups('#4b5232', 0.046, 0.035); break;
    case 5: P.tube(H, 'hard', 0.088, 0.092, 0.01, hp(0, -0.055, -0.06), '#1c1e1f', { s: [1, 0.012, 1.0], seg: 14 }); for (const sx of [-1, 1]) { P.rod(H, 'hard', 'x', 0.036, 0.026, hp(sx * 0.103, -0.02, -0.01), '#2a2d30', { seg: 12 }); } break;
    case 6: P.tube(H, 'hard', 0.056, 0.056, 0.018, [0, 1.66, 0.02], '#1c1e1f', { s: [1, 0.018, 1], seg: 12 }); for (const sx of [-1, 1]) P.sph(H, 'hard', [0.013, 0.018, 0.008], [sx * 0.026, 1.645, 0.075], '#26292c', { low: true }); break;
    case 7: cups('#2a2d30', 0.042, 0.028); for (const sx of [-1, 1]) P.rod(H, 'hard', 'x', 0.04, 0.012, hp(sx * 0.146, -0.012, -0.003), '#d6b81c', { seg: 12 }); break;
    case 8: cups('#c9ced1', 0.058, 0.04, -0.01, -0.005, '#c9ced1'); break;
    default: break;
  }
}

// Kopfaufsatz (Lampen, Kameras, Nachtsicht); m = Montagepunkt [y, z]
function mountParts(P, id, ctx, helm) {
  const H = 'Head', [my, mz] = MOUNT[helm] || MOUNT[0];
  const lamp = (x, y, z, r = 0.017, len = 0.055) => { P.rod(H, 'hard', 'z', r, len, [x, y, z], '#1a1c1e', { seg: 10 }); P.rod(H, 'glow', 'z', r * 0.78, 0.004, [x, y, z + len / 2 + 0.002], '#fff6d6', { seg: 10 }); };
  switch (id) {
    case 2: { // Monokular
      P.box(H, 'metal', [0.034, 0.06, 0.018], [0, my - 0.012, mz + 0.002], '#2c2f33');
      P.rod(H, 'hard', 'z', 0.026, 0.1, [0, my - 0.045, mz + 0.06], '#15171a', { seg: 12 });
      P.rod(H, 'glow', 'z', 0.02, 0.004, [0, my - 0.045, mz + 0.112], '#37ff7a', { seg: 12 });
      P.rod(H, 'hard', 'z', 0.03, 0.02, [0, my - 0.045, mz + 0.012], '#2c2f33', { seg: 12 });
      break;
    }
    case 3: { // hochgeklappt
      P.box(H, 'metal', [0.034, 0.04, 0.018], [0, my - 0.008, mz + 0.004], '#2c2f33');
      P.rod(H, 'hard', 'y', 0.026, 0.1, [0, my + 0.07, mz - 0.01], '#15171a', { seg: 12, r: [-0.45, 0, 0] });
      P.rod(H, 'hard', 'y', 0.03, 0.022, [0, my + 0.025, mz + 0.008], '#2c2f33', { seg: 12, r: [-0.45, 0, 0] });
      P.rod(H, 'glow', 'y', 0.02, 0.004, [0, my + 0.118, mz - 0.028], '#37ff7a', { seg: 12, r: [-0.45, 0, 0] });
      break;
    }
    case 4: lamp(0.034, my + 0.0, mz + 0.02); P.box(H, 'metal', [0.024, 0.02, 0.03], [0.034, my - 0.012, mz - 0.01], '#2c2f33'); break;
    case 5: P.box(H, 'hard', [0.04, 0.036, 0.07], [0.036, my + 0.005, mz + 0.01], '#18191b'); P.rod(H, 'glass', 'z', 0.012, 0.012, [0.036, my + 0.005, mz + 0.047], '#10141a', { seg: 10 }); P.sph(H, 'glow', [0.0045, 0.0045, 0.0045], [0.05, my + 0.02, mz + 0.047], '#ff2a14', { low: true }); P.box(H, 'metal', [0.026, 0.02, 0.03], [0.036, my - 0.02, mz - 0.01], '#2c2f33'); break;
    case 6: lamp(-0.034, my, mz + 0.02); P.box(H, 'metal', [0.024, 0.02, 0.03], [-0.034, my - 0.012, mz - 0.01], '#2c2f33'); P.box(H, 'hard', [0.04, 0.036, 0.07], [0.036, my + 0.005, mz + 0.01], '#18191b'); P.rod(H, 'glass', 'z', 0.012, 0.012, [0.036, my + 0.005, mz + 0.047], '#10141a', { seg: 10 }); P.sph(H, 'glow', [0.0045, 0.0045, 0.0045], [0.05, my + 0.02, mz + 0.047], '#ff2a14', { low: true }); break;
    case 7: { // Stirnlampe am Band
      P.cyl(H, 'fab', 1, 1, 1, hp(0, 0.045, -0.006), '#1c1e1f', { s: [0.099, 0.02, 0.124], seg: 16 });
      P.box(H, 'hard', [0.05, 0.034, 0.03], [0, HEAD.y + 0.048, 0.168], '#1a1c1e');
      P.rod(H, 'glow', 'z', 0.014, 0.006, [0, HEAD.y + 0.048, 0.186], '#fff6d6', { seg: 10 });
      break;
    }
    case 8: // Funkantenne hinten rechts
      P.rod(H, 'hard', 'y', 0.007, 0.3, [-0.06, my + 0.15, -0.1], '#141516', { seg: 6, r: [0.18, 0, 0.1] });
      P.box(H, 'hard', [0.03, 0.026, 0.03], [-0.06, my - 0.005, -0.1], '#1c1e21');
      break;
    case 9: P.box(H, 'hard', [0.04, 0.02, 0.04], [0, my + 0.002, mz - 0.09], '#1c1e21'); P.box(H, 'glow', [0.016, 0.01, 0.016], [0, my + 0.014, mz - 0.09], '#b06bff'); P.box(H, 'glow', [0.016, 0.01, 0.016], [0.026, my + 0.003, mz - 0.07], '#ff2a14'); break;
    case 10: lamp(0.05, my - 0.01, mz + 0.0, 0.014, 0.05); lamp(-0.05, my - 0.01, mz + 0.0, 0.014, 0.05); P.box(H, 'metal', [0.12, 0.012, 0.016], [0, my - 0.012, mz - 0.01], '#2c2f33'); break;
    default: break;
  }
}

// ------------------------------------------------------------------ Gesamtkopf
export function buildHead(P, ctx) {
  const o = ctx.o;
  const helm = o[S.helm], face = o[S.gesicht];
  const h = helmetParts(P, helm, ctx);
  const f = facePart(P, face, ctx, helm);
  const hasMask = f.mask;
  if (f.base) headBase(P, ctx, { hair: h.hair, ears: h.ears });
  if (helm !== 0 || face !== 0) { /* Zubehoer */ }
  if (helm !== 0) headsetParts(P, o[S.headset], ctx, helm);
  else if (o[S.headset] === 2 || o[S.headset] === 6) headsetParts(P, o[S.headset], ctx, helm);
  const mount = o[S.aufsatz];
  if (mount >= 2) mountParts(P, mount, ctx, helm);
  return { mask: hasMask, helm: helm === 0, nvg: mount === 0 && helm === 0 };
}

export { hp, G as PRIM, MOUNT, EARS_COVERED, K as COLORS, PATCH_COL };
