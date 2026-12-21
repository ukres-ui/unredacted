// Liest Dreiecke, Primitive (= Zeichenaufrufe), Materialien und Mass aller Modelle direkt aus den GLB-Dateien (ohne Spiel, ohne Browser).
// Aufruf: node tools/glb_stats.mjs [ordner] [--json datei]   -> Tabelle, absteigend nach Dreiecken
import fs from 'node:fs'; import path from 'node:path';

export function readGlb(file) {
  const b = fs.readFileSync(file);
  if (b.readUInt32LE(0) !== 0x46546c67) throw new Error('kein GLB: ' + file);
  const jl = b.readUInt32LE(12);
  const j = JSON.parse(b.slice(20, 20 + jl).toString('utf8'));
  return j;
}

// Quader (min/max) und Dreiecke des ganzen Modells in Modellkoordinaten (Knoten-Transformationen eingerechnet)
export function glbInfo(file) {
  const j = readGlb(file);
  let tris = 0, prims = 0;
  const mats = new Set();
  const mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
  const acc = j.accessors || [];
  const mul = (a, b) => { const o = new Array(16).fill(0); for (let i = 0; i < 4; i++) for (let k = 0; k < 4; k++) for (let n = 0; n < 4; n++) o[k * 4 + i] += a[n * 4 + i] * b[k * 4 + n]; return o; };
  const local = (n) => {
    if (n.matrix) return n.matrix;
    const t = n.translation || [0, 0, 0], q = n.rotation || [0, 0, 0, 1], s = n.scale || [1, 1, 1];
    const [x, y, z, w] = q;
    const m = [1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w), 0, 2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w), 0, 2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y), 0, 0, 0, 0, 1];
    for (let i = 0; i < 3; i++) { m[i] *= s[0]; m[4 + i] *= s[1]; m[8 + i] *= s[2]; }
    m[12] = t[0]; m[13] = t[1]; m[14] = t[2];
    return m;
  };
  const visit = (ni, parent) => {
    const n = j.nodes[ni];
    const m = mul(parent, local(n));
    if (n.mesh != null) {
      for (const p of j.meshes[n.mesh].primitives) {
        if (p.mode != null && p.mode !== 4) continue;
        prims++;
        mats.add(p.material);
        tris += (p.indices != null ? acc[p.indices].count : acc[p.attributes.POSITION].count) / 3;
        const a = acc[p.attributes.POSITION];
        if (a.min && a.max) {
          const div = a.normalized ? { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 }[a.componentType] || 1 : 1;
          for (let c = 0; c < 8; c++) {
            const v = [c & 1 ? a.max[0] : a.min[0], c & 2 ? a.max[1] : a.min[1], c & 4 ? a.max[2] : a.min[2]].map((q) => Math.max(-1e9, q / div));
            for (let k = 0; k < 3; k++) { const w = m[k] * v[0] + m[4 + k] * v[1] + m[8 + k] * v[2] + m[12 + k]; if (w < mn[k]) mn[k] = w; if (w > mx[k]) mx[k] = w; }
          }
        }
      }
    }
    for (const c of n.children || []) visit(c, m);
  };
  const I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  const sc = j.scenes[j.scene || 0];
  for (const r of sc.nodes) visit(r, I);
  return { tris: Math.round(tris), prims, mats: mats.size, min: mn, max: mx, size: [mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2]], bytes: fs.statSync(file).size };
}

if (process.argv[1] && process.argv[1].endsWith('glb_stats.mjs')) {
  const dir = process.argv.slice(2).find((a) => !a.startsWith('--') && a !== process.argv[process.argv.indexOf('--json') + 1]) || 'public/assets/models';
  const rows = [];
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.glb'))) {
    try { rows.push({ name: f.replace('.glb', ''), ...glbInfo(path.join(dir, f)) }); } catch (e) { rows.push({ name: f, err: e.message }); }
  }
  rows.sort((a, b) => (b.tris || 0) - (a.tris || 0));
  for (const r of rows) console.log(String(r.tris ?? '?').padStart(8), String(r.prims ?? '?').padStart(3), 'M' + r.mats, (r.bytes / 1024 | 0) + 'k', r.name, r.size ? r.size.map((v) => v.toFixed(2)).join('x') : r.err);
  const i = process.argv.indexOf('--json');
  if (i > 0) fs.writeFileSync(process.argv[i + 1], JSON.stringify(rows, null, 1));
}
