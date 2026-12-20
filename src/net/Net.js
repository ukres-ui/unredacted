import { Room, SERVERS, MODES } from '../shared/Room.js';

// Verbindung zum Spielserver: echter Server (WebSocket zum Cloudflare Worker) oder Offline-Raum im Browser.
// Beide sprechen dasselbe JSON. Empfangene Bilder ("Snapshots") werden mit Serverzeit gepuffert, damit andere
// Spieler 100 ms in der Vergangenheit weich interpoliert gezeigt werden koennen.

export const INTERP = 0.1;

// Wo der Online-Server laeuft. Auf dem eigenen Server (workers.dev, localhost:8787) ist es dieselbe Adresse wie die
// Seite. Auf GitHub Pages gibt es keinen Server, dort wird der Cloudflare-Server angesprochen.
export const ONLINE_SERVER = 'https://unredacted.stahlkoerper.workers.dev';
export const SERVER_BASE = location.hostname.endsWith('github.io') ? ONLINE_SERVER : '';

// Privater Raum: Code (Buchstaben/Ziffern) + Modus + Karte + Bots an/aus -> Server-Kennung fuer connect()
export function privateRoomId(code, mode, map, bots) {
  return `p-${String(code).toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 10)}?mode=${mode}&map=${map}&bots=${bots ? 1 : 0}`;
}
export function newRoomCode() {
  const abc = 'abcdefghjkmnpqrstuvwxyz23456789';
  let c = '';
  for (let i = 0; i < 5; i++) c += abc[Math.floor(Math.random() * abc.length)];
  return c;
}
// Einladungslink zur Spielseite (dieselbe Adresse, auf der man gerade spielt)
export function inviteLink(code, mode, map, bots) {
  const u = new URL(location.href.split('?')[0].split('#')[0]);
  u.searchParams.set('room', code); u.searchParams.set('mode', mode); u.searchParams.set('map', map);
  if (bots) u.searchParams.set('bots', '1');
  return u.href;
}
export async function roomStatus(code, mode, map, bots) {
  try {
    const r = await fetch(`${SERVER_BASE}/api/room/${privateRoomId(code, mode, map, bots)}`, { cache: 'no-store' });
    return r.ok ? await r.json() : null;
  } catch (e) { return null; }
}

export async function fetchRooms() {
  try {
    const r = await fetch(`${SERVER_BASE}/api/rooms`, { cache: 'no-store' });
    if (!r.ok) throw new Error(r.status);
    const list = await r.json();
    if (!Array.isArray(list)) throw new Error('keine Liste');
    return { online: true, list };
  } catch (e) {
    return { online: false, list: SERVERS.map((s) => ({ ...s, modeName: MODES[s.mode].name, players: 0, bots: 0, max: MODES[s.mode].max })) };
  }
}

// Offline: derselbe Raum laeuft hier im Browser
class LocalLink {
  constructor(mode, map, onMessage) {
    this.room = new Room({ id: 'offline', mode, map, bots: true, now: () => performance.now() / 1000 });
    this.conn = { send: (s) => queueMicrotask(() => onMessage(s)) };
    this.timer = setInterval(() => this.room.tick(), 50);
    this.open = true;
  }
  send(obj) { if (this.open) this.room.message(this.conn, JSON.stringify(obj)); }
  close() { this.open = false; clearInterval(this.timer); this.room.leave(this.conn); }
}

export class Net {
  constructor(game) {
    this.game = game;
    this.link = null;
    this.myId = 0;
    this.snaps = [];          // { T, map: Map(id -> arr) }
    this.offset = null;       // lokale Zeit - Serverzeit
    this.meta = null;
    this.handlers = {};
    this.sendT = 0;
    this.rtt = 0;
    this.connected = false;
  }

  on(type, fn) { this.handlers[type] = fn; }

