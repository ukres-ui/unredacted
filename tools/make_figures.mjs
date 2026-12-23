// Figuren fuer PCs ohne Grafikkarte: alle Teile (Uniform, Helm, Stiefel ...) zu EINEM Netz mit EINER Atlas-Textur verschmelzen, dazu drei Detailstufen.
// Vorher: 9 bis 10 Zeichenaufrufe und 41.000 bis 61.000 Dreiecke je Figur, 29 Texturen. Nachher: 1 Zeichenaufruf, rund 12.000 / 4.000 / 1.300 Dreiecke, 3 Texturen.
// Skelett und Bewegungen bleiben unveraendert. Welches Teil ein Eckpunkt ist, steht im Attribut _PART (Reihenfolge: PARTS).
// Aufruf: node tools/make_figures.mjs   -> public/assets/models/fig_a.glb, fig_b.glb, fig_p.glb
import { NodeIO, PropertyType } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTTextureWebP } from '@gltf-transform/extensions';
import { prune, dedup, meshopt } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier as Simp } from 'meshoptimizer';
import sharp from 'sharp'; import fs from 'node:fs';
await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, Simp.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const DIR = 'public/assets/models/', SIZE = 2048;
// Teil -> Platz im Atlas [x, y, Kante]; Nummer = Platz in dieser Liste (muss zu src/net/FigureLite.js passen)
const PARTS = ['uniform', 'helmet', 'mask', 'pouch', 'gloves', 'boots', 'face', 'nvg', 'extra', 'eyes'];
const SLOT = { uniform: [0, 0, 1024], helmet: [1024, 1024, 1024], boots: [1024, 0, 512], pouch: [1536, 0, 512], extra: [1024, 512, 512], gloves: [1536, 512, 512], face: [0, 1024, 512], mask: [512, 1024, 512], nvg: [0, 1536, 512], eyes: [512, 1536, 512] };
const NAME = { uniform: 'uniform', helmet: 'helmet', mask: 'mask', pouch: 'pouch', 'pouch.002': 'pouch', gloves: 'gloves', boots: 'boots', face: 'face', night_vis_goggles: 'nvg', 'lambert1.003': 'extra', Magazine: 'extra', eyes: 'eyes' };
const FIG = {   // Dreiecke je Stufe (nah, ab 8 m, ab 22 m)
  uniform: [4300, 1800, 700], helmet: [1900, 520, 170], mask: [600, 110, 40], pouch: [1700, 480, 130], gloves: [500, 130, 40], boots: [1100, 300, 100], face: [800, 200, 50], nvg: [1200, 300, 60], extra: [1300, 330, 60], eyes: [260, 0, 0],
};
// eigener Koerper beim Hinunterschauen: nur eine Stufe, ohne Kopf und Haende (die blendet PlayerBody.js ohnehin aus)
const BODY = { uniform: [3200], boots: [1500], pouch: [1200], extra: [1100] };
const ERR = [0.012, 0.03, 0.08];

