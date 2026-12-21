import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const d = await io.read(process.argv[2]);
for (const n of d.getRoot().listNodes()) { const m = n.getMesh(); if (!m) continue; const M = n.getWorldMatrix(); let mn = [1e9,1e9,1e9], mx = [-1e9,-1e9,-1e9]; for (const p of m.listPrimitives()) { const a = p.getAttribute('POSITION'); const v = []; for (let i = 0; i < a.getCount(); i++) { a.getElement(i, v); const w = [M[0]*v[0]+M[4]*v[1]+M[8]*v[2]+M[12], M[1]*v[0]+M[5]*v[1]+M[9]*v[2]+M[13], M[2]*v[0]+M[6]*v[1]+M[10]*v[2]+M[14]]; for (let k=0;k<3;k++){mn[k]=Math.min(mn[k],w[k]);mx[k]=Math.max(mx[k],w[k]);} } } console.log(n.getName().padEnd(28), mn.map((x)=>x.toFixed(3)).join(','), '..', mx.map((x)=>x.toFixed(3)).join(','), 'prims', m.listPrimitives().length, 'skin', !!n.getSkin()); }
