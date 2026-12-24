import * as THREE from 'three';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { mainAxis, project, centroid, meshPoints } from '../core/geom.js';

// Waffenmodelle (public/assets/models/w_<id>.glb): einheitlich aufbereitet von tools/waffen/prep.mjs.
//   Meter, Lauf nach -Z, oben +Y, rechts +X, Ursprung in mitten im Pistolengriff.
//   Teile (Knoten): body, mag, bolt (Verschluss/Schlitten), trigger. Anschlusspunkte in scene.userData.sockets
//   als [l, u, r] = [nach vorn, oben, rechts] in Metern relativ zum Griff: muzzle, fore, rear, front, eject, rail, under.
// Hier: laden, in die Ego-Rigs einpassen (Griff in die rechte Hand, Vorderschaft in die linke), Anschlusspunkte anlegen,
// Figuren-Daten (gunModel) liefern. Die Passwerte stehen in FIT (pro Waffe feinjustierbar).

export const MODEL_IDS = ['pp19', 'saiga', 'ar15', 'rpk16', 'deagle', 'sv98'];
const ROLE_NAMES = new Set(['body', 'mag', 'bolt', 'slide', 'trigger']);

// Feinjustierung je Waffe (Meter / Grad, in Waffenkoordinaten: l vor, u hoch, r rechts):
//   hip   = [x, y, z] Zusatzverschiebung der Hueftposition in Kamera-Metern (x rechts, y hoch, z nach hinten), hipRot = [x, y, z] Radiant
//   adsDist/adsDrop = Abstand/Absenkung beim Zielen; roll = Zusatz-Drehung um die Laufachse (Grad)
//   slideTop = Oberkante Schlitten fuer Pistolen (absolut), only for pistols
export const FIT = {
  pp19: { hip: [0.014, -0.046, -0.05], hipRot: [0.02, 0, 0.06], adsDist: 0.2, adsDrop: 0.0022 },
  saiga: { hip: [0.012, -0.038, -0.03], hipRot: [0.02, 0, 0.06], adsDist: 0.4, dotDist: 0.235, adsDrop: 0.003 },
  ar15: { hip: [0.02, -0.062, -0.095], hipRot: [0.02, 0, 0.06], adsDist: 0.215, adsDrop: 0 },
  rpk16: { hip: [0.018, -0.056, -0.075], hipRot: [0.02, 0, 0.06], adsDist: 0.21, railLift: 0.013, adsDrop: 0.0115, sightR: -0.003 },
  sv98: { hip: [0.034, -0.095, -0.12], hipRot: [0.02, 0, 0.06], adsDist: 0.33, adsDrop: 0.0012 },
  deagle: { adsDist: 0.31, adsDrop: 0.002, slideTop: 0.26 },
};

const V = (a) => new THREE.Vector3(a[0], a[1], a[2]);
// kanonisch [l,u,r] (Meter) -> Modellkoordinaten (x = rechts, y = oben, z = -vorn)
export const toModel = (s) => new THREE.Vector3(s[2] || 0, s[1], -s[0]);

// Kopie eines Ego-Rigs (Arme + Knochen), damit mehrere Waffen dasselbe Rig benutzen koennen
export function rigClone(gltf) {
  return { scene: SkeletonUtils.clone(gltf.scene), animations: gltf.animations };
}

// Rolle eines Mesh-Knotens (body/mag/bolt/...)
function roleOf(o) {
  for (let n = o; n; n = n.parent) if (ROLE_NAMES.has(n.name)) return n.name;
  return 'body';
}

// ------------------------------------------------------------------ AK-Rig: Rahmen und Handpunkte
// Aus dem Ruhezustand des Rigs (nach vm.calibrate): Laufachse L, oben U, rechts R (Rig-Koordinaten), Griff- und Vorderschaft-Punkt,
// Rig-Einheiten pro Meter. Die Griffpunkte stammen aus den Fingerknochen (so liegt die Waffe dort, wo die Haende sind);
// die Verschiebungen (in L/U/R) wurden am AK-74M-Modell gemessen: Mitte des Pistolengriffs bzw. Unterkante Handschutz.
export function akRigFrame(vm, body) {
  const pts = meshPoints(body, 3);
  const L = mainAxis(pts);
  const cam = vm.camPos0;
  let [a0, a1] = project(pts, L);
  if (Math.abs(a0 - cam.dot(L)) > Math.abs(a1 - cam.dot(L))) { L.negate(); [a0, a1] = project(pts, L); }
  const U = new THREE.Vector3(0, 1, 0).addScaledVector(L, -L.y).normalize();
  const R = new THREE.Vector3().crossVectors(L, U).normalize();
  const fing = (re) => {
    const v = new THREE.Vector3(); let c = 0;
    vm.root.traverse((o) => { if (o.isBone && re.test(o.name)) { v.add(o.getWorldPosition(new THREE.Vector3())); c++; } });
    return c ? v.divideScalar(c) : null;
  };
  const fR = fing(/^Bone_R/), fL = fing(/^Bone_L/);
  const at = (p, l, u, r) => p.clone().addScaledVector(L, l).addScaledVector(U, u).addScaledVector(R, r);
  const grip = fR ? at(fR, 0.001, -0.010, -0.077) : null;
  const fore = fL ? at(fL, 0.005, -0.006, -0.014) : null;
  return { L, U, R, grip, fore, k: (a1 - a0) / 0.9428 };
}

