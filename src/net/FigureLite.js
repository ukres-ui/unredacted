import * as THREE from 'three';
import * as BufferGeometryUtils from 'three/addons/utils/BufferGeometryUtils.js';
import { short } from '../core/groundFit.js';
import { CLOTH_GLSL } from './Outfit.js';
import { noiseTexture } from '../render/NoiseTex.js';

// Figur fuer PCs ohne Grafikkarte: ein einziges Netz mit einer Atlas-Textur (tools/make_figures.mjs), drei Detailstufen.
// Ein Zeichenaufruf statt zehn. Teile ausblenden (Helm, Brille ...), umfaerben, Tarnmuster und Armbinden laufen ueber Zahlen im Shader:
// jeder Eckpunkt kennt sein Teil (_part). Alle Figuren teilen sich ein Shader-Programm.
export const PARTS = ['uniform', 'helmet', 'mask', 'pouch', 'gloves', 'boots', 'face', 'nvg', 'extra', 'eyes'];   // wie in make_figures.mjs
const BAND = 10, NP = 11;
const NR = 8;
// Platz im Atlas (x, y, Kante; 2048er Bild), fuer die mittlere Farbe je Teil
const SLOT = { uniform: [0, 0, 1024], helmet: [1024, 1024, 1024], boots: [1024, 0, 512], pouch: [1536, 0, 512], gloves: [1536, 512, 512], mask: [512, 1024, 512] };

const GLSL = CLOTH_GLSL.replace(/uUse\[4\]/, `uUse[${NR}]`).replace(/uFam\[4\]/, `uFam[${NR}]`).replace(/uSc\[4\]/, `uSc[${NR}]`).replace(/uNorm\[4\]/, `uNorm[${NR}]`).replace(/uCol\[16\]/, `uCol[${NR * 4}]`);

function makeUniforms() {
  const u = { tCN: noiseTexture(), uUse: { value: new Array(NR).fill(0) }, uFam: { value: new Array(NR).fill(0) }, uSc: { value: new Array(NR).fill(1) }, uNorm: { value: new Array(NR).fill(4) }, uCol: { value: [] },
    uHide: { value: new Array(NP).fill(0) }, uTint: { value: [] }, uBand: { value: new THREE.Color(1, 1, 1) }, uX: { value: 0 } };
  for (let i = 0; i < NR * 4; i++) u.uCol.value.push(new THREE.Vector3(0.3, 0.3, 0.3));
  for (let i = 0; i < NP; i++) u.uTint.value.push(new THREE.Vector3(1, 1, 1));
  return u;
}

function patch(m, u) {
  m.userData.turboPre = 'figur';
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\nattribute float _part; uniform float uHide[${NP}]; varying float vPart; varying vec3 vCP;`)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPart = _part; vCP = position;')
      .replace('#include <fog_vertex>', '#include <fog_vertex>\nif (uHide[int(_part + 0.5)] > 0.5) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);');   // ausgeblendet: Dreieck faellt auf einen Punkt ausserhalb
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vCP; varying float vPart; uniform vec3 uTint[${NP}]; uniform vec3 uBand; uniform float uX;\n` + GLSL)
      .replace('#include <map_fragment>', `#include <map_fragment>
      int pt = int(vPart + 0.5);
      diffuseColor.rgb *= uTint[pt];
      int rg = -1;
      if (pt == 0) rg = vCP.z < -0.0175 ? 2 : (vCP.z > 0.11 && vCP.z < 0.65 && abs(vCP.x) < 0.2225 ? 1 : 0);
      else if (pt < 6) rg = pt + 2;
      else if (pt == 8 && uX > 0.5) rg = 5;
      if (rg >= 0) { if (uUse[rg] > 0.5) diffuseColor.rgb = clothRegion(rg, dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114))); }`)
      .replace('#include <dithering_fragment>', '#include <dithering_fragment>\nif (vPart > 9.5) gl_FragColor = vec4(pow(uBand, vec3(0.4545)), 1.0);');   // Armbinde: unbeleuchtet, auch im Dunkeln lesbar
  };
  m.customProgramCacheKey = () => 'figur';
}

// mittlere Farbe je Teil aus dem Atlas (fuer den Helligkeitsabgleich der Muster), wie Outfit.meanColor
function averages(tex) {
  const out = {};
  try {
    const c = document.createElement('canvas'); c.width = c.height = 24;
    const x = c.getContext('2d', { willReadFrequently: true }), img = tex.image, f = img.width / 2048;
    const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    for (const [k, [sx, sy, s]] of Object.entries(SLOT)) {
      x.drawImage(img, sx * f, sy * f, s * f, s * f, 0, 0, 24, 24);
      const d = x.getImageData(0, 0, 24, 24).data; let r = 0, g = 0, b = 0;
      for (let i = 0; i < d.length; i += 4) { r += lin(d[i]); g += lin(d[i + 1]); b += lin(d[i + 2]); }
      const n = d.length / 4; out[k] = (r * 0.299 + g * 0.587 + b * 0.114) / n;
    }
  } catch (e) { /* Standardwert */ }
  return out;
}

