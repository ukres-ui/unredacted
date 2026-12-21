// Fortschritt des Spielers: Level 1..60, Waffenlevel 1..10, Aufsätze, Tarnungen, Ausrüstung,
// Tagesaufträge und Statistik. Liegt in localStorage, fehlerfest (kaputte Daten -> Standardwerte).
// Läuft auch in Node (ohne Browser): dann ohne Speichern oder mit eigenem Speicher (new Progress({ storage })).
import WD from '../data/weapons.json' with { type: 'json' };
import { GEAR, GEAR_THROW, GEAR_TAC, GEAR_OFFER, DEFAULT_GEAR, gearUnlocked } from '../shared/gear.js';
import { FINISHES, OUTFIT_LEN, SLOTS, defaultOutfit, sanitizeOutfit, encodeOutfit, isDefaultCode, unlockLevel, clampToLevel, randomOutfit, GUN_SLOTS, gunUnlockLevel, defaultVis, sanitizeVis, sanitizeEngrave } from '../shared/cosmetics.js';

const KEY = 'unredacted.progress.v1';
export const MAX_LEVEL = 60;
export const MAX_WEAPON_LEVEL = 10;

// ---------------------------------------------------------------- Kurve
// XP, die man im Level n braucht, um n+1 zu erreichen. Level 2 nach etwa 2 Abschüssen (200 XP),
// Level 18 nach ein paar Stunden (ca. 30 000 XP), Level 60 nach etwa 30 Stunden.
export function stepForLevel(n) {
  if (n < 1 || n >= MAX_LEVEL) return 0;
  const raw = n <= 17 ? 200 + 17.8 * (n - 1) * (n - 1) : 4750 + 100 * (n - 17);
  return Math.round(raw / 10) * 10;
}
// gesamte XP, die man für das Erreichen von Level L braucht
const CUM = [0, 0];
for (let n = 1; n < MAX_LEVEL; n++) CUM[n + 1] = CUM[n] + stepForLevel(n);
export const xpToReach = (level) => CUM[Math.max(1, Math.min(MAX_LEVEL, level))];
export function levelFromXp(xp) {
  let l = 1;
  while (l < MAX_LEVEL && xp >= CUM[l + 1]) l++;
  return l;
}
// Waffen-XP: Stufe n -> n+1
export const weaponStep = (n) => (n < 1 || n >= MAX_WEAPON_LEVEL ? 0 : 500 + 150 * (n - 1));
const WCUM = [0, 0];
for (let n = 1; n < MAX_WEAPON_LEVEL; n++) WCUM[n + 1] = WCUM[n] + weaponStep(n);
export function weaponLevelFromXp(xp) {
  let l = 1;
  while (l < MAX_WEAPON_LEVEL && xp >= WCUM[l + 1]) l++;
  return l;
}
export const weaponXpToReach = (level) => WCUM[Math.max(1, Math.min(MAX_WEAPON_LEVEL, level))];

// ---------------------------------------------------------------- Ränge (10 Stufen à 6 Level)
export const RANKS = ['Neuling', 'Anwärter', 'Streife', 'Fahnder', 'Ermittler', 'Zugführer', 'Einsatzleiter', 'Gruppenleiter', 'Direktor', 'Ungeschwärzt'];
export function rankOf(level) {
  const tier = Math.max(1, Math.min(10, Math.ceil(level / 6)));
  return { tier, name: RANKS[tier - 1], from: (tier - 1) * 6 + 1, to: tier * 6 };
}

// ---------------------------------------------------------------- Waffen, Aufsätze, Tarnungen
export const WEAPON_IDS = ['g17', 'ak74m', 'knife', 'm67', 'pp19', 'saiga', 'ar15', 'rpk16', 'deagle', 'sv98'];
export const GUN_IDS = WEAPON_IDS.filter((id) => WD[id] && WD[id].cls);
export const PRIMARY_IDS = GUN_IDS.filter((id) => WD[id].cls !== 'pistol');
export const SECONDARY_IDS = GUN_IDS.filter((id) => WD[id].cls === 'pistol');
export const CLASS_NAME = { pistol: 'Pistole', smg: 'Maschinenpistole', ar: 'Sturmgewehr', lmg: 'Leichtes MG', shotgun: 'Schrotflinte', sniper: 'Scharfschützengewehr' };
export const weaponName = (id) => (WD[id] && WD[id].name) || id;
export const weaponUnlockLevel = (id) => (WD[id] && WD[id].unlock) || 1;

