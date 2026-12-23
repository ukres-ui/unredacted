// Schreibt die Umrisse der festen Einrichtung (DECOR) nach src/shared/maps/moebel.json, damit Bots drumherum laufen (auch auf dem Server).
// Nach Aenderungen an DECOR neu ausfuehren (Testserver mit dist auf 4318 noetig):  node tools/make_moebel.mjs [karte ...] [--log datei]
import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
const F = 'src/shared/maps/moebel.json', J = JSON.parse(fs.readFileSync(F, 'utf8')), A = process.argv.slice(2), li = A.indexOf('--log');
const take = (txt) => { for (const m of txt.matchAll(/KASTEN (\w+) (\[\[.*?\]\]|\[\])/g)) { J[m[1]] = JSON.parse(m[2]); console.log(m[1], J[m[1]].length, 'Moebel'); } };
if (li >= 0) take(fs.readFileSync(A[li + 1], 'utf8'));
else for (const map of A.length ? A : ['hof', 'ruine', 'bahnhof']) {
  const code = `return 'KASTEN ' + g.level.M.ID + ' ' + JSON.stringify(g.level.decorBB.filter((b) => !b[7] && b[5] - b[4] >= 0.4).map((b) => b.slice(0, 6).map((v) => Math.round(v * 100))))`;
  const r = spawnSync('node', ['tools/bench_weak_pc.mjs', `http://localhost:4318/?map=${map}`, 'medium', 'SourceArt/_tmp/shots/moebel.jpg', '600', '400', '--gpu'], { env: { ...process.env, SCHRITTE: JSON.stringify([[code, 100]]) }, encoding: 'utf8' });
  take(r.stdout); if (!J[map]) console.log(map, r.stdout.slice(0, 400), r.stderr.slice(0, 400));
}
fs.writeFileSync(F, JSON.stringify(J).replace(/\],"/g, '],\n"') + '\n');
