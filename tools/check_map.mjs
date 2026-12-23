// Prueft eine Karte OHNE Spielstart: Wegenetz zusammenhaengend? Starts frei und auf Boden? Sicht von Start zu Start?
//   node tools/check_map.mjs bahnhof [--plan]
import { build } from 'esbuild';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

const id = process.argv[2] || 'bahnhof';
const R = path.resolve('.').replace(/\\/g, '/');
const entry = path.join(os.tmpdir(), 'unr-map-entry.js'), out = path.join(os.tmpdir(), 'unr-map.mjs');
fs.writeFileSync(entry, `export { graph, domPoints } from '${R}/src/shared/Room.js';
export { getMap } from '${R}/src/shared/maps/index.js';
export { makeWorld } from '${R}/src/shared/collide.js';`);
await build({ entryPoints: [entry], bundle: true, format: 'esm', platform: 'node', outfile: out, loader: { '.json': 'json' }, logLevel: 'error' });
const { graph, getMap, makeWorld, domPoints } = await import(pathToFileURL(out).href + '?' + Date.now());

const M = getMap(id);
const px = (x) => (x - M.W(0)).toFixed(1), py = (z) => (M.Z(0) - z).toFixed(1);
const t = performance.now();
const g = graph(M);
if (g.info) console.log(`Moebel ${g.info.moebel}, davon fest fuer Bots ${g.info.solid}, Strecken wegen Moebeln gesperrt ${g.info.cut}, wieder geoeffnet ${g.info.reopened}`);
console.log(`Quader ${M.BOX_LIST.length}, Knoten ${g.nodes.length}, Kanten ${g.nodes.reduce((s, n) => s + n.e.length, 0)}, Netz in ${(performance.now() - t).toFixed(0)} ms`);
let bad = 0;
const say = (s) => { bad++; console.log('  PROBLEM ' + s); };

const back = g.nodes.map(() => []);
g.nodes.forEach((n, i) => n.e.forEach((e) => back[e.to].push(i)));
const bfs = (start, next) => {
  const s = new Set([start]), q = [start];
  while (q.length) for (const v of next(q.shift())) if (!s.has(v)) { s.add(v); q.push(v); }
  return s;
};
const near = (p) => {
  let b = -1, d = 1e9;
  g.nodes.forEach((n, i) => { const k = Math.hypot(n.p[0] - p[0], (n.p[1] - p[1]) * 3, n.p[2] - p[2]); if (k < d) { d = k; b = i; } });
  return b;
};
const root = near(M.SPAWNS.A[0].p);
const to = bfs(root, (u) => g.nodes[u].e.map((e) => e.to)), from = bfs(root, (u) => back[u]);
g.nodes.forEach((n, i) => { if (!to.has(i) || !from.has(i)) say(`Knoten nicht verbunden: ${px(n.p[0])}, ${py(n.p[2])}, Hoehe ${n.p[1]}`); });

const col = M.BOX_LIST.filter((x) => x.col && x.kind !== 'bound');
const stuck = (p, r) => col.find((x) => p[0] > x.min[0] - r && p[0] < x.max[0] + r && p[2] > x.min[2] - r && p[2] < x.max[2] + r && x.max[1] > p[1] + 0.35 && x.min[1] < p[1] + 1.75);
const floor = (p) => col.some((x) => p[0] >= x.min[0] && p[0] <= x.max[0] && p[2] >= x.min[2] && p[2] <= x.max[2] && Math.abs(x.max[1] - p[1]) < 0.36);
for (const k of ['A', 'B', 'FREE']) for (const s of M.SPAWNS[k]) {
  const h = stuck(s.p, 0.35), at = `Start ${k} ${px(s.p[0])},${py(s.p[2])}`;
  if (h) say(`${at} steckt in ${h.kind} ${h.mat}`);
  if (!floor(s.p)) say(`${at} ohne Boden`);
}
g.nodes.forEach((n) => { const h = n.p[1] < 0.1 && stuck(n.p, 0.2); if (h) say(`Knoten ${px(n.p[0])},${py(n.p[2])} steckt in ${h.kind} ${h.mat}`); });

const w = makeWorld(M);
let see = 0;
for (const a of M.SPAWNS.A) for (const c of M.SPAWNS.B) if (w.sightClear([a.p[0], a.p[1] + 1.6, a.p[2]], [c.p[0], c.p[1] + 1.4, c.p[2]])) see++;
console.log(`Sicht von Start zu Start: ${see} von ${M.SPAWNS.A.length * M.SPAWNS.B.length}`);
console.log('Eroberungspunkte: ' + domPoints(M).map((d) => `${d.id} ${px(d.p[0])},${py(d.p[2])}`).join(' | '));
if (process.argv.includes('--plan')) for (let y = M.MAP_SIZE.d - 1; y >= 0; y -= 2) {
  let l = '';
  for (let x = 0.5; x < M.MAP_SIZE.w; x++) {
    const X = M.W(x), Z = M.Z(y);
    const c = col.find((q) => X > q.min[0] && X < q.max[0] && Z > q.min[2] && Z < q.max[2] && q.max[1] > 0.4 && q.min[1] < 1.4);
    l += c ? (c.kind === 'wall' ? '#' : 'o') : g.nodes.some((n) => n.p[1] < 0.5 && Math.abs(n.p[0] - X) < 0.5 && Math.abs(n.p[2] - Z) < 1) ? '+' : '.';
  }
  console.log(l);
}
console.log(bad ? `${bad} PROBLEME` : 'KARTE GUT');
process.exit(bad ? 1 : 0);
