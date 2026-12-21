// Teile-Tabelle eines Waffenmodells in kanonischen Koordinaten (l = nach vorn, u = oben, r = rechts), in Metern.
// Aufruf: node tools/waffen/analyze.mjs <datei.glb> <fwd x,y,z> <up x,y,z> <scale>
import { makeIO, collectParts, canonMatrix, bboxOf } from './prep_lib.mjs';
const [file, fwdS, upS, scaleS = '1'] = process.argv.slice(2);
const io = await makeIO();
const doc = await io.read(file);
const parts = collectParts(doc);
const C = canonMatrix({ fwd: fwdS.split(',').map(Number), up: upS.split(',').map(Number), scale: +scaleS });
// Gesamtbox
const all = bboxOf(parts.flatMap((p) => p.prims), C);
console.log('GESAMT  c.x(rechts) ' + all.mn[0].toFixed(3) + '..' + all.mx[0].toFixed(3) + '  c.y(oben) ' + all.mn[1].toFixed(3) + '..' + all.mx[1].toFixed(3) + '  c.z(-vorn) ' + all.mn[2].toFixed(3) + '..' + all.mx[2].toFixed(3));
const rows = parts.map((p) => { const b = bboxOf(p.prims, C); const tris = p.prims.reduce((s, q) => s + q.idx.length / 3, 0); return { name: p.name, tris, l: [-b.mx[2], -b.mn[2]], u: [b.mn[1], b.mx[1]], r: [b.mn[0], b.mx[0]], mat: p.prims[0].material?.getName() }; });
rows.sort((a, b) => a.l[0] - b.l[0]);
for (const r of rows) console.log(r.name.padEnd(34), String(r.tris).padStart(6), 'l', r.l.map((v) => v.toFixed(3)).join('..').padEnd(14), 'u', r.u.map((v) => v.toFixed(3)).join('..').padEnd(14), 'r', r.r.map((v) => v.toFixed(3)).join('..'), r.mat);
// Profil: höchster/tiefster Punkt je 1-cm-Streifen entlang l (nur nahe der Mittelebene |r|<0.012) -> hilft Kimme/Korn/Mündung/Magazinschacht finden
if (process.argv.includes('--profile')) {
  const bins = new Map();
  for (const p of parts) for (const q of p.prims) for (let i = 0; i < q.pos.length; i += 3) {
    const c = C.apply([q.pos[i], q.pos[i + 1], q.pos[i + 2]]);
    const l = -c[2], k = Math.floor(l / 0.01);
    if (Math.abs(c[0]) > 0.012) continue;
    const b = bins.get(k) || { top: -9, bot: 9 }; b.top = Math.max(b.top, c[1]); b.bot = Math.min(b.bot, c[1]); bins.set(k, b);
  }
  console.log('PROFIL (l: unten..oben)');
  console.log([...bins.keys()].sort((a, b) => a - b).map((k) => `${(k * 0.01).toFixed(2)}:${bins.get(k).bot.toFixed(3)}..${bins.get(k).top.toFixed(3)}`).join('  '));
}
