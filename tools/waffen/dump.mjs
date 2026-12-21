import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { getBounds } from '@gltf-transform/functions';
const f = process.argv[2];
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(f);
const root = doc.getRoot();
console.log('scene bounds', JSON.stringify(getBounds(root.getDefaultScene())));
function walk(n, d) {
  const m = n.getMesh();
  let info = '';
  if (m) {
    let tris = 0; const mats = new Set();
    for (const p of m.listPrimitives()) { const i = p.getIndices(); tris += (i ? i.getCount() : p.getAttribute('POSITION').getCount()) / 3; mats.add(p.getMaterial()?.getName()); }
    const b = getBounds(n);
    info = ` MESH ${m.getName()} tris=${tris} mats=${[...mats]} bb=[${b.min.map(v=>v.toFixed(3))}]..[${b.max.map(v=>v.toFixed(3))}]`;
  }
  const t = n.getTranslation().map(v=>+v.toFixed(3)), r = n.getRotation().map(v=>+v.toFixed(3)), s = n.getScale().map(v=>+v.toFixed(3));
  console.log(' '.repeat(d*2) + n.getName() + ` T${t} R${r} S${s}` + info + (n.getSkin()?' SKIN':''));
  for (const c of n.listChildren()) walk(c, d+1);
}
for (const n of root.getDefaultScene().listChildren()) walk(n, 0);
console.log('MATERIALS');
for (const m of root.listMaterials()) {
  const bt = m.getBaseColorTexture(), mr = m.getMetallicRoughnessTexture(), nt = m.getNormalTexture(), et = m.getEmissiveTexture(), ot = m.getOcclusionTexture();
  const sz = (t) => t ? (t.getSize()||[]).join('x') + ':' + (t.getMimeType()||'').split('/')[1] + ':' + Math.round(t.getImage().length/1024)+'k' : '-';
  console.log(m.getName(), 'base', sz(bt), 'mr', sz(mr), 'n', sz(nt), 'e', sz(et), 'ao', sz(ot), 'alpha', m.getAlphaMode(), 'bc', m.getBaseColorFactor().map(v=>+v.toFixed(2)), 'met', m.getMetallicFactor(), 'rough', m.getRoughnessFactor());
}
console.log('anims', root.listAnimations().length, 'skins', root.listSkins().length);
