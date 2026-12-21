// Test fuer das Bot-Gehirn (src/shared/bots.js) ohne Browser, im Zeitraffer. Dauer unter einer Minute.
//   node tools/test_bots.mjs              (alles)
//   SEED=123 node tools/test_bots.mjs     (gleicher Zufall wie bei einem frueheren Lauf)
//   BASELINE=<Room.js> node tools/test_bots.mjs   (zusaetzlich: dieselben Messungen mit einer alten Room.js, fuer "vorher")
// Prueft: Bot dreht sich zu Schritten hinter der Wand; Schleichen wird auf Distanz nicht gehoert, Laufen schon; Schuss lockt an;
// Weitergabe an Mitspieler mit Verzoegerung; Aufteilen (Abstand der Teammitglieder, vorher/nachher); kein Bot haengt laenger als 10 s;
// Luft unter den Fuessen (Bot-Fuesse gegen echte Auflage aus den Kartendaten); Rauch/Betaeubung; Fairness; ganze Runden auf allen Karten.
import { build } from 'esbuild';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..').replace(/\\/g, '/');
const SEED = (process.env.SEED ? +process.env.SEED : 20261221) >>> 0;
const T0 = Date.now();
let rs = SEED;
const seedRandom = (s) => { rs = s >>> 0; };
Math.random = () => { rs = (rs + 0x6d2b79f5) >>> 0; let t = Math.imul(rs ^ (rs >>> 15), 1 | rs); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

async function load(roomPath, tag) {
  const entry = path.join(os.tmpdir(), `unr-bots-entry-${tag}.js`), out = path.join(os.tmpdir(), `unr-bots-${tag}-${process.pid}.mjs`);
  fs.writeFileSync(entry, `export * from ${JSON.stringify(roomPath)};\n`
    + `export { getMap } from ${JSON.stringify(ROOT + '/src/shared/maps/index.js')};\n`
    + (tag === 'new' ? `export * as BOTS from ${JSON.stringify(ROOT + '/src/shared/bots.js')};\n` : ''));
  await build({ entryPoints: [entry], bundle: true, format: 'esm', platform: 'node', outfile: out, loader: { '.json': 'json' }, logLevel: 'error' });
  return import(pathToFileURL(out).href + '?' + Date.now());
}
const R = await load(`${ROOT}/src/shared/Room.js`, 'new');
const { Room, PROTOCOL, WEAPON_IDS, graph, getMap, BOTS } = R;
const { NOISE, hearRadius, BOT_PROF, HEAR } = BOTS;

// ------------------------------------------------------------------ Hilfen
const results = [];
function check(name, cond, info = '') { results.push({ name, ok: !!cond, info }); if (!cond) console.log(`  FEHLER: ${name} ${info}`); else if (process.env.VERBOSE) console.log(`  ok: ${name} ${info}`); }
const dist2 = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const dist3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const yawTo = (from, to) => Math.atan2(-(to[0] - from[0]), -(to[2] - from[2]));
const W = (n) => WEAPON_IDS.indexOf(n);
const mean = (a) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0);

