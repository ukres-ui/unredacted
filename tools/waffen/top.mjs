// Höhenprofil (höchster Punkt je Streifen) des aufbereiteten Modells, Mittelstreifen |r|<w. node tools/waffen/top.mjs <id> [l0 l1] [bin=0.01] [w=0.012]
import { THREE, loadGlb } from './nodeload.mjs';
const [id, l0 = '-9', l1 = '9', bin = '0.01', w = '0.012'] = process.argv.slice(2);
const g = await loadGlb('w_' + id); g.scene.updateMatrixWorld(true);
const rows = new Map();
g.scene.traverse((o) => { if (!o.isMesh) return; const p = o.geometry.attributes.position; const v = new THREE.Vector3(); for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld); const l = -v.z; if (l < +l0 || l > +l1 || Math.abs(v.x) > +w) continue; const k = Math.floor(l / +bin); const r = rows.get(k) || { t: -9, b: 9 }; r.t = Math.max(r.t, v.y); r.b = Math.min(r.b, v.y); rows.set(k, r); } });
console.log(id, 'ursprung = griff; l: unten..oben');
console.log([...rows.keys()].sort((a, b) => a - b).map((k) => `${(k * +bin).toFixed(2)}:${rows.get(k).b.toFixed(3)}..${rows.get(k).t.toFixed(3)}`).join('  '));
console.log('sockets', JSON.stringify(g.scene.userData.sockets));
