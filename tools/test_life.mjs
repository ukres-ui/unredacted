// Rechentest fuer src/world/Life.js ohne Spielstart: Rapier in Node, Attrappen fuer Spiel/Audio/Renderer.
// Nutzung: node tools/test_life.mjs [hof|ruine] [turbo]
import * as THREE from 'three';
import { Physics, G, groups } from '../src/core/Physics.js';
import { Life } from '../src/world/Life.js';
import { getMap } from '../src/shared/maps/index.js';

const mapId = process.argv[2] || 'hof', turbo = process.argv.includes('turbo');
const M = getMap(mapId);
const warns = [];
const ow = console.warn; console.warn = (...a) => { warns.push(a.map(String).join(' ')); };
const physics = new Physics(); await physics.init();
const R = physics.R;
for (const b of M.BOX_LIST) {
  if (!b.col) continue;
  const w = b.max[0] - b.min[0], h = b.max[1] - b.min[1], d = b.max[2] - b.min[2];
  const col = physics.addStaticBox(new THREE.Vector3((b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2), new THREE.Vector3(w / 2, h / 2, d / 2), null, {});
  const ci = physics.colliderInfo.get(col.handle); ci.src = 'box'; ci.box = b;
  physics.boxCol = physics.boxCol || new Map(); physics.boxCol.set(b, col);
  if (b.kind === 'fence' || b.kind === 'bound' || b.kind === 'rail') { col.setCollisionGroups(groups(G.BLOCK, G.PLAYER)); physics.colliderInfo.set(col.handle, { surface: 'metal', kind: 'pass' }); }
}
{ const ts = physics.world.timestep; physics.world.timestep = 1e-5; physics.world.step(); physics.world.timestep = ts; }

const scene = new THREE.Scene(); scene.fog = new THREE.FogExp2(0x0b0d12, 0.02);
const camera = new THREE.PerspectiveCamera(75, 16 / 9, 0.1, 200); camera.position.set(W0(30), 1.7, Z0(3));
function W0(px) { return M.W(px); } function Z0(py) { return M.Z(py); }
const plays = {};
const audio = {
  ctx: { currentTime: 0, createBuffer: (c, len, sr) => ({ length: len, sr, copyToChannel() {} }) }, buffers: new Map(),
  play(name, o) { plays[name] = (plays[name] || 0) + 1; return { src: { stop() {} }, gain: { gain: { setTargetAtTime() {} } } }; },
};
const feed = []; 
const game = { engine: { scene, camera, renderer: { getDrawingBufferSize: (v) => v.set(1280, 720) } },
  settings: { get: (k) => (k === 'turbo' ? turbo : k === 'detail' ? (turbo ? 0 : 2) : 0) }, audio, state: 'play', avatars: { list: [] }, hud: { feed: (t) => feed.push(t) } };
const placed = [];
const level = { M, physics, scene, game, kit: {}, boxCol: physics.boxCol, moon: null, isIndoor: (p) => M.isIndoor(p.x, p.y, p.z), place: (...a) => { placed.push(a); return new THREE.Group(); } };
const life = new Life(level, game);
console.log('Modelle:', life.models().join(', '));
life.reserve({ keepOut: [] });
life.build();
console.log('gebaut:', life.built, 'Teile:', life.parts.map((p) => p.name).join(', '));
const t0 = performance.now();
let frames = 0;
const step = (sec) => { for (let i = 0; i < sec * 60; i++) { life.update(1 / 60, camera.position); frames++; } };
step(20);
console.log('Tauben (0=am Boden):', life.birds ? life.birds.map((b) => b.st).join('') : '-');
// Schuss neben die Tauben: alle fliegen auf
if (life.birds) {
  const b0 = life.birds[0];
  life.noise(new THREE.Vector3(b0.x + 5, b0.y, b0.z), 40, 'shot');
  step(1.5);
  console.log('nach Schuss:', life.birds.map((b) => b.st).join(''), 'Flaps', plays.life_flap || 0);
  step(25); console.log('nach 25 s:', life.birds.map((b) => b.st).join(''));
  step(40); console.log('nach 40 s:', life.birds.map((b) => b.st).join(''));
  // Taube abschiessen
  const L = life.birds[1].L; const hit = life.hit(L, new THREE.Vector3(life.birds[1].x, life.birds[1].y, life.birds[1].z), null);
  console.log('Taube getroffen:', hit);
}
{ const ts = physics.world.timestep; physics.world.timestep = 1e-5; physics.world.step(); physics.world.timestep = ts; }
// Zerstoerbares per Strahl treffen wie WeaponManager
let hits = 0, kinds = {};
for (const col of life.colliders) {
  const info = physics.colliderInfo.get(col.handle); if (!info || info.kind !== 'panel') continue;
  const t = col.translation(); kinds[info.panel.life.type] = (kinds[info.panel.life.type] || 0) + 1;
  if (info.panel.life.type === 'dove') continue;
  const o = new THREE.Vector3(t.x + 1.5, t.y, t.z), d = new THREE.Vector3(-1, 0, 0);
  const r = physics.ray(o, d, 4);
  if (r && r.info.kind === 'panel') { hits++; life.hit(r.info.panel.life, r.point, d); }
}
console.log('Panel-Collider:', JSON.stringify(kinds), 'per Strahl getroffen:', hits);
step(3);
life.explosion(new THREE.Vector3(camera.position.x, 1, camera.position.z));
step(2);
const ms = (performance.now() - t0) / frames;
console.log('mittlere Rechenzeit je Bild (Node, inkl. Tauben-Sim):', ms.toFixed(3), 'ms;', 'Klaenge gespielt:', JSON.stringify(plays));
console.log('Partikel normal/additiv:', life.fxN ? life.fxN.n : '-', life.fxA ? life.fxA.n : '-', 'HUD:', feed.join('|'));
life.dispose();
console.warn = ow;
console.log(warns.length ? 'WARNUNGEN:\n' + [...new Set(warns)].join('\n') : 'keine Warnungen');
process.exit(0);
