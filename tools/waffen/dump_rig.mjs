import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const doc = await io.read(process.argv[2]);
const root = doc.getRoot();
function walk(n, d) {
  const m = n.getMesh();
  let info = '';
  if (m) { let tris = 0; const mats = new Set(); for (const p of m.listPrimitives()) { const i = p.getIndices(); tris += (i ? i.getCount() : 0) / 3; mats.add(p.getMaterial()?.getName()); } info = ` MESH ${m.getName()} tris=${tris} mats=${[...mats]}${n.getSkin() ? ' SKIN' : ''}`; }
  if (d < 14) console.log(' '.repeat(d) + n.getName() + info);
  for (const c of n.listChildren()) walk(c, d + 1);
}
for (const n of root.getDefaultScene().listChildren()) walk(n, 0);
for (const a of root.listAnimations()) { let mx = 0; for (const s of a.listSamplers()) { const t = s.getInput(); mx = Math.max(mx, t.getMax([])[0]); } console.log('ANIM', a.getName(), mx.toFixed(2)); }
