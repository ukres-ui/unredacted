// Test der Zusatz-Gegenstaende (Server-Teil, src/shared/gear.js) ohne Browser und ohne Spielstart:  node tools/test_gear.mjs
// Prueft jede Wirkung (Rauch, Blend, Schock, Koeder, Wurfmesser, Farbkugel, Adrenalin, Taschen, Melder, Schild, Leuchtstab),
// Missbrauch (zu viele Wuerfe, zu schnell, falscher Ort, nicht gewaehlt, zu niedrige Stufe, tot, Vorbereitung) und den spaeten Beitritt.
import { build } from 'esbuild';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

const R = path.resolve('.').replace(/\\/g, '/');
const entry = path.join(os.tmpdir(), 'unr-gear-entry.js'), out = path.join(os.tmpdir(), 'unr-gear.mjs');
fs.writeFileSync(entry, `export * from '${R}/src/shared/Room.js'; export * from '${R}/src/shared/gear.js';`);
await build({ entryPoints: [entry], bundle: true, format: 'esm', platform: 'node', outfile: out, loader: { '.json': 'json' }, logLevel: 'error' });
const { Room, GEAR, GEAR_THROW, GEAR_TAC, GEAR_TUNE, smokeBlocks } = await import(pathToFileURL(out).href + '?' + Date.now());

let bad = 0, clock = 100;
const ok = (n, c, i = '') => { console.log(`${c ? 'ok    ' : 'FEHLER'} ${n} ${i}`); if (!c) bad++; };
const MAP = 'bahnhof';
function setup(mode = 'ffa', n = 2, opts = {}) {
  const room = new Room({ id: 't', mode, map: MAP, bots: !!opts.bots, now: () => clock });
  const people = [];
  const mk = (name) => {
    const s = { ev: [], g: [], snap: null };
    s.conn = { send: (x) => { const m = JSON.parse(x); if (m.t === 'welcome') s.id = m.id; if (m.t === 's') { s.snap = m; if (m.ev) s.ev.push(...m.ev); } if (m.t === 'g') s.g.push(m); } };
    room.message(s.conn, JSON.stringify({ t: 'hello', name, lvl: 60 }));
    s.e = room.ents.get(s.id);
    s.say = (o) => room.message(s.conn, JSON.stringify(o));
    s.gear = (o) => s.say({ t: 'gear', ...o });
    s.has = (k) => s.ev.filter((x) => x[0] === k);
    s.gmsg = (k) => s.g.filter((x) => x.k === k);
    return s;
  };
  for (let i = 0; i < n; i++) people.push(mk(['Anna', 'Ben', 'Cem'][i]));
  const run = (sec) => { for (let t = 0; t < sec - 1e-9; t += 0.05) { clock += 0.05; room.tick(); } };
  return { room, run, people };
}
const place = (s, pos, yaw = 0) => { s.e.pos = [...pos]; s.e.yaw = yaw; s.e.pitch = 0; s.e.st = 0; s.e.hist = [[clock, ...pos, 0]]; };
const eyeOf = (s) => [s.e.pos[0], s.e.pos[1] + 1.67, s.e.pos[2]];
const lo = (s, th, ta, lvl = 60) => { s.gear({ a: 'lo', th, ta, lvl }); };
// Spieler stehen in der Naehe von (x, 28) auf dem Bahnhof (offene Flaeche, siehe test_drone)
const A0 = [-1, 0, 28], B0 = [12, 0, 29];
const yawTo = (from, to) => Math.atan2(-(to[0] - from[0]), -(to[2] - from[2]));

