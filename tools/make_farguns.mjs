// Waffen in den Haenden der anderen Spieler: je Waffe EIN Netz, alle Waffen teilen sich EINE Atlas-Textur (ein Material, ein Shader).
// Vorher bis zu 38 Zeichenaufrufe und 19.000 Dreiecke je Waffe, nachher 1 Aufruf mit rund 2.600 (nah) oder 500 (fern) Dreiecken.
// Lage: Meter, Ursprung im Pistolengriff, Lauf nach -Z, oben +Y (genau wie WeaponManager.gunModel).  Aufruf: node tools/make_farguns.mjs
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTTextureWebP, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier as Simp } from 'meshoptimizer';
import sharp from 'sharp'; import fs from 'node:fs'; import * as THREE from 'three';
import { pistolFrame, project, centroid } from '../src/core/geom.js';
await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, Simp.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const DIR = 'public/assets/models/', SIZE = 2048, NEAR = 2600, FAR = 480;
const FILES = { ak74m: 'ak74m_fjh', g17: 'g17_lod', pp19: 'w_pp19', ar15: 'w_ar15', saiga: 'w_saiga', rpk16: 'w_rpk16', sv98: 'w_sv98', deagle: 'w_deagle' };
const BIG = new Set(['ak74m|Scene_-_Root', 'pp19|pp19a', 'ar15|ar15_1', 'ar15|ar_15_2', 'saiga|mat0.001', 'rpk16|mat0.002', 'sv98|SV_98.002']);
// Atlas: 512er zuerst (Raster), dann 256er
const slots = new Map(); let nb = 0, ns = 0;
const slot = (k) => { if (slots.has(k)) return slots.get(k); let s; if (BIG.has(k)) { s = [(nb % 4) * 512, (nb >> 2) * 512, 512]; nb++; } else { s = [(ns % 8) * 256, 1024 + (ns >> 3) * 256, 256]; ns++; } slots.set(k, s); return s; };
const layers = { col: [], nor: [], arm: [] }, out = new Document(); out.createBuffer(); const scene = out.createScene('farguns');
const mat = out.createMaterial('fargun').setMetallicFactor(1).setRoughnessFactor(1).setDoubleSided(true);
for (const [id, file] of Object.entries(FILES)) {
  const doc = await io.read(DIR + file + '.glb');
  let parts = [];
  for (const n of doc.getRoot().listNodes()) if (n.getMesh()) for (const p of n.getMesh().listPrimitives()) parts.push({ name: n.getName().toLowerCase(), p, m: p.getMaterial(), W: new THREE.Matrix4().fromArray(n.getWorldMatrix()) });
  const pts = (q, step) => { const P = q.p.getAttribute('POSITION'), o = []; for (let i = 0; i < P.getCount(); i += step) o.push(new THREE.Vector3(...P.getElement(i, [])).applyMatrix4(q.W)); return o; };
  let M = new THREE.Matrix4();
  if (id === 'ak74m') {            // wie WeaponManager._akModel
    parts = parts.filter((q) => !/^shell/.test(q.name));
    M = new THREE.Matrix4().makeScale(0.01, 0.01, 0.01).multiply(new THREE.Matrix4().makeTranslation(0.8, 8.65, -15.7));
  } else if (id === 'g17') {       // wie WeaponManager._pistolModel
    const pick = {}; for (const q of parts) { const n = q.name; if (n.includes('slide')) pick.slide = q; else if (n.includes('frame')) pick.frame = q; else if (n.startsWith('mag_full_')) pick.mag = q; else if (n.includes('lens')) pick.lens = q; else if (n.includes('olight')) pick.light = q; }
    const sp = pts(pick.slide, 3), mp = pts(pick.mag, 4), fr = pistolFrame(sp, mp), [l0, l1] = project(sp, fr.L), s = 0.186 / (l1 - l0), g = centroid(mp);
    M = new THREE.Matrix4().makeBasis(fr.R, fr.U, fr.L.clone().negate()).transpose().multiply(new THREE.Matrix4().makeScale(s, s, s)).multiply(new THREE.Matrix4().makeTranslation(-g.x, -g.y, -g.z));
    parts = Object.values(pick);
  }
  const total = parts.reduce((a, q) => a + q.p.getIndices().getCount() / 3, 0), info = [];
  const G = [NEAR, FAR].map(() => ({ pos: [], nor: [], uv: [], idx: [], n: 0 }));
  // alles gemeinsam vereinfachen: so gehen die Dreiecke dorthin, wo man sie sieht
  const key = new Map(), V = { p: [], a: [], uv: [] }, idx = [], v3 = new THREE.Vector3(), n3 = new THREE.Vector3(), used = new Set();
  for (const q of parts) {
    const k = id + '|' + q.m.getName(), [ax, ay, as] = slot(k), X = new THREE.Matrix4().multiplyMatrices(M, q.W), N3 = new THREE.Matrix3().getNormalMatrix(X), flip = X.determinant() < 0;
    if (!used.has(k)) {
      used.add(k);
      const m = q.m, s = as - 4, f = m.getBaseColorFactor();
      const tile = async (tex, fac, bg) => { let im = tex ? sharp(Buffer.from(tex.getImage())).removeAlpha().resize(s, s, { fit: 'fill' }) : sharp({ create: { width: s, height: s, channels: 3, background: bg } }); if (fac) im = im.linear(fac, [0, 0, 0]); return { input: await sharp(await im.png().toBuffer()).extend({ top: 2, bottom: 2, left: 2, right: 2, extendWith: 'copy' }).png().toBuffer(), left: ax, top: ay }; };
      const mr = m.getMetallicRoughnessTexture();
      layers.col.push(await tile(m.getBaseColorTexture(), f.slice(0, 3).map((x) => Math.pow(x, 1 / 2.2)), '#808080'));
      layers.nor.push(await tile(m.getNormalTexture(), null, { r: 128, g: 128, b: 255 }));
      layers.arm.push(await tile(mr, mr ? [1, m.getRoughnessFactor(), m.getMetallicFactor()] : null, { r: 255, g: Math.round(m.getRoughnessFactor() * 255), b: Math.round(m.getMetallicFactor() * 255) }));
    }
    const P = q.p.getAttribute('POSITION'), N = q.p.getAttribute('NORMAL'), T = q.p.getAttribute('TEXCOORD_0'), ix = q.p.getIndices().getArray(), xf = q.m.getBaseColorTextureInfo()?.getExtension('KHR_texture_transform');
    for (let i = 0; i < ix.length; i += 3) {
      const uv = [0, 1, 2].map((c) => { const e = T.getElement(ix[i + c], []); return xf ? e.map((x, d) => x * xf.getScale()[d] + xf.getOffset()[d]) : e; });
      const sh = [0, 1].map((c) => Math.floor((Math.min(uv[0][c], uv[1][c], uv[2][c]) + Math.max(uv[0][c], uv[1][c], uv[2][c])) / 2));
      for (const c of flip ? [0, 2, 1] : [0, 1, 2]) {
        const e = ix[i + c]; v3.fromArray(P.getElement(e, [])).applyMatrix4(X); n3.fromArray(N.getElement(e, [])).applyMatrix3(N3).normalize();
        const u = [0, 1].map((d) => (([ax, ay][d]) + 2 + Math.min(1, Math.max(0, uv[c][d] - sh[d])) * (as - 4)) / SIZE);
        const s = [v3.x, v3.y, v3.z].map((x) => Math.round(x * 20000)).join() + '|' + [n3.x, n3.y, n3.z].map((x) => Math.round(x * 12)).join() + '|' + u.map((x) => Math.round(x * 16384)).join();
        let at = key.get(s); if (at === undefined) { at = V.p.length / 3; key.set(s, at); V.p.push(v3.x, v3.y, v3.z); V.a.push(n3.x, n3.y, n3.z, u[0] * SIZE / as, u[1] * SIZE / as); V.uv.push(...u); }
        idx.push(at);
      }
    }
  }
  const pos = new Float32Array(V.p), att = new Float32Array(V.a), base = new Uint32Array(idx);
  [NEAR, FAR].forEach((goal, l) => {
    let [r] = Simp.simplifyWithAttributes(base, pos, 3, att, 5, [0.25, 0.25, 0.25, 0.35, 0.35], null, goal * 3, l ? 0.06 : 0.01, ['Permissive', 'Prune']);
    if (r.length > goal * 4.5) [r] = Simp.simplifyWithAttributes(base, pos, 3, att, 5, [0.05, 0.05, 0.05, 0.1, 0.1], null, goal * 3, l ? 0.2 : 0.03, ['Permissive', 'Prune']);
    if (l && r.length > goal * 6) [r] = Simp.simplifySloppy(r, pos, 3, null, goal * 3, 0.1);
    const ix = new Uint32Array(r), [remap, unique] = MeshoptEncoder.reorderMesh(ix, true, true);
    const re = (a, k, T) => { const o = new T(unique * k); for (let i = 0; i < remap.length; i++) if (remap[i] !== 0xffffffff) for (let c = 0; c < k; c++) o[remap[i] * k + c] = a[i * k + c]; return o; };
    const nor = new Float32Array(pos.length), buf = out.getRoot().listBuffers()[0]; for (let i = 0; i < pos.length / 3; i++) for (let c = 0; c < 3; c++) nor[i * 3 + c] = att[i * 5 + c];
    const acc = (type, arr, norm = false) => out.createAccessor().setType(type).setArray(arr).setNormalized(norm).setBuffer(buf);
    const prim = out.createPrimitive().setMaterial(mat).setIndices(acc('SCALAR', Uint16Array.from(ix))).setAttribute('POSITION', acc('VEC3', re(pos, 3, Float32Array)))
      .setAttribute('NORMAL', acc('VEC3', Int8Array.from(re(nor, 3, Float32Array), (x) => Math.round(x * 127)), true)).setAttribute('TEXCOORD_0', acc('VEC2', Uint16Array.from(re(new Float32Array(V.uv), 2, Float32Array), (x) => Math.round(x * 65535)), true));
    scene.addChild(out.createNode((l ? 'far_' : 'near_') + id).setMesh(out.createMesh((l ? 'far_' : 'near_') + id).addPrimitive(prim)));
    info.push(ix.length / 3); void G;
  });
  console.log(id.padEnd(7), 'Teile', parts.length, 'Dreiecke', total, '->', info.join(' / '));
}
out.createExtension(EXTTextureWebP).setRequired(true); out.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: 'quantize' });
const atlas = (k, bg, q) => sharp({ create: { width: SIZE, height: SIZE, channels: 3, background: bg } }).composite(layers[k]).webp({ quality: q, effort: 5 }).toBuffer();
const tex = async (k, bg, q) => out.createTexture('fargun_' + k).setMimeType('image/webp').setImage(new Uint8Array(await atlas(k, bg, q)));
mat.setBaseColorTexture(await tex('col', '#303030', 86)).setNormalTexture(await tex('nor', { r: 128, g: 128, b: 255 }, 86)).setMetallicRoughnessTexture(await tex('arm', { r: 255, g: 200, b: 0 }, 80));
await io.write(DIR + 'farguns.glb', out);
if (process.env.BILD) await sharp(await atlas('col', '#303030', 86)).resize(1024).jpeg().toFile('SourceArt/_tmp/farguns.jpg');
console.log('farguns.glb', (fs.statSync(DIR + 'farguns.glb').size / 1024 | 0) + ' KB', 'Plaetze', nb, ns);