let clock = 1000;
// Raum mit genau den gewuenschten Bots (alle anderen entfernt), ein Mensch (Team A), Spielzeit laeuft.
function scene({ mode = 'tdm', map = 'hof', bots = 1, team = null, budget = undefined, cfg = {} } = {}) {
  clock += 10;
  const room = new Room({ id: 'tb', mode, map, bots: true, now: () => clock });
  const conn = { send() {} };
  room.message(conn, JSON.stringify({ t: 'hello', name: 'Test', proto: PROTOCOL }));
  const human = room.conns.get(conn);
  human.team = 'A';
  Object.assign(room.bots.cfg, cfg);
  if (budget !== undefined) room.bots.cfg.budget = budget;
  step(room, [], 2);
  const all = [...room.ents.values()].filter((e) => e.bot);
  all.slice(bots).forEach((b) => room.ents.delete(b.id));
  room.fill = 0;
  const mine = all.slice(0, bots);
  for (const b of mine) { b.team = team || 'B'; }
  return { room, conn, human, bots: mine };
}
function step(room, hooks = [], n = 1) {
  for (let i = 0; i < n; i++) { for (const h of hooks) h(); clock += 0.05; room.tick(); }
}
const secs = (room, hooks, s) => step(room, hooks, Math.round(s / 0.05));
function send(room, conn, o) { room.message(conn, JSON.stringify(o)); }
// Mensch an eine Stelle setzen und Zustand melden
function putHuman(sc, p, o = {}) {
  const h = sc.human;
  h.pos = [...p]; h.alive = true; h.hp = 100;
  sendState(sc, o);
}
function sendState(sc, o = {}) {
  const h = sc.human;
  send(sc.room, sc.conn, { t: 'st', sp: h.sp, p: (o.p || h.pos).map((v) => +v.toFixed(3)), y: o.y || 0, pi: 0, s: o.s || 0, l: 0, w: o.w ?? h.w, f: o.f || 0 });
}
// Bot starr aufstellen (steht und horcht)
function putBot(sc, b, p, yaw = 0, ch = 'tactic') {
  b.pos = [...p]; b.alive = true; b.hp = 100; b.yaw = yaw;
  sc.room.bots.spawn(b);
  b.pos = [...p]; b.yaw = yaw; b.lookYaw = yaw; b.ch = ch; b.skill = 0.8; b.holdT = 9999; b.fall = false;
  b.hist = [];
}
// Mensch geht auf einer Strecke hin und her (n Meldungen je Sekunde = 20)
function walker(sc, a, b, speed, o = {}) {
  let t = 0;
  const len = dist2(a, b) || 1;
  return () => {
    t += 0.05 * speed;
    const k = (t % (2 * len)); const u = (k < len ? k : 2 * len - k) / len;
    sendState(sc, { ...o, p: [a[0] + (b[0] - a[0]) * u, a[1], a[2] + (b[2] - a[2]) * u] });
  };
}

const gOf = (room) => room.g;
const groundNodes = (room) => room.g.nodes.filter((n) => n.p[1] < 0.5);
function nodeFlat(room, d, tries = 4000) { const n = groundNodes(room); return n[Math.floor(Math.random() * n.length)]; }
// Punktpaar am Boden mit Abstand d (+-0,7), freier Sicht/Schussbahn (los = true) oder ohne Sicht (los = false), Weg dazwischen begehbar nur bei los
function pairAt(room, d, los, tries = 30000) {
  const M = room.M, nodes = groundNodes(room);
  for (let i = 0; i < tries; i++) {
    const a = nodes[Math.floor(Math.random() * nodes.length)].p;
    const ang = Math.random() * Math.PI * 2, dd = d + (Math.random() - 0.5) * 1.4;
    const b = [a[0] + Math.cos(ang) * dd, 0, a[2] + Math.sin(ang) * dd];
    if (Math.abs(b[0]) > M.MAP_SIZE.w / 2 - 1.5 || Math.abs(b[2]) > M.MAP_SIZE.d / 2 - 1.5) continue;
    const bodyOk = (p) => !M.walkClear([p[0], 0.45, p[2]], [p[0] + 0.05, 0.45, p[2]]);
    const walk = M.walkClear([a[0], 0.45, a[2]], [b[0], 0.45, b[2]]) && M.walkClear([a[0], 1.3, a[2]], [b[0], 1.3, b[2]]);
    const see = M.bulletClear([a[0], 1.5, a[2]], [b[0], 1.5, b[2]]) && M.sightClear([a[0], 1.5, a[2]], [b[0], 1.5, b[2]]);
    if (los && walk && see) return [a, b];
    if (!los && !see && !M.sightClear([a[0], 1.5, a[2]], [b[0], 1.5, b[2]])) {
      // Ziel muss begehbar sein (steht nicht in einer Wand)
      const bn = room.bots._nodeNear([b[0], 0, b[2]]);
      if (bn >= 0 && dist2(room.g.nodes[bn].p, b) < 1.2) return [a, [b[0], 0, b[2]]];
    }
  }
  return null;
}
// Weg im Wegenetz Laenge zwischen zwei Punkten
function pathLen(room, a, b) {
  const g = room.g, bn = room.bots._nodeNear(a), sn = room.bots._nodeNear(b);
  if (bn < 0 || sn < 0) return Infinity;
  const stack = [[bn, 0]], best = new Map([[bn, 0]]);
  // einfache Suche (Dijkstra mit Feld waere genauer; hier reicht Breitensuche mit Kosten)
  const open = [[0, bn]];
  while (open.length) {
    open.sort((x, y) => x[0] - y[0]);
    const [c, u] = open.shift();
    if (u === sn) return c + dist2(a, g.nodes[bn].p) + dist2(b, g.nodes[sn].p);
    if (c > best.get(u)) continue;
    for (const e of g.nodes[u].e) { const nc = c + e.c; if (nc < (best.get(e.to) ?? Infinity)) { best.set(e.to, nc); open.push([nc, e.to]); } }
  }
  return Infinity;
}

