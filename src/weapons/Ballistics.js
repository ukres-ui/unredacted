import * as THREE from 'three';
import { G } from '../core/Physics.js';

// Kugelbahn mit Durchschuss: Holz (Sperrholzwaende, Kisten, Paletten) und Pappe lassen die Kugel durch, sie verliert
// dabei Energie. Die Dicke wird gemessen, indem von hinten zurueck auf denselben Koerper gezielt wird.
// (UE: mehrere Line Traces mit Physical Materials; Durchschlag ueber eine "Penetration Depth" je Material.)

// Widerstand je Material: 1 = Holz, Pappe fast nichts, alles andere stoppt
const RESIST = { wood: 1.0, crate: 0.3, cardboard: 0.25, flesh: 3.0 };  // crate = hohle Holzkiste
const _r = new THREE.Vector3();

export function traceBullet(game, origin, dir, { range = 150, power = 0.2, filter = G.WORLD | G.DYNAMIC | G.RAGDOLL } = {}) {
  const P = game.physics;
  const hits = [];
  const o = origin.clone();
  let travelled = 0;
  let left = power;            // "Meter Holz", die die Kugel noch schafft
  let energy = 1;
  for (let i = 0; i < 5 && travelled < range; i++) {
    const w = P.ray(o, dir, range - travelled, { filter });
    if (!w) break;
    const hit = { ...w, total: travelled + w.distance, energy, energyAfter: 0, exit: null };
    hits.push(hit);
    const k = RESIST[w.info.surface];
    if (!k || w.info.kind === 'ragdoll') break;
    // Dicke messen: von (Eintritt + maximaler Weg) zurueck auf denselben Collider
    const maxT = left / k;
    const backStart = w.point.clone().addScaledVector(dir, maxT + 0.004);
    const ray = new P.R.Ray({ x: backStart.x, y: backStart.y, z: backStart.z }, { x: -dir.x, y: -dir.y, z: -dir.z });
    const back = w.collider.castRayAndGetNormal(ray, maxT + 0.004, true);
    if (!back || back.timeOfImpact <= 1e-4) break;            // zu dick: steckt fest
    const thick = maxT + 0.004 - back.timeOfImpact;
    if (thick <= 0) break;
    left -= thick * k;
    energy *= Math.max(0.15, 1 - (thick * k) / Math.max(1e-3, power) * 0.65);
    const exitP = backStart.clone().addScaledVector(dir, -back.timeOfImpact);
    hit.exit = { point: exitP, normal: _r.set(back.normal.x, back.normal.y, back.normal.z).clone(), thick };
    hit.energyAfter = energy;
    travelled = hit.total + thick + 0.004;
    o.copy(exitP).addScaledVector(dir, 0.004);
  }
  return hits;
}

// Schadensabfall mit der Entfernung: bis `ab` Meter voller Schaden, bis `bis` Meter weich bis zum Rest-Faktor, danach Rest.
// falloff = [ab, bis, rest] aus weapons.json. Der Server rechnet gleich; der Client nur zur Anzeige.
export function falloffFactor(falloff, dist) {
  if (!falloff) return 1;
  const [a, b, rest] = falloff;
  if (dist <= a) return 1;
  if (dist >= b) return rest;
  const t = (dist - a) / Math.max(1e-6, b - a);
  return 1 + (rest - 1) * t;
}