// Aufsätze: bit = Wert im Netz (`lo`-Nachricht), lvl = nötiges Waffenlevel
export const ATTACHMENTS = [
  { id: 'dot', bit: 1, lvl: 2, name: 'Rotpunktvisier', desc: 'Klares Zielbild, schnelleres Anvisieren.', ok: (w) => !w.scope },
  { id: 'grip', bit: 4, lvl: 3, name: 'Vordergriff', desc: 'Weniger Rückstoß beim Dauerfeuer.', ok: (w) => w.cls !== 'pistol' },
  { id: 'sup', bit: 2, lvl: 4, name: 'Schalldämpfer', desc: 'Schüsse sind leiser und tauchen nicht auf der Mini-Karte auf.', ok: () => true },
  { id: 'mag', bit: 8, lvl: 5, name: 'Großes Magazin', desc: 'Mehr Schuss, bevor du nachladen musst.', ok: () => true },
];
// Waffen-Lacke und Tarnungen: die ersten sechs wie bisher, dazu viele neue (Liste in shared/cosmetics.js)
export const CAMOS = FINISHES.map(({ id, name, lvl, col }) => ({ id, name, lvl, col }));
export const attachmentsFor = (id) => (WD[id] && WD[id].cls ? ATTACHMENTS.filter((a) => a.ok(WD[id])) : []);

// ---------------------------------------------------------------- Tagesaufträge
// kind -> Zähler, der aus den XP-Meldungen des Servers (Schlüssel) abgeleitet wird
const ORDER_TYPES = [
  { kind: 'kills', text: (n) => `${n} Gegner ausschalten`, goals: [8, 12, 20], xp: [300, 450, 700] },
  { kind: 'head', text: (n) => `${n} Kopftreffer-Abschüsse`, goals: [3, 5, 8], xp: [350, 500, 800] },
  { kind: 'cls:ar', text: (n) => `${n} Abschüsse mit Sturmgewehren`, goals: [6, 10, 15], xp: [300, 450, 650] },
  { kind: 'cls:smg', text: (n) => `${n} Abschüsse mit Maschinenpistolen`, goals: [5, 8, 12], xp: [300, 450, 650] },
  { kind: 'cls:pistol', text: (n) => `${n} Abschüsse mit Pistolen`, goals: [3, 5, 8], xp: [350, 500, 750] },
  { kind: 'cls:shotgun', text: (n) => `${n} Abschüsse mit Schrotflinten`, goals: [3, 5, 8], xp: [350, 500, 750] },
  { kind: 'cls:sniper', text: (n) => `${n} Abschüsse mit dem Scharfschützengewehr`, goals: [2, 4, 6], xp: [400, 600, 800] },
  { kind: 'cls:lmg', text: (n) => `${n} Abschüsse mit dem leichten MG`, goals: [4, 7, 10], xp: [300, 450, 650] },
  { kind: 'knife', text: (n) => `${n} Messer-Abschüsse`, goals: [1, 2, 3], xp: [400, 600, 900] },
  { kind: 'multi', text: (n) => `${n} Doppel- oder Mehrfach-Abschüsse`, goals: [1, 2, 3], xp: [350, 550, 800] },
  { kind: 'long', text: (n) => `${n} Weitschüsse`, goals: [1, 2, 3], xp: [350, 550, 800] },
  { kind: 'win', text: (n) => (n === 1 ? 'Ein Spiel gewinnen' : `${n} Spiele gewinnen`), goals: [1, 2, 3], xp: [400, 650, 900] },
  { kind: 'objective', text: (n) => `${n} Ziele sichern oder Punkte erobern`, goals: [2, 3, 5], xp: [350, 500, 750] },
  { kind: 'streak', text: (n) => `${n} Serienbelohnungen auslösen`, goals: [1, 2, 3], xp: [350, 550, 800] },
  { kind: 'revenge', text: (n) => `${n}× Rache nehmen`, goals: [1, 2, 3], xp: [300, 450, 650] },
];

