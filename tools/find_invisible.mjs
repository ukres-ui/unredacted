// Sucht unsichtbare Waende, nicht begehbare Stufen und sichtbare Waende ohne Kollision.
// Teil 1 (hier, ohne Browser, in Sekunden): baut die Rapier-Kollisionskoerper wie Level._boxes() aus den Kartendaten und prueft
//   - Raster alle 0,4 m, Hoehen 0,15 / 0,5 / 1,0 / 1,6, waagerechte Strahlen in 4 Richtungen gegen die Kollision UND gegen die sichtbaren Quader:
//     Treffer an einem Koerper, in dessen Umkreis (15 cm) nichts Sichtbares liegt = "unsichtbare Wand";
//   - Stufentest: ein Rapier-Charakter (Kapsel wie im Spiel, Autostep 0,34) laeuft das Raster ab; jede Stufe bis 25 cm muss gehen;
//   - Quader mit Hoehenunterschied zwischen Nachbarn (Kanten, die nicht zusammenpassen), sichtbare Quader ohne Kollision.
// Teil 2 (mit --browser, braucht Dev-Server): dasselbe im geladenen Spiel gegen Modelle, Kleinkram, Lampen (tools/probe/invisible_browser.js).
// Aufruf: node tools/find_invisible.mjs [hof|ruine|beide] [--browser] [--json datei]
import RAPIER from '@dimforge/rapier3d-compat';
import fs from 'node:fs';

const args = process.argv.slice(2);
const which = args.find((a) => !a.startsWith('--') && a !== args[args.indexOf('--json') + 1]) || 'beide';
const maps = which === 'beide' ? ['hof', 'ruine'] : [which];
const jsonOut = args.includes('--json') ? args[args.indexOf('--json') + 1] : null;
await RAPIER.init();

const G = { WORLD: 1, PLAYER: 2, DYNAMIC: 4, BLOCK: 64 };
const grp = (m, f) => (m << 16) | f;
const report = {};

