import * as THREE from 'three';
import { noiseTexture } from '../render/NoiseTex.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { FINISHES, GUN_SLOT_INDEX, sanitizeVis } from '../shared/cosmetics.js';
import { sightDecor, SIGHT_DIM, SIGHT_YC, makeMuzzle, SUPP_STYLES, makeGripStyle, makeLight, makeCharm, makeStockPad, makeMagLook, makeEngravePlate } from './GunCosmetics.js';

// Aufsaetze und Tarnungen. Alles selbst modelliert (Code) bzw. selbst erzeugt (Shader), keine fremden Dateien.
// Bits (Netz `lo.a`): 1 Rotpunkt, 2 Schalldaempfer, 4 Griff, 8 grosses Magazin.

export const ATT_BITS = { redot: 1, supp: 2, grip: 4, bigmag: 8 };
export const ATTACHMENTS = {
  redot: { bit: 1, name: 'Rotpunktvisier', short: 'ROTPUNKT', desc: 'Leuchtender Punkt statt Kimme und Korn. Schnell im Ziel.', needs: 2 },
  supp: { bit: 2, name: 'Schalldämpfer', short: 'DÄMPFER', desc: 'Leiser, kaum Mündungsfeuer. Etwas weniger Reichweite.', needs: 4 },
  grip: { bit: 4, name: 'Vordergriff', short: 'GRIFF', desc: 'Weniger Rückstoß. Nur für Langwaffen.', needs: 3 },
  bigmag: { bit: 8, name: 'Großes Magazin', short: 'MAGAZIN+', desc: 'Mehr Schuss im Magazin, etwas langsamer nachladen.', needs: 5 },
};
// Werte je Aufsatz (Firearm liest sie)
export const ATT_MODS = {
  grip: { recoil: 0.8, yaw: 0.85, kick: 0.85, spread: 0.92 },
  supp: { recoil: 0.95, range: 0.9, flash: 0.28, sound: 0.3 },
  bigmag: { reloadSlow: 1.1 },
};

// Lacke und Tarnungen: Liste in shared/cosmetics.js (die ersten sechs wie frueher). mode 1-5 = alte Muster, 11-15 = Musterfamilien, 20 = Lack
export const CAMOS = Object.fromEntries(FINISHES.map((f) => [f.id, { name: f.name, colors: f.colors || (f.paint ? [f.paint[0]] : [f.col]) }]));

const turbo = (game) => game && game.settings && game.settings.get('turbo') === true;