// kleiner fester Zufall (damit dieselben Aufträge für einen Tag immer gleich sind)
function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
export const dayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export function makeOrders(day) {
  const r = rng([...day].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7));
  const pool = ORDER_TYPES.slice();
  const out = [];
  for (let i = 0; i < 3 && pool.length; i++) {
    const t = pool.splice(Math.floor(r() * pool.length), 1)[0];
    const g = Math.floor(r() * 3);
    out.push({ kind: t.kind, goal: t.goals[g], xp: t.xp[g], have: 0, done: false });
  }
  return out;
}
export const orderText = (o) => (ORDER_TYPES.find((t) => t.kind === o.kind) || ORDER_TYPES[0]).text(o.goal);

// ---------------------------------------------------------------- Aufbau
const num = (v, lo, hi, d) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
const blankCos = () => ({ outfit: defaultOutfit(), saved: [null, null, null, null, null], vis: {}, engr: {} });
const blankStats = () => ({ kills: 0, deaths: 0, head: 0, bestStreak: 0, time: 0, wins: 0, matches: 0 });
// Schlüssel, die Waffen-XP bringen (kein Waffenbezug bei Zielen, Sieg, Serie ...)
const WEAPON_XP_KEYS = new Set(['kill', 'head', 'assist', 'first', 'revenge', 'double', 'multi', 'long', 'stop']);

export class Progress {
  constructor(opts = {}) {
    this._storage = opts.storage !== undefined ? opts.storage : (typeof localStorage !== 'undefined' ? localStorage : null);
    this._now = opts.now || (() => new Date());
    this._fn = [];
    this.xp = 0;
    this.wxp = {};
    this.stats = blankStats();
    this.loadout = { primary: 'ak74m', secondary: 'g17', att: {}, camo: {}, gear: { ...DEFAULT_GEAR } };
    this.cos = blankCos();     // Cosmetics: Outfit, 5 Outfit-Plaetze, Waffen-Optik, Gravur
    this.day = '';
    this.orders = [];
    this._dirty = false;
    this._saveT = 0;
    this._load();
    this._sanitizeLoadout();
    this.cos.outfit = clampToLevel(this.cos.outfit, this.level);
    this._rollOrders();
  }