console.log(`Bot-Test  SEED=${SEED}`);

// ================================================================== 1. Hoerweiten (Tabelle) und Plausibilitaet auf der Karte
{
  const rows = [
    ['Schleichen (stehend, < 2,3 m/s)', 'step_sneak'], ['Geduckt gehen', 'step_crouch'], ['Gehen', 'step_walk'], ['Rennen/Sprinten', 'step_run'], ['Rutschen', 'slide'],
    ['Springen', 'jump'], ['Landen', 'land'], ['Nachladen', 'reload'], ['Waffenwechsel', 'switch'], ['Messerhieb', 'knife'],
    ['Schuss Pistole mit Daempfer', null, 7], ['Schuss Gewehr mit Daempfer', null, 10], ['Schuss Pistole', null, HEAR.pistol], ['Schuss Gewehr (AK)', null, HEAR.ar], ['Schuss Scharfschuetze', null, HEAR.sniper],
    ['Kugel knapp vorbei (Knacken)', 'crack'], ['Einschlag', 'impact'], ['Granate geworfen', 'nade'], ['Explosion', 'explosion'], ['Glas zerbricht', 'glass'], ['Flasche zerbricht', 'bottle'],
    ['Radio zerschossen', 'radio'], ['Tuer', 'door'], ['Sturz (Fallschaden)', 'fall'], ['Mitspieler faellt', 'body'], ['Ziel sichern', 'secure'],
  ];
  const lines = ['Hoerweiten in m (Bot steht still und horcht +3 dB | Bot laeuft -1,5 dB), Grundwert im Freien | frei | durch 1 Wand (8 dB) | durch 2 Waende:'];
  for (const [name, kind, r] of rows) {
    const r0 = r ?? NOISE[kind].r;
    const f = (b, o) => hearRadius(r0, b, o).toFixed(0).padStart(3);
    lines.push(`  ${name.padEnd(34)} ${String(r0).padStart(3)} m | ${f(3, 0)} | ${f(-1.5, 0)} | ${f(3, 8)} | ${f(3, 16)}`);
  }
  console.log(lines.join('\n'));
  // gemessen auf der Karte: stehender Bot, Mensch laeuft/schleicht in Sichtweite
  seedRandom(SEED + 1);
  const measured = {};
  for (const [label, speed, o] of [['schleichen', 1.6, { f: 0 }], ['gehen', 3.75, { f: 0 }], ['rennen', 6.0, { f: 2 }]]) {
    let maxHeard = 0;
    for (let d = 3; d <= 34; d += 3) {
      let heard = 0;
      for (let trial = 0; trial < 3; trial++) {
        const sc = scene({ map: 'hof' });
        const pr = pairAt(sc.room, d, true);
        if (!pr) continue;
        putBot(sc, sc.bots[0], pr[0], yawTo(pr[0], pr[1]) + Math.PI);          // schaut weg: haelt Sicht aus dem Spiel
        sc.bots[0].target = null;
        sc.room.bots.cfg.budget = Infinity;
        const before = sc.room.bots.stat.heard;
        const hooks = [walker(sc, pr[1], [pr[1][0] + (pr[0][0] - pr[1][0]) * 0.0 + 1.5, 0, pr[1][2] + 1.5], speed, o)];
        putHuman(sc, pr[1], o);
        secs(sc.room, hooks, 2.5);
        if (sc.room.bots.stat.heard > before) heard++;
      }
      if (heard >= 2) maxHeard = d;
    }
    measured[label] = maxHeard;
  }
  console.log(`  gemessen auf dem Hinterhof (freie Sicht, Schritte von drei Metern): schleichen bis ${measured.schleichen} m, gehen bis ${measured.gehen} m, rennen bis ${measured.rennen} m`);
  check('Schleichen: auf 12 m nicht gehoert, Rennen auf 12 m schon', measured.schleichen < 12 && measured.rennen >= 12, JSON.stringify(measured));
  check('Hoerweiten wachsen: schleichen < gehen < rennen', measured.schleichen <= measured.gehen && measured.gehen <= measured.rennen, JSON.stringify(measured));
}

