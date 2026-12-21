import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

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

export const CAMOS = {
  none: { name: 'Ohne', colors: ['#2a2a2a'] },
  sand: { name: 'Wüste', colors: ['#a08455', '#745a33', '#4d3c22'] },
  wald: { name: 'Wald', colors: ['#3f4a2a', '#5a4a2c', '#232b19', '#7a7048'] },
  nacht: { name: 'Nacht', colors: ['#1d2330', '#10141c', '#2b3446'] },
  rost: { name: 'Rost', colors: ['#7a3d1c', '#9a5a2a', '#3a2418'] },
  gold: { name: 'Gold', colors: ['#d9a93a', '#f2cf6a', '#a57a1e'] },
};

const turbo = (game) => game && game.settings && game.settings.get('turbo') === true;

// ------------------------------------------------------------------ Rotpunktvisier
// Modell in Metern: Ursprung Mitte Unterseite, Lauf nach -Z, oben +Y. Der Punkt sitzt genau auf der Mittellinie (x = 0, y = yDot);
// rear/front = Sichtlinie (parallel zum Lauf).
export function makeRedDot(game) {
  const g = new THREE.Group();
  g.name = 'att_redot';
  const metal = new THREE.MeshStandardMaterial({ color: 0x18191b, roughness: 0.48, metalness: 0.6 });
  const metal2 = new THREE.MeshStandardMaterial({ color: 0x2a2c30, roughness: 0.4, metalness: 0.75 });
  const W = 0.034, H = 0.032, Ln = 0.056, base = 0.010;
  const yc = base + H / 2;
  // Fuss mit Klemmbacken
  const foot = new THREE.Mesh(new RoundedBoxGeometry(0.040, base, 0.066, 2, 0.0015), metal2);
  foot.position.set(0, base / 2, 0.0); g.add(foot);
  for (const sx of [-1, 1]) {
    const cl = new THREE.Mesh(new RoundedBoxGeometry(0.006, 0.012, 0.022, 2, 0.001), metal);
    cl.position.set(sx * 0.0225, 0.004, 0.0); g.add(cl);
    const sc = new THREE.Mesh(new THREE.CylinderGeometry(0.0034, 0.0034, 0.004, 12), metal2);
    sc.rotation.z = Math.PI / 2; sc.position.set(sx * 0.0268, 0.005, 0.0); g.add(sc);
  }
  // Gehaeuse als Rahmen (Fenster vorn und hinten offen)
  const rr = (w, h, r) => { const s = new THREE.Shape(); const x = -w / 2, y = -h / 2; s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r); s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h); s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r); s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y); return s; };
  const shape = rr(W, H, 0.006);
  const hole = rr(W - 0.0075, H - 0.0075, 0.004); shape.holes.push(new THREE.Path(hole.getPoints(16).reverse()));
  const frame = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: Ln, bevelEnabled: true, bevelSize: 0.0009, bevelThickness: 0.0009, bevelSegments: 2, curveSegments: 8 }), metal);
  frame.position.set(0, yc, -Ln / 2); g.add(frame);   // Extrusion laeuft von z=0 nach +Z
  // Haube oben vorn (Schutzdach)
  const hood = new THREE.Mesh(new RoundedBoxGeometry(W - 0.002, 0.0035, 0.016, 2, 0.001), metal);
  hood.position.set(0, yc + H / 2 + 0.0012, -Ln / 2 + 0.008); g.add(hood);
  // Batteriekappe + Helligkeitsknopf
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.0048, 0.0048, 0.0045, 16), metal2);
  cap.rotation.z = Math.PI / 2; cap.position.set(W / 2 + 0.0015, yc - 0.002, -0.006); g.add(cap);
  const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.0042, 0.0042, 0.004, 16), metal2);
  knob.position.set(0, yc + H / 2 + 0.0006, 0.012); g.add(knob);
  // Glas (leicht blaeulich, nur mit Grafikkarte)
  if (!turbo(game)) {
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(W - 0.0076, H - 0.0076), new THREE.MeshBasicMaterial({ color: 0x7fb4ff, transparent: true, opacity: 0.1, depthWrite: false, side: THREE.DoubleSide }));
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
    const post = new THREE.Mesh(new RoundedBoxGeometry(0.013, height - 0.004 - 0.003, 0.007, 2, 0.0012), m);
    post.position.y = 0.006 + (height - 0.007) / 2 - 0.0005; g.add(post);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.0058, 0.0016, 8, 20), m);
    ring.position.set(0, height, 0); g.add(ring);
    for (const sx of [-1, 1]) { const ear = new THREE.Mesh(new RoundedBoxGeometry(0.0028, 0.015, 0.008, 2, 0.0006), m); ear.position.set(sx * 0.0105, height - 0.002, 0); g.add(ear); }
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
export function makeSuppressor(len = 0.17, r = 0.0165) {
  const g = new THREE.Group();
  g.name = 'att_supp';
  const m = new THREE.MeshStandardMaterial({ color: 0x1a1b1d, roughness: 0.5, metalness: 0.7 });
  const m2 = new THREE.MeshStandardMaterial({ color: 0x2b2d31, roughness: 0.38, metalness: 0.85 });
  const body = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 0.97, len * 0.86, 28, 1), m);
  body.rotation.x = Math.PI / 2; body.position.z = -len * 0.5; g.add(body);
  // Ringe (Rillen) und Endkappe
  for (let i = 0; i < 4; i++) {
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.035, r * 1.035, 0.0045, 28), m2);
    ring.rotation.x = Math.PI / 2; ring.position.z = -len * (0.18 + i * 0.2); g.add(ring);
  }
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
const CAMO_MODE = { sand: 1, wald: 2, nacht: 3, rost: 4, gold: 5 };
const GLSL_NOISE = `
varying vec3 vCamoP;
float camoHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float camoNoise(vec3 x) {
  vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(camoHash(i), camoHash(i + vec3(1,0,0)), f.x), mix(camoHash(i + vec3(0,1,0)), camoHash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(camoHash(i + vec3(0,0,1)), camoHash(i + vec3(1,0,1)), f.x), mix(camoHash(i + vec3(0,1,1)), camoHash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float camoFbm(vec3 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 4; i++) { s += a * camoNoise(p); p = p * 2.03 + 3.1; a *= 0.5; } return s; }
`;

