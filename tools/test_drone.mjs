// Test der FPV-Drohne (Server-Teil) ohne Browser und ohne Spielstart:  node tools/test_drone.mjs
import { build } from 'esbuild';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

const R = path.resolve('.').replace(/\\/g, '/');
const entry = path.join(os.tmpdir(), 'unr-drone-entry.js'), out = path.join(os.tmpdir(), 'unr-drone.mjs');
fs.writeFileSync(entry, `export * from '${R}/src/shared/Room.js'; export * from '${R}/src/shared/drones.js';`);
await build({ entryPoints: [entry], bundle: true, format: 'esm', platform: 'node', outfile: out, loader: { '.json': 'json' }, logLevel: 'error' });
const { Room, DRONE, DRONE_FLAG } = await import(pathToFileURL(out).href + '?' + Date.now());

let bad = 0, clock = 100;
const ok = (n, c, i = '') => { console.log(`${c ? 'ok    ' : 'FEHLER'} ${n} ${i}`); if (!c) bad++; };
function setup(mode = 'ffa', map = 'bahnhof') {
  const room = new Room({ id: 't', mode, map, bots: false, now: () => clock });
  const mk = (name) => { const s = { ev: [], snap: null }; s.conn = { send: (x) => { const m = JSON.parse(x); if (m.t === 'welcome') s.id = m.id; if (m.t === 's') { s.snap = m; if (m.ev) s.ev.push(...m.ev); } } }; room.message(s.conn, JSON.stringify({ t: 'hello', name, lvl: 5 })); s.e = room.ents.get(s.id); s.say = (o) => room.message(s.conn, JSON.stringify(o)); s.has = (k) => s.ev.filter((x) => x[0] === k); return s; };
  const a = mk('Anna'), b = mk('Ben');
  const run = (sec) => { for (let t = 0; t < sec; t += 0.05) { clock += 0.05; room.tick(); } };
  return { room, a, b, run };
}
// Flug in Schritten von 0,05 s mit v m/s bis zum Ziel
const fly = (w, s, from, to, v) => {
  const l = Math.hypot(...to.map((x, i) => x - from[i])), n = Math.ceil(l / (v * 0.05));
  for (let i = 1; i <= n; i++) { clock += 0.05; w.room.tick(); s.say({ t: 'dr', a: 'pos', p: from.map((x, k) => x + (to[k] - x) * i / n), y: 0, i: 0, r: 0 }); }
};

{ // Laden, Start, Flug, Zuendung, Schaden
  const w = setup(); const { room, a, b, run } = w;
  run(1);
  a.e.pos = [-1, 0, 28]; b.e.pos = [12, 0, 29]; a.e.yaw = b.e.yaw = 0;
  a.say({ t: 'dr', a: 'go' }); run(0.1);
  ok('vor der Ladezeit kein Start', !a.has('dgo').length);
  ok('Ladezeit gemeldet', a.has('dcd').filter((x) => x[1] === a.id).length === 1);
  run(DRONE.first); a.e.pos = [-1, 0, 28]; b.e.pos = [12, 0, 29]; b.e.hp = 100;
  a.say({ t: 'dr', a: 'go' }); run(0.1);
  ok('Start nach der Ladezeit', a.has('dgo').length === 1 && b.snap.d?.length === 1);
  const p0 = [...b.snap.d[0].slice(1, 4)];
  fly(w, a, p0, [11.6, 1.3, 29], 12);
  const d = b.snap.d?.[0];
  ok('Drohne kommt an', d && Math.hypot(d[1] - 11.6, d[3] - 29) < 1.2, d ? d.slice(1, 4).join(',') : 'weg');
  a.say({ t: 'dr', a: 'boom', p: [11.6, 1.3, 29] }); run(0.1);
  const k = b.has('kill')[0];
  ok('Treffer toetet Gegner', !!k && k[1] === a.id && k[2] === b.id);
  ok('Kill traegt Drohnen-Kennzeichen', !!k && (k[5] & DRONE_FLAG) !== 0);
  ok('Pilot bleibt am Leben', a.e.alive);
  a.say({ t: 'dr', a: 'go' }); run(0.1);
  ok('danach wieder Ladezeit', a.has('dgo').length === 1);
}
{ // Schummeln, Wand, Akku, Abschuss
  const w = setup(); const { a, b, run } = w;
  run(DRONE.first + 1); a.e.pos = [-1, 0, 28]; b.e.pos = [12, 0, 29];
  a.say({ t: 'dr', a: 'go' }); run(0.1);
  const p = b.snap.d[0].slice(1, 4);
  a.say({ t: 'dr', a: 'pos', p: [30, 2, 28] }); run(0.05);
  ok('Teleport wird ignoriert', Math.abs(b.snap.d[0][1] - p[0]) < 0.01);
  a.say({ t: 'dr', a: 'pos', p: ['x', null, 1] }); run(0.05);
  ok('kaputte Werte werden ignoriert', b.snap.d?.length === 1);
  b.say({ t: 'shot', w: 1, o: [12, 1.6, 29], e: [2 * p[0] - 12, 2 * p[1] - 1.6, 2 * p[2] - 29], n: 1 }); run(0.1);
  b.say({ t: 'shot', w: 1, o: [12, 1.6, 29], e: [2 * p[0] - 12, 2 * p[1] - 1.6, 2 * p[2] - 29], n: 1 }); run(0.1);
  ok('Drohne laesst sich abschiessen', a.has('doff').some((x) => x[5] === 3), JSON.stringify(a.has('doff')));
  ok('Schuetze bekommt XP', b.has('xp').some((x) => x[3] === 'drone'));
}
{
  const w = setup(); const { a, b, run } = w;
  run(DRONE.first + 1); a.e.pos = [-1, 0, 28];
  a.say({ t: 'dr', a: 'go' }); run(0.1);
  fly(w, a, b.snap.d[0].slice(1, 4), [-1, 1.5, 22], 10);         // Mauer bei py 7.4 (z = 24.6)
  run(0.1);
  ok('Wand: Drohne explodiert davor', a.has('doff').some((x) => x[5] === 4 && x[4] > 24.4), JSON.stringify(a.has('doff')));
}
{
  const w = setup(); const { a, run } = w;
  run(DRONE.first + 1); a.e.pos = [-1, 0, 28];
  a.say({ t: 'dr', a: 'go' }); run(DRONE.battery + 0.5);
  ok('Akku leer', a.has('doff').some((x) => x[5] === 1));
}
{
  const w = setup('gun'); const { a, run } = w;
  run(DRONE.first + 2); a.say({ t: 'dr', a: 'go' }); run(0.1);
  ok('im Waffenspiel keine Drohne', !a.has('dgo').length);
}
console.log(bad ? `${bad} FEHLER` : 'ALLES GUT');
process.exit(bad ? 1 : 0);