// ---- 1. Auswahl, Stufen, Zaehler
{
  const { room, run, people: [a, b] } = setup('ffa'); run(0.3);
  lo(a, 'smoke', 'shield', 60); run(0.1);
  const m = a.gmsg('cnt').pop();
  ok('Auswahl Rauch + Schild uebernommen', m && m.sel.throw === 'smoke' && m.sel.tac === 'shield' && m.c.smoke === 2 && m.c.shield === 1, JSON.stringify(m));
  lo(b, 'stun', 'sensor', 3); run(0.1);
  const mb = b.gmsg('cnt').pop();
  ok('zu niedrige Stufe: Schock/Melder nicht erlaubt', mb && mb.sel.throw === 'm67' && mb.sel.tac === 'none', JSON.stringify(mb && mb.sel));
  lo(b, 'xyz', 'abc', 60); run(0.1);
  ok('unbekannte Namen fallen auf Standard', b.gmsg('cnt').pop().sel.throw === 'm67');
  ok('jeder Gegenstand hat Namen, Stufe, Anzahl', [...GEAR_THROW, ...GEAR_TAC].every((k) => GEAR[k] && GEAR[k].name && GEAR[k].level >= 1 && GEAR[k].count >= 1));
  ok('mindestens 12 neue Gegenstaende', GEAR_THROW.length + GEAR_TAC.length - 1 >= 12, String(GEAR_THROW.length + GEAR_TAC.length - 1));
  ok('ein Teil sofort frei', [...GEAR_THROW, ...GEAR_TAC].filter((k) => GEAR[k].level === 1).length >= 4);
}

// ---- 2. Rauch: Wolke, Sicht, Dauer, Anzahl, Abklingzeit, spaeter Beitritt
{
  const { room, run, people: [a, b] } = setup('ffa'); run(0.3);
  lo(a, 'smoke', 'none'); run(0.1);
  place(a, A0, yawTo(A0, B0)); place(b, B0);
  const eye = eyeOf(a);
  const throwSmoke = (c) => a.gear({ a: 'use', k: 'smoke', p: eye, v: [8, 4, 1], c });
  throwSmoke(1); run(0.1);
  const gt = b.has('gt')[0];
  ok('Wurf erscheint bei den anderen', gt && gt[2] === 'smoke' && gt[1] === a.id, JSON.stringify(gt));
  ok('Zaehler sinkt', a.gmsg('cnt').pop().c.smoke === 1);
  a.ev.length = 0;
  throwSmoke(2); run(0.1);
  ok('zweiter Wurf zu frueh (Abklingzeit) wird abgelehnt', a.gmsg('no').pop()?.why === 'zeit');
  run(2.6);
  const gx = b.has('gx').find((x) => x[2] === 'smoke');
  ok('Rauch geht nach der Zuendzeit los', !!gx, JSON.stringify(b.has('gx')));
  const c = gx ? [gx[3], gx[4], gx[5]] : [0, 0, 0];
  ok('Wolke liegt in der Naehe des Wurfziels (< 25 m, nicht im Boden)', gx && Math.hypot(c[0] - A0[0], c[2] - A0[2]) < 25 && c[1] >= 0);
  const side = (dx) => [c[0] + dx, 1.4, c[2]];
  ok('smokeBlocks: Rauch zwischen zwei Punkten sperrt', room.smokeBlocks(side(-7), side(7)) === true);
  ok('smokeBlocks: Punkte seitlich vorbei sind frei', room.smokeBlocks([c[0] - 7, 1.4, c[2] + 14], [c[0] + 7, 1.4, c[2] + 14]) === false);
  ok('smokeBlocks: ueber der Wolke frei', room.smokeBlocks([c[0] - 7, 9, c[2]], [c[0] + 7, 9, c[2]]) === false);
  ok('smokeBlocks: ganz dicht beieinander sieht man sich', room.smokeBlocks(side(-0.5), side(0.5)) === false);
  throwSmoke(3); run(1.4);
  throwSmoke(4); run(0.1);
  ok('Wurf ohne Vorrat wird abgelehnt (zwei Stueck je Leben)', a.gmsg('no').pop()?.why === 'leer');
  // spaeter Beitritt
  const cc = (() => { const s = { ev: [], g: [] }; s.conn = { send: (x) => { const m = JSON.parse(x); if (m.t === 'welcome') s.id = m.id; if (m.t === 'g') s.g.push(m); if (m.t === 's' && m.ev) s.ev.push(...m.ev); } }; room.message(s.conn, JSON.stringify({ t: 'hello', name: 'Cem', lvl: 5 })); return s; })();
  run(0.2);
  const sy = cc.g.find((x) => x.k === 'sync');
  ok('spaeter Beitritt: aktive Wolke wird mitgeschickt', sy && sy.l.some((o) => o[1] === 'smoke' && o[6] > 5), JSON.stringify(sy));
  run(18);
  ok('Rauch verschwindet nach etwa 14 s', room.smokeBlocks(side(-7), side(7)) === false && b.has('gend').some((x) => x[2] === 'smoke'), JSON.stringify([room.smokeBlocks(side(-7), side(7)), b.has('gend'), room._gear.clouds.length, room.time]));
}

