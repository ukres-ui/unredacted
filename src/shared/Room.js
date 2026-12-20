// Ein Spielraum ("Server 1" usw.): Spieler, Bots, Modi, Treffer-Pruefung, Runden.
// Laeuft unveraendert im Cloudflare Durable Object und im Browser (Offline-Training).
// Keine three.js-Abhaengigkeit. Zeiten in Sekunden, Positionen = Fusspunkt in Weltmetern.
import WD from '../data/weapons.json';
import { getMap } from './maps/index.js';
import { makeWorld, inBox } from './collide.js';

export const PROTOCOL = 3;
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
];
export const MODES = {
  rounds: { name: 'Team-Runden', short: 'TEAM-RUNDEN', teams: true, fill: 8, max: 10, roundTime: 150, prep: 6, post: 6, win: 7, swap: 6 },
  tdm: { name: 'Team-Deathmatch', short: 'TEAM-DEATHMATCH', teams: true, fill: 8, max: 12, respawn: 4, killLimit: 50, timeLimit: 600 },
  ffa: { name: 'Jeder gegen jeden', short: 'JEDER GEGEN JEDEN', teams: false, fill: 6, max: 12, respawn: 3, killLimit: 25, timeLimit: 600 },
};
export const WEAPON_IDS = ['g17', 'ak74m', 'knife', 'm67'];
export const TEAM_NAME = { A: 'SEK', B: 'BANDE' };
const BOT_NAMES = ['Becker', 'Wolf', 'Krause', 'Hartmann', 'Lange', 'Vogel', 'Brandt', 'Kaiser', 'Fuchs', 'Engel', 'Roth', 'Jung', 'Hahn', 'Keller'];

const EYE = [1.67, 0.95, 0.36], CHEST = [1.3, 0.78, 0.28];
const TICK = 0.05;
const r2 = (v) => Math.round(v * 100) / 100;
const r3 = (v) => Math.round(v * 1000) / 1000;
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const dist2 = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const yawTo = (from, to) => Math.atan2(-(to[0] - from[0]), -(to[2] - from[2]));
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

// ------------------------------------------------------------------ Wegenetz (einmal je Prozess)
function floorNear(FLOORS, x, z, y) {
  for (const b of FLOORS) if (x >= b.min[0] - 0.05 && x <= b.max[0] + 0.05 && z >= b.min[2] - 0.05 && z <= b.max[2] + 0.05 && Math.abs(b.max[1] - y) < 0.45) return true;
  return false;
}
const GRAPHS = new Map();
export function graph(M) {
  if (GRAPHS.has(M.ID)) return GRAPHS.get(M.ID);
  const { WAYPOINTS, LINKS, W, Z } = M;
  const { walkClear } = makeWorld(M);
  const FLOORS = M.BOX_LIST.filter((b) => b.kind === 'floor' && b.col);
  const nodes = WAYPOINTS.map(([px, py, y = 0]) => ({ p: [W(px), y, Z(py)], e: [] }));
  const clear = (a, b) => {
    for (const h of [0.45, 1.3]) for (const off of [0, 0.3, -0.3]) {
      const dx = b.p[2] - a.p[2], dz = -(b.p[0] - a.p[0]);
      const l = Math.hypot(dx, dz) || 1;
      const ox = (dx / l) * off, oz = (dz / l) * off;
      if (!walkClear([a.p[0] + ox, a.p[1] + h, a.p[2] + oz], [b.p[0] + ox, b.p[1] + h, b.p[2] + oz])) return false;
    }
    const n = Math.ceil(dist2(a.p, b.p));
    for (let i = 1; i < n; i++) {
      const k = i / n;
      if (!floorNear(FLOORS, a.p[0] + (b.p[0] - a.p[0]) * k, a.p[2] + (b.p[2] - a.p[2]) * k, a.p[1])) return false;
    }
    return true;
  };
  const link = (i, j) => { const c = dist(nodes[i].p, nodes[j].p); if (!nodes[i].e.some((x) => x.to === j)) nodes[i].e.push({ to: j, c }); };
  for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) {
    const a = nodes[i], b = nodes[j];
    if (Math.abs(a.p[1] - b.p[1]) > 0.3 || dist2(a.p, b.p) > 12) continue;
    if (clear(a, b)) { link(i, j); link(j, i); }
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
  const out = { nodes };
  GRAPHS.set(M.ID, out);
  return out;
}

function astar(g, from, to) {
  const n = g.nodes.length;
  const cost = new Float64Array(n).fill(Infinity), prev = new Int32Array(n).fill(-1), done = new Uint8Array(n);
  cost[from] = 0;
  const goal = g.nodes[to].p;
  for (;;) {
    let u = -1, best = Infinity;
    for (let i = 0; i < n; i++) if (!done[i] && cost[i] < Infinity) { const f = cost[i] + dist(g.nodes[i].p, goal); if (f < best) { best = f; u = i; } }
    if (u < 0) return null;
    if (u === to) break;
    done[u] = 1;
    for (const { to: v, c } of g.nodes[u].e) if (cost[u] + c < cost[v]) { cost[v] = cost[u] + c; prev[v] = u; }
  }
  const path = [];
  for (let v = to; v >= 0; v = prev[v]) path.unshift(v);
  return path;
}

// ------------------------------------------------------------------ Raum
export class Room {
  constructor({ id = 'local', mode = 'rounds', map = 'ruine', bots = true, now = () => Date.now() / 1000 } = {}) {
    this.id = id;
    this.bots = bots !== false;        // false = private Runde unter Freunden, keine Bots
    this.mapId = getMap(map).ID;
    // Karte: Daten + Strahltests (bulletClear, sightClear, walkClear)
    this.M = { ...getMap(map), ...makeWorld(getMap(map)) };
    this.modeId = MODES[mode] ? mode : 'rounds';
    this.mode = MODES[this.modeId];
    this.fill = this.bots ? this.mode.fill : 0;
    this.now = now;
    this.t0 = now();
    this.ents = new Map();
    this.conns = new Map();   // conn -> ent
    this.nextId = 1;
    this.events = [];
    this.g = graph(getMap(this.mapId));
    this.metaT = 0;
    this.resetMatch();
  }

