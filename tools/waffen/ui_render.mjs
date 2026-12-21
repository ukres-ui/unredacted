// Waffenbilder für das UI per CPU-Software-Rasterizer (ohne Grafikkarte): Seitenansicht, Lauf nach links, freigestellt, 640 px breit.
// Aufruf: node tools/waffen/ui_render.mjs <id> [id ...]   -> public/assets/ui/weapons/<id>.png
import fs from 'node:fs';
import sharp from 'sharp';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });

// Quelle je Waffe: Datei, Ansichtsachse (Blickrichtung zur Seite), Teile ausblenden (Regex auf Knotennamen), Drehung in der Bildebene (Grad)
const SRC = {
  pp19: { f: 'w_pp19' }, saiga: { f: 'w_saiga' }, rpk16: { f: 'w_rpk16' }, ar15: { f: 'w_ar15' }, deagle: { f: 'w_deagle' },
  sv98: { f: 'w_sv98' }, g17: { f: 'g17', flip: true, hide: /mag_full\.001|mag_empty|olight|bullet/i }, ak74m: { f: 'ak74m_fjh', hide: /^Round_/ }, m67: { f: 'm67', hide: /\.001/ }, knife: { f: 'vm_knife_rig', ry: true, twist: 90, flip: true, roll: -21.5, hide: /^Object_7$/ },
};
const W = 640, SS = 3;

function mulV(m, x, y, z) { return [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]]; }
function mulN(m, x, y, z) { const a = m[0] * x + m[4] * y + m[8] * z, b = m[1] * x + m[5] * y + m[9] * z, c = m[2] * x + m[6] * y + m[10] * z; const l = Math.hypot(a, b, c) || 1; return [a / l, b / l, c / l]; }

async function loadTris(file, opt) {
  const doc = await io.read(file);
  const tex = new Map();
  const getTex = async (t) => {
    if (!t) return null;
    if (tex.has(t)) return tex.get(t);
    const { data, info } = await sharp(Buffer.from(t.getImage())).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const o = { w: info.width, h: info.height, d: data }; tex.set(t, o); return o;
  };
  const tris = [];
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh(); if (!mesh) continue;
    if (opt.hide && opt.hide.test(node.getName())) continue;
    const M = node.getWorldMatrix();
    for (const prim of mesh.listPrimitives()) {
      const flat = (acc, n) => { if (!acc) return null; const out = new Float32Array(acc.getCount() * n), e = []; for (let i = 0; i < acc.getCount(); i++) { acc.getElement(i, e); for (let k = 0; k < n; k++) out[i * n + k] = e[k]; } return out; };
      const P = flat(prim.getAttribute('POSITION'), 3), N = flat(prim.getAttribute('NORMAL'), 3), UV = prim.getAttribute('TEXCOORD_0');
      const idx = prim.getIndices()?.getArray() || [...Array(P.length / 3).keys()];
      const mat = prim.getMaterial();
      const base = await getTex(mat?.getBaseColorTexture()), mr = await getTex(mat?.getMetallicRoughnessTexture());
      const bf = mat ? mat.getBaseColorFactor() : [0.7, 0.7, 0.7, 1];
      const alphaMode = mat?.getAlphaMode();
      if (alphaMode === 'BLEND' && bf[3] < 0.5) continue;
      const mf = mat ? mat.getMetallicFactor() : 0, rf = mat ? mat.getRoughnessFactor() : 0.6;
      const uv = (i, s) => (UV ? UV.getElement(i, [])[s] : 0);
      for (let t = 0; t < idx.length; t += 3) {
        const v = [];
        for (let k = 0; k < 3; k++) {
          const i = idx[t + k];
          let p = mulV(M, P[i * 3], P[i * 3 + 1], P[i * 3 + 2]);
          let n = N ? mulN(M, N[i * 3], N[i * 3 + 1], N[i * 3 + 2]) : [0, 1, 0];
          if (opt.ry) { p = [-p[2], p[1], p[0]]; n = [-n[2], n[1], n[0]]; }
          if (opt.twist) { const c = Math.cos(opt.twist * Math.PI / 180), sn = Math.sin(opt.twist * Math.PI / 180); const f = (q) => [q[0] * c - q[1] * sn, q[0] * sn + q[1] * c, q[2]]; p = f(p); n = f(n); }
          if (opt.roll) { const c = Math.cos(opt.roll * Math.PI / 180), sn = Math.sin(opt.roll * Math.PI / 180); const f = (q) => [q[0], q[2] * sn + q[1] * c, q[2] * c - q[1] * sn]; p = f(p); n = f(n); }
          if (opt.flip) { p = [-p[0], p[1], -p[2]]; n = [-n[0], n[1], -n[2]]; }
          v.push({ p, n, u: uv(i, 0), v: uv(i, 1) });
        }
        tris.push({ v, base, mr, bf, mf, rf });
      }
    }
  }
  return tris;
}

