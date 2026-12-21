// Test fuer die Spiellogik (src/shared/Room.js) ohne Browser, im Zeitraffer.
//   node tools/test_room.mjs            (alles, dauert ca. eine halbe Minute)
//   SEED=12345 node tools/test_room.mjs (gleicher Zufall wie bei einem frueheren Lauf)
//   QUICK=1 node tools/test_room.mjs    (kuerzere Zeitraffer)
// Laeuft alle fuenf Modi mit Bots und simulierten Spielern und prueft: keine Ausnahme, keine NaN, Punkte, Rundenende,
// XP, Serien, Schrot, Assists, Tempo-Grenze, Regeneration, Schalldaempfer, Ausruestung, Eroberung, Waffenspiel.
// Room.js importiert JSON ohne Import-Attribut (das macht Vite); darum wird es hier mit esbuild gebuendelt.
import { build } from 'esbuild';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const QUICK = !!process.env.QUICK;
const SEED = (process.env.SEED ? +process.env.SEED : Math.floor(Math.random() * 1e9)) >>> 0;
const T0 = Date.now();

// fester Zufall, damit ein Fehler reproduzierbar ist
let rs = SEED;
Math.random = () => { rs = (rs + 0x6d2b79f5) >>> 0; let t = Math.imul(rs ^ (rs >>> 15), 1 | rs); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

// ------------------------------------------------------------------ Room buendeln und laden
const entry = path.join(os.tmpdir(), 'unredacted-room-entry.js');
const outFile = path.join(os.tmpdir(), 'unredacted-room-test.mjs');
const fs = await import('node:fs');
fs.writeFileSync(entry, `export * from ${JSON.stringify(path.join(ROOT, 'src/shared/Room.js').replace(/\\/g, '/'))};\n`
  + `export { getMap, MAPS } from ${JSON.stringify(path.join(ROOT, 'src/shared/maps/index.js').replace(/\\/g, '/'))};\n`
  + `export { inBox } from ${JSON.stringify(path.join(ROOT, 'src/shared/collide.js').replace(/\\/g, '/'))};\n`
  + `export { default as WD } from ${JSON.stringify(path.join(ROOT, 'src/data/weapons.json').replace(/\\/g, '/'))};\n`);
await build({ entryPoints: [entry], bundle: true, format: 'esm', platform: 'node', outfile: outFile, loader: { '.json': 'json' }, logLevel: 'error' });
const R = await import(pathToFileURL(outFile).href + '?' + Date.now());
const { Room, MODES, SERVERS, WEAPON_IDS, PLAYER_COLORS, GUN_LADDER, PROTOCOL, graph, getMap, inBox, WD } = R;

// ------------------------------------------------------------------ Hilfen
const results = [];
function check(name, cond, info = '') {
  results.push({ name, ok: !!cond, info });
  if (!cond) console.log(`  FEHLER: ${name} ${info}`);
}
const dist2 = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const dist3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const W = (n) => WEAPON_IDS.indexOf(n);

let clock = 1000;
const makeRoom = (mode, map, bots = true) => { clock += 5; return new Room({ id: 'test-' + mode, mode, map, bots, now: () => clock }); };

// Simulierter Spieler (ohne Browser): spricht JSON mit dem Raum wie der echte Client
class Sim {
  constructor(room, name, lvl = 20) {
    this.room = room;
    this.conn = { send: (s) => this._rx(s) };
    this.log = [];            // alle Ereignisse
    this.snaps = 0;
    this.alive = false;
    this.sp = 0;
    this.pos = [0, 0, 0];
    this.yaw = 0;
    this.w = 1;
    this.gunW = null;
    this.f = 0;
    this.nanSeen = false;
    this.auto = false;
    this.kind = {};
    room.message(this.conn, JSON.stringify({ t: 'hello', name, lvl, proto: PROTOCOL }));
    this.ent = room.conns.get(this.conn);
    this.id = this.ent.id;
  }
  _rx(s) {
    const m = JSON.parse(s);
    if (m.t === 's') {
      this.snaps++;
      for (const e of m.e) if (e.some((v) => v === null || !Number.isFinite(v))) this.nanSeen = true;
      if (m.ev) for (const ev of m.ev) this._ev(ev);
    } else if (m.t === 'm') {
      this.meta = m;
      for (const r of m.list) if (r.some((v) => v === undefined || (typeof v === 'number' && !Number.isFinite(v)))) this.nanSeen = true;
    } else if (m.t === 'welcome') this.welcome = m;
  }
  _ev(ev) {
    this.log.push(ev);
    for (const v of ev) if (typeof v === 'number' && !Number.isFinite(v)) this.nanSeen = true;
    if (ev.some((v) => v === null)) this.nanSeen = true;
    const k = ev[0];
    this.kind[k] = (this.kind[k] || 0) + 1;
    if (k === 'spawn' && ev[1] === this.id) { this.alive = true; this.sp = ev[2]; this.pos = [ev[3], ev[4], ev[5]]; this.yaw = ev[6]; this.node = null; }
    if (k === 'kill' && ev[2] === this.id) this.alive = false;
    if (k === 'gun' && ev[1] === this.id) this.gunW = ev[2];
    if (k === 'streakup' && ev[1] === this.id) this.earned = (this.earned || []).concat(ev[2]);
  }
  send(o) { this.room.message(this.conn, JSON.stringify(o)); }
  sendState(extra = {}) {
    if (!this.alive) return;
    this.send({ t: 'st', sp: this.sp, p: this.pos.map((v) => +v.toFixed(3)), y: this.yaw, pi: 0, s: 0, l: 0, w: this.gunW ?? this.w, f: this.f, ...extra });
  }
  events(k) { return this.log.filter((e) => e[0] === k); }
  xp(key) { return this.log.filter((e) => e[0] === 'xp' && e[1] === this.id && (!key || e[3] === key)); }
}

const tick = (room, sims = [], n = 1) => {
  for (let i = 0; i < n; i++) {
    for (const s of sims) { s.step ? s.step(0.05) : s.sendState(); }
    clock += 0.05;
    room.tick();
  }
};
const advance = (room, sims, sec) => tick(room, sims, Math.round(sec / 0.05));

// zwei Punkte auf dem Boden (nicht in Waenden) mit freier Schussbahn und gegebenem Abstand
function losPair(room, lo, hi) {
  const ground = room.g.nodes.filter((n) => n.p[1] < 0.5);
  const M = room.M;
  for (let tries = 0; tries < 20000; tries++) {
    const a = ground[Math.floor(Math.random() * ground.length)].p;
    const ang = Math.random() * Math.PI * 2, d = lo + Math.random() * (hi - lo);
    const b = [a[0] + Math.cos(ang) * d, 0, a[2] + Math.sin(ang) * d];
    if (Math.abs(b[0]) > M.MAP_SIZE.w / 2 - 1.5 || Math.abs(b[2]) > M.MAP_SIZE.d / 2 - 1.5) continue;
    if (!M.walkClear([a[0], 0.45, a[2]], [b[0], 0.45, b[2]]) || !M.walkClear([a[0], 1.3, a[2]], [b[0], 1.3, b[2]])) continue;
    if (M.bulletClear([a[0], 1.5, a[2]], [b[0], 1.3, b[2]]) && M.sightClear([a[0], 1.5, a[2]], [b[0], 1.3, b[2]])) return [a, b];
  }
  throw new Error(`kein Punktepaar ${lo}-${hi} m gefunden`);
}
// Spieler (ohne Bewegung) an eine Stelle setzen: Server und Sim stimmen ueberein
function place(sim, p) {
  sim.pos = [p[0], p[1], p[2]];
  sim.ent.pos = [p[0], p[1], p[2]];
  sim.ent.hist = [];
  sim.ent.lastStT = null; sim.ent.moveBudget = 7;
}
// Treffermeldung wie der Client sie schickt
function claim(att, vic, { part = 'chest', w = att.w, n, en = 1, heavy = false } = {}) {
  const e = att.ent;
  const o = [e.pos[0], e.pos[1] + 1.5, e.pos[2]];
  const h = part === 'head' ? 1.65 : 1.2;
  const p = [vic.ent.pos[0], vic.ent.pos[1] + h, vic.ent.pos[2]];
  att.send({ t: 'hit', v: vic.id, part, w, o, p, en, heavy, ...(n ? { n } : {}) });
}
const lastHp = (sim) => sim.ent.hp;

// ------------------------------------------------------------------ 1. Daten und Grundlagen
globalThis.DBGC = !!process.env.DBGC;
console.log(`Test-Raum  SEED=${SEED}${QUICK ? '  (QUICK)' : ''}`);
check('PROTOCOL = 5', PROTOCOL === 5);
check('10 Waffen in WEAPON_IDS', WEAPON_IDS.length === 10 && WEAPON_IDS.every((id) => WD[id]));
check('5 Modi', ['rounds', 'tdm', 'ffa', 'dom', 'gun'].every((m) => MODES[m] && MODES[m].name && MODES[m].short));
check('PLAYER_COLORS: 12 verschiedene', PLAYER_COLORS.length === 12 && new Set(PLAYER_COLORS).size === 12 && PLAYER_COLORS.every((c) => /^#[0-9a-f]{6}$/i.test(c)));
for (const b of [true, false]) { const r = new Room({ id: 't', mode: 'tdm', map: 'hof', bots: b }), o = JSON.parse(JSON.stringify(r.status())); check('Serverliste: Status laesst sich verschicken, Bots ' + b, o.withBots === b && o.players === 0 && Array.isArray(o.names)); }
check('Server 9 (dom hof) und 10 (gun ruine) in SERVERS', SERVERS.some((s) => s.id === 'server-9' && s.mode === 'dom' && s.map === 'hof' && s.bots !== false) && SERVERS.some((s) => s.id === 'server-10' && s.mode === 'gun' && s.map === 'ruine' && s.bots !== false));
check('Waffenspiel-Stufen sind echte Waffen', GUN_LADDER.every((id) => WEAPON_IDS.includes(id)) && GUN_LADDER[GUN_LADDER.length - 1] === 'knife');
for (const map of ['ruine', 'hof', 'bahnhof']) {
  const room = makeRoom('dom', map, false);
  const pts = room.domDef;
  check(`Eroberung ${map}: 3 Punkte A/B/C`, pts.length === 3 && pts.map((p) => p.id).join('') === 'ABC');
  let far = 99;
  for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) far = Math.min(far, dist2(pts[i].p, pts[j].p));
  check(`Eroberung ${map}: Punkte gut verteilt (>= 14 m)`, far >= 14, `min ${far.toFixed(1)} m`);
  const g = graph(getMap(map));
  check(`Eroberung ${map}: Punkte begehbar (auf Wegpunkt)`, pts.every((p) => g.nodes.some((n) => dist3(n.p, p.p) < 0.01)));
}

// ------------------------------------------------------------------ 2. Zeitraffer je Modus
// Autopilot fuer einen simulierten Spieler: laeuft das Wegenetz entlang, schiesst auf Gegner in freier Sicht, nutzt Serien
function autopilot(sim, room) {
  sim.auto = true;
  sim.fireT = 0; sim.nade = 0;
  sim.step = (dt) => {
    if (!sim.alive) return;
    const g = room.g;
    // Weg: von Knoten zu Nachbarknoten
    if (sim.node == null) {
      let best = 0, bd = 1e9;
      g.nodes.forEach((n, i) => { const d = dist3(n.p, sim.pos); if (d < bd) { bd = d; best = i; } });
      sim.node = best;
    }
    if (!sim.goal || dist2(sim.goal, sim.pos) < 0.3) {
      const n = g.nodes[sim.node];
      const e = n.e[Math.floor(Math.random() * n.e.length)];
      if (e) { sim.node = e.to; sim.goal = g.nodes[e.to].p; }
    }
    if (sim.goal) {
      const dx = sim.goal[0] - sim.pos[0], dz = sim.goal[2] - sim.pos[2], dh = Math.hypot(dx, dz) || 1;
      const st = Math.min(dh, 5 * dt);
      sim.pos = [sim.pos[0] + (dx / dh) * st, sim.pos[1] + (sim.goal[1] - sim.pos[1]) * Math.min(1, st / dh), sim.pos[2] + (dz / dh) * st];
      sim.yaw = Math.atan2(-dx, -dz);
    }
    // schiessen
    sim.fireT -= dt;
    if (sim.fireT <= 0) {
      sim.fireT = 0.22;
      const me = sim.ent;
      let best = null, bd = 40;
      for (const o of room.ents.values()) {
        if (!o.alive || o === me || (room.mode.teams && o.team === me.team)) continue;
        const d = dist3(o.pos, me.pos);
        if (d < bd && room.M.bulletClear([me.pos[0], me.pos[1] + 1.5, me.pos[2]], [o.pos[0], o.pos[1] + 1.2, o.pos[2]])) { bd = d; best = o; }
      }
      if (best) {
        sim.yaw = Math.atan2(-(best.pos[0] - sim.pos[0]), -(best.pos[2] - sim.pos[2]));
        const wn = sim.gunW ?? sim.w;
        const wd = WD[WEAPON_IDS[wn]];
        const o = [sim.pos[0], sim.pos[1] + 1.5, sim.pos[2]], p = [best.pos[0], best.pos[1] + 1.2, best.pos[2]];
        sim.send({ t: 'shot', w: wn, o, e: p, ...(wd.pellets ? { n: wd.pellets } : {}) });
        const part = Math.random() < 0.15 ? 'head' : 'chest';
        sim.send({ t: 'hit', v: best.id, part, w: wn, o, p: [p[0], part === 'head' ? best.pos[1] + 1.65 : p[1], p[2]], en: 1, n: wd.pellets ? Math.max(1, Math.round(wd.pellets * (bd < 8 ? 0.8 : 0.2))) : undefined });
      }
    }
    // Serienbelohnungen nutzen
    if (sim.earned && sim.earned.length) {
      const k = sim.earned.shift();
      if (k === 'strike') {
        const foes = [...room.ents.values()].filter((o) => o.alive && o !== sim.ent && (!room.mode.teams || o.team !== sim.ent.team));
        const t = foes.length ? foes[0].pos : sim.pos;
        sim.send({ t: 'streak', k, p: [t[0], t[1], t[2]] });
      } else sim.send({ t: 'streak', k });
    }
    sim.sendState();
  };
}

const modeStats = {};
async function runMode(mode, map, seconds, opts = {}) {
  const room = makeRoom(mode, map, true);
  const label = `${mode}/${map}`;
  const sims = [new Sim(room, 'Sim Eins', 14), new Sim(room, 'Sim Zwei', 33)];
  sims[0].send({ t: 'lo', p: W('saiga'), s: W('deagle'), a: 3 }); sims[0].w = W('saiga');
  sims[1].send({ t: 'lo', p: W('ar15'), s: W('g17'), a: 0 }); sims[1].w = W('ar15');
  if (!opts.passive) sims.forEach((s) => autopilot(s, room));
  const bots = () => [...room.ents.values()].filter((e) => e.bot);
  let ticks = 0, exc = 0, nan = 0, teleSeen = 0, teleHidden = 0;
  const speeds = [], yawRates = [];
  const prev = new Map();
  let domProg = 0, maxScore = 0, roundsSeen = 0, maxRound = 0, capSeen = 0, domOwned = 0, gunMax = 0;
  const spawned = new Set();
  const t0 = Date.now();
  const total = Math.round(seconds / 0.05);
  for (let i = 0; i < total; i++) {
    try { tick(room, sims); } catch (err) { exc++; if (exc < 3) console.log('  Ausnahme in', label, err.stack); }
    ticks++;
    for (const e of room.ents.values()) {
      if (![...e.pos, e.yaw, e.pitch, e.hp, e.st, e.w].every(Number.isFinite)) nan++;
      if (e.bot && (!Number.isFinite(e.vx) || !Number.isFinite(e.vz))) nan++;
    }
    for (const s of sims) if (s.nanSeen) { nan++; s.nanSeen = false; }
    // Bot-Bewegung messen (nicht in der Spawn-Sekunde)
    for (const b of bots()) {
      const pv = prev.get(b.id);
      if (b.alive && pv && pv.sp === b.sp) {
        const d = dist3(pv.pos, b.pos), dh = dist2(pv.pos, b.pos);
        if (d > 1.6) { if (room._seenByHuman(pv.pos) || room._seenByHuman(b.pos)) teleSeen++; else teleHidden++; }
        else if (b.alive) {
          const sp = dh / 0.05;
          if (sp > 6.2 && process.env.DBGC) console.log('   [schnell]', label, 't', room.time.toFixed(1), 'bot', b.id, sp.toFixed(1), 'v', Math.hypot(b.vx, b.vz).toFixed(1), 'tgt', b.target, 'cover', b.coverT.toFixed(1), 'path', b.path.length, 'w', b.main, 'dy', (b.pos[1] - pv.pos[1]).toFixed(2), 'from', pv.pos.map((v) => v.toFixed(2)).join(','), 'to', b.pos.map((v) => v.toFixed(2)).join(','), 'alert', b.alertT.toFixed(1), 'hold', b.holdT.toFixed(1), 'pause', b.pauseT.toFixed(1));
          if (sp > 0.3) speeds.push(sp);
          yawRates.push(Math.abs(b.yaw - pv.yaw) / 0.05);
        }
      }
      prev.set(b.id, { pos: [...b.pos], yaw: b.yaw, sp: b.sp });
    }
    if (process.env.TRACE && room.modeId === 'dom' && room.mapId === process.env.TRACE && i % 400 === 0) console.log('   [dom]', room.time.toFixed(0), room.phase, JSON.stringify(room.score), room.domS.map((q) => `${q.id}:${q.o}/${q.c}/${q.f.toFixed(2)}a${q.pa}b${q.pb}`).join(' '), [...room.ents.values()].map((e) => e.alive ? e.pos.map((v) => v.toFixed(0)).join(',') : 'x').join(' | '));
    maxScore = Math.max(maxScore, room.score.A + room.score.B);
    maxRound = Math.max(maxRound, room.round);
    if (room.modeId === 'dom') for (const q of room.domS) { if (q.o) domOwned++; if (q.f > 0.05) domProg++; }
    if (room.modeId === 'gun') for (const e of room.ents.values()) gunMax = Math.max(gunMax, e.gunLvl);
  }
  const ms = Date.now() - t0;
  const ev = {};
  for (const s of sims) for (const [k, v] of Object.entries(s.kind)) ev[k] = (ev[k] || 0) + v;
  const xpKeys = {};
  for (const s of sims) for (const e of s.log) if (e[0] === 'xp') xpKeys[e[3]] = (xpKeys[e[3]] || 0) + 1;
  // XP-Ereignisse nur fuer echte Spieler
  const xpBots = sims[0].log.filter((e) => e[0] === 'xp' && room.ents.get(e[1])?.bot).length;
  const kills = sims[0].events('kill').length;
  const shotgunShots = sims[0].events('shot').filter((e) => WEAPON_IDS[e[2]] === 'saiga').length;
  const botWeapons = new Set(sims[0].events('shot').filter((e) => room.ents.get(e[1])?.bot).map((e) => WEAPON_IDS[e[2]]));
  const sorted = (a) => a.slice().sort((x, y) => x - y);
  const sp = sorted(speeds), yr = sorted(yawRates);
  const p = (a, q) => (a.length ? a[Math.min(a.length - 1, Math.floor(a.length * q))] : 0);
  modeStats[label] = { ticks, ms, kills, ev, xpKeys, bots: bots().length, maxScore, maxRound, spd99: p(sp, 0.99), spdMax: sp[sp.length - 1] || 0, yaw99: p(yr, 0.99), teleSeen, teleHidden, botWeapons: [...botWeapons], gunMax, domOwned, domProg };
  console.log(`  ${label.padEnd(10)} ${seconds}s Spielzeit in ${ms} ms | Abschuesse ${kills} | Punkte ${JSON.stringify(room.score)} | Runde ${room.round} | Bot-Waffen ${[...botWeapons].join(',')}`);
  console.log(`             Bot-Tempo 99% ${p(sp, 0.99).toFixed(2)} m/s, max ${(sp[sp.length - 1] || 0).toFixed(2)} | Blickdrehung 99% ${p(yr, 0.99).toFixed(1)} rad/s | Teleport sichtbar ${teleSeen}, unsichtbar ${teleHidden} | XP ${JSON.stringify(xpKeys)}`);
  check(`${label}: keine Ausnahme`, exc === 0, `${exc}x`);
  check(`${label}: keine NaN`, nan === 0, `${nan}x`);
  check(`${label}: Spieler bekamen Schnappschuesse`, sims.every((s) => s.snaps > total * 0.9));
  check(`${label}: Bot-Tempo hoechstens 6.2 m/s (Sprint ca. 5.5)`, (sp[sp.length - 1] || 0) <= 6.2, `max ${(sp[sp.length - 1] || 0).toFixed(2)}`);
  check(`${label}: Bots drehen weich (99% unter 11 rad/s)`, p(yr, 0.99) < 11, `${p(yr, 0.99).toFixed(1)}`);
  check(`${label}: kein Bot-Teleport in Sicht eines Spielers`, teleSeen === 0, `${teleSeen}x`);
  check(`${label}: XP-Ereignisse nur fuer echte Spieler`, xpBots === 0);
  check(`${label}: Spieler hatten Meta mit Ping/Assists/Level/Farbe`, sims[0].meta && sims[0].meta.list.every((r) => r.length === 12 && r[11] >= 0 && r[11] < 12 && r[10] >= 1 && r[10] <= 60));
  return { room, sims, ev, xpKeys, kills, maxScore, maxRound, gunMax, domOwned, domProg, shotgunShots };
}

console.log('Zeitraffer:');
const secs = QUICK ? 120 : 300;
{
  const r = await runMode('rounds', 'ruine', secs);
  check('rounds/ruine: Runde zu Ende gespielt (Punkt vergeben oder naechste Runde)', r.maxScore >= 1 && r.maxRound >= 2, `Punkte ${r.maxScore} Runde ${r.maxRound}`);
  check('rounds/ruine: Abschuesse gab es', r.kills > 0);
  check('rounds/ruine: XP fuer Abschuesse', (r.xpKeys.kill || 0) > 0 || r.kills === 0);
  check('rounds/ruine: Schrot (n Kugeln) kam im Schuss an', r.shotgunShots === 0 || r.sims[0].events('shot').some((e) => e[9] === 9));
}
{
  const r = await runMode('tdm', 'hof', secs);
  check('tdm/hof: Teampunkte steigen', r.maxScore > 0, `${r.maxScore}`);
  check('tdm/hof: XP-Ereignisse kill vorhanden', (r.xpKeys.kill || 0) > 0);
}
{
  const r = await runMode('ffa', 'ruine', secs);
  check('ffa/ruine: Abschuesse zaehlen', r.kills > 0);
}
{
  const r = await runMode('dom', 'hof', secs);
  check('dom/hof: Bots und Spieler arbeiten an Punkten (Fortschritt)', r.domProg > 0, `${r.domProg}`);
  check('dom/hof: Meta enthaelt dom-Liste', r.sims[0].meta && Array.isArray(r.sims[0].meta.dom) && r.sims[0].meta.dom.length === 3 && r.sims[0].meta.dom.every((q) => 'id' in q && 'o' in q && 'f' in q && 'c' in q && q.p.length === 3));
}
// Gueterbahnhof (groesste Karte): tdm, dom, rounds mit Bots
{
  const r = await runMode('tdm', 'bahnhof', QUICK ? 100 : 200);
  check('tdm/bahnhof: Abschuesse und Teampunkte', r.kills > 0 && r.maxScore > 0, `${r.kills}/${r.maxScore}`);
}
{
  const r = await runMode('dom', 'bahnhof', QUICK ? 100 : 200);
  check('dom/bahnhof: Bots und Spieler arbeiten an Punkten', r.domProg > 0, `${r.domProg}`);
}
{
  const r = await runMode('dom', 'bahnhof', QUICK ? 200 : 300, { passive: true });
  check('dom/bahnhof (nur Bots): Punkte wurden erobert', r.domOwned > 0, `owned-ticks ${r.domOwned}`);
}
{
  const r = await runMode('rounds', 'bahnhof', QUICK ? 200 : 300);
  check('rounds/bahnhof: Runde zu Ende gespielt', r.maxScore >= 1 && r.maxRound >= 2, `Punkte ${r.maxScore} Runde ${r.maxRound}`);
}
{
  // nur Bots (der Spieler steht still): sie muessen Punkte erobern und halten
  const r = await runMode('dom', 'hof', QUICK ? 200 : 300, { passive: true });
  check('dom/hof (nur Bots): Punkte wurden erobert', r.domOwned > 0, `owned-ticks ${r.domOwned}`);
  check('dom/hof (nur Bots): Teampunkte steigen', r.maxScore > 0, `${r.maxScore}`);
}
{
  const r = await runMode('gun', 'ruine', secs);
  check('gun/ruine: Stufen steigen mit Abschuessen', r.gunMax >= 1, `max ${r.gunMax}`);
  check('gun/ruine: gun-Ereignisse kommen', (r.ev.gun || 0) > 0);
  check('gun/ruine: Meta enthaelt gun-Stufen', r.sims[0].meta && r.sims[0].meta.gun && r.sims[0].meta.gun.n === GUN_LADDER.length);
}

// ------------------------------------------------------------------ 3. Einzelfaelle
console.log('Einzelfaelle:');

// --- Ausruestung (lo) und Waffe in der Hand
{
  const room = makeRoom('tdm', 'hof', false);
  const a = new Sim(room, 'Lo', 10), b = new Sim(room, 'Gegner', 10);
  tick(room, [a, b], 2);
  a.send({ t: 'lo', p: W('saiga'), s: W('deagle'), a: 15 });
  a.sendState({ w: W('pp19') });                  // nicht in der Ausruestung
  tick(room, [], 1);
  check('lo: Waffe in der Hand passt zur Ausruestung (sonst Hauptwaffe)', a.ent.w === W('saiga'), `w=${a.ent.w}`);
  a.sendState({ w: W('deagle') });
  check('lo: Zweitwaffe erlaubt', a.ent.w === W('deagle'));
  a.sendState({ w: 2 }); check('lo: Messer immer erlaubt', a.ent.w === 2);
  a.send({ t: 'lo', p: W('g17'), s: W('ak74m'), a: 0 });   // falsche Klassen
  check('lo: falsche Klassen werden ersetzt', a.ent.lo.p === 1 && a.ent.lo.s === 0, JSON.stringify(a.ent.lo));
  a.send({ t: 'lo', p: 99, s: -4, a: 99 });
  check('lo: Unsinn wird ersetzt, Aufsaetze maskiert', a.ent.lo.p === 1 && a.ent.lo.s === 0 && a.ent.lo.a <= 15, JSON.stringify(a.ent.lo));
  a.send({ t: 'lo', p: W('sv98'), s: W('g17'), a: 2 });
  a.sendState({ w: W('sv98'), f: 32 | 1 });
  tick(room, [], 1);
  const snap = JSON.parse(JSON.stringify(a.ent));
  check('Schalldaempfer-Bit bleibt mit Aufsatz', (a.ent.fl & 32) === 32);
  a.send({ t: 'lo', p: W('sv98'), s: W('g17'), a: 1 });
  a.sendState({ f: 32 });
  check('Schalldaempfer-Bit wird ohne Aufsatz entfernt', (a.ent.fl & 32) === 0);
  // Treffer mit nicht ausgeruesteter Waffe wird abgelehnt
  const [pa, pb] = losPair(room, 6, 12);
  place(a, pa); place(b, pb);
  a.send({ t: 'lo', p: W('pp19'), s: W('g17'), a: 0 });
  a.w = W('ak74m');
  const hp0 = b.ent.hp;
  claim(a, b, { w: W('ak74m') });
  check('Treffer mit nicht ausgeruesteter Waffe wird abgelehnt', b.ent.hp === hp0, `hp ${b.ent.hp}`);
  claim(a, b, { w: W('pp19') });
  check('Treffer mit ausgeruesteter Waffe zaehlt', b.ent.hp < hp0, `hp ${b.ent.hp}`);
}

// --- Schrot und Schadensabfall
{
  const room = makeRoom('ffa', 'hof', false);
  const a = new Sim(room, 'Schuetze', 10), b = new Sim(room, 'Opfer', 10);
  tick(room, [a, b], 2);
  a.send({ t: 'lo', p: W('saiga'), s: W('g17'), a: 0 }); a.w = W('saiga');
  const [pn, pf] = losPair(room, 4, 5.5);
  place(a, pn); place(b, pf);
  claim(a, b, { w: W('saiga'), n: 3, part: 'chest' });
  const dmg3 = 100 - b.ent.hp;
  check('Schrot nah: 3 Kugeln = 3 x 15 x 0.9', Math.abs(dmg3 - 15 * 3 * WD.saiga.armorMult) < 1.5, `Schaden ${dmg3.toFixed(1)}`);
  advance(room, [a, b], 1);
  b.ent.hp = 100; b.ent.hurtT = -99;
  claim(a, b, { w: W('saiga'), n: 9, part: 'chest' });
  check('Schrot nah: 9 Kugeln toeten', !b.ent.alive, `hp ${b.ent.hp}`);
  advance(room, [a, b], 0.1);
  const kill = a.events('kill').slice(-1)[0];
  check('kill-Ereignis hat 7 Felder (Waffe, Kopf, Flags, Distanz)', kill && kill.length === 7 && kill[3] === W('saiga') && typeof kill[6] === 'number' && kill[6] > 3 && kill[6] < 6, JSON.stringify(kill));
  advance(room, [a, b], 4);   // Wiedereinstieg
  const [qn, qf] = losPair(room, 28, 40);
  place(a, qn); place(b, qf); b.ent.hp = 100;
  claim(a, b, { w: W('saiga'), n: 9, part: 'chest' });
  const far = 100 - b.ent.hp;
  check('Schrot weit weg: Kugeln und Schaden fallen stark ab', far < 20, `Schaden ${far.toFixed(1)}`);
  // Kadenz: zweite Meldung sofort danach wird abgewiesen
  const hpA = b.ent.hp;
  claim(a, b, { w: W('saiga'), n: 9, part: 'chest' });
  check('Kadenz-Pruefung: zweiter Treffer im selben Augenblick abgewiesen', b.ent.hp === hpA);
  // Gewehr: Schadensabfall mit Entfernung
  advance(room, [a, b], 6);
  b.ent.hp = 100;
  a.send({ t: 'lo', p: W('pp19'), s: W('g17'), a: 0 }); a.w = W('pp19');
  const [rn, rf] = losPair(room, 5, 9);
  place(a, rn); place(b, rf);
  claim(a, b, { w: W('pp19'), part: 'body' });
  const dNear = 100 - b.ent.hp;
  advance(room, [a, b], 0.5);
  b.ent.hp = 100;
  const [sn, sf] = losPair(room, 40, 52);
  place(a, sn); place(b, sf);
  claim(a, b, { w: W('pp19'), part: 'body' });
  const dFar = 100 - b.ent.hp;
  check('Schadensabfall: PP-19 auf 5-9 m = 30, ab 38 m nur noch 55 %', Math.abs(dNear - 30) < 0.5 && Math.abs(dFar - 16.5) < 1, `${dNear.toFixed(1)} -> ${dFar.toFixed(1)}`);
}

// --- Schalldaempfer, Hoerweite der Bots, Schuss-Ereignis
{
  const room = makeRoom('tdm', 'hof', true);
  const a = new Sim(room, 'Leise', 10);
  tick(room, [a], 3);
  a.send({ t: 'lo', p: W('pp19'), s: W('g17'), a: 2 });
  a.w = W('pp19');
  // einen Bot in 20 m Entfernung (ausser 12 m, innerhalb 40 m) in Position bringen
  const bot = [...room.ents.values()].find((e) => e.bot && e.team !== a.ent.team);
  const [pa, pb] = losPair(room, 18, 24);
  place(a, pa);
  bot.pos = [...pb]; bot.alive = true; bot.alertT = 0; bot.target = null; bot.lastKnown = null;
  a.sendState({ w: W('pp19'), f: 32 });
  // Schuss vom Bot weg (endet die Kugel am Bot, hoert er den Einschlag vor seinen Fuessen: das ist gewollt, siehe bots.js)
  a.send({ t: 'shot', w: W('pp19'), o: [pa[0], 1.5, pa[2]], e: [pa[0] - (pb[0] - pa[0]), 1.3, pa[2] - (pb[2] - pa[2])] });
  check('Schalldaempfer: Bot in 20 m hoert nichts', bot.alertT === 0, `alert ${bot.alertT}`);
  tick(room, [], 1);
  const sh = a.events('shot').filter((e) => e[1] === a.id).slice(-1)[0];
  check('shot-Ereignis traegt Waffe 0..9, Kugelzahl und Daempfer-Bit', sh && sh[2] === W('pp19') && sh[9] === 1 && sh[10] === 1, JSON.stringify(sh));
  advance(room, [], 0.2);
  a.sendState({ w: W('pp19'), f: 0 });
  a.send({ t: 'shot', w: W('pp19'), o: [pa[0], 1.5, pa[2]], e: [pb[0], 1.3, pb[2]] });
  check('ohne Daempfer hoert der Bot den Schuss', bot.alertT > 0);
  tick(room, [], 1);
  const sh2 = a.events('shot').filter((e) => e[1] === a.id).slice(-1)[0];
  check('ohne Daempfer: Bit 0', sh2 && sh2[10] === 0);
}

// --- Tempo-Grenze
{
  const room = makeRoom('tdm', 'hof', false);
  const a = new Sim(room, 'Schnell', 10), b = new Sim(room, 'Zweiter', 10);
  tick(room, [a, b], 2);
  place(a, [-25, 0, 0]);
  // sprintender Spieler (5.5 m/s) wird nie gebremst
  let x = a.pos[0];
  for (let i = 0; i < 80; i++) { x += 5.5 * 0.05; a.pos = [x, a.pos[1], a.pos[2]]; a.sendState(); clock += 0.05; room.tick(); }
  check('Tempo: Sprint (5.5 m/s) wird nie gebremst', a.ent.speedFlags === 0, `${a.ent.speedFlags}x`);
  // Spitze: 3 m in einem Schritt (z. B. Netzstoss) ist erlaubt
  const before = [...a.ent.pos];
  a.pos = [before[0] + 3, before[1], before[2]]; a.sendState();
  check('Tempo: kurze Spitze (3 m) erlaubt', Math.abs(a.ent.pos[0] - (before[0] + 3)) < 0.01);
  // Teleport 25 m: wird nicht uebernommen, aber auch niemand zurueckgesetzt (naehert sich schrittweise)
  const b0 = [...a.ent.pos];
  a.pos = [b0[0] + 25, b0[1], b0[2]]; clock += 0.05; a.sendState();
  const step = dist2(a.ent.pos, b0);
  check('Tempo: Teleport 25 m wird begrenzt (< 10 m)', step < 10 && a.ent.speedFlags > 0, `Schritt ${step.toFixed(1)} m`);
  let n = 0; while (dist2(a.ent.pos, a.pos) > 0.1 && n < 200) { clock += 0.05; room.tick(); a.sendState(); n++; }
  check('Tempo: Server zieht die Position danach nach (kein Zuruecksetzen)', dist2(a.ent.pos, a.pos) < 0.2 && n < 120, `${n} Schritte`);
  check('Tempo: Spieler bleibt am Leben', a.ent.alive);
}

// --- Assists, Regeneration (nicht in Team-Runden), Match-Ende (Sieg/Spiel beendet)
{
  const room = makeRoom('tdm', 'hof', false);
  const p1 = new Sim(room, 'Eins', 10), p2 = new Sim(room, 'Zwei', 10), p3 = new Sim(room, 'Drei', 10);
  tick(room, [p1, p2, p3], 2);
  check('tdm ohne Bots: Teams verteilt', p1.ent.team === 'A' && p2.ent.team === 'B' && p3.ent.team === 'A', `${p1.ent.team}${p2.ent.team}${p3.ent.team}`);
  const [pa, pb] = losPair(room, 6, 9);
  place(p1, pa); place(p3, pa.map((v, i) => (i === 0 ? v + 0.5 : v))); place(p2, pb);
  p1.send({ t: 'lo', p: 1, s: 0, a: 0 }); p3.send({ t: 'lo', p: 1, s: 0, a: 0 }); p1.w = 1; p3.w = 1;
  claim(p1, p2, { w: 1, part: 'chest' });   // ~31
  advance(room, [p1, p2, p3], 0.2);
  claim(p1, p2, { w: 1, part: 'leg' });     // ~29 (Summe >= 30)
  advance(room, [p1, p2, p3], 0.2);
  check('Schaden wirkt', p2.ent.hp < 50, `hp ${p2.ent.hp}`);
  // Regeneration: erst nach 4,5 s
  const hpHurt = p2.ent.hp;
  advance(room, [p1, p2, p3], 3);
  check('Regeneration: nach 3 s noch nicht', Math.abs(p2.ent.hp - hpHurt) < 0.01, `${p2.ent.hp}`);
  advance(room, [p1, p2, p3], 2.4);
  check('Regeneration: nach 5.5 s beginnt sie', p2.ent.hp > hpHurt + 1, `${p2.ent.hp.toFixed(1)}`);
  advance(room, [p1, p2, p3], 3);
  check('Regeneration: bis 100', p2.ent.hp === 100);
  const snapHp = p2.log.length >= 0 && room.ents.get(p2.id).hp;
  check('hp steht im Snapshot', snapHp === 100);
  // jetzt Assist
  p2.ent.hurtT = -99;
  claim(p1, p2, { w: 1, part: 'chest' });
  advance(room, [p1, p2, p3], 0.2);
  claim(p1, p2, { w: 1, part: 'leg' });
  advance(room, [p1, p2, p3], 0.2);
  p3.send({ t: 'lo', p: 1, s: 0, a: 0 });
  claim(p3, p2, { w: 1, part: 'head' });
  advance(room, [p1, p2, p3], 0.2);
  check('Kopfschuss toetet', !p2.ent.alive);
  check('Schuetze: XP kill + head + first', p3.xp('kill').length === 1 && p3.xp('head').length === 1 && p3.xp('first').length === 1 && p3.xp('kill')[0][2] === 100 && p3.xp('head')[0][2] === 50 && p3.xp('first')[0][2] === 100, JSON.stringify(p3.xp()));
  check('Assist-XP (50) fuer den Mitschuetzen', p1.xp('assist').length === 1 && p1.xp('assist')[0][2] === 50 && p1.ent.assists === 1, JSON.stringify(p1.xp()));
  check('Assist: nicht fuer den Schuetzen selbst', p3.xp('assist').length === 0);
  const ke = p3.events('kill').slice(-1)[0];
  check('kill-Flags: erster Abschuss (1)', (ke[5] & 1) === 1, JSON.stringify(ke));
  // Rache: Opfer erschiesst den Schuetzen
  advance(room, [p1, p2, p3], 5);
  const [qa, qb] = losPair(room, 6, 9);
  place(p3, qa); place(p2, qb); p2.send({ t: 'lo', p: 1, s: 0, a: 0 }); p2.w = 1;
  advance(room, [p1, p2, p3], 0.1);
  claim(p2, p3, { w: 1, part: 'head' });
  advance(room, [p1, p2, p3], 5);
  place(p3, qa); place(p2, qb);
  advance(room, [p1, p2, p3], 0.1);
  claim(p3, p2, { w: 1, part: 'head' });
  advance(room, [p1, p2, p3], 0.2);
  check('Rache-XP (50)', p3.xp('revenge').length === 1 || p3.events('kill').slice(-1)[0][5] & 2, JSON.stringify(p3.events('kill').slice(-2)));
  // Sieg + Spiel beendet
  room.score.A = room.mode.killLimit - 1;
  advance(room, [p1, p2, p3], 5);
  place(p1, qa); place(p2, qb); advance(room, [p1, p2, p3], 0.1);
  claim(p1, p2, { w: 1, part: 'head' });
  advance(room, [p1, p2, p3], 0.2);
  check('Spielende: Phase end', room.phase === 'end', room.phase);
  check('Sieg +500 und Spiel beendet +250 fuer Team A', p1.xp('win').length === 1 && p1.xp('win')[0][2] === 500 && p1.xp('match')[0][2] === 250 && p3.xp('win').length === 1, JSON.stringify(p1.xp()));
  check('Verlierer bekommt nur Spiel beendet', p2.xp('win').length === 0 && p2.xp('match').length === 1);
}

// --- Serien: uav, supply, strike (mit Missbrauchspruefung)
{
  const room = makeRoom('tdm', 'hof', false);
  const a = new Sim(room, 'Serie', 10), v = new Sim(room, 'Opfer', 10);
  tick(room, [a, v], 2);
  const sendS = (o) => { a.send(o); advance(room, [a, v], 0.1); };
  a.send({ t: 'lo', p: 1, s: 0, a: 0 }); a.w = 1;
  sendS({ t: 'streak', k: 'uav' });
  check('Serie nicht ohne Abschuesse', a.events('streak').length === 0);
  const killOne = () => {
    for (let tries = 0; tries < 6; tries++) {
      const k0 = a.ent.killsLife;
      const [pa, pb] = losPair(room, 6, 10);
      place(a, pa); place(v, pb);
      advance(room, [a, v], 0.1);
      claim(a, v, { w: 1, part: 'head' });
      advance(room, [a, v], 4.3);
      if (!v.ent.alive) advance(room, [a, v], 1);
      if (a.ent.killsLife > k0) return;
    }
  };
  for (let i = 0; i < 3; i++) killOne();
  check('3 Abschuesse = streakup uav', a.events('streakup').some((e) => e[2] === 'uav') && a.ent.killsLife === 3, JSON.stringify(a.events('streakup')));
  sendS({ t: 'streak', k: 'uav' });
  const uav = a.events('streak').filter((e) => e[2] === 'uav');
  check('uav gezuendet (15 s)', uav.length === 1 && uav[0][3] === 15, JSON.stringify(uav));
  sendS({ t: 'streak', k: 'uav' });
  check('uav nur einmal pro Leben', a.events('streak').filter((e) => e[2] === 'uav').length === 1);
  sendS({ t: 'streak', k: 'supply' });
  check('supply nicht vor 5 Abschuessen', a.events('supply').length === 0);
  for (let i = 0; i < 2; i++) killOne();
  check('5 Abschuesse = streakup supply', a.events('streakup').some((e) => e[2] === 'supply'));
  place(a, a.ent.pos);
  a.ent.hp = 40; a.ent.hurtT = room.time;
  sendS({ t: 'streak', k: 'supply' });
  const sup = a.events('supply');
  check('Kiste liegt an der Position des Spielers', sup.length === 1 && Math.abs(sup[0][1] - a.ent.pos[0]) < 0.02 && Math.abs(sup[0][3] - a.ent.pos[2]) < 0.02, JSON.stringify(sup));
  advance(room, [a, v], 0.2);
  check('Kiste: wer herangeht bekommt hp 100 und ein Ereignis', a.ent.hp === 100 && a.events('supplygot').length === 1, `hp ${a.ent.hp}`);
  advance(room, [a, v], 1);
  check('Kiste: nur einmal je Spieler', a.events('supplygot').length === 1);
  sendS({ t: 'streak', k: 'supply' });
  check('supply nur einmal pro Leben', a.events('supply').length === 1);
  for (let i = 0; i < 2; i++) killOne();
  check('7 Abschuesse = streakup strike', a.events('streakup').some((e) => e[2] === 'strike'), `killsLife ${a.ent.killsLife}`);
  // Ziel in einem Gebaeude: abgelehnt, bleibt aber verfuegbar
  const inside = room.g.nodes.find((n) => room.M.isIndoor(n.p[0], n.p[1] + 1, n.p[2]) && dist2(n.p, a.ent.pos) < 50 && n.p[1] < 0.5);
  sendS({ t: 'streak', k: 'strike', p: [inside.p[0], inside.p[1], inside.p[2]] });
  check('strike im Gebaeude abgelehnt', a.events('streak').filter((e) => e[2] === 'strike').length === 0 && !a.ent.streakUsed.strike);
  // zu weit weg: abgelehnt
  const sky = room.g.nodes.filter((n) => n.p[1] < 0.5 && room._openSky(n.p[0], n.p[1], n.p[2]));
  const farN = sky.find((n) => dist2(n.p, a.ent.pos) > 66);
  if (farN) { sendS({ t: 'streak', k: 'strike', p: [...farN.p] }); check('strike weiter als 60 m abgelehnt', a.events('streak').filter((e) => e[2] === 'strike').length === 0); }
  const near = sky.filter((n) => dist2(n.p, a.ent.pos) > 10 && dist2(n.p, a.ent.pos) < 40).sort((x, y) => dist2(x.p, a.ent.pos) - dist2(y.p, a.ent.pos))[0];
  v.ent.pos = [near.p[0] + 3, 0, near.p[2]];   // Opfer mitten in den Einschlag
  sendS({ t: 'streak', k: 'strike', p: [...near.p] });
  const st = a.events('streak').filter((e) => e[2] === 'strike');
  check('strike unter freiem Himmel gezuendet (2.5 s)', st.length === 1 && st[0][3] === 2.5, JSON.stringify(st));
  advance(room, [a, v], 3.2);
  const booms = a.events('boom').filter((e) => e[1] === 0);
  check('strike: 5 Einschlaege (boom mit Besitzer 0)', booms.length === 5, `${booms.length}`);
  check('strike: Einschlaege nur unter freiem Himmel', booms.every((e) => room._openSky(e[2], e[3], e[4])));
  sendS({ t: 'streak', k: 'strike', p: [...near.p] });
  check('strike nur einmal pro Leben', a.events('streak').filter((e) => e[2] === 'strike').length === 1);
  // Tod setzt Serie zurueck
  a.ent.hp = 1;
  room._damage(v.ent, a.ent, 'body', 50, 'ak74m', v.ent.pos);
  advance(room, [a, v], 4.5);
  check('nach dem Tod ist die Serie weg', a.ent.killsLife === 0 && !a.ent.streakEarned.uav);
}

// --- Serie beenden, Doppel, Mehrfach
{
  const room = makeRoom('ffa', 'hof', false);
  const a = new Sim(room, 'Doppel', 10), v1 = new Sim(room, 'V1', 10), v2 = new Sim(room, 'V2', 10), v3 = new Sim(room, 'V3', 10);
  const all = [a, v1, v2, v3];
  tick(room, all, 2);
  a.send({ t: 'lo', p: 1, s: 0, a: 0 }); a.w = 1;
  const [pa, pb] = losPair(room, 6, 9);
  place(a, pa);
  for (const v of [v1, v2, v3]) place(v, pb);
  advance(room, all, 0.1);
  claim(a, v1, { w: 1, part: 'head' });
  advance(room, all, 0.5);
  claim(a, v2, { w: 1, part: 'head' });
  advance(room, all, 0.5);
  claim(a, v3, { w: 1, part: 'head' });
  advance(room, all, 0.2);
  check('Doppel (+75) beim zweiten schnellen Abschuss', a.xp('double').length === 1 && a.xp('double')[0][2] === 75, JSON.stringify(a.xp()));
  check('Mehrfach (+150) ab dem dritten', a.xp('multi').length === 1 && a.xp('multi')[0][2] === 150);
  const flags = a.events('kill').map((e) => e[5]);
  check('kill-Flags: Doppel 4, Mehrfach 8', (flags[1] & 4) === 4 && (flags[2] & 8) === 8, JSON.stringify(flags));
  // Opfer mit Serie >= 3 erwischen: 'Serie beendet'
  advance(room, all, 4);
  const [qa, qb] = losPair(room, 6, 9);
  place(a, qa); place(v1, qb);
  v1.ent.killsLife = 4;
  advance(room, all, 0.1);
  claim(a, v1, { w: 1, part: 'head' });
  advance(room, all, 0.2);
  check('Serie beendet (+50), Flag 64', a.xp('stop').length === 1 && (a.events('kill').slice(-1)[0][5] & 64) === 64);
  // Weitschuss: ab 35 m
  advance(room, all, 4);
  const [wa, wb] = losPair(room, 38, 50);
  place(a, wa); place(v2, wb);
  advance(room, all, 0.1);
  claim(a, v2, { w: 1, part: 'head' });
  advance(room, all, 0.2);
  check('Weitschuss (+25, Flag 16) ab 35 m', a.xp('long').length >= 1 && a.xp('long')[0][2] === 25 && (a.events('kill').slice(-1)[0][5] & 16) === 16, JSON.stringify(a.events('kill').slice(-1)));
}

// --- Team-Runden: Ziel sichern
{
  const room = makeRoom('rounds', 'hof', false);
  const a = new Sim(room, 'Angreifer', 10), v = new Sim(room, 'Verteidiger', 10);
  tick(room, [a, v], 2);
  check('rounds ohne Bots: Runde startet mit beiden Teams', room.phase === 'prep' || room.phase === 'live', room.phase);
  advance(room, [a, v], 7);
  check('rounds: live', room.phase === 'live');
  const obj = room.M.OBJECTIVES[0];
  const c = room._objCenter(obj);
  place(a, [c[0], Math.max(0, obj.min[1] + 0.05), c[2]]);
  a.f = 16;
  // vorher regeneriert nichts
  a.ent.hp = 50; a.ent.hurtT = -99;
  advance(room, [a, v], 2);
  check('rounds: keine Regeneration', a.ent.hp === 50, `hp ${a.ent.hp}`);
  advance(room, [a, v], 5);
  check('rounds: Ziel gesichert beendet die Runde', room.phase === 'post' && room.roundWinner === 'A', `${room.phase} ${room.roundWinner}`);
  check('rounds: XP gesichert (+200)', a.xp('secure').length === 1 && a.xp('secure')[0][2] === 200, JSON.stringify(a.xp()));
}

// --- Verteidigen (Runden) und Zeit abgelaufen
{
  const room = makeRoom('rounds', 'hof', false);
  const a = new Sim(room, 'Angreifer', 10), v = new Sim(room, 'Verteidiger', 10);
  tick(room, [a, v], 2);
  advance(room, [a, v], 7);
  const obj = room.M.OBJECTIVES[0], c = room._objCenter(obj);
  const [pa] = losPair(room, 5, 8);
  place(v, [c[0], Math.max(0, obj.min[1] + 0.05), c[2]]);
  // Angreifer in Sichtweite zum Ziel: einfacher ueber Server-Hilfe, Abschuss im Zielbereich
  const near = room.g.nodes.find((n) => dist2(n.p, v.ent.pos) > 4 && dist2(n.p, v.ent.pos) < 7 && room.M.bulletClear([n.p[0], 1.5, n.p[2]], [v.ent.pos[0], 1.2, v.ent.pos[2]]) && n.p[1] < 0.5);
  place(a, near.p);
  advance(room, [a, v], 0.2);
  v.w = 1; v.send({ t: 'lo', p: 1, s: 0, a: 0 });
  // der Verteidiger (Team B) schiesst den Angreifer im Bereich des Ziels: das ist die Verteidigung
  place(a, [c[0] + 1, Math.max(0, obj.min[1] + 0.05), c[2] + 1]);
  place(v, near.p);
  advance(room, [a, v], 0.1);
  claim(v, a, { w: 1, part: 'head' });
  advance(room, [a, v], 0.2);
  check('Verteidiger-XP (+50) fuer Abschuss im Zielbereich', v.xp('defend').length === 1 && v.xp('defend')[0][2] === 50, JSON.stringify(v.xp()));
}

// --- Eroberung: Punkt erobern, halten, Punkte zaehlen
{
  const room = makeRoom('dom', 'hof', false);
  const a = new Sim(room, 'Erobern', 10), b = new Sim(room, 'Gegner', 10);
  tick(room, [a, b], 2);
  check('dom: Phase live', room.phase === 'live');
  const q = room.domS[1];
  const farN = room.g.nodes.find((n) => n.p[1] < 0.5 && dist2(n.p, q.p) > 25 && room.M.bulletClear([n.p[0], 1, n.p[2]], [n.p[0] + 1, 1, n.p[2]]));
  place(b, farN.p);
  place(a, q.p);
  advance(room, [a, b], 3);
  check('dom: Fortschritt waechst (c = Team, f > 0)', q.c === a.ent.team && q.f > 0.2 && q.o === null, JSON.stringify({ c: q.c, f: q.f, o: q.o }));
  advance(room, [a, b], 6);
  check('dom: Punkt erobert', q.o === a.ent.team, JSON.stringify(q));
  check('dom: Ereignis cap und XP capture (+150)', a.events('cap').length === 1 && a.xp('capture').length === 1 && a.xp('capture')[0][2] === 150, JSON.stringify(a.events('cap')));
  const s0 = room.score[a.ent.team];
  advance(room, [a, b], 6);
  check('dom: gehaltener Punkt zaehlt (alle 1.5 s ein Punkt)', room.score[a.ent.team] - s0 >= 3 && room.score[a.ent.team] - s0 <= 5, `${room.score[a.ent.team] - s0}`);
  // Gegner kommt dazu: umkaempft, nichts bewegt sich
  place(b, [q.p[0] + 1, q.p[1], q.p[2]]);
  advance(room, [a, b], 3);
  check('dom: umkaempft = keine Aenderung', q.o === a.ent.team && q.f === 0);
  // Gegner erobert allein, wenn der Verteidiger weg ist
  place(a, farN.p);
  advance(room, [a, b], 9);
  check('dom: Gegner erobert den Punkt', q.o === b.ent.team, JSON.stringify(q));
  // Meta
  const m = a.meta;
  check('dom: Meta-Feld dom {id,o,f,c,p}', m.dom && m.dom.length === 3 && m.dom[1].id === 'B');
  // Ende bei 150
  room.score[a.ent.team] = 148;
  place(a, q.p); place(b, farN.p);
  let endSeen = false;
  for (let i = 0; i < 600 && !endSeen; i++) { advance(room, [a, b], 0.05); if (room.phase === 'end') endSeen = true; }
  check('dom: erstes Team mit 150 gewinnt', endSeen && Math.max(room.score.A, room.score.B) >= 150, `${room.phase} ${JSON.stringify(room.score)}`);
}

// --- Waffenspiel
{
  const room = makeRoom('gun', 'hof', false);
  const a = new Sim(room, 'Stufe', 10), v = new Sim(room, 'Opfer', 10);
  tick(room, [a, v], 2);
  check('gun: nach spawn folgt gun-Ereignis mit Stufe 0', a.events('gun').length >= 1 && a.events('gun')[0][2] === W(GUN_LADDER[0]) && a.events('gun')[0][3] === 0, JSON.stringify(a.events('gun')));
  const wrongHeld = W('ak74m');
  a.sendState({ w: wrongHeld });
  check('gun: nur die Stufenwaffe in der Hand', a.ent.w === W(GUN_LADDER[0]));
  const [pa, pb] = losPair(room, 6, 9);
  place(a, pa); place(v, pb);
  advance(room, [a, v], 0.1);
  claim(a, v, { w: W('g17'), part: 'head' });   // g17 head 34*5 = 170
  advance(room, [a, v], 0.2);
  check('gun: Abschuss = naechste Waffe + gun-Ereignis + XP gunup', a.ent.gunLvl === 1 && a.events('gun').slice(-1)[0][2] === W(GUN_LADDER[1]) && a.xp('gunup').length === 1, JSON.stringify(a.events('gun')));
  // Waffe der falschen Stufe wird abgelehnt
  advance(room, [a, v], 4);
  place(a, pa); place(v, pb); advance(room, [a, v], 0.1);
  const hp0 = v.ent.hp;
  claim(a, v, { w: W('g17'), part: 'head' });
  check('gun: alte Stufenwaffe zaehlt nicht mehr', v.ent.hp === hp0);
  // Messer-Stufe: Abschuss gewinnt
  a.ent.gunLvl = GUN_LADDER.length - 1; a._ev(['gun', a.id, 2, a.ent.gunLvl]);
  v.ent.gunLvl = 3;
  place(a, pa); place(v, pb);
  const [kp, kv] = [pa, [pa[0] + 1, pa[1], pa[2]]];
  place(v, kv); advance(room, [a, v], 0.1);
  claim(a, v, { w: 2, part: 'chest', heavy: true });
  advance(room, [a, v], 0.2);
  check('gun: Abschuss mit dem Messer auf der letzten Stufe gewinnt', room.phase === 'end' && a.events('match').length === 1 && a.events('match')[0][1] === a.id, room.phase);
  check('gun: Sieg-XP', a.xp('win').length === 1);
}

// --- Messer-Abschuss in Waffenspiel setzt Opfer zurueck
{
  const room = makeRoom('gun', 'ruine', false);
  const a = new Sim(room, 'Messer', 10), v = new Sim(room, 'Opfer', 10);
  tick(room, [a, v], 2);
  const [pa, pb] = losPair(room, 1, 1.8).length ? [room.g.nodes[0].p, room.g.nodes[0].p] : [null, null];
  const base = room.g.nodes.find((n) => n.p[1] < 0.5);
  place(a, base.p); place(v, [base.p[0] + 1, base.p[1], base.p[2]]);
  v.ent.gunLvl = 4; advance(room, [a, v], 0.1);
  claim(a, v, { w: 2, part: 'chest', heavy: true });
  advance(room, [a, v], 0.2);
  check('gun: Messer-Abschuss wirft das Opfer eine Stufe zurueck', v.ent.gunLvl === 3 && a.ent.gunLvl === 1, `${v.ent.gunLvl}/${a.ent.gunLvl}`);
}

// --- Private Raeume (ohne Bots) mit allen neuen Modi und beiden Karten
{
  for (const mode of ['dom', 'gun', 'rounds', 'tdm', 'ffa']) for (const map of ['ruine', 'hof', 'bahnhof']) {
    const room = makeRoom(mode, map, false);
    const a = new Sim(room, 'A', 10), b = new Sim(room, 'B', 10);
    autopilot(a, room); autopilot(b, room);
    let ex = 0;
    for (let i = 0; i < 400; i++) { try { tick(room, [a, b]); } catch (err) { ex++; if (ex < 2) console.log(err.stack); } }
    check(`privat ${mode}/${map} ohne Bots laeuft`, ex === 0 && room.humanCount() === 2 && room.ents.size === 2);
  }
}

// --- Spielerfarben
{
  const room = makeRoom('tdm', 'hof', true);
  const a = new Sim(room, 'F1', 10);
  tick(room, [a], 2);
  const cols = [...room.ents.values()].map((e) => e.col);
  check('Farben: im Raum eindeutig (8 Spieler, 12 Farben)', new Set(cols).size === cols.length, JSON.stringify(cols));
}

// --- Ausfallsicherheit: Unsinn vom Client
{
  const room = makeRoom('tdm', 'hof', true);
  const a = new Sim(room, 'Unsinn', 10);
  tick(room, [a], 2);
  let ex = 0;
  const junk = [null, 5, 'x', [], { t: 'st' }, { t: 'st', sp: a.sp, p: [NaN, 1, 2] }, { t: 'st', sp: a.sp, p: ['a', 'b', 'c'] }, { t: 'hit', v: 'x' }, { t: 'hit', v: 1, o: [1], p: [1] },
    { t: 'lo' }, { t: 'lo', p: 'x' }, { t: 'streak' }, { t: 'streak', k: 'strike' }, { t: 'streak', k: 'strike', p: ['a'] }, { t: 'shot', w: 99 }, { t: 'shot', w: 1, o: [0, 0, 0], e: [1, 'x', 2] },
    { t: 'nade', p: [0, 0, 0], v: [1, 1, 1], fu: 'x' }, { t: 'hello', name: 5 }, { t: 'team', team: 'C' }, { t: 'fall', d: 'x' }];
  for (const j of junk) { try { room.message(a.conn, typeof j === 'string' ? j : JSON.stringify(j)); } catch (err) { ex++; console.log(err.stack); } }
  try { room.message(a.conn, '{kaputt'); room.message(a.conn, 'x'.repeat(5000)); } catch (err) { ex++; }
  tick(room, [a], 5);
  check('Unsinn vom Client wirft keine Ausnahme', ex === 0 && room.ents.get(a.id).pos.every(Number.isFinite));
}

// ------------------------------------------------------------------ Ergebnis
const failed = results.filter((r) => !r.ok);
const secsAll = ((Date.now() - T0) / 1000).toFixed(1);
console.log('');
console.log(`${results.length - failed.length} von ${results.length} Pruefungen gruen, Laufzeit ${secsAll} s (SEED=${SEED})`);
if (failed.length) { console.log('NICHT BESTANDEN:'); for (const f of failed) console.log(' -', f.name, f.info); process.exit(1); }
console.log('ALLES GRUEN');
if (+secsAll > 60) { console.log('Achtung: laenger als 60 s'); process.exit(1); }