// ------------------------------------------------------------------ Rotpunktvisier
// Modell in Metern: Ursprung Mitte Unterseite, Lauf nach -Z, oben +Y. Der Punkt sitzt genau auf der Mittellinie (x = 0, y = yDot);
// rear/front = Sichtlinie (parallel zum Lauf).
export function makeRedDot(game, style = 0) {
  const g = new THREE.Group();
  g.name = 'att_redot';
  const metal = new THREE.MeshStandardMaterial({ color: 0x18191b, roughness: 0.48, metalness: 0.6 });
  const metal2 = new THREE.MeshStandardMaterial({ color: 0x2a2c30, roughness: 0.4, metalness: 0.75 });
  const D = SIGHT_DIM[style] || SIGHT_DIM[0];
  const W = 0.037 * D[0], Ln = 0.022 * D[2], yc = SIGHT_YC;      // Punkt bleibt immer auf derselben Hoehe (Zielbild unveraendert)
  const H = Math.min(0.034 * D[1], (yc - 0.004) * 2), base = yc - H / 2;
  // Fuss mit Klemmbacken
  const foot = new THREE.Mesh(new RoundedBoxGeometry(0.030, base, 0.046, 2, 0.0015), metal2);
  foot.position.set(0, base / 2, 0.0); g.add(foot);
  for (const sx of [-1, 1]) {
    const cl = new THREE.Mesh(new RoundedBoxGeometry(0.006, 0.012, 0.022, 2, 0.001), metal);
    cl.position.set(sx * 0.0175, 0.004, 0.0); g.add(cl);
    const sc = new THREE.Mesh(new THREE.CylinderGeometry(0.0034, 0.0034, 0.004, 12), metal2);
    sc.rotation.z = Math.PI / 2; sc.position.set(sx * 0.0218, 0.005, 0.0); g.add(sc);
  }
  // Gehaeuse als Rahmen (Fenster vorn und hinten offen)
  const rr = (w, h, r) => { const s = new THREE.Shape(); const x = -w / 2, y = -h / 2; s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r); s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h); s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r); s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y); return s; };
  const shape = rr(W, H, 0.006);
  const hole = rr(W - 0.0036, H - 0.0036, 0.0048); shape.holes.push(new THREE.Path(hole.getPoints(16).reverse()));
  const frame = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: Ln, bevelEnabled: true, bevelSize: 0.0009, bevelThickness: 0.0009, bevelSegments: 2, curveSegments: 8 }), metal);
  frame.position.set(0, yc, -Ln / 2); g.add(frame);   // Extrusion laeuft von z=0 nach +Z
  // Haube oben vorn (Schutzdach)
  const hood = new THREE.Mesh(new RoundedBoxGeometry(W - 0.004, 0.0022, 0.012, 2, 0.0008), metal);
  hood.position.set(0, yc + H / 2 + 0.0006, -Ln / 2 + 0.007); g.add(hood);
  // Batteriekappe + Helligkeitsknopf
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.0048, 0.0048, 0.0045, 16), metal2);
  cap.rotation.z = Math.PI / 2; cap.position.set(W / 2 + 0.0015, yc - 0.002, -0.006); g.add(cap);
  const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.0042, 0.0042, 0.004, 16), metal2);
  knob.position.set(0, yc + H / 2 + 0.0006, 0.012); g.add(knob);
  // Glas (leicht blaeulich, nur mit Grafikkarte)
  if (!turbo(game)) {
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(W - 0.0045, H - 0.0045), new THREE.MeshBasicMaterial({ color: 0x7fb4ff, transparent: true, opacity: 0.05, depthWrite: false, side: THREE.DoubleSide }));
    glass.position.set(0, yc, -Ln / 2 + 0.006); glass.rotation.y = 0; glass.renderOrder = 3; g.add(glass);
  }
  // Leuchtpunkt: kleine Scheibe auf der Sichtlinie, zeigt nach hinten (+Z). Nicht vom Licht abhaengig.
  const dotMat = new THREE.MeshBasicMaterial({ color: 0xff2a14, toneMapped: false, depthWrite: false, side: THREE.DoubleSide });
  const dot = new THREE.Mesh(new THREE.CircleGeometry(0.00115, 16), dotMat);
  dot.position.set(0, yc, -Ln / 2 + 0.01); dot.renderOrder = 4; dot.name = 'dot'; g.add(dot);
  if (!turbo(game)) {
    const halo = new THREE.Mesh(new THREE.CircleGeometry(0.0032, 20), new THREE.MeshBasicMaterial({ color: 0xff3a22, toneMapped: false, transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
    halo.position.copy(dot.position).z += 0.0001; halo.renderOrder = 4; g.add(halo);
  }
  if (style) g.add(sightDecor(style, yc, Ln, W, H));
  return { group: g, rear: new THREE.Vector3(0, yc, Ln / 2), front: new THREE.Vector3(0, yc, -Ln / 2 + 0.01), yc, height: base + H, len: Ln, dot };
}

// ------------------------------------------------------------------ Kimme fuer Modelle ohne eigene (aperture = Klappvisier mit Ring, notch = offene Kimme)
// Ursprung: Mitte auf der Schiene (Unterkante), Lauf nach -Z. height = Hoehe der Sichtlinie ueber der Schiene.
export function makeRearSight(type, height) {
  const g = new THREE.Group();
  g.name = 'buis';
  const m = new THREE.MeshStandardMaterial({ color: 0x151618, roughness: 0.5, metalness: 0.6 });
  const base = new THREE.Mesh(new RoundedBoxGeometry(0.024, 0.006, 0.030, 2, 0.001), m);
  base.position.y = 0.003; g.add(base);
  if (type === 'aperture') {
    const post = new THREE.Mesh(new RoundedBoxGeometry(0.0075, height - 0.0135, 0.006, 2, 0.001), m);
    post.position.y = 0.005 + (height - 0.0135) / 2; g.add(post);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.0086, 0.0012, 10, 32), m);
    ring.position.set(0, height, 0); g.add(ring);
  } else {
    for (const sx of [-1, 1]) {
      const blade = new THREE.Mesh(new RoundedBoxGeometry(0.0036, height - 0.002, 0.0055, 2, 0.0006), m);
      blade.position.set(sx * 0.0052, 0.006 + (height - 0.008) / 2, 0); g.add(blade);
    }
  }
  return g;
}