// Pistolen-Rig: Rahmen aus dem alten Schlitten (XD) und Magazin, Anker = Hinterkante/Oberkante/Mitte des Schlittens
export function pistolRigFrame(fx, xs) {
  const [xl0, xl1] = project(xs, fx.L), [, xu1] = project(xs, fx.U), [xr0, xr1] = project(xs, fx.R);
  const ax = fx.L.clone().multiplyScalar(xl0).addScaledVector(fx.U, xu1).addScaledVector(fx.R, (xr0 + xr1) / 2);
  const k = ((xl1 - xl0) * (186 / 157)) / 0.186;     // Rig-Einheiten pro Meter (Glock-Schlitten 186 mm)
  return { L: fx.L, U: fx.U, R: fx.R, anchor: ax, k };
}

// ------------------------------------------------------------------ Einpassen
// Matrix Modell (Meter, Ursprung Griff) -> Rig. Langwaffe: Griff auf den Griffpunkt der rechten Hand; Vorderschaft Richtung linke Hand
// (leicht gedreht und im Mass angepasst, damit beide Haende passen).
export function fitLong(frame, fore, opts = {}) {
  const { L, U, R, k } = frame;
  const Q0 = new THREE.Matrix4().makeBasis(R, U, L.clone().negate());           // Modell -> Rig (nur Drehung)
  const f = toModel(fore);
  const target = frame.fore.clone().sub(frame.grip);
  const cur = f.clone().multiplyScalar(k).applyMatrix4(Q0);
  const s = THREE.MathUtils.clamp(target.length() / Math.max(1e-6, cur.length()), opts.sMin ?? 0.97, opts.sMax ?? 1.04);
  const q = new THREE.Quaternion().setFromUnitVectors(cur.clone().normalize(), target.clone().normalize());
  // Drehung begrenzen (max 1,5 Grad), den Rest teilen sich beide Haende (je die Haelfte des Fehlers)
  const ang = 2 * Math.acos(Math.min(1, Math.abs(q.w)));
  const maxA = (opts.maxDeg ?? 1.5) * Math.PI / 180;
  if (ang > maxA) q.slerp(new THREE.Quaternion(), 1 - maxA / ang);
  const foreNow = cur.clone().multiplyScalar(s).applyQuaternion(q);
  const off = target.clone().sub(foreNow).multiplyScalar(0.5);
  const p0 = frame.grip.clone().add(off);
  const M = new THREE.Matrix4().makeTranslation(p0.x, p0.y, p0.z)
    .multiply(new THREE.Matrix4().makeRotationFromQuaternion(q))
    .multiply(Q0)
    .multiply(new THREE.Matrix4().makeScale(k * s, k * s, k * s));
  return { M, s, k: k * s, q, gripErr: off.length() / (k * s), foreErr: off.length() / (k * s) };
}

// Pistole: Hinterkante/Oberkante des Schlittens auf den Anker des alten Schlittens
export function fitPistol(frame, slideRearTop) {
  const { L, U, R, k, anchor } = frame;
  const Q0 = new THREE.Matrix4().makeBasis(R, U, L.clone().negate());
  const A = toModel(slideRearTop);
  const M = new THREE.Matrix4().makeTranslation(anchor.x, anchor.y, anchor.z)
    .multiply(Q0).multiply(new THREE.Matrix4().makeScale(k, k, k))
    .multiply(new THREE.Matrix4().makeTranslation(-A.x, -A.y, -A.z));
  return { M, s: 1, k };
}

