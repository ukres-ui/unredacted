import { Room, SERVERS, MODES, PROTOCOL } from '../shared/Room.js';

// Verbindung zum Spielserver: echter Server (WebSocket zum Cloudflare Worker) oder Offline-Raum im Browser.
// Beide sprechen dasselbe JSON. Empfangene Bilder ("Snapshots") werden mit Serverzeit gepuffert, damit andere
// Spieler in der Vergangenheit weich interpoliert gezeigt werden koennen. Die Verzoegerung waechst bei unruhigem
// Netz (Jitter) langsam mit und schrumpft wieder; die Darstellungszeit laeuft nie rueckwaerts.
// Bricht die Verbindung ab, wird mehrfach neu verbunden (Meldungen ueber net.on('status', fn)).

export const INTERP = 0.1;            // Grundverzoegerung (s)
const INTERP_MAX = 0.3;               // so viel Puffer darf bei schlechtem Netz dazukommen (s)
const RETRY = [0.6, 1.2, 2.4, 4];     // Wartezeiten vor den Wiederverbindungs-Versuchen (s)
const SILENCE = 6;                    // so lange ohne Nachricht gilt die Verbindung als tot (s)

// Wo der Online-Server laeuft. Auf dem eigenen Server (workers.dev, localhost:8787) ist es dieselbe Adresse wie die
// Seite. Auf GitHub Pages gibt es keinen Server, dort wird der Cloudflare-Server angesprochen.
export const ONLINE_SERVER = 'https://unredacted.stahlkoerper.workers.dev';
export const SERVER_BASE = location.hostname.endsWith('github.io') ? ONLINE_SERVER : '';