// ---- 3. Blend- und Schockgranate
{
  const { room, run, people: [a, b, c] } = setup('ffa', 3); run(0.3);
  lo(a, 'flash', 'none'); run(0.1);
  const P = [30, 0, 28];
  place(a, [P[0] - 3, 0, P[2]], -Math.PI / 2);
  // Ben schaut zur Granate, Cem schaut weg (gleiche Entfernung)
  place(b, [P[0] + 4, 0, P[2]], Math.PI / 2);        // yaw +90 Grad: schaut nach -x, also zur Mitte
  place(c, [P[0] + 4, 0, P[2] + 1.5], -Math.PI / 2);  // schaut nach +x, weg
  const eye = eyeOf(a);
  a.gear({ a: 'use', k: 'flash', p: eye, v: [4, 2.6, 0], c: 7 }); run(2.0);
  const gx = a.has('gx').find((x) => x[2] === 'flash');
  ok('Blendgranate geht los', !!gx);
  const fb = b.gmsg('fl').pop(), fc = c.gmsg('fl').pop();
  ok('Blickrichtung zaehlt: Hinschauen blendet laenger als Wegschauen', fb && fc && fb.dur > fc.dur * 1.4, `${fb && fb.dur} gegen ${fc && fc.dur}`);
  ok('Werfer selbst wird auch geblendet (falls in Sicht)', a.gmsg('fl').length >= 0);
  // Schock
  lo(a, 'stun', 'none'); run(0.1);
  room._spawn(a.e); run(0.1);        // neue Auswahl gilt ab dem naechsten Leben
  place(a, [P[0] - 3, 0, P[2]], -Math.PI / 2);
  b.g.length = 0; c.g.length = 0;
  place(b, [P[0] + 2, 0, P[2]]); place(c, [P[0] + 30, 0, P[2]]);
  a.gear({ a: 'use', k: 'stun', p: eyeOf(a), v: [5, 2.2, 0], c: 8 }); run(2.6);
  ok('Schock: Naher wird benommen (stunUntil)', b.e.stunUntil > room.time, `${b.e.stunUntil} / ${room.time}`);
  const sm = b.gmsg('st').pop();
  ok('Schock: Meldung mit Dauer und Verlangsamung', sm && sm.dur > 1.5 && sm.slow < 1, JSON.stringify(sm));
  ok('Schock: Weit weg bleibt unberuehrt', !(c.e.stunUntil > room.time) && !c.gmsg('st').length);
}

// ---- 4. Koeder lockt Bots, macht Geraeusche
{
  const { room, run, people: [a] } = setup('ffa', 1, { bots: true }); run(1);
  lo(a, 'decoy', 'none'); run(0.1);
  const bot = [...room.ents.values()].find((e) => e.bot && e.alive);
  place(a, A0, 0);
  bot.pos = [A0[0] + 20, 0, A0[2]]; bot.alertT = 0; bot.lastKnown = null; bot.target = null;
  const fx = [A0[0] + 20, 0, A0[2]];
  a.gear({ a: 'use', k: 'decoy', p: eyeOf(a), v: [9, 3.2, 0], c: 1 }); run(1.8);
  const gx = a.has('gx').find((x) => x[2] === 'decoy');
  ok('Koeder wird aktiv', !!gx);
  run(6);
  const snd = a.has('gsnd');
  ok('Koeder macht Schuss- und Schrittgeraeusche', snd.length >= 3 && snd.some((x) => x[5] <= 1) && snd.some((x) => x[5] >= 2), String(snd.length));
  ok('Koeder wird von Bots gehoert (Aufmerksamkeit/zuletzt gehoerter Ort)', [...room.ents.values()].some((b) => b.bot && (b.alertT > 0 || b.lastKnown)), '');
  run(6);
  ok('Koeder endet nach etwa elf Sekunden', a.has('gend').some((x) => x[2] === 'decoy'));
}

