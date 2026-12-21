// Prueft OHNE Browser, ob etwas schwebt, versinkt oder ueber der Auflage ueberhaengt.
//   node tools/check_float.mjs [hof|ruine|bahnhof|alle] [--alles] [--details]
// Geprueft werden:
//   PROPS    Requisiten mit Modell (PROP_LIST), Modellmasse stehen in den GLB-Dateien (public/assets/models)
//   QUADER   alle Einrichtungs-Quader (prop/wood/ghost/ghostwood) ueber dem Boden (Kisten, Tische, Palettenstapel ...)
//   DECOR    Kleinkram aus den Kartendaten (Position + Groesse -> echte Grundflaeche aus der GLB, gedreht wie im Spiel)
//   LIFE     Flaschen, Glaeser, Dosen, Kuerbisse, Radio, Feuerloescher, Faesser, Eier (Grundflaeche je Art)
//   --details  zusaetzlich Details.clutter in Node nachspielen (Moebel/Kleinkram der Raeume, Rapier + GLB-Masse) und dieselben Pruefungen
// Regeln: Abstand zur Auflage > 3 cm = SCHWEBT, Versinken > 5 cm = VERSINKT, Ueberhang > 40 % der Grundflaeche = UEBERHANG.
// Auflage = Oberkante eines Quaders der Karte (BOX_LIST) unter dem Teil. Wandmontage (Wand direkt daneben) zaehlt nicht als schwebend.
// Rueckgabe: Prozess-Exitcode 1, wenn etwas gemeldet wird (ohne --alles nur Zusammenfassung + Liste).
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { pathToFileURL } from 'node:url';
import { glbInfo } from './glb_stats.mjs';
const { LOD_MID, LOD_HIGH } = await import(pathToFileURL(path.resolve('src/world/lodList.js')).href);

const ARGS = process.argv.slice(2);
const want = ARGS.find((a) => !a.startsWith('--')) || 'alle';
const SRC = process.env.SRC ? path.resolve(process.env.SRC) : path.resolve('src');     // SRC=<Ordner mit shared/ und world/> prueft eine Kopie (Vorher-Stand)
const IDS = want === 'alle' ? ['hof', 'ruine', 'bahnhof'] : [want];
const MODELS = 'public/assets/models';
const { PROP_MODEL } = await import(pathToFileURL(path.join(SRC, 'shared/maps/props.js')).href).catch(() => import(pathToFileURL(path.resolve('src/shared/maps/props.js')).href));
// Grundflaeche der Zerschiessbaren (Halbmasse x, z) und Hoehe
const LIFE_FOOT = { bottle: [0.036, 0.036], bottle2: [0.036, 0.036], glass: [0.034, 0.034], can: [0.033, 0.033], pumpkin: [0.17, 0.17], melon: [0.15, 0.19], golden: [0.14, 0.14],
  duck: [0.05, 0.06], jar: [0.04, 0.04], bucket: [0.12, 0.12], mug: [0.04, 0.04], vase: [0.07, 0.07], wine: [0.04, 0.04], bottle3: [0.04, 0.04] };

const glbCache = new Map();
const info = (name) => {
  if (glbCache.has(name)) return glbCache.get(name);
  let v = null;
  try { v = glbInfo(path.join(MODELS, name + '.glb')); } catch { v = null; }
  glbCache.set(name, v);
  return v;
};

const fmt = (n) => (n >= 0 ? '+' : '') + n.toFixed(2);