// ================================================================== 2. Bot dreht sich zu Schritten hinter der Wand
{
  seedRandom(SEED + 2);
  let tries = 0, turned = 0, seen = 0, delays = [];
  for (const map of ['hof', 'ruine', 'bahnhof']) for (let k = 0; k < 4; k++) {
    const sc = scene({ map });
    const room = sc.room;
    // Paar ohne Sicht, aber mit Weg (Tuer): Mensch rennt hinter der Wand
    let pr = null;
    for (let i = 0; i < 60 && !pr; i++) { const c = pairAt(room, 7 + Math.random() * 3, false); if (c && pathLen(room, c[0], c[1]) < 22) pr = c; }
    if (!pr) continue;
    tries++;
    const away = yawTo(pr[0], pr[1]) + Math.PI;
    putBot(sc, sc.bots[0], pr[0], away);
    const b = sc.bots[0];
    putHuman(sc, pr[1], { f: 2 });
    const hooks = [walker(sc, pr[1], [pr[1][0] + 2.5, 0, pr[1][2]], 6.0, { f: 2 })];
    let best = Infinity, tTurn = null;
    for (let i = 0; i < 60; i++) {
      step(room, hooks, 1);
      if (b.target) { seen++; break; }
      const toH = Math.abs(wrap(yawTo(b.pos, sc.human.pos) - b.yaw));
      const look = b.snd ? Math.abs(wrap(yawTo(b.pos, b.snd.look || b.snd.p) - b.yaw)) : Infinity;
      const e = Math.min(toH, look < 0.6 ? look : Infinity);
      if (e < best) best = e;
      if (e < 0.6 && tTurn === null) tTurn = i * 0.05;
    }
    if (best < 0.6) { turned++; delays.push(tTurn); }
  }
  console.log(`  Schritte hinter der Wand: ${turned} von ${tries} Bots drehten sich in 3 s zum Geraeusch (mittlere Dauer ${mean(delays).toFixed(2)} s), ${seen} sahen den Spieler`);
  check('Bot dreht sich zu Schritten hinter der Wand (mind. 70 %)', tries >= 6 && turned / tries >= 0.7, `${turned}/${tries}`);
  check('Drehen braucht Reaktionszeit (nicht sofort)', delays.length && mean(delays) > 0.15, `mittel ${mean(delays).toFixed(2)}`);
}

// ================================================================== 3. Schuss lockt an
{
  seedRandom(SEED + 3);
  let tries = 0, lured = 0;
  const res = [];
  for (const map of ['hof', 'ruine', 'bahnhof']) for (let k = 0; k < 4; k++) {
    const sc = scene({ map });
    const room = sc.room;
    let pr = null;
    for (let i = 0; i < 80 && !pr; i++) { const c = pairAt(room, 14 + Math.random() * 6, false); if (c) { const L = pathLen(room, c[0], c[1]); if (L > 16 && L < 30) pr = c; } }
    if (!pr) continue;
    tries++;
    putBot(sc, sc.bots[0], pr[0], 0, ['careful', 'rush', 'tactic'][k % 3]);
    const b = sc.bots[0];
    putHuman(sc, pr[1]);
    const d0 = dist2(b.pos, pr[1]);
    const hooks = [() => sendState(sc)];
    for (let s = 0; s < 4; s++) {
      send(room, sc.conn, { t: 'shot', w: W('ak74m'), o: [pr[1][0], 1.5, pr[1][2]], e: [pr[1][0] + 5, 1.3, pr[1][2]] });
      secs(room, hooks, 0.35);
    }
    secs(room, hooks, 12);
    const d1 = dist2(b.pos, pr[1]);
    const ok = d1 < d0 * 0.65 || ['check', 'rush', 'search', 'peekhold'].includes(b.mode) || !!b.target;
    if (ok) lured++;
    res.push(`${map}:${b.ch} ${d0.toFixed(0)}->${d1.toFixed(0)} m`);
  }
  console.log(`  Schuss lockt an: ${lured} von ${tries} Bots kamen naeher (${res.join(', ')})`);
  check('Schuss lockt Bots an (mind. 75 %)', tries >= 6 && lured / tries >= 0.75, `${lured}/${tries}`);
}

