// Bot-Gehirn (laeuft im Cloudflare-Worker und offline im Browser, keine three.js-Abhaengigkeit).
// Room.js haelt nur duenne Aufrufe: bots.tick / spawn / hurt / noise / onState / onShot / onKill ...
//
//  1. HOEREN      noise() -> Geraeusch mit Art, Ort, Lautstaerke, Verursacher. Pegel faellt mit der Entfernung, Waende und Stockwerke
//                 daempfen, Schall geht auch um Ecken (Wegenetz). Der Bot bekommt nur eine ungefaehre Stelle (Unschaerfe waechst).
//  2. REAKTION    Verdacht steigt und faellt; innehalten, Kopf drehen, lauschen, leise nachsehen, Winkel halten, absuchen.
//  3. TEAM        Meldungen an Mitspieler (mit Verzoegerung), Aufteilen auf Wege und Rollen, Deckung, Rueckzug.
//  4. KAMPF       wie bisher (Reaktionszeit und Trefferwahrscheinlichkeit unveraendert).
import WD from '../data/weapons.json';
import { inBox } from './collide.js';

let WEAPON_IDS = [], GUN_LADDER = [], falloffMul = () => 1;
export function configureBots(K) { WEAPON_IDS = K.WEAPON_IDS; GUN_LADDER = K.GUN_LADDER; falloffMul = K.falloffMul; }

const EYE = [1.67, 0.95, 0.36], CHEST = [1.3, 0.78, 0.28];
const r2 = (v) => Math.round(v * 100) / 100;
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const dist2 = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const yawTo = (from, to) => Math.atan2(-(to[0] - from[0]), -(to[2] - from[2]));
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const rnd = (a, b) => a + Math.random() * (b - a);
const rndInt = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const wnum = (id) => WEAPON_IDS.indexOf(id);
const gauss = () => Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random());
const log10 = Math.log10;

// Einstellungen. Jeder Raum hat eine eigene Kopie (room.bots.cfg), die Tests zum Vergleichen vorher/nachher umschalten.
export const BOTS_CFG = {
  hear: true,       // echte Geraeusche (aus = alter Zustand: nur Schuesse/Explosionen, auf den Meter genau, durch Waende)
  search: true,     // verlorene Gegner und Geraeusche systematisch absuchen
  callouts: true,   // Mitspieler melden Gehoertes und Gesehenes weiter
  budget: 10,       // Hoer-Pruefungen mit Strahlen je Takt (Rechenzeit gleichmaessig verteilen; Infinity = sofort)
  spread: true,     // Aufteilen auf Wege (Rollen, Spuren, verteilte Ziele)
  cover: true,      // Deckung/Winkel halten, Rueckzug nach Verlust
};

// Wie weit hoeren Bots einen Schuss (m, im Freien)
export const HEAR = { pistol: 34, smg: 38, ar: 42, lmg: 48, shotgun: 45, sniper: 55 };

// Kampfverhalten der Bots je Waffenklasse: bevorzugte Distanz (near..far), Reichweite, Salven, Pausen, Treffergenauigkeit
export const BOT_PROF = {
  pistol: { near: 2.5, far: 13, reach: 38, burst: [1, 1], gap: [0.28, 0.6], pause: [0.1, 0.3], a0: 0.62, kd: 0.012, reload: 1.7 },
  smg: { near: 2, far: 10, reach: 30, burst: [4, 8], gap: [0, 0], pause: [0.3, 0.7], a0: 0.62, kd: 0.015, reload: 2.0 },
  shotgun: { near: 1.5, far: 7, reach: 20, burst: [1, 1], gap: [0.9, 1.5], pause: [0, 0], a0: 0.7, kd: 0, reload: 3.0 },
  ar: { near: 5, far: 22, reach: 65, burst: [3, 6], gap: [0, 0], pause: [0.3, 0.8], a0: 0.6, kd: 0.009, reload: 2.3 },
  lmg: { near: 7, far: 28, reach: 75, burst: [8, 14], gap: [0, 0], pause: [0.5, 1.1], a0: 0.55, kd: 0.008, reload: 4.2 },
  sniper: { near: 14, far: 40, reach: 110, burst: [1, 1], gap: [1.4, 2.6], pause: [0, 0], a0: 0.8, kd: 0.004, reload: 3.0 },
  knife: { near: 0, far: 1.2, reach: 2.0, burst: [1, 1], gap: [0.6, 0.9], pause: [0, 0], a0: 0.7, kd: 0, reload: 0 },
};
// Hauptwaffen der Bots (Gewicht)
const BOT_POOL = [['ak74m', 3], ['ar15', 3], ['pp19', 3], ['saiga', 1.6], ['rpk16', 1.3], ['sv98', 1.1], ['g17', 0.5], ['deagle', 0.6]];
const BOT_WALK = 3.4, BOT_RUN = 5.5, BOT_ACC = 11;

// ------------------------------------------------------------------ Charaktere
// ear: Gehoer in dB, sens: Verdachts-Zuwachs, freeze: Zeit zum Innehalten, speed: Tempo beim leisen Nachsehen (Anteil Gehtempo),
// peek: Winkel-Halten, decay: Verdacht faellt je s, invest: ab welchem Verdacht der Bot nachsieht, rush: ab welchem Verdacht er hinrennt
const CHAR = {
  careful: { n: 'vorsichtig', ear: 2.5, sens: 1.25, freeze: [0.55, 1.1], speed: 0.62, peek: [1.6, 3.4], decay: 0.05, invest: 0.45, rush: 9, hold: 1.4, rt: 1.1, cover: 0.55, crouch: 0.7 },
  rush: { n: 'stuermisch', ear: -2, sens: 0.8, freeze: [0.12, 0.35], speed: 1.0, peek: [0.3, 0.8], decay: 0.12, invest: 0.22, rush: 0.5, hold: 0.6, rt: 0.85, cover: 0.1, crouch: 0.1 },
  tactic: { n: 'Stratege', ear: 0.5, sens: 1.0, freeze: [0.3, 0.75], speed: 0.8, peek: [1.0, 2.2], decay: 0.08, invest: 0.35, rush: 0.8, hold: 1.0, rt: 1.0, cover: 0.35, crouch: 0.4 },
};
const CHAR_POOL = [['careful', 0.34], ['rush', 0.3], ['tactic', 0.36]];

// ------------------------------------------------------------------ Geraeusche
// r = hoerbar bis ... m im Freien bei normalem Gehoer (Pegel am Ohr = 20*log10(r / Entfernung) dB ueber der Hoerschwelle)
// g = Verdachts-Zuwachs bei voller Deutlichkeit
// Hoerweite in m aus Grundwert r0, Gehoer-Bonus (dB) und Daempfung (dB): r0 * 10^((Bonus - Daempfung) / 20)
export const hearRadius = (r0, bonusDb = 0, occDb = 0) => r0 * 10 ** ((bonusDb - occDb) / 20);
export const WALL_LOSS_DB = 8;
export const NOISE = {
  step_sneak: { r: 4.5, g: 0.16 }, step_crouch: { r: 6, g: 0.18 }, step_walk: { r: 11, g: 0.26 }, step_run: { r: 19, g: 0.34 }, step_prone: { r: 3, g: 0.1 },
  slide: { r: 15, g: 0.3 }, jump: { r: 8, g: 0.2 }, land: { r: 13, g: 0.3 },
  reload: { r: 10, g: 0.28 }, switch: { r: 6, g: 0.18 }, knife: { r: 3, g: 0.15 },
  shot: { r: 42, g: 0.7 }, crack: { r: 18, g: 0.55 }, impact: { r: 12, g: 0.3 },
  explosion: { r: 95, g: 0.95 }, nade: { r: 7, g: 0.25 },
  glass: { r: 32, g: 0.5 }, bottle: { r: 20, g: 0.4 }, radio: { r: 14, g: 0.3 }, door: { r: 14, g: 0.3 },
  fall: { r: 18, g: 0.45 }, body: { r: 10, g: 0.3 }, secure: { r: 12, g: 0.25 },
  custom: { r: 20, g: 0.4 },
};
const QUIET = new Set(['step_sneak', 'step_crouch', 'step_walk', 'step_run', 'step_prone', 'slide', 'jump', 'land', 'reload', 'switch', 'secure']);
const WALL_DB = 8;     // je durchschlagener Wand/Decke
// Untergrund: dB zum Schritt-Geraeusch
const SURF_DB = { metal: 4, iron: 4, planks: 3, gravel: 2.5, rubble: 3.5, grass: -4, cobble: 0.5, linoleum: -1 };

// ------------------------------------------------------------------ Wegenetz-Helfer (Kartenweit zwischengespeichert)
const GC = new WeakMap();
const gkey = (ix, iz) => (ix + 128) * 256 + (iz + 128);
function gridOf(g) {
  let c = GC.get(g);
  if (c) return c;
  c = { cell: 6, map: new Map(), df: new Map() };
  g.nodes.forEach((n, i) => {
    const k = gkey(Math.floor(n.p[0] / c.cell), Math.floor(n.p[2] / c.cell));
    const l = c.map.get(k);
    if (l) l.push(i); else c.map.set(k, [i]);
  });
  GC.set(g, c);
  return c;
}
function nodesAround(g, x, z, rings) {
  const c = gridOf(g), ix = Math.floor(x / c.cell), iz = Math.floor(z / c.cell), out = [];
  for (let a = -rings; a <= rings; a++) for (let b = -rings; b <= rings; b++) { const l = c.map.get(gkey(ix + a, iz + b)); if (l) for (const i of l) out.push(i); }
  return out;
}

class Heap {
  constructor() { this.k = []; this.v = []; }
  get size() { return this.k.length; }
  push(key, val) {
    const k = this.k, v = this.v;
    let i = k.length;
    k.push(key); v.push(val);
    while (i > 0) { const p = (i - 1) >> 1; if (k[p] <= key) break; k[i] = k[p]; v[i] = v[p]; i = p; }
    k[i] = key; v[i] = val;
  }
  pop() {
    const k = this.k, v = this.v, rk = k[0], rv = v[0], lk = k.pop(), lv = v.pop(), n = k.length;
    if (n) {
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= n) break;
        if (c + 1 < n && k[c + 1] < k[c]) c++;
        if (k[c] >= lk) break;
        k[i] = k[c]; v[i] = v[c]; i = c;
      }
      k[i] = lk; v[i] = lv;
    }
    return [rk, rv];
  }
}

// kuerzeste Wege von einem Knoten zu allen anderen (fuer Schall um Ecken), je Knoten einmal berechnet
function distField(g, src) {
  const c = gridOf(g);
  let f = c.df.get(src);
  if (f) return f;
  f = new Float64Array(g.nodes.length).fill(Infinity);
  f[src] = 0;
  const h = new Heap();
  h.push(0, src);
  while (h.size) {
    const [d, u] = h.pop();
    if (d > f[u]) continue;
    for (const { to, c: w } of g.nodes[u].e) { const nd = d + w; if (Number.isFinite(nd) && nd < f[to] - 1e-9) { f[to] = nd; h.push(nd, to); } }
  }
  c.df.set(src, f);
  return f;
}

// Wegsuche (A*). mult (optional): Zusatzkosten je Knoten (Spuren der Mitspieler), Kosten = Kante * (1 + mult[Zielknoten])
function astar(g, from, to, mult = null) {
  const n = g.nodes.length;
  const cost = new Float64Array(n).fill(Infinity), prev = new Int32Array(n).fill(-1), done = new Uint8Array(n);
  cost[from] = 0;
  const goal = g.nodes[to].p;
  const h = new Heap();
  h.push(dist(g.nodes[from].p, goal), from);
  while (h.size) {
    const [, u] = h.pop();
    if (done[u]) continue;
    if (u === to) break;
    done[u] = 1;
    for (const { to: v, c } of g.nodes[u].e) {
      const nc = cost[u] + (mult ? c * (1 + mult[v]) : c);
      if (nc < cost[v]) { cost[v] = nc; prev[v] = u; h.push(nc + dist(g.nodes[v].p, goal), v); }
    }
  }
  if (cost[to] === Infinity) return null;
  const path = [];
  for (let v = to; v >= 0; v = prev[v]) path.unshift(v);
  return path;
}

function pickWeighted(list) {
  let r = Math.random() * list.reduce((s, [, w]) => s + w, 0);
  for (const [v, w] of list) { r -= w; if (r <= 0) return v; }
  return list[0][0];
}

// Untergrund-Daten je Karte (Boeden mit Material, Glasscherben am Boden)
const SURFS = new Map();
function surfaceDb(M, x, y, z) {
  let s = SURFS.get(M.ID);
  if (!s) {
    s = { floors: M.BOX_LIST.filter((b) => b.kind === 'floor' && b.col && b.mat !== 'ceiling'), glass: M.GLASS_LIST || [] };
    SURFS.set(M.ID, s);
  }
  let best = null, by = -Infinity;
  for (const f of s.floors) {
    if (x < f.min[0] || x > f.max[0] || z < f.min[2] || z > f.max[2]) continue;
    const top = f.max[1];
    if (top > y + 0.35 || top < y - 0.35 || top <= by) continue;
    by = top; best = f;
  }
  let db = best ? (SURF_DB[best.mat] || 0) : 0;
  for (const g of s.glass) if (x >= g.min[0] && x <= g.max[0] && z >= g.min[2] && z <= g.max[2] && Math.abs(g.min[1] - y) < 0.6) { db += 7; break; }
  return db;
}