// ------------------------------------------------------------------ Kernpruefung
// rect: { cx, cz, hx, hz, rot }  Grundflaeche (Mitte, Halbmasse, Drehung um y), y0 = Unterkante
function makeChecker(M, extra = []) {
  const SUP = M.BOX_LIST.filter((b) => !['bound', 'bush', 'fence'].includes(b.kind) && b.max[1] - b.min[1] > 0.001).concat(extra);
  const wallish = SUP.filter((b) => b.kind === 'wall' && b.max[1] - b.min[1] > 1.0);
  const covers = (b, x, z, m = 0) => x >= b.min[0] + m && x <= b.max[0] - m && z >= b.min[2] + m && z <= b.max[2] - m;
  // Stichproben ueber die Grundflaeche: etwa alle 30 cm, mindestens 3 je Richtung
  const samples = (r) => {
    const out = [], c = Math.cos(r.rot || 0), s = Math.sin(r.rot || 0);
    const kx = Math.min(16, Math.max(3, Math.ceil(2 * r.hx / 0.3) + 1)), kz = Math.min(16, Math.max(3, Math.ceil(2 * r.hz / 0.3) + 1));
    for (let i = 0; i < kx; i++) for (let j = 0; j < kz; j++) {
      const u = ((i / (kx - 1)) * 2 - 1) * r.hx * 0.92, v = ((j / (kz - 1)) * 2 - 1) * r.hz * 0.92;
      out.push([r.cx + u * c + v * s, r.cz - u * s + v * c]);
    }
    return out;
  };
  return function check(r, y0, self = null, opts = {}) {
    const pts = samples(r);
    let ok = 0, air = 0, bestGap = Infinity, sink = 0, sinkBox = null, wallHit = 0, wallBox = null;
    for (const [x, z] of pts) {
      let top = -Infinity, sunk = 0, sb = null;
      for (const b of SUP) {
        if (b === self || !covers(b, x, z, b.max[1] - y0 > 0.2 ? 0.04 : 0.01)) continue;   // hohe Quader: erst ab 4 cm seitlichem Eindringen
        if (b.min[1] > y0 + 0.02) continue;                         // liegt darueber
        if (b.max[1] <= y0 + 0.05) { if (b.max[1] > top) top = b.max[1]; }
        else if (b.min[1] < y0 - 0.001) {
          if (b.max[1] - y0 > 1.0) { wallHit++; if (!wallBox) wallBox = b; }        // hohe Quader = Wand: Teil steckt seitlich darin
          else if (b.max[1] - y0 > sunk) { sunk = b.max[1] - y0; sb = b; }
        }
      }
      if (sunk > sink) { sink = sunk; sinkBox = sb; }
      if (top === -Infinity && sunk > 0) { ok++; bestGap = Math.min(bestGap, 0); continue; }   // steckt in einem Quader: gilt als aufliegend
      const gap = top === -Infinity ? y0 + 1 : y0 - top;
      bestGap = Math.min(bestGap, gap);
      if (gap <= 0.03) ok++; else air++;
    }
    const total = pts.length, over = air / total;
    const res = { gap: bestGap, sink, sinkBox, over, flags: [], wallFrac: wallHit / total, wallBox };
    // Wandmontage: Wand direkt neben der Grundflaeche, die Hoehe y0..y0+0.3 deckt
    let wall = false;
    if (bestGap > 0.03) {
      const m = 0.18, rad = Math.max(r.hx, r.hz) * 1.15;
      wall = wallish.some((b) => r.cx > b.min[0] - rad - m && r.cx < b.max[0] + rad + m && r.cz > b.min[2] - rad - m && r.cz < b.max[2] + rad + m && b.min[1] <= y0 + 0.1 && b.max[1] >= y0 + 0.3 && b !== self);
    }
    // angebaut: ein Quader, der seitlich an einem anderen haengt (Sturz ueber einer Tuer, Wandstueck) schwebt nicht
    let attached = false;
    if (bestGap > 0.03 && self && opts.attach) {
      const m = 0.03, h0 = self.min[1], h1 = self.max[1];
      attached = SUP.some((b) => b !== self && b.min[0] <= self.max[0] + m && b.max[0] >= self.min[0] - m && b.min[2] <= self.max[2] + m && b.max[2] >= self.min[2] - m
        && Math.min(b.max[1], h1) - Math.max(b.min[1], h0) > 0.5 * (h1 - h0) && b.min[1] < y0 + 0.02);
    }
    res.wall = wall || attached;
    if (bestGap > 0.03 && !wall && !attached && !opts.hang) res.flags.push('SCHWEBT');
    if (sink > 0.05 && !opts.noSink) res.flags.push('VERSINKT');
    if (over > 0.4 && bestGap <= 0.03 && !opts.noOver) res.flags.push('UEBERHANG');
    if (res.wallFrac > 0.25 && !opts.noWall) res.flags.push('IN_WAND');
    return res;
  };
}

