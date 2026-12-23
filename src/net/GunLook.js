import * as THREE from 'three';
import * as BufferGeometryUtils from 'three/addons/utils/BufferGeometryUtils.js';
import { FINISHES } from '../shared/cosmetics.js';
import { noiseTexture } from '../render/NoiseTex.js';

// Waffen-Optik in den Haenden der anderen Spieler: Lack oder Tarnung und die Aufsaetze (Rotpunkt, Schalldaempfer, Vordergriff).
// Ein einziger, kleiner Shader fuer alle Muster (die genauen Muster der eigenen Waffe, Attachments.js, braeuchten je Muster einen eigenen).
const cache = new WeakMap();
const lin = (c) => { const k = new THREE.Color(c); return new THREE.Vector3(k.r, k.g, k.b); };
export function lookMaterial(src, finish) {
  const F = FINISHES[finish | 0];
  if (!F || !finish || !src || !src.isMeshStandardMaterial) return src;
  let by = cache.get(src); if (!by) cache.set(src, by = new Map());
  if (by.has(finish)) return by.get(finish);
  const cols = (F.colors || [F.paint ? F.paint[0] : F.col]).slice(0, 4).map(lin);
  while (cols.length < 4) cols.push(cols[cols.length - 1]);
  const m = src.clone();
  if (F.paint) { m.roughness = Math.min(1, F.paint[1] * 1.3); m.metalness = F.paint[2]; m.metalnessMap = null; m.roughnessMap = null; }
  const u = { tCN: noiseTexture(), uGC: { value: cols }, uGA: { value: F.paint ? 0.97 : F.mode === 4 ? 0.7 : 0.93 }, uGS: { value: 26 / (F.s || 1) } };
  m.userData = { ...src.userData, turboPre: 'gunlook' };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vGP;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvGP = position;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vGP; uniform highp sampler3D tCN; uniform vec3 uGC[4]; uniform float uGA, uGS;')
      .replace('#include <map_fragment>', `#include <map_fragment>
      { vec3 q = vGP * uGS * 0.0625; float a = texture(tCN, q).r, b = texture(tCN, q + vec3(0.37, 0.61, 0.13)).r;
        vec3 k = mix(uGC[0], uGC[1], smoothstep(0.47, 0.53, a)); k = mix(k, uGC[2], smoothstep(0.55, 0.6, b)); k = mix(k, uGC[3], smoothstep(0.62, 0.66, a * 0.6 + b * 0.5));
        diffuseColor.rgb = mix(diffuseColor.rgb, k * (0.35 + 1.6 * dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11))), uGA); }`);
  };
  m.customProgramCacheKey = () => 'gunlook';
  by.set(finish, m);
  return m;
}

// Aufsaetze als EIN Netz je Waffe. res = Ergebnis von Avatars._modelRes, bits: 1 Rotpunkt, 2 Schalldaempfer, 4 Vordergriff
let attMat = null;
export function attachmentMesh(res, bits) {
  bits &= 7;
  if (!bits || !res || !res.frame || !res.muzzle) return null;
  const store = res.attGeo || (res.attGeo = {});
  if (!(bits in store)) {
    const { L, U, R } = res.frame, long = res.kind === 'long', list = [];
    const B = new THREE.Matrix4().makeBasis(R, U, L.clone().negate());       // lokal: +x rechts, +y oben, -z nach vorn
    const put = (g, p) => { const q = g.index ? g.toNonIndexed() : g; q.deleteAttribute('uv'); q.applyMatrix4(new THREE.Matrix4().copy(B).setPosition(p)); list.push(q); };
    const sect = section(res, long ? 0.02 : -0.02, long ? 0.12 : 0.04);
    if (bits & 2) { const g = new THREE.CylinderGeometry(long ? 0.018 : 0.0155, long ? 0.018 : 0.0155, long ? 0.17 : 0.13, 10); g.rotateX(Math.PI / 2); put(g, res.muzzle.clone().addScaledVector(L, long ? 0.08 : 0.06)); }
    if (bits & 1 && sect) {
      const c = L.clone().multiplyScalar(long ? 0.07 : 0.0).addScaledVector(U, sect.top);
      const foot = new THREE.BoxGeometry(0.026, 0.012, long ? 0.05 : 0.036); foot.translate(0, 0.006, 0); put(foot, c);
      const ring = new THREE.CylinderGeometry(0.017, 0.017, long ? 0.036 : 0.016, 10, 1, true); ring.rotateX(Math.PI / 2); ring.translate(0, 0.027, 0); put(ring, c);
    }
    if (bits & 4 && long && res.fore && sect) { const g = new THREE.CylinderGeometry(0.0155, 0.013, 0.085, 8); g.translate(0, -0.055, 0); put(g, res.fore.clone().addScaledVector(L, 0.03)); }
    store[bits] = list.length ? BufferGeometryUtils.mergeGeometries(list, false) : null;
  }
  if (!store[bits]) return null;
  attMat = attMat || new THREE.MeshStandardMaterial({ color: 0x1b1c1e, roughness: 0.5, metalness: 0.5, side: THREE.DoubleSide });
  const m = new THREE.Mesh(store[bits], attMat);
  m.castShadow = false; m.frustumCulled = false;
  return m;
}
// Oberkante der Waffe im Abschnitt a..b Meter vor dem Griff
function section(res, a, b) {
  const v = new THREE.Vector3(), { L, U, R } = res.frame; let top = -1;
  for (const p of res.meshes.slice(0, res.lod ? 1 : undefined)) {
    const P = p.geometry.attributes.position, st = Math.max(1, Math.floor(P.count / 1500));
    for (let i = 0; i < P.count; i += st) { v.fromBufferAttribute(P, i).applyMatrix4(p.matrix); const l = v.dot(L); if (l > a && l < b && Math.abs(v.dot(R)) < 0.014) top = Math.max(top, v.dot(U)); }
  }
  return top > -1 ? { top } : null;
}
