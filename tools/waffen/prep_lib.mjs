// Gemeinsame Hilfen: Waffenmodell einlesen, in ein einheitliches Maß/Koordinatensystem bringen (Lauf nach -Z, oben +Y, rechts +X, Meter).
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';

export async function makeIO() {
  await MeshoptDecoder.ready; await MeshoptEncoder.ready;
  return new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
}

const mul = (a, b) => { // 4x4 spaltenweise (glTF)
  const o = new Array(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return o;
};
export const worldMatrix = (node) => node.getWorldMatrix();

// spec: { fwd:[x,y,z], up:[x,y,z], scale, origin:[x,y,z] (Quellkoordinaten, vor dem Skalieren) }
export function canonMatrix(spec) {
  const f = norm(spec.fwd), u = norm(spec.up);
  const r = cross(f, u);
  const s = spec.scale ?? 1;
  const o = spec.origin || [0, 0, 0];
  // c = S * [r; u; -f] * (p - o)
  const R = [[r[0], r[1], r[2]], [u[0], u[1], u[2]], [-f[0], -f[1], -f[2]]];
  return { R, s, o, apply: (p) => { const d = [p[0] - o[0], p[1] - o[1], p[2] - o[2]]; return R.map((row) => (row[0] * d[0] + row[1] * d[1] + row[2] * d[2]) * s); }, applyDir: (n) => R.map((row) => row[0] * n[0] + row[1] * n[1] + row[2] * n[2]) };
}
const norm = (v) => { const l = Math.hypot(...v); return v.map((x) => x / l); };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

// alle Teile (Mesh-Knoten) mit Weltmatrix; liefert Geometrie in Quellwelt
export function collectParts(doc) {
  const parts = [];
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh(); if (!mesh) continue;
    const W = worldMatrix(node);
    const prims = [];
    for (const prim of mesh.listPrimitives()) {
      const pa = prim.getAttribute('POSITION'); if (!pa) continue;
      const n = pa.getCount();
      const pos = new Float32Array(n * 3), nrm = new Float32Array(n * 3), uv = new Float32Array(n * 2);
      const v = [0, 0, 0];
      const na = prim.getAttribute('NORMAL'), ua = prim.getAttribute('TEXCOORD_0');
      for (let i = 0; i < n; i++) {
        pa.getElement(i, v);
        pos[i * 3] = W[0] * v[0] + W[4] * v[1] + W[8] * v[2] + W[12];
        pos[i * 3 + 1] = W[1] * v[0] + W[5] * v[1] + W[9] * v[2] + W[13];
        pos[i * 3 + 2] = W[2] * v[0] + W[6] * v[1] + W[10] * v[2] + W[14];
        if (na) { na.getElement(i, v); // Normale: Rotation/Skalierung (Näherung: ohne Inverse-Transponierte, Skalierung ist hier einheitlich)
          const x = W[0] * v[0] + W[4] * v[1] + W[8] * v[2], y = W[1] * v[0] + W[5] * v[1] + W[9] * v[2], z = W[2] * v[0] + W[6] * v[1] + W[10] * v[2];
          const l = Math.hypot(x, y, z) || 1; nrm[i * 3] = x / l; nrm[i * 3 + 1] = y / l; nrm[i * 3 + 2] = z / l; }
        if (ua) { ua.getElement(i, v); uv[i * 2] = v[0]; uv[i * 2 + 1] = v[1]; }
      }
      const ia = prim.getIndices();
      const idx = ia ? Uint32Array.from(ia.getArray()) : Uint32Array.from({ length: n }, (_, i) => i);
      prims.push({ pos, nrm, uv, idx, material: prim.getMaterial(), hasUV: !!ua });
    }
    parts.push({ node, name: node.getName(), meshName: mesh.getName(), prims });
  }
  return parts;
}

export function bboxOf(prims, C) {
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (const p of prims) for (let i = 0; i < p.pos.length; i += 3) {
    const c = C.apply([p.pos[i], p.pos[i + 1], p.pos[i + 2]]);
    for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], c[k]); mx[k] = Math.max(mx[k], c[k]); }
  }
  return { mn, mx };
}
