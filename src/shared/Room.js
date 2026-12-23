// Ein Spielraum ("Server 1" usw.): Spieler, Bots, Modi, Treffer-Pruefung, Runden.
// Laeuft unveraendert im Cloudflare Durable Object und im Browser (Offline-Training).
// Keine three.js-Abhaengigkeit. Zeiten in Sekunden, Positionen = Fusspunkt in Weltmetern.
// Netzprotokoll 4: siehe docs/UPDATE_6.md
import WD from '../data/weapons.json';
import { getMap } from './maps/index.js';
import { droneMessage, droneTick, droneShot, droneSnap } from './drones.js';
import { makeWorld, inBox } from './collide.js';
import MOEBEL from './maps/moebel.json';
import { gearMessage, gearTick, gearSpawn, gearJoin, gearReset, gearBlocks, gearExplode, smokeBlocks, fragAllowed } from './gear.js';
import { Bots, configureBots, initBotEnt, botLevelOf } from './bots.js';
import { sanitizeOutfit, encodeOutfit, botOutfit, isDefaultCode, FINISHES } from './cosmetics.js';

export const PROTOCOL = 5;
export const SERVERS = [
  { id: 'server-1', name: 'Server 1', mode: 'rounds', map: 'ruine' },
  { id: 'server-2', name: 'Server 2', mode: 'rounds', map: 'hof' },
  { id: 'server-3', name: 'Server 3', mode: 'tdm', map: 'hof' },
  { id: 'server-4', name: 'Server 4', mode: 'ffa', map: 'ruine' },
  // nur echte Spieler, keine Bots (z. B. 1 gegen 1 mit Freunden)
  { id: 'server-5', name: 'Server 5', mode: 'tdm', map: 'hof', bots: false },
  { id: 'server-6', name: 'Server 6', mode: 'ffa', map: 'ruine', bots: false },
  { id: 'server-7', name: 'Server 7', mode: 'rounds', map: 'hof', bots: false },
  { id: 'server-8', name: 'Server 8', mode: 'ffa', map: 'hof', bots: false },
  // neue Modi (mit Bots)
  { id: 'server-9', name: 'Server 9', mode: 'dom', map: 'hof' },
  { id: 'server-10', name: 'Server 10', mode: 'gun', map: 'ruine' },
  // Gueterbahnhof (groesste Karte): mit Bots, dazu zwei Server ohne Bots fuer 1 gegen 1 bis 3 gegen 3
  { id: 'server-11', name: 'Server 11', mode: 'tdm', map: 'bahnhof' },
  { id: 'server-12', name: 'Server 12', mode: 'rounds', map: 'bahnhof', bots: false },
  { id: 'server-13', name: 'Server 13', mode: 'tdm', map: 'bahnhof', bots: false },
];
// Reihenfolge = Nummer im Netz. Neue Waffen nur hinten anhaengen.
export const WEAPON_IDS = ['g17', 'ak74m', 'knife', 'm67', 'pp19', 'saiga', 'ar15', 'rpk16', 'deagle', 'sv98'];
// Waffenspiel: Stufenfolge (Messer am Ende gewinnt)
export const GUN_LADDER = ['g17', 'deagle', 'pp19', 'saiga', 'ak74m', 'ar15', 'rpk16', 'sv98', 'knife'];
configureBots({ WEAPON_IDS, GUN_LADDER, falloffMul });
export const MODES = {
  rounds: { name: 'Team-Runden', short: 'TEAM-RUNDEN', teams: true, fill: 8, max: 10, roundTime: 150, prep: 6, post: 6, win: 7, swap: 6 },
  tdm: { name: 'Team-Deathmatch', short: 'TEAM-DEATHMATCH', teams: true, fill: 8, max: 12, respawn: 4, killLimit: 50, timeLimit: 600 },
  ffa: { name: 'Jeder gegen jeden', short: 'JEDER GEGEN JEDEN', teams: false, fill: 6, max: 12, respawn: 3, killLimit: 25, timeLimit: 600 },
  dom: { name: 'Eroberung', short: 'EROBERUNG', teams: true, fill: 8, max: 12, respawn: 4, scoreLimit: 150, timeLimit: 600, domTick: 1.5, domRadius: 5, domTime: 5 },
  gun: { name: 'Waffenspiel', short: 'WAFFENSPIEL', teams: false, fill: 6, max: 12, respawn: 3, timeLimit: 600, ladder: GUN_LADDER },
};
export const TEAM_NAME = { A: 'SEK', B: 'BANDE' };
// 12 klar unterscheidbare Spielerfarben (gut lesbar auf dunklem Bild). Index = `farbe` im Meta.
export const PLAYER_COLORS = [
  '#ff4d4d', // 0 Rot
  '#ff9f1a', // 1 Orange
  '#ffe14d', // 2 Gelb
  '#b6f23a', // 3 Limette
  '#2ee66b', // 4 Gruen
  '#22d3c5', // 5 Tuerkis
  '#3fc1ff', // 6 Himmelblau
  '#5b7cff', // 7 Blau
  '#a678ff', // 8 Violett
  '#ff5ccf', // 9 Pink
  '#f4f4f4', // 10 Weiss
  '#d2b48c', // 11 Sand
];
// XP-Menge je Schluessel (Bauplan). Bots bekommen Punkte, aber keine xp-Ereignisse.
export const XP = { kill: 100, head: 50, assist: 50, long: 25, first: 100, revenge: 50, double: 75, multi: 150, stop: 50, capture: 150, defend: 50, secure: 200, win: 500, match: 250, gunup: 25 };
const BOT_NAMES = ['Becker', 'Wolf', 'Krause', 'Hartmann', 'Lange', 'Vogel', 'Brandt', 'Kaiser', 'Fuchs', 'Engel', 'Roth', 'Jung', 'Hahn', 'Keller'];

const EYE = [1.67, 0.95, 0.36], CHEST = [1.3, 0.78, 0.28];
const TICK = 0.05;
const MOVE_MAX = 11, MOVE_BURST = 8;         // Tempo-Grenze der Spieler (m/s im Mittel, m Reserve). Legal: Rutschen bis 9,2, Rutsch-Sprung bis 9,6 m/s
const ASSIST_DMG = 30, ASSIST_T = 8;          // Assist: mind. 30 Schaden in den letzten 8 s
const REGEN_WAIT = 4.5, REGEN_RATE = 35;      // Lebensregeneration (nicht in Team-Runden)
const STREAK_AT = { uav: 3, supply: 5, strike: 7 };
const STREAK_DUR = { uav: 15, supply: 0, strike: 2.5 };
const r2 = (v) => Math.round(v * 100) / 100;
const r3 = (v) => Math.round(v * 1000) / 1000;
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const dist2 = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const yawTo = (from, to) => Math.atan2(-(to[0] - from[0]), -(to[2] - from[2]));
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const rnd = (a, b) => a + Math.random() * (b - a);
const rndInt = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const wnum = (id) => WEAPON_IDS.indexOf(id);
const PRIMARY_CLS = ['ar', 'smg', 'shotgun', 'lmg', 'sniper'];

// Schaden-Faktor nach Entfernung: falloff = [ab m, bis m, Rest-Faktor]
function falloffMul(wid, D) {
  const f = WD[wid] && WD[wid].falloff;
  if (!f) return 1;
  if (D <= f[0]) return 1;
  if (D >= f[1]) return f[2];
  return 1 - (1 - f[2]) * ((D - f[0]) / (f[1] - f[0]));
}

