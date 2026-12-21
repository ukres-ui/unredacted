// Gemeinsame Hilfe fuer Welt-Tests: startet Chrome ohne Fenster, laedt das Spiel (Dev-Server :4317), fuehrt ein Skript im Spiel aus.
// Aufruf aus einem Werkzeug:  await runInGame({ map:'hof', preset:'high', script: '<js-Text>', outDir:'SourceArt/_tmp/x' })
// Im Skript stehen zur Verfuegung: game (= window.__game), THREE (import), shot(name), cam(x,y,z,tx,ty,tz), und Rueckgabe (JSON) kommt zurueck.
// Immer nur ein Test gleichzeitig (gleiche Sperrdatei wie bench_weak_pc.mjs).
import { spawn } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
// Philipp braucht die Leistung: solange tools/SPIEL_GESPERRT existiert, startet kein Testspiel
if ((await import('node:fs')).existsSync('G:/Unredacted/tools/SPIEL_GESPERRT')) { console.log('GESPERRT: Das Spiel darf gerade nicht gestartet werden (Philipps PC). Ohne Spielstart weiterarbeiten.'); process.exit(3); }

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export async function runInGame({ map = 'hof', preset = 'high', script, outDir = 'SourceArt/_tmp/shots', gpu = true, join = false, w = 1280, h = 720, timeout = 420000, base = 'http://localhost:4317', query = '' }) {
  const LOCK = path.join(os.tmpdir(), 'unr-bench.lock');
  for (;;) { try { if (Date.now() - fs.statSync(LOCK).mtimeMs < 250000) { await wait(1500); continue; } } catch { /* frei */ } fs.writeFileSync(LOCK, String(process.pid)); break; }
  const keep = setInterval(() => { try { fs.writeFileSync(LOCK, String(process.pid)); } catch { /* egal */ } }, 60000); keep.unref();
  const port = 9533 + Math.floor(Math.random() * 200);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'unr-wt-'));
  const chrome = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${dir}`,
    ...(gpu ? [] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']), `--window-size=${w},${h}`, '--mute-audio', '--autoplay-policy=no-user-gesture-required', '--no-first-run', 'about:blank'], { stdio: 'ignore' });
  let ws, id = 0; const pend = new Map(); const logs = [];
  const send = (method, params = {}) => new Promise((res, rej) => { const n = ++id; pend.set(n, { res, rej }); ws.send(JSON.stringify({ id: n, method, params })); });
  const ev = async (expression) => { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
  const kill = setTimeout(() => { console.log('NOTBREMSE'); try { chrome.kill(); } catch { /* egal */ } process.exit(1); }, timeout); kill.unref();
  let result;
  try {
    let t; for (let i = 0; i < 40 && !t; i++) { await wait(300); try { t = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((x) => x.type === 'page'); } catch { /* startet noch */ } }
    ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((r) => { ws.onopen = r; });
    ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id) { const p = pend.get(m.id); pend.delete(m.id); if (m.error) p.rej(new Error(m.error.message)); else p.res(m.result); }
      else if (m.method === 'Runtime.exceptionThrown') logs.push('EXC ' + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text).slice(0, 500));
      else if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning', 'log'].includes(m.params.type)) { const s = m.params.args.map((a) => a.value ?? a.description ?? '').join(' ').slice(0, 400); if (m.params.type !== 'log' || s.startsWith('[T]')) logs.push(m.params.type + ' ' + s); } };
    await send('Runtime.enable'); await send('Page.enable');
    await send('Page.addScriptToEvaluateOnNewDocument', { source: `window.__forcePreset=${JSON.stringify(preset)}; sessionStorage.setItem('unredacted.downgraded','1');` });
    const t0 = Date.now();
    await send('Page.navigate', { url: `${base}/?map=${map}${query}` });
    for (;;) { await wait(500); const s = await ev('window.__game && window.__game.state').catch(() => ''); if (s === 'menu') break; if (Date.now() - t0 > 330000) throw new Error('laedt nicht'); }
    const load = (Date.now() - t0) / 1000;
    const prelude = `
      window.__snaps = {};
      window.shot = (name, frames = 1) => { const g = window.__game; for (let i = 0; i < frames; i++) g.engine.render(0.016, g.time); window.__snaps[name] = g.engine.renderer.domElement.toDataURL('image/jpeg', 0.88); };
      window.cam = (x, y, z, tx, ty, tz, fov) => { const c = window.__game.engine.camera; c.position.set(x, y, z); c.lookAt(tx, ty, tz); if (fov) { c.fov = fov; c.updateProjectionMatrix(); } c.updateMatrixWorld(true); };`;
    await ev(prelude);
    if (join) await ev(`(async()=>{const g=window.__game; g.input.lock=()=>{}; g.pause=()=>{}; await g.join('offline:tdm:'+g.level.mapId,'Test'); g.paused=false;})()`);
    const code = `(async () => { const game = window.__game; const shot = window.shot, cam = window.cam; ${script}\n})()`;
    const t1 = Date.now();
    result = await ev(code);
    const snaps = await ev('window.__snaps');
    fs.mkdirSync(outDir, { recursive: true });
    const files = [];
    for (const [name, url] of Object.entries(snaps)) { const f = path.join(outDir, name + '.jpg'); fs.writeFileSync(f, Buffer.from(url.split(',')[1], 'base64')); files.push(f); }
    console.log(JSON.stringify({ ladezeit: +load.toFixed(1), laufzeit: +((Date.now() - t1) / 1000).toFixed(1), bilder: files }));
  } catch (e) { console.log('FEHLER', e.message); }
  finally {
    if (logs.length) console.log([...new Set(logs)].slice(0, 25).join('\n'));
    clearTimeout(kill); clearInterval(keep);
    chrome.kill(); await wait(500); try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* egal */ }
    try { fs.unlinkSync(LOCK); } catch { /* egal */ }
  }
  return result;
}

// Kommandozeile:  node tools/_harness.mjs <karte> <preset> <skript.js> [ausgabeordner]
if (process.argv[1] && process.argv[1].endsWith('_harness.mjs')) {
  const [map, preset, file, outDir] = process.argv.slice(2);
  const r = await runInGame({ map, preset, script: fs.readFileSync(file, 'utf8'), outDir: outDir || 'SourceArt/_tmp/shots', join: process.env.JOIN === '1' });
  if (r !== undefined) console.log('ERGEBNIS', typeof r === 'string' ? r : JSON.stringify(r, null, 1));
  process.exit(0);
}