// Privater Raum: Code (Buchstaben/Ziffern) + Modus + Karte + Bots an/aus -> Server-Kennung fuer connect()
export function privateRoomId(code, mode, map, bots, level = 1) {
  return `p-${String(code).toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 10)}?mode=${mode}&map=${map}&bots=${bots ? 1 : 0}${bots && level !== 1 ? `&bl=${level}` : ''}`;
}
export function newRoomCode() {
  const abc = 'abcdefghjkmnpqrstuvwxyz23456789';
  let c = '';
  for (let i = 0; i < 5; i++) c += abc[Math.floor(Math.random() * abc.length)];
  return c;
}
// Einladungslink zur Spielseite (dieselbe Adresse, auf der man gerade spielt)
export function inviteLink(code, mode, map, bots, level = 1) {
  const u = new URL(location.href.split('?')[0].split('#')[0]);
  u.searchParams.set('room', code); u.searchParams.set('mode', mode); u.searchParams.set('map', map);
  if (bots) u.searchParams.set('bots', '1');
  if (bots && level !== 1) u.searchParams.set('bl', level);
  return u.href;
}
export async function roomStatus(code, mode, map, bots, level = 1) {
  try {
    const r = await fetch(`${SERVER_BASE}/api/room/${privateRoomId(code, mode, map, bots, level)}`, { cache: 'no-store' });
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
  constructor(mode, map, onMessage, botLevel) {
    this.room = new Room({ id: 'offline', mode, map, bots: true, botLevel, now: () => performance.now() / 1000 });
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
    this.snaps = [];          // { T, map: Map(id -> arr), d }
    this.offset = null;       // lokale Zeit - Serverzeit
    this.meta = null;
    this.handlers = {};
    this.sendT = 0;
    this.rtt = 0;             // Laufzeit hin und zurueck (s), geglaettet
    this.ping = 0;            // dasselbe in ms (fuer die Anzeige)
    this.connected = false;
    this.level = 1;           // Spielerstufe fuer 'hello' (wenn game.progress fehlt)
    this.delay = INTERP;      // aktuelle Interpolations-Verzoegerung (s)
    this.jitter = 0;          // grobe Schwankung der Ankunftszeiten (s)
    this._rt = null;          // laufende Darstellungszeit (nie rueckwaerts)
    this.lastLo = null;
    this.wantOpen = false;
    this.retryN = 0;
  }

  on(type, fn) { this.handlers[type] = fn; }
  _emit(type, arg) { const h = this.handlers[type]; if (h) { try { h(arg); } catch (e) { console.error(e); } } }
  _status(state, extra = {}) { this.status = state; this._emit('status', { state, ...extra }); }

  _hello() {
    const g = this.game;
    const lvl = g && g.progress && g.progress.level ? g.progress.level : this.level;
    const of = g && g.progress && g.progress.outfitCode;      // Cosmetics: Outfit-Code (nur senden, wenn es einen gibt)
    return of ? { t: 'hello', name: this.name, lvl, proto: PROTOCOL, of } : { t: 'hello', name: this.name, lvl, proto: PROTOCOL };
  }

  _reset() {
    this.snaps = []; this.offset = null; this.meta = null; this.myId = 0; this.drones = [];
    this._rt = null; this.delay = INTERP; this.jitter = 0; this._lastSnapT = -1;
  }

  connect(server, name) {
    this.close();
    this._reset();
    this.server = server; this.name = name;
    this.wantOpen = true; this.retryN = 0;
    this.offline = server === 'offline' || server.startsWith('offline:');
    return new Promise((resolve, reject) => {
      this._resolve = resolve;
      this._reject = reject;
      if (this.offline) {
        const [, mode = 'rounds', map = 'ruine'] = server.split(':');
        const gen = this._gen = (this._gen || 0) + 1;
        this.link = new LocalLink(mode, map, (raw) => { if (gen === this._gen) this._receive(raw); }, this.game?.settings?.get('botLevel'));
        this.connected = true;
        this.lastRx = this.localT;
        this.link.send(this._hello());
        return;
      }
      this._open(true);
    });
  }

  // WebSocket oeffnen (erster Versuch oder Wiederverbindung)
  _open(first) {
    const base = SERVER_BASE ? new URL(SERVER_BASE) : location;
    const proto = base.protocol === 'https:' ? 'wss:' : 'ws:';
    const gen = this._gen = (this._gen || 0) + 1;     // Nachrichten alter Verbindungen ignorieren
    let ws;
    try { ws = new WebSocket(`${proto}//${base.host}/ws/${this.server}`); } catch (e) { this._failed(first, gen, 'Verbindung fehlgeschlagen'); return; }
    this.ws = ws;
    this.link = { send: (o) => { if (ws.readyState === 1) ws.send(JSON.stringify(o)); }, close: () => { try { ws.close(); } catch (e) { /* egal */ } } };
    const timeout = setTimeout(() => { if (gen === this._gen && !this.connected) { try { ws.close(); } catch (e) { /* egal */ } this._failed(first, gen, 'Server antwortet nicht'); } }, 8000);
    ws.onopen = () => {
      if (gen !== this._gen) return;
      clearTimeout(timeout);
      this.connected = true;
      this.lastRx = this.localT;
      ws.send(JSON.stringify(this._hello()));
    };
    ws.onmessage = (e) => { if (gen === this._gen) this._receive(e.data); };
    ws.onerror = () => { clearTimeout(timeout); if (gen === this._gen && !this.connected) this._failed(first, gen, 'Verbindung fehlgeschlagen'); };
    ws.onclose = () => {
      clearTimeout(timeout);
      if (gen !== this._gen) return;
      const was = this.connected;
      this.connected = false;
      if (!this.wantOpen) return;
      if (first && !was && this._resolve) { this._failed(first, gen, 'Verbindung fehlgeschlagen'); return; }
      this._lost();
    };
  }

  _failed(first, gen, msg) {
    if (gen !== this._gen) return;
    this.connected = false;
    if (first && this._reject) { const r = this._reject; this._resolve = this._reject = null; this.wantOpen = false; this._gen++; r(new Error(msg)); return; }
    this._lost();
  }

  // Verbindung ist weg: ein paar Mal neu versuchen, dann aufgeben (net.on('closed'))
  _lost() {
    if (!this.wantOpen || this.offline) return;
    this._gen++;                                   // alte Handler abhaengen
    try { if (this.ws) this.ws.close(); } catch (e) { /* egal */ }
    this.connected = false;
    if (this.retryN >= RETRY.length) {
      this.wantOpen = false; this.link = null;
      this._status('failed');
      this._emit('closed');
      return;
    }
    const wait = RETRY[this.retryN++];
    this._status('reconnecting', { attempt: this.retryN, of: RETRY.length, wait });
    clearTimeout(this._retryTimer);
    this._retryTimer = setTimeout(() => { if (this.wantOpen) this._open(false); }, wait * 1000);
  }

  close() {
    this.wantOpen = false;
    clearTimeout(this._retryTimer);
    this._gen = (this._gen || 0) + 1;
    this._resolve = this._reject = null;
    if (this.link) { const l = this.link; this.link = null; this.connected = false; l.close(); }
  }

  send(obj) {
    if (obj && obj.t === 'lo') this.lastLo = obj;    // fuer die Wiederverbindung merken
    if (this.link && this.connected) this.link.send(obj);
  }

  get localT() { return performance.now() / 1000; }
  // aktuelle Serverzeit (geschaetzt)
  get serverT() { return this.offset === null ? 0 : this.localT - this.offset; }
  // Zeit, zu der andere Spieler gezeigt werden: laeuft gleichmaessig und nie rueckwaerts (siehe update)
  get renderT() { return this._rt !== null ? this._rt : this.serverT - this.delay; }

  _receive(raw) {
    let m;
    try { m = JSON.parse(raw); } catch (e) { return; }
    this.lastRx = this.localT;
    if (m.t === 's') {
      if (m.T <= this._lastSnapT) return;               // doppelt oder zu spaet (nach Wiederverbindung): verwerfen
      const dtS = this._lastSnapT >= 0 ? m.T - this._lastSnapT : 0.05;
      this._lastSnapT = m.T;
      const off = this.localT - m.T;
      // Versatz: kleinster beobachteter Wert, langsam nachgefuehrt. Die Abweichung davon ist der Jitter.
      if (this.offset === null || off < this.offset) this.offset = off;
      else this.offset += (off - this.offset) * 0.02;
      const dev = Math.max(0, off - this.offset);
      this.jitter = dev > this.jitter ? this.jitter + (dev - this.jitter) * 0.3 : this.jitter * 0.995;
      const map = new Map();
      for (const e of m.e) map.set(e[0], e);
      this.drones = m.d || [];
      this.snaps.push({ T: m.T, map, d: m.d, dt: dtS });
      while (this.snaps.length > 110) this.snaps.shift();
      if (m.ev && this.handlers.event) for (const ev of m.ev) { try { this.handlers.event(ev); } catch (e) { console.error(e); } }
      if (this.handlers.snap) this.handlers.snap(m);
      return;
    }
    if (m.t === 'welcome') {
      const again = !this._resolve;                      // Wiederverbindung (neue Kennung)
      this._reset();
      this.myId = m.id; this.mode = m.mode; this.map = m.map || 'ruine'; this.roomId = m.room; this.proto = m.proto; this.myColor = m.col;
      this.retryN = 0;
      if (this.lastLo && this.link) this.link.send(this.lastLo);
      this.pingT = 0.3;
      if (this._resolve) { const r = this._resolve; this._resolve = this._reject = null; r(m); }
      if (again) { this._status('online', { reconnected: true }); this._emit('welcome', m); }
      else this._status('online', {});
      return;
    }
    if (m.t === 'g') { this._emit('gear', m); return; }       // private Nachricht der Zusatz-Gegenstaende (src/weapons/GearSystem.js)
    if (m.t === 'm') { this.meta = m; if (this.handlers.meta) this.handlers.meta(m); return; }
    if (m.t === 'pong') {
      const raw = Math.max(0, this.localT - m.c);
      this.rtt = this.rtt ? this.rtt * 0.7 + raw * 0.3 : raw;
      this.ping = Math.round(this.rtt * 1000);
      this.send({ t: 'lat', v: this.ping });
    }
  }

  // Zustand eines anderen Spielers zur Darstellungszeit: { a, b, k } zwei Bilder + Mischanteil (k > 1 = kurz vorausgerechnet)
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
        const span = Math.max(1e-3, s[i].T - s[i - 1].T);
        // Vorausrechnen hoechstens 80 ms und nur ueber das letzte Bild hinaus (danach steht die Figur still, statt zu rutschen)
        const kmax = i === s.length - 1 ? 1 + Math.min(0.08, span * 0.5) / span : 1;
        return { a: A, b: B, k: Math.min(kmax, (T - s[i - 1].T) / span) };
      }
    }
    const e = s[0].map.get(id);
    return e ? { a: e, b: e, k: 0 } : null;
  }

  // Lage einer fremden Drohne zur Darstellungszeit
  sampleDrone(id) {
    const T = this.renderT, s = this.snaps, at = (x) => (x.d ? x.d.find((q) => q[0] === id) : null);
    for (let i = s.length - 1; i > 0; i--) {
      if (s[i - 1].T > T) continue;
      const A = at(s[i - 1]), B = at(s[i]);
      if (!A && !B) return null;
      return { a: A || B, b: B || A, k: Math.max(0, Math.min(1.5, (T - s[i - 1].T) / Math.max(1e-3, s[i].T - s[i - 1].T))) };
    }
    return null;
  }

  latest(id) { const s = this.snaps[this.snaps.length - 1]; return s ? s.map.get(id) : null; }
  ids() { const s = this.snaps[this.snaps.length - 1]; return s ? [...s.map.keys()] : []; }

  // Jedes Bild einmal aufrufen (dt in Sekunden): Darstellungszeit nachfuehren, Ping senden, tote Verbindung erkennen
  update(dt) {
    dt = Math.min(0.25, Math.max(0, dt));
    if (this.offset !== null) {
      // Puffer passt sich dem Jitter an: langsam groesser, noch langsamer kleiner
      const want = INTERP + Math.min(INTERP_MAX - INTERP, this.jitter * 2);
      this.delay += clamp1(want - this.delay, -0.02 * dt, 0.12 * dt);
      const target = this.serverT - this.delay;
      if (this._rt === null || Math.abs(target - this._rt) > 0.6) this._rt = target;   // erster Wert oder grosse Luecke: neu aufsetzen
      else {
        // etwas schneller/langsamer laufen statt zu springen (hoechstens +15 % / -10 %), nie rueckwaerts
        const rate = 1 + Math.max(-0.1, Math.min(0.15, (target - this._rt) * 2));
        this._rt += dt * rate;
      }
    }
    this.pingT = (this.pingT || 0) - dt;
    if (this.pingT <= 0 && this.link && this.connected) { this.pingT = 2; this.link.send({ t: 'ping', c: this.localT }); }
    if (this.connected && !this.offline && this.wantOpen && this.localT - this.lastRx > SILENCE) { try { if (this.ws) this.ws.close(); } catch (e) { /* egal */ } this._lost(); }
  }
}

const clamp1 = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
