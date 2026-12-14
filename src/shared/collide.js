// Strahltests gegen die Quader der Karte (fuer Server und Offline-Server). Ohne three.js.
// Ein grobes Raster beschleunigt die Suche (jede Zelle 4 x 4 m kennt ihre Quader).
import { BOX_LIST } from './map.js';

const CELL = 4;
const ORIGIN_X = -32, ORIGIN_Z = -26, NX = 17, NZ = 14;

function buildGrid(filter) {
  const boxes = BOX_LIST.filter(filter);
  const grid = Array.from({ length: NX * NZ }, () => []);
  boxes.forEach((b, i) => {
    const x0 = Math.max(0, Math.floor((b.min[0] - ORIGIN_X) / CELL)), x1 = Math.min(NX - 1, Math.floor((b.max[0] - ORIGIN_X) / CELL));
    const z0 = Math.max(0, Math.floor((b.min[2] - ORIGIN_Z) / CELL)), z1 = Math.min(NZ - 1, Math.floor((b.max[2] - ORIGIN_Z) / CELL));
    for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) grid[z * NX + x].push(i);
  });
  return { boxes, grid };
}

// Kugeln: alles, was "solid" ist (Holz, Glas, Zaun lassen durch). Boden-Riesenquader weglassen, dafuer y < 0 pruefen.
const BULLET = buildGrid((b) => b.solid && b.max[0] - b.min[0] < 50);
// Sicht der Bots: Waende, Moebel, Buesche
const SIGHT = buildGrid((b) => b.see && b.max[0] - b.min[0] < 50);
// Laufen der Bots (Kanten pruefen): alles mit Kollision ausser Kartengrenze
const WALK = buildGrid((b) => b.col && b.kind !== 'bound' && b.max[0] - b.min[0] < 50);

function rayBox(ox, oy, oz, dx, dy, dz, b, maxT) {
  let t0 = 0, t1 = maxT;
  const o = [ox, oy, oz], d = [dx, dy, dz];
  for (let a = 0; a < 3; a++) {
    if (Math.abs(d[a]) < 1e-9) { if (o[a] < b.min[a] || o[a] > b.max[a]) return -1; continue; }
    const inv = 1 / d[a];
    let n = (b.min[a] - o[a]) * inv, f = (b.max[a] - o[a]) * inv;
    if (n > f) { const t = n; n = f; f = t; }
    if (n > t0) t0 = n;
    if (f < t1) t1 = f;
    if (t0 > t1) return -1;
  }
  return t0;
}

let stamp = 1;
const seen = new Uint32Array(4096);

// erster Treffer auf dem Weg von a nach b (Anteil 0..1) oder -1
function cast(set, a, b, ignore = null) {
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
  const len = Math.hypot(dx, dy, dz);
  if (len < 1e-4) return -1;
  if (b[1] < -0.05 || a[1] < -0.05) return 0;
  stamp++;
  let best = 2;
  // Zellen entlang der Linie (in kleinen Schritten, genuegt bei 4-m-Zellen)
  const steps = Math.ceil(len / (CELL * 0.5)) + 1;
  for (let s = 0; s <= steps; s++) {
    const k = s / steps;
    const cx = Math.floor((a[0] + dx * k - ORIGIN_X) / CELL), cz = Math.floor((a[2] + dz * k - ORIGIN_Z) / CELL);
    for (let ox = -1; ox <= 1; ox++) for (let oz = -1; oz <= 1; oz++) {
      const x = cx + ox, z = cz + oz;
      if (x < 0 || z < 0 || x >= NX || z >= NZ) continue;
      for (const i of set.grid[z * NX + x]) {
        if (seen[i] === stamp) continue;
        seen[i] = stamp;
        const bx = set.boxes[i];
        if (ignore && ignore(bx)) continue;
        const t = rayBox(a[0], a[1], a[2], dx, dy, dz, bx, 1);
        if (t >= 0 && t < best) best = t;
      }
    }
  }
  return best <= 1 ? best : -1;
}

// freie Schussbahn? (Holz/Glas zaehlt nicht als Hindernis)
export function bulletClear(a, b) { return cast(BULLET, a, b) < 0; }
// sieht ein Bot von a nach b? Buesche blockieren, ausser man steht selbst drin oder ist sehr nah
export function sightClear(a, b) {
  const near = Math.hypot(b[0] - a[0], b[2] - a[2]) < 3;
  return cast(SIGHT, a, b, (bx) => bx.kind === 'bush' && (near || inBox(a, bx, 0.2) || inBox(b, bx, 0.2))) < 0;
}
export function walkClear(a, b) { return cast(WALK, a, b) < 0; }
export function firstHit(a, b) { return cast(BULLET, a, b); }

export function inBox(p, b, pad = 0) {
  return p[0] >= b.min[0] - pad && p[0] <= b.max[0] + pad && p[1] >= b.min[1] - pad && p[1] <= b.max[1] + pad && p[2] >= b.min[2] - pad && p[2] <= b.max[2] + pad;
}
