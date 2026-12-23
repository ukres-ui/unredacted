// Prueft die Schwierigkeitsstufen der Bots und die gemeldete Waffen-Optik (ohne Browser):  node tools/test_botlevel.mjs
import { build } from 'esbuild'; import os from 'node:os'; import path from 'node:path'; import fs from 'node:fs'; import { pathToFileURL } from 'node:url';
const R = path.resolve('.').replace(/\\/g, '/'), entry = path.join(os.tmpdir(), 'unr-bl-entry.js'), out = path.join(os.tmpdir(), 'unr-bl.mjs');
fs.writeFileSync(entry, `export * from '${R}/src/shared/Room.js'; export { BOT_LEVELS } from '${R}/src/shared/bots.js';`);
await build({ entryPoints: [entry], bundle: true, format: 'esm', platform: 'node', outfile: out, loader: { '.json': 'json' }, logLevel: 'error' });
const { Room, BOT_LEVELS, WEAPON_IDS } = await import(pathToFileURL(out).href + '?' + Date.now());
const PW = WEAPON_IDS.indexOf('ar15'); let bad = 0; const ok = (n, c, i = '') => { console.log(`${c ? 'ok    ' : 'FEHLER'} ${n} ${i}`); if (!c) bad++; };
let clock = 10; const room = (bl, map = 'hof') => new Room({ id: 't', mode: 'tdm', map, bots: true, botLevel: bl, now: () => clock });
ok('falsche Stufe faellt auf Normal', [undefined, null, 'x', -1, 9, NaN].every((v) => room(v).botLevel === 1));
// Treffer je Stufe: ein stehender Mensch vor einem Bot, viele Schuesse
const dmg = BOT_LEVELS.map((L, i) => {
  const r = room(i), s = { id: 0, meta: null, send(x) { const m = JSON.parse(x); if (m.t === 'welcome') this.id = m.id; if (m.t === 'm') this.meta = m; } };
  r.message(s, JSON.stringify({ t: 'hello', name: 'Anna', lvl: 9 }));
  const bots = [...r.ents.values()].filter((e) => e.bot);
  ok(`${L.name}: Koennen im Bereich`, bots.length > 2 && bots.every((b) => b.skill >= L.skill[0] - 1e-9 && b.skill <= L.skill[1] + 1e-9), bots.map((b) => b.skill.toFixed(2)).join(' '));
  let n = 0; const D = 12; for (const b of bots) for (let k = 0; k < 400; k++) { const p = Math.max(0.03, Math.min(0.7, (0.6 - (D - 5) * 0.009) * b.skill * 0.88)); n += p; }
  if (i === 1) {
    r.message(s, JSON.stringify({ t: 'lo', p: PW, s: 0, a: 7, l: [5, 20], a2: 2, lvl: 9 })); r._sendMeta(true);
    ok('Waffen-Optik kommt bei allen an', JSON.stringify(s.meta.gl && s.meta.gl[s.id]) === `[${PW},5,7,0,20,2]`, JSON.stringify(s.meta.gl));
    r.message(s, JSON.stringify({ t: 'lo', p: PW, s: 0, a: 0, l: ['<b>', 9999], a2: 999, lvl: 9 })); r._sendMeta(true);
    ok('Unsinn wird bereinigt', JSON.stringify((s.meta.gl || {})[s.id] || null) === `[${PW},0,0,0,0,3]`, JSON.stringify((s.meta.gl || {})[s.id]));
    r.message(s, JSON.stringify({ t: 'lo', p: PW, s: 0, a: 0, lvl: 9 })); r._sendMeta(true);
    ok('alte Meldung ohne Optik geht weiter', !(s.meta.gl || {})[s.id]);
  }
  return n / bots.length / 400;
});
ok('jede Stufe trifft mehr als die davor', dmg.every((d, i) => !i || d > dmg[i - 1] + 0.03), dmg.map((d) => (d * 100).toFixed(0) + ' %').join(' / '));
console.log(bad ? bad + ' FEHLER' : 'ALLES GUT'); process.exit(bad ? 1 : 0);
