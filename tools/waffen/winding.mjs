// Prüft Wicklung gegen Vertex-Normalen und "außen" (vom Schwerpunkt weg) je Mesh. node tools/waffen/winding.mjs <glb ...>
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
for (const f of process.argv.slice(2)) {
  const d = await io.read(f);
  for (const node of d.getRoot().listNodes()) {
    const m = node.getMesh(); if (!m) continue;
    const M = node.getWorldMatrix(); const det = M[0] * (M[5] * M[10] - M[9] * M[6]) - M[4] * (M[1] * M[10] - M[9] * M[2]) + M[8] * (M[1] * M[6] - M[5] * M[2]);
    for (const p of m.listPrimitives()) {
      const P = p.getAttribute('POSITION'), N = p.getAttribute('NORMAL'), I = p.getIndices();
      const cnt = P.getCount(); let cx = 0, cy = 0, cz = 0; const v = [];
      for (let i = 0; i < cnt; i++) { P.getElement(i, v); cx += v[0]; cy += v[1]; cz += v[2]; } cx /= cnt; cy /= cnt; cz /= cnt;
      let agree = 0, out = 0, nt = 0, nOut = 0;
      const a = [], b = [], c = [], na = [];
      const tris = I ? I.getCount() / 3 : cnt / 3;
      for (let t = 0; t < tris; t += Math.max(1, Math.floor(tris / 400))) {
        const ia = I ? I.getScalar(t * 3) : t * 3, ib = I ? I.getScalar(t * 3 + 1) : t * 3 + 1, ic = I ? I.getScalar(t * 3 + 2) : t * 3 + 2;
        P.getElement(ia, a); P.getElement(ib, b); P.getElement(ic, c); N.getElement(ia, na);
        const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
        const g = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
        const dot = g[0] * na[0] + g[1] * na[1] + g[2] * na[2];
        const ct = [(a[0] + b[0] + c[0]) / 3 - cx, (a[1] + b[1] + c[1]) / 3 - cy, (a[2] + b[2] + c[2]) / 3 - cz];
        nt++; if (dot > 0) agree++; if (na[0] * ct[0] + na[1] * ct[1] + na[2] * ct[2] > 0) nOut++; if (g[0] * ct[0] + g[1] * ct[1] + g[2] * ct[2] > 0) out++;
      }
      console.log(f.split('/').pop().padEnd(14), node.getName().padEnd(30), 'det', det.toFixed(3), 'Wicklung=Normale', (100 * agree / nt).toFixed(0) + '%', 'Normale außen', (100 * nOut / nt).toFixed(0) + '%', 'Wicklung außen', (100 * out / nt).toFixed(0) + '%');
    }
  }
}