// Bot-Felder eines neuen Spieler-Eintrags (von Room._newEnt gerufen)
// Schwierigkeit: Koennen (Treffer, Reaktion, Drehtempo, Gehoer) je Stufe. 1 = wie bisher und auf den oeffentlichen Servern.
export const BOT_LEVELS = [
  { id: 'leicht', name: 'Leicht', skill: [0.32, 0.5], nade: 0.12, text: 'Bots reagieren langsam und schießen oft vorbei.' },
  { id: 'normal', name: 'Normal', skill: [0.6, 1.0], nade: 0.3, text: 'So wie auf den öffentlichen Servern.' },
  { id: 'schwer', name: 'Schwer', skill: [1.0, 1.25], nade: 0.45, text: 'Bots treffen gut, hören mehr und werfen öfter Granaten.' },
  { id: 'profi', name: 'Profi', skill: [1.35, 1.7], nade: 0.6, text: 'Kaum Zeit zum Reagieren. Nur mit Deckung zu schaffen.' },
];
export const botLevelOf = (v) => { const n = v === null || v === '' ? NaN : Math.floor(Number(v)); return n >= 0 && n < BOT_LEVELS.length ? n : 1; };
export function initBotEnt(e, level = 1) {
  const LV = BOT_LEVELS[botLevelOf(level)];
  Object.assign(e, { path: [], goal: null, target: null, seenT: 0, reactT: 0, nextShot: 0, burst: 0, lastKnown: null, lostT: 0,
    stuckT: 0, holdT: 0, alertT: 0, skill: LV.skill[0] + Math.random() * (LV.skill[1] - LV.skill[0]), lookYaw: 0, crouchHold: false,
    ammo: 0, reloadT: 0, coverT: 0, lastSeenT: -99, strafeDir: 1, strafeT: 0, strafeOff: 0, chkT: 0, chkPos: null, stuckN: 0, nadeThrown: false,
    coverTried: false, hurtCover: false, aimHead: false, blockN: 0,
    // weiche Bewegung
    vx: 0, vz: 0, yawV: 0, walkSp: BOT_WALK * rnd(0.94, 1.06), runSp: BOT_RUN * rnd(0.94, 1.05), pauseT: 0, pauseYaw: 0, cutT: 0,
    nShots: 0, nadeLove: Math.random() < LV.nade, seenByT: 0, unstickN: 0, domId: null, main: 'ak74m',
    // Gehoer, Verdacht, Zustand
    ch: pickWeighted(CHAR_POOL), sus: 0, snd: null, sndNew: false, reactAt: 0, pendSnd: false, mode: 'patrol', modeT: 0, maskLv: 0, maskT: -99,
    spMul: 1, role: null, roleRound: -1, lastVel: [0, 0], calloutT: -99, lossT: -99, stunUntil: 0, invP: null, sup: 0, moveIntent: false });
  e.main = pickWeighted(BOT_POOL);
  e.w = wnum(e.main);
}

export class Bots {
  constructor(room) {
    this.room = room;
    this.cfg = { ...BOTS_CFG };
    this.nq = [];                // Geraeusche, die noch auf ihre Hoer-Pruefung warten
    this.q = [];                 // Funkmeldungen zwischen Bots (mit Verzoegerung)
    this.amb = [];               // Umgebungsgeraeusche (Radio, Fernseher): uebertoenen leise Geraeusche
    this.broken = new Set();     // zerschossene Scheiben, Flaschen, Radio
    this.blockers = (room.g && room.g.solid) || [];          // feste Moebel aus dem Wegenetz; setBlockers() ersetzt sie
    this.dbgOn = false; this.dbgNoise = []; this.dbgCalls = [];
    this.stat = { noises: 0, heard: 0, startle: 0, calls: 0, searches: 0, unstick: 0, falls: 0, retreat: 0, flank: 0 };
    const L = room.M.LIFE || {};
    if (L.radio) this.amb.push({ id: 'radio', p: L.radio.p, r: 10, db: 7, on: true });
    if (L.tv) this.amb.push({ id: 'tv', p: L.tv.p, r: 8, db: 6, on: true });
    this.reset();
    // Entwickler-Ansicht (nur im Browser, nur mit ?botdebug=1; im Worker und in Tests passiert nichts)
    try {
      if (typeof location !== 'undefined' && typeof document !== 'undefined' && /[?&]botdebug=1/.test(location.search)) {
        import('./botdebug.js').then((m) => m.attachBotDebug(this)).catch(() => {});
      }
    } catch (err) { /* egal */ }
  }
  reset() {
    this._bnades = []; this._botNadeT = -99;
    this.q.length = 0; this.nq.length = 0; this.plan = null; this.broken.clear();
    for (const a of this.amb) a.on = true;
  }
  // Moebel o. ae. (Quader {min,max}), die nur der Client kennt; Bots laufen dann nicht hindurch
  setBlockers(list) { this.blockers = Array.isArray(list) ? list : []; }

  // alle Bots denken (20 Hz)
  tick(dt) {
    const R = this.room, T = R.time;
    if (this.q.length) this._deliver(T);
    this._ambient(T);
    if (this.nq.length) this._noiseTick(T);
    for (const e of R.ents.values()) if (e.bot) this._bot(e, dt);
    if (this._bnades.length) {
      this._bnades = this._bnades.filter((n) => {
        if (T < n.t) return true;
        if (R.phase === 'live' && R.ents.has(n.owner.id)) R._explode(n.owner, n.p);
        return false;
      });
    }
  }
  spawn(e) { this._botSpawn(e); }

  // ================================================================ HOEREN
  // Pegel am Ohr (dB ueber der Hoerschwelle): 20*log10(r / Entfernung) - Daempfung durch Waende - Verdeckung durch lautere Geraeusche + Gehoer des Bots
  // Ein Bot hoert nur, was ueber der Schwelle liegt. Er bekommt keine exakte Stelle: Richtung ungefaehr, Entfernung ungenauer, bei
  // leisen oder gedaempften Geraeuschen manchmal falsch (Echo).

  // Geraeusch an Stelle p. src = Verursacher (Eintrag oder null), kind aus NOISE, o: {r, surf (dB), h (Hoehe der Quelle), sil}
  noise(src, kind, p, o = {}) {
    const R = this.room;
    const spec = NOISE[kind] || NOISE.custom;
    if (!this.cfg.hear) {                     // alter Zustand: nur Schuesse und Explosionen, auf den Meter genau, durch Waende
      if (kind === 'shot' || kind === 'explosion') this._legacyHeard(src, kind === 'explosion' ? (o.r || spec.r) / 1.6 : (o.r || spec.r), p);
      return;
    }
    const T = R.time;
    const r0 = (o.r !== undefined ? o.r : spec.r) * (o.surf ? 10 ** (o.surf / 20) : 1);
    if (r0 < 1) return;
    this.stat.noises++;
    const src3 = [p[0], p[1] + (o.h !== undefined ? o.h : 0.6), p[2]];
    const teams = R.mode.teams;
    // laute, seltene Ereignisse (Explosion, erster Schuss einer Salve) sofort; Dauerfeuer, Schritte u. a. verteilt ueber mehrere Takte
    let sync = kind === 'explosion';
    if (kind === 'shot' && src && T - (src._nzSync || -9) > 0.15) { sync = true; src._nzSync = T; }
    let rec = null;
    if (this.dbgOn) { rec = { kind, p: p.slice(), r: r0, t: T, by: [] }; this.dbgNoise.push(rec); if (this.dbgNoise.length > 80) this.dbgNoise.shift(); }
    for (const b of R.ents.values()) {
      if (!b.bot || !b.alive || b === src) continue;
      if (teams && src && b.team === src.team) continue;
      const d = dist(b.pos, p);
      if (d > r0 * 2.6 + 1) continue;                       // selbst mit bestem Gehoer unhoerbar
      if (b.stunUntil > T) continue;                        // benommen: taub
      if (20 * log10(r0 / Math.max(d, 1)) + this._ear(b) * (spec.g >= 0.6 ? 0.4 : 1) < -0.5) continue;
      // die teuren Strahlen (Waende, Schallweg) laufen spaeter, verteilt ueber mehrere Takte (_noiseTick)
      if (!sync && this.nq.some((j) => j.b === b && j.src === src && j.kind === kind)) continue;     // gleiche Quelle schon vorgemerkt
      this.nq.push({ b, src, kind, p, r0, spec, o, src3, rec, d, t: T });
    }
    if (this.nq.length > 90) this.nq.splice(0, this.nq.length - 90);
    if (sync || this.cfg.budget === Infinity) this._noiseTick(T, sync);
  }

  // Warteschlange der Geraeusche abarbeiten: je Takt hoechstens `budget` Hoer-Pruefungen (je 1 bis 3 Strahlen)
  _noiseTick(T, all = false) {
    let n = 0;
    const budget = all ? Infinity : this.cfg.budget;
    while (this.nq.length && n < budget) {
      const j = this.nq.shift();
      const b = j.b;
      if (!b.alive || b.stunUntil > T || T - j.t > 0.8) continue;
      n++;
      const { src, kind, p, r0, spec, o, src3, rec, d } = j;
      const bonus = this._ear(b) * (spec.g >= 0.6 ? 0.4 : 1);      // laute Knaller hoert jeder fast gleich gut
      const ear = [b.pos[0], b.pos[1] + 1.5, b.pos[2]];
      const occ = this._occl(ear, src3);
      let dB = 20 * log10(r0 / Math.max(d, 1)) - occ, dEff = d, via = false, look = null;
      if (occ > 0 && dB + bonus < 14 && 20 * log10(r0 / (d * 1.05 + 2)) + bonus > 0) {
        // Schall geht auch um Ecken: Weg im Wegenetz (Tueren, Gaenge, Treppen)
        const pl = this._pathLen(b, src, p);
        n++;
        if (pl) {
          const dp = pl.len * 1.1 + 2.5, Lp = 20 * log10(r0 / Math.max(dp, 1));
          if (Lp > dB) { dB = Lp; dEff = dp; via = true; look = pl.look; }
        }
      }
      const m = dB + bonus - this._mask(b, T) * (spec.g >= 0.6 ? 0.5 : 1);
      if (m <= 0) continue;
      let sig = 0.4 + 0.08 * dEff * (1 + occ * 0.04) + (m < 6 ? 1.6 : 0) + (via ? 1.5 : 0);
      sig = Math.min(9, sig);
      this._perceive(b, { kind, p, m, g: spec.g, sig, look, via, occ, dEff, o }, T);
      if (rec) rec.by.push(b.id);
    }
  }

  // alte Hoer-Regel (nur zum Vergleichen: cfg.hear = false)
  _legacyHeard(src, radius, at) {
    const R = this.room, p = at || src.pos;
    for (const b of R.ents.values()) {
      if (!b.bot || !b.alive || b === src || (R.mode.teams && src && b.team === src.team)) continue;
      if (dist(b.pos, p) > radius) continue;
      b.alertT = 5;
      if (!b.target) { b.lastKnown = p.slice(); b.lookYaw = yawTo(b.pos, p); }
    }
  }
  // Aufruf fuer alte Stellen (z. B. Drohnen): Radius -> Art
  heard(src, radius, at = null) {
    const p = at || src.pos;
    if (radius >= 55) this.noise(src, 'explosion', p, { r: radius * 1.6, h: 0.3 });
    else this.noise(src, 'shot', p, { r: radius, h: 1.4 });
  }

  // Gehoer des Bots in dB (Charakter, Koennen, Haltung: im Stehen horcht man besser, beim Rennen uebertoent man sich selbst)
  _ear(b) {
    let db = CHAR[b.ch].ear + (b.skill - 0.8) * 5;
    const v = Math.hypot(b.vx, b.vz);
    if (b.target) db -= 6;
    else if (v < 0.4) db += b.mode === 'listen' || b.mode === 'hold' || b.mode === 'peekhold' ? 4.5 : 3;
    else if (v > 4.3) db -= 5;
    else if (v > 2.2) db -= 1.5;
    return db;
  }
  // Verdeckung: kuerzlich gehoerte laute Geraeusche und Umgebungsgeraeusche heben die Hoerschwelle
  _mask(b, T) {
    let lv = Math.max(0, b.maskLv - (T - b.maskT) * 18 - 6);
    for (const a of this.amb) if (a.on) { const d = dist2(b.pos, a.p); if (d < a.r) lv += a.db * (1 - d / a.r); }
    return lv;
  }
  // Daempfung zwischen zwei Punkten in dB: feste Waende/Decken je 8 dB, Holz/Buesche 3 dB
  _occl(a, b) {
    const M = this.room.M;
    if (M.bulletClear(a, b)) return M.sightClear(a, b) ? 0 : 3;
    let n = 0, cur = a;
    for (let i = 0; i < 3; i++) {
      const t = M.firstHit(cur, b);
      if (t < 0) break;
      n++;
      const hit = [cur[0] + (b[0] - cur[0]) * t, cur[1] + (b[1] - cur[1]) * t, cur[2] + (b[2] - cur[2]) * t];
      const left = dist(hit, b);
      if (left < 0.3) break;
      const k = 0.12 / left;       // ein Stueck hinter die Wand weiter (Kisten, in denen der Start steckt, werden uebersprungen)
      cur = [hit[0] + (b[0] - hit[0]) * k, hit[1] + (b[1] - hit[1]) * k, hit[2] + (b[2] - hit[2]) * k];
    }
    return Math.max(1, n) * WALL_DB;
  }
  // Wegenetz-Laenge Quelle -> Ohr (Schall um Ecken). Rueckgabe {len, look} oder null. look = Stelle, aus der der Schall "hereinkommt".
  _pathLen(b, src, p) {
    const g = this.room.g;
    const nb = this._nodeOf(b);
    // Quelle: eigener Knoten (Schuetze) oder Knoten unter dem Punkt (Schuesse kommen aus Augenhoehe, Wegpunkte liegen am Boden)
    let ns = src && dist2(src.pos, p) < 0.7 ? this._nodeOf(src) : this._nodeNear(p);
    if (ns < 0) ns = this._nodeNear([p[0], p[1] - 1.4, p[2]]);
    if (nb < 0 || ns < 0) return null;
    const f = distField(g, ns);
    const len = f[nb];
    if (!(len < Infinity)) return null;
    // vom Ohr aus dem Gefaelle folgen: die naechsten ~3 m des Schallwegs
    let cur = nb, acc = 0;
    for (let i = 0; i < 6 && acc < 3; i++) {
      let nx = -1, bv = f[cur];
      for (const e of g.nodes[cur].e) if (f[e.to] < bv) { bv = f[e.to]; nx = e.to; }
      if (nx < 0) break;
      acc += dist(g.nodes[cur].p, g.nodes[nx].p);
      cur = nx;
    }
    const L = len + dist2(b.pos, g.nodes[nb].p) + dist2(p, g.nodes[ns].p);
    return { len: L, look: cur !== nb ? g.nodes[cur].p.slice() : null };
  }
  // Knoten in der Naehe (gemerkt, solange sich der Spieler kaum bewegt)
  _nodeOf(e) {
    const T = this.room.time, c = e._nn;
    if (c && T - c.t < 1.2 && Math.abs(c.x - e.pos[0]) < 0.6 && Math.abs(c.z - e.pos[2]) < 0.6 && Math.abs(c.y - e.pos[1]) < 0.5) return c.i;
    const i = this._nodeNear(e.pos);
    e._nn = { i, x: e.pos[0], y: e.pos[1], z: e.pos[2], t: T };
    return i;
  }
  // naechster Knoten, der frei erreichbar ist (Raster statt alle Knoten), -1 wenn keiner
  _nodeNear(p) {
    const g = this.room.g, M = this.room.M;
    let cand = nodesAround(g, p[0], p[2], 1).filter((i) => Math.abs(g.nodes[i].p[1] - p[1]) <= 0.9);
    if (cand.length < 2) cand = nodesAround(g, p[0], p[2], 2).filter((i) => Math.abs(g.nodes[i].p[1] - p[1]) <= 0.9);
    cand.sort((a, b) => dist2(g.nodes[a].p, p) - dist2(g.nodes[b].p, p));
    for (let k = 0; k < cand.length && k < 7; k++) {
      const n = g.nodes[cand[k]].p;
      if (dist2(n, p) < 0.35 || (M.walkClear([p[0], p[1] + 0.45, p[2]], [n[0], n[1] + 0.45, n[2]]) && M.walkClear([p[0], p[1] + 1.3, p[2]], [n[0], n[1] + 1.3, n[2]]))) return cand[k];
    }
    return -1;
  }