for (const id of maps) {
  const M = await import(`../src/shared/maps/${id}.js`);
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  const info = new Map();
  for (const b of M.BOX_LIST) {
    if (!b.col) continue;
    const c = [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2];
    const h = [(b.max[0] - b.min[0]) / 2, (b.max[1] - b.min[1]) / 2, (b.max[2] - b.min[2]) / 2];
    const body = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(...c));
    const pass = b.kind === 'fence' || b.kind === 'bound' || b.kind === 'rail';
    const col = world.createCollider(RAPIER.ColliderDesc.cuboid(...h).setCollisionGroups(grp(pass ? G.BLOCK : G.WORLD, pass ? G.PLAYER : 0xffff)).setFriction(0.9), body);
    info.set(col.handle, b);
  }
  world.step();
  const vis = M.BOX_LIST.filter((b) => b.vis && b.mat && b.kind !== 'deco');
  const near = (p, pad) => vis.some((b) => p[0] > b.min[0] - pad && p[0] < b.max[0] + pad && p[1] > b.min[1] - pad && p[1] < b.max[1] + pad && p[2] > b.min[2] - pad && p[2] < b.max[2] + pad);
  const R = { invisible: [], visibleNoCol: [], stepsBlocked: [], sizes: {} };
  const fmt = (b) => `${b.kind}${b.mat ? '/' + b.mat : ''} [${b.min.map((v) => +v.toFixed(2))}]..[${b.max.map((v) => +v.toFixed(2))}]`;

  // 1) waagerechte Strahlen auf dem Raster
  const W = M.MAP_SIZE.w, D = M.MAP_SIZE.d, STEP = 0.4, HEIGHTS = [0.15, 0.5, 1.0, 1.6];
  const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const seen = new Map();
  const filt = grp(0xffff, G.WORLD | G.BLOCK | G.DYNAMIC);
  for (let x = -W / 2 - 1; x <= W / 2 + 1; x += STEP) for (let z = -D / 2 - 1; z <= D / 2 + 1; z += STEP) for (const y of HEIGHTS) for (const [dx, dz] of DIRS) {
    const hit = world.castRayAndGetNormal(new RAPIER.Ray({ x, y, z }, { x: dx, y: 0, z: dz }), 0.6, true, undefined, filt);
    if (!hit || hit.timeOfImpact < 0.002) continue;
    const b = info.get(hit.collider.handle);
    const p = [x + dx * hit.timeOfImpact, y, z + dz * hit.timeOfImpact];
    const key = hit.collider.handle + '|' + dx + dz + '|' + Math.round(p[0] * 2) + Math.round(p[2] * 2) + Math.round(y * 2);
    if (seen.has(key)) continue;
    seen.set(key, 1);
    // sichtbarer Quader am Treffer? (Kollision selbst ist sichtbar, wenn dieser Quader gezeichnet wird)
    if (b.vis && b.mat) continue;
    if (near(p, 0.15)) continue;
    R.invisible.push({ b, p, y, kind: b.kind });
  }
  // zusammenfassen je Quader
  const byBox = new Map();
  for (const h of R.invisible) { const e = byBox.get(h.b) || { b: h.b, n: 0, ys: new Set(), pts: [] }; e.n++; e.ys.add(h.y); if (e.pts.length < 3) e.pts.push(h.p.map((v) => +v.toFixed(1))); byBox.set(h.b, e); }
  R.invisible = [...byBox.values()].map((e) => ({ box: fmt(e.b), kind: e.b.kind, treffer: e.n, hoehen: [...e.ys], beispiele: e.pts }));

  // 2) sichtbar, aber ohne Kollision (nicht deco/bush)
  for (const b of M.BOX_LIST) if (b.vis && b.mat && !b.col && b.kind !== 'deco') R.visibleNoCol.push(fmt(b));
  for (const b of M.BOX_LIST) if (b.kind === 'deco' && b.max[1] - b.min[1] > 0.08) R.visibleNoCol.push('deco hoch: ' + fmt(b));

  // 3) Stufentest mit dem Charakter-Controller wie im Spiel
  const cc = world.createCharacterController(0.02);
  cc.setUp({ x: 0, y: 1, z: 0 }); cc.setMaxSlopeClimbAngle(50 * Math.PI / 180); cc.setMinSlopeSlideAngle(55 * Math.PI / 180);
  cc.enableAutostep(0.34, 0.15, false); cc.enableSnapToGround(0.3);
  const RAD = 0.3, HH = 0.6;               // Kapsel 1,8 m
  const pbody = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased());
  const pcol = world.createCollider(RAPIER.ColliderDesc.capsule(HH, RAD).setCollisionGroups(grp(G.PLAYER, G.WORLD | G.DYNAMIC | G.BLOCK)), pbody);
  const groundAt = (x, z, yTop) => {
    const h = world.castRay(new RAPIER.Ray({ x, y: yTop, z }, { x: 0, y: -1, z: 0 }), yTop + 1, true, undefined, grp(0xffff, G.WORLD));
    return h ? yTop - h.timeOfImpact : null;
  };
  const stepRuns = [];
  // Strecken in x und z, mehrere Ebenen; der Charakter laeuft in 0,1-m-Schritten und meldet, wo er haengen bleibt
  const levels = M.FLOOR2 ? [0.05, M.FLOOR2 + 0.05] : [0.05];
  const stuck = new Map();
  const run = (x0, z0, dx, dz, len, y0) => {
    let pos = { x: x0, y: y0 + HH + RAD + 0.03, z: z0 };
    // freie Startstelle?
    pbody.setTranslation(pos, true); world.step();
    let blockedFor = 0;
    for (let s = 0; s < len / 0.1; s++) {
      const des = { x: dx * 0.1, y: -0.02, z: dz * 0.1 };
      cc.computeColliderMovement(pcol, des, undefined, grp(G.PLAYER, G.WORLD | G.DYNAMIC | G.BLOCK));
      const m = cc.computedMovement();
      const got = m.x * dx + m.z * dz;
      pos = { x: pos.x + m.x, y: pos.y + m.y, z: pos.z + m.z };
      pbody.setTranslation(pos, true); world.step();
      if (got < 0.04) {
        blockedFor++;
        if (blockedFor === 2) {
          // was steht davor? Hoehe der Oberkante 0,4 m voraus
          const feet = pos.y - HH - RAD;
          const ah = groundAt(pos.x + dx * 0.42, pos.z + dz * 0.42, feet + 0.9);
          const rise = ah == null ? null : ah - feet;
          if (rise != null && rise > 0.02 && rise <= 0.34) {
            const k = Math.round(pos.x * 4) / 4 + ',' + Math.round(pos.z * 4) / 4 + ',' + dx + dz + ',' + rise.toFixed(2);
            if (!stuck.has(k)) stuck.set(k, { x: +pos.x.toFixed(2), z: +pos.z.toFixed(2), feetY: +feet.toFixed(2), richtung: [dx, dz], stufe: +rise.toFixed(2) });
          }
        }
      } else blockedFor = 0;
    }
  };
  const step = 0.9;
  for (const y0 of levels) {
    for (let z = -D / 2 + 0.5; z < D / 2; z += step) { run(-W / 2 + 0.6, z, 1, 0, W - 1.2, y0); run(W / 2 - 0.6, z, -1, 0, W - 1.2, y0); }
    for (let x = -W / 2 + 0.5; x < W / 2; x += step) { run(x, -D / 2 + 0.6, 0, 1, D - 1.2, y0); run(x, D / 2 - 0.6, 0, -1, D - 1.2, y0); }
  }
  R.stepsBlocked = [...stuck.values()].sort((a, b) => a.stufe - b.stufe);

  // 4) Kanten, die senkrecht aufeinanderliegen / fast aufeinanderliegen (Doppelkaesten, 1-5 cm Absaetze)
  R.edges = [];
  const solid = M.BOX_LIST.filter((b) => b.col && b.kind !== 'bound' && b.kind !== 'fence');
  for (let i = 0; i < solid.length; i++) for (let j = i + 1; j < solid.length; j++) {
    const a = solid[i], b = solid[j];
    const ox = Math.min(a.max[0], b.max[0]) - Math.max(a.min[0], b.min[0]), oz = Math.min(a.max[2], b.max[2]) - Math.max(a.min[2], b.min[2]);
    if (ox < -0.001 || oz < -0.001 || (ox < 0.2 && oz < 0.2)) continue;     // beruehren sich in der Flaeche nicht
    const tops = [Math.abs(a.max[1] - b.max[1])];
    const d = tops[0];
    // nahezu gleiche Oberkante, aber nicht gleich: Absatz 1..9 cm
    if (d > 0.004 && d < 0.1 && a.max[1] > 0.02 && b.max[1] > 0.02 && a.max[1] - a.min[1] < 3.5 && b.max[1] - b.min[1] < 3.5 && Math.min(a.max[1], b.max[1]) > 0.1 && Math.max(a.max[1], b.max[1]) < 3.5) R.edges.push({ a: fmt(a), b: fmt(b), absatz: +d.toFixed(3) });
  }
  R.edges = R.edges.slice(0, 40);
  report[id] = R;
  console.log(`\n===== ${id} =====`);
  console.log(`unsichtbare Waende (Quader ohne sichtbare Form im Umkreis 15 cm): ${R.invisible.length}`);
  for (const e of R.invisible.slice(0, 60)) console.log('  ', e.treffer, e.box, 'h', e.hoehen.join('/'), 'z.B.', JSON.stringify(e.beispiele[0]));
  console.log(`sichtbar ohne Kollision: ${R.visibleNoCol.length}`); for (const s of R.visibleNoCol.slice(0, 30)) console.log('  ', s);
  console.log(`haengen gebliebene Stufen <= 34 cm: ${R.stepsBlocked.length}`); for (const s of R.stepsBlocked.slice(0, 40)) console.log('  ', JSON.stringify(s));
  console.log(`Absaetze (Oberkanten 0,4..10 cm verschieden): ${R.edges.length}`); for (const s of R.edges.slice(0, 20)) console.log('  ', JSON.stringify(s));
}
if (jsonOut) fs.writeFileSync(jsonOut, JSON.stringify(report, null, 1));

if (args.includes('--browser')) {
  const { runInGame } = await import('./_harness.mjs');
  const script = fs.readFileSync(new URL('./probe/invisible_browser.js', import.meta.url), 'utf8');
  for (const id of maps) {
    const r = await runInGame({ map: id, preset: 'high', script, outDir: 'SourceArt/_tmp/invisible' });
    fs.mkdirSync('SourceArt/_tmp/invisible', { recursive: true });
    fs.writeFileSync(`SourceArt/_tmp/invisible/${id}_browser.json`, JSON.stringify(r, null, 1));
    console.log(`\n===== ${id} (Browser) =====`);
    if (r && r.summary) for (const l of r.summary) console.log(l);
  }
}
process.exit(0);