// ------------------------------------------------------------------ Schalldaempfer
// Ursprung = Mitte des hinteren Endes (Gewinde), Laenge nach -Z
export function makeSuppressor(len = 0.17, r = 0.0165, taper = 1, ribs = 4) {
  const g = new THREE.Group();
  g.name = 'att_supp';
  const m = new THREE.MeshStandardMaterial({ color: 0x1a1b1d, roughness: 0.5, metalness: 0.7 });
  const m2 = new THREE.MeshStandardMaterial({ color: 0x2b2d31, roughness: 0.38, metalness: 0.85 });
  const body = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 0.97 * taper, len * 0.86, 28, 1), m);
  body.rotation.x = Math.PI / 2; body.position.z = -len * 0.5; g.add(body);
  // Ringe (Rillen) und Endkappe
  for (let i = 0; i < ribs; i++) {
    const f = ribs > 4 ? 0.12 + i * (0.76 / (ribs - 1)) : 0.18 + i * 0.2, rr = r * (1.035 - (1 - taper) * f * 0.9);
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(rr, rr, 0.0045, 28), m2);
    ring.rotation.x = Math.PI / 2; ring.position.z = -len * f; g.add(ring);
  }
  for (const k of [body, ...g.children]) if (k.material) k.material.userData.paint = true;
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.93, r * 1.02, len * 0.08, 28), m2);
  cap.rotation.x = Math.PI / 2; cap.position.z = -len * 0.96; g.add(cap);
  const mount = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.62, r * 0.62, len * 0.1, 20), m2);
  mount.rotation.x = Math.PI / 2; mount.position.z = -len * 0.02; g.add(mount);
  const hole = new THREE.Mesh(new THREE.CircleGeometry(r * 0.34, 16), new THREE.MeshBasicMaterial({ color: 0x000000 }));
  hole.position.z = -len - 0.0006; hole.rotation.y = Math.PI; g.add(hole);
  return { group: g, len, tip: new THREE.Vector3(0, 0, -len) };
}

// ------------------------------------------------------------------ Vordergriff
// Ursprung = Oberseite (Schiene), haengt nach unten (-Y)
export function makeForegrip() {
  const g = new THREE.Group();
  g.name = 'att_grip';
  const rubber = new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.85, metalness: 0.05 });
  const metal = new THREE.MeshStandardMaterial({ color: 0x1f2023, roughness: 0.45, metalness: 0.7 });
  metal.userData.paint = true;
  const clamp = new THREE.Mesh(new RoundedBoxGeometry(0.032, 0.014, 0.050, 2, 0.002), metal);
  clamp.position.set(0, -0.007, 0); g.add(clamp);
  const pts = [[0.0, 0], [0.0125, 0], [0.0145, -0.012], [0.0165, -0.035], [0.0172, -0.06], [0.0152, -0.086], [0.0125, -0.094], [0.0, -0.096]]
    .map(([x, y]) => new THREE.Vector2(x, y));
  const body = new THREE.Mesh(new THREE.LatheGeometry(pts, 20), rubber);
  body.position.set(0, -0.012, 0); g.add(body);
  // Griffrillen: drei flache Ringe
  for (let i = 0; i < 3; i++) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.0168, 0.0009, 6, 20), metal);
    ring.rotation.x = Math.PI / 2; ring.position.y = -0.04 - i * 0.015; g.add(ring);
  }
  return { group: g, height: 0.11 };
}

// ------------------------------------------------------------------ Tarnung (Shader, ohne Naehte: Muster im Objektraum)
const CAMO_MODE = Object.fromEntries(FINISHES.filter((f) => f.mode || f.f || f.paint).map((f) => [f.id, f.mode || (f.f ? 10 + f.f : 20)]));
const FIN = Object.fromEntries(FINISHES.map((f) => [f.id, f]));
const GLSL_NOISE = `
varying vec3 vCamoP;
uniform highp sampler3D tCN;
float camoHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
#define camoFbm(p) (texture(tCN, (p) * 0.0625).r * 0.94)
`;