  connect(server, name) {
    this.close();
    this.snaps = []; this.offset = null; this.meta = null; this.myId = 0;
    return new Promise((resolve, reject) => {
      const onMsg = (raw) => this._receive(raw);
      this.offline = server === 'offline' || server.startsWith('offline:');
      if (this.offline) {
        const [, mode = 'rounds', map = 'ruine'] = server.split(':');
        this.link = new LocalLink(mode, map, onMsg);
        this.connected = true;
        this._resolve = resolve;
        this.link.send({ t: 'hello', name });
        return;
      }
      const base = SERVER_BASE ? new URL(SERVER_BASE) : location;
      const proto = base.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${proto}//${base.host}/ws/${server}`);
      this.link = { send: (o) => { if (ws.readyState === 1) ws.send(JSON.stringify(o)); }, close: () => { try { ws.close(); } catch (e) { /* egal */ } } };
      this._resolve = resolve;
      const timeout = setTimeout(() => { reject(new Error('Server antwortet nicht')); try { ws.close(); } catch (e) { /* egal */ } }, 8000);
      ws.onopen = () => { clearTimeout(timeout); this.connected = true; ws.send(JSON.stringify({ t: 'hello', name })); };
      ws.onmessage = (e) => onMsg(e.data);
      ws.onerror = () => { clearTimeout(timeout); reject(new Error('Verbindung fehlgeschlagen')); };
      ws.onclose = () => { const was = this.connected; this.connected = false; if (was && this.handlers.closed) this.handlers.closed(); };
    });
  }

  close() {
    if (this.link) { const l = this.link; this.link = null; this.connected = false; l.close(); }
  }

  send(obj) { if (this.link) this.link.send(obj); }

  get localT() { return performance.now() / 1000; }
  // aktuelle Serverzeit (geschaetzt) und Zeit, zu der andere gezeigt werden
  get serverT() { return this.offset === null ? 0 : this.localT - this.offset; }
  get renderT() { return this.serverT - INTERP; }

  _receive(raw) {
    let m;
    try { m = JSON.parse(raw); } catch (e) { return; }
    if (m.t === 's') {
      const off = this.localT - m.T;
      // Versatz: kleinster beobachteter Wert, langsam nachgefuehrt (Netz-Zittern glaetten)
      if (this.offset === null || off < this.offset) this.offset = off;
      else this.offset += (off - this.offset) * 0.02;
      const map = new Map();
      for (const e of m.e) map.set(e[0], e);
      this.snaps.push({ T: m.T, map });
      while (this.snaps.length > 40) this.snaps.shift();
      if (m.ev && this.handlers.event) for (const ev of m.ev) this.handlers.event(ev);
      if (this.handlers.snap) this.handlers.snap(m);
      return;
    }
    if (m.t === 'welcome') {
      this.myId = m.id; this.mode = m.mode; this.map = m.map || 'ruine'; this.roomId = m.room;
      if (this._resolve) { this._resolve(m); this._resolve = null; }
      return;
    }
    if (m.t === 'm') { this.meta = m; if (this.handlers.meta) this.handlers.meta(m); return; }
    if (m.t === 'pong') { this.rtt = this.localT - m.c; this.send({ t: 'lat', v: Math.round(this.rtt * 1000) }); return; }
  }

  // Zustand eines anderen Spielers zur Darstellungszeit: [a, b, k] zwei Bilder + Mischanteil
  sample(id) {
    const T = this.renderT;
    const s = this.snaps;
    if (!s.length) return null;
    for (let i = s.length - 1; i > 0; i--) {
      if (s[i - 1].T <= T) {
        const A = s[i - 1].map.get(id), B = s[i].map.get(id);
        if (!A && !B) return null;
        if (!A) return { a: B, b: B, k: 0 };
        if (!B) return { a: A, b: A, k: 0 };
        const k = Math.min(1.5, (T - s[i - 1].T) / Math.max(1e-3, s[i].T - s[i - 1].T));
        return { a: A, b: B, k };
      }
    }
    const e = s[0].map.get(id);
    return e ? { a: e, b: e, k: 0 } : null;
  }

  latest(id) { const s = this.snaps[this.snaps.length - 1]; return s ? s.map.get(id) : null; }
  ids() { const s = this.snaps[this.snaps.length - 1]; return s ? [...s.map.keys()] : []; }

  update(dt) {
    this.pingT = (this.pingT || 0) - dt;
    if (this.pingT <= 0 && this.link) { this.pingT = 2; this.send({ t: 'ping', c: this.localT }); }
  }
}
