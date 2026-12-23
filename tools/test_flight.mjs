// Prueft das Fluggefuehl der Drohne (src/weapons/droneFlight.js): Tempo, Schwung, Neigung, Abprallen, gleiches Verhalten bei jeder Bildrate.
import { FLIGHT, newFlight, stepFlight, bounce } from '../src/weapons/droneFlight.js';
import { DRONE } from '../src/shared/drones.js';
let bad = 0; const check = (n, ok, x = '') => { console.log(ok ? '  ok:' : '  FEHLER:', n, x); if (!ok) bad++; };
const fly = (c, sec, hz = 60, f = newFlight(0), v = { x: 0, y: 0, z: 0 }) => { const p = { x: 0, y: 0, z: 0 }; let max = 0; for (let i = 0; i < Math.round(sec * hz); i++) { max = Math.max(max, stepFlight(f, v, c, 1 / hz)); p.x += v.x / hz; p.y += v.y / hz; p.z += v.z / hz; } return { f, v, p, max }; };
const N = { x: 0, y: 0, z: 0 }, W = { x: 0, y: 0, z: 1 };
const a = fly(W, 3); check('erreicht Reisetempo', Math.abs(a.max - FLIGHT.top) < 0.6, a.max.toFixed(1)); check('fliegt nach vorn (-z)', a.p.z < -20 && Math.abs(a.p.x) < 0.01);
const b = fly({ ...W, fast: true }, 3); check('Boost bleibt unter der Servergrenze', b.max < DRONE.speed && b.max > 17, b.max.toFixed(1));
const q = fly(W, 0.15); check('braucht einen Moment (Masse)', q.max < 4 && q.max > 1.5, q.max.toFixed(1)); check('Nase geht beim Anziehen runter', q.f.lean < -0.05, q.f.lean.toFixed(2));
const st = fly(N, 0.3, 60, a.f, a.v); check('gleitet aus', Math.hypot(st.v.x, st.v.z) > 5); const s2 = fly(N, 2, 60, st.f, st.v); check('bleibt dann stehen', Math.hypot(s2.v.x, s2.v.y, s2.v.z) < 0.1);
const r = fly({ x: 1, y: 0, z: 0 }, 0.6); check('legt sich in die Seite', r.f.roll < -0.2 && r.p.x > 1, r.f.roll.toFixed(2));
for (const hz of [25, 144]) { const x = fly(W, 2, hz), y = fly(W, 2, 60); check(`gleich weit bei ${hz} Bildern`, Math.abs(x.p.z - y.p.z) < 1.2, `${x.p.z.toFixed(1)} / ${y.p.z.toFixed(1)}`); }
const f = newFlight(0), v = { x: 5, y: 0, z: -3 }; check('streift die Wand und prallt ab', bounce(f, v, { x: -1, y: 0, z: 0 }) === false && v.x < 0 && f.wob > 0.3, v.x.toFixed(1));
check('harter Aufprall zuendet', bounce(newFlight(0), { x: 0, y: 0, z: -12 }, { x: 0, y: 0, z: 1 }) === true);
console.log(bad ? `NICHT BESTANDEN: ${bad}` : 'ALLES GUT'); process.exit(bad ? 1 : 0);
