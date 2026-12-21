// Macht von jedem Requisiten-Modell eine stark vereinfachte Fassung "<name>_lod.glb" fuer Grafikstufe niedrig (Detail 0, Turbo).
// Ziel: wenige hundert Dreiecke je Stueck, Texturen auf 256/512 px. Das Original bleibt unveraendert.
// Nacheinander (nicht parallel), laeuft einige Minuten. Aufruf: node tools/make_lods.mjs [--force] [name ...]
import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { glbInfo } from './glb_stats.mjs';

const DIR = 'public/assets/models';
const CLI = 'node_modules/@gltf-transform/cli/bin/cli.js';
const force = process.argv.includes('--force');
const only = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'unr-lod-'));
const run = (...a) => spawnSync(process.execPath, [CLI, ...a], { encoding: 'utf8' });

const target = (name, info) => {
  if (/shrub/.test(name)) return 1200;
  if (/tree/.test(name)) return 3000;
  if (/plant/.test(name)) return 700;
  if (/chainlink_fence/.test(name)) return 700;
  if (/street_lamp/.test(name)) return 2500;
  if (/flood_lights/.test(name)) return 1500;
  if (name === 'container') return 1500;
  if (name === 'concrete_pipe' || name === 'pallet_box') return 800;
  if (name === 'sandbags') return 500;
  if (name === 'jersey_barrier') return 400;
  const m = Math.max(...info.size);
  if (m < 0.3) return 160;
  if (m < 0.6) return 420;
  if (m < 1.0) return 800;
  if (m < 1.6) return 1300;
  return 2000;
};

let list = fs.readdirSync(DIR).filter((f) => f.endsWith('.glb') && !f.endsWith('_lod.glb')).map((f) => f.slice(0, -4))
  .filter((n) => /^(ph_|sk_)/.test(n) || ['container', 'concrete_pipe', 'jersey_barrier', 'sandbags', 'pallet_box'].includes(n));
if (only.length) list = list.filter((n) => only.includes(n));
let done = 0, skipped = 0, fail = 0, before = 0, after = 0;
for (const n of list) {
  const out = path.join(DIR, n + '_lod.glb');
  if (!force && fs.existsSync(out)) { skipped++; continue; }
  const src = path.join(DIR, n + '.glb');
  let info;
  try { info = glbInfo(src); } catch (e) { console.log('FEHLER lesen', n); fail++; continue; }
  const t = target(n, info);
  const ratio = Math.min(1, t / Math.max(1, info.tris));
  const a = path.join(tmp, n + '_a.glb'), b = path.join(tmp, n + '_b.glb');
  const small = Math.max(...info.size) < 0.6;
  let r = ratio < 1 ? run('simplify', src, a, '--ratio', ratio.toFixed(4), '--error', small ? '0.12' : '0.04') : null;
  const input = r && fs.existsSync(a) ? a : src;
  const px = small ? '256' : '512';
  r = run('resize', input, b, '--width', px, '--height', px);
  const res = fs.existsSync(b) ? b : input;
  fs.copyFileSync(res, out);
  const ni = glbInfo(out);
  before += info.tris; after += ni.tris; done++;
  console.log(n.padEnd(40), String(info.tris).padStart(6), '->', String(ni.tris).padStart(5), (info.bytes / 1024 | 0) + 'k ->' + (ni.bytes / 1024 | 0) + 'k');
  for (const f of [a, b]) try { fs.unlinkSync(f); } catch { /* egal */ }
}
try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* egal */ }
console.log(`FERTIG: ${done} neu, ${skipped} schon da, ${fail} Fehler, Dreiecke ${before} -> ${after}`);