  // ---- Lesen / Schreiben
  _load() {
    let s = null;
    try { s = JSON.parse((this._storage && this._storage.getItem(KEY)) || 'null'); } catch (e) { s = null; }
    if (!s || typeof s !== 'object') return;
    this.xp = Math.floor(num(s.xp, 0, xpToReach(MAX_LEVEL), 0));
    if (s.wxp && typeof s.wxp === 'object') for (const id of GUN_IDS.concat(['knife', 'm67'])) this.wxp[id] = Math.floor(num(s.wxp[id], 0, weaponXpToReach(MAX_WEAPON_LEVEL), 0));
    if (s.stats && typeof s.stats === 'object') for (const k of Object.keys(this.stats)) this.stats[k] = Math.floor(num(s.stats[k], 0, 1e9, 0));
    const lo = s.loadout;
    if (lo && typeof lo === 'object') {
      if (typeof lo.primary === 'string') this.loadout.primary = lo.primary;
      if (typeof lo.secondary === 'string') this.loadout.secondary = lo.secondary;
      if (lo.att && typeof lo.att === 'object') for (const id of GUN_IDS) this.loadout.att[id] = Math.floor(num(lo.att[id], 0, 15, 0));
      if (lo.camo && typeof lo.camo === 'object') for (const id of GUN_IDS) if (typeof lo.camo[id] === 'string') this.loadout.camo[id] = lo.camo[id];
      if (lo.gear && typeof lo.gear === 'object') {         // Zusatz-Gegenstaende (aeltere Spielstaende haben das nicht: dann Standard)
        if (typeof lo.gear.throw === 'string') this.loadout.gear.throw = lo.gear.throw;
        if (typeof lo.gear.tac === 'string') this.loadout.gear.tac = lo.gear.tac;
      }
    }
    const co = s.cos;                       // aeltere Spielstaende haben das nicht
    if (co && typeof co === 'object') {
      this.cos.outfit = sanitizeOutfit(co.outfit);
      if (Array.isArray(co.saved)) for (let i = 0; i < 5; i++) this.cos.saved[i] = co.saved[i] ? sanitizeOutfit(co.saved[i]) : null;
      if (co.vis && typeof co.vis === 'object') for (const id of GUN_IDS) if (co.vis[id]) this.cos.vis[id] = sanitizeVis(co.vis[id]);
      if (co.engr && typeof co.engr === 'object') for (const id of GUN_IDS) if (typeof co.engr[id] === 'string') this.cos.engr[id] = sanitizeEngrave(co.engr[id]);
    }
    if (typeof s.day === 'string' && Array.isArray(s.orders)) {
      this.day = s.day;
      this.orders = s.orders.filter((o) => o && ORDER_TYPES.some((t) => t.kind === o.kind)).slice(0, 3).map((o) => ({
        kind: o.kind, goal: Math.max(1, Math.floor(num(o.goal, 1, 999, 1))), xp: Math.floor(num(o.xp, 0, 5000, 300)), have: Math.floor(num(o.have, 0, 999, 0)), done: !!o.done }));
    }
  }
  save() {
    this._dirty = false;
    try {
      if (!this._storage) return;
      this._storage.setItem(KEY, JSON.stringify({ v: 1, xp: this.xp, wxp: this.wxp, stats: this.stats, loadout: this.loadout, cos: this.cos, day: this.day, orders: this.orders }));
    } catch (e) { /* Speicher voll oder gesperrt: egal */ }
  }
  // nicht bei jedem Treffer schreiben, sondern gebündelt
  _touch() { this._dirty = true; if (!this._saveT) this._saveT = setTimeout(() => { this._saveT = 0; if (this._dirty) this.save(); }, 1500); }
  reset() { this.xp = 0; this.wxp = {}; this.stats = blankStats(); this.loadout = { primary: 'ak74m', secondary: 'g17', att: {}, camo: {}, gear: { ...DEFAULT_GEAR } }; this.cos = blankCos(); this.day = ''; this._rollOrders(); this.save(); this._emit('reset', {}); }

  // ---- Ereignisse
  on(fn) { this._fn.push(fn); return () => { this._fn = this._fn.filter((f) => f !== fn); }; }
  _emit(ev, data) { for (const f of this._fn.slice()) { try { f(ev, data); } catch (e) { console.warn('Progress-Listener', e); } } }

  // ---- Level und XP
  get level() { return levelFromXp(this.xp); }
  get xpInLevel() { const l = this.level; return l >= MAX_LEVEL ? 0 : this.xp - CUM[l]; }
  get xpForLevel() { return stepForLevel(this.level); }
  get rank() { return rankOf(this.level); }
  get kd() { return this.stats.deaths ? this.stats.kills / this.stats.deaths : this.stats.kills; }

  isUnlocked(id) { return this.level >= weaponUnlockLevel(id); }
  weaponLevel(id) { return weaponLevelFromXp(this.wxp[id] || 0); }
  weaponXpInLevel(id) { const l = this.weaponLevel(id); return l >= MAX_WEAPON_LEVEL ? 0 : (this.wxp[id] || 0) - WCUM[l]; }
  weaponXpForLevel(id) { return weaponStep(this.weaponLevel(id)); }
  isAttUnlocked(id, att) { const a = typeof att === 'string' ? ATTACHMENTS.find((x) => x.id === att) : att; return !!a && this.weaponLevel(id) >= a.lvl; }
  isCamoUnlocked(id, camo) { const c = CAMOS.find((x) => x.id === camo); return !!c && this.weaponLevel(id) >= c.lvl; }