// Material klonen und mit Tarnmuster versehen. k = Modelleinheiten pro Meter -> Muster hat auf allen Waffen die gleiche Groesse.
export function camoMaterial(src, camoId, unitsPerMeter = 1) {
  const mode = CAMO_MODE[camoId];
  if (!mode) return src;
  const m = src.clone();
  const cols = CAMOS[camoId].colors.map((c) => new THREE.Color(c));
  while (cols.length < 4) cols.push(cols[cols.length - 1]);
  const fin = FIN[camoId], uPR = fin && fin.paint ? fin.paint[1] : 0.6, uPM = fin && fin.paint ? fin.paint[2] : 0.1;
  const sc = (fin && fin.s) || 1;
  const uni = { tCN: noiseTexture(), uPR: { value: uPR }, uPM: { value: uPM }, uS: { value: sc }, uK: { value: 1 / Math.max(1e-6, unitsPerMeter) }, uC0: { value: cols[0] }, uC1: { value: cols[1] }, uC2: { value: cols[2] }, uC3: { value: cols[3] } };
  m.userData.camo = camoId; m.userData.turboPre = 'camo' + mode;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uni);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vCamoP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCamoP = position;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uK, uPR, uPM, uS; uniform vec3 uC0; uniform vec3 uC1; uniform vec3 uC2; uniform vec3 uC3;\n' + GLSL_NOISE)
      .replace('#include <map_fragment>', `#include <map_fragment>
      float camoA = 1.0; vec3 camoCol = uC0;
      { vec3 cp = vCamoP * uK;
        vec3 cq = cp / uS; float n1 = camoFbm(cq * 26.0), n2 = camoFbm(cq * 26.0 + vec3(11.7, 3.1, 5.3)), n3 = camoFbm(cq * 90.0 + 2.0);
        float lum = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11));
        ${camoGlsl(mode)}
        diffuseColor.rgb = mix(diffuseColor.rgb, camoCol * (0.3 + 1.7 * lum), camoA);
      }`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${mode === 20 ? 'roughnessFactor = mix(roughnessFactor, uPR, camoA);' : mode === 5 ? 'roughnessFactor = mix(roughnessFactor, 0.28, camoA);' : mode === 4 ? 'roughnessFactor = mix(roughnessFactor, 0.85, camoA * 0.7);' : 'roughnessFactor = mix(roughnessFactor, max(roughnessFactor, 0.62), camoA);'}`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>\n${mode === 20 ? 'metalnessFactor = mix(metalnessFactor, uPM, camoA);' : mode === 5 ? 'metalnessFactor = mix(metalnessFactor, 1.0, camoA);' : 'metalnessFactor = mix(metalnessFactor, metalnessFactor * 0.35, camoA);'}`);
  };
  m.customProgramCacheKey = () => 'camo' + mode;
  return m;
}
function camoGlsl(mode) {
  switch (mode) {
    case 1: return `camoCol = mix(uC0, uC1, smoothstep(0.38, 0.62, n1)); camoCol = mix(camoCol, uC2, smoothstep(0.62, 0.74, n2) * 0.7); camoCol *= 0.92 + 0.16 * n3; camoA = 0.93;`;
    case 2: return `camoCol = uC0; camoCol = mix(camoCol, uC1, smoothstep(0.46, 0.52, n1)); camoCol = mix(camoCol, uC2, smoothstep(0.52, 0.58, n2)); camoCol = mix(camoCol, uC3, smoothstep(0.63, 0.68, n1 * 0.6 + n2 * 0.5)); camoCol *= 0.9 + 0.2 * n3; camoA = 0.95;`;
    case 3: return `camoCol = mix(uC0, uC1, smoothstep(0.45, 0.55, n1)); camoCol = mix(camoCol, uC2, smoothstep(0.66, 0.72, n2) * 0.8); camoCol *= 0.9 + 0.2 * n3; camoA = 0.9;`;
    case 4: return `float rst = smoothstep(0.42, 0.62, n1 + (n3 - 0.5) * 0.25); camoCol = mix(uC2, mix(uC0, uC1, n2), rst); camoA = 0.35 + 0.6 * rst;`;
    case 11: return `camoCol = mix(uC0, uC1, smoothstep(0.47, 0.53, n1)); camoCol = mix(camoCol, uC2, smoothstep(0.55, 0.6, n2)); camoCol = mix(camoCol, uC3, smoothstep(0.64, 0.68, n1 * 0.6 + n2 * 0.5)); camoA = 0.95;`;
    case 12: return `vec3 pq = floor(cp * 26.0 / uS * 0.9) * 0.37; float p1 = camoFbm(pq * 2.0), p2 = camoFbm(pq * 2.0 + vec3(7.3, 1.7, 4.1)); camoCol = mix(uC0, uC1, step(0.5, p1)); camoCol = mix(camoCol, uC2, step(0.58, p2)); camoCol = mix(camoCol, uC3, step(0.68, p1 * 0.55 + p2 * 0.55)); camoA = 0.95;`;
    case 13: return `float sv = (cq.x + cq.y * 0.3) * 330.0 + n1 * 4.0 + cq.z * 60.0; float st = abs(fract(sv / 6.0) - 0.5) * 2.0; camoCol = mix(uC0, uC1, smoothstep(0.52, 0.6, st)); camoCol = mix(camoCol, uC2, smoothstep(0.55, 0.62, n2) * 0.8); camoCol = mix(camoCol, uC3, smoothstep(0.82, 0.9, st) * 0.5); camoA = 0.95;`;
    case 14: return `vec2 sg = vec2(cq.x * 190.0 + cq.z * 70.0, cq.z * 190.0 - cq.x * 70.0); vec2 sid = floor(sg), sfr = fract(sg); float tri = step(sfr.x, sfr.y); float hh = fract(sin(dot(sid + tri * vec2(5.3, 2.1), vec2(12.9898, 78.233))) * 43758.5453); camoCol = hh < 0.28 ? uC0 : (hh < 0.55 ? uC1 : (hh < 0.8 ? uC2 : uC3)); camoA = 0.95;`;
    case 15: return `camoCol = mix(uC0, uC1, smoothstep(0.45, 0.58, n1)); vec3 dq = cq * 560.0; vec3 did = floor(dq); float dh = camoHash(did); float rr = 0.18 + 0.2 * camoHash(did + 3.7); float inD = step(length(fract(dq) - 0.5), rr) * step(0.55, dh); camoCol = mix(camoCol, dh > 0.8 ? uC3 : uC2, inD); camoA = 0.95;`;
    case 20: return `camoCol = uC0; camoA = 0.97;`;
    default: return `camoCol = mix(uC0, uC1, smoothstep(0.3, 0.75, n1)); camoCol = mix(camoCol, uC2, smoothstep(0.55, 0.8, n3) * 0.5); camoA = 0.96;`;
  }
}

