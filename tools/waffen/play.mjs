import fs0 from 'node:fs';
if (fs0.existsSync(new URL('../SPIEL_GESPERRT', import.meta.url))) { console.log('GESPERRT: kein Test, solange tools/SPIEL_GESPERRT da liegt.'); process.exit(2); }
// Waffen-Test: laedt das Spiel (Chrome, echte Grafikkarte), tritt offline bei, fuehrt ein Skript aus (Datei, Rueckgabe wird gedruckt).
// Aufruf: node tools/waffen/play.mjs <skript.js> [karte=hof] [breite=1280] [hoehe=720]
// Das Skript darf await benutzen und window.__shot('name') (speichert nach SourceArt/_tmp/shots/name.jpg). Eine Sperrdatei (wie bench_weak_pc) sorgt dafuer, dass nur ein Test laeuft.
import { spawn } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
// Philipp braucht die Leistung: solange tools/SPIEL_GESPERRT existiert, startet kein Testspiel
if ((await import('node:fs')).existsSync('G:/Unredacted/tools/SPIEL_GESPERRT')) { console.log('GESPERRT: Das Spiel darf gerade nicht gestartet werden (Philipps PC). Ohne Spielstart weiterarbeiten.'); process.exit(3); }
const [script, map = 'hof', W = '1280', H = '720'] = process.argv.slice(2);
const LOCK = path.join(os.tmpdir(), 'unr-bench.lock');
for (;;) { try { if (Date.now() - fs.statSync(LOCK).mtimeMs < 250000) { await new Promise((r) => setTimeout(r, 1500)); continue; } } catch { /* frei */ } fs.writeFileSync(LOCK, String(process.pid)); break; }
process.on('exit', () => { try { fs.unlinkSync(LOCK); } catch { /* egal */ } });
const port = 9833 + Math.floor(Math.random() * 150);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'unr-play-'));
const chrome = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${dir}`, `--window-size=${W},${H}`, '--mute-audio', '--autoplay-policy=no-user-gesture-required', '--no-first-run', 'about:blank'], { stdio: 'ignore' });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
setTimeout(() => { console.log('NOTBREMSE: 240 s'); try { chrome.kill(); } catch {} process.exit(1); }, 240000).unref();
let ws, id = 0; const pend = new Map();
const send = (method, params = {}) => new Promise((res, rej) => { const n = ++id; pend.set(n, { res, rej }); ws.send(JSON.stringify({ id: n, method, params })); });
const ev = async (expression) => { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
try {
  let t; for (let i = 0; i < 40 && !t; i++) { await wait(300); try { t = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((x) => x.type === 'page'); } catch {} }
  ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((r) => { ws.onopen = r; });
  const logs = [];
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id) { const p = pend.get(m.id); pend.delete(m.id); if (m.error) p.rej(new Error(m.error.message)); else p.res(m.result); }
    else if (m.method === 'Runtime.exceptionThrown') logs.push('EXC ' + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text).slice(0, 600));
    else if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning', 'log'].includes(m.params.type)) logs.push(m.params.type + ' ' + m.params.args.map((a) => a.value || a.description || '').join(' ').slice(0, 300)); };
  await send('Runtime.enable'); await send('Page.enable');
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `window.__forcePreset='high'; sessionStorage.setItem('unredacted.downgraded','1');` });
  const t0 = Date.now(); await send('Page.navigate', { url: `http://localhost:4317/?map=${map}` });
  for (;;) { await wait(500); const s = await ev('window.__game && window.__game.state').catch(() => ''); if (s === 'menu') break; if (Date.now() - t0 > 200000) throw new Error('laedt nicht'); }
  await ev(`(async()=>{const g=window.__game; g.input.lock=()=>{}; g.pause=()=>{}; await g.join('offline:tdm:'+g.level.mapId,'Test'); g.paused=false;})()`);
  await wait(3500);
  const code = fs.readFileSync(script, 'utf8');
  const res = await ev(`(async()=>{${code}})()`);
  console.log('ERGEBNIS', JSON.stringify(res));
  if (logs.length) console.log([...new Set(logs)].slice(0, 25).join('\n'));
} catch (e) { console.log('FEHLER', e.message); } finally { chrome.kill(); await wait(500); try { fs.rmSync(dir, { recursive: true, force: true }); } catch {} process.exit(0); }