  // menge XP mit Grund (Schlüssel wie vom Server) und Waffe; gibt Liste neuer Freischaltungen zurück
  addXp(menge, key = 'misc', waffenId = null) {
    menge = Math.floor(Number(menge));
    if (!(menge > 0)) return [];
    const unlocked = [];
    const before = this.level;
    this.xp = Math.min(xpToReach(MAX_LEVEL), this.xp + menge);
    this._count(key, waffenId);
    // Waffen-XP
    if (waffenId && WEAPON_XP_KEYS.has(key) && (WD[waffenId])) {
      const wb = this.weaponLevel(waffenId);
      this.wxp[waffenId] = Math.min(weaponXpToReach(MAX_WEAPON_LEVEL), (this.wxp[waffenId] || 0) + menge);
      const wa = this.weaponLevel(waffenId);
      for (let l = wb + 1; l <= wa; l++) {
        const items = [];
        for (const a of attachmentsFor(waffenId)) if (a.lvl === l) items.push({ kind: 'attachment', id: a.id, weapon: waffenId, label: `${a.name} für ${weaponName(waffenId)}` });
        for (const c of CAMOS) if (c.lvl === l && c.id !== 'none' && WD[waffenId].cls) items.push({ kind: 'camo', id: c.id, weapon: waffenId, label: `Tarnung ${c.name} für ${weaponName(waffenId)}` });
        this._emit('weaponlevel', { id: waffenId, level: l, items });
        for (const it of items) { unlocked.push(it); this._emit('unlock', it); }
      }
    }
    this._emit('xp', { amount: menge, key, weapon: waffenId });
    const after = this.level;
    if (after > before) {
      const items = [];
      for (let l = before + 1; l <= after; l++) {
        for (const id of WEAPON_IDS) if (WD[id] && WD[id].unlock === l && l > 1) items.push({ kind: 'weapon', id, label: weaponName(id) });
        for (const k of GEAR_OFFER) if (GEAR[k].level === l && l > 1) items.push({ kind: 'gear', id: k, label: GEAR[k].name });
        if (l % 6 === 1 && l > 1) items.push({ kind: 'rank', id: rankOf(l).name, label: `Rang ${rankOf(l).name}` });
      }
      for (const it of items) { unlocked.push(it); if (it.kind === 'weapon') this._emit('unlock', it); }
      this._emit('level', { level: after, from: before, unlocked: items });
      this._sanitizeLoadout();
    }
    this._touch();
    return unlocked;
  }

  // Zähler für Statistik und Tagesaufträge aus den XP-Meldungen
  _count(key, wid) {
    const S = this.stats;
    const bump = (kind, n = 1) => this._orderStep(kind, n);
    if (key === 'kill') {
      S.kills++; bump('kills');
      const d = wid && WD[wid];
      if (wid === 'knife') bump('knife');
      else if (d && d.cls) bump('cls:' + d.cls);
    } else if (key === 'head') { S.head++; bump('head'); }
    else if (key === 'double' || key === 'multi') bump('multi');
    else if (key === 'long') bump('long');
    else if (key === 'win') { S.wins++; bump('win'); }
    else if (key === 'match') S.matches++;
    else if (key === 'capture' || key === 'secure' || key === 'defend') bump('objective');
    else if (key === 'streak') bump('streak');
    else if (key === 'revenge') bump('revenge');
  }
  _orderStep(kind, n) {
    this._rollOrders();
    for (const o of this.orders) {
      if (o.done || o.kind !== kind) continue;
      o.have = Math.min(o.goal, o.have + n);
      if (o.have >= o.goal) {
        o.done = true;
        this._emit('order', { kind: o.kind, text: orderText(o), xp: o.xp });
        // Prämie gutschreiben (Schlüssel 'order' zählt nirgends mit)
        setTimeout(() => this.addXp(o.xp, 'order'), 0);
      }
    }
  }
  // neuer Tag -> neue Aufträge
  _rollOrders() {
    const d = dayKey(this._now());
    if (this.day === d && this.orders.length === 3) return;
    this.day = d;
    this.orders = makeOrders(d);
    this._touch();
  }
  checkDay() { this._rollOrders(); }