  // Der Bot nimmt ein Geraeusch wahr (Stelle mit Unschaerfe, Deutlichkeit, Verdacht)
  _perceive(b, s, T) {
    const R = this.room;
    const ch = CHAR[b.ch];
    const clarity = clamp(s.m / 18, 0.08, 1);
    // wahrgenommene Stelle: Richtung ziemlich gut, Entfernung schlecht (Fehler laengs der Blickrichtung groesser), leise Geraeusche manchmal ganz falsch
    const ax = s.p[0] - b.pos[0], az = s.p[2] - b.pos[2], al = Math.hypot(ax, az) || 1;
    const ux = ax / al, uz = az / al;
    let q;
    if (s.m < 5 && Math.random() < 0.22) {          // Trugschluss: Echo, falsche Richtung
      const ang = Math.random() * Math.PI * 2, rr = rnd(5, 10);
      q = [s.p[0] + Math.cos(ang) * rr, s.p[1], s.p[2] + Math.sin(ang) * rr];
    } else {
      const along = gauss() * s.sig * 1.1, perp = gauss() * s.sig * 0.55;
      q = [s.p[0] + ux * along - uz * perp, s.p[1], s.p[2] + uz * along + ux * perp];
    }
    // Stockwerk: bei grossem Hoehenunterschied haelt der Bot den Schall oft fuer "auf meiner Etage"
    if (Math.abs(s.p[1] - b.pos[1]) > 2 && Math.random() < 0.35) q[1] = b.pos[1];
    // Kamerad in der Naehe der Stelle: leise Geraeusche sind wohl "einer von uns"
    if (R.mode.teams && QUIET.has(s.kind) && Math.random() < 0.7) {
      for (const o of R.ents.values()) if (o !== b && o.alive && o.team === b.team && dist2(o.pos, q) < 6 && Math.abs(o.pos[1] - q[1]) < 2.5) return;
    }
    this.stat.heard++;
    // Verdeckung: laute Geraeusche uebertoenen die naechsten
    b.maskLv = Math.max(b.maskLv - (T - b.maskT) * 18, s.m * 0.8); b.maskT = T;
    if (b.target) { if (s.g >= 0.6) b.alertT = Math.max(b.alertT, 4); return; }      // im Gefecht kein Horchen (laute Knaller machen nur wachsam)
    b.sus = Math.min(1, b.sus + s.g * (0.4 + 0.6 * clarity) * ch.sens);
    const look = s.look && Math.random() < 0.85 ? s.look : q;
    const prev = b.snd;
    if (prev && T - prev.t < 2.5 && dist2(prev.p, q) < 6 && s.m < prev.m * 1.3 && s.g < 0.5) {
      prev.p = [(prev.p[0] + q[0]) / 2, q[1], (prev.p[2] + q[2]) / 2]; prev.t = T; prev.m = Math.max(prev.m, s.m);
    } else if (!prev || T - prev.t > 4 || s.m >= prev.m * 0.6 || s.g >= 0.5) {
      b.snd = { p: q, look, t: T, m: s.m, kind: s.kind, g: s.g, via: s.via };
      b.sndNew = true;
    }
    b.alertT = Math.max(b.alertT, 1 + 3 * b.sus);
    if (!b.pendSnd && b.sndNew) { b.pendSnd = true; b.reactAt = T + rnd(0.15, 0.4) * ch.rt / (0.6 + 0.4 * b.skill) * (s.g >= 0.6 ? 0.6 : 1); }
  }

  // ---- Quellen: Bewegung, Waffen, Treffer ---------------------------------
  // Bewegungs-Geraeusche eines Spielers aus seinen Meldungen (Position, Tempo, Haltung, Flags). prev = Zustand davor.
  onState(e, prev, T, dt) {
    if (!this.cfg.hear || !e.alive) return;
    this._moveNoise(e, prev.pos, e.pos, prev.fl, T, dt);
    if (e.w !== prev.w && prev.w !== undefined) this.noise(e, 'switch', e.pos, { h: 1.2 });
    if ((e.fl & 8) && !(prev.fl & 8)) this.noise(e, 'reload', e.pos, { r: this._reloadR(e), h: 1.2 });
  }
  _reloadR(e) { const cls = WD[WEAPON_IDS[e.w]]?.cls; return cls === 'lmg' ? 13 : cls === 'pistol' ? 8 : cls === 'shotgun' ? 11 : cls === 'knife' ? 0 : 10; }

  // Schritte, Springen, Landen, Rutschen aus Tempo und Haltung (gilt fuer Menschen und Bots gleich)
  _moveNoise(e, from, to, flPrev, T, dt) {
    const n = e.nz || (e.nz = { acc: 0.4, vh: 0, air: false, vy: 0 });
    dt = Math.max(dt, 0.02);
    const dx = to[0] - from[0], dz = to[2] - from[2], dh = Math.hypot(dx, dz);
    n.vh += (dh / dt - n.vh) * 0.5;
    const air = (e.fl & 64) !== 0, vy = (to[1] - from[1]) / dt;
    if (air) n.vy = Math.min(n.vy, vy);
    if (air && !n.air) this.noise(e, 'jump', to, { h: 0.3 });
    if (!air && n.air) {
      const sp = -n.vy;
      n.vy = 0;
      if (sp > 1.5) this.noise(e, 'land', to, { r: NOISE.land.r * clamp(sp / 6, 0.5, 2), surf: surfaceDb(this.room.M, to[0], to[1], to[2]) * 0.6, h: 0.3 });
    }
    n.air = air;
    if (air) return;
    let kind = null, stride = 1;
    if ((e.fl & 128) && n.vh > 1.5) { kind = 'slide'; stride = 0.9; }       // Bit 128 = rutscht
    else if (e.st === 2) {
      if (n.vh > 2.4) { kind = 'slide'; stride = 0.9; } else if (n.vh > 0.4) { kind = 'step_prone'; stride = 0.6; }
    } else if (e.st === 1) {
      if (n.vh > 0.5) { kind = n.vh > 2.7 ? 'step_walk' : 'step_crouch'; stride = 0.75; }
    } else if (n.vh > 0.5) {
      if ((e.fl & 2) || n.vh > 4.8) { kind = 'step_run'; stride = 1.5; } else if (n.vh > 2.3) { kind = 'step_walk'; stride = 1.1; } else { kind = 'step_sneak'; stride = 0.85; }
    }
    if (!kind) { n.acc = Math.min(n.acc, 0.4); return; }
    n.acc += dh;
    if (n.acc < stride) return;
    n.acc = n.acc > stride * 2 ? 0 : n.acc - stride;
    this.noise(e, kind, to, { surf: surfaceDb(this.room.M, to[0], to[1], to[2]), h: 0.4 });
  }

  // Schuss (mit/ohne Daempfer): Knall, vorbeizischende Kugel, Einschlag, Zerbrochenes
  onShot(e, wn, wd, sil, so, se) {
    const R = this.room;
    const cls = wd.cls;
    if (wn === 2 || cls === 'knife') { this.noise(e, 'knife', so, { h: 0 }); return; }
    if (!this.cfg.hear) { this.noise(e, 'shot', so, { r: sil ? 12 : HEAR[cls] || 40 }); return; }
    const r = sil ? (cls === 'sniper' ? 14 : cls === 'pistol' || cls === 'smg' ? 7 : 10) : HEAR[cls] || 40;
    this.noise(e, 'shot', so, { r, h: 0 });
    const D = dist(so, se);
    // vorbeizischende Kugel: Gegner nahe der Flugbahn hoeren das Knacken und spueren grob die Richtung des Schuetzen
    const dx = se[0] - so[0], dy = se[1] - so[1], dz = se[2] - so[2], L2 = dx * dx + dy * dy + dz * dz || 1;
    const T = R.time;
    for (const b of R.ents.values()) {
      if (!b.bot || !b.alive || b === e || (R.mode.teams && b.team === e.team) || b.stunUntil > T) continue;
      const k = clamp(((b.pos[0] - so[0]) * dx + (b.pos[1] + 1.2 - so[1]) * dy + (b.pos[2] - so[2]) * dz) / L2, 0, 1);
      const cp = [so[0] + dx * k, so[1] + dy * k, so[2] + dz * k];
      const dm = dist(cp, [b.pos[0], b.pos[1] + 1.2, b.pos[2]]);
      if (dm > (sil ? 1.2 : 3.2) || dist(so, b.pos) < 2) continue;   // mit Daempfer (Unterschall) kaum Knacken
      if (!R.M.sightClear(cp, [b.pos[0], b.pos[1] + 1.5, b.pos[2]])) continue;
      const m = 12 + (3.2 - dm) * 5;
      this._perceive(b, { kind: 'crack', p: so, m, g: NOISE.crack.g, sig: 3 + 0.12 * dist(so, b.pos), look: null, via: false, occ: 0, dEff: dist(so, b.pos), o: {} }, T);
    }
    // Einschlag in der Naehe (nicht ins Leere)
    if (D < 140 && se[1] > -0.4) this.noise(e, 'impact', se, { r: sil ? 7 : NOISE.impact.r, h: 0.2 });
    this._breakables(e, so, se, T);
  }

  // Treffer auf Fenster, Flaschen, Radio (aus den Kartendaten LIFE: Scheiben, Gegenstaende, Radio). Der Server kennt das nur aus dem Schussverlauf.
  _breakables(e, so, se, T) {
    const L = this.room.M.LIFE;
    if (!L) return;
    if (L.panes) L.panes.forEach((pn, i) => {
      const key = 'pane' + i;
      if (this.broken.has(key)) return;
      const ax = pn.axis === 'x' ? 2 : 0, ay = pn.axis === 'x' ? 0 : 2;   // Normale der Scheibe
      const s0 = so[ax] - pn.p[ax], s1 = se[ax] - pn.p[ax];
      if (s0 * s1 > 0) return;
      const k = s0 / (s0 - s1 || 1);
      const q = [so[0] + (se[0] - so[0]) * k, so[1] + (se[1] - so[1]) * k, so[2] + (se[2] - so[2]) * k];
      if (Math.abs(q[1] - pn.p[1]) > pn.h / 2 + 0.1 || Math.abs(q[ay] - pn.p[ay]) > pn.w / 2 + 0.1) return;
      this.broken.add(key);
      this.noise(e, 'glass', [pn.p[0], pn.p[1], pn.p[2]], { h: 0 });
    });
    if (L.items) L.items.forEach((it, i) => {
      const key = 'item' + i;
      if (this.broken.has(key) || !/bottle|glass/.test(it[0])) return;
      const p = [it[1], it[2], it[3]];
      if (segDist(p, so, se) < 0.3) { this.broken.add(key); this.noise(e, 'bottle', p, { h: 0.1 }); }
    });
    for (const a of this.amb) if (a.on && a.id === 'radio' && segDist(a.p, so, se) < 0.4) { a.on = false; this.noise(e, 'radio', a.p, { h: 0 }); }
  }

