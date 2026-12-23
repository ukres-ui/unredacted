// Zusatz-Gegenstaende (Server-Teil, laeuft im Cloudflare-Worker und offline). Vor der Runde waehlt jeder zwei Plaetze:
//   "Wurf" (Taste G: Splittergranate, Rauch, Blend, Schock, Koeder, Wurfmesser, Farbkugel)
//   "Taktisch" (eigene Taste: Adrenalin, Verbandtasche, Leuchtstab, Munitionstasche, Bewegungsmelder, Stellschild)
// Room.js ruft nur wenige Funktionen auf (Muster wie drones.js):
//   gearMessage (Nachrichten 't:gear'), gearTick (20 Hz), gearSpawn, gearJoin, gearReset, gearBlocks (Schild stoppt Treffer),
//   gearExplode (Explosion zerstoert Schilde), smokeBlocks, fragAllowed.
// Der Server prueft Auswahl, Stufe, Anzahl, Abklingzeit, Wurftempo, Ort und rechnet die Wirkung. Alle sehen und hoeren alles
// ueber Ereignisse im Schnappschuss (['gt'|'gx'|'gp'|'gend'|'gsnd'|'guse', ...]); Privates (Zaehler, Blendung, Bewegungsmelder)
// geht als {t:'g', k:...} nur an den Betroffenen. Neu hinzukommende Spieler bekommen alle aktiven Dinge als 'sync'.
// Fuer andere Module: room.smokeBlocks(a, b) und e.stunUntil (Serverzeit). Das Netzprotokoll (PROTOCOL) bleibt gleich.

// ---------------------------------------------------------------- Werte (auch fuer Menue und Anzeige)
// slot: 'throw' | 'tac'. level = Spielerstufe zum Freischalten. count = Stueck je Leben. cd = Abklingzeit (s) nur fuer diesen Gegenstand.
export const GEAR = {
  m67:        { slot: 'throw', level: 1,  count: 3, name: 'Splittergranate', short: 'SPLITTER', desc: 'Explodiert nach vier Sekunden. Tödlich im Umkreis von fünf Metern, Splitter bis fünfzehn.' },
  smoke:      { slot: 'throw', level: 1,  count: 2, cd: 1.2, fuse: 2.0, dur: 14.5, radius: 4.4, name: 'Rauchgranate', short: 'RAUCH', desc: 'Dichte Wolke für etwa vierzehn Sekunden. Versperrt Spielern und Bots die Sicht, stoppt aber keine Kugeln.' },
  flash:      { slot: 'throw', level: 4,  count: 2, cd: 1.2, fuse: 1.6, radius: 20, name: 'Blendgranate', short: 'BLEND', desc: 'Grelles Licht und Pfeifen. Wer hinschaut, sieht bis zu fünf Sekunden fast nichts. Trifft auch dich und deine Mitspieler.' },
  stun:       { slot: 'throw', level: 8,  count: 2, cd: 1.2, fuse: 1.9, radius: 7, name: 'Schockgranate', short: 'SCHOCK', desc: 'Elektrische Entladung: Gegner in sieben Metern werden langsam, Bild und Anzeige flackern. Kein Schaden.' },
  decoy:      { slot: 'throw', level: 12, count: 1, cd: 1.2, fuse: 1.4, dur: 11, name: 'Köder', short: 'KÖDER', desc: 'Macht elf Sekunden lang Schüsse und Schritte. Lockt Gegner und Bots an die falsche Stelle.' },
  tknife:     { slot: 'throw', level: 16, count: 3, cd: 0.9, name: 'Wurfmesser', short: 'WURFMESSER', desc: 'Leise und schnell, bis etwa zwanzig Meter. Kopf tödlich, Körper 65 Schaden. Drei Stück.' },
  paint:      { slot: 'throw', level: 22, count: 1, cd: 1.2, fuse: 2.5, radius: 3.4, name: 'Farbkugel', short: 'FARBKUGEL', desc: 'Platzt beim Aufprall. Gegner im Farbnebel sind sieben Sekunden lang für dein Team markiert, auch durch Wände.' },
  adrenaline: { slot: 'tac',   level: 1,  count: 1, name: 'Adrenalinspritze', short: 'ADRENALIN', desc: 'Stich ins Bein: acht Sekunden schneller und schnelle Erholung. Danach drei Sekunden Nachwirkung (langsamer).' },
  medbag:     { slot: 'tac',   level: 1,  count: 1, dur: 70, name: 'Verbandtasche', short: 'VERBAND', desc: 'Wird abgelegt. Du und deine Mitspieler heilen sich im Vorbeigehen um 45 Leben. Drei Anwendungen.' },
  glow:       { slot: 'tac',   level: 3,  count: 3, dur: 90, name: 'Leuchtstab', short: 'LEUCHTSTAB', desc: 'Knicken und ablegen: markiert Wege und Räume in deiner Teamfarbe. Jeder sieht ihn.' },
  ammo:       { slot: 'tac',   level: 6,  count: 1, dur: 70, name: 'Munitionstasche', short: 'MUNITION', desc: 'Wird abgelegt. Du und deine Mitspieler füllen im Vorbeigehen die Munition auf. Drei Anwendungen.' },
  sensor:     { slot: 'tac',   level: 10, count: 1, dur: 40, radius: 13, name: 'Bewegungsmelder', short: 'MELDER', desc: 'Zeigt dir vierzig Sekunden lang Bewegung und Schüsse im Umkreis von dreizehn Metern auf Mini-Karte und Karte.' },
  shield:     { slot: 'tac',   level: 14, count: 1, dur: 30, name: 'Stellschild', short: 'SCHILD', desc: 'Dreißig Sekunden lang Deckung, 1,1 m hoch. Stoppt Kugeln, nicht aber Schüsse von oben. Explosionen zerstören es.' },
};
export const GEAR_THROW = ['m67', 'smoke', 'flash', 'stun', 'decoy', 'tknife', 'paint'];
export const GEAR_TAC = ['adrenaline', 'medbag', 'glow', 'ammo', 'sensor', 'shield'];
// Was im Menue angeboten wird. Zum Verstecken eines Gegenstands hier eine eigene Liste eintragen.
export const GEAR_OFFER = [...GEAR_THROW, ...GEAR_TAC];
export const DEFAULT_GEAR = { throw: 'm67', tac: 'adrenaline' };
export const gearLevel = (id) => (GEAR[id] ? GEAR[id].level : 1);
export const gearUnlocked = (id, level) => !!GEAR[id] && level >= GEAR[id].level;
export const GEAR_KEY_NAME = { throw: 'G', tac: 'Y/Z' };