  // ---- Statistik von außen (Hud ruft das)
  noteDeath() { this.stats.deaths++; this._touch(); }
  noteStreak(n) { if (n > this.stats.bestStreak) { this.stats.bestStreak = n; this._touch(); } }
  tickTime(dt) { this.stats.time += dt; if (this.stats.time - (this._timeSaved || 0) > 30) { this._timeSaved = this.stats.time; this._touch(); } }

  // ---- Ausrüstung
  // Aufsätze, die (noch) nicht frei sind, fliegen raus; Haupt-/Zweitwaffe müssen frei und passend sein
  _sanitizeLoadout() {
    const L = this.loadout;
    if (!L.gear || typeof L.gear !== 'object') L.gear = { ...DEFAULT_GEAR };
    if (!GEAR_THROW.includes(L.gear.throw) || !GEAR_OFFER.includes(L.gear.throw) || !gearUnlocked(L.gear.throw, this.level)) L.gear.throw = 'm67';
    if (L.gear.tac !== 'none' && (!GEAR_TAC.includes(L.gear.tac) || !GEAR_OFFER.includes(L.gear.tac) || !gearUnlocked(L.gear.tac, this.level))) L.gear.tac = DEFAULT_GEAR.tac;
    if (!PRIMARY_IDS.includes(L.primary) || !this.isUnlocked(L.primary)) L.primary = 'ak74m';
    if (!SECONDARY_IDS.includes(L.secondary) || !this.isUnlocked(L.secondary)) L.secondary = 'g17';
    for (const id of GUN_IDS) {
      let bits = L.att[id] | 0;
      for (const a of ATTACHMENTS) if (bits & a.bit && !(this.isAttUnlocked(id, a) && a.ok(WD[id]))) bits &= ~a.bit;
      L.att[id] = bits;
      if (!L.camo[id] || !this.isCamoUnlocked(id, L.camo[id])) L.camo[id] = 'none';
    }
  }
  // Zusatz-Gegenstaende: slot 'throw' (Wurf) oder 'tac' (Taktisch, auch 'none')
  isGearUnlocked(id) { return gearUnlocked(id, this.level); }
  setGear(slot, id) {
    if (slot === 'throw' ? !GEAR_THROW.includes(id) : !(id === 'none' || GEAR_TAC.includes(id))) return false;
    if (id !== 'none' && !GEAR_OFFER.includes(id)) return false;
    if (id !== 'none' && !this.isGearUnlocked(id)) return false;
    this.loadout.gear[slot] = id; this._changed(); return true;
  }
  setPrimary(id) { if (!PRIMARY_IDS.includes(id) || !this.isUnlocked(id)) return false; this.loadout.primary = id; this._changed(); return true; }
  setSecondary(id) { if (!SECONDARY_IDS.includes(id) || !this.isUnlocked(id)) return false; this.loadout.secondary = id; this._changed(); return true; }
  toggleAtt(id, attId) {
    const a = ATTACHMENTS.find((x) => x.id === attId);
    if (!a || !WD[id] || !a.ok(WD[id]) || !this.isAttUnlocked(id, a)) return false;
    this.loadout.att[id] = (this.loadout.att[id] | 0) ^ a.bit;
    this._changed(); return true;
  }
  hasAtt(id, attId) { const a = ATTACHMENTS.find((x) => x.id === attId); return !!a && ((this.loadout.att[id] | 0) & a.bit) !== 0; }
  setCamo(id, camo) { if (!WD[id] || !WD[id].cls || !this.isCamoUnlocked(id, camo)) return false; this.loadout.camo[id] = camo; this._changed(); return true; }
  _changed() { this.save(); this._emit('loadout', this.loadout); }

