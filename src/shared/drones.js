// FPV-Drohnen, Server-Teil (laeuft im Cloudflare-Worker und offline). Room.js ruft nur vier Funktionen auf:
//   droneMessage (Nachrichten 'dr'), droneTick (20 Hz), droneShot (Schuss trifft Drohne?), droneSnap (Lage fuer die Bilder).
// Jeder Spieler bekommt nach einer Ladezeit eine Drohne; Kills laden schneller. In Team-Runden gibt es eine je Runde.
// Der Client fliegt selbst, der Server prueft Tempo, Waende, Akku und rechnet den Schaden.

export const DRONE = {
  first: 25,          // s bis zur ersten Drohne
  charge: 70,         // s Ladezeit danach
  perKill: 15,        // s Bonus je Kill
  battery: 30,        // s Flugzeit
  hp: 40,
  speed: 21,          // m/s Obergrenze (Server)
  radius: 4.6, lethal: 1.5, damage: 140,
  ceiling: 14,        // m Flughoehe
  range: 0.42,        // m Trefferkugel fuer Schuesse
};
export const DRONE_FLAG = 64;    // Bit in den Kill-Kennzeichen: mit der Drohne erwischt

const r2 = (v) => Math.round(v * 100) / 100;
const vec = (a) => { if (!Array.isArray(a)) return null; const p = a.slice(0, 3).map(Number); return p.length === 3 && p.every(Number.isFinite) ? p : null; };
const num = (v) => (Number.isFinite(+v) ? r2(+v) : 0);
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

const list = (room) => room._drones || (room._drones = new Map());
const allowed = (room) => room.modeId !== 'gun' && (room.phase === 'live' || room.phase === 'wait');

function setReady(room, e, t) {
  e.drT = t;
  if (!e.bot) room.events.push(['dcd', e.id, r2(t)]);
}

export function droneMessage(room, e, m) {
  const T = room.time, D = list(room);
  const d = D.get(e.id);
  if (m.a === 'go') {
    if (d || !e.alive || !allowed(room) || e.drT === undefined || T < e.drT) return;
    const eye = [e.pos[0], e.pos[1] + 1.55, e.pos[2]];
    const f = [eye[0] - Math.sin(e.yaw) * 0.8, eye[1] + 0.1, eye[2] - Math.cos(e.yaw) * 0.8];
    const p = room.M.walkClear(eye, f) ? f : eye;
    D.set(e.id, { id: e.id, p, yaw: num(e.yaw), pitch: 0, roll: 0, hp: DRONE.hp, t0: T, last: T, room: 3 });
    // naechste Drohne: in Team-Runden erst in der naechsten Runde
    setReady(room, e, room.modeId === 'rounds' && room.phase === 'live' ? T + 9999 : T + DRONE.charge);
    room.events.push(['dgo', e.id, ...p.map(r2), r2(e.yaw)]);
    return;
  }
  if (!d) return;
  if (m.a === 'off') { end(room, d, 0); return; }
  if (m.a !== 'pos' && m.a !== 'boom') return;
  const p = vec(m.p);
  if (!p) return;
  // Tempo-Grenze mit kleiner Reserve gegen Netz-Zittern
  d.room = Math.min(6, d.room + (T - d.last) * DRONE.speed);
  d.last = T;
  const step = dist(p, d.p);
  const M = room.M.MAP_SIZE;
  const inside = Math.abs(p[0]) <= M.w / 2 && Math.abs(p[2]) <= M.d / 2 && p[1] > -0.1 && p[1] <= DRONE.ceiling;
  if (step <= d.room && inside) {
    // Zwischen zwei Meldungen (0,05 s) kann die Drohne eng um eine Ecke fliegen: dann zaehlt der Bogen. Fuehrt kein Weg hin, bleibt sie
    // fuer den Server vor der Wand; kommt sie dort nicht mehr weg, zuendet sie.
    if (step > 0.02 && !room.M.bulletClear(d.p, p) && !around(room, d.p, p)) {
      d.stuck = (d.stuck || 0) + 1;
      if (m.a === 'boom' || d.stuck > 5) blow(room, d, e);
      return;
    }
    d.stuck = 0;
    d.room -= step;
    d.p = p;
    d.yaw = num(m.y); d.pitch = num(m.i); d.roll = num(m.r);
  }
  if (m.a === 'boom') blow(room, d, e);
}

function around(room, a, b) {
  if (dist(a, b) > 2) return false;
  const c = room.M.bulletClear;
  for (const q of [[a[0], b[1], b[2]], [b[0], b[1], a[2]], [a[0], b[1], a[2]], [b[0], a[1], b[2]]]) if (c(a, q) && c(q, b)) return true;
  return false;
}

// Ende ohne Explosion: 0 = abgebrochen, 1 = Akku leer, 2 = Pilot tot, 3 = abgeschossen
function end(room, d, why) {
  list(room).delete(d.id);
  room.events.push(['doff', d.id, ...d.p.map(r2), why]);
}