  // Abschuss: Aufprall hoerbar; Kameraden in der Naehe merken, dass jemand faellt (Verlust -> Rueckzug, Meldung)
  onKill(a, v) {
    const R = this.room;
    if (!this.cfg.hear) return;
    this.noise(v, 'body', v.pos, { h: 0.2 });
    const T = R.time;
    if (!R.mode.teams) return;
    for (const m of R.ents.values()) {
      if (!m.bot || !m.alive || m === v || m.team !== v.team || m.target || m.stunUntil > T) continue;
      const d = dist(m.pos, v.pos);
      if (d > 28) continue;
      m.lossT = T;
      m.sus = Math.max(m.sus, 0.6);
      m.snd = { p: v.pos.slice(), look: v.pos.slice(), t: T, m: 20, kind: 'down', g: 0.7, via: false };
      m.sndNew = true; m.pendSnd = true; m.reactAt = T + rnd(0.2, 0.5);
      m.alertT = Math.max(m.alertT, 4);
    }
  }

  // Ein Bot wird getroffen: er spuert grob, woher (Fehler waechst mit der Entfernung), kein exakter Standort
  hurt(v, a, from) {
    const R = this.room, T = R.time;
    v.alertT = 4;
    if (v.target) return;
    if (!this.cfg.hear) { v.lookYaw = yawTo(v.pos, from); v.lastKnown = a.pos.slice(); return; }
    const D = dist(v.pos, from), sig = 1.2 + 0.08 * D;
    const q = [from[0] + gauss() * sig, from[1], from[2] + gauss() * sig];
    v.sus = Math.min(1, v.sus + 0.7);
    v.snd = { p: q, look: q, t: T, m: 30, kind: 'hit', g: 0.9, via: false };
    v.sndNew = true; v.pendSnd = true; v.reactAt = T + rnd(0.05, 0.15);
  }

  // regelmaessige Geraeusche: Ziel sichern (T halten) ist zu hoeren
  _ambient(T) {
    const R = this.room;
    if (!this.cfg.hear || R.modeId !== 'rounds' || R.phase !== 'live') return;
    if (T - (this._secT || 0) < 2.5) return;
    this._secT = T;
    for (const e of R.ents.values()) if (e.alive && (e.fl & 16)) this.noise(e, 'secure', e.pos, { h: 0.8 });
  }

  // ================================================================ Wege und Bewegung
  _botSpawn(e) {
    const R = this.room;
    e.path = []; e.goal = null; e.target = null; e.lastKnown = null; e.seenT = 0; e.holdT = 0; e.crouchHold = false;
    if (R.modeId === 'gun') e.main = GUN_LADDER[clamp(e.gunLvl, 0, GUN_LADDER.length - 1)];
    else if (Math.random() < 0.35) e.main = pickWeighted(BOT_POOL);
    e.w = wnum(e.main);
    e.ammo = WD[e.main].magSize || 0;
    e.reloadT = 0; e.coverT = 0; e.nadeThrown = false; e.coverTried = false; e.hurtCover = false; e.chkPos = null; e.stuckN = 0; e.burst = 0;
    e.nextShot = R.time + 0.4; e.fl = 0; e.vx = 0; e.vz = 0; e.yawV = 0; e.pauseT = 0; e.nShots = 0; e.unstickN = 0; e.blockN = 0; e.domId = null;
    e.lookYaw = e.yaw;
    e.fall = false; e.vy = 0; e.mode = 'patrol'; e.modeT = 0; e.sus = 0; e.snd = null; e.sndNew = false; e.pendSnd = false; e.maskLv = 0; e.spMul = 1;
    e.roleRound = -1; e.stunUntil = 0; e.lossT = -99; e.invP = null; e.pathRest = []; e.srch = null; e.nz = null; e._nn = null; e.lastVel = [0, 0];
    e.snapTo = null; e.hurtCoverT = -99; e.peekCoverT = -99; e.moveIntent = false;
  }

  // naechster frei erreichbarer Knoten (schnell ueber das Raster, zur Sicherheit wie frueher ueber alle Knoten)
  _nearestNode(p) {
    const i = this._nodeNear(p);
    if (i >= 0) return i;
    let best = -1, bd = Infinity;
    const M = this.room.M;
    this.room.g.nodes.forEach((n, k) => {
      if (Math.abs(n.p[1] - p[1]) > 0.9) return;
      const d = dist2(n.p, p);
      if (d < bd && (d < 0.35 || (M.walkClear([p[0], p[1] + 0.45, p[2]], [n.p[0], n.p[1] + 0.45, n.p[2]]) && M.walkClear([p[0], p[1] + 1.3, p[2]], [n.p[0], n.p[1] + 1.3, n.p[2]])))) { bd = d; best = k; }
    });
    return best;
  }

  // Sieht gerade ein echter Spieler diese Stelle? (dann nie hinbeamen)
  _seenByHuman(p) {
    for (const o of this.room.ents.values()) {
      if (o.bot || !o.alive) continue;
      if (dist(o.pos, p) < 70 && this.room.M.sightClear([o.pos[0], o.pos[1] + EYE[o.st], o.pos[2]], [p[0], p[1] + 1.0, p[2]])) return true;
    }
    return false;
  }

  // Notfall gegen Haenger: erst neu planen, nur ausser Sicht auf den naechsten Wegpunkt versetzen
  _unstick(b) {
    b.path = []; b.goal = null; b.blockN = 0; b.stuckN = 0; b.chkPos = null; b.vx = 0; b.vz = 0;
    b.unstickN++;
    this.stat.unstick++;
    if (b.unstickN >= 2 && !this._seenByHuman(b.pos)) {
      let best = -1, bd = Infinity;
      this.room.g.nodes.forEach((n, i) => { if (Math.abs(n.p[1] - b.pos[1]) > 1.2) return; const d = dist2(n.p, b.pos); if (d < bd) { bd = d; best = i; } });
      if (best >= 0) { b.snapTo = [...this.room.g.nodes[best].p]; b.fall = false; b.vy = 0; }   // zum Knoten gleiten (kein Sprung im Bild)
      b.unstickN = 0;
    } else if (b.unstickN >= 6) {
      // lange festgesteckt, aber sichtbar: ein Stueck zum Nachbarknoten gehen lassen (kein Sprung)
      b.unstickN = 3;
    }
    b.holdT = 0.4;
  }

  // Spuren der Mitspieler: je Knoten Zusatzkosten, damit sich Wege verteilen (Kosten = Kante * (1 + Wert))
  _lane(b, k) {
    const R = this.room, n = R.g.nodes.length;
    const m = new Float32Array(n);
    for (const o of R.ents.values()) {
      if (o === b || !o.bot || !o.alive || o.team !== b.team) continue;
      const pl = o.path;
      for (let j = 0; j < pl.length && j < 16; j++) m[pl[j]] = Math.min(2.5, m[pl[j]] + k);
      if (o.goal != null) m[o.goal] = Math.min(2.5, m[o.goal] + k);
    }
    return m;
  }

  // o: {noLane, k (Staerke der Spuren), marks, mk (Zusatz-Kosten laengs eines fremden Weges)}
  _goTo(b, nodeIdx, o = null) {
    const R = this.room;
    let from = this._nearestNode(b.pos);
    if (from < 0) from = this._nodeAny(b.pos);       // z. B. auf einer Kiste gelandet: zum naechsten Knoten gehen/fallen
    if (from < 0 || nodeIdx < 0) { b.path = []; return false; }
    let mult = null;
    if (this.cfg.spread && R.mode.teams && !(o && o.noLane)) {
      mult = this._lane(b, (o && o.k) || 0.8);
      if (o && o.marks) for (let i = 0; i < mult.length; i++) mult[i] += o.marks[i] * o.mk;
    }
    const path = from === nodeIdx ? [from] : astar(R.g, from, nodeIdx, mult);
    if (!path || !path.length) { b.path = []; return false; }
    // Startknoten weglassen (sonst laeuft der Bot erst zurueck), wenn der naechste Knoten direkt frei erreichbar ist
    if (path.length > 1) {
      const n1 = R.g.nodes[path[1]].p;
      if (Math.abs(n1[1] - b.pos[1]) < 0.5 && R.M.walkClear([b.pos[0], b.pos[1] + 0.45, b.pos[2]], [n1[0], n1[1] + 0.45, n1[2]])
        && R.M.walkClear([b.pos[0], b.pos[1] + 1.3, b.pos[2]], [n1[0], n1[1] + 1.3, n1[2]])) path.shift();
    }
    b.path = path;
    b.goal = nodeIdx;
    b.stuckT = 0; b.chkPos = null; b.stuckN = 0; b.blockN = 0; b.backed = false; b.exact = false; b.lastPop = null;
    return true;
  }

  _nodesIn(box, pad = 0) { const out = []; this.room.g.nodes.forEach((n, i) => { if (inBox(n.p, box, pad)) out.push(i); }); return out; }
  _nodesNear(p, r, y) { const out = []; this.room.g.nodes.forEach((n, i) => { if (Math.abs(n.p[1] - y) < 0.5 && dist2(n.p, p) < r) out.push(i); }); return out; }

  _objCenter(o) { return [(o.min[0] + o.max[0]) / 2, o.min[1] + 0.5, (o.min[2] + o.max[2]) / 2]; }

  // Rolle in dieser Runde (Angriff: Vorstoss, Umgehung, Rueckendeckung; Verteidigung: Posten)
  _role(b) {
    const R = this.room;
    if (b.roleRound === R.round && b.roleMode === R.modeId && b.role) return b.role;
    const list = [...R.ents.values()].filter((e) => e.bot && e.team === b.team).sort((x, y) => x.id - y.id);
    const att = R.modeId === 'rounds' && b.team === R.attackers();
    const seq = att ? ['push', 'flank', 'support', 'flank', 'push', 'support'] : ['anchor', 'rotate'];
    b.role = seq[Math.max(0, list.indexOf(b)) % seq.length];
    b.roleRound = R.round; b.roleMode = R.modeId;
    b.sup = b.role === 'support' ? R.time + rnd(14, 22) : 0;
    return b.role;
  }
  // Knoten mit Blick aufs Ziel in 6 bis 16 m (Rueckendeckung)
  _overwatch(b, obj) {
    const R = this.room, c = this._objCenter(obj), cc = [c[0], c[1] + 1.0, c[2]];
    const c2 = [];
    R.g.nodes.forEach((n, i) => {
      if (Math.abs(n.p[1] - c[1] + 0.5) > 0.8) return;
      const d = dist2(n.p, c);
      if (d < 6 || d > 16) return;
      if (R.M.sightClear([n.p[0], n.p[1] + 1.5, n.p[2]], cc)) c2.push([dist2(n.p, b.pos), i]);
    });
    if (!c2.length) return -1;
    c2.sort((x, y) => x[0] - y[0]);
    return pick(c2.slice(0, 3))[1];
  }
  // der Weg, den der Vorstoss nimmt (Umgeher meiden ihn)
  _pushMarks(obj) {
    const R = this.room, key = R.round + '/' + obj.id;
    if (this.plan && this.plan.key === key) return this.plan.marks;
    const g = R.g, marks = new Float32Array(g.nodes.length);
    const spawns = R.M.SPAWNS[R._side(R.attackers())] || [];
    if (spawns.length) {
      const c = [spawns.reduce((s, q) => s + q.p[0], 0) / spawns.length, spawns[0].p[1], spawns.reduce((s, q) => s + q.p[2], 0) / spawns.length];
      const a = this._nodeNear([c[0], c[1], c[2]]), z = this._nearestNode(this._objCenter(obj));
      if (a >= 0 && z >= 0 && a !== z) {
        const pa = astar(g, a, z);
        if (pa) for (const i of pa) { marks[i] = 1; for (const e of g.nodes[i].e) marks[e.to] = Math.max(marks[e.to], 0.5); }
      }
    }
    this.plan = { key, marks };
    return marks;
  }

  // Ziel mit Abstand zu den Mitspielern: mehrere Zufallspunkte, der am weitesten von den anderen gewinnt
  _spreadPick(b, cands, far = 0.2) {
    const R = this.room, mates = [];
    for (const o of R.ents.values()) if (o !== b && o.alive && o.team === b.team) mates.push(o.bot && o.goal != null ? R.g.nodes[o.goal].p : o.pos);
    let best = cands[0], bs = -Infinity;
    for (const i of cands) {
      const p = R.g.nodes[i].p;
      let s = Math.min(30, ...mates.map((m) => dist2(m, p)), 30) + Math.random() * 3 + Math.min(30, dist2(b.pos, p)) * far;
      if (mates.length === 0) s = Math.random();
      if (s > bs) { bs = s; best = i; }
    }
    return best;
  }

