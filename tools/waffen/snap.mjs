import fs0 from 'node:fs';
if (fs0.existsSync(new URL('../SPIEL_GESPERRT', import.meta.url))) { console.log('GESPERRT: kein Test, solange tools/SPIEL_GESPERRT da liegt.'); process.exit(2); }
// Macht ein Bild von einer Seite in Chrome (ohne Fenster). Aufruf: node tools/waffen/snap.mjs <url> <bild.png> [breite] [hoehe] [--transparent] [--wait=ms]
// Die Seite meldet sich fertig mit window.__ready = true.
import { spawn } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
// Philipp braucht die Leistung: solange tools/SPIEL_GESPERRT existiert, startet kein Testspiel
if ((await import('node:fs')).existsSync('G:/Unredacted/tools/SPIEL_GESPERRT')) { console.log('GESPERRT: Das Spiel darf gerade nicht gestartet werden (Philipps PC). Ohne Spielstart weiterarbeiten.'); process.exit(3); }
const args = process.argv.slice(2);
const flags = args.filter((a) => a.startsWith('--'));
const pos = args.filter((a) => !a.startsWith('--'));
const [url, out, W = '1000', H = '600'] = pos;
const transparent = flags.includes('--transparent');
const port = 9533 + Math.floor(Math.random() * 300);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'unr-snap-'));
const chrome = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${dir}`, `--window-size=${W},${H}`, '--hide-scrollbars', '--no-first-run', '--mute-audio', 'about:blank'], { stdio: 'ignore' });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let ws, id = 0; const pend = new Map();
const send = (method, params = {}) => new Promise((res, rej) => { const n = ++id; pend.set(n, { res, rej }); ws.send(JSON.stringify({ id: n, method, params })); });
const ev = async (expression) => { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
setTimeout(() => { console.log('NOTBREMSE'); try { chrome.kill(); } catch {} process.exit(1); }, 120000).unref();
try {
  let t; for (let i = 0; i < 40 && !t; i++) { await wait(300); try { t = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((x) => x.type === 'page'); } catch {} }
  ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((r) => { ws.onopen = r; });
  const logs = [];
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id) { const p = pend.get(m.id); pend.delete(m.id); if (m.error) p.rej(new Error(m.error.message)); else p.res(m.result); }
    else if (m.method === 'Runtime.exceptionThrown') logs.push('EXC ' + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text).slice(0, 400));
    else if (m.method === 'Runtime.consoleAPICalled') logs.push(m.params.type + ' ' + m.params.args.map((a) => a.value ?? a.description ?? '').join(' ').slice(0, 600)); };
  await send('Runtime.enable'); await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: +W, height: +H, deviceScaleFactor: 1, mobile: false });
  if (transparent) await send('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } });
  await send('Page.navigate', { url });
  const t0 = Date.now();
  for (;;) { await wait(300); const r = await ev('window.__ready===true').catch(() => false); if (r) break; if (await ev('window.__err||""').catch(() => '')) { console.log('FEHLER', await ev('window.__err')); break; } if (Date.now() - t0 > 90000) { console.log('Zeitlimit'); break; } }
  await wait(200);
  const s = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(out, Buffer.from(s.data, 'base64'));
  const info = await ev('window.__info||""').catch(() => '');
  if (info) console.log(info);
  if (logs.length) console.log([...new Set(logs)].slice(0, 10).join('\n'));
} catch (e) { console.log('FEHLER', e.message); } finally { chrome.kill(); await wait(400); try { fs.rmSync(dir, { recursive: true, force: true }); } catch {} process.exit(0); }