// ------------------------------------------------------------------ Eintraege einer Karte einsammeln
function collect(M) {
  const px = (x) => (x - M.W(0)).toFixed(1), py = (z) => (M.Z(0) - z).toFixed(1);
  const loc = (x, z) => `${px(x)}/${py(z)}`;
  const items = [];
  // PROPS
  const propBoxes = new Set();
  for (const p of M.PROP_LIST) {
    propBoxes.add(p.box);
    const b = p.box;
    if (!p.id) continue;
    const w = b.max[0] - b.min[0], d = b.max[2] - b.min[2];
    items.push({ group: 'PROP', name: p.id + (PROP_MODEL[p.id] ? '' : '?'), where: loc((b.min[0] + b.max[0]) / 2, (b.min[2] + b.max[2]) / 2), y0: b.min[1], rect: { cx: (b.min[0] + b.max[0]) / 2, cz: (b.min[2] + b.max[2]) / 2, hx: w / 2, hz: d / 2 }, self: b, h: b.max[1] - b.min[1] });
  }
  // QUADER (Einrichtung ohne Modell, plus Stapel)
  for (const b of M.BOX_LIST) {
    if (propBoxes.has(b) && items.some((i) => i.self === b)) continue;
    if (!['prop', 'wood', 'ghost', 'ghostwood'].includes(b.kind) || b.min[1] < 0.04) continue;
    const w = b.max[0] - b.min[0], d = b.max[2] - b.min[2], h = b.max[1] - b.min[1];
    items.push({ group: 'QUADER', name: `${b.kind}/${b.mat || '-'}`, where: loc((b.min[0] + b.max[0]) / 2, (b.min[2] + b.max[2]) / 2), y0: b.min[1], rect: { cx: (b.min[0] + b.max[0]) / 2, cz: (b.min[2] + b.max[2]) / 2, hx: w / 2, hz: d / 2 }, self: b, h, dach: h < 0.16 || w * d > 6 });
  }
  // DECOR
  (M.DECOR || []).forEach(([n, ppx, ppy, y, size, axis, dyn, rot, tilt], i) => {
    const g = info(n);
    if (!g) { items.push({ group: 'DECOR', name: n + ' (GLB fehlt)', where: `${ppx}/${ppy}`, y0: y, rect: { cx: M.W(ppx), cz: M.Z(ppy), hx: size / 2, hz: size / 2 }, self: null, h: size }); return; }
    const s = size / (axis === 'y' ? g.size[1] : Math.max(g.size[0], g.size[2]));
    const sz = tilt ? [g.size[0], g.size[2], g.size[1]] : g.size;            // umgekippt (um die eigene x-Achse): Hoehe und Tiefe tauschen
    items.push({ group: 'DECOR', hang: /wall_lamp|sconce|picture|clock|alarm|fire_alarm|garden_hose|security_camera|power_box/.test(n), name: n + (tilt ? ' (kipp)' : ''), where: `${ppx}/${ppy}`, y0: y, rect: { cx: M.W(ppx), cz: M.Z(ppy), hx: sz[0] * s / 2, hz: sz[2] * s / 2, rot: rot ?? i * 1.3 }, self: null, h: sz[1] * s });
  });
  // LIFE
  const L = M.LIFE || {};
  for (const it of [...(L.items || []), ...(L.eggs || [])]) {
    const f = LIFE_FOOT[it[0]] || [0.05, 0.05];
    items.push({ group: 'LIFE', name: it[0], where: loc(it[1], it[3]), y0: it[2], rect: { cx: it[1], cz: it[3], hx: f[0], hz: f[1] }, self: null, h: 0.2 });
  }
  if (L.radio) items.push({ group: 'LIFE', name: 'radio', where: loc(L.radio.p[0], L.radio.p[2]), y0: L.radio.p[1], rect: { cx: L.radio.p[0], cz: L.radio.p[2], hx: 0.23, hz: 0.1, rot: L.radio.yaw || 0 }, self: null, h: 0.25 });
  if (L.tv) items.push({ group: 'LIFE', name: 'tv', where: loc(L.tv.p[0], L.tv.p[2]), y0: L.tv.p[1], rect: { cx: L.tv.p[0], cz: L.tv.p[2], hx: 0.36, hz: 0.3, rot: L.tv.yaw || 0 }, self: null, h: 0.95 });
  for (const e of L.extinguishers || []) items.push({ group: 'LIFE', name: 'feuerloescher', where: loc(e[0], e[1]), y0: e[2] || 0, rect: { cx: e[0], cz: e[1], hx: 0.1, hz: 0.1 }, self: null, h: 0.5 });
  for (const e of L.barrels || []) items.push({ group: 'LIFE', name: 'fass', where: loc(e[0], e[1]), y0: e[2] || 0, rect: { cx: e[0], cz: e[1], hx: 0.3, hz: 0.3 }, self: null, h: 0.9 });
  return items;
}


