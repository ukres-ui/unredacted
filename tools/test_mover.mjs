// Bewegungstest ohne Browser: Stufen, Waende, niedrige Decken, Sprung. node tools/test_mover.mjs
import R from '@dimforge/rapier3d-compat';
import { Mover } from '../src/player/Mover.js';
await R.init();
const h = 1 / 60; let bad = 0;
function sim(boxes, { speed = 4, ang = 0, n = 240, jump = 0, height = 1.8, start = [0, 0, 0] } = {}) {
  const w = new R.World({ x: 0, y: -9.81, z: 0 });
  for (const [a, b] of [[[-20, -1, -20], [20, 0, 20]], ...boxes]) w.createCollider(R.ColliderDesc.cuboid((b[0] - a[0]) / 2, (b[1] - a[1]) / 2, (b[2] - a[2]) / 2).setTranslation((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2).setCollisionGroups(0x0001ffff));
  const body = w.createRigidBody(R.RigidBodyDesc.kinematicPositionBased());
  const m = new Mover(R, w, body, 0x00020001, 0x00020001); m.setShape(height, 0.3, 0x00020001);
  const f = { x: start[0], y: start[1], z: start[2] }; body.setTranslation({ x: f.x, y: f.y + m.mid, z: f.z }, true); w.step();
  let vy = 0, g = true, vx = 0, vz = 0, stuck = 0, maxY = 0;
  for (let i = 0; i < n; i++) {
    const tx = speed * Math.cos(ang), tz = speed * Math.sin(ang), A = 45 * h;
    vx += Math.max(-A, Math.min(A, tx - vx)); vz += Math.max(-A, Math.min(A, tz - vz));
    if (i === 30 && jump) { vy = jump; g = false; }
    vy = g ? 0 : vy - 14 * h;
    const o = m.move(f, vx * h, vy * h, vz * h, g); g = o.grounded; if (g) vy = 0;
    vx = o.x / h; vz = o.z / h; maxY = Math.max(maxY, f.y);
    body.setNextKinematicTranslation({ x: f.x, y: f.y + m.mid, z: f.z }); w.step();
    if (Math.hypot(o.x, o.z) < 1e-4) stuck++;
  }
  return { ...f, g, stuck, maxY };
}
const ok = (name, c, r) => { if (!c) { bad++; } console.log(c ? 'ok    ' : 'FEHLER', name, c ? '' : JSON.stringify(r)); };
for (const s of [0.05, 0.12, 0.2, 0.3, 0.35]) for (const sp of [0.6, 1.2, 2.5, 4, 7.4]) for (const a of [0, 0.7, 1.2]) {
  const r = sim([[[1, 0, -20], [20, s, 20]]], { speed: sp, ang: a, n: Math.ceil(2.2 / (sp * Math.cos(a)) * 60) }); ok(`Stufe ${s} Tempo ${sp} Winkel ${a}`, Math.abs(r.y - s) < 0.02 && r.x > 1.6, r); }
{ const r = sim([[[1, 0, -20], [20, 0.5, 20]]]); ok('Mauer 0,5 m haelt', r.x < 0.75 && r.y < 0.02, r); }
{ const r = sim([[[1, 0, -20], [1.2, 3, 20]]], { ang: 0.8 }); ok('gleitet an der Wand entlang', r.x < 0.75 && r.z > 8, r); }
{ const st = []; for (let i = 0; i < 12; i++) st.push([[1 + i * 0.28, 0, -2], [1 + (i + 1) * 0.28, 0.18 * (i + 1), 2]]); const r = sim(st, { n: 62 }); ok('Treppe hoch', r.y > 1.5, r); const q = sim(st, { start: [4.2, 2.16, 0], ang: Math.PI, n: 90 }); ok('Treppe runter', q.y < 0.02 && q.g, q); }
{ const r = sim([[[1, 0, -20], [20, 0.12, 20]], [[1, 1.85, -20], [20, 3, 20]]]); ok('niedrige Decke blockt Stehende', r.x < 1.1 && r.y < 0.13, r); const q = sim([[[1, 0, -20], [20, 0.12, 20]], [[1, 1.85, -20], [20, 3, 20]]], { height: 1.05 }); ok('geduckt passt durch', q.x > 5, q); }
{ const r = sim([], { jump: 4.4, n: 120 }); ok('Sprung landet', r.g && r.maxY > 0.6 && r.y === 0 || Math.abs(r.y) < 0.02, r); }
{ const r = sim([[[2, 0, -20], [20, 0.75, 20]]], { jump: 4.6, speed: 4, n: 150 }); ok('auf 0,75 m springen', r.y > 0.7, r); }
{ const r = sim([[[1, 0, -20], [1.2, 3, 0.5]], [[0.5, 0, 0.5], [1.2, 3, 0.7]]], { ang: 0.6 }); ok('bleibt in Ecke stehen, faellt nicht durch', r.y === 0 || Math.abs(r.y) < 0.02, r); }
{ const r = sim([], { height: 0.52, speed: 1 }); ok('liegen', r.x > 3.5 && Math.abs(r.y) < 0.02, r); }
console.log(bad ? bad + ' FEHLER' : 'ALLES GUT'); process.exit(bad ? 1 : 0);