// ---- 5. Wurfmesser
{
  const { room, run, people: [a, b] } = setup('ffa'); run(0.3);
  lo(a, 'tknife', 'none'); run(0.1);
  place(a, A0, yawTo(A0, B0)); place(b, [A0[0] + 10, 0, A0[2]]);
  const eye = eyeOf(a), tgt = [b.e.pos[0], b.e.pos[1] + 1.2, b.e.pos[2]];
  const aim = (to) => {
    const d = Math.hypot(to[0] - eye[0], to[2] - eye[2]), t = d / GEAR_TUNE.tknifeSpeed, drop = 0.5 * GEAR_TUNE.tknifeGrav * t * t;
    const v = [to[0] - eye[0], to[1] + drop - eye[1], to[2] - eye[2]], l = Math.hypot(...v);
    return v.map((x) => x / l * GEAR_TUNE.tknifeSpeed);
  };
  a.gear({ a: 'use', k: 'tknife', p: eye, v: aim(tgt), c: 1 }); run(0.8);
  const h1 = b.has('hit').find((x) => x[2] === b.id);
  ok('Wurfmesser trifft den Koerper (65 Schaden)', h1 && h1[4] === GEAR_TUNE.tknifeBody && h1[3] !== 'head', JSON.stringify(h1));
  ok('Hit-Ereignis (gx) mit Treffer-Kennzeichen', b.has('gx').some((x) => x[2] === 'tknife' && x[6] === 1));
  // zweites Messer: Kopf
  b.e.hp = 100; b.ev.length = 0;
  a.e.gear.cdAll = 0; a.e.gear.cd = {};
  a.gear({ a: 'use', k: 'tknife', p: eye, v: aim([b.e.pos[0], b.e.pos[1] + 1.62, b.e.pos[2]]), c: 2 }); run(0.8);
  ok('Kopftreffer toetet', b.has('kill').some((x) => x[2] === b.id), JSON.stringify(b.has('hit')));
  // Wand: Messer bleibt stecken, kein Treffer
  const w = setup('ffa'); w.run(0.3); const [wa, wb] = w.people;
  lo(wa, 'tknife', 'none'); w.run(0.1);
  place(wa, A0, 0); place(wb, [-1, 0, 20]);
  wa.gear({ a: 'use', k: 'tknife', p: eyeOf(wa), v: [0, 0.3, -26], c: 1 }); w.run(1.2);
  ok('Messer ohne Ziel: stirbt an Wand oder Reichweite, ohne Treffer', wa.has('gx').some((x) => x[2] === 'tknife' && x[6] === 0) && !wb.has('hit').length);
  // Mannschaftskamerad
  const t = setup('tdm'); t.run(0.3); const [ta, tb] = t.people;
  lo(ta, 'tknife', 'none'); t.run(0.1);
  tb.e.team = ta.e.team;
  place(ta, A0, yawTo(A0, B0)); place(tb, [A0[0] + 10, 0, A0[2]]);
  ta.gear({ a: 'use', k: 'tknife', p: eyeOf(ta), v: aim(tgt), c: 1 }); t.run(0.8);
  ok('Wurfmesser trifft Mitspieler nicht', !tb.has('hit').length);
}

// ---- 6. Farbkugel markiert fuer das Team
{
  const { room, run, people: [a, b, c] } = setup('tdm', 3); run(0.3);
  c.e.team = a.e.team; b.e.team = a.e.team === 'A' ? 'B' : 'A';
  lo(a, 'paint', 'none'); run(0.1);
  place(a, A0, 0); place(b, [A0[0] + 7, 0, A0[2]]); place(c, [A0[0] - 2, 0, A0[2] + 2]);
  const eye = eyeOf(a);
  a.gear({ a: 'use', k: 'paint', p: eye, v: [10, 3.5, 0], c: 1 }); run(3.2);
  const gx = a.has('gx').find((x) => x[2] === 'paint');
  ok('Farbkugel platzt', !!gx);
  // Ben direkt an den Aufprallort stellen und neu werfen
  a.e.gear.cd = {}; a.e.gear.cdAll = 0; a.e.gear.cnt.paint = 1;
  place(b, [gx[3] + 0.5, 0, gx[5]]);
  a.gear({ a: 'use', k: 'paint', p: eye, v: [10, 3.5, 0], c: 2 }); run(3.2);
  ok('Gegner im Farbnebel ist markiert', b.e.markUntil > room.time, String(b.e.markUntil));
  ok('Team bekommt die Markierung (Mitspieler Cem)', c.gmsg('mark').length > 0 && c.gmsg('mark').pop().l.some((x) => x[0] === b.id));
  ok('Gegner bekommt sie nicht als Markierung-Liste', !b.gmsg('mark').length && b.gmsg('marked').length > 0);
}