function blow(room, d, owner) {
  list(room).delete(d.id);
  room.events.push(['doff', d.id, ...d.p.map(r2), 4]);
  room.events.push(['boom', 0, ...d.p.map(r2)]);
  const from = room.events.length;
  const up = [d.p[0], d.p[1] + 0.15, d.p[2]];
  for (const v of room.ents.values()) {
    if (!v.alive || (room.mode.teams && v !== owner && v.team === owner.team)) continue;
    const c = [v.pos[0], v.pos[1] + [1.2, 0.75, 0.28][v.st], v.pos[2]];
    const s = dist(c, d.p);
    if (s > DRONE.radius) continue;
    const k = s < DRONE.lethal ? 1 : 1 - (s - DRONE.lethal) / (DRONE.radius - DRONE.lethal);
    const dmg = DRONE.damage * k * (room.M.bulletClear(up, c) ? 1 : 0.12);
    if (dmg > 1) room._damage(owner, v, 'body', dmg, 'm67', d.p, { D: dist(owner.pos, v.pos) });
  }
  for (let i = from; i < room.events.length; i++) if (room.events[i][0] === 'kill') room.events[i][5] |= DRONE_FLAG;
  room._heard(owner, 55, d.p);
}

// Abstand Punkt - Strecke
function segDist(p, a, b) {
  const v = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = v[0] * v[0] + v[1] * v[1] + v[2] * v[2];
  const k = l ? Math.max(0, Math.min(1, ((p[0] - a[0]) * v[0] + (p[1] - a[1]) * v[1] + (p[2] - a[2]) * v[2]) / l)) : 0;
  return dist(p, [a[0] + v[0] * k, a[1] + v[1] * k, a[2] + v[2] * k]);
}

// Schuss von a nach b mit Schaden dmg (n Schrotkugeln streuen: groessere Trefferkugel)
export function droneShot(room, shooter, a, b, dmg, n = 1) {
  const D = room._drones;
  if (!D || !D.size) return;
  for (const d of [...D.values()]) {
    if (d.id === shooter.id) continue;
    const owner = room.ents.get(d.id);
    if (owner && room.mode.teams && owner.team === shooter.team) continue;
    const far = dist(a, d.p);
    if (segDist(d.p, a, b) > DRONE.range + (n > 1 ? Math.min(0.9, far * 0.05) : 0)) continue;
    // stand eine Wand dazwischen, endet der Schuss vorher und die Strecke reicht nicht bis zur Drohne
    d.hp -= dmg * (n > 1 ? 4 : 1);
    if (d.hp > 0) { room.events.push(['dhit', d.id, shooter.id]); continue; }
    end(room, d, 3);
    room._xp(shooter, 50, 'drone');
  }
}

export function droneTick(room, dt) {
  const T = room.time, D = list(room);
  for (const e of room.ents.values()) {
    if (e.bot) continue;
    if (room.modeId === 'gun') continue;
    if (e.drT === undefined) { e.drK = e.kills; e.drR = room.round; setReady(room, e, T + DRONE.first); }
    if (room.modeId === 'rounds' && e.drR !== room.round) { e.drR = room.round; e.drK = e.kills; setReady(room, e, T + DRONE.first); }
    if (e.kills > e.drK && T < e.drT && room.modeId !== 'rounds') setReady(room, e, Math.max(T, e.drT - DRONE.perKill * (e.kills - e.drK)));
    e.drK = e.kills;
  }
  for (const d of [...D.values()]) {
    const e = room.ents.get(d.id);
    if (!e) { end(room, d, 2); continue; }
    if (!e.alive) { end(room, d, 2); continue; }
    if (!allowed(room)) { end(room, d, 0); continue; }
    if (T - d.t0 > DRONE.battery) { end(room, d, 1); continue; }
    // Bots schiessen auf Drohnen, die sie sehen (nicht treffsicher)
    for (const b of room.ents.values()) {
      if (!b.bot || !b.alive || b.target || (room.mode.teams && b.team === e.team)) continue;
      if (T < (b.drShotT || 0)) continue;
      const eye = [b.pos[0], b.pos[1] + 1.55, b.pos[2]], far = dist(eye, d.p);
      if (far > 28 || !room.M.sightClear(eye, d.p)) continue;
      b.drShotT = T + 0.35 + Math.random() * 0.5;
      b.lookYaw = Math.atan2(-(d.p[0] - eye[0]), -(d.p[2] - eye[2]));
      if (b.w === 2 || b.w === 3) continue;
      const hit = Math.random() < 0.34 * (1 - far / 36);
      const off = hit ? 0 : 0.8;
      const to = [d.p[0] + (Math.random() - 0.5) * off, d.p[1] + off * 0.7, d.p[2] + (Math.random() - 0.5) * off];
      room.events.push(['shot', b.id, b.w, ...eye.map(r2), ...to.map(r2), 1, 0]);
      if (hit) { d.hp -= 16; if (d.hp <= 0) { end(room, d, 3); break; } }
    }
  }
}

// Lage aller Drohnen fuer das Bild: [Besitzer, x, y, z, yaw, pitch, roll]
export function droneSnap(room) {
  const D = room._drones;
  return D && D.size ? [...D.values()].map((d) => [d.id, ...d.p.map(r2), d.yaw, d.pitch, d.roll]) : undefined;
}