// Teile des Modells in das Rig setzen. bones: { body, mag, mag2?, bolt?, trigger? } (Rig-Knochen). Liefert {placed, mag, dropMag, hq}
export function placeGun(vm, gscene, M, bones, opts = {}) {
  gscene.updateMatrixWorld(true);
  const placed = [], magCopies = [];
  const put = (src, bone, extra = null) => {
    const m = new THREE.Mesh(src.geometry, src.material);
    m.matrix.multiplyMatrices(M, src.matrixWorld);
    if (extra) m.matrix.premultiply(extra);
    m.matrix.decompose(m.position, m.quaternion, m.scale);
    m.frustumCulled = false;
    m.name = (opts.prefix || 'GUN_') + src.name;
    vm.root.add(m);
    m.updateMatrixWorld(true);
    (bone || bones.body || vm.root).attach(m);
    m.castShadow = false; m.receiveShadow = true;
    if (m.material.envMapIntensity !== undefined) m.material.envMapIntensity = 0.7;
    return m;
  };
  const srcMeshes = [];
  gscene.traverse((o) => { if (o.isMesh) srcMeshes.push(o); });
  const magSrc = [];
  for (const o of srcMeshes) {
    const r = roleOf(o);
    const bone = r === 'mag' ? bones.mag : (r === 'bolt' || r === 'slide') ? bones.bolt : r === 'trigger' ? bones.trigger : bones.body;
    const m = put(o, bone || bones.body);
    m.userData.role = r;
    placed.push(m);
    if (r === 'mag') magSrc.push(o);
  }
  // zweites Magazin fuers Nachladen (gleiche Lage relativ zu Pmag2 wie das erste zu Pmag)
  if (bones.mag && bones.mag2) {
    vm.root.updateMatrixWorld(true);
    const rel = new THREE.Matrix4().multiplyMatrices(bones.mag2.matrixWorld, new THREE.Matrix4().copy(bones.mag.matrixWorld).invert());
    for (const o of magSrc) { const m = put(o, bones.mag2, rel); m.userData.role = 'mag2'; magCopies.push(m); }
  }
  // echtes Magazin als Fallteil (Meter, um die Mitte)
  const mg = new THREE.Group();
  for (const o of magSrc) {
    const m = new THREE.Mesh(o.geometry, o.material);
    m.matrix.copy(o.matrixWorld); m.matrix.decompose(m.position, m.quaternion, m.scale);
    m.castShadow = true;
    mg.add(m);
  }
  mg.updateMatrixWorld(true);
  const bb = new THREE.Box3().setFromObject(mg);
  const ctr = bb.getCenter(new THREE.Vector3()), size = bb.getSize(new THREE.Vector3());
  for (const m of mg.children) m.position.sub(ctr);
  return { placed, magCopies, dropMag: magSrc.length ? mg : null, dropSize: size };
}

// Anschlusspunkte aus dem Modell (userData.sockets) in Rig-Koordinaten -> vm.sockets / vm.anchors
export function addGunSockets(vm, sockets, M, bones, frame, opts = {}) {
  const { L, U, R } = frame;
  const P = (key) => { const s = sockets[key]; return s ? toModel(s).applyMatrix4(M) : null; };
  const out = {};
  for (const key of ['muzzle', 'fore', 'rear', 'front', 'eject', 'rail', 'under']) out[key] = P(key);
  const body = bones.body;
  if (out.muzzle) vm.addSocket('muzzle', body, out.muzzle, L);
  if (out.eject) vm.addSocket('eject', opts.ejectBone || body, out.eject, R.clone().addScaledVector(U, 0.5));
  if (out.rear) vm.addSocket('rear', opts.sightBone || body, out.rear);
  if (out.front) vm.addSocket('front', opts.sightBone || body, out.front);
  vm.anchors = out;
  return out;
}

// ------------------------------------------------------------------ Figuren-Daten (gunModel)
// { meshes:[{geometry, material, matrix}], frame:{L,U,R}, muzzle, fore, kind, length } in echter Groesse (Meter), Ursprung im Griff
export function gunModelFromScene(gscene, ud) {
  gscene.updateMatrixWorld(true);
  const meshes = [];
  gscene.traverse((o) => { if (o.isMesh) meshes.push({ geometry: o.geometry, material: o.material, matrix: o.matrixWorld.clone(), role: roleOf(o) }); });
  const s = ud.sockets || {};
  return {
    meshes,
    frame: { L: new THREE.Vector3(0, 0, -1), U: new THREE.Vector3(0, 1, 0), R: new THREE.Vector3(1, 0, 0) },
    muzzle: s.muzzle ? toModel(s.muzzle) : new THREE.Vector3(0, 0, -(ud.length || 0.5)),
    fore: ud.kind === 'long' && s.fore ? toModel(s.fore) : null,
    kind: ud.kind || 'long',
    length: ud.length || 0.5,
  };
}

// Hilfsfunktion fuer Tests ohne Spiel: Mitte aller Punkte einer Rolle
export function rolePoints(gscene, role, step = 3) {
  gscene.updateMatrixWorld(true);
  const pts = [];
  gscene.traverse((o) => { if (o.isMesh && roleOf(o) === role) pts.push(...meshPoints(o, step)); });
  return pts;
}
export { centroid, V };
