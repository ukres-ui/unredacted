import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
for (const id of process.argv.slice(2)) { const d = await io.read(`public/assets/models/w_${id}.glb`); for (const m of d.getRoot().listMaterials()) console.log(id, m.getName(), 'M', m.getMetallicFactor(), 'R', m.getRoughnessFactor(), 'base', !!m.getBaseColorTexture(), 'mr', !!m.getMetallicRoughnessTexture(), 'n', !!m.getNormalTexture(), m.getBaseColorFactor().map((x)=>+x.toFixed(2)).join(',')); }
