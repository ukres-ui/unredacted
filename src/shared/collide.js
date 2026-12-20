// Strahltests gegen die Quader der Karte (fuer Server und Offline-Server). Ohne three.js.
// Ein grobes Raster beschleunigt die Suche (jede Zelle 4 x 4 m kennt ihre Quader).
const CELL = 4;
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

// Baut die Strahltests fuer eine Karte (einmal je Karte, wird zwischengespeichert)
const CACHE = new Map();
export function makeWorld(map) {
  if (CACHE.has(map.ID)) return CACHE.get(map.ID);
  const BOX_LIST = map.BOX_LIST;
  const ORIGIN_X = -map.MAP_SIZE.w / 2 - 4, ORIGIN_Z = -map.MAP_SIZE.d / 2 - 4;
  const NX = Math.ceil((map.MAP_SIZE.w + 8) / CELL), NZ = Math.ceil((map.MAP_SIZE.d + 8) / CELL);
  function buildGrid(filter) {
    // Boden-Riesenquader weglassen (dafuer prueft cast y < 0)
    const boxes = BOX_LIST.filter((b) => filter(b) && !(b.kind === 'floor' && b.max[1] <= 0 && b.max[0] - b.min[0] > 50));
    const grid = Array.from({ length: NX * NZ }, () => []);
    boxes.forEach((b, i) => {
      const x0 = Math.max(0, Math.floor((b.min[0] - ORIGIN_X) / CELL)), x1 = Math.min(NX - 1, Math.floor((b.max[0] - ORIGIN_X) / CELL));
      const z0 = Math.max(0, Math.floor((b.min[2] - ORIGIN_Z) / CELL)), z1 = Math.min(NZ - 1, Math.floor((b.max[2] - ORIGIN_Z) / CELL));
      for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) grid[z * NX + x].push(i);
    });
    return { boxes, grid };
  }
  const BULLET = buildGrid((b) => b.solid);
  const SIGHT = buildGrid((b) => b.see);
  const WALK = buildGrid((b) => b.col && b.kind !== 'bound');
  let stamp = 1;
  const seen = new Uint32Array(Math.max(4096, BOX_LIST.length + 16));
  function cast(set, a, b, ignore = null) {
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
    const len = Math.hypot(dx, dy, dz);
    if (len < 1e-4) return -1;
    if (b[1] < -0.05 || a[1] < -0.05) return 0;
    stamp = (stamp + 1) >>> 0;
    if (stamp === 0) { seen.fill(0); stamp = 1; }
    let best = 2;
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
  const w = {
    // freie Schussbahn? (Holz/Glas zaehlt nicht als Hindernis)
    // steckt der Schuetze mit der Kamera knapp in einer Wand (anlehnen), zaehlt diese Box nicht
    bulletClear: (a, b) => cast(BULLET, a, b, (bx) => inBox(a, bx, 0)) < 0,
    // sieht ein Bot von a nach b? Buesche blockieren, ausser man steht selbst drin oder ist sehr nah
    sightClear: (a, b) => {
      const near = Math.hypot(b[0] - a[0], b[2] - a[2]) < 3;
      return cast(SIGHT, a, b, (bx) => bx.kind === 'bush' && (near || inBox(a, bx, 0.2) || inBox(b, bx, 0.2))) < 0;
    },
    walkClear: (a, b) => cast(WALK, a, b) < 0,
    firstHit: (a, b) => cast(BULLET, a, b),
  };
  CACHE.set(map.ID, w);
  return w;
}

export function inBox(p, b, pad = 0) {
  return p[0] >= b.min[0] - pad && p[0] <= b.max[0] + pad && p[1] >= b.min[1] - pad && p[1] <= b.max[1] + pad && p[2] >= b.min[2] - pad && p[2] <= b.max[2] + pad;
}