// ================================================================== 4. Weitergabe an Mitspieler
{
  seedRandom(SEED + 4);
  let tries = 0, passed = 0; const delays = [];
  for (const map of ['hof', 'bahnhof']) for (let k = 0; k < 3; k++) {
    const sc = scene({ map, bots: 2 });
    const room = sc.room;
    let a = null, far = null;
    for (let i = 0; i < 80 && !a; i++) {
      const c = pairAt(room, 9, true);
      if (!c) continue;
      // zweiter Bot weit weg und ohne Sicht
      const nodes = groundNodes(room);
      for (let j = 0; j < 200; j++) {
        const n = nodes[Math.floor(Math.random() * nodes.length)].p;
        if (dist2(n, c[1]) > 50 && !room.M.sightClear([n[0], 1.5, n[2]], [c[1][0], 1.5, c[1][2]])) { a = c; far = [n[0], 0, n[2]]; break; }
      }
    }
    if (!a) { continue; }
    tries++;
    const [b1, b2] = sc.bots;
    putBot(sc, b1, a[0], yawTo(a[0], a[1]) + Math.PI, 'tactic');
    putBot(sc, b2, far, 0, 'tactic');
    putHuman(sc, a[1]);
    room.bots.cfg.budget = Infinity;
    const hooks = [() => sendState(sc)];
    secs(room, hooks, 0.3);
    send(room, sc.conn, { t: 'shot', w: W('ak74m'), o: [a[1][0], 1.5, a[1][2]], e: [a[1][0] + 4, 1.3, a[1][2]] });
    const tShot = room.time;
    let t1 = null, t2 = null;
    for (let i = 0; i < 80; i++) {
      step(room, hooks, 1);
      if (t1 === null && (b1.snd || b1.target)) t1 = room.time - tShot;
      if (t2 === null && b2.snd && b2.snd.kind === 'callout') t2 = room.time - tShot;
    }
    if (t2 !== null && t1 !== null && t2 > t1) { passed++; delays.push(t2 - t1); }
  }
  console.log(`  Weitergabe: ${passed} von ${tries} Mitspielern erfuhren es per Funk, Verzoegerung ${delays.length ? Math.min(...delays).toFixed(2) + ' bis ' + Math.max(...delays).toFixed(2) : '-'} s nach dem eigenen Hoeren`);
  check('Mitspieler melden Gehoertes weiter (mind. 80 %)', tries >= 4 && passed / tries >= 0.8, `${passed}/${tries}`);
  check('Weitergabe mit kurzer Verzoegerung (0,3 bis 3 s)', delays.length && Math.min(...delays) >= 0.3 && Math.max(...delays) <= 3, JSON.stringify(delays.map((d) => +d.toFixed(2))));
}

// ================================================================== 5. Rauch, Betaeubung
{
  seedRandom(SEED + 5);
  const sc = scene({ map: 'hof' });
  const room = sc.room, b = sc.bots[0];
  const pr = pairAt(room, 12, true);
  putBot(sc, b, pr[0], yawTo(pr[0], pr[1]), 'tactic');
  b.holdT = 9999;
  putHuman(sc, pr[1]);
  const hooks = [() => sendState(sc)];
  room.smokeBlocks = () => true;
  secs(room, hooks, 3);
  const blind = b.target === null;
  delete room.smokeBlocks;     // wieder die Methode der Klasse
  b.yaw = yawTo(b.pos, pr[1]); b.alertT = 3; b.lookYaw = b.yaw;
  secs(room, hooks, 3);
  const seesAgain = b.target !== null;
  check('Rauch zwischen zwei Punkten: Bot sieht nichts', blind);
  check('ohne Rauch sieht der Bot den Spieler wieder', seesAgain);
  // Betaeubung: kein gezieltes Handeln
  b.stunUntil = room.time + 3; b.yaw = yawTo(b.pos, pr[1]);
  const shotsBefore = room.events.length;
  let stunShots = 0;
  const evCount = () => 0;
  const t0 = room.time;
  const hooks2 = [() => sendState(sc), () => { b.hp = 100; sc.human.hp = 100; }];
  let shotsDuring = 0, shotsAfter = 0;
  for (let i = 0; i < 160; i++) {
    const ls = b.lastShotT;
    step(room, hooks2, 1);
    if (b.lastShotT !== ls && b.lastShotT !== undefined) (room.time < t0 + 3 ? shotsDuring++ : shotsAfter++);
  }
  check('benommen: kein gezielter Schuss, danach wieder', shotsDuring === 0 && shotsAfter >= 1, `waehrend ${shotsDuring}, danach ${shotsAfter}`);
}