async function run(src, out, GOAL = FIG) {
  const doc = await io.read(DIR + src), root = doc.getRoot();
  const layers = { col: [], nor: [], arm: [] }, info = {};
  const lods = [0, 1, 2].map(() => ({ pos: [], nor: [], uv: [], j: [], w: [], part: [], idx: [], n: 0 }));
  let node = null, posType = null;
  for (const n of root.listNodes()) {
    const mesh = n.getMesh(); if (!mesh || !n.getSkin()) continue;
    node = node || n;
    for (const p of mesh.listPrimitives()) {
      const m = p.getMaterial(), name = NAME[m.getName()]; if (name && !GOAL[name]) continue; if (!name) { console.log('unbekannt', m.getName()); continue; }
      const id = PARTS.indexOf(name), [ax, ay, as] = SLOT[name];
      const A = (k) => p.getAttribute(k), P = A('POSITION'), N = A('NORMAL'), T = A('TEXCOORD_0'), J = A('JOINTS_0'), W = A('WEIGHTS_0');
      posType = P.getArray().constructor;
      const ix = p.getIndices() ? p.getIndices().getArray() : Uint32Array.from({ length: P.getCount() }, (_, i) => i);
      // Eckpunkte neu verschweissen; Texturkacheln (uv ueber 1) dreiecksweise in den Bereich 0..1 holen
      const key = new Map(), v = { p: [], a: [], uv: [], j: [], w: [] }, idx = [], e2 = [0, 0], e3 = [0, 0, 0], e4 = [0, 0, 0, 0];
      for (let i = 0; i < ix.length; i += 3) {
        const uv = [0, 1, 2].map((k) => T.getElement(ix[i + k], e2).slice()), sh = [0, 1].map((c) => Math.floor((uv[0][c] + uv[1][c] + uv[2][c]) / 3));
        for (let k = 0; k < 3; k++) {
          const q = ix[i + k], ps = P.getElement(q, e3).slice(), ns = N.getElement(q, e3).slice(), js = J.getElement(q, e4).slice(), ws = W.getElement(q, e4).slice();
          const u = [uv[k][0] - sh[0], uv[k][1] - sh[1]];
          const s = [...ps.map((x) => Math.round(x * 32767)), ...ns.map((x) => Math.round(x * 24)), ...u.map((x) => Math.round(x * 4096)), ...js, ...ws.map((x) => Math.round(x * 100))].join();
          let at = key.get(s);
          if (at === undefined) { at = v.p.length / 3; key.set(s, at); v.p.push(...ps); v.a.push(...ns, ...u); v.uv.push(...u); v.j.push(...js); v.w.push(...ws); }
          idx.push(at);
        }
      }
      const pos = new Float32Array(v.p), att = new Float32Array(v.a), base = new Uint32Array(idx);
      const scale = Simp.getScale(pos, 3);
      info[name] = [ix.length / 3, v.p.length / 3];
      for (let l = 0; l < 3; l++) {
        const goal = GOAL[name][l]; if (!goal) continue;
        let r = base;
        if (goal * 3 < base.length) [r] = Simp.simplifyWithAttributes(base, pos, 3, att, 5, [0.35, 0.35, 0.35, 0.6, 0.6], null, goal * 3, ERR[l], l ? ['Permissive', 'Prune'] : ['Permissive']);
        if (l && r.length > goal * 4) { const [s] = Simp.simplifySloppy(r.length ? r : base, pos, 3, null, goal * 3, 0.1); if (l === 2 && s.length > 12) r = s; }
        info[name].push(r.length / 3); void scale;
        const L = lods[l], map = new Map();
        for (const q of r) {
          let at = map.get(q);
          if (at === undefined) {
            at = L.n++; map.set(q, at);
            L.pos.push(pos[q * 3], pos[q * 3 + 1], pos[q * 3 + 2]); L.nor.push(att[q * 5], att[q * 5 + 1], att[q * 5 + 2]);
            L.uv.push((ax + 2 + v.uv[q * 2] * (as - 4)) / SIZE, (ay + 2 + v.uv[q * 2 + 1] * (as - 4)) / SIZE);
            for (let c = 0; c < 4; c++) { L.j.push(v.j[q * 4 + c]); L.w.push(v.w[q * 4 + c]); }
            L.part.push(id);
          }
          L.idx.push(at);
        }
      }
      // Texturen in den Atlas; feste Faktoren gleich einrechnen (Metall, Rauheit). Die Grundfarbe bleibt als Zahl (Outfit faerbt damit um)
      const tile = async (tex, fac, dflt) => {
        const s = as - 4;
        let im = tex ? sharp(Buffer.from(tex.getImage())).removeAlpha().resize(s, s, { kernel: 'lanczos3' }) : sharp({ create: { width: s, height: s, channels: 3, background: dflt } });
        if (fac) im = im.linear(fac, [0, 0, 0]);
        const b = await im.png().toBuffer();
        return { input: await sharp(b).extend({ top: 2, bottom: 2, left: 2, right: 2, extendWith: 'copy' }).png().toBuffer(), left: ax, top: ay };
      };
      const mr = m.getMetallicRoughnessTexture();
      layers.col.push(await tile(m.getBaseColorTexture(), null, '#808080'));
      layers.nor.push(await tile(m.getNormalTexture(), null, { r: 128, g: 128, b: 255 }));
      layers.arm.push(await tile(mr, mr ? [1, m.getRoughnessFactor(), m.getMetallicFactor()] : null, { r: 255, g: Math.round(m.getRoughnessFactor() * 255), b: 0 }));
      (info._tint = info._tint || {})[name] = m.getBaseColorFactor().slice(0, 3).map((x) => +x.toFixed(3));
    }
  }
  const atlas = async (k, bg, q) => sharp({ create: { width: SIZE, height: SIZE, channels: 3, background: bg } }).composite(layers[k]).webp({ quality: q, effort: 5 }).toBuffer();
  doc.createExtension(EXTTextureWebP).setRequired(true);
  const tex = async (k, bg, q) => doc.createTexture('fig_' + k).setMimeType('image/webp').setImage(new Uint8Array(await atlas(k, bg, q)));
  const mat = doc.createMaterial('figure').setMetallicFactor(1).setRoughnessFactor(1).setDoubleSided(true)
    .setBaseColorTexture(await tex('col', '#404040', 88)).setNormalTexture(await tex('nor', { r: 128, g: 128, b: 255 }, 88)).setMetallicRoughnessTexture(await tex('arm', { r: 255, g: 230, b: 0 }, 82));
  const buf = root.listBuffers()[0], skin = node.getSkin(), par = node.getParentNode() || root.listScenes()[0];
  const old = root.listNodes().filter((n) => n.getMesh());
  lods.forEach((L, l) => {
    if (!L.n) return;
    let ix = new Uint32Array(L.idx);
    const [remap, unique] = MeshoptEncoder.reorderMesh(ix, true, true);
    const re = (a, k, T) => { const o = new T(unique * k); for (let i = 0; i < L.n; i++) for (let c = 0; c < k; c++) o[remap[i] * k + c] = a[i * k + c]; return o; };
    const acc = (type, arr, norm = false) => doc.createAccessor().setType(type).setArray(arr).setNormalized(norm).setBuffer(buf);
    const q16 = Int16Array.from(re(L.pos, 3, Float32Array), (x) => Math.round(Math.max(-1, Math.min(1, x)) * 32767));
    const isQ = posType === Int16Array;
    const prim = doc.createPrimitive().setMaterial(mat).setIndices(acc('SCALAR', unique < 65536 ? Uint16Array.from(ix) : ix))
      .setAttribute('POSITION', isQ ? acc('VEC3', q16, true) : acc('VEC3', re(L.pos, 3, Float32Array)))
      .setAttribute('NORMAL', acc('VEC3', Int8Array.from(re(L.nor, 3, Float32Array), (x) => Math.round(x * 127)), true))
      .setAttribute('TEXCOORD_0', acc('VEC2', Uint16Array.from(re(L.uv, 2, Float32Array), (x) => Math.round(x * 65535)), true))
      .setAttribute('JOINTS_0', acc('VEC4', re(L.j, 4, Uint8Array)))
      .setAttribute('WEIGHTS_0', acc('VEC4', Uint8Array.from(re(L.w, 4, Float32Array), (x) => Math.round(x * 255)), true))
      .setAttribute('_PART', acc('SCALAR', re(L.part, 1, Uint8Array)));
    const nn = doc.createNode('fig_lod' + l).setMesh(doc.createMesh('fig_lod' + l).addPrimitive(prim)).setSkin(skin);
    nn.setTranslation(node.getTranslation()).setRotation(node.getRotation()).setScale(node.getScale());
    par.addChild(nn);
    console.log(out, 'Stufe', l, 'Dreiecke', ix.length / 3, 'Eckpunkte', unique);
  });
  for (const n of old) n.dispose();
  await doc.transform(prune({ keepAttributes: true, keepLeaves: true, propertyTypes: [PropertyType.MESH, PropertyType.PRIMITIVE, PropertyType.MATERIAL, PropertyType.TEXTURE, PropertyType.ACCESSOR] }), dedup());
  for (const e of root.listExtensionsUsed()) if (/transmission|specular|emissive/.test(e.extensionName)) e.dispose();
  mat.setExtras({ tint: PARTS.map((n) => info._tint[n] || [1, 1, 1]) });
  doc.createExtension((await import('@gltf-transform/extensions')).EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: 'quantize' });
  await io.write(DIR + out, doc);
  console.log(info, (fs.statSync(DIR + out).size / 1024 | 0) + ' KB');
  if (process.env.BILD) await sharp(await atlas('col', '#404040', 88)).resize(1024).jpeg().toFile('SourceArt/_tmp/' + out + '.jpg');
}
void meshopt;
await Promise.all([run('enemy_operator.glb', 'fig_a.glb'), run('opfor_operator.glb', 'fig_b.glb'), run('player_body.glb', 'fig_p.glb', BODY)]);
