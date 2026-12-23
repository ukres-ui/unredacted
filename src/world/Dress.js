import * as THREE from 'three';
import * as BufferGeometryUtils from 'three/addons/utils/BufferGeometryUtils.js';
import { boxGeometry } from './Materials.js';

// Schoenere Huellen fuer die nackten Quader der Kartendaten. Kollision und Sichtlinien bleiben die Quader, nur das Bild wird reicher:
//   dressBox()  Container mit Rahmen, Tueren und Farbe, Holzkisten mit Leisten, Stahlkisten mit Rippen
//   rubble()    Brocken auf abgebrochenen Mauerkronen (sonst sehen sie aus wie Burgzinnen)
//   weeds()     Grasbueschel und Unkraut an Waenden und Wegraendern
//   patchShape() Wege und Schotterflaechen mit unregelmaessigem Rand statt Lineal-Kante
const hash = (x, y = 0, z = 0) => { const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return s - Math.floor(s); };
export function seeded(n) { let a = n >>> 0; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// Liefert [[Material, Geometrie in Weltlage], ...] oder null (Quader so lassen)
export function dressBox(b, has) {
  if (b.kind !== 'prop' && b.kind !== 'wood' && !(b.kind === 'wall' && b.mat === 'iron')) return null;
  const s = b.max.map((v, i) => v - b.min[i]), [w, h, d] = s, c = b.max.map((v, i) => (v + b.min[i]) / 2), out = [];
  if (Math.min(w, d) < 0.42 || h < 0.35) return null;
  const add = (mat, x0, y0, z0, x1, y1, z1, tile) => { const g = boxGeometry(x1 - x0, y1 - y0, z1 - z0, tile); g.translate(c[0] + (x0 + x1) / 2, c[1] + (y0 + y1) / 2, c[2] + (z0 + z1) / 2); out.push([mat, g]); };
  const X = w / 2, Y = h / 2, Z = d / 2;
  // Rahmen: 12 Kanten, die Flaeche dahinter liegt etwas tiefer
  const frame = (mat, t, inner, inset, tile) => {
    add(inner, -X + inset, -Y + inset, -Z + inset, X - inset, Y - inset * 0.6, Z - inset, tile);
    for (const y of [-1, 1]) {
      for (const z of [-1, 1]) add(mat, -X, y < 0 ? -Y : Y - t, z < 0 ? -Z : Z - t, X, y < 0 ? -Y + t : Y, z < 0 ? -Z + t : Z);
      for (const x of [-1, 1]) add(mat, x < 0 ? -X : X - t, y < 0 ? -Y : Y - t, -Z + t, x < 0 ? -X + t : X, y < 0 ? -Y + t : Y, Z - t);
    }
    for (const x of [-1, 1]) for (const z of [-1, 1]) add(mat, x < 0 ? -X : X - t, -Y + t, z < 0 ? -Z : Z - t, x < 0 ? -X + t : X, Y - t, z < 0 ? -Z + t : Z);
  };
  // senkrechte Leisten auf allen vier Seiten
  const ribs = (mat, wide, t, step, y0 = -Y, y1 = Y) => {
    for (const [L, S, ax] of [[X, Z, 0], [Z, X, 1]]) { const n = Math.floor((2 * L - 0.3) / step); for (let i = 1; i <= n; i++) { const p = -L + (2 * L * i) / (n + 1); for (const q of [-1, 1]) { const a = q < 0 ? -S : S - t, e = q < 0 ? -S + t : S; if (ax) add(mat, a, y0, p - wide / 2, e, y1, p + wide / 2); else add(mat, p - wide / 2, y0, a, p + wide / 2, y1, e); } } }
  };
  if (b.mat === 'iron' && h > 2 && Math.max(w, d) > 2.6 && Math.min(w, d) > 1.8) {
    const col = ['ironR', 'ironB', 'ironG', 'ironY'][Math.floor(hash(c[0], c[2], c[1]) * 4)];
    if (!has(col)) return null;
    frame('steelD', 0.11, col, 0.05, 1.2);
    // Eckstuecke und Tueren mit vier Riegelstangen an einem Ende
    for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) add('steelD', x < 0 ? -X - 0.012 : X - 0.17, y < 0 ? -Y : Y - 0.13, z < 0 ? -Z - 0.012 : Z - 0.17, x < 0 ? -X + 0.17 : X + 0.012, y < 0 ? -Y + 0.13 : Y + 0.008, z < 0 ? -Z + 0.17 : Z + 0.012);
    const longX = w >= d, S = longX ? Z : X, E = longX ? X : Z;
    for (const e of [-1, 1]) for (const p of e > 0 ? [-0.72, -0.28, 0.28, 0.72] : []) {
      const a = p * S, r = 0.022;
      if (longX) add('steelD', E - 0.05, -Y + 0.12, a - r, E - 0.005, Y - 0.12, a + r); else add('steelD', a - r, -Y + 0.12, E - 0.05, a + r, Y - 0.12, E - 0.005);
      for (const y of [-0.45, 0.35]) if (longX) add('steelD', E - 0.05, y, a - 0.09, E + 0.004, y + 0.05, a + 0.09); else add('steelD', a - 0.09, y, E - 0.05, a + 0.09, y + 0.05, E + 0.004);
    }
    return out;
  }
  if (b.kind === 'wall' || Math.max(w, d) > 4.5) return null;
  if (b.mat === 'plywood' || b.mat === 'wood') { const t = Math.min(0.1, h * 0.16); frame('crateF', t, b.mat, 0.035); if (h > 0.6) ribs('crateF', 0.09, 0.02, 0.95, -Y + t, Y - t); return out; }
  if (b.mat === 'metal' || b.mat === 'iron') { if (!has('steelG')) return null; frame('steelD', 0.06, 'steelG', 0.03, 1.5); if (h > 0.6) ribs('steelG', 0.12, 0.024, 0.55, -Y + 0.06, Y - 0.06); return out; }
  return null;
}