// Material klonen und mit Tarnmuster versehen. k = Modelleinheiten pro Meter -> Muster hat auf allen Waffen die gleiche Groesse.
export function camoMaterial(src, camoId, unitsPerMeter = 1) {
  const mode = CAMO_MODE[camoId];
  if (!mode) return src;
  const m = src.clone();
  const cols = CAMOS[camoId].colors.map((c) => new THREE.Color(c));
  while (cols.length < 4) cols.push(cols[cols.length - 1]);
  const uni = { uK: { value: 1 / Math.max(1e-6, unitsPerMeter) }, uC0: { value: cols[0] }, uC1: { value: cols[1] }, uC2: { value: cols[2] }, uC3: { value: cols[3] } };
  m.userData.camo = camoId; m.userData.turboPre = 'camo' + mode;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uni);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vCamoP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCamoP = position;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uK; uniform vec3 uC0; uniform vec3 uC1; uniform vec3 uC2; uniform vec3 uC3;\n' + GLSL_NOISE)
      .replace('#include <map_fragment>', `#include <map_fragment>
      float camoA = 1.0; vec3 camoCol = uC0;
      { vec3 cp = vCamoP * uK;
        float n1 = camoFbm(cp * 26.0), n2 = camoFbm(cp * 26.0 + vec3(11.7, 3.1, 5.3)), n3 = camoFbm(cp * 90.0 + 2.0);
        float lum = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11));
        ${camoGlsl(mode)}
        diffuseColor.rgb = mix(diffuseColor.rgb, camoCol * (0.3 + 1.7 * lum), camoA);
      }`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${mode === 5 ? 'roughnessFactor = mix(roughnessFactor, 0.28, camoA);' : mode === 4 ? 'roughnessFactor = mix(roughnessFactor, 0.85, camoA * 0.7);' : 'roughnessFactor = mix(roughnessFactor, max(roughnessFactor, 0.62), camoA);'}`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>\n${mode === 5 ? 'metalnessFactor = mix(metalnessFactor, 1.0, camoA);' : 'metalnessFactor = mix(metalnessFactor, metalnessFactor * 0.35, camoA);'}`);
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
    this.bits = 0; this.camo = 'none';
    vm.root.updateMatrixWorld(true);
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

  // bits: Aufsaetze, camo: Tarnung. Liefert {redot, supp, grip, bigmag}
  apply(bits, camo = 'none') {
    const c = this.cfg, vm = this.vm, game = this.game;
    const pistol = c.kind === 'pistol';
    const want = { redot: !!(bits & 1) && !!c.anchors.rail, supp: !!(bits & 2) && !!c.anchors.muzzle, grip: !pistol && !!(bits & 4) && !!c.anchors.under, bigmag: !!(bits & 8) && this.mags.length > 0 };
    // Rotpunkt
    if (want.redot && !this.on.redot) {
      this.dotObj = this.dotObj || makeRedDot(game);
      const g = this.dotObj.group;
      this._place(g, c.anchors.rail, c.bones.rail);
      const mk = (name, p) => { const o = new THREE.Object3D(); o.name = 'socket_' + name; o.position.copy(p); g.add(o); o.updateMatrixWorld(true); return o; };
      this.dotSock = { rear: mk('rear_dot', this.dotObj.rear), front: mk('front_dot', this.dotObj.front) };
      this.on.redot = g;
    } else if (!want.redot) this._remove('redot');
    if (vm.foldSight) vm.foldSight.visible = !want.redot;      // Klappkimme weg, sonst steht sie vor dem Rotpunkt
    vm.sockets.rear = want.redot ? this.dotSock.rear : this.base.rear;
    vm.sockets.front = want.redot ? this.dotSock.front : this.base.front;
    // Schalldaempfer
    if (want.supp && !this.on.supp) {
      const len = c.suppLen || (pistol ? 0.15 : 0.2);
      this.suppObj = this.suppObj || makeSuppressor(len, pistol ? 0.0148 : 0.0165);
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
      this.gripObj = this.gripObj || makeForegrip();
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
    // Tarnung
    if (camo !== this.camo || !this.camoDone) { applyCamo(c.gunMeshes, camo, this.k); this.camo = camo; this.camoDone = true; }
    this.bits = bits;
    return want;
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