  get time() { return this.now() - this.t0; }
  humans() { return [...this.ents.values()].filter((e) => !e.bot); }
  humanCount() { return this.humans().length; }
  status() { return { mode: this.modeId, map: this.mapId, players: this.humanCount(), bots: [...this.ents.values()].filter((e) => e.bot).length, max: this.mode.max, phase: this.phase, withBots: this.bots }; }

  // Team-Runden ohne Bots brauchen in beiden Teams mindestens einen Spieler
  _canStart() { return !this.mode.teams || (this._teamCount('A') > 0 && this._teamCount('B') > 0); }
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
    this._bnades = [];
    for (const e of this.ents.values()) { e.kills = 0; e.deaths = 0; e.score = 0; }
  }

  // ---------------------------------------------------------------- Verbindungen
  join(conn, name) {
    const e = this._newEnt(false, String(name || 'Spieler').replace(/[<>]/g, '').slice(0, 16) || 'Spieler');
    e.conn = conn;
    this.conns.set(conn, e);
    e.team = this._pickTeam();
    this._fillBots();
    conn.send(JSON.stringify({ t: 'welcome', id: e.id, room: this.id, mode: this.modeId, map: this.mapId, proto: PROTOCOL, T: r3(this.time) }));
    if (this.modeId !== 'rounds' || this.phase === 'wait' || this.phase === 'prep') {
      if (this.phase === 'wait' && this.modeId === 'rounds' && this._canStart()) this._startRound(true);
      else this._spawn(e);
    } else {
      e.alive = false;
      this._msg(`${e.name} schaut bis zur nächsten Runde zu`);
    }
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

  _newEnt(bot, name) {
    const e = {
      id: this.nextId++, name, bot, team: null, pos: [0, 0, 0], yaw: 0, pitch: 0, st: 0, lean: 0, w: 1, fl: 0,
      hp: 100, alive: false, kills: 0, deaths: 0, score: 0, hist: [], sp: 0, nades: 0, lastHit: {}, respawnT: 0, ping: 0,
      diedAt: -10,
    };
    if (bot) Object.assign(e, { path: [], goal: null, target: null, seenT: 0, reactT: 0, nextShot: 0, burst: 0, lastKnown: null, lostT: 0,
      stuckT: 0, holdT: 0, alertT: 0, skill: 0.75 + Math.random() * 0.35, wantW: Math.random() < 0.65 ? 1 : 0, lookYaw: 0, crouchHold: false,
      ammo: 0, reloadT: 0, coverT: 0, lastSeenT: -99, strafeDir: 1, strafeT: 0, strafeOff: 0, chkT: 0, chkPos: null, stuckN: 0, nadeThrown: false, coverTried: false, hurtCover: false, aimHead: false, blockN: 0 });
    this.ents.set(e.id, e);
    return e;
  }

  _teamCount(t) { let n = 0; for (const e of this.ents.values()) if (e.team === t) n++; return n; }
  _pickTeam() {
    if (!this.mode.teams) return null;
    const ha = this.humans().filter((e) => e.team === 'A').length, hb = this.humans().filter((e) => e.team === 'B').length;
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
      bots.push(b);
      if (this.modeId !== 'rounds' || this.phase === 'prep') this._spawn(b);
    }
    this._balanceBots();
  }

  // ---------------------------------------------------------------- Nachrichten vom Client
  message(conn, raw) {
    if (typeof raw === 'string' && raw.length > 4000) return;   // keine riesigen Nachrichten
    let m;
    try { m = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch (err) { return; }
    if (!m || typeof m !== 'object') return;
    if (m.t === 'hello') { if (!this.conns.has(conn)) this.join(conn, m.name); return; }
    const e = this.conns.get(conn);
    if (!e) return;
    const T = this.time;
    switch (m.t) {
      case 'st': {
        if (m.sp !== e.sp || !e.alive || !Array.isArray(m.p)) return;
        if (this.phase === 'prep') return;   // Vorbereitung: alle stehen still
        const p = m.p.map(Number);
        if (p.some((v) => !Number.isFinite(v))) return;
        p[0] = Math.max(-31, Math.min(31, p[0])); p[2] = Math.max(-25, Math.min(25, p[2])); p[1] = Math.max(-1, Math.min(8, p[1]));
        e.pos = p;
        e.yaw = Number.isFinite(+m.y) ? +m.y : 0; e.pitch = Math.max(-1.6, Math.min(1.6, +m.pi || 0));
        e.st = [0, 1, 2].includes(m.s) ? m.s : 0;
        e.lean = Math.max(-1, Math.min(1, +m.l || 0));
        e.w = [0, 1, 2, 3].includes(m.w) ? m.w : 0;
        e.fl = (m.f | 0) & 255;
        e.hist.push([T, p[0], p[1], p[2], e.st]);
        while (e.hist.length && e.hist[0][0] < T - 1) e.hist.shift();
        break;
      }
      case 'shot': {
        if (!e.alive || !Array.isArray(m.o) || !Array.isArray(m.e)) return;
        if (this.phase === 'prep' && this.modeId === 'rounds') return;
        const so = m.o.slice(0, 3).map(Number), se = m.e.slice(0, 3).map(Number);
        if (so.length < 3 || se.length < 3 || [...so, ...se].some((v) => !Number.isFinite(v))) return;
        if (T - (e.lastShotEv || -9) < 0.03) return;   // Ereignis-Flut bremsen
        e.lastShotEv = T;
        this.events.push(['shot', e.id, (m.w | 0) & 3, ...so.map(r2), ...se.map(r2)]);
        e.lastShotT = T;
        this._heard(e, 40);
        break;
      }
      case 'hit': this._claimHit(e, m); break;
      case 'nade': {
        if (!e.alive || e.nades >= 3 || !Array.isArray(m.p) || !Array.isArray(m.v)) return;
        const np = m.p.slice(0, 3).map(Number), nv = m.v.slice(0, 3).map(Number);
        if (np.length < 3 || nv.length < 3 || [...np, ...nv].some((v) => !Number.isFinite(v))) return;
        if (this.phase === 'prep' && this.modeId === 'rounds') return;
        const fu = Math.max(1, Math.min(6, +m.fu || 4));
        e.nades++;
        // Server merkt sich Wurfzeit und -ort: 'boom' wird nur zur passenden Zeit und in Reichweite angenommen
        (e.nadeList = e.nadeList || []).push({ t: T, p: np, fu });
        this.events.push(['nade', e.id, ...np.map(r2), ...nv.map(r2), r2(fu)]);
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
      case 'fall': if (e.alive) this._damage(e, e, 'body', Math.max(0, Math.min(150, +m.d || 0)), 'fall', e.pos); break;
      case 'ping': conn.send(JSON.stringify({ t: 'pong', c: m.c, T: r3(this.time) })); break;
      case 'lat': e.ping = Math.max(0, Math.min(999, m.v | 0)); break;
      case 'team': {
        if (!this.mode.teams || (m.team !== 'A' && m.team !== 'B') || m.team === e.team) return;
        if (this.humans().filter((h) => h.team === m.team).length > this.humans().filter((h) => h.team !== m.team).length) return;
        e.team = m.team;
        if (e.alive) { e.alive = false; this.events.push(['kill', 0, e.id, -1, 0]); }
        if (this.modeId !== 'rounds' || this.phase === 'wait') e.respawnT = 1;
        this._fillBots();
        this._sendMeta(true);
        break;
      }
      default: break;
    }
  }

  // ---------------------------------------------------------------- Treffer (Client meldet, Server prueft)
  _claimHit(a, m) {
    const T = this.time;
    const v = this.ents.get(m.v | 0);
    if (!v || !v.alive || v === a) return;
    if (!a.alive && T - a.diedAt > 0.2) return;
    if (this.mode.teams && v.team === a.team) return;
    const wid = WEAPON_IDS[m.w | 0];
    if (!wid || wid === 'm67') return;
    const d = WD[wid];
    const minGap = wid === 'knife' ? 0.32 : (60 / d.rpm) * 0.7;
    if (T - (a.lastHit[wid] || -9) < minGap) return;
    const o = (m.o || []).slice(0, 3).map(Number), p = (m.p || []).slice(0, 3).map(Number);
    if (o.length < 3 || p.length < 3 || [...o, ...p].some((x) => !Number.isFinite(x))) return;
    if (dist(o, [a.pos[0], a.pos[1] + 1.2, a.pos[2]]) > 3.2) return;
    const range = wid === 'knife' ? 3.2 : d.range || 150;
    if (dist(o, p) > range) return;
    // Zielpunkt muss zu einer Lage des Opfers in der letzten Sekunde passen (Laufzeit + Glaettung)
    const hist = v.hist.length ? v.hist : [[T, ...v.pos, v.st]];
    let ok = false;
    for (const [, x, y, z, st] of [...hist, [T, ...v.pos, v.st]]) {
      const h = st === 2 ? 0.7 : st === 1 ? 1.35 : 2.05;
      if (Math.hypot(p[0] - x, p[2] - z) < (st === 2 ? 1.6 : 1.15) && p[1] > y - 0.35 && p[1] < y + h) { ok = true; break; }
    }
    if (!ok) return;
    // absolute Toleranz (15 cm) statt Prozent der Strecke, sonst Treffer durch Waende auf grosse Distanz
    const dl = dist(o, p) || 1;
    const back = [p[0] - ((p[0] - o[0]) / dl) * 0.15, p[1] - ((p[1] - o[1]) / dl) * 0.15, p[2] - ((p[2] - o[2]) / dl) * 0.15];
    if (wid !== 'knife' && !this.M.bulletClear(o, back)) return;
    a.lastHit[wid] = T;
    const part = ['head', 'chest', 'body', 'arm', 'leg'].includes(m.part) ? m.part : 'body';
    let dmg;
    if (wid === 'knife') dmg = (m.heavy ? d.heavyDamage : d.lightDamage) * (part === 'head' ? 2 : 1);
    else {
      const mult = part === 'head' ? d.headMult : part === 'arm' || part === 'leg' ? d.limbMult : part === 'chest' ? d.armorMult : 1;
      dmg = d.damage * mult * Math.max(0.15, Math.min(1, +m.en || 1));
    }
    this._damage(a, v, part, dmg, wid, o);
  }

  _damage(a, v, part, dmg, wid, from) {
    if (!v.alive || dmg <= 0) return;
    // Vorbereitung und Spielende: kein Schaden (sonst Tote in der Stillstandsphase, Punkte nach dem Sieg)
    if (this.phase === 'end' || (this.modeId === 'rounds' && (this.phase === 'prep' || this.phase === 'post'))) return;
    v.hp = Math.max(0, v.hp - dmg);
    this.events.push(['hit', a.id, v.id, part, Math.round(dmg), Math.round(v.hp), r2(from[0]), r2(from[1]), r2(from[2])]);
    if (v.bot && a !== v) { v.alertT = 4; if (!v.target) { v.lookYaw = yawTo(v.pos, from); v.lastKnown = a.pos.slice(); } }
    if (v.hp <= 0) this._kill(a, v, part, wid);
  }

  _kill(a, v, part, wid) {
    v.alive = false;
    v.deaths++;
    v.diedAt = this.time;
    v.path = [];
    if (a && a !== v) { a.kills++; a.score += part === 'head' ? 150 : 100; }
    else if (a === v && v.score > 0) v.score -= 50;
    this.events.push(['kill', a ? a.id : 0, v.id, WEAPON_IDS.indexOf(wid), part === 'head' ? 1 : 0]);
    if (this.modeId === 'rounds') { if (this.phase === 'wait') v.respawnT = 3; this._checkRoundEnd(); }
    else {
      v.respawnT = this.mode.respawn;
      const lim = this.mode.killLimit;
      if (this.mode.teams && a && a !== v) { this.score[a.team] = (this.score[a.team] || 0) + 1; if (this.score[a.team] >= lim) this._endMatch(a.team); }
      else if (!this.mode.teams && a && a.kills >= lim) this._endMatch(a.id);
    }
    this._sendMeta(true);
  }

  _explode(owner, p) {
    this.events.push(['boom', owner.id, r2(p[0]), r2(p[1]), r2(p[2])]);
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
      if (dmg > 1) this._damage(owner, v, 'body', dmg, 'm67', p);
    }
    this._heard(owner, 60, p);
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
    // weit weg von Gegnern und nicht in ihrer Sicht
    let best = null, bs = -Infinity;
    for (const s of list) {
      let score = Math.random() * 3;
      let minD = 99;
      for (const o of this.ents.values()) {
        if (!o.alive || o === e) continue;
        if (dist(o.pos, s.p) < 1.5) score -= 200;   // nie in jemandem spawnen
        if (this.mode.teams && o.team === e.team) continue;
        const d = dist(o.pos, s.p);
        if (d < 8) score -= 60;
        minD = Math.min(minD, d);
        if (d < 30 && this.M.sightClear([o.pos[0], o.pos[1] + EYE[o.st], o.pos[2]], [s.p[0], s.p[1] + 1.4, s.p[2]])) score -= 25;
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
    e.lastHit = {};
    if (e.bot) { e.path = []; e.goal = null; e.target = null; e.lastKnown = null; e.seenT = 0; e.holdT = 0; e.crouchHold = false; e.w = e.wantW; e.ammo = e.w === 1 ? WD.ak74m.magSize : WD.g17.magSize; e.reloadT = 0; e.coverT = 0; e.nadeThrown = false; e.coverTried = false; e.hurtCover = false; e.chkPos = null; e.stuckN = 0; e.burst = 0; e.nextShot = this.time + 0.4; e.fl = 0; }
    this.events.push(['spawn', e.id, e.sp, r2(e.pos[0]), r2(e.pos[1]), r2(e.pos[2]), r2(e.yaw)]);
  }

  // ---------------------------------------------------------------- Runden
  _startRound(first = false) {
    if (first) { this.resetMatch(); }
    this.round++;
    if (this.round === this.mode.swap + 1 && !this.swapped) { this.swapped = true; this._msg('SEITENWECHSEL'); }
    this.phase = 'prep';
    this.phaseT = this.mode.prep;
    this.secure = { A: 0, B: 0 };
    this.objective = null;
    this.roundWinner = null;
    this._bnades = [];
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
    this._msg(`${TEAM_NAME[winner]} GEWINNT DIE RUNDE`, `${why} · ${TEAM_NAME.A} ${this.score.A} : ${this.score.B} ${TEAM_NAME.B}`);
    this.events.push(['round', winner]);
    if (this.score[winner] >= this.mode.win) { this._endMatch(winner); }
    this._sendMeta(true);
  }

  _endMatch(winner) {
    if (this.phase === 'end') return;
    this.phase = 'end';
    this.phaseT = 12;
    const w = typeof winner === 'string' ? TEAM_NAME[winner] : (this.ents.get(winner)?.name || null);
    this._msg(w ? `${w} GEWINNT DAS SPIEL` : 'UNENTSCHIEDEN', 'Neues Spiel in 12 Sekunden');
    this.events.push(['match', winner ?? 0]);
  }

  _msg(title, sub = '') { this.events.push(['msg', title, sub]); }

  // ---------------------------------------------------------------- Takt (20 Hz)
  tick() {
    const T = this.time;
    const dt = Math.min(0.2, this.lastT === undefined ? TICK : T - this.lastT);
    this.lastT = T;
    if (this.humanCount() === 0) { this.events.length = 0; return; }
    this._phases(dt);
    for (const e of this.ents.values()) if (e.bot) this._bot(e, dt);
    if (this._bnades && this._bnades.length) {
      this._bnades = this._bnades.filter((n) => {
        if (T < n.t) return true;
        if (this.phase === 'live' && this.ents.has(n.owner.id)) this._explode(n.owner, n.p);
        return false;
      });
    }
    this._objectives(dt);
    this._snapshot(T);
    this.metaT -= dt;
    if (this.metaT <= 0) this._sendMeta();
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
        if (M.teams) this._endMatch(this.score.A === this.score.B ? null : this.score.A > this.score.B ? 'A' : 'B');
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
      if (users.length) this.secure[o.id] += dt;
      else this.secure[o.id] = Math.max(0, this.secure[o.id] - dt * 3);
      if (this.secure[o.id] !== before) this.events.push(['sec', o.id, r2(this.secure[o.id] / this.M.SECURE_TIME)]);
      if (this.secure[o.id] >= this.M.SECURE_TIME) { this._endRound(att, `Ziel ${o.id} gesichert`); return; }
    }
  }

  _snapshot(T) {
    const e = [];
    for (const x of this.ents.values()) {
      if (!x.alive) continue;
      e.push([x.id, r2(x.pos[0]), r2(x.pos[1]), r2(x.pos[2]), r2(x.yaw), r2(x.pitch), x.st, r2(x.lean), x.w, x.fl, Math.round(x.hp)]);
    }
    const msg = JSON.stringify({ t: 's', T: r3(T), e, ev: this.events.length ? this.events : undefined });
    this.events = [];
    for (const c of this.conns.keys()) c.send(msg);
  }

  _sendMeta(force = false) {
    this.metaT = 0.5;
    const list = [...this.ents.values()].map((e) => [e.id, e.name, e.team, e.bot ? 1 : 0, e.kills, e.deaths, e.alive ? 1 : 0, e.score, e.ping]);
    const msg = JSON.stringify({ t: 'm', mode: this.modeId, ph: this.phase, tl: Math.max(0, Math.round(this.phaseT)), sc: this.score, rn: this.round,
      att: this.modeId === 'rounds' ? this.attackers() : null, list, force: force ? 1 : 0 });
    for (const c of this.conns.keys()) c.send(msg);
  }

  // Geraeusch: Bots in der Naehe werden aufmerksam
  _heard(src, radius, at = null) {
    const p = at || src.pos;
    for (const b of this.ents.values()) {
      if (!b.bot || !b.alive || b === src || (this.mode.teams && b.team === src.team)) continue;
      if (dist(b.pos, p) > radius) continue;
      b.alertT = 5;
      if (!b.target) { b.lastKnown = p.slice(); b.lookYaw = yawTo(b.pos, p); }
    }
  }

  // ---------------------------------------------------------------- Bot-Gehirn
  _nearestNode(p) {
    let best = -1, bd = Infinity;
    this.g.nodes.forEach((n, i) => {
      if (Math.abs(n.p[1] - p[1]) > 0.9) return;
      const d = dist2(n.p, p);
      if (d < bd && (d < 1 || this.M.walkClear([p[0], p[1] + 0.8, p[2]], [n.p[0], n.p[1] + 0.8, n.p[2]]))) { bd = d; best = i; }
    });
    return best;
  }

  // Notfall gegen Haenger: auf den naechsten Wegpunkt setzen (auch ohne freie Sicht)
  _snapToNode(b) {
    let best = -1, bd = Infinity;
    this.g.nodes.forEach((n, i) => { if (Math.abs(n.p[1] - b.pos[1]) > 1.2) return; const d = dist2(n.p, b.pos); if (d < bd) { bd = d; best = i; } });
    if (best >= 0) b.pos = [...this.g.nodes[best].p];
    b.path = []; b.goal = null; b.blockN = 0; b.stuckN = 0; b.chkPos = null;
  }

  _goTo(b, nodeIdx) {
    const from = this._nearestNode(b.pos);
    if (from < 0 || nodeIdx < 0) { b.path = []; return false; }
    const path = from === nodeIdx ? [from] : astar(this.g, from, nodeIdx);
    if (!path || !path.length) { b.path = []; return false; }
    // Startknoten weglassen (sonst laeuft der Bot erst zurueck), wenn der naechste Knoten direkt frei erreichbar ist
    if (path.length > 1) {
      const n1 = this.g.nodes[path[1]].p;
      if (Math.abs(n1[1] - b.pos[1]) < 0.5 && this.M.walkClear([b.pos[0], b.pos[1] + 0.45, b.pos[2]], [n1[0], n1[1] + 0.45, n1[2]])
        && this.M.walkClear([b.pos[0], b.pos[1] + 1.3, b.pos[2]], [n1[0], n1[1] + 1.3, n1[2]])) path.shift();
    }
    b.path = path;
    b.goal = nodeIdx;
    b.stuckT = 0; b.chkPos = null; b.stuckN = 0; b.blockN = 0;
    return true;
  }

  _nodesIn(box, pad = 0) { const out = []; this.g.nodes.forEach((n, i) => { if (inBox(n.p, box, pad)) out.push(i); }); return out; }
  _nodesNear(p, r, y) { const out = []; this.g.nodes.forEach((n, i) => { if (Math.abs(n.p[1] - y) < 0.5 && dist2(n.p, p) < r) out.push(i); }); return out; }

  _objCenter(o) { return [(o.min[0] + o.max[0]) / 2, o.min[1] + 0.5, (o.min[2] + o.max[2]) / 2]; }

  _chooseGoal(b) {
    if (this.modeId === 'rounds') {
      const obj = this.M.OBJECTIVES.find((o) => o.id === (this._botPlan?.obj || 'A')) || this.M.OBJECTIVES[0];
      if (b.team === this.attackers()) {
        const inside = this._nodesIn(obj, 0.2);
        return inside.length ? pick(inside) : this._nearestNode(this._objCenter(obj));
      }
      // Verteidiger: auf beide Ziele verteilen, Positionen in der Naehe halten
      const my = this.M.OBJECTIVES[b.id % this.M.OBJECTIVES.length];
      const c = this._objCenter(my);
      const near = this._nodesNear(c, 11, c[1]);
      return near.length ? pick(near) : this._nearestNode(c);
    }
    if (b.lastKnown && Math.random() < 0.6) { const n = this._nearestNode(b.lastKnown); if (n >= 0) return n; }
    return Math.floor(Math.random() * this.g.nodes.length);
  }

  // Deckung: naechster Knoten ausser Sicht des Gegners (Weg nicht zu weit)
  _takeCover(b, from) {
    const eyeF = [from[0], from[1] + 1.6, from[2]], chestF = [from[0], from[1] + 1.0, from[2]];
    const c = [];
    this.g.nodes.forEach((n, i) => {
      if (Math.abs(n.p[1] - b.pos[1]) > 0.6) return;
      const d = dist2(n.p, b.pos);
      if (d < 1.5 || d > 14) return;
      c.push([d, i]);
    });
    c.sort((x, y) => x[0] - y[0]);
    let tried = 0;
    for (const [, i] of c) {
      const p = this.g.nodes[i].p;
      if (this.M.sightClear(eyeF, [p[0], p[1] + 1.0, p[2]]) || this.M.sightClear(chestF, [p[0], p[1] + 1.5, p[2]])) continue;
      if (++tried > 4) break;
      if (this._goTo(b, i) && b.path.length && b.path.length <= 7) return true;
      b.path = [];
    }
    return false;
  }

  _botNade(b, T) {
    const tp = b.lastKnown;
    if (!tp || b.nadeThrown || b.nades >= 1) return false;
    const d2 = dist2(b.pos, tp);
    if (d2 < 9 || d2 > 26) return false;
    for (const o of this.ents.values()) if (o.alive && o !== b && this.mode.teams && o.team === b.team && dist(o.pos, tp) < 7) return false;
    const eye = [b.pos[0], b.pos[1] + EYE[b.st] - 0.1, b.pos[2]];
    const goal = [tp[0], tp[1] + 0.15, tp[2]];
    for (const tf of [0.9, 1.25, 1.7]) {
      const v = [(goal[0] - eye[0]) / tf, (goal[1] - eye[1] + 4.905 * tf * tf) / tf, (goal[2] - eye[2]) / tf];
      if (Math.hypot(...v) > 24) continue;
      let prev = eye, ok = true;
      const steps = Math.ceil(tf / 0.05);
      for (let i = 1; i <= steps && ok; i++) {
        const t = (i * tf) / steps;
        const q = [eye[0] + v[0] * t, eye[1] + v[1] * t - 4.905 * t * t, eye[2] + v[2] * t];
        if (i === steps) q[1] = Math.max(q[1], goal[1]);
        if (!this.M.bulletClear(prev, q)) ok = false;
        prev = q;
      }
      if (!ok) continue;
      b.nades++; b.nadeThrown = true;
      const fu = r2(tf + 1.2);
      this.events.push(['nade', b.id, ...eye.map(r2), ...v.map(r2), fu]);
      (this._bnades = this._bnades || []).push({ t: T + tf + 1.2, owner: b, p: goal });
      b.lastKnown = null;
      return true;
    }
    return false;
  }

  // Bewegung entlang des Pfads; Rueckgabe: ob sich der Bot bewegt hat
  _follow(b, dt, T, run) {
    const n = this.g.nodes[b.path[0]];
    if (!n) { b.path = []; return; }
    const dx = n.p[0] - b.pos[0], dz = n.p[2] - b.pos[2];
    const dh = Math.hypot(dx, dz);
    const sp = (run ? 4.1 : 2.4) * dt;
    b.st = 0;
    if (run) b.fl |= 2;
    if (dh <= sp + 0.05) {
      b.pos = [n.p[0], n.p[1], n.p[2]];
      b.path.shift();
      b.blockN = 0;
    } else {
      const k = sp / dh;
      const np = [b.pos[0] + dx * k, b.pos[1] + (n.p[1] - b.pos[1]) * Math.min(1, k * 1.05), b.pos[2] + dz * k];
      // Sicherheitsnetz: nie durch Waende laufen
      if (this.M.walkClear([b.pos[0], b.pos[1] + 0.45, b.pos[2]], [np[0], np[1] + 0.45, np[2]]) && this.M.walkClear([b.pos[0], b.pos[1] + 1.3, b.pos[2]], [np[0], np[1] + 1.3, np[2]])) {
        b.pos = np; b.blockN = 0;
      } else if (++b.blockN > 10) { this._snapToNode(b); return; }
      b.yaw += Math.max(-7 * dt, Math.min(7 * dt, wrap(Math.atan2(-dx, -dz) - b.yaw)));
    }
    b.pitch *= 0.85;
    // Haenger erkennen: 1,2 s kaum Fortschritt -> neu planen, beim zweiten Mal neues Ziel
    b.chkT += dt;
    if (b.chkT >= 1.2) {
      b.chkT = 0;
      if (b.chkPos && dist2(b.chkPos, b.pos) < 0.3 && b.path.length) {
        if (++b.stuckN >= 2) { this._snapToNode(b); b.holdT = 0.3; } else if (b.goal != null) this._goTo(b, b.goal);
      } else b.stuckN = 0;
      b.chkPos = b.pos.slice();
    }
    const indoor = this.M.isIndoor(b.pos[0], b.pos[1] + 1, b.pos[2]);
    if (indoor && b.id % 3 === 0) b.fl |= 4; else b.fl &= ~4;
  }

  _bot(b, dt) {
    if (!b.alive) return;
    this._botThink(b, dt);
    const T = this.time;
    b.hist.push([T, b.pos[0], b.pos[1], b.pos[2], b.st]);
    while (b.hist.length && b.hist[0][0] < T - 1) b.hist.shift();
  }

  _botThink(b, dt) {
    if (this.phase === 'prep' || this.phase === 'end') { b.fl = 0; return; }
    if (this.modeId === 'rounds' && this.phase !== 'live') { b.fl = 0; return; }
    const T = this.time;
    const wd = b.w === 1 ? WD.ak74m : WD.g17;
    b.alertT = Math.max(0, b.alertT - dt);
    // --- Nachladen
    if (b.reloadT > 0) { b.reloadT -= dt; if (b.reloadT <= 0) { b.ammo = wd.magSize; b.coverTried = false; } }
    else if (!b.target && b.ammo < wd.magSize * 0.5) b.reloadT = b.w === 1 ? 2.3 : 1.8;
    // --- Wahrnehmung (alle 0.15 s)
    b.senseT = (b.senseT || 0) - dt;
    if (b.senseT <= 0) {
      b.senseT = 0.15;
      const eye = [b.pos[0], b.pos[1] + EYE[b.st], b.pos[2]];
      let best = null, bd = Infinity, headOnly = false;
      for (const o of this.ents.values()) {
        if (!o.alive || o === b || (this.mode.teams && o.team === b.team)) continue;
        const d = dist(o.pos, b.pos);
        const lit = (o.fl & 4) !== 0;
        const indoor = this.M.isIndoor(o.pos[0], o.pos[1] + 1, o.pos[2]);
        let range = lit ? 42 : indoor ? 17 : 27;
        if (o.st === 1) range *= 0.8; if (o.st === 2) range *= 0.55;
        if (T - (o.lastShotT || -9) < 1.5) range = 50;
        if (d > range) continue;
        const ang = Math.abs(wrap(yawTo(b.pos, o.pos) - b.yaw));
        if (ang > (b.alertT > 0 || b.target ? 1.9 : 1.15) && d > 2.5) continue;
        const tgt = [o.pos[0], o.pos[1] + CHEST[o.st], o.pos[2]];
        const head = [o.pos[0], o.pos[1] + EYE[o.st] + 0.05, o.pos[2]];
        // sehen UND freie Schussbahn (nicht durch Waende zielen)
        const okC = this.M.sightClear(eye, tgt) && this.M.bulletClear(eye, tgt);
        const okH = !okC && this.M.sightClear(eye, head) && this.M.bulletClear(eye, head);
        if (!okC && !okH) continue;
        if (d < bd) { bd = d; best = o; headOnly = okH; }
      }
      if (best) {
        if (b.target !== best.id) {
          // kurz nach dem letzten Sichtkontakt reagiert der Bot schneller
          b.target = best.id; b.seenT = 0;
          b.reactT = (0.35 + Math.random() * 0.45) / b.skill * (T - b.lastSeenT < 2.5 ? 0.45 : 1);
        }
        b.aimHead = headOnly;
        b.lastKnown = best.pos.slice();
        b.lostT = 0;
      } else if (b.target) {
        b.lostT += 0.15;
        if (b.lostT > 0.6) { b.target = null; b.alertT = Math.max(b.alertT, 3); }
      }
    }
    const tgt = b.target ? this.ents.get(b.target) : null;
    if (tgt && !tgt.alive) b.target = null;
    b.fl &= ~(16 | 2);   // use, sprint zuruecksetzen
    const turn = (want, rate) => { b.yaw += Math.max(-rate * dt, Math.min(rate * dt, wrap(want - b.yaw))); };

    // --- Deckung (Nachladen, schwer verletzt)
    if (b.coverT > 0) {
      b.coverT -= dt;
      if (b.path.length) { this._follow(b, dt, T, true); return; }
      const close = b.target && tgt && dist2(b.pos, tgt.pos) < 7;
      if (!close) {
        b.st = 1;
        if (b.lastKnown) turn(yawTo(b.pos, b.lastKnown), 3);
        b.pitch *= 0.9;
        return;
      }
      b.coverT = 0;   // Gegner steht direkt davor: kaempfen
    }

    if (b.target && tgt) {
      // --- Kampf: stehen bleiben (oft ducken), seitlich pendeln, drehen, schiessen
      b.seenT += dt;
      b.lastSeenT = T;
      b.path = [];
      const D = dist2(b.pos, tgt.pos);
      if (b.reloadT > 0 && !b.coverTried) {
        b.coverTried = true;
        if (D > 5 && Math.random() < 0.7 && this._takeCover(b, tgt.pos)) { b.coverT = 3 + Math.random() * 2; return; }
      }
      if (b.hp < 40 && !b.hurtCover) {
        b.hurtCover = true;
        if (Math.random() < 0.6 && this._takeCover(b, tgt.pos)) { b.coverT = 3 + Math.random() * 3; return; }
      }
      if (b.crouchHold === false && Math.random() < 0.02) b.crouchHold = Math.random() < 0.45;
      b.st = b.crouchHold ? 1 : 0;
      const want = yawTo(b.pos, tgt.pos);
      turn(want, 5.5);
      // Ausweichen: kleine Schritte zur Seite, nie weit vom Standort weg und nie in Waende
      if (!b.crouchHold && D > 6 && b.reactT <= 0.2) {
        b.strafeT -= dt;
        if (b.strafeT <= 0) { b.strafeT = 0.6 + Math.random() * 1.2; b.strafeDir = Math.random() < 0.5 ? -1 : 1; }
        const step = b.strafeDir * 1.3 * dt;
        if (Math.abs(b.strafeOff + step) < 1.1) {
          const nx = b.pos[0] + Math.cos(want) * step * -1, nz = b.pos[2] + Math.sin(want) * step;
          const np = [nx, b.pos[1], nz];
          if (this.M.walkClear([b.pos[0], b.pos[1] + 0.45, b.pos[2]], [np[0], np[1] + 0.45, np[2]]) && this.M.walkClear([b.pos[0], b.pos[1] + 1.3, b.pos[2]], [np[0], np[1] + 1.3, np[2]])) { b.pos = np; b.strafeOff += step; }
          else b.strafeDir *= -1;
        }
      }
      const eyeY = b.pos[1] + EYE[b.st], ty = tgt.pos[1] + (b.aimHead ? EYE[tgt.st] : CHEST[tgt.st]);
      b.pitch = Math.atan2(ty - eyeY, dist2(b.pos, tgt.pos));
      b.reactT -= dt;
      if (b.reloadT <= 0 && b.ammo > 0 && b.reactT <= 0 && Math.abs(wrap(want - b.yaw)) < 0.18 && T >= b.nextShot) this._botShoot(b, tgt, T);
      return;
    }
    b.crouchHold = false;
    b.strafeOff = 0;
    // --- Granate auf zuletzt gesehene Stelle (selten, einmal pro Leben)
    if (!b.nadeThrown && b.lastKnown && T - b.lastSeenT > 0.8 && T - b.lastSeenT < 5 && Math.random() < 0.03) this._botNade(b, T);
    // --- kein Ziel: zuletzt bekannte Stelle, Ziel des Modus oder Streife
    if (b.lastKnown && b.alertT > 0 && !b.path.length) {
      const n = this._nearestNode(b.lastKnown);
      if (n >= 0) this._goTo(b, n);
      b.lastKnown = null;
    }
    if (!b.path.length) {
      b.holdT -= dt;
      const att = this.modeId === 'rounds' && b.team === this.attackers();
      const obj = att ? this.M.OBJECTIVES.find((o) => o.id === this._botPlan?.obj) : null;
      if (obj && inBox(b.pos, obj, 0.3)) {
        b.fl |= 16;            // Ziel sichern
        b.st = 1;
        b.yaw += Math.sin(T * 0.7 + b.id) * dt * 0.6;
        return;
      }
      if (b.holdT > 0) {
        // Position halten und Ecken beobachten
        b.st = this.modeId === 'rounds' && !att ? 1 : 0;
        if (b.lookYaw !== undefined && b.alertT > 0) turn(b.lookYaw, 3);
        else b.yaw += Math.sin(T * 0.4 + b.id * 2) * dt * 0.7;
        b.pitch *= 0.9;
        return;
      }
      if (!this._goTo(b, this._chooseGoal(b))) { b.holdT = 1; return; }
      b.holdT = this.modeId === 'rounds' && !att ? 8 + Math.random() * 14 : 1 + Math.random() * 3;
      if (!b.path.length) return;
    }
    // --- dem Pfad folgen
    const run = b.alertT > 0 || (this.modeId === 'rounds' && this.phaseT > this.mode.roundTime - 25);
    this._follow(b, dt, T, run);
  }

  _botShoot(b, t, T) {
    const wid = b.w === 1 ? 'ak74m' : 'g17';
    const d = WD[wid];
    // Feuerstoesse: AK 3-5 Schuss, dann Pause; Glock einzeln
    if (wid === 'ak74m') {
      if (b.burst <= 0) b.burst = 3 + Math.floor(Math.random() * 3);
      b.burst--;
      b.nextShot = T + 60 / d.rpm + (b.burst === 0 ? 0.35 + Math.random() * 0.5 : 0.01);
    } else b.nextShot = T + 0.28 + Math.random() * 0.4;
    b.lastShotT = T;
    if (--b.ammo <= 0) { b.ammo = 0; b.reloadT = wid === 'ak74m' ? 2.3 : 1.8; b.coverTried = false; b.burst = 0; }
    const eye = [b.pos[0], b.pos[1] + EYE[b.st] - 0.08, b.pos[2]];
    const aim = [t.pos[0], t.pos[1] + (b.aimHead ? EYE[t.st] : CHEST[t.st]), t.pos[2]];
    const D = dist(eye, aim);
    const moving = t.hist.length > 2 ? Math.min(1, dist2(t.hist[t.hist.length - 1].slice(1), t.hist[Math.max(0, t.hist.length - 6)].slice(1)) / 1.2) : 0;
    let p = 0.62 - D * 0.011 - moving * 0.18 - (t.st === 1 ? 0.07 : t.st === 2 ? 0.16 : 0) - Math.abs(t.lean) * 0.1 + Math.min(0.2, b.seenT * 0.06);
    if (wid === 'ak74m' && b.burst < 2) p -= 0.08;
    p = Math.max(0.06, Math.min(0.8, p * b.skill));
    const hit = Math.random() < p && this.M.bulletClear(eye, aim);
    let end;
    if (hit) {
      const r = Math.random();
      const part = r < 0.1 ? 'head' : r < 0.52 ? 'chest' : r < 0.74 ? 'body' : r < 0.88 ? 'arm' : 'leg';
      const mult = part === 'head' ? d.headMult : part === 'arm' || part === 'leg' ? d.limbMult : part === 'chest' ? d.armorMult : 1;
      end = aim;
      this.events.push(['shot', b.id, b.w, ...eye.map(r2), ...end.map(r2)]);
      this._damage(b, t, part, d.damage * mult * 0.85, wid, eye);
    } else {
      // knapp vorbei: Punkt neben dem Ziel, weiter hinaus verlaengert, aber an Waenden gestoppt
      const off = [(Math.random() - 0.5) * 1.6, (Math.random() - 0.3) * 1.0, (Math.random() - 0.5) * 1.6];
      const m = [aim[0] + off[0] - eye[0], aim[1] + off[1] - eye[1], aim[2] + off[2] - eye[2]];
      const l = Math.hypot(...m) || 1;
      end = [eye[0] + (m[0] / l) * (D + 25), eye[1] + (m[1] / l) * (D + 25), eye[2] + (m[2] / l) * (D + 25)];
      const fh = this.M.firstHit(eye, end);
      if (fh >= 0) end = [eye[0] + (end[0] - eye[0]) * fh, eye[1] + (end[1] - eye[1]) * fh, eye[2] + (end[2] - eye[2]) * fh];
      this.events.push(['shot', b.id, b.w, ...eye.map(r2), ...end.map(r2)]);
    }
    this._heard(b, 40);
  }
}