// Brocken: verbeulter Ikosaeder mit Texturkoordinaten aus der Lage
function chunk(x, y, z, r, k, tile) {
  const g = new THREE.IcosahedronGeometry(1, 0), p = g.attributes.position, uv = g.attributes.uv, sx = r * (0.8 + hash(k, 1) * 0.9), sy = r * (0.55 + hash(k, 2) * 0.55), sz = r * (0.8 + hash(k, 3) * 0.7), a = hash(k, 4) * 6.28, ca = Math.cos(a), sa = Math.sin(a);
  for (let i = 0; i < p.count; i++) {
    const X = p.getX(i), Y = p.getY(i), Z = p.getZ(i), q = 0.75 + hash(Math.round(X * 9) + k, Math.round(Y * 9), Math.round(Z * 9)) * 0.45, u = X * q * sx, w = Z * q * sz;
    p.setXYZ(i, x + u * ca - w * sa, y + Y * q * sy, z + u * sa + w * ca); uv.setXY(i, (x + u + w * 0.6) / tile, (y + Y * sy + w * 0.5) / tile);
  }
  g.computeVertexNormals(); return g;
}
export function rubble(boxes, add, tileOf) {
  let k = 1;
  for (const b of boxes) {
    if (!b.crown || !b.vis) continue;
    const alongX = b.max[0] - b.min[0] > b.max[2] - b.min[2], L = alongX ? b.max[0] - b.min[0] : b.max[2] - b.min[2], t = alongX ? b.max[2] - b.min[2] : b.max[0] - b.min[0], cx = (b.min[0] + b.max[0]) / 2, cz = (b.min[2] + b.max[2]) / 2, tile = tileOf(b.mat);
    const n = Math.max(3, Math.round(L / 0.24));
    // steckt die Bruchkante in einer hoeheren Mauer, kommt dort kein Brocken hin (er wuerde aus der Wand ragen)
    const near = boxes.filter((q) => q !== b && q.vis && q.max[1] > b.max[1] + 0.12 && q.min[1] < b.max[1] && q.min[0] < b.max[0] + 0.3 && q.max[0] > b.min[0] - 0.3 && q.min[2] < b.max[2] + 0.3 && q.max[2] > b.min[2] - 0.3);
    const buried = (x, z) => near.some((q) => x > q.min[0] - 0.09 && x < q.max[0] + 0.09 && z > q.min[2] - 0.09 && z < q.max[2] + 0.09);
    for (let i = 0; i <= n; i++) {
      k++; const edge = i === 0 || i === n, p = -L / 2 + (L * i) / n + (hash(k) - 0.5) * 0.12, side = (hash(k, 7) - 0.5) * t * 0.55, r = (edge ? 0.2 : 0.12 + hash(k, 9) * 0.12) * Math.min(1, t / 0.3 + 0.35), y = b.max[1] - (edge ? r * (0.3 + hash(k, 5) * 0.7) : r * 0.12);
      const x = cx + (alongX ? p : side), z = cz + (alongX ? side : p); if (!buried(x, z)) add(b.mat, chunk(x, y, z, r, k, tile));
    }
  }
}

