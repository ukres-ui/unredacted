import * as THREE from 'three';

// Geometrie-Helfer: Hauptachse einer Punktwolke, Achsen einer Pistole, Punkte eines (gehaeuteten) Meshes.

export function centroid(pts) {
  const c = new THREE.Vector3();
  for (const p of pts) c.add(p);
  return c.divideScalar(Math.max(1, pts.length));
}

// groesste Hauptachse per Potenzmethode
export function mainAxis(pts) {
  const c = centroid(pts);
  let xx = 0, xy = 0, xz = 0, yy = 0, yz = 0, zz = 0;
  for (const p of pts) {
    const x = p.x - c.x, y = p.y - c.y, z = p.z - c.z;
    xx += x * x; xy += x * y; xz += x * z; yy += y * y; yz += y * z; zz += z * z;
  }
  let v = new THREE.Vector3(1, 0.3, 0.2).normalize();
  for (let i = 0; i < 60; i++) {
    const n = new THREE.Vector3(xx * v.x + xy * v.y + xz * v.z, xy * v.x + yy * v.y + yz * v.z, xz * v.x + yz * v.y + zz * v.z);
    const l = n.length();
    if (l < 1e-12) break;
    v = n.divideScalar(l);
  }
  return v;
}

export function project(pts, axis) {
  let lo = Infinity, hi = -Infinity;
  for (const p of pts) { const d = p.dot(axis); if (d < lo) lo = d; if (d > hi) hi = d; }
  return [lo, hi];
}

// Achsen einer Pistole aus Schlitten und Magazin: L = zur Muendung, U = oben, R = rechts
export function pistolFrame(slidePts, magPts) {
  const cs = centroid(slidePts), cm = centroid(magPts);
  const L = mainAxis(slidePts);
  if (cm.clone().sub(cs).dot(L) > 0) L.negate();
  const U = cs.clone().sub(cm);
  U.addScaledVector(L, -U.dot(L)).normalize();
  const R = new THREE.Vector3().crossVectors(L, U).normalize();
  return { L, U, R };
}

// Weltpunkte eines Meshes (bei Skelett-Meshes mit aktueller Pose). step = jeder n-te Punkt
export function meshPoints(mesh, step = 1) {
  const out = [];
  const pos = mesh.geometry.attributes.position;
  mesh.updateWorldMatrix(true, false);
  if (mesh.isSkinnedMesh) mesh.skeleton.update();
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i += step) {
    mesh.getVertexPosition(i, v);
    out.push(v.clone().applyMatrix4(mesh.matrixWorld));
  }
  return out;
}

// Hoechster Punkt in einem schmalen Streifen auf der Mittellinie einer Waffe (Kimme/Korn).
// L/U/R = Achsen, rc = Mitte quer, [from,to] = Bereich entlang L (absolut), half = halbe Streifenbreite
export function centerTop(pts, L, U, R, rc, from, to, half) {
  let best = null, bu = -Infinity;
  for (const p of pts) {
    const l = p.dot(L);
    if (l < from || l > to) continue;
    if (Math.abs(p.dot(R) - rc) > half) continue;
    const u = p.dot(U);
    if (u > bu) { bu = u; best = p; }
  }
  return best ? { p: best.clone(), u: bu, l: best.dot(L) } : null;
}

// Hoehenprofil entlang L (Mittelstreifen), fuer die Fehlersuche
export function topProfile(pts, L, U, R, rc, l0, l1, bins, half) {
  const out = new Array(bins).fill(-Infinity);
  for (const p of pts) {
    const l = p.dot(L);
    if (l < l0 || l > l1 || Math.abs(p.dot(R) - rc) > half) continue;
    const b = Math.min(bins - 1, Math.floor((l - l0) / (l1 - l0) * bins));
    out[b] = Math.max(out[b], p.dot(U));
  }
  return out;
}

// welcher Knochen traegt ein gehaeutetes Mesh hauptsaechlich?
export function dominantBone(mesh) {
  const si = mesh.geometry.attributes.skinIndex, sw = mesh.geometry.attributes.skinWeight;
  if (!si || !mesh.skeleton) return null;
  const sum = new Map();
  for (let i = 0; i < si.count; i++) {
    for (let k = 0; k < 4; k++) {
      const b = si.getComponent(i, k), w = sw.getComponent(i, k);
      if (w > 0) sum.set(b, (sum.get(b) || 0) + w);
    }
  }
  let best = -1, bw = -1;
  for (const [b, w] of sum) if (w > bw) { bw = w; best = b; }
  return best >= 0 ? mesh.skeleton.bones[best] : null;
}

export function findBoneBy(root, pred) {
  let found = null;
  root.traverse((o) => { if (!found && o.isBone && pred(o.name)) found = o; });
  return found;
}
