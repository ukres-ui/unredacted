// Cloudflare Worker: liefert das Spiel (statische Dateien aus dist/) und betreibt die Spielserver.
// Jeder Server ("server-1" ...) ist ein Durable Object: ein Raum mit eigener Spiellogik (src/shared/Room.js).
import { Room, SERVERS, MODES } from '../src/shared/Room.js';

export class RoomDO {
  constructor(state, env) {
    this.state = state;
    this.env = env;
    this.room = null;
    this.timer = null;
  }

  async fetch(req) {
    const url = new URL(req.url);
    const id = url.searchParams.get('room') || 'server-1';
    const mode = url.searchParams.get('mode') || 'rounds';
    const map = url.searchParams.get('map') || 'ruine';
    if (!this.room) this.room = new Room({ id, mode, map });
    if (url.pathname.endsWith('/status')) return Response.json(this.room.status());
    if (req.headers.get('Upgrade') !== 'websocket') return new Response('WebSocket erwartet', { status: 426 });
    if (this.room.humanCount() >= this.room.mode.max) return new Response('Server voll', { status: 503 });
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    server.accept();
    const conn = { send: (s) => { try { server.send(s); } catch (e) { /* Verbindung weg */ } } };
    let gone = false;
    const bye = () => { if (gone) return; gone = true; this.room.leave(conn); this._maybeStop(); };
    server.addEventListener('message', (e) => { try { this.room.message(conn, e.data); } catch (err) { console.log('Fehler', err && err.stack); } });
    server.addEventListener('close', bye);
    server.addEventListener('error', bye);
    if (!this.timer) this.timer = setInterval(() => { try { this.room.tick(); } catch (err) { console.log('Tick-Fehler', err && err.stack); } }, 50);
    return new Response(null, { status: 101, webSocket: client });
  }

  _maybeStop() {
    if (this.room.humanCount() > 0) return;
    clearInterval(this.timer);
    this.timer = null;
  }
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname === '/api/rooms') {
      const list = await Promise.all(SERVERS.map(async (s) => {
        try {
          const stub = env.ROOMS.get(env.ROOMS.idFromName(s.id));
          const r = await stub.fetch(`https://room/status?room=${s.id}&mode=${s.mode}&map=${s.map}`);
          return { ...s, modeName: MODES[s.mode].name, ...(await r.json()) };
        } catch (e) { return { ...s, modeName: MODES[s.mode].name, players: 0, bots: 0, max: MODES[s.mode].max, error: true }; }
      }));
      return Response.json(list, { headers: { 'cache-control': 'no-store' } });
    }
    const m = url.pathname.match(/^\/ws\/([a-z0-9-]+)$/);
    if (m) {
      const s = SERVERS.find((x) => x.id === m[1]);
      if (!s) return new Response('Unbekannter Server', { status: 404 });
      const stub = env.ROOMS.get(env.ROOMS.idFromName(s.id));
      return stub.fetch(new Request(`https://room/ws?room=${s.id}&mode=${s.mode}&map=${s.map}`, req));
    }
    return env.ASSETS.fetch(req);
  },
};