const sample = (T, u, v) => {
  u = u - Math.floor(u); v = v - Math.floor(v);
  const x = Math.min(T.w - 1, (u * T.w) | 0), y = Math.min(T.h - 1, (v * T.h) | 0), o = (y * T.w + x) * 4;
  return [T.d[o] / 255, T.d[o + 1] / 255, T.d[o + 2] / 255, T.d[o + 3] / 255];
};
const s2l = (c) => Math.pow(c, 2.2), l2s = (c) => Math.pow(Math.max(0, Math.min(1, c)), 1 / 2.2);

// Umgebung: weicher Himmel oben, dunkler Boden, zwei helle Softboxen (oben links, unten rechts als Kante)
function env(r) {
  const h = r[1] * 0.5 + 0.5;
  let e = 0.10 + 0.55 * Math.pow(h, 1.4);
  const box1 = Math.max(0, r[1] * 0.75 - r[2] * 0.35 + r[0] * 0.2) ; e += 1.1 * Math.pow(box1, 6);
  const box2 = Math.max(0, -r[1] * 0.2 + r[2] * 0.7); e += 0.35 * Math.pow(box2, 4);
  return e;
}

function render(tris, fwdSign, name) {
  // Bildraum: x_screen = Achse l (Lauf nach links), y_screen = oben. Modell kanonisch: Lauf -Z, oben +Y. Ansicht von der linken Seite (-X).
  let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
  for (const t of tris) for (const v of t.v) { const sx = v.p[2], sy = v.p[1]; minX = Math.min(minX, sx); maxX = Math.max(maxX, sx); minY = Math.min(minY, sy); maxY = Math.max(maxY, sy); }
  const pad = 0.04 * (maxX - minX);
  const scale = (W * SS) / (maxX - minX + 2 * pad);
  const Wp = W * SS, Hp = Math.ceil((maxY - minY + 2 * pad) * scale);
  const col = new Float32Array(Wp * Hp * 3), zb = new Float32Array(Wp * Hp).fill(1e9), cov = new Uint8Array(Wp * Hp);
  const L = (() => { const a = [-0.55, 0.65, -0.35]; const l = Math.hypot(...a); return a.map((x) => x / l); })(); // Hauptlicht: oben, von vorn-links
  const Vd = [-1, 0, 0]; // Blickrichtung vom Bild zum Betrachter (Betrachter bei -X)
  for (const t of tris) {
    const sp = t.v.map((v) => [(v.p[2] - minX + pad) * scale, (maxY - v.p[1] + pad) * scale, v.p[0]]);
    const x0 = Math.max(0, Math.floor(Math.min(sp[0][0], sp[1][0], sp[2][0]))), x1 = Math.min(Wp - 1, Math.ceil(Math.max(sp[0][0], sp[1][0], sp[2][0])));
    const y0 = Math.max(0, Math.floor(Math.min(sp[0][1], sp[1][1], sp[2][1]))), y1 = Math.min(Hp - 1, Math.ceil(Math.max(sp[0][1], sp[1][1], sp[2][1])));
    const den = (sp[1][1] - sp[2][1]) * (sp[0][0] - sp[2][0]) + (sp[2][0] - sp[1][0]) * (sp[0][1] - sp[2][1]);
    if (Math.abs(den) < 1e-9) continue;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const px = x + 0.5, py = y + 0.5;
      const a = ((sp[1][1] - sp[2][1]) * (px - sp[2][0]) + (sp[2][0] - sp[1][0]) * (py - sp[2][1])) / den;
      const b = ((sp[2][1] - sp[0][1]) * (px - sp[2][0]) + (sp[0][0] - sp[2][0]) * (py - sp[2][1])) / den;
      const c = 1 - a - b;
      if (a < 0 || b < 0 || c < 0) continue;
      const z = a * sp[0][2] + b * sp[1][2] + c * sp[2][2];   // größeres -x = näher am Betrachter bei -X: kleineres x ist näher => z=-x größer ist weiter weg
      const o = y * Wp + x;
      if (z >= zb[o]) continue;
      const v0 = t.v[0], v1 = t.v[1], v2 = t.v[2];
      let n = [a * v0.n[0] + b * v1.n[0] + c * v2.n[0], a * v0.n[1] + b * v1.n[1] + c * v2.n[1], a * v0.n[2] + b * v1.n[2] + c * v2.n[2]];
      const nl = Math.hypot(...n) || 1; n = n.map((q) => q / nl);
      if (n[0] * Vd[0] < 0 && false) n = n.map((q) => -q);
      const u = a * v0.u + b * v1.u + c * v2.u, v = a * v0.v + b * v1.v + c * v2.v;
      let bc = t.base ? sample(t.base, u, v) : [1, 1, 1, 1];
      if (t.base && bc[3] < 0.3 && false) continue;
      let alb = [s2l(bc[0]) * t.bf[0], s2l(bc[1]) * t.bf[1], s2l(bc[2]) * t.bf[2]].map((q) => q * 0.9 + 0.012);
      let metal = t.mf, rough = t.rf;
      if (t.mr) { const m = sample(t.mr, u, v); rough *= m[1]; metal *= m[2]; }
      // Beleuchtung
      const ndl = Math.max(0, n[0] * L[0] + n[1] * L[1] + n[2] * L[2]);
      const wrap = Math.max(0, (n[0] * L[0] + n[1] * L[1] + n[2] * L[2] + 0.25) / 1.25);
      const amb = 0.10 + 0.14 * (n[1] * 0.5 + 0.5);
      const d = n[0] * Vd[0] + n[1] * Vd[1] + n[2] * Vd[2];
      const r = [2 * d * n[0] - Vd[0], 2 * d * n[1] - Vd[1], 2 * d * n[2] - Vd[2]];
      const e = env(r);
      const fres = 0.04 + 0.96 * Math.pow(1 - Math.max(0, d), 5);
      const spec = 0.75 * (1 - rough * 0.65) * (metal * 1.0 + (1 - metal) * (0.08 + 0.4 * fres)) * e;
      const diffK = 1 - metal * 0.85;
      // helle Kante oben (Oberseiten fangen das Licht) und leichtes Gegenlicht an der Silhouette
      const rimTop = 1.5 * Math.pow(Math.max(0, n[1]), 4) * (0.6 + 0.4 * e);
      const rimEdge = 0.28 * Math.pow(1 - Math.max(0, d), 3) * (0.5 + n[1] * 0.5 > 0.3 ? 1 : 0.4);
      let rgb = [0, 0, 0];
      for (let k = 0; k < 3; k++) {
        const df = alb[k] * diffK * (amb + 0.8 * wrap * wrap + 0.9 * ndl);
        const sp2 = (metal > 0.3 ? alb[k] : 1) * spec * 0.95;
        rgb[k] = df + sp2 + rimTop * (metal > 0.3 ? 0.55 + 0.45 * alb[k] * 8 : 0.7) + rimEdge;
      }
      if (process.env.UNLIT) rgb = [alb[0] * 4, alb[1] * 4, alb[2] * 4];
      if (process.env.DBG && Math.random() < 0.00002) console.log('px', 'alb', alb.map((q) => q.toFixed(3)).join(','), 'metal', metal.toFixed(2), 'rough', rough.toFixed(2), 'n', n.map((q) => q.toFixed(2)).join(','), 'd', d.toFixed(2), 'e', e.toFixed(2), 'rimTop', rimTop.toFixed(2), 'rimEdge', rimEdge.toFixed(2), 'spec', spec.toFixed(3), 'rgb', rgb.map((q) => q.toFixed(2)).join(','));
      zb[o] = z; cov[o] = 1;
      col[o * 3] = rgb[0]; col[o * 3 + 1] = rgb[1]; col[o * 3 + 2] = rgb[2];
    }
  }
  // Auto-Belichtung: mittlere Helligkeit der sichtbaren Pixel auf etwa 110 von 255 bringen
  const tmf = (x) => l2s(x / (1 + 0.25 * x));
  const meanFor = (g) => { let sum = 0, n = 0; for (let i = 0; i < Wp * Hp; i += 5) if (cov[i]) { const lum = 0.3 * col[i * 3] + 0.59 * col[i * 3 + 1] + 0.11 * col[i * 3 + 2]; sum += 255 * tmf(lum * g); n++; } return sum / Math.max(1, n); };
  let lo = 0.2, hi = 40; for (let it = 0; it < 22; it++) { const mid = Math.sqrt(lo * hi); if (meanFor(mid) < (+process.env.MEAN || 100)) lo = mid; else hi = mid; }
  const gain = Math.sqrt(lo * hi); console.log(name, 'Belichtung', gain.toFixed(2), 'Mittel', meanFor(gain).toFixed(0));
  // Ausgabe: Farbe (Tonemap), Alpha aus Abdeckung, später auf 640 breit herunterrechnen
  const buf = Buffer.alloc(Wp * Hp * 4);
  for (let i = 0; i < Wp * Hp; i++) {
    const c = cov[i];
    const r = col[i * 3], g = col[i * 3 + 1], b = col[i * 3 + 2];
    const tm = (x) => l2s(x / (1 + 0.25 * x));
    buf[i * 4] = Math.round(255 * tm(r * gain)); buf[i * 4 + 1] = Math.round(255 * tm(g * gain)); buf[i * 4 + 2] = Math.round(255 * tm(b * gain)); buf[i * 4 + 3] = c ? 255 : 0;
  }
  return { buf, Wp, Hp };
}