const CAMO_CACHE = new WeakMap(), BASE_MAT = new WeakMap();
// Alle Teile einer Waffe tarnen (Material je Teil einmal klonen). meshes: Mesh-Liste, rigPerM: Rig-Einheiten pro Meter
export function applyCamo(meshes, camoId, rigPerM) {
  for (const m of meshes) {
    if (!BASE_MAT.has(m)) BASE_MAT.set(m, m.material);
    const base = BASE_MAT.get(m);
    if (!camoId || camoId === 'none' || !CAMO_MODE[camoId]) { m.material = base; continue; }
    // Modelleinheiten pro Meter = Rig-Einheiten pro Meter / Massstab der Teilmatrix
    const sc = m.userData.camoSc || m.getWorldScale(new THREE.Vector3()).x || 1;
    const key = '_camo_' + camoId + '_' + sc.toFixed(5);
    let cache = CAMO_CACHE.get(base);
    if (!cache) { cache = new Map(); CAMO_CACHE.set(base, cache); }
    if (!cache.has(key)) cache.set(key, camoMaterial(base, camoId, rigPerM / sc));
    m.material = cache.get(key);
  }
}

// ------------------------------------------------------------------ Aufsatz-Satz einer Waffe
// Haengt Aufsaetze an die Knochen der Ego-Waffe und tauscht die Visier-Anschluesse. Alles in Rig-Koordinaten (Pose der Kalibrierung).
// cfg: { bones:{body, mag, mag2}, frame:{L,U,R,k}, anchors:{rail, muzzle, under}, kind:'long'|'pistol', gunMeshes:[...], magMeshes:[...], suppLen, railLift }
export class Kit {
  constructor(game, vm, cfg) {
    this.game = game; this.vm = vm; this.cfg = cfg;
    this.frame = cfg.frame; this.k = cfg.frame.k;
    this.on = {};                      // aktive Aufsaetze: name -> Group
    this.base = { rear: vm.sockets.rear, front: vm.sockets.front, muzzle: vm.sockets.muzzle };
    // Oben-Punkt ueber der Kimme: damit steht die Waffe beim Zielen gerade und kippt nicht zur Seite (Viewmodel.update)
    if (this.base.rear) {
      const up = new THREE.Object3D(); up.name = 'socket_up';
      vm.root.updateMatrixWorld(true);
      up.position.copy(vm.root.worldToLocal(this.base.rear.getWorldPosition(new THREE.Vector3()))).addScaledVector(this.frame.U, 0.05 * this.k);
      vm.root.add(up); up.updateMatrixWorld(true); this.base.rear.parent.attach(up);
      this.base.up = up; vm.sockets.up = up;
    }
    this.bits = 0; this.camo = 'none';
    this.vis = sanitizeVis(null); this.engr = ''; this.vkey = '';
    vm.root.updateMatrixWorld(true);
    try { this._measure(); } catch (e) { this.gm = null; this.mm = null; console.warn('[Waffen-Mass]', e); }
    for (const m of cfg.gunMeshes || []) m.userData.camoSc = m.getWorldScale(new THREE.Vector3()).x || 1;   // Massstab Modell -> Rig (Pose der Kalibrierung)
    // Magazin: Ausgangslage (lokal zum Knochen) und Knochenlage der Kalibrierung merken
    this.mags = (cfg.magMeshes || []).map((m) => ({ m, base: m.matrix.clone(), boneW: m.parent.matrixWorld.clone() }));
    // Oberkante des Magazins (Rig, entlang U), dort wird gestreckt
    this.magTop = null;
    if (this.mags.length) {
      const bb = new THREE.Box3();
      for (const e of this.mags) bb.expandByObject(e.m);
      const { L, U, R } = this.frame;
      let top = -Infinity, ctr = new THREE.Vector3();
      bb.getCenter(ctr);
      const corners = []; for (const x of [bb.min.x, bb.max.x]) for (const y of [bb.min.y, bb.max.y]) for (const z of [bb.min.z, bb.max.z]) corners.push(new THREE.Vector3(x, y, z));
      for (const c of corners) top = Math.max(top, c.dot(U));
      this.magTop = ctr.clone().addScaledVector(U, top - ctr.dot(U));
    }
  }