// Kleinkram aus DECOR als Auflage fuer Dinge, die darauf stehen (Nachttisch, Tisch, Kiste ...): Umriss der gedrehten Grundflaeche als Quader
function decorSupports(M) {
  const out = [];
  (M.DECOR || []).forEach(([n, ppx, ppy, y, size, axis, dyn, rot, tilt], i) => {
    const g = info(n);
    if (!g) return;
    const s = size / (axis === 'y' ? g.size[1] : Math.max(g.size[0], g.size[2]));
    const sz = tilt ? [g.size[0], g.size[2], g.size[1]] : g.size;
    const hx = sz[0] * s / 2, hz = sz[2] * s / 2, a = rot ?? i * 1.3;
    const ex = Math.abs(Math.cos(a)) * hx + Math.abs(Math.sin(a)) * hz, ez = Math.abs(Math.sin(a)) * hx + Math.abs(Math.cos(a)) * hz;
    const cx = M.W(ppx), cz = M.Z(ppy);
    out.push({ min: [cx - ex * 0.8, y, cz - ez * 0.8], max: [cx + ex * 0.8, y + sz[1] * s, cz + ez * 0.8], kind: 'decor', mat: n, col: false });
  });
  return out;
}

// Wege frei? Hindernisse (Quader der Karte und Kleinkram mit Kollision) zu nah an Wegpunkten, Wegmarken der Treppen (LINKS) und Startpunkten
function pathReport(M) {
  const blockers = M.BOX_LIST.filter((b) => b.col && !['bound', 'bush', 'deco'].includes(b.kind) && b.vis !== undefined && !(b.kind === 'floor' && b.max[1] < 0.2));
  const decor = [];
  (M.DECOR || []).forEach(([n, ppx, ppy, y, size, axis, dyn, rot, tilt], i) => {
    if (dyn || size < 0.5) return;                          // ohne Kollision
    const g = info(n); if (!g) return;
    const s = size / (axis === 'y' ? g.size[1] : Math.max(g.size[0], g.size[2])), a = rot ?? i * 1.3;
    const hx = g.size[0] * s / 2, hz = g.size[2] * s / 2;
    const ex = Math.abs(Math.cos(a)) * hx + Math.abs(Math.sin(a)) * hz, ez = Math.abs(Math.sin(a)) * hx + Math.abs(Math.cos(a)) * hz;
    decor.push({ min: [M.W(ppx) - ex, y, M.Z(ppy) - ez], max: [M.W(ppx) + ex, y + g.size[1] * s, M.Z(ppy) + ez], kind: 'decor', mat: n });
  });
  const pts = [];
  for (const w of M.WAYPOINTS) pts.push({ x: M.W(w[0]), z: M.Z(w[1]), y: w[2] || 0, what: 'Wegpunkt' });
  for (const l of M.LINKS || []) for (const q of l.path) pts.push({ x: M.W(q[0]), z: M.Z(q[1]), y: q[2] || 0, what: 'Treppenweg', stair: true });
  for (const k of ['A', 'B', 'FREE']) for (const sp of M.SPAWNS[k]) pts.push({ x: sp.p[0], z: sp.p[2], y: sp.p[1], what: 'Start ' + k });
  const out = [];
  for (const pt of pts) {
    for (const b of blockers.concat(decor)) {
      if (b.max[1] < pt.y + 0.38 || b.min[1] > pt.y + 1.75) continue;
      if (pt.stair && (b.kind === 'floor' || b.kind === 'rail')) continue;
      const dx = Math.max(b.min[0] - pt.x, 0, pt.x - b.max[0]), dz = Math.max(b.min[2] - pt.z, 0, pt.z - b.max[2]);
      const r = pt.what.startsWith('Start') ? 0.5 : 0.42;
      if (Math.hypot(dx, dz) < r) { out.push({ pt, b, d: Math.hypot(dx, dz) }); break; }
    }
  }
  return out;
}