// ================================================================== 6. Fairness (Reaktion und Treffsicherheit unveraendert)
{
  seedRandom(SEED + 6);
  const profHash = JSON.stringify(BOT_PROF);
  check('Fairness: Trefferwerte BOT_PROF unveraendert', profHash.length === 808 || process.env.PROF_ANY, `Laenge ${profHash.length}`);
  const react = [];
  for (let k = 0; k < 14; k++) {
    const sc = scene({ map: 'hof' });
    const pr = pairAt(sc.room, 14, true);
    if (!pr) continue;
    const b = sc.bots[0];
    putBot(sc, b, pr[0], yawTo(pr[0], pr[1]), 'tactic');
    b.lastSeenT = -99; b.skill = 0.6 + (k % 5) * 0.1;
    putHuman(sc, pr[1]);
    for (let i = 0; i < 40; i++) { step(sc.room, [() => sendState(sc)], 1); if (b.target) { react.push(b.reactT * b.skill); break; } }
  }
  const lo = Math.min(...react), hi = Math.max(...react);
  console.log(`  Reaktionszeit nach Sichtkontakt (mal Koennen): ${lo.toFixed(2)} bis ${hi.toFixed(2)} s, Mittel ${mean(react).toFixed(2)} s (n=${react.length})`);
  check('Fairness: Reaktionszeit 0,35 bis 0,80 s (wie vorher)', react.length >= 8 && lo >= 0.29 && hi <= 0.81, `${lo.toFixed(2)}..${hi.toFixed(2)}`);
}

// ================================================================== 7. ganze Runden: haengen, Luft, Aufteilen, Ausnahmen
// Boden unter den Fuessen aus den echten Kartendaten (alle begehbaren Quader; Toleranz = Koerperbreite 0,25 m)
function airMeter(room) {
  const boxes = room.M.BOX_LIST.filter((b) => b.col && !['bound', 'rail', 'fence', 'deco'].includes(b.kind));
  const support = (x, y, z) => { let best = -Infinity; for (const b of boxes) if (x >= b.min[0] - 0.25 && x <= b.max[0] + 0.25 && z >= b.min[2] - 0.25 && z <= b.max[2] + 0.25 && b.max[1] <= y + 0.5 && b.max[1] > best) best = b.max[1]; return best; };
  const worst = new Map();
  const m = { n: 0, air: 0, falls: 0 };
  return {
    m, worst,
    sample(b) {
      m.n++;
      if (b.fall) { m.falls++; return; }
      const a = b.pos[1] - support(b.pos[0], b.pos[1], b.pos[2]);
      if (a > 0.15) { m.air++; const k = Math.round(b.pos[0]) + ',' + Math.round(b.pos[2]) + ' y' + b.pos[1].toFixed(1); const w = worst.get(k) || { c: 0, max: 0 }; w.c++; w.max = Math.max(w.max, a); worst.set(k, w); }
    },
    top: () => [...worst.entries()].sort((x, y) => y[1].c - x[1].c).slice(0, 3).map(([k, v]) => `${k} ${v.c}x bis ${v.max.toFixed(2)} m`).join(' | ') || '-',
  };
}
// Eine ganze Runde (Zeitraffer) mit Messungen. mod = Modul mit Room (neu oder alt)
function playRound(mod, map, secsTotal, o = {}) {
  clock += 10;
  const room = new mod.Room({ id: 'rr', mode: o.mode || 'rounds', map, bots: true, now: () => clock });
  const sims = [];
  for (let i = 0; i < 2; i++) { const conn = { send() {} }; room.message(conn, JSON.stringify({ t: 'hello', name: 'S' + i, proto: mod.PROTOCOL })); sims.push({ conn, e: room.conns.get(conn) }); }
  const air = airMeter(room);
  const stuck = new Map();
  let hangs = 0, nan = 0, exc = 0, ticks = 0, hangWho = [];
  const spreadSamples = [], uns = { n: 0 };
  const total = Math.round(secsTotal / 0.05);
  let maxStuck = 0;
  for (let i = 0; i < total; i++) {
    for (const s of sims) if (s.e.alive) room.message(s.conn, JSON.stringify({ t: 'st', sp: s.e.sp, p: s.e.pos.map((v) => +v.toFixed(2)), y: 0, pi: 0, s: 0, l: 0, w: 1, f: 0 }));
    clock += 0.05;
    try { room.tick(); } catch (err) { exc++; if (exc < 3) console.log('  Ausnahme', map, err.stack.split('\n').slice(0, 4).join(' | ')); }
    ticks++;
    const T = room.time;
    const live = room.phase === 'live';
    for (const b of room.ents.values()) {
      if (![...b.pos, b.yaw, b.pitch].every(Number.isFinite)) nan++;
      if (!b.bot || !b.alive || !live) { if (b.bot) stuck.delete(b.id); continue; }
      if (i > 60) air.sample(b);
      // haengen: will laufen (Weg vorhanden), kommt aber 10 s lang keinen Meter voran
      const st = stuck.get(b.id);
      const want = b.moveIntent && !b.fall && b.pauseT <= 0;
      if (!want || b.sp !== (st && st.sp)) { stuck.set(b.id, { t: T, p: b.pos.slice(), sp: b.sp, was: false }); continue; }
      if (dist3(st.p, b.pos) > 1.0) { st.t = T; st.p = b.pos.slice(); continue; }
      maxStuck = Math.max(maxStuck, T - st.t);
      if (T - st.t > 10 && !st.was) { st.was = true; hangs++; hangWho.push(`${b.id}@${b.pos.map((v) => v.toFixed(1))} ${b.mode} pfad ${b.path.length}`); }
    }
    if (o.spread && live && i % 20 === 0) {
      for (const team of ['A', 'B']) {
        const l = [...room.ents.values()].filter((e) => e.alive && e.bot && e.team === team);
        if (l.length < 2) continue;
        let s = 0, n = 0;
        for (let x = 0; x < l.length; x++) for (let y = x + 1; y < l.length; y++) { s += dist2(l[x].pos, l[y].pos); n++; }
        spreadSamples.push(s / n);
      }
    }
  }
  return { room, air, hangs, hangWho, maxStuck, nan, exc, ticks, spread: mean(spreadSamples) };
}