// ------------------------------------------------------------------ Wegenetz (einmal je Prozess)
function floorNear(FLOORS, x, z, y) {
  for (const b of FLOORS) if (x >= b.min[0] - 0.05 && x <= b.max[0] + 0.05 && z >= b.min[2] - 0.05 && z <= b.max[2] + 0.05 && Math.abs(b.max[1] - y) < 0.45) return true;
  return false;
}
const GRAPHS = new Map();
// Geht die Strecke a-b (Bodenpunkte, koerperbreit) durch das Moebelstueck k = {min, max}?
const throughBox = (k, a, b) => {
  const y = Math.min(a[1], b[1]);
  if (Math.max(a[1], b[1]) + 1.7 < k.min[1] || y + 0.3 > k.max[1]) return false;
  let t0 = 0, t1 = 1;
  for (const c of [0, 2]) {
    const lo = k.min[c] - 0.3, hi = k.max[c] + 0.3, d = b[c] - a[c];
    if (Math.abs(d) < 1e-9) { if (a[c] < lo || a[c] > hi) return false; continue; }
    let n = (lo - a[c]) / d, f = (hi - a[c]) / d; if (n > f) [n, f] = [f, n];
    if (n > t0) t0 = n; if (f < t1) t1 = f;
    if (t0 > t1) return false;
  }
  return true;
};
export function graph(M) {
  if (GRAPHS.has(M.ID)) return GRAPHS.get(M.ID);
  const { WAYPOINTS, LINKS, W, Z } = M;
  const { walkClear } = makeWorld(M);
  const FLOORS = M.BOX_LIST.filter((b) => b.kind === 'floor' && b.col);
  const nodes = WAYPOINTS.map(([px, py, y = 0]) => ({ p: [W(px), y, Z(py)], e: [] }));
  // liegt zwischen a und b durchgehend Boden?
  const floorLine = (a, b) => {
    const n = Math.ceil(dist2(a, b));
    for (let i = 1; i < n; i++) {
      const k = i / n;
      if (!floorNear(FLOORS, a[0] + (b[0] - a[0]) * k, a[2] + (b[2] - a[2]) * k, a[1])) return false;
    }
    return true;
  };
  // koerperbreit frei begehbar (zwei Hoehen, drei seitliche Versaetze)
  const lineWalk = (pa, pb) => {
    const dx = pb[2] - pa[2], dz = -(pb[0] - pa[0]);
    const l = Math.hypot(dx, dz) || 1;
    for (const h of [0.45, 1.3]) for (const off of [0, 0.3, -0.3]) {
      const ox = (dx / l) * off, oz = (dz / l) * off;
      if (!walkClear([pa[0] + ox, pa[1] + h, pa[2] + oz], [pb[0] + ox, pb[1] + h, pb[2] + oz])) return false;
    }
    return true;
  };
  // feste Moebel (gebacken aus dem Spiel, siehe tools/make_moebel.mjs), in cm
  const box = (MOEBEL[M.ID] || []).map((b) => ({ min: [b[0] / 100, b[4] / 100, b[1] / 100], max: [b[2] / 100, b[5] / 100, b[3] / 100] })), cut = [];
  const clear = (a, b) => lineWalk(a.p, b.p) && floorLine(a.p, b.p);
  const link = (i, j) => { const c = dist(nodes[i].p, nodes[j].p); if (!nodes[i].e.some((x) => x.to === j)) nodes[i].e.push({ to: j, c }); };
  for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) {
    const a = nodes[i], b = nodes[j];
    if (Math.abs(a.p[1] - b.p[1]) > 0.3 || dist2(a.p, b.p) > 12) continue;
    if (!clear(a, b)) continue;
    if (box.some((k) => throughBox(k, a.p, b.p))) { cut.push([dist(a.p, b.p), i, j]); continue; }       // Moebel im Weg: aussen herum
    link(i, j); link(j, i);
  }
  const find = (px, py, y) => {
    const p = [W(px), y, Z(py)];
    let best = -1, bd = 1.5;
    nodes.forEach((n, i) => { const d = dist2(n.p, p); if (Math.abs(n.p[1] - y) < 0.6 && d < bd) { bd = d; best = i; } });
    if (best >= 0) return best;
    nodes.push({ p, e: [] });
    return nodes.length - 1;
  };
  for (const L of LINKS) {
    const ids = L.path.map(([px, py, y]) => find(px, py, y));
    for (let k = 0; k < ids.length - 1; k++) { link(ids[k], ids[k + 1]); if (!L.oneway) link(ids[k + 1], ids[k]); }
  }
  // Wo ein Moebelstueck den einzigen Weg versperrt, bleibt die kuerzeste Strecke offen (das Netz darf nicht zerfallen)
  const root = nodes.map((_, i) => i), top = (i) => { while (root[i] !== i) i = root[i] = root[root[i]]; return i; };
  nodes.forEach((n, i) => n.e.forEach((x) => { if (nodes[x.to].e.some((r) => r.to === i)) root[top(i)] = top(x.to); }));     // Einbahn-Strecken (Hinunterspringen) zaehlen nicht
  let reopened = 0;
  for (const [, i, j] of cut.sort((a, b) => a[0] - b[0])) if (top(i) !== top(j)) { link(i, j); link(j, i); root[top(i)] = top(j); reopened++; }
  // Moebel, um die Bots wirklich herumlaufen koennen: keine Strecke und kein Startplatz darin
  const spots = Object.values(M.SPAWNS).flat().map((s) => s.p);
  const solid = box.filter((k) => !nodes.some((n) => n.e.some((x) => throughBox(k, n.p, nodes[x.to].p))) && !spots.some((p) => throughBox(k, p, p)));
  const out = { nodes, floorLine, lineWalk, solid, info: { moebel: box.length, solid: solid.length, cut: cut.length, reopened } };
  GRAPHS.set(M.ID, out);
  return out;
}

// ------------------------------------------------------------------ Eroberungs-Punkte (je Karte aus Wegnetz, Zielen und Spawns abgeleitet)
const DOM_CACHE = new Map();
export function domPoints(M, g = graph(M)) {
  if (DOM_CACHE.has(M.ID)) return DOM_CACHE.get(M.ID);
  const nodes = g.nodes;
  // begehbare Bodenknoten mit Nachbarn, am Rand des Netzes (Sackgassen) eher nicht
  const cand = [];
  nodes.forEach((n, i) => { if (n.p[1] < 0.6 && n.e.length >= 2) cand.push(i); });
  const open = (i) => { let c = 0; for (const j of cand) if (dist2(nodes[i].p, nodes[j].p) < 6) c++; return c; };
  const centroid = (list) => [list.reduce((s, p) => s + p[0], 0) / list.length, 0, list.reduce((s, p) => s + p[2], 0) / list.length];
  const sa = centroid(M.SPAWNS.A.map((s) => s.p)), sb = centroid(M.SPAWNS.B.map((s) => s.p));
  const ax = [sb[0] - sa[0], sb[2] - sa[2]];
  const axl = Math.hypot(ax[0], ax[1]) || 1;
  const ux = [ax[0] / axl, ax[1] / axl], lat = [-ux[1], ux[0]];
  // Zielstellen: Mitte, naeher an A, naeher an B (leicht seitlich versetzt)
  const want = [['B', 0.5, 0], ['A', 0.18, 0.18], ['C', 0.82, -0.18]];
  const objBoxes = M.OBJECTIVES || [];
  const chosen = [];
  for (const [id, f, sd] of want) {
    const t = [sa[0] + ax[0] * f + lat[0] * axl * sd * 0.5, 0, sa[2] + ax[1] * f + lat[1] * axl * sd * 0.5];
    let best = -1, bs = Infinity;
    for (const i of cand) {
      const p = nodes[i].p;
      if (chosen.some((c) => dist2(c.p, p) < 15)) continue;
      let s = dist2(p, t) - Math.min(open(i), 9) * 0.7;
      if (objBoxes.some((o) => inBox(p, o, 0.5))) s -= 2;
      if (s < bs) { bs = s; best = i; }
    }
    if (best < 0) best = cand[Math.floor(cand.length / 2)];
    chosen.push({ id, p: [...nodes[best].p] });
  }
  chosen.sort((a, b) => a.id.localeCompare(b.id));
  DOM_CACHE.set(M.ID, chosen);
  return chosen;
}

// ------------------------------------------------------------------ Raum
export class Room {
  constructor({ id = 'local', mode = 'rounds', map = 'ruine', bots = true, botLevel = 1, now = () => Date.now() / 1000 } = {}) {
    this.id = id;
    this.botLevel = botLevelOf(botLevel);  // 0 leicht, 1 normal, 2 schwer, 3 Profi (bots.js)
    this.withBots = bots !== false;        // false = private Runde unter Freunden, keine Bots
    this.mapId = getMap(map).ID;
    // Karte: Daten + Strahltests (bulletClear, sightClear, walkClear)
    this.M = { ...getMap(map), ...makeWorld(getMap(map)) };
    this.modeId = MODES[mode] ? mode : 'rounds';
    this.mode = MODES[this.modeId];
    this.fill = this.withBots ? this.mode.fill : 0;
    this.now = now;
    this.t0 = now();
    this.ents = new Map();
    this.conns = new Map();   // conn -> ent
    this.nextId = 1;
    this.events = [];
    this.g = graph(getMap(this.mapId));
    this.domDef = this.modeId === 'dom' ? domPoints(getMap(this.mapId), this.g) : [];
    this.metaT = 0;
    this.bots = new Bots(this);
    this.resetMatch();
  }