  _place(group, pos, bone = null) {
    const { L, U, R } = this.frame;
    const M = new THREE.Matrix4().makeTranslation(pos.x, pos.y, pos.z)
      .multiply(new THREE.Matrix4().makeBasis(R, U, L.clone().negate()))
      .multiply(new THREE.Matrix4().makeScale(this.k, this.k, this.k));
    group.matrixAutoUpdate = true;
    M.decompose(group.position, group.quaternion, group.scale);
    group.traverse((o) => { if (o.isMesh) { o.frustumCulled = false; o.castShadow = false; } });
    this.vm.root.add(group);
    group.updateMatrixWorld(true);
    (bone || this.cfg.bones.body).attach(group);
  }
  _remove(name) { const g = this.on[name]; if (g) { g.removeFromParent(); delete this.on[name]; } }

  // Masse der Waffe im Rig (Mitte, hinteres Ende, Magazin) fuer die Zusatzteile
  _measure() {
    const inv = new THREE.Matrix4().copy(this.vm.root.matrixWorld).invert(), { L, U, R } = this.frame;
    const box = (list) => {
      const out = { min: new THREE.Vector3(1e9, 1e9, 1e9), max: new THREE.Vector3(-1e9, -1e9, -1e9), any: false }, v = new THREE.Vector3();
      for (const m of list) {
        const bb = new THREE.Box3().setFromObject(m);
        if (bb.isEmpty()) continue;
        for (const x of [bb.min.x, bb.max.x]) for (const y of [bb.min.y, bb.max.y]) for (const z of [bb.min.z, bb.max.z]) {
          v.set(x, y, z).applyMatrix4(inv);
          const a = [v.dot(L), v.dot(U), v.dot(R)];
          for (let i = 0; i < 3; i++) { out.min.setComponent(i, Math.min(out.min.getComponent(i), a[i])); out.max.setComponent(i, Math.max(out.max.getComponent(i), a[i])); }
          out.any = true;
        }
      }
      return out;
    };
    const pt = (b, l, u, r) => new THREE.Vector3().addScaledVector(L, l).addScaledVector(U, u).addScaledVector(R, r);
    const g = box(this.cfg.gunMeshes || []);
    this.gm = g.any ? { rear: pt(g, g.min.x, (g.min.y + g.max.y) / 2, (g.min.z + g.max.z) / 2), top: g.max.y, bot: g.min.y, len: g.max.x - g.min.x } : null;
    const mg = box((this.cfg.magMeshes || []).filter(Boolean));
    this.mm = mg.any ? { c: pt(mg, (mg.min.x + mg.max.x) / 2, (mg.min.y + mg.max.y) / 2, (mg.min.z + mg.max.z) / 2), w: (mg.max.z - mg.min.z) / this.k, d: (mg.max.x - mg.min.x) / this.k, h: (mg.max.y - mg.min.y) / this.k } : null;
  }
  // Punkt p um (l vor, u oben, r rechts) Meter verschoben
  _off(p, l, u, r) { const { L, U, R } = this.frame; return p.clone().addScaledVector(L, l * this.k).addScaledVector(U, u * this.k).addScaledVector(R, r * this.k); }