// Zahlen fuer die Wirkung (Server)
const TUNE = {
  tknifeSpeed: 26, tknifeGrav: 4.5, tknifeLife: 0.95, tknifeBody: 65, tknifeHead: 120, tknifeLeg: 40, tknifeR: 0.4,
  medbagHeal: 45, bagUses: 3, bagR: 1.7,
  stunTime: 4.2, stunSlow: 0.5, flashTime: 5, flashBack: 0.25,
  adrDelay: 0.65, adrTime: 8, adrAfter: 3, adrHeal: 7, adrBoost: 1.15, adrCrash: 0.88,
  shieldHW: 0.7, shieldH: 1.1, shieldD: 0.07, markTime: 7, markR: 3.4,
  allCd: 0.9, maxSpeed: 25, reach: 3.4,
};
export const GEAR_TUNE = TUNE;

const EYEH = [1.67, 0.95, 0.36];
const HEIGHT = [1.85, 1.35, 0.55];
const G = 9.81;
const r2 = (v) => Math.round(v * 100) / 100;
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const dist2 = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const vec3 = (a) => { if (!Array.isArray(a) || a.length < 3) return null; const p = [+a[0], +a[1], +a[2]]; return p.every(Number.isFinite) ? p : null; };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const eyeOf = (e) => [e.pos[0], e.pos[1] + EYEH[e.st | 0], e.pos[2]];
const fwdOf = (e) => { const c = Math.cos(e.pitch || 0); return [-Math.sin(e.yaw) * c, Math.sin(e.pitch || 0), -Math.cos(e.yaw) * c]; };

// ---------------------------------------------------------------- Zustand
function S(room) {
  return room._gear || (room._gear = { id: 0, clouds: [], objs: new Map(), pend: [], knives: [], marks: new Map(), sync: false, scanT: 0, botT: 0, tickT: 0 });
}
const tell = (e, o) => { if (e && e.conn) { try { e.conn.send(JSON.stringify({ t: 'g', ...o })); } catch (err) { /* Verbindung weg */ } } };
const humansOf = (room, team) => [...room.ents.values()].filter((x) => !x.bot && (!room.mode.teams || x.team === team));

function fresh(e, sel) {
  const cnt = {};
  for (const k of [sel.throw, sel.tac]) if (GEAR[k] && k !== 'm67') cnt[k] = GEAR[k].count;
  return { sel: { ...sel }, cnt, cd: {}, cdAll: 0 };
}
function sanitizeLo(m, level) {
  const th = GEAR_THROW.includes(m.th) && gearUnlocked(m.th, level) ? m.th : 'm67';
  const ta = m.ta === 'none' ? 'none' : GEAR_TAC.includes(m.ta) && gearUnlocked(m.ta, level) ? m.ta : 'none';
  return { throw: th, tac: ta };
}
const counts = (e) => ({ ...e.gear.cnt });
export function fragAllowed(room, e) { return !e.gear || e.gear.sel.throw === 'm67'; }

// Gegenstaende pro Leben zuruecksetzen (Room._spawn)
export function gearSpawn(room, e) {
  e.stunUntil = 0; e.stunK = 1; e.adrUntil = 0; e.adrEnd = 0; e.blindUntil = 0; e.markUntil = 0;
  restoreBot(e);
  const st = room._gear;
  if (st) { st.knives = st.knives.filter((k) => k.owner !== e); st.marks.delete(e.id); }
  if (e.bot) { botKit(e); return; }
  e.gear = fresh(e, e.gearLo || { ...DEFAULT_GEAR });
  e.gear.spawnT = room.time;
  tell(e, { k: 'cnt', c: counts(e), sel: e.gear.sel });
}

// neuer Mitspieler: alle aktiven Dinge schicken (und allen anderen vorsichtshalber noch einmal)
export function gearJoin(room, e) {
  const st = room._gear;
  if (st && (st.objs.size || st.clouds.length)) st.sync = true;
  if (!e.gear) e.gear = fresh(e, e.gearLo || { ...DEFAULT_GEAR });
}

export function gearReset(room) {
  const st = room._gear;
  if (!st) return;
  for (const o of st.objs.values()) room.events.push(['gend', o.id, o.kind, 0]);
  st.clouds.length = 0; st.objs.clear(); st.pend.length = 0; st.knives.length = 0; st.marks.clear();
  for (const e of room.ents.values()) { e.stunUntil = 0; e.blindUntil = 0; e.markUntil = 0; restoreBot(e); }
}