  get time() { return this.now() - this.t0; }
  humans() { return [...this.ents.values()].filter((e) => !e.bot); }
  humanCount() { let n = 0; for (const e of this.ents.values()) if (!e.bot) n++; return n; }
  status() { return { mode: this.modeId, map: this.mapId, players: this.humanCount(), bots: [...this.ents.values()].filter((e) => e.bot).length, max: this.mode.max, phase: this.phase, withBots: this.withBots, names: [...this.ents.values()].filter((e) => !e.bot).slice(0, 8).map((e) => e.name) }; }

  // Team-Runden ohne Bots brauchen in beiden Teams mindestens einen Spieler
  _canStart() { return !this.mode.teams || this.modeId !== 'rounds' || (this._teamCount('A') > 0 && this._teamCount('B') > 0); }
  _toWait() {
    this.phase = 'wait';
    this.phaseT = 0;
    this._msg('WARTE AUF GEGNER', 'Freies Spiel, bis in beiden Teams jemand ist');
    for (const e of this.ents.values()) if (!e.alive) this._spawn(e);
    this._sendMeta(true);
  }

  resetMatch() {
    this.score = { A: 0, B: 0 };
    this.round = 0;
    this.swapped = false;
    this.phase = 'wait';
    this.phaseT = 0;
    this.matchT = 0;
    this.secure = { A: 0, B: 0 };
    this.bots.reset();
    this._strikes = [];
    this._crates = [];
    gearReset(this);
    this._secContrib = new Set();
    this._firstKill = false;
    this._domAcc = 0;
    this.domS = this.domDef.map((d) => ({ id: d.id, p: d.p, r: this.mode.domRadius || 4, o: null, f: 0, c: null }));
    for (const e of this.ents.values()) { e.kills = 0; e.deaths = 0; e.score = 0; e.assists = 0; e.gunLvl = 0; e.killsLife = 0; }
  }

  // ---------------------------------------------------------------- Verbindungen
  join(conn, name, opts = {}) {
    const e = this._newEnt(false, String(name || 'Spieler').replace(/[<>]/g, '').slice(0, 16) || 'Spieler');
    e.conn = conn;
    e.level = Number.isFinite(+opts.lvl) ? clamp(Math.round(+opts.lvl), 1, 60) : 1;
    e.of = opts.of === undefined ? '' : encodeOutfit(sanitizeOutfit(opts.of));    // Cosmetics: nur gueltige Nummern, sonst Standard
    e.joinT = this.time;
    this.conns.set(conn, e);
    e.team = this._pickTeam();
    this._fillBots();
    conn.send(JSON.stringify({ t: 'welcome', id: e.id, room: this.id, mode: this.modeId, map: this.mapId, proto: PROTOCOL, T: r3(this.time), col: e.col }));
    if (this.modeId !== 'rounds' || this.phase === 'wait' || this.phase === 'prep') {
      if (this.phase === 'wait' && this.modeId === 'rounds' && this._canStart()) this._startRound(true);
      else this._spawn(e);
    } else {
      e.alive = false;
      this._msg(`${e.name} schaut bis zur nächsten Runde zu`);
    }
    gearJoin(this, e);
    this._sendMeta(true);
    return e;
  }

  leave(conn) {
    const e = this.conns.get(conn);
    if (!e) return;
    this.conns.delete(conn);
    this.ents.delete(e.id);
    this.events.push(['gone', e.id]);
    this._msg(`${e.name} hat den Server verlassen`);
    if (this.humanCount() === 0) { for (const b of [...this.ents.values()]) this.ents.delete(b.id); this.resetMatch(); return; }
    this._fillBots();
    this._sendMeta(true);
  }

  // Farbe: moeglichst eine, die im Raum noch niemand hat
  _pickColor() {
    const n = new Array(PLAYER_COLORS.length).fill(0);
    for (const e of this.ents.values()) if (e.col !== undefined) n[e.col]++;
    const min = Math.min(...n);
    const free = [];
    n.forEach((c, i) => { if (c === min) free.push(i); });
    return pick(free);
  }

  _newEnt(bot, name) {
    const e = {
      id: this.nextId++, name, bot, team: null, pos: [0, 0, 0], yaw: 0, pitch: 0, st: 0, lean: 0, w: 1, fl: 0,
      hp: 100, alive: false, kills: 0, deaths: 0, assists: 0, score: 0, hist: [], sp: 0, nades: 0, lastHit: {}, hitWin: {}, respawnT: 0, ping: 0,
      diedAt: -10, hurtT: -99, level: 1, joinT: this.time, col: 0, killsLife: 0, lastKiller: 0, chainN: 0, chainT: -99, gunLvl: 0,
      dmgLog: [], lo: { p: 1, s: 0, a: 0 }, loSet: false, streakEarned: {}, streakUsed: {},
      lastStT: null, moveBudget: MOVE_BURST, speedFlags: 0,
    };
    e.col = this._pickColor();
    e.of = bot ? encodeOutfit(botOutfit()) : '';      // Outfit (Cosmetics): Bots zufaellig, Spieler melden ihres selbst
    if (bot) {
      e.level = rndInt(4, 48);
      initBotEnt(e, this.botLevel);   // Bot-Felder und Hauptwaffe (bots.js)
    }
    this.ents.set(e.id, e);
    return e;
  }

  _teamCount(t) { let n = 0; for (const e of this.ents.values()) if (e.team === t) n++; return n; }
  _pickTeam() {
    if (!this.mode.teams) return null;
    const hum = this.humans();
    const ha = hum.filter((e) => e.team === 'A').length, hb = hum.filter((e) => e.team === 'B').length;
    if (ha !== hb) return ha < hb ? 'A' : 'B';
    return this._teamCount('A') <= this._teamCount('B') ? 'A' : 'B';   // gleich viele Menschen: Team mit weniger Bots/Leuten
  }

  // Teams mit Bots ausgleichen (nur tote Bots wechseln, damit niemand mitten im Gefecht verschwindet)
  _balanceBots() {
    if (!this.mode.teams) return;
    for (let i = 0; i < 12; i++) {
      const a = this._teamCount('A'), b = this._teamCount('B');
      if (Math.abs(a - b) < 2) return;
      const big = a > b ? 'A' : 'B';
      const cand = [...this.ents.values()].find((e) => e.bot && e.team === big && !e.alive);
      if (!cand) return;
      cand.team = big === 'A' ? 'B' : 'A';
    }
  }

  // Bots auffuellen bzw. Platz machen
  _fillBots() {
    const humans = this.humanCount();
    if (humans === 0) return;
    const want = Math.max(0, this.fill - humans);
    let bots = [...this.ents.values()].filter((e) => e.bot);
    while (bots.length > want) {
      // aus dem Team mit mehr Leuten einen Bot entfernen (am liebsten einen toten)
      const big = this._teamCount('A') >= this._teamCount('B') ? 'A' : 'B';
      const cand = bots.filter((b) => !this.mode.teams || b.team === big).sort((a, b) => a.alive - b.alive)[0]
        || bots.filter((b) => !this.mode.teams || b.team !== big).sort((a, b) => a.alive - b.alive)[0] || bots[0];
      this.ents.delete(cand.id);
      this.events.push(['gone', cand.id]);
      bots = bots.filter((b) => b !== cand);
    }
    while (bots.length < want) {
      const used = new Set([...this.ents.values()].map((e) => e.name));
      const nm = BOT_NAMES.find((n) => !used.has('Bot ' + n)) || 'Bot ' + this.nextId;
      const b = this._newEnt(true, nm.startsWith('Bot') ? nm : 'Bot ' + nm);
      b.team = this.mode.teams ? (this._teamCount('A') <= this._teamCount('B') ? 'A' : 'B') : null;
      b.gunLvl = this._avgGunLvl();
      bots.push(b);
      if (this.modeId !== 'rounds' || this.phase === 'prep') this._spawn(b);
    }
    this._balanceBots();
  }

  // neuer Bot im Waffenspiel steigt auf mittlerer Stufe ein (nicht ganz hinten)
  _avgGunLvl() {
    if (this.modeId !== 'gun') return 0;
    const l = [...this.ents.values()].map((e) => e.gunLvl);
    return l.length ? Math.floor(l.reduce((s, v) => s + v, 0) / l.length) : 0;
  }