  // rein optische Wahl: vis = Werte je Platz (GUN_SLOTS), engr = Gravur-Text
  setVisual(vis, engr = '') {
    this.vis = sanitizeVis(vis); this.engr = typeof engr === 'string' ? engr : '';
    if (this.camoDone) this.apply(this.bits, this.camo);
  }
  _vis(id) { return this.vis[GUN_SLOT_INDEX[id]] | 0; }

  // bits: Aufsaetze, camo: Tarnung. Liefert {redot, supp, grip, bigmag}
  apply(bits, camo = 'none') {
    const c = this.cfg, vm = this.vm, game = this.game;
    const pistol = c.kind === 'pistol';
    const want = { redot: !!(bits & 1) && !!c.anchors.rail, supp: !!(bits & 2) && !!c.anchors.muzzle, grip: !pistol && !!(bits & 4) && !!c.anchors.under, bigmag: !!(bits & 8) && this.mags.length > 0 };
    // Stil-Wechsel: alte Teile verwerfen
    const sSight = this._vis('sight'), sSupp = this._vis('supp'), sGrip = this._vis('grip');
    if (this.dotStyle !== sSight) { this._remove('redot'); this.dotObj = null; this.dotStyle = sSight; }
    if (this.suppStyle !== sSupp) { this._remove('supp'); this.suppObj = null; this.suppStyle = sSupp; }
    if (this.gripStyle !== sGrip) { this._remove('grip'); this.gripObj = null; this.gripStyle = sGrip; }
    // Rotpunkt
    if (want.redot && !this.on.redot) {
      this.dotObj = this.dotObj || makeRedDot(game, sSight);
      const g = this.dotObj.group;
      const lift = c.railLift || 0;           // Waffen mit hoher Kimme: Visier auf einem Sockel, damit die Kimme nicht im Fenster steht
      if (lift && !this.dotObj.riser) {
        const rs = new THREE.Mesh(new RoundedBoxGeometry(0.026, lift + 0.002, 0.044, 2, 0.0012), new THREE.MeshStandardMaterial({ color: 0x232529, roughness: 0.45, metalness: 0.7 }));
        rs.position.set(0, -lift / 2, 0); g.add(rs); this.dotObj.riser = rs;
      }
      this._place(g, lift ? this._off(c.anchors.rail, 0, lift, 0) : c.anchors.rail, c.bones.rail);
      const mk = (name, p) => { const o = new THREE.Object3D(); o.name = 'socket_' + name; o.position.copy(p); g.add(o); o.updateMatrixWorld(true); return o; };
      this.dotSock = { rear: mk('rear_dot', this.dotObj.rear), front: mk('front_dot', this.dotObj.front), up: mk('up_dot', this.dotObj.rear.clone().add(new THREE.Vector3(0, 0.05, 0))) };
      this.on.redot = g;
    } else if (!want.redot) this._remove('redot');
    if (vm.foldSight) vm.foldSight.visible = !want.redot;      // Klappkimme weg, sonst steht sie vor dem Rotpunkt
    vm.sockets.rear = want.redot ? this.dotSock.rear : this.base.rear;
    vm.sockets.front = want.redot ? this.dotSock.front : this.base.front;
    vm.sockets.up = want.redot ? this.dotSock.up : this.base.up;
    // Schalldaempfer
    if (want.supp && !this.on.supp) {
      const SS = SUPP_STYLES[sSupp] || SUPP_STYLES[0];
      const len = (c.suppLen || (pistol ? 0.15 : 0.2)) * SS.len;
      this.suppObj = this.suppObj || makeSuppressor(len, (pistol ? 0.0148 : 0.0165) * SS.r, SS.taper || 1, SS.ribs || 4);
      const g = this.suppObj.group;
      const back = pistol ? 0.012 : 0.04;                       // beginnt etwas hinter der Muendung (verdeckt Bremse)
      this._place(g, c.anchors.muzzle.clone().addScaledVector(this.frame.L, -back));
      const tip = new THREE.Object3D(); tip.name = 'socket_muzzle_supp'; tip.position.set(0, 0, -(len - 0.004));
      g.add(tip); g.updateMatrixWorld(true);
      this.suppSock = tip;
      this.on.supp = g;
    } else if (!want.supp) this._remove('supp');
    vm.sockets.muzzle = want.supp ? this.suppSock : this.base.muzzle;
    // Vordergriff
    if (want.grip && !this.on.grip) {
      this.gripObj = this.gripObj || (sGrip ? { group: makeGripStyle(sGrip) } : makeForegrip());
      this._place(this.gripObj.group, c.anchors.under);
      this.on.grip = this.gripObj.group;
    } else if (!want.grip) this._remove('grip');
    // grosses Magazin: Magazin nach unten gestreckt
    if (want.bigmag !== !!this.bigApplied) {
      const f = want.bigmag ? (pistol ? 1.24 : 1.3) : 1;
      const { U } = this.frame;
      for (const e of this.mags) {
        // Streckung entlang U um die Oberkante, im Rig; auf Knochen-lokal umgerechnet
        const S = stretchAlong(U, this.magTop, f);
        const rel = new THREE.Matrix4().copy(e.boneW).invert().multiply(S).multiply(e.boneW);
        e.m.matrix.copy(rel.multiply(e.base));
        e.m.matrix.decompose(e.m.position, e.m.quaternion, e.m.scale);
      }
      this.bigApplied = want.bigmag;
    }
    try { this._visuals(want, bits); } catch (e) { console.warn('[Waffen-Optik]', e); }
    // Tarnung
    if (camo !== this.camo || !this.camoDone) { applyCamo(c.gunMeshes, camo, this.k); this.camo = camo; this.camoDone = true; }
    this.bits = bits;
    try { this._paintParts(); } catch (e) { console.warn('[Anbauteil-Lack]', e); }
    return want;
  }

