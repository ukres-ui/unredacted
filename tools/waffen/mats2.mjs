import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import sharp from 'sharp';
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const d = await io.read(process.argv[2]);
for (const m of d.getRoot().listMaterials()) {
  const t = m.getBaseColorTexture(); let avg = '-';
  if (t) { const st = await sharp(Buffer.from(t.getImage())).stats(); avg = st.channels.slice(0, 3).map((c) => c.mean.toFixed(0)).join(','); }
  const mr = m.getMetallicRoughnessTexture(); let mra = '-';
  if (mr) { const st = await sharp(Buffer.from(mr.getImage())).stats(); mra = st.channels.slice(0, 3).map((c) => c.mean.toFixed(0)).join(','); }
  console.log(m.getName().padEnd(22), 'bf', m.getBaseColorFactor().map((x) => +x.toFixed(2)).join(','), 'tex', avg, 'mr', mra, 'M', m.getMetallicFactor(), 'R', +m.getRoughnessFactor().toFixed(2), 'emis', m.getEmissiveFactor().join(','), 'ext', m.listExtensions?.().map((e)=>e.extensionName).join('|') || '');
}
let vc = 0; for (const me of d.getRoot().listMeshes()) for (const p of me.listPrimitives()) if (p.getAttribute('COLOR_0')) vc++; console.log('vertexcolor prims', vc);