  // ---------------------------------------------------------------- Ausruestung und Waffen
  _gunNum(e) { return wnum(GUN_LADDER[clamp(e.gunLvl | 0, 0, GUN_LADDER.length - 1)]); }
  // Darf dieser Spieler diese Waffennummer benutzen?
  _weaponAllowed(e, wn) {
    if (!Number.isInteger(wn) || wn < 0 || wn >= WEAPON_IDS.length) return false;
    if (wn === 2) return true;                                   // Messer immer
    if (this.modeId === 'gun') return wn === this._gunNum(e);
    if (wn === 3) return true;                                   // Granate
    if (!e.loSet) return true;                                   // aelterer Client ohne Ausruestung
    return wn === e.lo.p || wn === e.lo.s;
  }
  // Waffe in der Hand nach einer Meldung bereinigen
  _heldWeapon(e, wn) {
    if (this._weaponAllowed(e, wn)) return wn;
    return this.modeId === 'gun' ? this._gunNum(e) : e.lo.p;
  }
  _setLoadout(e, m) {
    let p = m.p | 0, s = m.s | 0;
    if (!(WEAPON_IDS[p] && PRIMARY_CLS.includes(WD[WEAPON_IDS[p]].cls))) p = 1;
    if (!(WEAPON_IDS[s] && WD[WEAPON_IDS[s]].cls === 'pistol')) s = 0;
    e.lo = { p, s, a: (m.a | 0) & 15 };
    // Optik fuer die anderen: [Waffe, Lack/Tarnung, Aufsaetze] fuer beide Waffen
    const fin = (x) => (Number.isInteger(x) && x > 0 && x < FINISHES.length ? x : 0), l = Array.isArray(m.l) ? m.l : [];
    e.gl = [p, fin(l[0]), e.lo.a & 7, s, fin(l[1]), (m.a2 | 0) & 3];
    e.loSet = true;
    if (this.modeId !== 'gun' && e.alive) { e.w = this._heldWeapon(e, e.w); if ((e.fl & 32) && !(e.lo.a & 2)) e.fl &= ~32; }
  }