fs.mkdirSync('public/assets/ui/weapons', { recursive: true });
for (const id of process.argv.slice(2)) {
  const S = SRC[id]; const file = `public/assets/models/${S.f}.glb`;
  if (!fs.existsSync(file)) { console.log(id, 'Modell fehlt:', file); continue; }
  const tris = await loadTris(file, S);
  const { buf, Wp, Hp } = render(tris, 1, id);
  // vormultiplizierte Kanten vermeiden: erst Farbe über Alpha-Flaechen ausdehnen (einfach: Downscale mit Premultiply)
  const pm = Buffer.from(buf);
  for (let i = 0; i < Wp * Hp; i++) { const a = pm[i * 4 + 3] / 255; pm[i * 4] *= a; pm[i * 4 + 1] *= a; pm[i * 4 + 2] *= a; }
  const small = await sharp(pm, { raw: { width: Wp, height: Hp, channels: 4 } }).resize(W, Math.round(Hp / SS), { kernel: 'lanczos3' }).raw().toBuffer({ resolveWithObject: true });
  const d = small.data;
  for (let i = 0; i < d.length; i += 4) { const a = d[i + 3] / 255; if (a > 0.003) { d[i] = Math.min(255, d[i] / a); d[i + 1] = Math.min(255, d[i + 1] / a); d[i + 2] = Math.min(255, d[i + 2] / a); } }
  await sharp(d, { raw: { width: small.info.width, height: small.info.height, channels: 4 } }).png({ compressionLevel: 9 }).toFile(`public/assets/ui/weapons/${id}.png`);
  console.log(id, small.info.width + 'x' + small.info.height, tris.length, 'Dreiecke');
}