// ------------------------------------------------------------------ Details.clutter in Node nachspielen
async function simulateDetails(M, mapId) {
  const R = process.cwd().replace(/\\/g, '/'), SRC_ = SRC.replace(/\\/g, '/');
  const out = path.join(os.tmpdir(), 'unr-float-details.mjs'), entry = path.join(os.tmpdir(), 'unr-float-entry.js');
  const { build } = await import('esbuild');
  fs.writeFileSync(entry, `export { Details, CATALOG } from '${SRC_}/world/Details.js';
export { Physics, G } from '${SRC_}/core/Physics.js';
export * as THREE from 'three';`);
  await build({ entryPoints: [entry], bundle: true, format: 'esm', platform: 'node', outfile: out, loader: { '.json': 'json' }, logLevel: 'error', nodePaths: [path.resolve('node_modules')] });
  const { Details, Physics, THREE } = await import(pathToFileURL(out).href + '?' + Date.now());
  const physics = new Physics(); await physics.init();
  for (const b of M.BOX_LIST) {
    if (!b.col) continue;
    const col = physics.addStaticBox(new THREE.Vector3((b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2), new THREE.Vector3((b.max[0] - b.min[0]) / 2, (b.max[1] - b.min[1]) / 2, (b.max[2] - b.min[2]) / 2), null, {});
    const ci = physics.colliderInfo.get(col.handle); if (ci) ci.src = 'box';
  }
  const placed = [];
  const scene = new THREE.Scene();
  const settings = { get: (k) => (k === 'detail' ? 2 : undefined) };
  const level = {
    M, physics, scene, game: { settings },
    place(g, { pos, rotY = 0, fit }) {
      const gi = info(g.name);
      const size = gi ? gi.size : [0.3, 0.3, 0.3];
      let s = 1;
      if (fit) { const cur = fit.axis === 'y' ? size[1] : Math.max(size[0], size[2]); if (cur > 1e-4) s = fit.size / cur; }
      const root = new THREE.Group();
      const m = new THREE.Mesh(new THREE.BoxGeometry(size[0] * s, size[1] * s, size[2] * s));
      m.position.y = size[1] * s / 2;
      root.add(m);
      root.position.set(pos[0], pos[1], pos[2]); root.rotation.y = rotY;
      scene.add(root); root.updateMatrixWorld(true);
      root.userData = { model: g.name, size: [size[0] * s, size[1] * s, size[2] * s] };
      return root;
    },
  };
  // DECOR wie Level._props: feste Kleinkram-Modelle belegen Flaeche (Details stellt nichts hinein)
  level.decorBB = [];
  (M.DECOR || []).forEach(([n, ppx, ppy, y, size, axis, dyn, rot, tilt], i) => {
    if (size < 0.3 || !info(n)) return;
    const r = level.place({ name: n }, { pos: [M.W(ppx), y, M.Z(ppy)], rotY: rot ?? i * 1.3, fit: { axis, size } });
    const root = r;
    if (tilt) { const g = info(n); const s = size / (axis === 'y' ? g.size[1] : Math.max(g.size[0], g.size[2])); root.clear(); const m = new THREE.Mesh(new THREE.BoxGeometry(g.size[0] * s, g.size[2] * s, g.size[1] * s)); m.position.y = g.size[2] * s / 2; root.add(m); root.updateMatrixWorld(true); }
    const b = new THREE.Box3().setFromObject(root);
    level.decorBB.push([b.min.x, b.min.z, b.max.x, b.max.z, b.min.y, b.max.y]);
    scene.remove(root);
  });
  const kit = new Proxy({}, { get: (_, n) => (typeof n === 'string' ? { name: n } : undefined) });
  const d = new Details(level);
  d.clutter(kit);
  for (const r of d.roots) {
    r.updateMatrixWorld(true);
    const bb = new THREE.Box3().setFromObject(r), sz = bb.getSize(new THREE.Vector3()), c = bb.getCenter(new THREE.Vector3());
    placed.push({ model: r.userData.model, y0: bb.min.y, cx: c.x, cz: c.z, hx: sz.x / 2, hz: sz.z / 2, h: sz.y });
  }
  return placed;
}


// ASCII-Karte (je Zeichen 2 m): Zahl = Teile im Umkreis von 2 m (0-9, + ab 10), # = Wand/Gebaeude-Quader, . = leer. Zeigt Leere.
function printDensity(M, items) {
  const C = 2, w = Math.ceil(M.MAP_SIZE.w / C), d = Math.ceil(M.MAP_SIZE.d / C);
  const solid = M.BOX_LIST.filter((b) => b.col && b.kind === 'wall' && b.max[1] - b.min[1] > 1.5);
  const at = (cx, cz) => items.filter((it) => Math.hypot(it.rect.cx - cx, it.rect.cz - cz) < 2.2 && it.y0 < 6).length;
  console.log('  Dichte-Karte (Norden oben, 1 Zeichen = 2 m, Zahl = Teile im Umkreis 2,2 m, # = Wand):');
  for (let j = d - 1; j >= 0; j--) {
    let line = '';
    for (let i = 0; i < w; i++) {
      const px = i * C + C / 2, py = j * C + C / 2, x = M.W(px), z = M.Z(py);
      const wall = solid.some((b) => x > b.min[0] && x < b.max[0] && z > b.min[2] && z < b.max[2]);
      const n = at(x, z);
      line += wall ? '#' : n === 0 ? '.' : n > 9 ? '+' : String(n);
    }
    console.log('  ' + String(j * C).padStart(2) + ' ' + line);
  }
}


// Grobe Dreiecks-Schaetzung der festen Welt-Einrichtung einer Karte (Quader + Requisiten + Kleinkram + Zerschiessbares), je Grafikstufe.
// niedrig: alle Modelle als _lod; mittel: nur Modelle aus LOD_MID als _lod; hoch: nur LOD_HIGH. Echte Zahlen: tools/bench_weak_pc.mjs mit EVAL.
function costOf(M, details) {
  const tri = (n, preset) => {
    const g = info(n), l = info(n + '_lod');
    const useLod = preset === 'low' || (preset === 'medium' && LOD_MID.has(n)) || (preset === 'high' && LOD_HIGH.has(n));
    return (useLod && l ? l.tris : g ? g.tris : 0);
  };
  const out = {}, models = new Set();
  const boxes = M.BOX_LIST.filter((b) => b.vis && !['bush', 'bound', 'fence', 'ghost', 'ghostwood'].includes(b.kind)).length * 12;
  for (const preset of ['low', 'medium', 'high']) {
    let t = boxes;
    for (const p of M.PROP_LIST) if (p.id && PROP_MODEL[p.id]) { t += tri(PROP_MODEL[p.id], preset); models.add(PROP_MODEL[p.id]); }
    for (const d of M.DECOR || []) { t += tri(d[0], preset); models.add(d[0]); }
    for (const d of details || []) t += tri(d.model, preset);
    const L = M.LIFE || {};
    t += ((L.items || []).length + (L.eggs || []).length) * 150;
    out[preset] = Math.round(t);
  }
  out.models = models.size;
  return out;
}

// ------------------------------------------------------------------ Hauptteil
let totalFlags = 0;
const summary = [];
for (const id of IDS) {
  const M = await import(pathToFileURL(path.join(SRC, 'shared/maps', id + '.js')).href + '?' + Date.now());
  const check = makeChecker(M, decorSupports(M));
  const items = collect(M);
  if (ARGS.includes('--details')) {
    try {
      const placed = await simulateDetails(M, id);
      for (const p of placed) items.push({ group: 'DETAILS', name: p.model, where: `${(p.cx - M.W(0)).toFixed(1)}/${(M.Z(0) - p.cz).toFixed(1)}`, y0: p.y0, rect: { cx: p.cx, cz: p.cz, hx: p.hx, hz: p.hz }, self: null, h: p.h, hang: /picture|clock|alarm|lamp|light|power_box|medical|garden_hose|fire_alarm|socket/.test(p.model), noOver: false });
    } catch (e) { console.log('Details-Nachspielen fehlgeschlagen:', e.message); }
  }
  const rows = [], byGroup = {};
  for (const it of items) {
    const r = check(it.rect, it.y0, it.self, { hang: it.hang, noOver: it.dach, noWall: it.hang, attach: it.group === 'QUADER' });
    byGroup[it.group] = byGroup[it.group] || { n: 0, bad: 0 };
    byGroup[it.group].n++;
    if (r.flags.length) {
      byGroup[it.group].bad++;
      rows.push({ it, r });
    } else if (ARGS.includes('--alles')) console.log(`  ok      ${it.group.padEnd(7)} ${String(it.name).padEnd(26)} @ ${it.where.padEnd(11)} y=${it.y0.toFixed(2)} Abstand ${(r.gap * 100).toFixed(0)} cm${r.wall ? ' (Wand)' : ''} Ueberhang ${(r.over * 100).toFixed(0)} %`);
  }
  console.log(`===== ${id}: ${items.length} Teile geprueft, ${rows.length} gemeldet  [${Object.entries(byGroup).map(([k, v]) => `${k} ${v.bad}/${v.n}`).join(', ')}]`);
  for (const { it, r } of rows) {
    const bits = [];
    if (r.flags.includes('SCHWEBT')) bits.push(`schwebt ${(r.gap * 100).toFixed(0)} cm`);
    if (r.flags.includes('VERSINKT')) bits.push(`versinkt ${(r.sink * 100).toFixed(0)} cm in ${r.sinkBox ? r.sinkBox.kind + '/' + (r.sinkBox.mat || '-') : '?'}`);
    if (r.flags.includes('UEBERHANG')) bits.push(`Ueberhang ${(r.over * 100).toFixed(0)} %`);
    if (r.flags.includes('IN_WAND')) bits.push(`steckt zu ${(r.wallFrac * 100).toFixed(0)} % in ${r.wallBox.kind}/${r.wallBox.mat || '-'}`);
    console.log(`  ${it.group.padEnd(7)} ${String(it.name).padEnd(26)} @ ${it.where.padEnd(11)} y=${it.y0.toFixed(2)}  ${bits.join(', ')}`);
  }
  {
    const pr = pathReport(M);
    byGroup.WEG = { n: 0, bad: pr.length };
    for (const { pt, b, d } of pr) console.log(`  WEG     ${pt.what.padEnd(11)} @ ${(pt.x - M.W(0)).toFixed(1)}/${(M.Z(0) - pt.z).toFixed(1)} y=${pt.y.toFixed(1)}  Hindernis ${b.kind}/${b.mat || '-'} nur ${(d * 100).toFixed(0)} cm entfernt`);
    if (pr.length) rows.push(...pr.map(() => ({ it: {}, r: {} })));
  }
  if (ARGS.includes('--karte')) printDensity(M, items);
  if (ARGS.includes('--kosten')) {
    const c = costOf(M, items.filter((i) => i.group === 'DETAILS').map((i) => ({ model: i.name })));
    console.log(`  Kosten (Schaetzung Dreiecke): niedrig ${c.low}, mittel ${c.medium}, hoch ${c.high}; ${c.models} verschiedene Modelle (ohne Details-Teile ${ARGS.includes('--details') ? 'mit' : 'ohne'})`);
  }
  summary.push({ id, n: items.length, bad: rows.length });
  totalFlags += rows.length;
}
console.log('\nSUMME: ' + summary.map((s) => `${s.id} ${s.bad} von ${s.n}`).join(' | '));
process.exit(totalFlags ? 1 : 0);