  _chooseGoal(b) {
    const R = this.room, T = R.time;
    const spread = this.cfg.spread && R.mode.teams;
    b.goalOpts = null;
    if (R.modeId === 'rounds') {
      const obj = R.M.OBJECTIVES.find((o) => o.id === (R._botPlan?.obj || 'A')) || R.M.OBJECTIVES[0];
      if (b.team === R.attackers()) {
        const role = spread ? this._role(b) : 'push';
        if (role === 'support' && T < b.sup) { const n = this._overwatch(b, obj); if (n >= 0) { b.overwatch = true; return n; } }
        b.overwatch = false;
        if (role === 'flank') b.goalOpts = { marks: this._pushMarks(obj), mk: 2.2, k: 1.2 };
        const inside = this._nodesIn(obj, 0.2);
        return inside.length ? pick(inside) : this._nearestNode(this._objCenter(obj));
      }
      // Verteidiger: auf beide Ziele verteilen, Positionen in der Naehe halten (verteilt: nicht alle auf demselben Fleck)
      const my = R.M.OBJECTIVES[b.id % R.M.OBJECTIVES.length];
      const c = this._objCenter(my);
      const near = this._nodesNear(c, 11, c[1]);
      if (!near.length) return this._nearestNode(c);
      if (!spread) return pick(near);
      return this._spreadPick(b, near.length > 8 ? Array.from({ length: 8 }, () => pick(near)) : near, 0);
    }
    if (R.modeId === 'dom' && R.domS.length) {
      // Punkte nach Bedarf waehlen: fremde oder umkaempfte Punkte zuerst, nicht alle auf denselben
      const weights = R.domS.map((q) => {
        let w = q.o !== b.team ? 3 : (q.c && q.c !== b.team) ? 3.5 : 0.7;
        w /= 1 + dist2(b.pos, q.p) / 45;
        let helpers = 0;
        for (const o of R.ents.values()) if (o.bot && o !== b && o.alive && o.team === b.team && o.domId === q.id) helpers++;
        return w / (1 + helpers * 0.7);
      });
      let r = Math.random() * weights.reduce((s, v) => s + v, 0), k = 0;
      for (; k < weights.length - 1; k++) { r -= weights[k]; if (r <= 0) break; }
      const q = R.domS[k];
      b.domId = q.id;
      const near = this._nodesNear(q.p, 2.4, q.p[1]);
      const mid = this._nearestNode(q.p);
      return mid >= 0 && (Math.random() < 0.6 || !near.length) ? mid : pick(near);
    }
    // Freie Modi: oft dorthin, wo zuletzt etwas war, manchmal in Richtung eines Gegners, sonst zufaellig (im Team: weit weg von den Mitspielern)
    if (b.lastKnown && Math.random() < 0.6) { const n = this._nearestNode(b.lastKnown); if (n >= 0) return n; }
    if (Math.random() < 0.22) {
      const foes = [...R.ents.values()].filter((o) => o.alive && o !== b && !o.bot && (!R.mode.teams || o.team !== b.team));
      if (foes.length) { const n = this._nearestNode(pick(foes).pos); if (n >= 0) return n; }
    }
    const N = R.g.nodes.length;
    if (spread) return this._spreadPick(b, Array.from({ length: 8 }, () => Math.floor(Math.random() * N)), 0.25);
    return Math.floor(Math.random() * N);
  }

  // Deckung: naechster Knoten ausser Sicht des Gegners (Weg nicht zu weit)
  _takeCover(b, from) {
    const R = this.room;
    const eyeF = [from[0], from[1] + 1.6, from[2]], chestF = [from[0], from[1] + 1.0, from[2]];
    const c = [];
    R.g.nodes.forEach((n, i) => {
      if (Math.abs(n.p[1] - b.pos[1]) > 0.6) return;
      const d = dist2(n.p, b.pos);
      if (d < 1.5 || d > 14) return;
      c.push([d, i]);
    });
    c.sort((x, y) => x[0] - y[0]);
    let tried = 0;
    for (const [, i] of c) {
      const p = R.g.nodes[i].p;
      if (R.M.sightClear(eyeF, [p[0], p[1] + 1.0, p[2]]) || R.M.sightClear(chestF, [p[0], p[1] + 1.5, p[2]])) continue;
      if (++tried > 4) break;
      if (this._goTo(b, i, { noLane: true }) && b.path.length && b.path.length <= 7) return true;
      b.path = [];
    }
    return false;
  }