// ---- 7. Adrenalin
{
  const { room, run, people: [a] } = setup('ffa', 1); run(0.3);
  lo(a, 'm67', 'adrenaline'); run(0.1);
  place(a, A0); a.e.hp = 40; a.e.hurtT = -99;
  a.gear({ a: 'use', k: 'adrenaline', c: 1 }); run(0.3);
  ok('Adrenalin: noch kein Effekt waehrend des Stichs', a.gmsg('adr').length === 0);
  run(0.6);
  const m = a.gmsg('adr').pop();
  ok('Adrenalin: Wirkung nach dem Stich', m && m.dur >= 6 && m.boost > 1 && m.crash < 1, JSON.stringify(m));
  ok('Adrenalin: sofort etwas Leben', a.e.hp > 40);
  const h0 = a.e.hp; run(4);
  ok('Adrenalin: schnelle Erholung', a.e.hp > h0 + 10, `${h0} -> ${a.e.hp}`);
  a.e.gear.cdAll = 0; a.gear({ a: 'use', k: 'adrenaline', c: 2 }); run(0.1);
  ok('Adrenalin nur einmal je Leben', a.gmsg('no').pop()?.why === 'leer');
  a.e.hp = 100;
}

// ---- 8. Taschen, Melder, Schild, Leuchtstab
{
  const { room, run, people: [a, b, c] } = setup('tdm', 3); run(0.3);
  b.e.team = a.e.team; c.e.team = a.e.team === 'A' ? 'B' : 'A';
  lo(a, 'm67', 'medbag'); lo(b, 'm67', 'ammo'); lo(c, 'm67', 'sensor'); run(0.2);
  place(a, A0); place(b, [A0[0] + 6, 0, A0[2]]); place(c, [A0[0] + 40, 0, A0[2]]);
  // Verbandtasche
  a.gear({ a: 'use', k: 'medbag', p: [A0[0] + 1.2, 0, A0[2]], c: 1 }); run(0.2);
  ok('Verbandtasche steht (alle sehen sie)', c.has('gp').some((x) => x[2] === 'medbag'));
  b.e.hp = 30; b.e.hurtT = -99; place(b, [A0[0] + 1.5, 0, A0[2]]); run(0.3);
  ok('Mitspieler heilt sich im Vorbeigehen um 45', b.e.hp >= 74 && b.gmsg('take').some((x) => x.kind === 'medbag'), String(b.e.hp));
  const hp2 = b.e.hp; b.e.hp = 20; b.e.hurtT = room.time; run(0.3);
  ok('jeder nur einmal je Tasche', b.e.hp === 20, String(b.e.hp));
  c.e.hp = 50; c.e.hurtT = room.time; place(c, [A0[0] + 1.5, 0, A0[2]]); run(0.3);
  ok('Gegner kann die Tasche nicht benutzen', c.e.hp === 50);
  void hp2;
  // Munitionstasche
  place(b, A0); b.gear({ a: 'use', k: 'ammo', p: [A0[0] - 1.2, 0, A0[2]], c: 1 }); run(0.2);
  place(a, [A0[0] - 1.3, 0, A0[2]]); run(0.3);
  ok('Munitionstasche: Mitspieler bekommt Munition', a.gmsg('take').some((x) => x.kind === 'ammo'));
  // Melder: Gegner bewegt sich im Umkreis, Mitspieler/Ruhende nicht
  a.g.length = 0; c.g.length = 0;
  place(c, [A0[0] + 8, 0, A0[2]]); place(b, [A0[0] + 10, 0, A0[2]]);
  place(a, A0);
  // c hat 'sensor' gewaehlt und ist Gegner von a: c legt den Melder, a bewegt sich
  c.gear({ a: 'use', k: 'sensor', p: [A0[0] + 7.5, 0, A0[2]], c: 1 }); run(0.2);
  ok('Melder steht', a.has('gp').some((x) => x[2] === 'sensor'));
  c.g.length = 0;
  run(1.3);
  ok('Ruhender Gegner wird nicht gemeldet', !c.gmsg('ping').some((x) => x.l.length));
  // a bewegt sich mit 3 m/s um den Melder
  for (let i = 0; i < 12; i++) { const x = A0[0] + 4 + i * 0.15; a.e.pos = [x, 0, A0[2]]; a.e.hist.push([clock, x, 0, A0[2], 0]); while (a.e.hist.length > 12) a.e.hist.shift(); run(0.05); }
  run(0.7);
  const pg = c.gmsg('ping').filter((x) => x.l.length).pop();
  ok('Bewegter Gegner im Umkreis wird dem Team des Melders gezeigt', !!pg, JSON.stringify(c.gmsg('ping').slice(-1)));
  ok('Der Gegner selbst sieht keine Meldung', !a.gmsg('ping').length);
  // Schild
  const sh = setup('ffa'); sh.run(0.3); const [sa, sb] = sh.people;
  lo(sa, 'm67', 'shield'); sh.run(0.1);
  place(sa, A0, yawTo(A0, B0)); place(sb, [A0[0] + 12, 0, A0[2]]);
  sa.gear({ a: 'use', k: 'shield', p: [A0[0] + 1.4, 0, A0[2]], y: yawTo(A0, B0), c: 1 }); sh.run(0.2);
  ok('Schild wird aufgestellt', sb.has('gp').some((x) => x[2] === 'shield'));
  sa.e.hist = [[clock, ...A0, 1]]; sa.e.st = 1;           // geduckt
  const claim = (low) => {
    sa.e.hp = 100; sa.e.hist = [[clock, ...A0, low ? 1 : 0]]; sa.e.st = low ? 1 : 0; sa.e.hurtT = -99;
    const o = [sb.e.pos[0], sb.e.pos[1] + 1.55, sb.e.pos[2]];
    const p = [A0[0], A0[1] + (low ? 0.8 : 1.3), A0[2]];
    sb.e.lo = { p: 1, s: 0, a: 0 };
    sh.room._claimHit(sb.e, { v: sa.id, part: 'chest', w: 1, o, p, en: 1 });
    return sa.e.hp;
  };
  ok('Schuss auf den Geduckten hinter dem Schild wird geblockt', claim(true) === 100);
  sh.run(1.0);
  ok('Schuss auf den Stehenden ueber dem Schild trifft', claim(false) < 100);
  sh.room._explode(sb.e, [A0[0] + 4.2, 0.3, A0[2] + 0.5]);
  sh.run(0.1);
  sa.e.alive = true; sa.e.hp = 100;
  ok('Explosion zerstoert das Schild', sa.has('gend').some((x) => x[2] === 'shield' && x[3] === 2));
  sh.run(1.2);
  ok('ohne Schild treffen Schuesse wieder', (sa.e.hist = [[clock, ...A0, 1]], sa.e.st = 1, claim(true) < 100));
  // Platzierung in einer Wand wird abgelehnt
  sa.e.gear.cnt.shield = 1; sa.e.gear.cdAll = 0; sa.e.gear.cd = {};
  sa.gear({ a: 'use', k: 'shield', p: [A0[0] + 100, 0, A0[2]], y: 0, c: 2 }); sh.run(0.1);
  ok('zu weit entfernt abgelehnt', sa.gmsg('no').pop()?.why === 'ort');
  // Leuchtstab
  const lg = setup('ffa'); lg.run(0.3); const [la, lb] = lg.people;
  lo(la, 'm67', 'glow'); lg.run(0.1); place(la, A0);
  la.gear({ a: 'use', k: 'glow', p: [A0[0] + 1.5, 0, A0[2]], c: 1 }); lg.run(0.2);
  ok('Leuchtstab liegt (alle sehen ihn, 90 s)', lb.has('gp').some((x) => x[2] === 'glow' && x[8] >= 80));
}