// Armbinden fest ins Netz einbauen (je Oberarm ein Ring, haengt mit vollem Gewicht am Armknochen)
function bandGeometry(mesh, B) {
  const list = [], sk = mesh.skeleton, g = mesh.geometry, si = g.attributes.skinIndex, sw = g.attributes.skinWeight, p = new THREE.Vector3(), s = new THREE.Vector3(), q = new THREE.Quaternion(), t = new THREE.Vector3();
  for (const side of ['Left', 'Right']) {
    const bone = B[side + 'Arm'], child = B[side + 'ForeArm'], bi = sk.bones.indexOf(bone);
    if (bi < 0 || !child) continue;
    bone.matrixWorld.decompose(t, q, s);
    const k = s.x || 0.01, len = child.position.length(), rot = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), child.position.clone().normalize()), inv = rot.clone().invert();
    const M = sk.boneInverses[bi], X = [], Z = [];
    for (let i = 0; i < si.count; i++) {
      let w = 0; for (let c = 0; c < 4; c++) if (si.getComponent(i, c) === bi) w += sw.getComponent(i, c);
      if (w < 0.5) continue;
      p.fromBufferAttribute(g.attributes.position, i).applyMatrix4(M).applyQuaternion(inv);
      if (Math.abs(p.y - len * 0.5) < len * 0.14) { X.push(p.x); Z.push(p.z); }
    }
    const span = (a) => { if (a.length < 12) return [0, 0.076 / k]; a.sort((u, v) => u - v); const n = a.length, lo = a[Math.floor(n * 0.03)], hi = a[Math.ceil(n * 0.97) - 1]; return [(lo + hi) / 2, (hi - lo) / 2 * 1.07]; };
    const [cx, rx] = span(X), [cz, rz] = span(Z);
    const cyl = new THREE.CylinderGeometry(1, 1, 1, 14, 1, true);
    const pos = new THREE.Vector3(cx, 0, cz).applyQuaternion(rot).addScaledVector(child.position, 0.5);
    cyl.applyMatrix4(new THREE.Matrix4().compose(pos, rot, new THREE.Vector3(rx, 0.05 / k, rz)).premultiply(M.clone().invert()));
    const n = cyl.attributes.position.count, J = new Uint16Array(n * 4), W = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) { J[i * 4] = bi; W[i * 4] = 1; }
    cyl.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
    cyl.setAttribute('skinIndex', new THREE.BufferAttribute(J, 4)); cyl.setAttribute('skinWeight', new THREE.BufferAttribute(W, 4));
    cyl.setAttribute('_part', new THREE.BufferAttribute(new Float32Array(n).fill(BAND), 1));
    list.push(cyl);
  }
  return list;
}
// gepackte Werte (Int16, Int8 ...) in Float umrechnen, damit sich die Netze zusammenfuegen lassen
function unpack(g) {
  const o = new THREE.BufferGeometry();
  for (const [k, n, T] of [['position', 3, Float32Array], ['normal', 3, Float32Array], ['uv', 2, Float32Array], ['skinIndex', 4, Uint16Array], ['skinWeight', 4, Float32Array], ['_part', 1, Float32Array]]) {
    const a = g.attributes[k], out = new T(a.count * n);
    for (let i = 0; i < a.count; i++) for (let c = 0; c < n; c++) out[i * n + c] = a.getComponent(i, c);
    o.setAttribute(k, new THREE.BufferAttribute(out, n));
  }
  o.setIndex(new THREE.BufferAttribute(new Uint32Array(g.index.array), 1));
  return o;
}

// einmal nach dem Laden: Armbinden einbauen, Farben messen
export function prepareLite(gltf) {
  const B = {}, lods = [];
  gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse((o) => { if (o.isBone) B[short(o.name)] = o; if (o.isSkinnedMesh && /^fig_lod/.test(o.name)) lods.push(o); });
  lods.sort((a, b) => a.name.localeCompare(b.name));
  if (!lods.length) throw new Error('fig_lod fehlt');
  const bands = bandGeometry(lods[0], B), src = lods[0].material;
  for (const m of lods) {
    const parts = [unpack(m.geometry), ...bands.map((g) => g.clone())];
    const geo = BufferGeometryUtils.mergeGeometries(parts, false);
    geo.computeBoundingSphere(); m.geometry = geo;
  }
  return { avg: averages(src.map), tint: (src.userData && src.userData.tint) || [], src };
}

// Einstellungen einer einzelnen Figur
export class LiteLook {
  constructor(info, kit) {
    this.info = info; this.u = makeUniforms();
    this.extraIsPouch = kit !== 'B';      // Figur A: "extra" sind Taschen (mit umfaerben), Figur B: Magazine (bleiben)
    this.u.uX.value = this.extraIsPouch ? 1 : 0;
    PARTS.forEach((p, i) => { const t = info.tint[i]; if (t) this.u.uTint.value[i].set(t[0], t[1], t[2]); });
    const s = info.src, m = this.material = new THREE.MeshStandardMaterial({ map: s.map, normalMap: s.normalMap, roughnessMap: s.roughnessMap, metalnessMap: s.metalnessMap, roughness: 1, metalness: 1, side: THREE.DoubleSide });
    m.name = 'figur'; m.forceSinglePass = true;
    patch(m, this.u);
  }
  norm(part) { return 1 / Math.max(0.02, this.info.avg[part] ?? 0.2); }
  show(part, on) {
    const h = this.u.uHide.value, v = on ? 0 : 1;
    if (part === 'pouch') { h[PARTS.indexOf('pouch')] = v; if (this.extraIsPouch) h[PARTS.indexOf('extra')] = v; } else { const i = PARTS.indexOf(part); if (i >= 0) h[i] = v; }
  }
  skin(r, g, b) { const t = this.info.tint[6] || [1, 1, 1]; this.u.uTint.value[6].set(t[0] * r, t[1] * g, t[2] * b); }
  band(c) { this.u.uBand.value.copy(c); }
}
