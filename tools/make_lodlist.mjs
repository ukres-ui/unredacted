// Schreibt src/world/lodList.js: welche Modelle auf "Mittel" bzw. "Hoch" als vereinfachte Fassung (*_lod.glb) geladen werden.
// Kleine Dinge mit vielen Dreiecken (Buecher, Dosen, Schachteln) sieht man nie so nah, dass es auffaellt. Aufruf: node tools/make_lodlist.mjs
import fs from 'node:fs';
import { glbInfo } from './glb_stats.mjs';
const D = 'public/assets/models/', mid = [], high = []; let save = 0;
for (const f of fs.readdirSync(D)) {
  if (!f.endsWith('_lod.glb') || /operator/.test(f)) continue;
  const n = f.slice(0, -8), a = glbInfo(D + n + '.glb'), s = Math.max(...a.size);
  if ((s < 1.2 && a.tris > 1200) || a.tris > 9000) { mid.push(n); save += a.tris; }
  if (s < 0.6 && a.tris > 4000) high.push(n);
}
fs.writeFileSync('src/world/lodList.js', `// erzeugt von tools/make_lodlist.mjs, nicht von Hand aendern\nexport const LOD_MID = new Set(${JSON.stringify(mid)});\nexport const LOD_HIGH = new Set(${JSON.stringify(high)});\n`);
console.log('Mittel', mid.length, 'Hoch', high.length, 'Dreiecke vorher', save);