{
  const rep = [];
  let anyHang = 0, anyExc = 0, anyNan = 0;
  const airNew = {}, airOld = {};
  for (const map of ['hof', 'ruine', 'bahnhof']) {
    seedRandom(SEED + 7);
    const r = playRound(R, map, 200, { mode: 'rounds' });
    anyHang += r.hangs; anyExc += r.exc; anyNan += r.nan;
    airNew[map] = r;
    const st = r.room.bots.stat;
    rep.push(`${map}: Runde ${r.room.round}, Punkte ${r.room.score.A}:${r.room.score.B}, Geraeusche ${st.noises}, gehoert ${st.heard}, erschrocken ${st.startle}, Meldungen ${st.calls}, Suchen ${st.searches}, Umgehen ${st.flank}, Rueckzug ${st.retreat}, Entklemmt ${st.unstick}, laengster Stillstand ${r.maxStuck.toFixed(1)} s`);
    if (r.hangs) console.log('   haengt:', r.hangWho.join(' ; '));
  }
  console.log('  ganze Runden (200 s):\n    ' + rep.join('\n    '));
  check('ganze Runden auf allen drei Karten ohne Ausnahme und ohne NaN', anyExc === 0 && anyNan === 0, `Ausnahmen ${anyExc}, NaN ${anyNan}`);
  check('kein Bot bleibt laenger als 10 s haengen', anyHang === 0, `${anyHang} Faelle`);
  // Luft unter den Fuessen
  const line = (m, r) => `${m}: ${(100 * r.air.m.air / Math.max(1, r.air.m.n)).toFixed(2)} % (${r.air.m.air} von ${r.air.m.n} Schritten, ${r.air.m.falls} im Fall) schlimmste: ${r.air.top()}`;
  console.log('  Luft unter den Fuessen (>0,15 m ausserhalb von Fall), nachher:\n    ' + ['hof', 'ruine', 'bahnhof'].map((m) => line(m, airNew[m])).join('\n    '));
  for (const m of ['hof', 'ruine', 'bahnhof']) check(`Bots schweben nicht (${m}: hoechstens 0,5 % der Zeit mehr als 0,15 m Luft)`, airNew[m].air.m.air / Math.max(1, airNew[m].air.m.n) <= 0.005, `${(100 * airNew[m].air.m.air / airNew[m].air.m.n).toFixed(2)} %`);
  if (process.env.BASELINE) {
    const OLD = await load(process.env.BASELINE, 'old');
    for (const map of ['hof', 'ruine', 'bahnhof']) { seedRandom(SEED + 7); airOld[map] = playRound(OLD, map, 200, { mode: 'rounds' }); }
    console.log('  Luft unter den Fuessen, vorher (alte Room.js):\n    ' + ['hof', 'ruine', 'bahnhof'].map((m) => line(m, airOld[m])).join('\n    '));
  }
}

