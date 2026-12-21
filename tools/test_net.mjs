// Kurzer Test fuer src/net/Net.js ohne Browser (falsche WebSocket-Klasse, Offline-Raum). Dauert ca. 8 s.
//   node tools/test_net.mjs
import { build } from 'esbuild';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { pathToFileURL, fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const entry = path.join(os.tmpdir(), 'unredacted-net-entry.js');
const out = path.join(os.tmpdir(), 'unredacted-net-test.mjs');
fs.writeFileSync(entry, `export * from ${JSON.stringify(path.join(ROOT, 'src/net/Net.js').replace(/\\/g, '/'))};\n`);
await build({ entryPoints: [entry], bundle: true, format: 'esm', platform: 'node', outfile: out, loader: { '.json': 'json' }, logLevel: 'error' });

// Browser-Umgebung vortaeuschen
globalThis.location = { hostname: 'localhost', host: 'localhost:4317', protocol: 'http:', href: 'http://localhost:4317/' };
const sockets = [];
class FakeWS {
  constructor(url) { this.url = url; this.readyState = 0; this.sent = []; sockets.push(this); setTimeout(() => { this.readyState = 1; this.onopen && this.onopen(); }, 5); }
  send(s) { this.sent.push(JSON.parse(s)); }
  close() { if (this.readyState === 3) return; this.readyState = 3; setTimeout(() => this.onclose && this.onclose(), 1); }
  push(o) { this.onmessage && this.onmessage({ data: JSON.stringify(o) }); }
}
globalThis.WebSocket = FakeWS;

const { Net } = await import(pathToFileURL(out).href + '?' + Date.now());
const results = [];
const check = (n, c, i = '') => { results.push([n, !!c]); if (!c) console.log('  FEHLER:', n, i); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- Offline: Schnappschuesse, glatte Darstellungszeit, Ping
{
  const net = new Net({ progress: { level: 17 } });
  const w = await net.connect('offline:tdm:hof', 'Tester');
  check('Offline: welcome mit Protokoll 5', w.proto === 5 && net.myId > 0);
  let last = -1, back = 0, frames = 0;
  const t0 = performance.now();
  while (performance.now() - t0 < 2500) {
    net.update(0.016);
    if (net.offset !== null) { const r = net.renderT; if (r < last - 1e-9) back++; last = r; frames++; }
    await sleep(8);
  }
  check('Offline: Schnappschuesse kommen an', net.snaps.length > 10, `${net.snaps.length}`);
  check('Offline: Darstellungszeit laeuft nie rueckwaerts', back === 0 && frames > 50, `${back}x`);
  const id = net.ids().find((i) => i !== net.myId);
  const s = id ? net.sample(id) : null;
  check('Offline: sample() liefert a, b, k', s && s.a && s.b && s.k >= 0 && s.k <= 1.2, JSON.stringify(s && s.k));
  check('Offline: Verzoegerung im Rahmen', net.delay >= 0.1 && net.delay <= 0.3, `${net.delay}`);
  net.send({ t: 'ping', c: net.localT });
  net.close();
}

// ---- Zittern: Pakete in Schueben -> Puffer waechst, Darstellungszeit bleibt stetig
{
  const net = new Net({});
  const p = net.connect('server-1', 'Zitter');
  await sleep(20);
  const ws = sockets[sockets.length - 1];
  check('WS: hello mit Name, Stufe und Protokoll', ws.sent[0] && ws.sent[0].t === 'hello' && ws.sent[0].name === 'Zitter' && ws.sent[0].proto === 5 && ws.sent[0].lvl >= 1, JSON.stringify(ws.sent[0]));
  ws.push({ t: 'welcome', id: 5, room: 'server-1', mode: 'tdm', map: 'hof', proto: 5, T: 0 });
  await p;
  let T = 100, last = -1, back = 0, maxJump = 0;
  for (let i = 0; i < 400; i++) {
    // alle 25 Bilder bleibt das Netz 0,3 s stumm, dann kommen 6 Pakete auf einmal
    if (i % 100 === 40) { await sleep(300); for (let k = 0; k < 6; k++) { T += 0.05; ws.push({ t: 's', T, e: [[7, T, 0, 0, 0, 0, 0, 0, 1, 0, 100]] }); } }
    else { T += 0.05; ws.push({ t: 's', T, e: [[7, T, 0, 0, 0, 0, 0, 0, 1, 0, 100]] }); }
    net.update(0.05);
    const r = net.renderT;
    if (last >= 0) { if (r < last - 1e-9) back++; maxJump = Math.max(maxJump, r - last); }
    last = r;
    await sleep(2);
  }
  check('Zittern: keine Rueckspruenge der Darstellungszeit', back === 0, `${back}x`);
  check('Zittern: Darstellungszeit springt nie weit (< 0.12 s pro Bild)', maxJump < 0.12, `${maxJump.toFixed(3)}`);
  check('Zittern: Puffer wuchs mit dem Jitter', net.delay > 0.1, `${net.delay.toFixed(3)}`);
  const s = net.sample(7);
  check('Zittern: sample ok', s && Number.isFinite(s.k));
  // Pong -> Ping
  ws.push({ t: 'pong', c: net.localT - 0.04, T: 1 });
  check('Ping wird gemessen (ca. 40 ms) und gemeldet', net.ping >= 30 && net.ping <= 80 && ws.sent.some((m) => m.t === 'lat'), `${net.ping}`);
  // ---- Abbruch: Wiederverbinden mit Meldung
  const status = [];
  net.on('status', (s) => status.push(s.state));
  let closed = 0; net.on('closed', () => closed++);
  net.send({ t: 'lo', p: 6, s: 0, a: 3 });
  const n0 = sockets.length;
  ws.close();
  await sleep(100);
  check('Abbruch: Status reconnecting', status[0] === 'reconnecting' && net.connected === false, status.join(','));
  await sleep(900);
  check('Abbruch: neuer Versuch gestartet', sockets.length === n0 + 1);
  const ws2 = sockets[sockets.length - 1];
  ws2.push({ t: 'welcome', id: 9, room: 'server-1', mode: 'tdm', map: 'hof', proto: 5, T: 50 });
  await sleep(10);
  check('Wiederverbunden: online mit neuer Kennung, Meldung', status.includes('online') && net.myId === 9 && net.connected, status.join(','));
  check('Wiederverbunden: Ausruestung wurde neu gesendet', ws2.sent.some((m) => m.t === 'lo' && m.p === 6));
  check('Wiederverbunden: kein closed-Ereignis', closed === 0);
  // alle Versuche scheitern -> closed
  ws2.close();
  for (let i = 0; i < 40 && !closed; i++) { await sleep(250); const w = sockets[sockets.length - 1]; if (w.readyState === 1) w.close(); }
  check('Aufgeben: nach den Versuchen kommt closed genau einmal', closed === 1 && status.includes('failed'), `${closed} ${status.join(',')}`);
  net.close();
}

const bad = results.filter((r) => !r[1]);
console.log(`${results.length - bad.length} von ${results.length} Pruefungen gruen`);
if (bad.length) { console.log('NICHT BESTANDEN:', bad.map((b) => b[0]).join(' | ')); process.exit(1); }
console.log('ALLES GRUEN');
process.exit(0);
