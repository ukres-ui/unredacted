// Waagerechte Schnitte durch das (aufbereitete) Modell: zeigt, wo Material liegt (l-Bereiche) bei gegebener Höhe u. Hilft, den Pistolengriff zu finden.
// node tools/waffen/slice.mjs <id> <lmin> <lmax> <umin> <umax> [stepU]
import { THREE, loadGlb } from './nodeload.mjs';
const [id, l0, l1, u0, u1, st = '0.01'] = process.argv.slice(2);
const g = await loadGlb('w_' + id);
g.scene.updateMatrixWorld(true);
const pts = [];
g.scene.traverse((o) => { if (!o.isMesh || o.name === 'mag') return; const p = o.geometry.attributes.position; const v = new THREE.Vector3(); for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld); pts.push([-v.z, v.y, v.x]); } });
for (let u = +u1; u >= +u0 - 1e-9; u -= +st) {
  const row = pts.filter((p) => Math.abs(p[1] - u) < +st / 2 && p[0] >= +l0 && p[0] <= +l1 && Math.abs(p[2]) < 0.02).map((p) => p[0]).sort((a, b) => a - b);
  // Cluster
  const cl = []; for (const l of row) { const c = cl[cl.length - 1]; if (c && l - c[1] < 0.012) c[1] = l; else cl.push([l, l]); }
  console.log('u', u.toFixed(3), cl.map((c) => c[0].toFixed(3) + '..' + c[1].toFixed(3)).join('  '));
}
