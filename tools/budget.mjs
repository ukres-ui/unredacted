// Schaetzt Zeichenaufrufe und Dreiecke einer Karte OHNE Spielstart, nur aus Kartendaten + GLB-Dateien.
// Aufruf: node tools/budget.mjs [hof|ruine] [detail 0|1|2]
// Annahmen: Kleinkram/Einrichtung wie Details.clutter (Erwartungswert, 60 % der Versuche gelingen), Requisiten laut Karte,
// "lod" = Detail 0 laedt <name>_lod.glb. Ohne Zusammenfassen = 1 Aufruf je Primitiv, mit Zusammenfassen (Detail <= 1) = je Material und 12-m-Zelle.
import fs from 'node:fs';
import { glbInfo } from './glb_stats.mjs';
import { CATALOG } from '../src/world/Details.js';

const id = process.argv[2] || 'hof', detail = +(process.argv[3] ?? 0);
const M = await import(`../src/shared/maps/${id}.js`);
const DIR = 'public/assets/models/';
const cache = new Map();
const info = (n) => {
  const useLod = detail <= 0 && fs.existsSync(DIR + n + '_lod.glb');
  const k = n + (useLod ? '#lod' : '');
  if (!cache.has(k)) { try { cache.set(k, glbInfo(DIR + n + (useLod ? '_lod' : '') + '.glb')); } catch { cache.set(k, { tris: 0, prims: 0, mats: 0 }); } }
  return cache.get(k);
};
const PROP_MODEL = { desk: 'ph_metal_office_desk', cabinet: 'ph_drawer_cabinet', crate: 'ph_wooden_crate_01', shelf: 'ph_steel_frame_shelves_01', bed: 'ph_old_bed_frame', car: 'ph_covered_car', container: 'container', log: 'ph_dead_tree_trunk', trash: 'ph_trashbag', bin: 'ph_metal_trash_can', picnic: 'ph_wooden_picnic_table', stove: 'ph_barrel_stove', tool: 'ph_tool_cart', bench: 'ph_metal_office_desk', toolchest: 'ph_metal_tool_chest', welder: 'ph_portable_welding_cart', tyres: 'ph_old_tyre', hydrant: 'ph_fire_hydrant', utility: 'ph_utility_box_01' };
const rows = [];
const add = (what, name, n) => { const i = info(name); rows.push({ what, name, n, tris: i.tris * n, prims: i.prims * n }); };
for (const p of M.PROP_LIST) if (p.id && PROP_MODEL[p.id]) add('prop', PROP_MODEL[p.id], 1);
M.BUSH_LIST.forEach((b, i) => add('busch', ['ph_shrub_01', 'ph_shrub_02', 'ph_shrub_04'][i % 3], 1));
if (M.TREE_LIST.length) add('baum', 'ph_tree_small_02', M.TREE_LIST.length);
if (M.ENV.backdrop) for (let i = 0; i < 46; i++) add('kulisse', ['ph_shrub_01', 'ph_shrub_02', 'ph_shrub_04'][i % 3], 1);
for (const d of M.DECOR || []) add('decor', d[0], 1);
for (const l of M.LIGHTS) { if (l.type === 'lamp') add('lampe', 'ph_street_lamp_01', 1); else if (l.type === 'bulb') add('birne', l.p[1] > 4 ? 'ph_hanging_industrial_lamp' : 'ph_caged_hanging_light', 1); }
const dens = detail >= 2 ? 1 : detail === 1 ? 0.65 : 0.5;
for (const r of M.ROOMS || []) {
  const items = CATALOG[r[5]]; if (!items) continue;
  const area = (r[2] - r[0]) * (r[3] - r[1]);
  const outdoor = r[5] === 'hof' || r[5] === 'gasse';
  const scale = outdoor ? 1 : Math.min(2.2, Math.max(0.7, area / 30));
  for (const [name, size, , where, mn, mx] of items) {
    if (detail < 1 && size < 0.8) continue;
    const exp = (mn + (mx - mn + 0.999) / 2) * (where === 'hang' || where === 'wall' ? 1 : scale) * dens * 0.6;
    if (exp > 0) add('einricht', name, exp);
  }
}
const sum = (f) => rows.filter(f).reduce((a, r) => ({ tris: a.tris + r.tris, prims: a.prims + r.prims, n: a.n + r.n }), { tris: 0, prims: 0, n: 0 });
console.log(`Karte ${id}, Detail ${detail}${detail <= 0 ? ' (LOD)' : ''}`);
for (const k of ['prop', 'busch', 'baum', 'kulisse', 'decor', 'lampe', 'birne', 'einricht']) { const s = sum((r) => r.what === k); console.log(k.padEnd(9), 'Stueck', s.n.toFixed(0).padStart(4), 'Dreiecke', s.tris.toFixed(0).padStart(8), 'Aufrufe(einzeln)', s.prims.toFixed(0).padStart(5)); }
const all = sum(() => true);
console.log('SUMME Modelle'.padEnd(9), 'Stueck', all.n.toFixed(0).padStart(4), 'Dreiecke', all.tris.toFixed(0).padStart(8), 'Aufrufe(einzeln)', all.prims.toFixed(0).padStart(5));
const top = [...rows].sort((a, b) => b.tris - a.tris).slice(0, 12);
console.log('groesste:'); for (const r of top) console.log('  ', r.what.padEnd(8), r.name.padEnd(34), 'x' + r.n.toFixed(1), Math.round(r.tris), 'Dreiecke');
// feste Quader: Dreiecke 12 je Quader mit Material
const boxes = M.BOX_LIST.filter((b) => b.vis && b.mat);
console.log(`Quader: ${boxes.length} sichtbar = ${boxes.length * 12} Dreiecke; Materialien ${new Set(boxes.map((b) => b.mat)).size}`);
process.exit(0);
