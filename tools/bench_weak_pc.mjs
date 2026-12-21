// Misst das Spiel wie auf einem PC ohne Grafikkarte: Chrome rechnet das Bild nur mit dem Prozessor (SwiftShader).
// Aufruf: node tools/bench_weak_pc.mjs <adresse> [stufe] [bild.jpg] [breite] [hoehe] [--gpu]
import { spawn } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
// Philipp braucht die Leistung: solange tools/SPIEL_GESPERRT existiert, startet kein Testspiel
if ((await import('node:fs')).existsSync('G:/Unredacted/tools/SPIEL_GESPERRT')) { console.log('GESPERRT: Das Spiel darf gerade nicht gestartet werden (Philipps PC). Ohne Spielstart weiterarbeiten.'); process.exit(3); }
const gpu = process.argv.includes('--gpu');
const [url = 'http://localhost:4317/?map=hof', preset = '', shot = '', W = '1366', H = '768'] = process.argv.slice(2).filter((a) => a !== '--gpu');
const LOCK = path.join(os.tmpdir(), 'unr-bench.lock');
for (;;) { try { if (Date.now() - fs.statSync(LOCK).mtimeMs < 250000) { await new Promise((r) => setTimeout(r, 1500)); continue; } } catch { /* frei */ } fs.writeFileSync(LOCK, String(process.pid)); break; }
process.on('exit', () => { try { fs.unlinkSync(LOCK); } catch { /* egal */ } });
const port = 9333 + Math.floor(Math.random() * 200);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'unr-bench-'));
const chrome = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${dir}`,
  ...(gpu ? (process.env.STARK ? ['--force_high_performance_gpu', '--use-angle=d3d11'] : []) : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']), `--window-size=${W},${H}`, '--mute-audio', '--autoplay-policy=no-user-gesture-required', '--no-first-run', 'about:blank'], { stdio: 'ignore' });
// immer nur ein Test gleichzeitig (Sperrdatei), Notbremse nach 4 Minuten
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
setTimeout(() => { console.log('NOTBREMSE: 200 s'); try { chrome.kill(); } catch { /* egal */ } process.exit(1); }, 200000).unref();
for (const sig of ['SIGTERM', 'SIGINT', 'SIGHUP']) process.on(sig, () => { try { chrome.kill(); } catch { /* egal */ } process.exit(1); });
let ws, id = 0; const pend = new Map();
const send = (method, params = {}) => new Promise((res, rej) => { const n = ++id; pend.set(n, { res, rej }); ws.send(JSON.stringify({ id: n, method, params })); });
const ev = async (expression) => { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
try {
  let t; for (let i = 0; i < 40 && !t; i++) { await wait(300); try { t = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((x) => x.type === 'page'); } catch { /* startet noch */ } }
  ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((r) => { ws.onopen = r; });
  const logs = [];
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id) { const p = pend.get(m.id); pend.delete(m.id); if (m.error) p.rej(new Error(m.error.message)); else p.res(m.result); }
    else if (m.method === 'Runtime.exceptionThrown') logs.push('EXC ' + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text).slice(0, 400));
    else if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(m.params.type)) logs.push(m.params.type + ' ' + m.params.args.map((a) => a.value || a.description || '').join(' ').slice(0, 300)); };
  await send('Runtime.enable'); await send('Page.enable');
  if (preset) await send('Page.addScriptToEvaluateOnNewDocument', { source: `window.__forcePreset=${JSON.stringify(preset)}; sessionStorage.setItem('unredacted.downgraded','1');` });
  const t0 = Date.now(); await send('Page.navigate', { url });
  for (;;) { await wait(500); const s = await ev('window.__game && window.__game.state').catch(() => ''); if (s === 'menu') break; if (Date.now() - t0 > 240000) throw new Error('laedt nicht: ' + await ev("document.getElementById('load-label').innerText")); }
  const load = (Date.now() - t0) / 1000;
  await ev(`(()=>{const L=window.__lang=[];let l=performance.now(),s=l;const f=()=>{const n=performance.now();if(n-l>120)L.push([+((n-s)/1000).toFixed(1),Math.round(n-l),window.__game.engine.renderer.info.programs.length]);l=n;if(n-s<9000)requestAnimationFrame(f)};f()})()`);
  await ev(`(async()=>{const g=window.__game; g.input.lock=()=>{}; g.pause=()=>{}; await g.join(${JSON.stringify(process.env.SERVER || '')}||'offline:tdm:'+g.level.mapId,'Test'); g.paused=false;})()`);
  await wait(gpu ? 2500 : 5000);
  const fps = await ev(`new Promise(r=>{let n=0;const t=performance.now();const f=()=>{n++;const d=performance.now()-t;if(d>${gpu ? 3000 : 6000})r(n/d*1000);else requestAnimationFrame(f)};f()})`);
  const info = await ev(`(()=>{const g=window.__game,r=g.engine.renderer;let l=0;g.engine.scene.traverse(o=>{if(o.isLight&&o.visible)l++});r.info.autoReset=false;r.info.reset();g.engine.render(0.016,g.time);const o={preset:g.settings.get('preset'),calls:r.info.render.calls,tris:r.info.render.triangles,lights:l,programs:r.info.programs.length,size:r.domElement.width+'x'+r.domElement.height,state:g.state};r.info.autoReset=true;return o})()`);
  console.log(JSON.stringify({ fps: +fps.toFixed(1), ladezeit: +load.toFixed(1), ...info }));
  // PROFIL: wie lange dauern die Teile eines Bildes (ms, Mittel ueber 40 Bilder)
  if (process.env.PROFIL) console.log('PROFIL', JSON.stringify(await ev(`(async()=>{const g=window.__game,T={};const wrap=(o,k,n)=>{const f=o[k];o[k]=function(...a){const t=performance.now();const r=f.apply(this,a);T[n]=(T[n]||0)+performance.now()-t;return r}};
    for(const [k,o] of Object.entries({player:g.player,body:g.body,weapons:g.weapons,avatars:g.avatars,tags:g.tags,fx:g.fx,level:g.level,hud:g.hud,drone:g.drone,grenades:g.grenades,flashlight:g.flashlight,net:g.net,turbo:g.turbo}))if(o&&o.update)wrap(o,'update',k);
    wrap(g.physics,'step','physik');wrap(g.engine,'render','bild');wrap(g,'frame','gesamt');if(g.net.link&&g.net.link.room)wrap(g.net.link.room,'tick','server');
    let n=0;await new Promise(r=>{const t0=performance.now();const f=()=>{if(++n>40||performance.now()-t0>9000)r();else requestAnimationFrame(f)};f()});for(const k in T)T[k]=+(T[k]/n).toFixed(1);T.bilder=n;return T})()`)));
  // SCHRITTE: '[["js-code", ms], ...]' ausfuehren und nach ms je ein Bild machen (<shot>_1.jpg ...)
  if (process.env.SCHRITTE && shot) { const P = JSON.parse(process.env.SCHRITTE); for (let i = 0; i < P.length; i++) {
    const v = await ev(`(async()=>{const g=window.__game,M=g.level.M;try{${P[i][0]}}catch(e){return 'FEHLER '+e.stack}})()`); if (v !== undefined) console.log(i + 1, JSON.stringify(v));
    await wait(P[i][1] || 800);
    const s = await send('Page.captureScreenshot', { format: 'jpeg', quality: 80 }); fs.writeFileSync(shot.replace('.jpg', `_${i + 1}.jpg`), Buffer.from(s.data, 'base64')); } }
  // POSEN: '[[px,py,hoehe,yaw,pitch], ...]' im Planmass der Karte, je ein Bild <shot>_1.jpg, _2.jpg ...
  if (process.env.POSEN && shot) { const P = JSON.parse(process.env.POSEN); for (let i = 0; i < P.length; i++) {
    const [x, y, h, yaw, pitch = 0] = P[i];
    await ev(`(()=>{const g=window.__game,M=g.level.M;document.getElementById('hud').style.opacity=${process.env.HUD ? 1 : 0};g.player.health=100;g.player.dead=false;g.player.respawnAt(g.player.feet.clone().set(M.W(${x}),${h},M.Z(${y})),${yaw});g.player.pitch=${pitch};g.net.send=()=>{};})()`);
    await wait(1100);
    const s = await send('Page.captureScreenshot', { format: 'jpeg', quality: 80 }); fs.writeFileSync(shot.replace('.jpg', `_${i + 1}.jpg`), Buffer.from(s.data, 'base64')); } }
  console.log('LANGE BILDER [s, ms, programme]', JSON.stringify(await ev('window.__lang')));
  if (process.env.EVAL) console.log('EVAL', JSON.stringify(await ev(process.env.EVAL)));
  if (shot) { const s = await send('Page.captureScreenshot', { format: 'jpeg', quality: 85 }); fs.writeFileSync(shot, Buffer.from(s.data, 'base64')); }
  if (logs.length) console.log([...new Set(logs)].slice(0, 12).join('\n'));
} catch (e) { console.log('FEHLER', e.message); } finally { chrome.kill(); await wait(500); try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* egal */ } process.exit(0); }
