// Prueft, wie gut jedes Requisiten-Modell (PROP_LIST) in seinen Kollisionsquader passt (Level.fitInto: Hoehe exakt, Grundflaeche 0,8..1,25 x verzerrt).
// Ist das Modell schmaler als der Quader, entsteht eine unsichtbare Wand; ist es breiter, steckt man im Modell. Aufruf: node tools/fit_check.mjs [hof|ruine]
import { glbInfo } from './glb_stats.mjs';
const PROP_MODEL = { desk: 'ph_metal_office_desk', cabinet: 'ph_drawer_cabinet', crate: 'ph_wooden_crate_01', shelf: 'ph_steel_frame_shelves_01', bed: 'ph_old_bed_frame', car: 'ph_covered_car', container: 'container', log: 'ph_dead_tree_trunk', trash: 'ph_trashbag', bin: 'ph_metal_trash_can', picnic: 'ph_wooden_picnic_table', stove: 'ph_barrel_stove', tool: 'ph_tool_cart', bench: 'ph_metal_office_desk', toolchest: 'ph_metal_tool_chest', welder: 'ph_portable_welding_cart', tyres: 'ph_old_tyre', hydrant: 'ph_fire_hydrant', utility: 'ph_utility_box_01' };
const ids = process.argv[2] ? [process.argv[2]] : ['hof', 'ruine'];
for (const id of ids) {
  const M = await import(`../src/shared/maps/${id}.js`);
  console.log('=====', id);
  for (const p of M.PROP_LIST) {
    if (!p.id || !PROP_MODEL[p.id] || p.id === 'boiler') continue;
    const b = p.box, w = b.max[0] - b.min[0], h = b.max[1] - b.min[1], d = b.max[2] - b.min[2];
    const I = glbInfo(`public/assets/models/${PROP_MODEL[p.id]}.glb`);
    const rot = w < d;
    const sz = rot ? [I.size[2], I.size[1], I.size[0]] : I.size;
    const s = h / sz[1];
    const sx = Math.min(Math.max(w / sz[0], s * 0.8), s * 1.25), sc = Math.min(Math.max(d / sz[2], s * 0.8), s * 1.25);
    const fw = sz[0] * sx, fd = sz[2] * sc;
    const dw = w - fw, dd = d - fd;
    const flag = Math.abs(dw) > 0.12 || Math.abs(dd) > 0.12 ? '  <<<' : '';
    console.log(p.id.padEnd(10), `Box ${w.toFixed(2)}x${h.toFixed(2)}x${d.toFixed(2)}`, `Modell ${fw.toFixed(2)}x${h.toFixed(2)}x${fd.toFixed(2)}`, `Luft x ${dw.toFixed(2)} z ${dd.toFixed(2)}`, `@[${b.min[0].toFixed(1)},${b.min[2].toFixed(1)}]`, flag);
  }
}