  // ---- Cosmetics (Charakter und Waffen-Optik)
  // Outfit als kurzer Text fuer das Netz; leer = Originalaussehen
  get outfitCode() { const c = encodeOutfit(this.cos.outfit); return isDefaultCode(c) ? '' : c; }
  get outfit() { return this.cos.outfit.slice(); }
  isOutfitUnlocked(slot, opt) { return unlockLevel(slot, opt) <= this.level; }
  _outfitChanged() { this._touch(); this._emit('outfit', this.outfit); }
  setOutfitSlot(slot, opt) {
    if (!Number.isInteger(slot) || slot < 0 || slot >= OUTFIT_LEN || !Number.isInteger(opt) || opt < 0 || opt >= SLOTS[slot].opts.length || !this.isOutfitUnlocked(slot, opt)) return false;
    if (this.cos.outfit[slot] === opt) return true;
    this.cos.outfit[slot] = opt; this._outfitChanged(); return true;
  }
  setOutfit(arr) { this.cos.outfit = clampToLevel(arr, this.level); this._outfitChanged(); }
  resetOutfit() { this.cos.outfit = defaultOutfit(); this._outfitChanged(); }
  randomizeOutfit(rnd = Math.random) { this.cos.outfit = randomOutfit(rnd, this.level, 0.8); this._outfitChanged(); }
  saveOutfitSlot(i) { if (!(i >= 0 && i < 5)) return false; this.cos.saved[i] = this.cos.outfit.slice(); this._touch(); this._emit('outfitsaved', i); return true; }
  loadOutfitSlot(i) { const o = this.cos.saved[i]; if (!o) return false; this.setOutfit(o); return true; }
  savedOutfit(i) { const o = this.cos.saved[i]; return o ? o.slice() : null; }
  // Waffen-Optik (Plaetze siehe GUN_SLOTS), Anbauteil-Lack steht als Nummer in vis[partsF]
  gunVis(id) { return (this.cos.vis[id] || defaultVis()).slice(); }
  isGunVisUnlocked(id, slot, opt) { return gunUnlockLevel(slot, opt) <= this.weaponLevel(id); }
  setGunVis(id, slot, opt) {
    if (!WD[id] || !WD[id].cls || !GUN_SLOTS[slot] || !Number.isInteger(opt) || opt < 0 || opt >= GUN_SLOTS[slot].opts.length || !this.isGunVisUnlocked(id, slot, opt)) return false;
    const v = this.cos.vis[id] || (this.cos.vis[id] = defaultVis());
    v[slot] = opt; this._changed(); this._touch(); return true;
  }
  engraving(id) { return this.cos.engr[id] || ''; }
  setEngraving(id, text) { if (!WD[id] || !WD[id].cls) return false; this.cos.engr[id] = sanitizeEngrave(text); this._changed(); return true; }
  // Waffen-Optik, die zu den Aufsaetzen/Waffenstufe passt (schon freigeschaltet)
  cleanGunVis(id) { const v = sanitizeVis(this.cos.vis[id]); for (let i = 0; i < v.length; i++) if (!this.isGunVisUnlocked(id, i, v[i])) v[i] = 0; return v; }

  // ---- Vorschau: was wird als Nächstes frei?
  // Liste [{ at: Level, kind, label, id }] ab dem aktuellen Level, nach Level sortiert
  nextUnlocks(count = 4) {
    const lv = this.level, out = [];
    for (const id of WEAPON_IDS) { const u = WD[id] && WD[id].unlock; if (u && u > lv) out.push({ at: u, kind: 'weapon', id, label: weaponName(id) }); }
    for (let l = lv + 1; l <= MAX_LEVEL && out.length < count + 8; l++) if (l % 6 === 1) out.push({ at: l, kind: 'rank', id: rankOf(l).name, label: `Rang ${rankOf(l).name}` });
    return out.sort((a, b) => a.at - b.at).slice(0, count);
  }
  // nächste Waffen-Freischaltung für eine Waffe (Aufsatz oder Tarnung)
  nextWeaponUnlock(id) {
    const wl = this.weaponLevel(id);
    if (!WD[id] || !WD[id].cls || wl >= MAX_WEAPON_LEVEL) return null;
    const l = wl + 1;
    const a = attachmentsFor(id).find((x) => x.lvl === l);
    if (a) return { at: l, label: a.name };
    const c = CAMOS.find((x) => x.lvl === l);
    return c ? { at: l, label: `Tarnung ${c.name}` } : { at: l, label: '' };
  }
}