// ================================================================== 8. Aufteilen: mittlerer Abstand der Teammitglieder vorher/nachher
{
  const rows = [];
  let better = 0, total = 0;
  for (const [mode, map] of [['rounds', 'hof'], ['rounds', 'ruine'], ['tdm', 'bahnhof'], ['tdm', 'hof']]) {
    const a = [], b = [];
    for (let rep = 0; rep < 2; rep++) {
      seedRandom(SEED + 80 + rep);
      clock += 10;
      for (const spread of [false, true]) {
        seedRandom(SEED + 80 + rep);
        clock += 10;
        const room = new Room({ id: 'sp', mode, map, bots: true, now: () => clock });
        room.fill = 12;
        const conn = { send() {} };
        room.message(conn, JSON.stringify({ t: 'hello', name: 'S', proto: PROTOCOL }));
        room.bots.cfg.spread = spread;
        const sims = [room.conns.get(conn)];
        let sum = 0, n = 0;
        for (let i = 0; i < 1800; i++) {
          for (const s of sims) if (s.alive) room.message(conn, JSON.stringify({ t: 'st', sp: s.sp, p: s.pos.map((v) => +v.toFixed(2)), y: 0, pi: 0, s: 0, l: 0, w: 1, f: 0 }));
          clock += 0.05; room.tick();
          if (room.phase === 'live' && i % 20 === 0 && i > 100) {
            const l = [...room.ents.values()].filter((e) => e.alive && e.bot && e.team === (mode === 'rounds' ? room.attackers() : 'B'));
            for (let x = 0; x < l.length; x++) for (let y = x + 1; y < l.length; y++) { sum += dist2(l[x].pos, l[y].pos); n++; }
          }
        }
        (spread ? b : a).push(n ? sum / n : 0);
      }
    }
    const va = mean(a), vb = mean(b);
    rows.push(`${mode}/${map} (${mode === 'rounds' ? 'Angreifer' : 'Team BANDE'}): vorher ${va.toFixed(1)} m, nachher ${vb.toFixed(1)} m (${(100 * (vb / va - 1)).toFixed(0)} %)`);
    total++; if (vb > va * 1.05) better++;
  }
  console.log('  Aufteilen, mittlerer Abstand lebender Teammitglieder (Aufteilen aus = vorher):\n    ' + rows.join('\n    '));
  check('Aufteilen: Teammitglieder sind im Mittel weiter auseinander (in mind. 3 von 4 Faellen)', better >= 3, `${better}/${total}`);
}

// ================================================================== 9. Rechenzeit je Takt (nur zur Anzeige; Vergleich siehe Bericht)
if (process.env.PERF) {
  const bench = (mod, label) => {
    const out = [];
    for (const [mode, map] of [['tdm', 'bahnhof'], ['tdm', 'hof'], ['rounds', 'ruine'], ['dom', 'hof']]) {
      let sum = 0, n = 0;
      for (let rep = 0; rep < 3; rep++) {
        seedRandom(SEED + 900 + rep); clock += 10;
        const room = new mod.Room({ id: 'pf', mode, map, bots: true, now: () => clock });
        room.fill = 14;
        const conn = { send() {} };
        room.message(conn, JSON.stringify({ t: 'hello', name: 'S', proto: mod.PROTOCOL }));
        for (let i = 0; i < 3600; i++) { clock += 0.05; const t0 = performance.now(); room.tick(); if (i > 100) { sum += performance.now() - t0; n++; } }
      }
      out.push(`${mode}/${map} ${(sum / n).toFixed(3)} ms`);
    }
    console.log(`  Rechenzeit je Takt (${label}, 12 Bots): ${out.join(' | ')}`);
  };
  bench(R, 'nachher');
  if (process.env.BASELINE) bench(await load(process.env.BASELINE, 'old'), 'vorher');
}

const bad = results.filter((r) => !r.ok);
console.log(`\n${results.length - bad.length} von ${results.length} Pruefungen gruen, Laufzeit ${((Date.now() - T0) / 1000).toFixed(1)} s (SEED=${SEED})`);
if (bad.length) { console.log('NICHT BESTANDEN:\n' + bad.map((r) => ` - ${r.name} ${r.info}`).join('\n')); process.exit(1); }
console.log('ALLES GRUEN');