// ---------------------------------------------------------------- Rauch (fuer Bots, Sicht und andere Module)
function cloudR(c, age) {
  const R = c.r * Math.min(1, 0.3 + age / 1.8);
  const left = c.dur - age;
  return left < 3.5 ? R * (0.5 + 0.5 * Math.max(0, left) / 3.5) : R;
}
function segPointDist(a, b, p, sy = 1) {
  const vx = b[0] - a[0], vy = (b[1] - a[1]) * sy, vz = b[2] - a[2];
  const wx = p[0] - a[0], wy = (p[1] - a[1]) * sy, wz = p[2] - a[2];
  const l = vx * vx + vy * vy + vz * vz;
  const k = l ? clamp((wx * vx + wy * vy + wz * vz) / l, 0, 1) : 0;
  return { d: Math.hypot(wx - vx * k, wy - vy * k, wz - vz * k), k };
}
// Liegt Rauch zwischen den Punkten a und b ([x,y,z])? Naehe unter 2 m zaehlt nicht (man sieht sich im Qualm direkt vor der Nase).
export function smokeBlocks(room, a, b) {
  const st = room._gear;
  if (!st || !st.clouds.length) return false;
  const T = room.time;
  for (const c of st.clouds) {
    const age = T - c.t0;
    if (age < 0.4 || age > c.dur) continue;
    const R = cloudR(c, age) * 0.9;
    const cen = [c.p[0], c.p[1] + 1.3, c.p[2]];
    const { d, k } = segPointDist(a, b, cen, 1.6);
    if (d >= R) continue;
    if (dist(a, b) < 2.0) continue;
    // der Rauch bleibt in seinem Raum: zwischen Wolkenmitte und dem Treffpunkt darf keine feste Wand liegen
    const q = [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
    if (dist(q, cen) > 1.2 && !room.M.sightClear(cen, q)) continue;
    return true;
  }
  return false;
}

// ---------------------------------------------------------------- Schild (orientierte Box)
function shieldHit(s, a, b) {
  const c = Math.cos(s.yaw), sn = Math.sin(s.yaw);
  // lokal: x entlang der Breite, z durch die Dicke; yaw wie beim Spieler (Blick = -sin, -cos)
  const loc = (p) => { const dx = p[0] - s.p[0], dz = p[2] - s.p[2]; return [dx * c - dz * sn, p[1] - s.p[1], dx * sn + dz * c]; };
  const A = loc(a), B = loc(b), d = [B[0] - A[0], B[1] - A[1], B[2] - A[2]];
  const min = [-TUNE.shieldHW, 0, -TUNE.shieldD], max = [TUNE.shieldHW, TUNE.shieldH, TUNE.shieldD];
  let t0 = 0, t1 = 1;
  for (let i = 0; i < 3; i++) {
    if (Math.abs(d[i]) < 1e-9) { if (A[i] < min[i] || A[i] > max[i]) return false; continue; }
    let n = (min[i] - A[i]) / d[i], f = (max[i] - A[i]) / d[i];
    if (n > f) { const t = n; n = f; f = t; }
    if (n > t0) t0 = n;
    if (f < t1) t1 = f;
    if (t0 > t1) return false;
  }
  return true;
}
// Stoppt ein aufgestelltes Schild die Strecke a-b? (Room._claimHit)
export function gearBlocks(room, a, b) {
  const st = room._gear;
  if (!st || !st.objs.size) return false;
  for (const o of st.objs.values()) if (o.kind === 'shield' && shieldHit(o, a, b)) return true;
  return false;
}
// Explosion bei p: Schilde in 3,5 m gehen kaputt, Rauch bleibt
export function gearExplode(room, p) {
  const st = room._gear;
  if (!st || !st.objs.size) return;
  for (const o of [...st.objs.values()]) if (o.kind === 'shield' && dist([o.p[0], o.p[1] + 0.5, o.p[2]], p) < 3.5) drop(room, o, 2);
}

function drop(room, o, why) {
  const st = S(room);
  st.objs.delete(o.id);
  if (o.kind === 'smoke') st.clouds = st.clouds.filter((c) => c.id !== o.id);
  room.events.push(['gend', o.id, o.kind, why]);
}

// ---------------------------------------------------------------- Flugbahn (Vorhersage des Servers)
// Wirft einen Punkt mit Schwerkraft, prallt an Waenden und am Boden ab. stopFirst: beim ersten Aufprall anhalten.
function fly(room, o, v, tMax, stopFirst = false) {
  let p = o.slice(), vel = v.slice(), t = 0;
  const dt = 0.04;
  while (t < tMax) {
    let n = [p[0] + vel[0] * dt, p[1] + vel[1] * dt - 0.5 * G * dt * dt, p[2] + vel[2] * dt];
    vel[1] -= G * dt;
    t += dt;
    let ground = false;
    if (n[1] < 0.05) {                       // Boden: Schritt dort beenden
      const f = (p[1] - 0.05) / Math.max(1e-6, p[1] - n[1]);
      n = [p[0] + (n[0] - p[0]) * f, 0.05, p[2] + (n[2] - p[2]) * f];
      ground = true;
    }
    const f = room.M.firstHit(p, n);
    if (f >= 0 && f < 1) {
      const q = [p[0] + (n[0] - p[0]) * f, p[1] + (n[1] - p[1]) * f, p[2] + (n[2] - p[2]) * f];
      if (stopFirst) return { p: q, t };
      // Wand oder Decke: die blockierte Achse umkehren
      const eps = 0.07, ax = [Math.sign(vel[0]) || 1, Math.sign(vel[1]) || -1, Math.sign(vel[2]) || 1];
      const blk = [0, 1, 2].map((i) => { const pr = q.slice(); pr[i] += ax[i] * eps; return room.M.firstHit(q, pr) >= 0; });
      if (!blk.some(Boolean)) blk[vel[0] * vel[0] > vel[2] * vel[2] ? 0 : 2] = true;
      for (let i = 0; i < 3; i++) vel[i] = blk[i] ? -vel[i] * 0.35 : vel[i] * 0.78;
      p = q;
      if (blk[1] && ax[1] < 0 && Math.abs(vel[1]) < 1.2) { vel[1] = 0; vel[0] *= 0.7; vel[2] *= 0.7; if (Math.hypot(...vel) < 0.45) return { p, t }; }
      continue;
    }
    p = n;
    if (ground) {
      if (stopFirst) return { p, t };
      vel[1] = Math.abs(vel[1]) > 1.2 ? Math.abs(vel[1]) * 0.3 : 0;
      vel[0] *= 0.7; vel[2] *= 0.7;
      if (Math.hypot(vel[0], vel[1], vel[2]) < 0.45) return { p, t };
    }
  }
  return { p, t: stopFirst ? t : tMax };
}

// ---------------------------------------------------------------- Nachrichten
function allowed(room, e) {
  return e.alive && room.modeId !== 'gun' && (room.phase === 'live' || room.phase === 'wait');
}
function no(e, k, c, why) { tell(e, { k: 'no', kind: k, c, why, left: e.gear ? e.gear.cnt[k] | 0 : 0 }); }

export function gearMessage(room, e, m) {
  if (m.a === 'lo') {
    const lvl = Number.isFinite(+m.lvl) ? clamp(Math.round(+m.lvl), 1, 60) : e.level;
    if (!e.bot && Number.isFinite(+m.lvl)) e.level = lvl;
    e.gearLo = sanitizeLo(m, e.level);
    // sofort uebernehmen, solange man noch nichts benutzt hat und das Leben ganz frisch ist (z. B. gleich nach dem Beitritt) oder gerade tot ist
    const fresh0 = !e.gear || !e.alive || (!e.gear.used && room.time - (e.gear.spawnT || 0) < 15);
    if (fresh0) { const sp = e.gear ? e.gear.spawnT : room.time; e.gear = fresh(e, e.gearLo); e.gear.spawnT = sp; }
    tell(e, { k: 'cnt', c: counts(e), sel: e.gear.sel, next: e.gearLo });
    return;
  }
  if (m.a === 'use') return use(room, e, m);
  if (m.a === 'land') {
    const st = S(room), p = vec3(m.p), c = m.c | 0;
    if (!p) return;
    const it = st.pend.find((x) => x.owner === e && x.cid === c && !x.fixed);
    if (it && dist(p, it.pred) < 6.5 && room.M.firstHit([p[0], p[1] + 0.4, p[2]], [p[0], p[1] + 0.45, p[2]]) < 0) it.land = p;
  }
}

function use(room, e, m) {
  const k = String(m.k), def = GEAR[k], c = m.c | 0;
  if (!def || k === 'm67' || !e.gear) return;
  if (!allowed(room, e)) return no(e, k, c, 'phase');
  const g = e.gear, T = room.time;
  if (g.sel[def.slot] !== k) return no(e, k, c, 'wahl');
  if (!gearUnlocked(k, e.level)) return no(e, k, c, 'stufe');
  if ((g.cnt[k] | 0) <= 0) return no(e, k, c, 'leer');
  if (T < g.cdAll || T < (g.cd[k] || 0)) return no(e, k, c, 'zeit');
  const eye = eyeOf(e);
  const st = S(room);
  const id = ++st.id;
  const done = () => { g.cnt[k]--; g.used = 1; g.cdAll = T + TUNE.allCd; g.cd[k] = T + (def.cd || 1); tell(e, { k: 'cnt', c: counts(e) }); };

  if (k === 'adrenaline') {
    done();
    st.pend.push({ t: T + TUNE.adrDelay, kind: 'adr', owner: e, fixed: true });
    room.events.push(['guse', e.id, k]);
    return;
  }
  if (def.slot === 'throw') {
    const p = vec3(m.p), v = vec3(m.v);
    if (!p || !v) return no(e, k, c, 'daten');
    const sp = Math.hypot(...v);
    if (sp > TUNE.maxSpeed) { const s = TUNE.maxSpeed / sp; v[0] *= s; v[1] *= s; v[2] *= s; }
    if (dist(p, [e.pos[0], e.pos[1] + 1.2, e.pos[2]]) > TUNE.reach) return no(e, k, c, 'ort');
    if (!room.M.bulletClear(eye, p) && dist(eye, p) > 0.6) p.splice(0, 3, ...eye);
    done();
    if (k === 'tknife') {
      const dir = v.map((x) => x / (Math.hypot(...v) || 1));
      st.knives.push({ id, owner: e, p, v: dir.map((x) => x * TUNE.tknifeSpeed), t: 0, cid: c });
      room.events.push(['gt', e.id, k, ...p.map(r2), ...dir.map((x) => r2(x * TUNE.tknifeSpeed)), 0, id, c]);
      return;
    }
    const stop = k === 'paint';
    const pred = fly(room, p, v, stop ? def.fuse : def.fuse + 0.1, stop);
    const fuse = stop ? Math.max(0.15, pred.t) : def.fuse;
    st.pend.push({ t: T + fuse + 0.05, kind: k, owner: e, tid: id, cid: c, pred: pred.p, land: null, fixed: false });
    room.events.push(['gt', e.id, k, ...p.map(r2), ...v.map(r2), r2(fuse), id, c]);
    return;
  }
  // abgelegte Dinge
  const p = vec3(m.p);
  if (!p) return no(e, k, c, 'daten');
  if (dist2(p, e.pos) > TUNE.reach || Math.abs(p[1] - e.pos[1]) > 1.3) return no(e, k, c, 'ort');
  if (!room.M.bulletClear(eye, [p[0], p[1] + 0.3, p[2]])) return no(e, k, c, 'wand');
  let yaw = Number.isFinite(+m.y) ? +m.y : e.yaw;
  if (k === 'shield') {
    // Platz fuer das Schild: entlang der Breite keine Wand, nicht im Boden
    const cs = Math.cos(yaw), sn = Math.sin(yaw), hw = TUNE.shieldHW;
    const a = [p[0] - cs * hw, p[1] + 0.5, p[2] + sn * hw], b = [p[0] + cs * hw, p[1] + 0.5, p[2] - sn * hw];
    if (!room.M.walkClear(a, b) || !room.M.walkClear([a[0], p[1] + 1.0, a[2]], [b[0], p[1] + 1.0, b[2]])) return no(e, k, c, 'platz');
    for (const o of [...st.objs.values()]) if (o.kind === 'shield' && o.owner === e.id) drop(room, o, 0);   // nur eines je Spieler
  }
  done();
  const dur = def.dur || 60;
  const o = { id, kind: k, owner: e.id, team: e.team, p: [p[0], p[1], p[2]], yaw: r2(yaw), t0: T, until: T + dur, dur, uses: TUNE.bagUses, taken: new Set(), scanT: 0, seen: new Map() };
  st.objs.set(id, o);
  room.events.push(['gp', e.id, k, id, ...o.p.map(r2), o.yaw, dur]);
}

// ---------------------------------------------------------------- Wirkungen
function pop(room, it) {
  const st = S(room), T = room.time, def = GEAR[it.kind];
  const owner = it.owner, p = it.fixed ? it.pred : (it.land || it.pred);
  const pos = [p[0], p[1], p[2]];
  room.events.push(['gx', it.tid || 0, it.kind, ...pos.map(r2), def.dur || 0]);
  if (it.kind === 'smoke') {
    const c = { id: it.tid || ++st.id, kind: 'smoke', owner: owner.id, team: owner.team, p: pos, t0: T, dur: def.dur, until: T + def.dur, r: def.radius };
    st.clouds.push(c); st.objs.set(c.id, c);
    room._heard(owner, 16, pos);
  } else if (it.kind === 'flash') {
    flash(room, owner, pos);
    room._heard(owner, 30, pos);
  } else if (it.kind === 'stun') {
    stun(room, owner, pos);
    room._heard(owner, 34, pos);
  } else if (it.kind === 'decoy') {
    const o = { id: it.tid || ++st.id, kind: 'decoy', owner: owner.id, team: owner.team, p: pos, t0: T, dur: def.dur, until: T + def.dur, next: T + 0.4, n: 0 };
    st.objs.set(o.id, o);
  } else if (it.kind === 'paint') {
    paint(room, owner, pos);
  }
}
function blocked(room, from, e) { return !room.M.bulletClear([from[0], from[1] + 0.3, from[2]], [e.pos[0], e.pos[1] + 1.0, e.pos[2]]); }

function flash(room, owner, p) {
  const T = room.time, R = GEAR.flash.radius;
  for (const v of room.ents.values()) {
    if (!v.alive) continue;
    const eye = eyeOf(v), d = dist(eye, p);
    if (d > R) continue;
    if (!room.M.bulletClear(p, eye)) continue;
    const to = [(p[0] - eye[0]) / (d || 1), (p[1] - eye[1]) / (d || 1), (p[2] - eye[2]) / (d || 1)];
    const f = fwdOf(v), dot = f[0] * to[0] + f[1] * to[1] + f[2] * to[2];       // 1 = direkt hingeschaut
    const face = dot > 0.2 ? 0.55 + 0.45 * clamp((dot - 0.2) / 0.8, 0, 1) : TUNE.flashBack + (0.55 - TUNE.flashBack) * clamp((dot + 1) / 1.2, 0, 1);
    const k = face * (1 - 0.55 * d / R) * (v === owner ? 0.8 : 1);
    const dur = Math.max(0.5, TUNE.flashTime * k);
    v.blindUntil = Math.max(v.blindUntil || 0, T + dur);
    if (v.bot) {
      v.target = null; v.senseT = Math.max(v.senseT || 0, dur); v.nextShot = Math.max(v.nextShot || 0, T + dur * 0.8); v.reactT = Math.max(v.reactT || 0, 0.8);
    } else tell(v, { k: 'fl', dur: r2(dur), k0: r2(k), dir: r2(dot) });
  }
}
function stun(room, owner, p) {
  const T = room.time, R = GEAR.stun.radius;
  for (const v of room.ents.values()) {
    if (!v.alive) continue;
    const c = [v.pos[0], v.pos[1] + 1.0, v.pos[2]], d = dist(c, p);
    if (d > R) continue;
    if (!room.M.bulletClear([p[0], p[1] + 0.3, p[2]], c)) continue;
    const dur = TUNE.stunTime * (1 - 0.5 * d / R) * (v === owner ? 0.6 : 1);
    v.stunUntil = Math.max(v.stunUntil || 0, T + dur);
    v.stunK = TUNE.stunSlow;
    if (v.bot) slowBot(v, T, dur);
    else tell(v, { k: 'st', dur: r2(dur), slow: TUNE.stunSlow });
  }
}
function paint(room, owner, p) {
  const T = room.time, st = S(room);
  for (const v of room.ents.values()) {
    if (!v.alive || v === owner || (room.mode.teams && v.team === owner.team)) continue;
    if (dist([v.pos[0], v.pos[1] + 1, v.pos[2]], p) > TUNE.markR) continue;
    if (!room.M.bulletClear([p[0], p[1] + 0.4, p[2]], [v.pos[0], v.pos[1] + 1, v.pos[2]])) continue;
    v.markUntil = T + TUNE.markTime;
    st.marks.set(v.id, { id: v.id, until: T + TUNE.markTime, team: owner.team, owner: owner.id });
    if (!v.bot) tell(v, { k: 'marked', dur: TUNE.markTime });
  }
}

// ---------------------------------------------------------------- Bots: langsamer / blind / Ausruestung
function slowBot(b, T, dur) {
  if (b._baseWalk === undefined) { b._baseWalk = b.walkSp; b._baseRun = b.runSp; }
  b.walkSp = b._baseWalk * TUNE.stunSlow; b.runSp = b._baseRun * TUNE.stunSlow;
  b.reactT = Math.max(b.reactT || 0, 0.6);
}
function restoreBot(e) {
  if (e && e.bot && e._baseWalk !== undefined) { e.walkSp = e._baseWalk; e.runSp = e._baseRun; e._baseWalk = undefined; }
}
function botKit(b) {
  b.gearKit = { smoke: Math.random() < 0.5 ? 1 : 0, flash: Math.random() < 0.45 ? 1 : 0, t: 0 };
}

// Flugbahn zu einem Punkt (wie die Bot-Granate): Anfangsgeschwindigkeit oder null
function lob(room, from, goal) {
  for (const tf of [0.9, 1.25, 1.7]) {
    const v = [(goal[0] - from[0]) / tf, (goal[1] - from[1] + 0.5 * G * tf * tf) / tf, (goal[2] - from[2]) / tf];
    if (Math.hypot(...v) > 22) continue;
    let prev = from, ok = true;
    const steps = Math.ceil(tf / 0.05);
    for (let i = 1; i <= steps && ok; i++) {
      const t = (i * tf) / steps;
      const q = [from[0] + v[0] * t, from[1] + v[1] * t - 0.5 * G * t * t, from[2] + v[2] * t];
      if (i === steps) q[1] = Math.max(q[1], goal[1]);
      if (!room.M.bulletClear(prev, q)) ok = false;
      prev = q;
    }
    if (ok) return { v, tf };
  }
  return null;
}
function botThrow(room, b, kind, goal) {
  const eye = eyeOf(b);
  const L = lob(room, eye, goal);
  if (!L) return false;
  const st = S(room), id = ++st.id, T = room.time;
  room.events.push(['gt', b.id, kind, ...eye.map(r2), ...L.v.map(r2), r2(L.tf + 0.5), id, 0]);
  st.pend.push({ t: T + L.tf + 0.5, kind, owner: b, tid: id, cid: 0, pred: goal, fixed: true });
  return true;
}
// Bots setzen ab und zu Rauch (angeschossen, sieht den Gegner) und Blendgranate (Gegner in der Naehe) ein
function botGear(room, dt) {
  const T = room.time;
  for (const b of room.ents.values()) {
    if (!b.bot || !b.alive || !b.gearKit || !b.target || room.modeId === 'gun') continue;
    if (room.phase !== 'live' || T < (b.gearKit.t || 0)) continue;
    const t = room.ents.get(b.target);
    if (!t || !t.alive) continue;
    const d = dist2(b.pos, t.pos);
    if (Math.random() > dt * 1.2) continue;               // grob einmal pro Sekunde pruefen
    if (b.gearKit.flash && d > 6 && d < 20 && b.seenT > 0.5) {
      // nicht auf die eigene Mannschaft werfen
      const goal = [t.pos[0], t.pos[1] + 0.15, t.pos[2]];
      if (room.mode.teams && [...room.ents.values()].some((o) => o.alive && o !== b && o.team === b.team && dist(o.pos, goal) < 9)) continue;
      if (botThrow(room, b, 'flash', goal)) { b.gearKit.flash = 0; b.gearKit.t = T + 4; }
    } else if (b.gearKit.smoke && b.hp < 55 && T - b.hurtT < 2.5 && d > 4) {
      const dx = (t.pos[0] - b.pos[0]) / (d || 1), dz = (t.pos[2] - b.pos[2]) / (d || 1);
      const goal = [b.pos[0] + dx * 3.2, b.pos[1] + 0.15, b.pos[2] + dz * 3.2];
      if (botThrow(room, b, 'smoke', goal)) { b.gearKit.smoke = 0; b.gearKit.t = T + 4; }
    }
  }
}

// ---------------------------------------------------------------- Takt
const KNIFE_SUB = 5;
export function gearTick(room, dt) {
  const S0 = S(room), T = room.time;
  // verzoegerte Wirkungen
  if (S0.pend.length) {
    const keep = [];
    for (const it of S0.pend) {
      if (T < it.t) { keep.push(it); continue; }
      if (it.kind === 'adr') { adrenaline(room, it.owner, T); continue; }
      if (!room.ents.has(it.owner.id) || room.phase === 'end' || (room.modeId === 'rounds' && room.phase !== 'live')) continue;
      pop(room, it);
    }
    S0.pend = keep;
  }
  // Wurfmesser im Flug
  if (S0.knives.length) S0.knives = S0.knives.filter((k) => knifeStep(room, k, dt));
  // abgelegte Dinge, Rauch, Koeder, Melder, Taschen
  for (const o of [...S0.objs.values()]) {
    if (T >= o.until) { drop(room, o, 1); continue; }
    if (o.kind === 'decoy') decoyTick(room, o, T);
    else if (o.kind === 'sensor') { o.scanT -= dt; if (o.scanT <= 0) { o.scanT = 0.6; sensorScan(room, o, T); } }
    else if (o.kind === 'ammo' || o.kind === 'medbag') bagTick(room, o);
  }
  // Markierte melden (alle 0.4 s): an das Team, das markiert hat (ohne Teams: an den Werfer)
  S0.markT = (S0.markT || 0) - dt;
  if (S0.markT <= 0 && S0.marks.size) {
    S0.markT = 0.4;
    const groups = new Map();
    for (const [id, mk] of [...S0.marks]) {
      const v = room.ents.get(id);
      if (!v || !v.alive || T >= mk.until) { S0.marks.delete(id); continue; }
      const key = room.mode.teams ? mk.team : 'o' + mk.owner;
      if (!groups.has(key)) groups.set(key, { team: mk.team, owner: mk.owner, list: [] });
      groups.get(key).list.push([id, r2(v.pos[0]), r2(v.pos[1]), r2(v.pos[2]), r2(mk.until - T)]);
    }
    for (const g of groups.values()) {
      const to = room.mode.teams ? humansOf(room, g.team) : [room.ents.get(g.owner)];
      for (const h of to) if (h && !h.bot) tell(h, { k: 'mark', l: g.list });
    }
  }
  // Betaeubung und Adrenalin je Spieler
  for (const e of room.ents.values()) {
    if (e.bot && e._baseWalk !== undefined && T >= (e.stunUntil || 0)) restoreBot(e);
    // Rauch: Bots verlieren das Ziel, wenn eine Wolke dazwischen liegt (Rueckfall, falls die Bot-Sicht smokeBlocks nicht selbst fragt)
    if (e.bot && e.alive && e.target && S0.clouds.length) {
      const t = room.ents.get(e.target);
      if (t && smokeBlocks(room, eyeOf(e), [t.pos[0], t.pos[1] + 1.1, t.pos[2]])) { e.target = null; e.senseT = Math.max(e.senseT || 0, 0.3); }
    }
    if (e.adrEnd && T >= e.adrEnd) { e.adrEnd = 0; }
    if (e.adrUntil && e.alive) {
      if (T >= e.adrUntil) e.adrUntil = 0;
      else if (T - e.hurtT >= 0.8 && e.hp < 100) e.hp = Math.min(100, e.hp + TUNE.adrHeal * (room.modeId === 'rounds' ? 0.6 : 1) * dt);
    }
    if (!e.alive && (e.adrUntil || e.stunUntil)) { e.adrUntil = 0; e.stunUntil = 0; }
  }
  // Bots
  S0.botT -= dt;
  if (S0.botT <= 0) { S0.botT = 0.5; botGear(room, 0.5); }
  // Neue Mitspieler: alles aktive schicken
  if (S0.sync) {
    S0.sync = false;
    const list = [];
    for (const o of S0.objs.values()) list.push([o.id, o.kind, ...o.p.map(r2), o.yaw || 0, r2(o.until - T), o.owner, o.team || '']);
    const msg = JSON.stringify({ t: 'g', k: 'sync', l: list });
    for (const c of room.conns.keys()) { try { c.send(msg); } catch (err) { /* weg */ } }
  }
}

function adrenaline(room, e, T) {
  if (!e.alive || !room.ents.has(e.id)) return;
  e.adrUntil = T + TUNE.adrTime;
  e.adrEnd = T + TUNE.adrTime + TUNE.adrAfter;
  e.hp = Math.min(100, e.hp + 10);
  tell(e, { k: 'adr', dur: TUNE.adrTime, after: TUNE.adrAfter, boost: TUNE.adrBoost, crash: TUNE.adrCrash });
}

function knifeStep(room, k, dt) {
  const owner = k.owner;
  const sub = dt / KNIFE_SUB;
  for (let s = 0; s < KNIFE_SUB; s++) {
    const n = [k.p[0] + k.v[0] * sub, k.p[1] + k.v[1] * sub - 0.5 * TUNE.tknifeGrav * sub * sub, k.p[2] + k.v[2] * sub];
    k.v[1] -= TUNE.tknifeGrav * sub;
    k.t += sub;
    const f = room.M.firstHit(k.p, n);
    // Treffer an Spielern: Messerspitze liegt in einem Zylinder um die Figur
    for (const v of room.ents.values()) {
      if (!v.alive || v === owner || (room.mode.teams && v.team === owner.team)) continue;
      const H = HEIGHT[v.st | 0];
      for (const q of [n, [(k.p[0] + n[0]) / 2, (k.p[1] + n[1]) / 2, (k.p[2] + n[2]) / 2]]) {
        if (Math.hypot(q[0] - v.pos[0], q[2] - v.pos[2]) > TUNE.tknifeR || q[1] < v.pos[1] || q[1] > v.pos[1] + H) continue;
        if (f >= 0 && f < 0.5) continue;       // Wand war davor
        const rel = q[1] - v.pos[1];
        const part = rel > H - 0.34 ? 'head' : rel < H * 0.38 ? 'leg' : 'chest';
        const dmg = part === 'head' ? TUNE.tknifeHead : part === 'leg' ? TUNE.tknifeLeg : TUNE.tknifeBody;
        room.events.push(['gx', k.id, 'tknife', ...q.map(r2), 1]);
        room._damage(owner, v, part, dmg, 'knife', k.p, { D: dist(owner.pos, v.pos) });
        room._heard(owner, 10, q);
        return false;
      }
    }
    if (f >= 0 && f < 1) {
      const q = [k.p[0] + (n[0] - k.p[0]) * f, k.p[1] + (n[1] - k.p[1]) * f, k.p[2] + (n[2] - k.p[2]) * f];
      room.events.push(['gx', k.id, 'tknife', ...q.map(r2), 0]);
      return false;
    }
    if (n[1] < 0.03) { room.events.push(['gx', k.id, 'tknife', r2(n[0]), 0.03, r2(n[2]), 0]); return false; }
    k.p = n;
  }
  if (k.t > TUNE.tknifeLife) { room.events.push(['gx', k.id, 'tknife', ...k.p.map(r2), 0]); return false; }
  return true;
}

// Koeder: Schuesse und Schritte, Bots kommen nachsehen
const DECOY_CD = [[0.7, 1.9], [1.2, 2.6]];
function decoyTick(room, o, T) {
  if (T < o.next) return;
  const owner = room.ents.get(o.owner);
  const r = Math.random();
  const kind = o.n === 0 ? 0 : o.n === 1 ? 2 : o.n % 4 === 3 ? 3 : r < 0.5 ? 0 : r < 0.62 ? 1 : 2;      // erst ein Feuerstoss, dann Schritte, danach gemischt: 0 Feuerstoss, 1 Einzelschuss, 2 laufende Schritte, 3 Schritte langsam
  const cnt = kind === 0 ? 3 + Math.floor(Math.random() * 4) : kind === 1 ? 1 : 4 + Math.floor(Math.random() * 4);
  o.n++;
  o.next = T + (kind <= 1 ? 0.9 + Math.random() * 1.6 : 0.8 + Math.random() * 1.2) + cnt * 0.12;
  room.events.push(['gsnd', o.id, ...o.p.map(r2), kind, cnt]);
  if (owner) room._heard(owner, kind <= 1 ? 40 : 18, o.p);
  else for (const b of room.ents.values()) if (b.bot && b.alive && dist(b.pos, o.p) < 30) { b.alertT = 5; if (!b.target) { b.lastKnown = o.p.slice(); } }
}

// Bewegungsmelder: bewegte Gegner (oder Schuetzen) im Umkreis nur an das eigene Team melden
function sensorScan(room, o, T) {
  const R = GEAR.sensor.radius, list = [];
  for (const v of room.ents.values()) {
    if (!v.alive || v.id === o.owner || (room.mode.teams && v.team === o.team)) continue;
    if (dist2(v.pos, o.p) > R || Math.abs(v.pos[1] - o.p[1]) > 3.4) continue;
    let sp = 0;
    const h = v.hist;
    if (h && h.length >= 2) {
      const last = h[h.length - 1];
      let first = h[0];
      for (let i = h.length - 1; i >= 0; i--) if (last[0] - h[i][0] >= 0.35) { first = h[i]; break; }
      const dd = last[0] - first[0];
      if (dd > 0.1) sp = Math.hypot(last[1] - first[1], last[3] - first[3]) / dd;
    }
    const shot = T - (v.lastShotT || -9) < 1.4;
    if (sp < 1.3 && !shot) continue;
    list.push([r2(v.pos[0] + (Math.random() - 0.5) * 1.2), r2(v.pos[1]), r2(v.pos[2] + (Math.random() - 0.5) * 1.2), shot ? 1 : 0]);
  }
  const owner = room.ents.get(o.owner);
  const to = room.mode.teams ? humansOf(room, o.team) : owner && !owner.bot ? [owner] : [];
  for (const h of to) tell(h, { k: 'ping', id: o.id, l: list });
}

// Taschen: wer vorbeigeht, nimmt sich Munition bzw. Verbandszeug (jeder einmal, hoechstens drei Anwendungen)
function bagTick(room, o) {
  for (const e of room.ents.values()) {
    if (!e.alive || e.bot || o.taken.has(e.id) || (room.mode.teams ? e.team !== o.team : e.id !== o.owner)) continue;
    if (dist2(e.pos, o.p) > TUNE.bagR || Math.abs(e.pos[1] - o.p[1]) > 1.5) continue;
    if (o.kind === 'medbag' && e.hp >= 99) continue;
    o.taken.add(e.id);
    o.uses--;
    if (o.kind === 'medbag') { e.hp = Math.min(100, e.hp + TUNE.medbagHeal); e.hurtT = -99; tell(e, { k: 'take', kind: 'medbag', id: o.id }); }
    else tell(e, { k: 'take', kind: 'ammo', id: o.id });
    room.events.push(['guse', e.id, o.kind]);
    if (o.uses <= 0) { drop(room, o, 3); return; }
  }
}