  _botNade(b, T) {
    const R = this.room;
    const tp = b.lastKnown;
    if (!tp || b.nadeThrown || b.nades >= 1 || !b.nadeLove || T - this._botNadeT < 20 || R.modeId === 'gun') return false;
    const d2 = dist2(b.pos, tp);
    if (d2 < 9 || d2 > 26) return false;
    for (const o of R.ents.values()) if (o.alive && o !== b && R.mode.teams && o.team === b.team && dist(o.pos, tp) < 7) return false;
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
        if (!R.M.bulletClear(prev, q)) ok = false;
        prev = q;
      }
      if (!ok) continue;
      b.nades++; b.nadeThrown = true;
      this._botNadeT = T;
      const fu = r2(tf + 1.2);
      R.events.push(['nade', b.id, ...eye.map(r2), ...v.map(r2), fu]);
      this.noise(b, 'nade', b.pos, { h: 1.2 });
      this._bnades.push({ t: T + tf + 1.2, owner: b, p: goal });
      b.lastKnown = null;
      return true;
    }
    return false;
  }

  // ---- weiche Bewegung -------------------------------------------------
  // Geschwindigkeit weich zum Wunschwert fuehren (Beschleunigung statt konstantem Tempo)
  _steer(b, dt, vx, vz, acc = BOT_ACC) {
    const ex = vx - b.vx, ez = vz - b.vz, el = Math.hypot(ex, ez), m = acc * dt;
    if (el > m) { b.vx += (ex / el) * m; b.vz += (ez / el) * m; } else { b.vx = vx; b.vz = vz; }
  }

  // Boden unter (x, z): Hoehe oder null (kein Boden in Reichweite: Abgrund). Der riesige Weltboden bei 0 steckt nicht in den Strahltests.
  _groundAt(x, z, y, below = 1.0) {
    const M = this.room.M, bot = Math.max(y - below, -0.04);
    // zuerst von 0,7 m ueber den Fuessen suchen; trifft der Strahl einen Balken/eine Decke knapp ueber uns (kein Boden), von tiefer nochmal
    for (const up of [0.7, 0.4]) {
      const top = y + up;
      const t = M.firstHit([x, top, z], [x, bot, z]);
      if (t < 0) return y - below <= 0.02 ? 0 : null;
      if (t < 0.003) continue;                       // Start steckt in einem Quader: tiefer ansetzen
      const gy = top - t * (top - bot);
      if (gy <= y + 0.55) return gy;                 // hoechstens Stufenhoehe nach oben (nie auf Balken/Kisten klettern)
    }
    return y;
  }

  // Hoehe nachfuehren: dem echten Boden folgen (Treppen, Kanten, Kisten), bei Abgruenden fallen (Schwerkraft 13 m/s2) statt zu schweben
  _settleY(b, dt, step) {
    const x = b.pos[0], z = b.pos[2], y = b.pos[1];
    if (b.fall) {
      b.vy = Math.max(b.vy - 13 * dt, -24);
      const ny = y + b.vy * dt;
      const gy = this._groundAt(x, z, y + 0.3, Math.max(0.5, -b.vy * dt + 0.5));
      b.fl |= 64;
      if (gy !== null && gy >= ny - 0.02) {
        b.pos = [x, gy, z]; b.fall = false;
        if (b.vy < -3) this.noise(b, 'land', b.pos, { r: NOISE.land.r * clamp(-b.vy / 6, 0.5, 2), h: 0.3 });
        b.vy = 0;
      } else b.pos = [x, ny, z];
      return;
    }
    let gy = this._groundAt(x, z, y);
    if (gy === null) {
      // Der Koerper hat Breite: schmale Spalten (Kante, Stufenrand) sind kein Abgrund. Erst wenn auch daneben nichts ist: fallen.
      for (const [ox, oz] of [[0.28, 0], [-0.28, 0], [0, 0.28], [0, -0.28]]) {
        const a = this._groundAt(x + ox, z + oz, y);
        if (a !== null && (gy === null || a > gy)) gy = a;
      }
      if (gy !== null && gy < y - 0.45) gy = null;
    }
    if (gy === null) { b.fall = true; b.vy = 0; b.fl |= 64; this.stat.falls++; return; }
    const dy = gy - y;
    if (Math.abs(dy) > 0.003) {
      const lim = Math.max(0.1, step * 0.9 + 0.05);
      b.pos = [x, y + clamp(dy, -lim * 1.6, lim), z];
    }
  }

  // Hindernis-Quader vom Client (Moebel): wuerde die Strecke hindurchgehen?
  _blocked(x0, z0, x1, z1, y) {
    for (const k of this.blockers) {
      if (y + 1.7 < k.min[1] || y + 0.3 > k.max[1]) continue;
      if (x0 > k.min[0] - 0.3 && x0 < k.max[0] + 0.3 && z0 > k.min[2] - 0.3 && z0 < k.max[2] + 0.3) continue;      // steckt schon darin: herauslassen
      const lo = [k.min[0] - 0.3, k.min[2] - 0.3], hi = [k.max[0] + 0.3, k.max[2] + 0.3], o = [x0, z0], d = [x1 - x0, z1 - z0];
      let t0 = 0, t1 = 1, hit = true;
      for (let a = 0; a < 2; a++) {
        if (Math.abs(d[a]) < 1e-9) { if (o[a] < lo[a] || o[a] > hi[a]) { hit = false; break; } continue; }
        let n = (lo[a] - o[a]) / d[a], f = (hi[a] - o[a]) / d[a];
        if (n > f) { const t = n; n = f; f = t; }
        if (n > t0) t0 = n; if (f < t1) t1 = f;
        if (t0 > t1) { hit = false; break; }
      }
      if (hit) return true;
    }
    return false;
  }

  // Schritt mit der aktuellen Geschwindigkeit; an Waenden entlang gleiten, danach der Hoehe des Bodens folgen. Rueckgabe: bewegt?
  _integrate(b, dt) {
    if (b.mvT === this.room.lastT) return true;       // pro Takt nur ein Schritt
    b.mvT = this.room.lastT;
    const M = this.room.M;
    let moved = false, step = 0;
    if (Math.hypot(b.vx, b.vz) < 0.03) { b.vx = 0; b.vz = 0; } else {
      const y = b.pos[1], from = b.pos, bl = this.blockers.length > 0;
      const free = (x, z) => M.walkClear([from[0], y + 0.45, from[2]], [x, y + 0.45, z]) && M.walkClear([from[0], y + 1.3, from[2]], [x, y + 1.3, z]) && !(bl && this._blocked(from[0], from[2], x, z, y));
      const nx = from[0] + b.vx * dt, nz = from[2] + b.vz * dt;
      if (free(nx, nz)) { b.pos = [nx, y, nz]; moved = true; }
      else if (Math.abs(b.vx) > 0.05 && free(nx, from[2])) { b.pos = [nx, y, from[2]]; b.vz *= 0.5; moved = true; }   // gleiten: erst nur x, dann nur z
      else if (Math.abs(b.vz) > 0.05 && free(from[0], nz)) { b.pos = [from[0], y, nz]; b.vx *= 0.5; moved = true; }
      else { b.vx = 0; b.vz = 0; }
      if (moved) step = Math.hypot(b.pos[0] - from[0], b.pos[2] - from[2]);
    }
    if (!b.fall) b.fl &= ~64;
    this._settleY(b, dt, step);
    return moved;
  }

  // Blick weich nachfuehren (traege, mit Hoechstgeschwindigkeit)
  _aimYaw(b, want, dt, rate = 7, gain = 9) {
    const err = wrap(want - b.yaw);
    const wv = clamp(err * gain, -rate, rate);
    b.yawV += (wv - b.yawV) * Math.min(1, dt * 14);
    b.yaw += b.yawV * dt;
  }
  _aimPitch(b, want, dt, k = 8) { b.pitch += (want - b.pitch) * Math.min(1, dt * k); }

  // Ein Punkt etwa `ahead` Meter weiter auf dem Pfad (Blick laeuft voraus)
  _lookPoint(b, ahead) {
    let prev = b.pos, acc = 0;
    for (const i of b.path) {
      const p = this.room.g.nodes[i].p;
      const d = dist2(prev, p);
      if (acc + d >= ahead) { const k = (ahead - acc) / (d || 1); return [prev[0] + (p[0] - prev[0]) * k, p[1], prev[2] + (p[2] - prev[2]) * k]; }
      acc += d; prev = p;
    }
    return prev;
  }

  // Bewegung entlang des Pfads mit Kurvenschneiden, Bremsen vor Kurven und Zielen
  _follow(b, dt, T, run) {
    const R = this.room;
    const N = R.g.nodes;
    // naechstes Ziel bestimmen: Kurven abkuerzen, wenn der uebernaechste Punkt frei erreichbar ist
    b.cutT -= dt;
    for (let guard = 0; guard < 6 && b.path.length; guard++) {
      const n0 = N[b.path[0]];
      if (!n0) { b.path = []; break; }
      const d0 = dist2(n0.p, b.pos);
      if (b.path.length > 1 && b.cutT <= 0) {
        const n1 = N[b.path[1]].p;
        if (Math.abs(n1[1] - b.pos[1]) < 0.3 && Math.abs(n0.p[1] - n1[1]) < 0.3 && d0 < 6 && dist2(n1, b.pos) < 12
          && R.g.lineWalk(b.pos, n1) && R.g.floorLine(b.pos, n1)) { b.path.shift(); continue; }
        b.cutT = 0.15;
      }
      // Treppen- und Sprungknoten genau anlaufen, normale Knoten duerfen etwas abgekuerzt werden
      const nx = b.path.length > 1 ? N[b.path[1]].p : null;
      const prec = Math.abs(n0.p[1] - b.pos[1]) > 0.2 || (nx && Math.abs(nx[1] - n0.p[1]) > 0.2);
      const reach = prec ? 0.3 : b.path.length > 1 ? 0.55 : 0.22;
      // erst weiter, wenn der Weg zum naechsten Punkt koerperbreit frei ist (sonst bis an den Knoten ran)
      const need = b.exact ? 0.12 : reach;
      if (d0 < need && (d0 < 0.12 || !nx || R.g.lineWalk(b.pos, nx))) { b.lastPop = b.path.shift(); b.blockN = 0; b.exact = false; continue; }
      break;
    }
    if (!b.path.length) { this._steer(b, dt, 0, 0); this._integrate(b, dt); return; }
    const tp = N[b.path[0]].p;
    const dx = tp[0] - b.pos[0], dz = tp[2] - b.pos[2];
    const dh = Math.hypot(dx, dz) || 1e-6;
    let sp = (run ? b.runSp : b.walkSp) * b.spMul;
    if (dh < 2 && (Math.abs(tp[1] - b.pos[1]) > 0.2 || (b.path.length > 1 && Math.abs(N[b.path[1]].p[1] - tp[1]) > 0.2))) sp = Math.min(sp, 2.2);
    if (b.path.length === 1) sp = Math.min(sp, Math.max(0.9, Math.sqrt(2 * BOT_ACC * 0.6 * dh)));   // vor dem Ziel abbremsen
    else if (dh < 2.4) {                                                                                // vor engen Kurven langsamer
      const n1 = N[b.path[1]].p, ex = n1[0] - tp[0], ez = n1[2] - tp[2], el = Math.hypot(ex, ez) || 1;
      sp *= 0.6 + 0.4 * Math.max(0, (dx / dh * ex + dz / dh * ez) / el);
    }
    this._steer(b, dt, (dx / dh) * sp, (dz / dh) * sp);
    const moved = this._integrate(b, dt);
    if (!moved && sp > 0.6) {
      if (++b.blockN > 8) {
        b.blockN = 0;
        // zuerst einen Schritt zurueck zum letzten Knoten und genau von dort neu anlaufen, dann neu planen, zuletzt versetzen
        if (b.lastPop != null && !b.backed) { b.backed = true; b.path.unshift(b.lastPop); b.exact = true; }
        else if (b.goal != null && !b.replanned) { b.replanned = true; this._goTo(b, b.goal, b.goalOpts); }
        else this._unstick(b);
      }
    } else b.blockN = 0;
    // Blick: auf den Weg ein paar Meter voraus (nicht auf den Knoten)
    const lp = this._lookPoint(b, 2.6);
    if (dist2(lp, b.pos) > 0.3) this._aimYaw(b, yawTo(b.pos, lp), dt, 6.5, 8);
    this._aimPitch(b, 0, dt, 5);
    // Haenger erkennen: 1,2 s kaum Fortschritt -> neu planen, dann neues Ziel, zuletzt versetzen (nur ausser Sicht)
    b.chkT += dt;
    if (b.chkT >= 1.2) {
      b.chkT = 0;
      if (b.chkPos && dist2(b.chkPos, b.pos) < 0.3 && b.path.length) {
        if (++b.stuckN >= 2) this._unstick(b); else if (b.goal != null) this._goTo(b, b.goal, b.goalOpts);
      } else { b.stuckN = 0; if (b.chkPos && dist2(b.chkPos, b.pos) > 1.5) { b.replanned = false; b.backed = false; b.unstickN = 0; } }
      b.chkPos = b.pos.slice();
    }
    if (Math.hypot(b.vx, b.vz) > 4.6) b.fl |= 2;
    b.st = 0;
    const indoor = R.M.isIndoor(b.pos[0], b.pos[1] + 1, b.pos[2]);
    if (indoor && b.id % 3 === 0) b.fl |= 4; else b.fl &= ~4;
  }

  _bot(b, dt) {
    if (!b.alive) return;
    const R = this.room, T = R.time;
    const from = b.pos;
    b.spMul = 1;
    if (b.snapTo) {                      // Entklemmen: in 1 bis 2 s zum naechsten Knoten gleiten statt zu springen
      const q = b.snapTo, d = dist(b.pos, q), st = Math.min(d, 4.5 * dt);
      b.pos = d < 0.02 ? [...q] : [b.pos[0] + (q[0] - b.pos[0]) * st / d, b.pos[1] + (q[1] - b.pos[1]) * st / d, b.pos[2] + (q[2] - b.pos[2]) * st / d];
      b.vx = 0; b.vz = 0;
      if (d <= 4.5 * dt) b.snapTo = null;
    } else this._botThink(b, dt);
    // eigene Schritte sind fuer andere Bots hoerbar
    if (this.cfg.hear && b.pos !== from) this._moveNoise(b, from, b.pos, 0, T, dt);
    b.hist.push([T, b.pos[0], b.pos[1], b.pos[2], b.st]);
    while (b.hist.length && b.hist[0][0] < T - 1) b.hist.shift();
  }

  _velOf(t) {
    const h = t.hist;
    if (!h || h.length < 2) return [0, 0];
    const last = h[h.length - 1];
    let first = h[0];
    for (let i = h.length - 1; i >= 0; i--) if (last[0] - h[i][0] >= 0.4) { first = h[i]; break; }
    const d = last[0] - first[0];
    if (d < 0.1) return [0, 0];
    return [(last[1] - first[1]) / d, (last[3] - first[3]) / d];
  }

  // ================================================================ REAKTION
  _startReload(b, pr) {
    b.reloadT = pr.reload;
    const cls = WD[WEAPON_IDS[b.w]]?.cls;
    this.noise(b, 'reload', b.pos, { r: cls === 'lmg' ? 13 : cls === 'pistol' ? 8 : cls === 'shotgun' ? 11 : 10, h: 1.2 });
  }

  // benommen (Blendgranate o. ae., von einem anderen Helfer gesetzt: e.stunUntil in Serverzeit): nicht gezielt handeln, unsicher bewegen
  _stunned(b, dt, T) {
    b.target = null; b.path = []; b.srch = null; b.snd = null; b.pendSnd = false; b.sus = 0; b.mode = 'patrol'; b.crouchHold = false;
    b.stunT = (b.stunT || 0) - dt;
    if (b.stunT <= 0) { b.stunT = rnd(0.3, 0.8); b.stunAng = Math.random() * Math.PI * 2; }
    this._steer(b, dt, Math.cos(b.stunAng) * 1.3, Math.sin(b.stunAng) * 1.3, 5);
    this._integrate(b, dt);
    b.yaw = wrap(b.yaw + (Math.sin(T * 5 + b.id) * 1.4 + gauss() * 0.5) * dt);
    b.pitch += (gauss() * 0.15 - b.pitch) * Math.min(1, dt * 4);
    b.st = 0; b.fl &= ~(16 | 2);
    b.nextShot = Math.max(b.nextShot, T + 0.3);
  }

  _endMode(b) {
    b.mode = 'patrol'; b.path = []; b.goal = null; b.srch = null; b.pathRest = []; b.invP = null; b.holdT = 0.2;
    b.sus = Math.min(b.sus, 0.12);
  }
  _enterListen(b, T) {
    b.mode = 'listen'; b.modeT = T + rnd(1.4, 3.2) * CHAR[b.ch].hold; b.path = []; b.invP = null;
    b.holdYaw = b.snd ? yawTo(b.pos, b.snd.look || b.snd.p) : b.yaw;
    b.holdCrouch = Math.random() < CHAR[b.ch].crouch * 0.6;
  }
  _enterHold(b, T, dur, at, crouch) {
    b.mode = 'hold'; b.modeT = T + dur; b.path = []; b.invP = null;
    b.holdYaw = at ? yawTo(b.pos, at) : b.yaw;
    b.holdCrouch = !!crouch;
  }

  // Ein Geraeusch ist da: kurz innehalten, Kopf zum Geraeusch, Kameraden informieren
  _startle(b, T) {
    const ch = CHAR[b.ch], s = b.snd;
    // laeuft schon eine Untersuchung in der Naehe und das neue Geraeusch ist nicht lauter: einfach weitermachen
    if ((b.mode === 'check' || b.mode === 'rush' || b.mode === 'search') && b.invP && dist2(b.invP, s.p) < 9 && s.g < 0.6) { b.invP = s.p.slice(); return; }
    this.stat.startle++;
    b.mode = 'startle';
    b.modeT = T + rnd(ch.freeze[0], ch.freeze[1]) * (s.g >= 0.6 ? 1 : 0.8);
    b.lookYaw = yawTo(b.pos, s.look || s.p);
    b.path = []; b.srch = null;
    b.alertT = Math.max(b.alertT, 1.5 + 3 * b.sus);
    if (s.kind !== 'callout' && s.kind !== 'down' && s.m >= 8 && s.g >= 0.25) this._callout(b, 'sound', s.p, clamp(s.m / 22, 0.3, 0.9));
  }

  // wie viele Kameraden untersuchen schon etwas in der Naehe von p, und wie viele (freie) sind naeher dran als ich
  _mates(b, p) {
    const R = this.room;
    let inv = 0, rank = 0;
    const d = dist2(b.pos, p);
    for (const m of R.ents.values()) {
      if (m === b || !m.alive || m.team !== b.team) continue;
      const busy = m.target || m.mode === 'check' || m.mode === 'rush' || m.mode === 'search' || m.mode === 'retreat';
      if (m.bot && (m.mode === 'check' || m.mode === 'rush' || m.mode === 'search') && m.invP && dist2(m.invP, p) < 14) inv++;
      else if (!busy && dist2(m.pos, p) < d) rank++;
    }
    return { inv, rank };
  }

  // Nach der Schrecksekunde entscheiden: lauschen, halten, leise nachsehen, umgehen, hinrennen, zurueckziehen
  _decide(b, T) {
    const R = this.room, s = b.snd, ch = CHAR[b.ch];
    if (!s) { this._endMode(b); return; }
    const teams = R.mode.teams;
    const att = R.modeId === 'rounds' && b.team === R.attackers(), def = R.modeId === 'rounds' && !att;
    const d = dist2(b.pos, s.p);
    const loud = s.g >= 0.6 && s.kind !== 'callout';
    const { inv, rank } = teams && this.cfg.spread ? this._mates(b, s.p) : { inv: 0, rank: 0 };
    let act;
    if (b.sus < ch.invest * 0.7) act = 'listen';
    else if (s.kind === 'down' && this.cfg.cover && d < 18) act = b.ch === 'rush' ? 'rush' : Math.random() < (b.ch === 'careful' ? 0.85 : 0.5) ? 'retreat' : 'flank';
    else if (def && d > 16 && !loud) act = 'hold';
    else if (att && b.role === 'support' && T < b.sup && !loud) act = 'hold';
    else if (teams && inv >= 2) act = 'hold';
    else if (s.kind === 'callout' && rank >= 2) act = 'hold';
    else if (teams && inv === 1 && b.ch !== 'rush') act = 'flank';
    else if (b.sus >= ch.rush && d < 32) act = 'rush';
    else act = 'check';
    if (d > 45 && !loud && act !== 'hold') act = 'listen';
    switch (act) {
      case 'listen': this._enterListen(b, T); break;
      case 'hold': this._enterHold(b, T, rnd(3, 6) * ch.hold, s.look || s.p, def || Math.random() < ch.crouch); break;
      case 'retreat': if (!this._beginRetreat(b, T, s.p)) this._enterHold(b, T, rnd(3, 5), s.p, true); break;
      case 'flank': this.stat.flank++; if (!this._beginCheck(b, T, true)) this._enterListen(b, T); break;
      case 'rush': if (!this._beginRush(b, T)) this._enterListen(b, T); break;
      default: if (!this._beginCheck(b, T, false)) this._enterListen(b, T);
    }
  }

  // naechster Knoten zu einer Stelle, auch wenn sie in einer Wand liegt (grobe Naeherung)
  _nodeAny(p) {
    const g = this.room.g;
    const n = this._nodeNear(p);
    if (n >= 0) return n;
    let best = -1, bs = Infinity;
    for (const i of nodesAround(g, p[0], p[2], 2)) { const s = dist2(g.nodes[i].p, p) + 3 * Math.abs(g.nodes[i].p[1] - p[1]); if (s < bs) { bs = s; best = i; } }
    return best;
  }

  // leise nachsehen: Weg zur Stelle, Tempo je Charakter, kurz davor stehen bleiben und den Winkel halten
  _beginCheck(b, T, flank) {
    const g = this.room.g, s = b.snd, ch = CHAR[b.ch];
    const n = this._nodeAny(s.p);
    if (n < 0) return false;
    b.invP = s.p.slice();
    if (!this._goTo(b, n, flank ? { k: 2.2 } : null)) return false;
    b.pathRest = [];
    if (b.ch !== 'rush') while (b.path.length > 2 && dist2(g.nodes[b.path[b.path.length - 1]].p, s.p) < 5) b.pathRest.unshift(b.path.pop());
    b.mode = 'check'; b.chkStart = T; b.modeT = T + 25;
    return true;
  }
  _beginRush(b, T) {
    const n = this._nodeAny(b.snd.p);
    if (n < 0 || !this._goTo(b, n)) return false;
    b.invP = b.snd.p.slice(); b.mode = 'rush'; b.modeT = T + 20; b.pathRest = [];
    return true;
  }
  _beginRetreat(b, T, from) {
    if (!this._takeCover(b, from)) return false;
    b.mode = 'retreat'; b.modeT = T + 12; b.retFrom = from.slice(); b.invP = null;
    this.stat.retreat++;
    return true;
  }

  // Suchpunkte: der Ort selbst und zwei Nachbarstellen, bevorzugt nicht einsehbare Ecken und die Laufrichtung des Gegners
  _searchPts(center, vel) {
    const g = this.room.g, M = this.room.M;
    const n0 = this._nodeAny(center);
    if (n0 < 0) return [];
    const p0 = g.nodes[n0].p, e0 = [p0[0], p0[1] + 1.5, p0[2]];
    const sp = Math.hypot(vel[0], vel[1]);
    const c = [];
    for (const i of nodesAround(g, p0[0], p0[2], 2)) {
      if (i === n0) continue;
      const n = g.nodes[i].p, d = dist2(n, p0);
      if (d < 3 || d > 10 || Math.abs(n[1] - p0[1]) > 0.9) continue;
      let sc = Math.random() * 1.5 + (M.sightClear(e0, [n[0], n[1] + 1.5, n[2]]) ? 0 : 2);
      if (sp > 1) sc += ((n[0] - p0[0]) * vel[0] + (n[2] - p0[2]) * vel[1]) / (d * sp) * 2;
      c.push([sc, i]);
    }
    c.sort((x, y) => y[0] - x[0]);
    const pts = [n0];
    for (const [, i] of c) { if (pts.length >= 3) break; if (pts.every((q) => dist2(g.nodes[q].p, g.nodes[i].p) >= 4)) pts.push(i); }
    return pts;
  }
  _beginSearch(b, center, vel, T) {
    if (!this.cfg.search) return false;
    const pts = this._searchPts(center, vel || [0, 0]);
    if (!pts.length) return false;
    this.stat.searches++;
    b.srch = { pts, i: 0, until: T + 16, dwell: 0, yaw0: b.yaw };
    b.mode = 'search'; b.modeT = T + 16; b.invP = this.room.g.nodes[pts[0]].p.slice();
    this._srchGo(b, T);
    return true;
  }
  _srchGo(b, T) {
    const s = b.srch;
    s.dwell = 0;
    if (!this._goTo(b, s.pts[s.i])) s.dwell = T + 0.8;
  }
  _searchTick(b, dt, T) {
    const s = b.srch, ch = CHAR[b.ch];
    if (!s || T > s.until) { this._endMode(b); return; }
    if (s.dwell === 0) {
      b.spMul = ch.speed > 0.9 ? 1 : Math.max(ch.speed, 0.75);
      this._follow(b, dt, T, b.ch === 'rush' && b.sus > 0.5);
      if (!b.path.length) { s.dwell = T + rnd(1.0, 2.2); s.yaw0 = b.yaw; }
      return;
    }
    this._steer(b, dt, 0, 0, 9); this._integrate(b, dt);
    this._aimYaw(b, s.yaw0 + Math.sin((T - s.dwell) * 2.1) * 1.1, dt, 4, 6);
    this._aimPitch(b, 0, dt, 5);
    b.st = 0;
    if (T >= s.dwell) { s.i++; if (s.i >= s.pts.length) this._endMode(b); else this._srchGo(b, T); }
  }

  // Zustaende ohne Gegner im Blick. Rueckgabe: true = erledigt
  _modeTick(b, dt, T) {
    const ch = CHAR[b.ch];
    switch (b.mode) {
      case 'startle':
        this._steer(b, dt, 0, 0, 12); this._integrate(b, dt);
        this._aimYaw(b, b.lookYaw, dt, 9, 11); this._aimPitch(b, 0, dt, 5);
        if (T >= b.modeT) this._decide(b, T);
        return true;
      case 'listen':
      case 'hold':
      case 'peekhold':
        this._steer(b, dt, 0, 0, 9); this._integrate(b, dt);
        b.st = b.holdCrouch ? 1 : 0;
        this._aimYaw(b, b.holdYaw + Math.sin(T * 0.9 + b.id) * 0.25, dt, 3, 5); this._aimPitch(b, 0, dt, 5);
        if (T >= b.modeT) {
          if (b.mode === 'peekhold') { b.mode = 'check'; b.path = b.pathRest; b.pathRest = []; b.modeT = T + 20; b.st = 0; if (!b.path.length) this._beginSearch(b, b.invP, null, T) || this._endMode(b); }
          else if (b.mode === 'listen' && b.sus >= ch.invest && b.snd) { if (!this._beginCheck(b, T, false)) this._endMode(b); }
          else this._endMode(b);
        }
        return true;
      case 'check':
        if (T > b.modeT || (b.sus < 0.05 && T - b.chkStart > 3)) { this._endMode(b); return true; }
        if (!b.path.length) {
          if (b.pathRest.length) { b.mode = 'peekhold'; b.modeT = T + rnd(ch.peek[0], ch.peek[1]); b.holdYaw = yawTo(b.pos, b.invP); b.holdCrouch = Math.random() < ch.crouch; }
          else if (!this._beginSearch(b, b.invP, null, T)) this._endMode(b);
          return true;
        }
        b.spMul = ch.speed;
        this._follow(b, dt, T, false);
        return true;
      case 'rush':
        if (T > b.modeT) { this._endMode(b); return true; }
        if (!b.path.length) { if (!this._beginSearch(b, b.invP, null, T)) this._endMode(b); return true; }
        this._follow(b, dt, T, true);
        return true;
      case 'search':
        this._searchTick(b, dt, T);
        return true;
      case 'retreat':
        if (T > b.modeT) { this._endMode(b); return true; }
        if (!b.path.length) { this._enterHold(b, T, rnd(4, 7), b.retFrom, true); return true; }
        this._follow(b, dt, T, true);
        return true;
      default: return false;
    }
  }

  // ================================================================ TEAM
  // Meldung an alle lebenden Kameraden (Funk mit kurzer Verzoegerung); p = was der Melder glaubt
  _callout(b, kind, p, conf) {
    const R = this.room, T = R.time;
    if (!this.cfg.callouts || !R.mode.teams || T - b.calloutT < 2.5) return;
    b.calloutT = T;
    this.stat.calls++;
    for (const m of R.ents.values()) {
      if (m === b || !m.bot || !m.alive || m.team !== b.team) continue;
      this.q.push({ t: T + rnd(0.5, 1.1) + dist(b.pos, m.pos) * 0.012, to: m.id, from: b.id, kind, conf, p: [p[0] + gauss() * 0.8, p[1], p[2] + gauss() * 0.8] });
    }
    if (this.dbgOn) { this.dbgCalls.push({ from: b.pos.slice(), p: p.slice(), t: T, kind }); if (this.dbgCalls.length > 30) this.dbgCalls.shift(); }
  }
  _deliver(T) {
    let w = 0;
    for (const c of this.q) { if (c.t > T) this.q[w++] = c; else this._receive(c, T); }
    this.q.length = w;
  }
  _receive(c, T) {
    const m = this.room.ents.get(c.to);
    if (!m || !m.alive || !m.bot || m.target || m.stunUntil > T || this.room.phase !== 'live') return;
    if (m.snd && T - m.snd.t < 3 && dist2(m.snd.p, c.p) < 6) { m.sus = Math.max(m.sus, 0.25); return; }
    m.sus = Math.min(1, m.sus + 0.3 * c.conf * CHAR[m.ch].sens);
    m.snd = { p: c.p, look: c.p, t: T, m: 8 + 10 * c.conf, kind: 'callout', g: 0.3 + 0.2 * c.conf, via: false };
    m.sndNew = true; m.pendSnd = true; m.reactAt = T + rnd(0.1, 0.3);
    m.alertT = Math.max(m.alertT, 2);
  }

  // ================================================================ Entwickler-Ansicht
  snapshot() {
    const R = this.room;
    return {
      t: R.time, map: R.mapId, mode: R.modeId, phase: R.phase, stat: { ...this.stat },
      bots: [...R.ents.values()].filter((e) => e.bot).map((e) => ({
        id: e.id, name: e.name, team: e.team, alive: e.alive, p: e.pos, yaw: e.yaw, mode: e.target ? 'combat' : e.mode, ch: CHAR[e.ch].n, role: e.role, sus: e.sus,
        snd: e.snd ? { p: e.snd.p, kind: e.snd.kind, age: R.time - e.snd.t } : null, path: e.path.slice(0, 12).map((i) => R.g.nodes[i].p), hp: e.hp, fall: !!e.fall,
      })),
      noises: this.dbgNoise.slice(-40), calls: this.dbgCalls.slice(-12),
    };
  }

  // ================================================================ Denken
  _botThink(b, dt) {
    const R = this.room;
    if (R.phase === 'prep' || R.phase === 'end' || (R.modeId === 'rounds' && R.phase !== 'live')) { b.fl = 0; b.vx = 0; b.vz = 0; b.moveIntent = false; this._settleOnly(b, dt); return; }
    const T = R.time;
    const wid = WEAPON_IDS[b.w] || b.main;
    const wd = WD[wid];
    const pr = BOT_PROF[wd.cls] || BOT_PROF.knife;
    const ch = CHAR[b.ch];
    b.alertT = Math.max(0, b.alertT - dt);
    b.sus = Math.max(0, b.sus - ch.decay * dt);
    b.moveIntent = false;
    if (b.stunUntil > T) { this._stunned(b, dt, T); return; }
    // --- Nachladen
    if (b.reloadT > 0) { b.reloadT -= dt; if (b.reloadT <= 0) { b.ammo = wd.magSize; b.coverTried = false; b.earlyRel = false; } }
    else if (!b.target && wd.magSize && b.ammo < wd.magSize * 0.5) this._startReload(b, pr);
    // --- Wahrnehmung (alle 0.15 s)
    b.senseT = (b.senseT || 0) - dt;
    if (b.senseT <= 0) {
      b.senseT = 0.15;
      const eye = [b.pos[0], b.pos[1] + EYE[b.st], b.pos[2]];
      let best = null, bd = Infinity, headOnly = false;
      const smoke = typeof R.smokeBlocks === 'function' ? R.smokeBlocks : null;       // Rauch zwischen zwei Punkten (Gegenstaende)
      for (const o of R.ents.values()) {
        if (!o.alive || o === b || (R.mode.teams && o.team === b.team)) continue;
        const d = dist(o.pos, b.pos);
        const lit = (o.fl & 4) !== 0;
        const indoor = R.M.isIndoor(o.pos[0], o.pos[1] + 1, o.pos[2]);
        let range = lit ? 42 : indoor ? 17 : 27;
        if (o.st === 1) range *= 0.8; if (o.st === 2) range *= 0.55;
        if (T - (o.lastShotT || -9) < 1.5) range = (o.fl & 32) ? Math.max(range, 18) : 50;   // Schalldaempfer verraet kaum
        if (d > range) continue;
        const ang = Math.abs(wrap(yawTo(b.pos, o.pos) - b.yaw));
        if (ang > (b.alertT > 0 || b.target ? 1.9 : 1.15) && d > 2.5) continue;
        const tgt = [o.pos[0], o.pos[1] + CHEST[o.st], o.pos[2]];
        const head = [o.pos[0], o.pos[1] + EYE[o.st] + 0.05, o.pos[2]];
        if (smoke && smoke.call(R, eye, tgt)) continue;
        // sehen UND freie Schussbahn (nicht durch Waende zielen)
        const okC = R.M.sightClear(eye, tgt) && R.M.bulletClear(eye, tgt);
        const okH = !okC && R.M.sightClear(eye, head) && R.M.bulletClear(eye, head);
        if (!okC && !okH) continue;
        if (d < bd) { bd = d; best = o; headOnly = okH; }
      }
      if (best) {
        if (b.target !== best.id) {
          // kurz nach dem letzten Sichtkontakt reagiert der Bot schneller
          b.target = best.id; b.seenT = 0;
          if (T - b.lastSeenT > 2) b.nShots = 0;      // frischer Kontakt: erste Schuesse gehen eher daneben
          b.reactT = (0.35 + Math.random() * 0.45) / b.skill * (T - b.lastSeenT < 2.5 ? 0.45 : 1);
          if (b.mode !== 'combat') { b.mode = 'combat'; b.srch = null; b.snd = null; b.pendSnd = false; }
          this._callout(b, 'contact', best.pos, 0.9);
        }
        b.aimHead = headOnly;
        b.lastKnown = best.pos.slice();
        b.lastVel = this._velOf(best);
        b.lostT = 0;
        b.sus = 1;
      } else if (b.target) {
        b.lostT += 0.15;
        if (b.lostT > 0.6) { b.target = null; b.alertT = Math.max(b.alertT, 3); }
      }
    }
    const tgt = b.target ? R.ents.get(b.target) : null;
    if (tgt && !tgt.alive) b.target = null;
    b.fl &= ~(16 | 2);   // use, sprint zuruecksetzen

    // --- Deckung (Nachladen, schwer verletzt)
    if (b.coverT > 0) {
      b.coverT -= dt;
      if (b.coverT <= 0 && this.cfg.cover && b.lastKnown && !b.target) { this._enterHold(b, T, rnd(1.2, 2.6) * ch.hold, b.lastKnown, true); b.coverT = 0; }
      else {
        if (b.path.length) { b.moveIntent = true; this._follow(b, dt, T, true); return; }
        const close = b.target && tgt && dist2(b.pos, tgt.pos) < 7;
        if (!close) {
          b.st = 1;
          this._steer(b, dt, 0, 0); this._integrate(b, dt);
          if (b.lastKnown) this._aimYaw(b, yawTo(b.pos, b.lastKnown), dt, 3, 5);
          this._aimPitch(b, 0, dt, 5);
          return;
        }
        b.coverT = 0;   // Gegner steht direkt davor: kaempfen
      }
    }

    if (b.target && tgt) { b.mode = 'combat'; this._botCombat(b, tgt, dt, T, wid, wd, pr); return; }
    if (b.mode === 'combat') b.mode = 'patrol';
    // --- Gehoertes: nach kurzer Reaktionszeit innehalten und zum Geraeusch drehen
    if (b.pendSnd && T >= b.reactAt) { b.pendSnd = false; b.sndNew = false; if (b.snd) this._startle(b, T); }
    if (b.mode !== 'patrol' && this._modeTick(b, dt, T)) { b.moveIntent = b.path.length > 0; return; }
    b.crouchHold = false;
    b.strafeOff = 0;
    // --- Granate auf zuletzt gesehene Stelle (selten: nur manche Bots, einmal pro Leben)
    if (!b.nadeThrown && b.nadeLove && b.lastKnown && T - b.lastSeenT > 0.8 && T - b.lastSeenT < 5 && Math.random() < 0.01) this._botNade(b, T);
    // --- Gegner verloren: letzte bekannte Stelle und Laufrichtung absuchen (sonst wie frueher hinlaufen)
    if (b.lastKnown && b.alertT > 0) {
      if (this.cfg.search) {
        const lk = b.lastKnown;
        if (T - b.lastSeenT < 14 && this._beginSearch(b, lk, b.lastVel, T)) { b.lastKnown = null; this._modeTick(b, dt, T); return; }
        b.lastKnown = null;
      } else if (!b.path.length) {
        const n = this._nearestNode(b.lastKnown);
        if (n >= 0) this._goTo(b, n);
        b.lastKnown = null;
      }
    }
    // --- kein Ziel: Ziel des Modus oder Streife
    const att = R.modeId === 'rounds' && b.team === R.attackers();
    if (!b.path.length) {
      b.holdT -= dt;
      const obj = att ? R.M.OBJECTIVES.find((o) => o.id === R._botPlan?.obj) : null;
      this._steer(b, dt, 0, 0); this._integrate(b, dt);
      if (obj && inBox(b.pos, obj, 0.3)) {
        b.fl |= 16;            // Ziel sichern
        b.st = 1;
        this._aimYaw(b, b.yaw + Math.sin(T * 0.7 + b.id) * 0.5, dt, 1.5, 3);
        return;
      }
      // Eroberung: auf dem Punkt bleiben, solange er Hilfe braucht
      let domHold = false;
      if (R.modeId === 'dom' && b.domId) {
        const q = R.domS.find((x) => x.id === b.domId);
        if (q && dist2(b.pos, q.p) < q.r - 0.4 && (q.o !== b.team || (q.c && q.c !== b.team))) domHold = true;
      }
      if (b.holdT > 0 || domHold) {
        if (domHold && b.holdT <= 0) {
          // kleine Runde im Bereich des Punktes, damit der Bot nicht erstarrt
          const q = R.domS.find((x) => x.id === b.domId);
          const near = this._nodesNear(q.p, 2.4, q.p[1]);
          if (near.length && this._goTo(b, pick(near))) { b.holdT = rnd(1.5, 3.5); return; }
          b.holdT = 1;
        }
        // Position halten und Ecken beobachten
        b.st = (R.modeId === 'rounds' && !att) || b.overwatch ? 1 : 0;
        if (b.lookYaw !== undefined && b.alertT > 0) this._aimYaw(b, b.lookYaw, dt, 3, 5);
        else this._aimYaw(b, b.yaw + Math.sin(T * 0.4 + b.id * 2) * 0.5 + Math.sin(T * 0.13 + b.id) * 0.4, dt, 1.8, 3);
        this._aimPitch(b, 0, dt, 5);
        return;
      }
      b.overwatch = false;
      if (!this._goTo(b, this._chooseGoal(b), b.goalOpts)) { b.holdT = 1; return; }
      b.holdT = b.overwatch ? rnd(8, 14) : R.modeId === 'rounds' && !att ? 8 + Math.random() * 14 : R.modeId === 'dom' ? rnd(3, 8) : 1 + Math.random() * 3;
      if (!b.path.length) return;
    }
    // --- dem Pfad folgen (kleine Zufallspausen mit Umschauen, wenn nichts los ist)
    const run = (b.alertT > 0 && b.ch !== 'careful') || (R.modeId === 'rounds' && R.phaseT > R.mode.roundTime - 25) || (R.modeId === 'dom' && b.holdT > 2);
    b.moveIntent = true;
    if (b.pauseT > 0) {
      b.pauseT -= dt; b.chkT = 0; b.chkPos = null;
      b.moveIntent = false;
      this._steer(b, dt, 0, 0, 9); this._integrate(b, dt);
      this._aimYaw(b, b.pauseYaw, dt, 3.5, 5);
      this._aimPitch(b, 0, dt, 5);
      return;
    }
    if (!run && Math.random() < dt * 0.09) { b.pauseT = rnd(0.4, 1.3); b.pauseYaw = b.yaw + rnd(-1, 1) * 1.4; }
    this._follow(b, dt, T, run);
  }

  // Hoehe nachfuehren, ohne zu laufen (Vorbereitung, Rundenpause)
  _settleOnly(b, dt) {
    b.mvT = undefined;
    this._integrate(b, dt);
  }

  // Kampf: drehen, Abstand halten, seitlich pendeln, vorhalten und schiessen
  _botCombat(b, tgt, dt, T, wid, wd, pr) {
    b.seenT += dt;
    b.lastSeenT = T;
    b.path = [];
    const D = dist2(b.pos, tgt.pos);
    // rechtzeitig in Deckung nachladen (Magazin fast leer, Gegner nicht nah)
    if (this.cfg.cover && b.reloadT <= 0 && wd.magSize && b.ammo <= wd.magSize * 0.2 && D > 6 && !b.earlyRel) {
      b.earlyRel = true;
      if (Math.random() < CHAR[b.ch].cover + 0.3) this._startReload(b, pr);
    }
    if (b.reloadT > 0 && !b.coverTried) {
      b.coverTried = true;
      if (D > 5 && Math.random() < 0.7 && this._takeCover(b, tgt.pos)) { b.coverT = 3 + Math.random() * 2; return; }
    }
    if (b.hp < 40 && !b.hurtCover) {
      b.hurtCover = true;
      if (Math.random() < 0.6 && this._takeCover(b, tgt.pos)) { b.coverT = 3 + Math.random() * 3; return; }
    }
    // getroffen und Gegner weit weg: vorsichtige Bots gehen kurz in Deckung und schauen dann wieder um die Ecke
    if (this.cfg.cover && b.hp < 85 && T - b.hurtT < 1.2 && T - b.peekCoverT > 6 && D > 7 && b.nShots > 2) {
      b.peekCoverT = T;
      if (Math.random() < CHAR[b.ch].cover && this._takeCover(b, tgt.pos)) { b.coverT = 1.5 + Math.random() * 1.8; return; }
    }
    if (b.crouchHold === false && Math.random() < dt * 0.4) b.crouchHold = Math.random() < 0.45;
    b.st = b.crouchHold ? 1 : 0;
    // Vorhalten: dorthin zielen, wo das Ziel gleich ist (unvollkommen, je nach Koennen)
    const tv = this._velOf(tgt);
    const lead = clamp(0.1 + D * 0.004, 0.1, 0.35) * (0.5 + 0.5 * Math.min(1, b.skill));
    const aimPos = [tgt.pos[0] + tv[0] * lead, tgt.pos[1], tgt.pos[2] + tv[1] * lead];
    const want = yawTo(b.pos, aimPos);
    // zuerst etwas zittrig, dann ruhiger
    const wob = Math.sin(T * 7 + b.id) * 0.035 * (1 - Math.min(1, b.seenT / 2));
    this._aimYaw(b, want + wob, dt, 6 + 3 * b.skill, 10);
    // Abstand halten und pendeln
    const fx = -Math.sin(want), fz = -Math.cos(want), lx = -Math.cos(want), lz = Math.sin(want);
    const far = pr.far * (0.85 + (b.id % 5) * 0.06);
    let rad = 0;
    const defend = this.room.modeId === 'rounds' && b.team !== this.room.attackers();
    if (D > far && !defend) rad = 1; else if (D < pr.near) rad = -1;
    let side = 0;
    if (!b.crouchHold && b.reactT <= 0.4 && D > 3) {
      b.strafeT -= dt;
      if (b.strafeT <= 0) { b.strafeT = 0.6 + Math.random() * 1.3; b.strafeDir = Math.random() < 0.5 ? -1 : 1; }
      if (Math.abs(b.strafeOff) > 1.9) b.strafeDir = b.strafeOff > 0 ? -1 : 1;
      side = b.strafeDir;
    }
    const chase = (wd.cls === 'shotgun' || !wd.cls) && D > 2.5 && !defend;
    const rs = rad > 0 ? (chase ? b.runSp * 0.95 : b.walkSp * 0.85) : 2.4;
    this._steer(b, dt, fx * rad * rs + lx * side * 1.8, fz * rad * rs + lz * side * 1.8, 9);
    if (!this._integrate(b, dt) && side) b.strafeDir *= -1;
    b.strafeOff += (b.vx * lx + b.vz * lz) * dt;
    if (Math.hypot(b.vx, b.vz) > 4.6) b.fl |= 2;
    // Neigung des Laufs
    const eyeY = b.pos[1] + EYE[b.st], ty = tgt.pos[1] + (b.aimHead ? EYE[tgt.st] : CHEST[tgt.st]);
    this._aimPitch(b, Math.atan2(ty - eyeY, Math.max(0.5, dist2(b.pos, tgt.pos))), dt, 9);
    b.reactT -= dt;
    if (b.reloadT <= 0 && (b.ammo > 0 || !wd.magSize) && b.reactT <= 0 && Math.abs(wrap(want - b.yaw)) < 0.16 && T >= b.nextShot && D <= pr.reach) this._botShoot(b, tgt, T, wid, wd, pr, tv);
  }

  _botShoot(b, t, T, wid, d, pr, tv) {
    const R = this.room;
    const knife = wid === 'knife';
    const cyc = d.rpm ? 60 / d.rpm : 0.6;
    // Salven: Automaten feuern mehrere Schuesse und pausieren; Einzelschuss-Waffen mit eigener Pause
    if (b.burst <= 0) b.burst = rndInt(pr.burst[0], pr.burst[1]);
    b.burst--;
    if (!d.auto) b.nextShot = T + Math.max(cyc * 1.05, rnd(pr.gap[0], pr.gap[1]));
    else b.nextShot = T + cyc * (1 + Math.random() * 0.12) + (b.burst <= 0 ? rnd(pr.pause[0], pr.pause[1]) : 0);
    b.lastShotT = T;
    if (!knife && --b.ammo <= 0) { b.ammo = 0; this._startReload(b, pr); b.coverTried = false; b.burst = 0; }
    const eye = [b.pos[0], b.pos[1] + EYE[b.st] - 0.08, b.pos[2]];
    const aim = [t.pos[0], t.pos[1] + (b.aimHead ? EYE[t.st] : CHEST[t.st]), t.pos[2]];
    const D = dist(eye, aim);
    if (knife) {
      if (D > 1.9) return;
      if (Math.random() < 0.72 * b.skill + 0.15) R._damage(b, t, 'chest', d.lightDamage * 0.9, 'knife', eye, { D });
      return;
    }
    // faire Treffer: erste Schuesse auf ein neues Ziel gehen meist vorbei, die Genauigkeit waechst
    const ramp = [0.16, 0.38, 0.65, 0.88][Math.min(3, b.nShots)];
    b.nShots++;
    const speed = Math.hypot(tv[0], tv[1]);
    const moving = Math.min(1, speed / 4);
    let p = pr.a0 - Math.max(0, D - 5) * pr.kd - moving * 0.18 - (t.st === 1 ? 0.07 : t.st === 2 ? 0.16 : 0) - Math.abs(t.lean) * 0.1;
    p = clamp(p * b.skill * ramp, 0.03, 0.7);
    const hurtCap = (dm, part) => (part === 'head' ? dm : Math.min(dm, 88));
    let hits = 0, nPel = 1;
    if (d.pellets) {
      nPel = d.pellets;
      // Schrot: Anteil der Kugeln im Ziel hangt von Streukegel und Entfernung ab
      const spread = Math.tan(((d.pelletSpreadDeg || 3) * Math.PI) / 180) * Math.max(D, 0.5) * 1.3 + 0.12;
      const f = Math.min(1, (0.38 / spread) ** 2) * (0.4 + 0.6 * ramp) * (0.55 + 0.45 * b.skill);
      for (let i = 0; i < d.pellets; i++) if (Math.random() < f) hits++;
    } else hits = Math.random() < p ? 1 : 0;
    if (hits && !R.M.bulletClear(eye, aim)) hits = 0;
    let end;
    if (hits) {
      const r = Math.random();
      const part = d.pellets ? 'chest' : r < 0.08 ? 'head' : r < 0.5 ? 'chest' : r < 0.74 ? 'body' : r < 0.88 ? 'arm' : 'leg';
      const mult = part === 'head' ? d.headMult : part === 'arm' || part === 'leg' ? d.limbMult : part === 'chest' ? d.armorMult : 1;
      end = aim;
      R.events.push(['shot', b.id, b.w, ...eye.map(r2), ...end.map(r2), nPel, 0]);
      R._damage(b, t, part, hurtCap(d.damage * mult * 0.85 * falloffMul(wid, D) * hits, part), wid, eye, { D });
    } else {
      // knapp vorbei (bei Bewegung meist hinter dem Ziel), weiter hinaus verlaengert, aber an Waenden gestoppt
      const sc = 0.7 + (1 - ramp) * 1.3;
      const off = [(Math.random() - 0.5) * 1.6 * sc - tv[0] * rnd(0.1, 0.4), (Math.random() - 0.3) * 1.0 * sc, (Math.random() - 0.5) * 1.6 * sc - tv[1] * rnd(0.1, 0.4)];
      const m = [aim[0] + off[0] - eye[0], aim[1] + off[1] - eye[1], aim[2] + off[2] - eye[2]];
      const l = Math.hypot(...m) || 1;
      end = [eye[0] + (m[0] / l) * (D + 25), eye[1] + (m[1] / l) * (D + 25), eye[2] + (m[2] / l) * (D + 25)];
      const fh = R.M.firstHit(eye, end);
      if (fh >= 0) end = [eye[0] + (end[0] - eye[0]) * fh, eye[1] + (end[1] - eye[1]) * fh, eye[2] + (end[2] - eye[2]) * fh];
      R.events.push(['shot', b.id, b.w, ...eye.map(r2), ...end.map(r2), nPel, 0]);
    }
    this.onShot(b, b.w, d, 0, eye, end);
    b.maskLv = 32; b.maskT = T;          // eigene Schuesse uebertoenen alles andere
  }
}

function segDist(p, a, b) {
  const v = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = v[0] * v[0] + v[1] * v[1] + v[2] * v[2];
  const k = l ? clamp(((p[0] - a[0]) * v[0] + (p[1] - a[1]) * v[1] + (p[2] - a[2]) * v[2]) / l, 0, 1) : 0;
  return dist(p, [a[0] + v[0] * k, a[1] + v[1] * k, a[2] + v[2] * k]);
}