  // Zusatzteile: Muendung, Licht, Anhaenger, Schaft, Magazin, Gravur
  _visuals(want, bits) {
    const c = this.cfg, pistol = c.kind === 'pistol';
    const key = [bits & 2, this.vis.join(','), this.engr, this.bigApplied ? 1 : 0].join('|');
    if (key === this.vkey && this._vok) return;
    this.vkey = key; this._vok = true;
    for (const n of ['v_muzzle', 'v_light', 'v_charm', 'v_stock', 'v_mag', 'v_engr']) this._remove(n);
    const A = c.anchors, mz = A.muzzle, un = A.under;
    const put = (name, grp, pos, bone) => { if (!grp || !pos) return; this._place(grp, pos, bone); this.on[name] = grp; };
    if (!want.supp) put('v_muzzle', makeMuzzle(this._vis('muzzle')), mz && this._off(mz, -0.012, 0, 0));
    const li = makeLight(this._vis('light'));
    if (li) put('v_light', li, un ? this._off(un, 0.03, 0.006, 0.027) : mz && this._off(mz, -0.075, -0.022, 0));
    const ch = makeCharm(this._vis('charm'));
    if (ch) put('v_charm', ch, un ? this._off(un, -0.085, -0.004, 0) : mz && this._off(mz, -0.12, -0.028, 0));
    if (!pistol && this.gm) put('v_stock', makeStockPad(this._vis('stock'), Math.min(0.14, (this.gm.top - this.gm.bot) / this.k * 0.5)), this._off(this.gm.rear, 0.002, 0, 0));
    if (this.mm) put('v_mag', makeMagLook(this._vis('mag'), this.mm.w, this.mm.d, this.mm.h), this.mm.c);
    const ep = makeEngravePlate(this.engr);
    if (ep) put('v_engr', ep, un ? this._off(un, 0.085, -0.012, 0) : mz && this._off(mz, -0.045, -0.026, 0));
  }

  // Lack der Anbauteile: alle Metallteile der Aufsaetze und Zusatzteile
  _paintParts() {
    const f = FINISHES[this._vis('partsF')] || FINISHES[0];
    const key = f.id + '|' + Object.keys(this.on).join(',') + '|' + this.vkey;
    if (key === this._pkey) return;
    this._pkey = key;
    const meshes = [];
    for (const g of Object.values(this.on)) g.traverse((o) => { if (o.isMesh && o.material && o.material.userData && o.material.userData.paint) meshes.push(o); });
    applyCamo(meshes, f.id === 'none' ? 'none' : f.id, 1);
  }
}

// Matrix, die entlang der Achse u (Einheitsvektor) um den Punkt p um den Faktor f streckt
function stretchAlong(u, p, f) {
  const a = f - 1;
  const m = new THREE.Matrix4().set(
    1 + a * u.x * u.x, a * u.x * u.y, a * u.x * u.z, 0,
    a * u.y * u.x, 1 + a * u.y * u.y, a * u.y * u.z, 0,
    a * u.z * u.x, a * u.z * u.y, 1 + a * u.z * u.z, 0,
    0, 0, 0, 1);
  return new THREE.Matrix4().makeTranslation(p.x, p.y, p.z).multiply(m).multiply(new THREE.Matrix4().makeTranslation(-p.x, -p.y, -p.z));
}