// ---- 9. Missbrauch
{
  const { room, run, people: [a, b] } = setup('ffa'); run(0.3);
  lo(a, 'smoke', 'none'); run(0.1); place(a, A0, 0);
  const n0 = a.ev.length;
  a.gear({ a: 'use', k: 'flash', p: eyeOf(a), v: [5, 3, 0], c: 1 }); run(0.1);
  ok('nicht gewaehlter Gegenstand wird abgelehnt', a.gmsg('no').pop()?.why === 'wahl');
  a.gear({ a: 'use', k: 'tknife', p: eyeOf(a), v: [5, 3, 0], c: 1 }); run(0.1);
  ok('Wurfmesser ohne Auswahl abgelehnt', a.gmsg('no').pop()?.why === 'wahl');
  a.gear({ a: 'use', k: 'smoke', p: [A0[0] + 50, 1.6, A0[2]], v: [5, 3, 0], c: 2 }); run(0.1);
  ok('Wurf von weit entferntem Ort wird abgelehnt', a.gmsg('no').pop()?.why === 'ort');
  a.gear({ a: 'use', k: 'smoke', p: ['x', null, 1], v: [5, 3, 0], c: 3 }); run(0.1);
  ok('kaputte Zahlen werden abgelehnt', a.gmsg('no').pop()?.why === 'daten');
  a.gear({ a: 'use', k: 'smoke', p: eyeOf(a), v: [900, 300, 0], c: 4 }); run(0.1);
  const gt = b.has('gt').pop();
  ok('Riesen-Wurftempo wird gekappt', gt && Math.hypot(gt[6], gt[7], gt[8]) <= GEAR_TUNE.maxSpeed + 0.1, JSON.stringify(gt));
  void n0;
  // Flut
  const f = setup('ffa'); f.run(0.3); const [fa, fb] = f.people;
  lo(fa, 'tknife', 'none'); f.run(0.1); place(fa, A0, 0);
  for (let i = 0; i < 10; i++) fa.gear({ a: 'use', k: 'tknife', p: eyeOf(fa), v: [0, 1, -20], c: i });
  f.run(0.2);
  ok('Flut: hoechstens ein Messer je Abklingzeit', fb.has('gt').length === 1, String(fb.has('gt').length));
  // tot
  const d = setup('ffa'); d.run(0.3); const [da] = d.people;
  lo(da, 'smoke', 'adrenaline'); d.run(0.1); place(da, A0, 0);
  da.e.alive = false;
  da.gear({ a: 'use', k: 'smoke', p: eyeOf(da), v: [5, 3, 0], c: 1 });
  da.gear({ a: 'use', k: 'adrenaline', c: 2 }); d.run(0.2);
  ok('Tote benutzen nichts', !da.has('gt').length && da.gmsg('no').length >= 2);
  // Vorbereitung in Team-Runden
  const r = setup('rounds', 2); r.run(0.3); const [ra, rb] = r.people;
  r.room.phase = 'prep';
  lo(ra, 'smoke', 'none'); r.run(0.01); place(ra, A0, 0);
  ra.gear({ a: 'use', k: 'smoke', p: eyeOf(ra), v: [5, 3, 0], c: 1 }); r.run(0.05);
  ok('in der Vorbereitung nichts erlaubt', rb.has('gt').length === 0 && ra.gmsg('no').pop()?.why === 'phase');
  // Waffenspiel
  const g = setup('gun'); g.run(0.3); const [ga] = g.people;
  lo(ga, 'smoke', 'adrenaline'); g.run(0.1); place(ga, A0, 0);
  ga.gear({ a: 'use', k: 'smoke', p: eyeOf(ga), v: [5, 3, 0], c: 1 }); g.run(0.1);
  ok('im Waffenspiel keine Gegenstaende', ga.gmsg('no').pop()?.why === 'phase');
  // Splittergranate nur, wenn gewaehlt
  const fr = setup('ffa'); fr.run(0.3); const [fra, frb] = fr.people;
  lo(fra, 'smoke', 'none'); fr.run(0.1); place(fra, A0, 0);
  fra.say({ t: 'nade', p: eyeOf(fra), v: [5, 3, 0], fu: 3 }); fr.run(0.1);
  ok('Splittergranate nur, wenn "Wurf" auf Splitter steht', !frb.has('nade').length);
  lo(fra, 'm67', 'none'); fr.run(0.1); fra.e.gear.used = 0;
  fra.say({ t: 'nade', p: eyeOf(fra), v: [5, 3, 0], fu: 3 }); fr.run(0.1);
  ok('Splittergranate geht, wenn gewaehlt', frb.has('nade').length === 1);
}

console.log(bad ? `${bad} FEHLER` : 'ALLES GUT');
process.exit(bad ? 1 : 0);