export function patchShape(w, d, seed) {
  const r = seeded(seed), pts = [], jig = Math.min(0.32, Math.min(w, d) * 0.08), run = (x0, y0, x1, y1, nx, ny) => { const l = Math.hypot(x1 - x0, y1 - y0), n = Math.max(2, Math.round(l / 0.55)); for (let i = 0; i < n; i++) { const k = i / n, j = i === 0 ? 0 : (r() - 0.35) * jig * 2; pts.push(new THREE.Vector2(x0 + (x1 - x0) * k + nx * j, y0 + (y1 - y0) * k + ny * j)); } };
  const X = w / 2, Y = d / 2; run(-X, -Y, X, -Y, 0, -1); run(X, -Y, X, Y, 1, 0); run(X, Y, -X, Y, 0, 1); run(-X, Y, -X, -Y, -1, 0);
  const g = new THREE.ShapeGeometry(new THREE.Shape(pts)); g.rotateX(-Math.PI / 2); return g;
}

function bladeTex() {
  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'), r = seeded(5);
  for (let i = 0; i < 46; i++) {
    const x = 20 + r() * 88, h = 40 + r() * 80, lean = (r() - 0.5) * 60, w = 1.5 + r() * 1.9, t = r();
    const q = g.createLinearGradient(0, 128, 0, 128 - h); q.addColorStop(0, `rgb(${92 + t * 34},${96 + t * 26},${52 + t * 16})`); q.addColorStop(1, `rgb(${158 + t * 62},${164 + t * 40},${92 + t * 40})`);
    g.fillStyle = q; g.beginPath(); g.moveTo(x - w, 128); g.quadraticCurveTo(x - w * 0.6 + lean * 0.25, 128 - h * 0.6, x + lean, 128 - h); g.quadraticCurveTo(x + w * 0.8 + lean * 0.25, 128 - h * 0.55, x + w, 128); g.fill();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 2; return t;
}
// Bueschel stehen gern an Waenden, Kisten und Wegraendern, auf offener Flaeche selten
export function weeds(M, density = 1) {
  const S = M.MAP_SIZE, r = seeded(4711), lawn = M.ENV.ground === 'grass', solid = M.BOX_LIST.filter((b) => b.max[1] > 0.02 && b.min[1] < 0.6 && b.kind !== 'bound' && b.kind !== 'deco'), pat = M.GROUND_PATCHES;
  const max = Math.round((lawn ? 620 : 300) * density), at = [];
  const dist = (b, x, z, a = 0, c = 2) => Math.hypot(Math.max(b[0][a] - x, 0, x - b[1][a]), Math.max(b[0][c] - z, 0, z - b[1][c]));
  for (let i = 0; i < max * 40 && at.length < max; i++) {
    const x = (r() - 0.5) * (S.w - 0.8), z = (r() - 0.5) * (S.d - 0.8);
    let near = 9; for (const b of solid) { const q = dist([b.min, b.max], x, z); if (q < near) { near = q; if (q < 0.05) break; } }
    if (near < 0.05 || M.isIndoor(x, 0.5, z)) continue;
    let on = 0, rim = 9; for (const p of pat) { const q = dist([p.min, p.max], x, z, 0, 1); if (q === 0) { on = 1; rim = Math.min(rim, x - p.min[0], p.max[0] - x, z - p.min[1], p.max[1] - z); } else rim = Math.min(rim, q); }
    const want = lawn && !on ? 0.22 + (near < 0.6 ? 0.7 : 0) + (rim < 0.5 ? 0.6 : 0) : near < 0.3 ? 0.55 : rim < 0.25 ? 0.18 : 0.006;
    if (r() > want) continue;
    at.push([x, z, (0.14 + r() * 0.24) * (near < 0.5 ? 1.25 : 1) * (lawn ? 1 : 0.8), r() * 3.14, 0.75 + r() * 0.5]);
  }
  if (!at.length) return null;
  const a = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0), b = a.clone().rotateY(Math.PI / 2), g = BufferGeometryUtils.mergeGeometries([a, b, a.clone().rotateY(Math.PI), b.clone().rotateY(Math.PI)]);   // Rueckseiten als eigene Flaechen, damit das Licht von oben auf beiden stimmt
  { const n = g.attributes.normal; for (let i = 0; i < n.count; i++) n.setXYZ(i, 0, 1, 0); }       // Licht wie der Boden, sonst sind die Rueckseiten schwarz
  const m = new THREE.MeshStandardMaterial({ map: bladeTex(), alphaTest: 0.3, roughness: 1, color: lawn ? 0xd8d2b0 : 0xb8b89a }); m.name = 'unkraut';
  const im = new THREE.InstancedMesh(g, m, at.length), o = new THREE.Object3D(), col = new THREE.Color();
  at.forEach(([x, z, s, y, v], i) => { o.position.set(x, -0.015, z); o.rotation.y = y; o.scale.set(s * 1.25, s, s * 1.25); o.updateMatrix(); im.setMatrixAt(i, o.matrix); im.setColorAt(i, col.setRGB(v, v * 0.97, v * 0.85)); });
  im.name = 'unkraut'; im.receiveShadow = true; im.castShadow = false; im.computeBoundingSphere(); return im;
}