  // ---------------------------------------------------------------- Nachrichten vom Client
  message(conn, raw) {
    if (typeof raw === 'string' && raw.length > 4000) return;   // keine riesigen Nachrichten
    let m;
    try { m = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch (err) { return; }
    if (!m || typeof m !== 'object') return;
    if (m.t === 'hello') { if (!this.conns.has(conn)) this.join(conn, m.name, m); return; }
    const e = this.conns.get(conn);
    if (!e) return;
    const T = this.time;
    switch (m.t) {
      case 'lo': this._setLoadout(e, m); break;
      case 'of': if (T - (e.ofT || -9) > 0.25) { e.ofT = T; e.of = encodeOutfit(sanitizeOutfit(m.o)); this._sendMeta(true); } break;     // Outfit geaendert (hoechstens 4 mal pro Sekunde)
      case 'st': this._state(e, m, T); break;
      case 'shot': {
        if (!e.alive || !Array.isArray(m.o) || !Array.isArray(m.e)) return;
        if (this.phase === 'prep' && this.modeId === 'rounds') return;
        const wn = m.w | 0;
        if (!this._weaponAllowed(e, wn) || wn === 3) return;
        const so = m.o.slice(0, 3).map(Number), se = m.e.slice(0, 3).map(Number);
        if (so.length < 3 || se.length < 3 || [...so, ...se].some((v) => !Number.isFinite(v))) return;
        const wd = WD[WEAPON_IDS[wn]];
        if (T - (e.lastShotEv || -9) < Math.min(0.03, (wd.rpm ? 60 / wd.rpm : 0.1) * 0.4)) return;   // Ereignis-Flut bremsen
        e.lastShotEv = T;
        const n = wd.pellets ? clamp(m.n | 0 || wd.pellets, 1, wd.pellets) : 1;
        const sil = (e.fl & 32) && (e.lo.a & 2) && wn !== 2 ? 1 : 0;
        this.events.push(['shot', e.id, wn, ...so.map(r2), ...se.map(r2), n, sil]);
        if (wn !== 2) droneShot(this, e, so, se, wd.damage, n);
        e.lastShotT = T;
        this.bots.onShot(e, wn, wd, sil, so, se);   // Knall (mit/ohne Daempfer), Kugel-Knacken, Einschlag, Glas
        break;
      }
      case 'hit': this._claimHit(e, m); break;
      case 'dr': droneMessage(this, e, m); break;          // FPV-Drohne
      case 'gear': gearMessage(this, e, m); break;         // Zusatz-Gegenstaende (src/shared/gear.js)
      case 'nade': {
        if (!e.alive || e.nades >= 3 || !Array.isArray(m.p) || !Array.isArray(m.v) || this.modeId === 'gun' || !fragAllowed(this, e)) return;
        const np = m.p.slice(0, 3).map(Number), nv = m.v.slice(0, 3).map(Number);
        if (np.length < 3 || nv.length < 3 || [...np, ...nv].some((v) => !Number.isFinite(v))) return;
        if (this.phase === 'prep' && this.modeId === 'rounds') return;
        const fu = Math.max(1, Math.min(6, +m.fu || 4));
        e.nades++;
        // Server merkt sich Wurfzeit und -ort: 'boom' wird nur zur passenden Zeit und in Reichweite angenommen
        (e.nadeList = e.nadeList || []).push({ t: T, p: np, fu });
        this.events.push(['nade', e.id, ...np.map(r2), ...nv.map(r2), r2(fu)]);
        this.bots.noise(e, 'nade', e.pos, { h: 1 });
        break;
      }
      case 'boom': {
        if (!e.nadeList || !e.nadeList.length || !Array.isArray(m.p)) return;
        const p = m.p.slice(0, 3).map(Number);
        if (p.length < 3 || p.some((v) => !Number.isFinite(v))) return;
        e.nadeList = e.nadeList.filter((n) => T - n.t < n.fu + 6);   // alte, nie explodierte Eintraege verwerfen
        // Zuendzeit (Latenz +-), Reichweite: eine Granate fliegt/rollt hoechstens ~45 m vom Wurfpunkt
        const i = e.nadeList.findIndex((n) => T - n.t >= n.fu * 0.7 && dist(p, n.p) <= 45);
        if (i < 0) return;
        e.nadeList.splice(i, 1);
        this._explode(e, p);
        break;
      }
      case 'fall': if (e.alive) { const fd = Math.max(0, Math.min(150, +m.d || 0)); if (fd > 0) this.bots.noise(e, 'fall', e.pos, { r: 14 + fd * 0.2 }); this._damage(e, e, 'body', fd, 'fall', e.pos); } break;
      case 'streak': this._useStreak(e, m); break;
      case 'ping': conn.send(JSON.stringify({ t: 'pong', c: m.c, T: r3(this.time) })); break;
      case 'lat': e.ping = Math.max(0, Math.min(999, m.v | 0)); break;
      case 'team': {
        if (!this.mode.teams || (m.team !== 'A' && m.team !== 'B') || m.team === e.team) return;
        if (this.humans().filter((h) => h.team === m.team).length > this.humans().filter((h) => h.team !== m.team).length) return;
        e.team = m.team;
        if (e.alive) { e.alive = false; this.events.push(['kill', 0, e.id, -1, 0, 0, 0]); }
        if (this.modeId !== 'rounds' || this.phase === 'wait') e.respawnT = 1;
        this._fillBots();
        this._sendMeta(true);
        break;
      }
      default: break;
    }
  }

  // Zustand eines Spielers uebernehmen (mit Tempo-Grenze)
  _state(e, m, T) {
    if (m.sp !== e.sp || !e.alive || !Array.isArray(m.p)) return;
    if (this.phase === 'prep') return;   // Vorbereitung: alle stehen still
    const p = m.p.slice(0, 3).map(Number);
    if (p.length < 3 || p.some((v) => !Number.isFinite(v))) return;
    const hw = this.M.MAP_SIZE.w / 2 + 1.5, hd = this.M.MAP_SIZE.d / 2 + 1.5;
    p[0] = clamp(p[0], -hw, hw); p[2] = clamp(p[2], -hd, hd); p[1] = clamp(p[1], -1, 8);
    // Tempo-Grenze: im Mittel hoechstens MOVE_MAX m/s, kurze Spitzen ueber eine Reserve erlaubt.
    // Wer zu weit springt, wird nicht zurueckgesetzt, sondern erscheint nur schrittweise (zieht nach).
    const dtp = e.lastStT === null ? TICK : Math.max(0.005, T - e.lastStT);
    e.lastStT = T;
    if (dtp > 2.5) e.moveBudget = MOVE_BURST;                 // lange Funkstille (Tab pausiert): neu aufsetzen
    else {
      e.moveBudget = Math.min(MOVE_BURST, e.moveBudget + MOVE_MAX * dtp);
      const dx = p[0] - e.pos[0], dz = p[2] - e.pos[2], dh = Math.hypot(dx, dz);
      if (dh > e.moveBudget) {
        const k = dh > 0 ? e.moveBudget / dh : 0;
        p[0] = e.pos[0] + dx * k; p[2] = e.pos[2] + dz * k;
        e.moveBudget = 0; e.speedFlags++;
      } else e.moveBudget -= dh;
      const dy = p[1] - e.pos[1], maxDy = 30 * dtp + 0.6;      // Fallen ist schnell, Hochziehen nie
      if (Math.abs(dy) > maxDy) p[1] = e.pos[1] + Math.sign(dy) * maxDy;
    }
    const before = { pos: e.pos, fl: e.fl, w: e.w };
    e.pos = p;
    e.yaw = Number.isFinite(+m.y) ? +m.y : 0; e.pitch = clamp(+m.pi || 0, -1.6, 1.6);
    e.st = [0, 1, 2].includes(m.s) ? m.s : 0;
    e.lean = clamp(+m.l || 0, -1, 1);
    e.w = this._heldWeapon(e, m.w | 0);
    let fl = (m.f | 0) & 255;                               // Bit 64 = in der Luft, Bit 128 = rutscht
    if ((fl & 32) && !(e.lo.a & 2)) fl &= ~32;                 // Schalldaempfer nur mit Aufsatz
    e.fl = fl;
    this.bots.onState(e, before, T, dtp);       // Schritte, Springen, Nachladen, Waffenwechsel sind fuer Bots hoerbar
    e.hist.push([T, p[0], p[1], p[2], e.st]);
    while (e.hist.length && e.hist[0][0] < T - 1) e.hist.shift();
  }

  // ---------------------------------------------------------------- Treffer (Client meldet, Server prueft)
  _claimHit(a, m) {
    const T = this.time;
    const v = this.ents.get(m.v | 0);
    if (!v || !v.alive || v === a) return;
    if (!a.alive && T - a.diedAt > 0.2) return;
    if (this.mode.teams && v.team === a.team) return;
    const wn = m.w | 0;
    const wid = WEAPON_IDS[wn];
    if (!wid || wid === 'm67' || !this._weaponAllowed(a, wn)) return;
    const d = WD[wid];
    const minGap = wid === 'knife' ? 0.32 : (60 / d.rpm) * 0.7;
    // je Gegner hoechstens im Takt der Waffe; ein Schrotschuss darf mehrere Gegner treffen (aber nicht beliebig viele)
    const key = wid + ':' + v.id;
    if (T - (a.lastHit[key] || -9) < minGap) return;
    const win = (a.hitWin[wid] = (a.hitWin[wid] || []).filter((t) => T - t < minGap));
    if (win.length >= (d.pellets ? 4 : 3)) return;
    const o = (m.o || []).slice(0, 3).map(Number), p = (m.p || []).slice(0, 3).map(Number);
    if (o.length < 3 || p.length < 3 || [...o, ...p].some((x) => !Number.isFinite(x))) return;
    if (dist(o, [a.pos[0], a.pos[1] + 1.2, a.pos[2]]) > 3.2) return;
    const range = wid === 'knife' ? 3.2 : d.range || 150;
    const D = dist(o, p);
    if (D > range) return;
    // Zielpunkt muss zu einer Lage des Opfers in der letzten Sekunde passen (Laufzeit + Glaettung)
    const hist = v.hist.length ? v.hist : [[T, ...v.pos, v.st]];
    let ok = false;
    for (const [, x, y, z, st] of [...hist, [T, ...v.pos, v.st]]) {
      const h = st === 2 ? 0.7 : st === 1 ? 1.35 : 2.05;
      if (Math.hypot(p[0] - x, p[2] - z) < (st === 2 ? 1.6 : 1.15) && p[1] > y - 0.35 && p[1] < y + h) { ok = true; break; }
    }
    if (!ok) return;
    // absolute Toleranz (15 cm) statt Prozent der Strecke, sonst Treffer durch Waende auf grosse Distanz
    const dl = D || 1;
    const back = [p[0] - ((p[0] - o[0]) / dl) * 0.15, p[1] - ((p[1] - o[1]) / dl) * 0.15, p[2] - ((p[2] - o[2]) / dl) * 0.15];
    if (wid !== 'knife' && (!this.M.bulletClear(o, back) || gearBlocks(this, o, back))) return;
    a.lastHit[key] = T;
    win.push(T);
    const part = ['head', 'chest', 'body', 'arm', 'leg'].includes(m.part) ? m.part : 'body';
    let dmg;
    if (wid === 'knife') dmg = (m.heavy ? d.heavyDamage : d.lightDamage) * (part === 'head' ? 2 : 1);
    else {
      const mult = part === 'head' ? d.headMult : part === 'arm' || part === 'leg' ? d.limbMult : part === 'chest' ? d.armorMult : 1;
      dmg = d.damage * mult * Math.max(0.15, Math.min(1, +m.en || 1)) * falloffMul(wid, D);
      if (d.pellets) {
        // Schrot: n Kugeln trafen. Auf Entfernung treffen weniger Kugeln, mehr als der Streukegel hergibt wird gekappt.
        const spread = Math.tan(((d.pelletSpreadDeg || 3) * Math.PI) / 180) * Math.max(D, 0.5) + 0.01;
        const cap = clamp(Math.round(d.pellets * Math.min(1, (0.55 / spread) ** 2) + 1), 1, d.pellets);
        dmg *= clamp(m.n | 0 || 1, 1, cap);
      }
    }
    const wall = wid !== 'knife' && !this.M.sightClear(o, back);
    this._damage(a, v, part, dmg, wid, o, { D, wall });
  }

  _damage(a, v, part, dmg, wid, from, info = {}) {
    if (!v.alive || dmg <= 0) return;
    // Vorbereitung und Spielende: kein Schaden (sonst Tote in der Stillstandsphase, Punkte nach dem Sieg)
    if (this.phase === 'end' || (this.modeId === 'rounds' && (this.phase === 'prep' || this.phase === 'post'))) return;
    const T = this.time;
    v.hp = Math.max(0, v.hp - dmg);
    v.hurtT = T;
    if (a && a !== v) {
      v.dmgLog.push([T, a.id, dmg]);
      if (v.dmgLog.length > 40) v.dmgLog.shift();
    }
    this.events.push(['hit', a.id, v.id, part, Math.round(dmg), Math.round(v.hp), r2(from[0]), r2(from[1]), r2(from[2])]);
    if (v.bot && a !== v) this.bots.hurt(v, a, from);   // spuert grob, woher (kein exakter Standort)
    if (v.hp <= 0) this._kill(a, v, part, wid, { D: info.D !== undefined ? info.D : dist(from, v.pos), wall: !!info.wall });
  }

  // XP-Ereignis: Punkte fuer alle (auch Bots), Ereignis nur fuer echte Spieler
  _xp(e, amount, key, wn = -1, noScore = false) {
    if (!e || !amount) return;
    if (!noScore) e.score += amount;
    if (!e.bot) this.events.push(['xp', e.id, amount, key, wn]);
  }

  _kill(a, v, part, wid, info = {}) {
    const T = this.time;
    v.alive = false;
    v.deaths++;
    v.diedAt = T;
    v.path = [];
    const real = !!a && a !== v;
    const wn = wnum(wid);
    const D = info.D || 0;
    const head = part === 'head';
    let flags = 0;
    const xps = [];              // [Menge, Schluessel] fuer den Schuetzen
    const wasStreak = v.killsLife >= 3;
    v.lastKiller = real ? a.id : 0;
    if (real) {
      a.kills++; a.killsLife++;
      xps.push([XP.kill, 'kill']);
      if (head) xps.push([XP.head, 'head']);
      if (D >= 35 && wid !== 'knife' && wid !== 'm67') { flags |= 16; xps.push([XP.long, 'long']); }
      if (info.wall) flags |= 32;
      if (!this._firstKill) { this._firstKill = true; flags |= 1; xps.push([XP.first, 'first']); }
      if (a.lastKiller === v.id) { flags |= 2; a.lastKiller = 0; xps.push([XP.revenge, 'revenge']); }
      a.chainN = T - a.chainT < 4 ? a.chainN + 1 : 1;
      a.chainT = T;
      if (a.chainN === 2) { flags |= 4; xps.push([XP.double, 'double']); }
      else if (a.chainN >= 3) { flags |= 8; xps.push([XP.multi, 'multi']); }
      if (wasStreak) { flags |= 64; xps.push([XP.stop, 'stop']); }
      const def = this._defendKill(a, v);
      if (def) xps.push([XP.defend, 'defend']);
    } else if (a === v && v.score > 0) v.score -= 50;
    this.events.push(['kill', a ? a.id : 0, v.id, wn, head ? 1 : 0, flags, r2(D)]);
    this.bots.onKill(a, v);
    for (const [amt, key] of xps) this._xp(a, amt, key, wn);
    // Assists: wer in den letzten 8 s mindestens 30 Schaden gemacht hat (ohne den Schuetzen selbst)
    if (real) {
      const sum = new Map();
      for (const [t, id, dm] of v.dmgLog) if (T - t <= ASSIST_T && id !== a.id) sum.set(id, (sum.get(id) || 0) + dm);
      for (const [id, dm] of sum) {
        const h = this.ents.get(id);
        if (!h || dm < ASSIST_DMG || (this.mode.teams && h.team === v.team)) continue;
        h.assists++;
        this._xp(h, XP.assist, 'assist', wn);
      }
    }
    v.dmgLog = [];
    if (real) this._streakCheck(a);
    if (this.modeId === 'rounds') { if (this.phase === 'wait') v.respawnT = 3; this._checkRoundEnd(); }
    else if (this.modeId === 'gun') this._gunKill(a, v, wid, real);
    else {
      v.respawnT = this.mode.respawn;
      const lim = this.mode.killLimit;
      if (this.modeId === 'dom') { /* Punkte kommen nur von gehaltenen Zielen */ }
      else if (this.mode.teams && real) { this.score[a.team] = (this.score[a.team] || 0) + 1; if (this.score[a.team] >= lim) this._endMatch(a.team); }
      else if (!this.mode.teams && real && a.kills >= lim) this._endMatch(a.id);
    }
    this._sendMeta(true);
  }

  // Abschuss in der Naehe eines Ziels, das das eigene Team haelt bzw. das der Gegner gerade erobert
  _defendKill(a, v) {
    if (this.modeId === 'rounds') {
      if (this.phase !== 'live' || a.team === this.attackers()) return false;
      return this.M.OBJECTIVES.some((o) => inBox(v.pos, o, 3));
    }
    if (this.modeId === 'dom') return this.domS.some((q) => Math.abs(v.pos[1] - q.p[1]) < 3 && dist2(v.pos, q.p) < q.r + 3 && (q.o === a.team || q.c === v.team));
    return false;
  }

  // ---------------------------------------------------------------- Waffenspiel
  _gunKill(a, v, wid, real) {
    v.respawnT = this.mode.respawn;
    if (!real) return;
    const last = GUN_LADDER.length - 1;
    if (a.gunLvl >= last && wid === 'knife') { this._endMatch(a.id); return; }
    if (a.gunLvl < last) {
      a.gunLvl++;
      this._gunSet(a);
      this._xp(a, XP.gunup, 'gunup', this._gunNum(a));
      if (a.gunLvl === last) this._msg(`${a.name} hat nur noch das Messer`, 'Ein Abschuss mit dem Messer gewinnt');
    }
    // Messer-Abschuss: das Opfer faellt eine Stufe zurueck
    if (wid === 'knife' && v.gunLvl > 0) { v.gunLvl--; }
  }
  _gunSet(e) {
    const wn = this._gunNum(e);
    e.w = wn;
    if (e.bot) { e.main = WEAPON_IDS[wn]; e.ammo = WD[e.main].magSize || 0; e.reloadT = 0; e.burst = 0; }
    else if (e.alive) { e.fl &= ~32; }
    this.events.push(['gun', e.id, wn, e.gunLvl]);
  }

  _explode(owner, p, strike = false) {
    this.events.push(['boom', strike ? 0 : owner.id, r2(p[0]), r2(p[1]), r2(p[2])]);
    const n = WD.m67;
    const up = [p[0], p[1] + 0.3, p[2]];
    for (const v of this.ents.values()) {
      if (!v.alive) continue;
      if (this.mode.teams && v !== owner && v.team === owner.team) continue;
      const c = [v.pos[0], v.pos[1] + CHEST[v.st], v.pos[2]];
      const d = dist(c, p);
      if (d > n.damageRadius) continue;
      const los = this.M.bulletClear(up, c);
      const k = Math.max(0, 1 - Math.max(0, d - n.lethalRadius) / (n.damageRadius - n.lethalRadius));
      const dmg = (d < n.lethalRadius ? n.maxDamage * (1 - (d / n.lethalRadius) * 0.5) : n.maxDamage * 0.4 * k) * (los ? 1 : 0.15);
      if (dmg > 1) this._damage(owner, v, 'body', dmg, 'm67', p, { D: dist(owner.pos, v.pos) });
    }
    this._heard(owner, 60, p);
    gearExplode(this, p);
  }

  // ---------------------------------------------------------------- Serienbelohnungen
  _streakCheck(a) {
    if (a.bot || this.modeId === 'gun') return;
    for (const k of Object.keys(STREAK_AT)) {
      if (a.killsLife >= STREAK_AT[k] && !a.streakEarned[k]) {
        a.streakEarned[k] = true;
        this.events.push(['streakup', a.id, k]);
      }
    }
  }

  _openSky(x, y, z) {
    if (this.M.isIndoor(x, y + 1, z)) return false;
    return this.M.bulletClear([x, y + 0.6, z], [x, y + 40, z]);
  }

  _useStreak(e, m) {
    const k = String(m.k);
    if (!STREAK_AT[k] || !e.alive || this.phase !== 'live' || this.modeId === 'gun') return;
    if (!e.streakEarned[k] || e.streakUsed[k]) return;
    const T = this.time;
    if (k === 'uav') {
      e.streakUsed[k] = true;
      this.events.push(['streak', e.id, k, STREAK_DUR.uav, r2(e.pos[0]), r2(e.pos[1]), r2(e.pos[2])]);
    } else if (k === 'supply') {
      e.streakUsed[k] = true;
      const id = (this._crateId = (this._crateId || 0) + 1);
      this._crates.push({ id, owner: e.id, team: e.team, p: [e.pos[0], e.pos[1], e.pos[2]], t0: T, taken: new Set() });
      this.events.push(['streak', e.id, k, 0, r2(e.pos[0]), r2(e.pos[1]), r2(e.pos[2])]);
      this.events.push(['supply', r2(e.pos[0]), r2(e.pos[1]), r2(e.pos[2]), id]);
    } else if (k === 'strike') {
      if (!Array.isArray(m.p)) return;
      const q = m.p.slice(0, 3).map(Number);
      if (q.length < 3 || q.some((v) => !Number.isFinite(v))) return;
      q[1] = clamp(q[1], e.pos[1] - 4, e.pos[1] + 4);
      if (dist2(q, e.pos) > 60) return;                       // zu weit weg
      if (!this._openSky(q[0], q[1], q[2])) return;           // nur unter freiem Himmel (Spieler darf es nochmal versuchen)
      e.streakUsed[k] = true;
      this.events.push(['streak', e.id, k, STREAK_DUR.strike, r2(q[0]), r2(q[1]), r2(q[2])]);
      // fuenf Einschlaege rund um den Zielpunkt, verteilt ueber 2,5 s; jeder nur an offenem Himmel
      for (let i = 0; i < 5; i++) {
        let pt = q;
        if (i > 0) {
          for (let tries = 0; tries < 8; tries++) {
            const ang = Math.random() * Math.PI * 2, rr = 2.5 + Math.random() * 4;
            const c = [q[0] + Math.cos(ang) * rr, q[1], q[2] + Math.sin(ang) * rr];
            if (this._openSky(c[0], c[1], c[2]) && this.M.walkClear([q[0], q[1] + 1, q[2]], [c[0], q[1] + 1, c[2]])) { pt = c; break; }
          }
        }
        this._strikes.push({ t: T + 0.4 + i * 0.5, owner: e, p: [pt[0], pt[1], pt[2]] });
      }
    }
  }

  _strikeTick(T) {
    if (!this._strikes.length) return;
    this._strikes = this._strikes.filter((s) => {
      if (T < s.t) return true;
      if (this.phase === 'live' && this.ents.has(s.owner.id)) this._explode(s.owner, s.p, true);
      return false;
    });
  }

  // Versorgungskiste: wer hingeht, bekommt volles Leben (und der Client fuellt die Munition auf)
  _crateTick(T) {
    if (!this._crates.length) return;
    this._crates = this._crates.filter((c) => {
      if (T - c.t0 > 60) { this.events.push(['supplygone', c.id]); return false; }
      for (const e of this.ents.values()) {
        if (!e.alive || c.taken.has(e.id)) continue;
        if (this.mode.teams ? e.team !== c.team : e.id !== c.owner) continue;
        if (dist2(e.pos, c.p) > 1.8 || Math.abs(e.pos[1] - c.p[1]) > 1.6) continue;
        c.taken.add(e.id);
        e.hp = 100;
        e.hurtT = -99;
        if (!e.bot) this.events.push(['supplygot', e.id, c.id]);
      }
      return true;
    });
  }

  // ---------------------------------------------------------------- Spawnen
  _spawnPoint(e) {
    let list;
    if (this.modeId === 'rounds') {
      const side = this._side(e.team);
      list = this.M.SPAWNS[side];
      const taken = [...this.ents.values()].filter((x) => x.alive && x !== e).map((x) => x.pos);
      const free = list.filter((s) => taken.every((p) => dist2(p, s.p) > 1.2));
      return pick(free.length ? free : list);
    }
    list = this.M.SPAWNS.FREE;
    // weit weg von Gegnern und nicht in ihrer Sicht. Bots tauchen ausserdem nie vor den Augen eines echten Spielers auf.
    let best = null, bs = -Infinity;
    for (const s of list) {
      let score = Math.random() * 3;
      let minD = 99;
      for (const o of this.ents.values()) {
        if (!o.alive || o === e) continue;
        if (dist(o.pos, s.p) < 1.5) score -= 200;   // nie in jemandem spawnen
        const mate = this.mode.teams && o.team === e.team;
        const watch = e.bot && !o.bot;              // Mensch, der den Bot sehen koennte
        if (mate && !watch) continue;
        const d = dist(o.pos, s.p);
        if (!mate) { if (d < 8) score -= 60; minD = Math.min(minD, d); }
        else if (d < 5) score -= 20;
        if (d < 35 && this.M.sightClear([o.pos[0], o.pos[1] + EYE[o.st], o.pos[2]], [s.p[0], s.p[1] + 1.4, s.p[2]])) score -= watch ? 90 : 25;
      }
      score += Math.min(minD, 25);
      if (score > bs) { bs = score; best = s; }
    }
    return best || pick(list);
  }

  // Angreifer = Team A in der ersten Haelfte; nach dem Seitenwechsel greift Team B an
  _side(team) { return (team === 'A') !== this.swapped ? 'A' : 'B'; }
  attackers() { return this.swapped ? 'B' : 'A'; }

  _spawn(e) {
    const s = this._spawnPoint(e);
    e.pos = [s.p[0], s.p[1], s.p[2]];
    e.yaw = s.yaw;
    e.pitch = 0; e.st = 0; e.lean = 0; e.fl = 0;
    e.hp = 100; e.alive = true; e.nades = 0; e.nadeList = []; e.sp++;
    e.hist = [];
    e.lastHit = {}; e.hitWin = {};
    e.dmgLog = []; e.hurtT = -99; e.killsLife = 0; e.chainN = 0; e.chainT = -99;
    e.streakEarned = {}; e.streakUsed = {};
    e.lastStT = null; e.moveBudget = MOVE_BURST;
    gearSpawn(this, e);
    if (this.modeId === 'gun') e.w = this._gunNum(e);
    else if (!e.bot) e.w = e.lo.p;
    if (e.bot) this.bots.spawn(e);
    this.events.push(['spawn', e.id, e.sp, r2(e.pos[0]), r2(e.pos[1]), r2(e.pos[2]), r2(e.yaw)]);
    if (this.modeId === 'gun') this.events.push(['gun', e.id, this._gunNum(e), e.gunLvl]);
  }

  // ---------------------------------------------------------------- Runden
  _startRound(first = false) {
    if (first) { this.resetMatch(); }
    this.round++;
    if (this.round === this.mode.swap + 1 && !this.swapped) { this.swapped = true; this._msg('SEITENWECHSEL'); }
    this.phase = 'prep';
    this.phaseT = this.mode.prep;
    this.secure = { A: 0, B: 0 };
    this._secContrib = new Set();
    this._strikes = []; this._crates = [];
    gearReset(this);
    this.objective = null;
    this.roundWinner = null;
    this.bots.reset();
    for (const e of this.ents.values()) e.alive = false;
    this._balanceBots();
    for (const e of this.ents.values()) this._spawn(e);
    const att = this.attackers();
    this._botPlan = { obj: pick(this.M.OBJECTIVES).id };
    this._msg(`RUNDE ${this.round}`, `${TEAM_NAME[att]} greift an · ${TEAM_NAME[att === 'A' ? 'B' : 'A']} verteidigt`);
    this._sendMeta(true);
  }

  _checkRoundEnd() {
    if (this.phase !== 'live') return;
    const alive = (t) => [...this.ents.values()].some((e) => e.alive && e.team === t);
    const a = alive('A'), b = alive('B');
    if (!a && !b) this._endRound(this.attackers() === 'A' ? 'B' : 'A', 'alle ausgeschaltet');
    else if (!a) this._endRound('B', 'Team ausgeschaltet');
    else if (!b) this._endRound('A', 'Team ausgeschaltet');
  }

  _endRound(winner, why) {
    if (this.phase !== 'live') return;
    this.score[winner]++;
    this.roundWinner = winner;
    this.phase = 'post';
    this.phaseT = this.mode.post;
    this._strikes = [];
    this._msg(`${TEAM_NAME[winner]} GEWINNT DIE RUNDE`, `${why} · ${TEAM_NAME.A} ${this.score.A} : ${this.score.B} ${TEAM_NAME.B}`);
    this.events.push(['round', winner]);
    // Verteidiger, die bis zum Ablauf der Zeit durchhalten
    if (winner !== this.attackers() && why === 'Zeit abgelaufen') for (const e of this.ents.values()) if (e.alive && e.team === winner) this._xp(e, XP.defend, 'defend');
    if (this.score[winner] >= this.mode.win) { this._endMatch(winner); }
    this._sendMeta(true);
  }

  _endMatch(winner) {
    if (this.phase === 'end') return;
    this.phase = 'end';
    this.phaseT = 12;
    this._strikes = [];
    const w = typeof winner === 'string' ? TEAM_NAME[winner] : (this.ents.get(winner)?.name || null);
    this._msg(w ? `${w} GEWINNT DAS SPIEL` : 'UNENTSCHIEDEN', 'Neues Spiel in 12 Sekunden');
    this.events.push(['match', winner ?? 0]);
    // Sieg- und Teilnahme-Punkte (zaehlen nicht in die Rangliste)
    const T = this.time;
    for (const e of this.ents.values()) {
      if (e.bot) continue;
      if (T - e.joinT < 25 && e.kills + e.deaths === 0) continue;
      const won = typeof winner === 'string' ? e.team === winner : winner === e.id;
      if (won) this._xp(e, XP.win, 'win', -1, true);
      this._xp(e, XP.match, 'match', -1, true);
    }
  }

  _msg(title, sub = '') { this.events.push(['msg', title, sub]); }

  // ---------------------------------------------------------------- Takt (20 Hz)
  tick() {
    const T = this.time;
    const dt = Math.min(0.2, this.lastT === undefined ? TICK : T - this.lastT);
    this.lastT = T;
    if (this.humanCount() === 0) { this.events.length = 0; return; }
    this._phases(dt);
    this.bots.tick(dt);
    this._strikeTick(T);
    this._crateTick(T);
    droneTick(this, dt);
    gearTick(this, dt);
    this._objectives(dt);
    this._domTick(dt);
    this._regen(dt, T);
    this._snapshot(T);
    this.metaT -= dt;
    if (this.metaT <= 0) this._sendMeta();
  }

  // Lebensregeneration: nach 4,5 s ohne Treffer +35 Leben pro Sekunde (nicht in Team-Runden)
  _regen(dt, T) {
    if (this.modeId === 'rounds' || this.phase !== 'live') return;
    for (const e of this.ents.values()) {
      if (e.alive && e.hp < 100 && T - e.hurtT >= REGEN_WAIT) e.hp = Math.min(100, e.hp + REGEN_RATE * dt);
    }
  }

  _phases(dt) {
    const M = this.mode;
    this.phaseT -= dt;
    if (this.modeId === 'rounds') {
      if (this.phase === 'wait') {
        if (this._canStart()) this._startRound(true);
        else for (const e of this.ents.values()) if (!e.alive) { e.respawnT -= dt; if (e.respawnT <= 0) this._spawn(e); }
      } else if (!this._canStart() && this.phase !== 'end') this._toWait();
      else if (this.phase === 'prep' && this.phaseT <= 0) { this.phase = 'live'; this.phaseT = M.roundTime; this._msg('LOS!', ''); this._sendMeta(true); }
      else if (this.phase === 'live') { if (this.phaseT <= 0) this._endRound(this.attackers() === 'A' ? 'B' : 'A', 'Zeit abgelaufen'); else this._checkRoundEnd(); }
      else if (this.phase === 'post' && this.phaseT <= 0) this._startRound();
      else if (this.phase === 'end' && this.phaseT <= 0) this._startRound(true);
      return;
    }
    if (this.phase === 'wait') { this.phase = 'live'; this.phaseT = M.timeLimit; this.matchT = 0; }
    if (this.phase === 'live') {
      for (const e of this.ents.values()) if (!e.alive) { e.respawnT -= dt; if (e.respawnT <= 0) this._spawn(e); }
      if (this.phaseT <= 0) {
        if (this.modeId === 'gun') {
          const top = [...this.ents.values()].sort((a, b) => b.gunLvl - a.gunLvl || b.kills - a.kills)[0];
          this._endMatch(top ? top.id : 0);
        } else if (M.teams) this._endMatch(this.score.A === this.score.B ? null : this.score.A > this.score.B ? 'A' : 'B');
        else { const top = [...this.ents.values()].sort((a, b) => b.kills - a.kills)[0]; this._endMatch(top ? top.id : 0); }
      }
    } else if (this.phase === 'end' && this.phaseT <= 0) {
      this.resetMatch();
      this.phase = 'live'; this.phaseT = M.timeLimit;
      for (const e of this.ents.values()) this._spawn(e);
      this._msg('NEUES SPIEL', M.name);
    }
  }

  _objectives(dt) {
    if (this.modeId !== 'rounds' || this.phase !== 'live') return;
    const att = this.attackers();
    for (const o of this.M.OBJECTIVES) {
      const users = [...this.ents.values()].filter((e) => e.alive && e.team === att && (e.fl & 16) && inBox(e.pos, o, 0.3));
      const before = this.secure[o.id];
      if (users.length) { this.secure[o.id] += dt; for (const u of users) this._secContrib.add(u.id); }
      else this.secure[o.id] = Math.max(0, this.secure[o.id] - dt * 3);
      if (this.secure[o.id] !== before) this.events.push(['sec', o.id, r2(this.secure[o.id] / this.M.SECURE_TIME)]);
      if (this.secure[o.id] >= this.M.SECURE_TIME) {
        for (const id of this._secContrib) { const e = this.ents.get(id); if (e && e.team === att) this._xp(e, XP.secure, 'secure'); }
        this._endRound(att, `Ziel ${o.id} gesichert`);
        return;
      }
    }
  }

  // Eroberung: Punkte erobern und halten
  _domTick(dt) {
    if (this.modeId !== 'dom' || this.phase !== 'live') return;
    const mode = this.mode;
    let changed = false;
    for (const q of this.domS) {
      const cnt = { A: 0, B: 0 }, who = { A: [], B: [] };
      for (const e of this.ents.values()) {
        if (!e.alive || Math.abs(e.pos[1] - q.p[1]) > 2.4 || dist2(e.pos, q.p) > q.r) continue;
        if (!this.M.sightClear([q.p[0], q.p[1] + 1.2, q.p[2]], [e.pos[0], e.pos[1] + 1, e.pos[2]])) continue;   // nicht durch Waende
        cnt[e.team]++; who[e.team].push(e);
      }
      q.pa = cnt.A; q.pb = cnt.B;
      const a = cnt.A, b = cnt.B;
      if (a && b) continue;                                   // umkaempft: nichts bewegt sich
      if (a || b) {
        const t = a ? 'A' : 'B', n = a || b;
        const rate = Math.min(2.2, 1 + 0.4 * (n - 1)) / mode.domTime;
        if (q.o === t) { if (q.f > 0) { q.f = Math.max(0, q.f - rate * dt * 1.5); if (q.f === 0) q.c = null; changed = true; } }
        else if (q.c && q.c !== t) { q.f -= rate * dt; if (q.f <= 0) { q.f = 0; q.c = null; } changed = true; }
        else {
          q.c = t; q.f += rate * dt;
          if (q.f >= 1) {
            q.o = t; q.f = 0; q.c = null;
            this.events.push(['cap', q.id, t]);
            this._msg(`PUNKT ${q.id} EROBERT`, TEAM_NAME[t]);
            for (const e of who[t]) this._xp(e, XP.capture, 'capture');
            this._sendMeta(true);
          }
          changed = true;
        }
      } else if (q.f > 0) { q.f = Math.max(0, q.f - 0.04 * dt); if (q.f === 0) q.c = null; changed = true; }
    }
    this._domAcc += dt;
    while (this._domAcc >= mode.domTick) {
      this._domAcc -= mode.domTick;
      for (const q of this.domS) if (q.o) this.score[q.o]++;
      if (this.score.A >= mode.scoreLimit || this.score.B >= mode.scoreLimit) {
        this._endMatch(this.score.A >= this.score.B ? 'A' : 'B');
        break;
      }
    }
    if (changed && this.metaT > 0.25) this.metaT = 0.25;   // Fortschritt etwas oefter melden
  }

  _snapshot(T) {
    const e = [];
    for (const x of this.ents.values()) {
      if (!x.alive) continue;
      e.push([x.id, r2(x.pos[0]), r2(x.pos[1]), r2(x.pos[2]), r2(x.yaw), r2(x.pitch), x.st, r2(x.lean), x.w, x.fl, Math.round(x.hp)]);
    }
    const msg = JSON.stringify({ t: 's', T: r3(T), e, d: droneSnap(this), ev: this.events.length ? this.events : undefined });
    this.events = [];
    for (const c of this.conns.keys()) c.send(msg);
  }

  _sendMeta(force = false) {
    this.metaT = 0.5;
    const list = [...this.ents.values()].map((e) => [e.id, e.name, e.team, e.bot ? 1 : 0, e.kills, e.deaths, e.alive ? 1 : 0, e.score, e.ping, e.assists, e.level, e.col]);
    const meta = { t: 'm', mode: this.modeId, ph: this.phase, tl: Math.max(0, Math.round(this.phaseT)), sc: this.score, rn: this.round,
      att: this.modeId === 'rounds' ? this.attackers() : null, list, force: force ? 1 : 0 };
    for (const e of this.ents.values()) if (e.of && !isDefaultCode(e.of)) (meta.of || (meta.of = {}))[e.id] = e.of;     // Outfits (Cosmetics): id -> Code, nur wer eines traegt
    if (this.modeId !== 'gun') for (const e of this.ents.values()) if (e.gl && (e.gl[1] || e.gl[2] || e.gl[4] || e.gl[5])) (meta.gl || (meta.gl = {}))[e.id] = e.gl;     // Waffen-Optik
    if (this.modeId === 'dom') {
      meta.dom = this.domS.map((q) => ({ id: q.id, o: q.o, f: r2(q.f), c: q.c, p: q.p.map(r2) }));
      meta.lim = this.mode.scoreLimit;
    }
    if (this.modeId === 'gun') {
      const l = {};
      for (const e of this.ents.values()) l[e.id] = e.gunLvl;
      meta.gun = { n: GUN_LADDER.length, l };
    }
    if (this.modeId === 'rounds') meta.lim = this.mode.win;
    else if (this.mode.killLimit) meta.lim = this.mode.killLimit;
    const msg = JSON.stringify(meta);
    for (const c of this.conns.keys()) c.send(msg);
  }

  // Duenne Durchreichen ans Bot-Gehirn (bots.js); alte Namen bleiben fuer Tests und andere Dateien
  _seenByHuman(p) { return this.bots._seenByHuman(p); }
  _objCenter(o) { return this.bots._objCenter(o); }

  // Liegt Rauch zwischen a und b ([x,y,z])? (src/shared/gear.js) Fuer Bots und andere Module.
  smokeBlocks(a, b) { return smokeBlocks(this, a, b); }

  // Geraeusch (alter Aufruf, z. B. von Drohnen): Bots in Hoerweite werden aufmerksam (bots.js)
  _heard(src, radius, at = null) { this.bots.heard(src, radius, at); }

}
