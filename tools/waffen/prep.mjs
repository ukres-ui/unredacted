// Waffenmodell fürs Spiel aufbereiten: einheitliche Ausrichtung (Lauf nach -Z, oben +Y), Meter, Ursprung im Griff,
// Teile nach Rollen getrennt (body, mag, bolt/slide, trigger), unbenutzte Teile entfernt, Texturen 1K webp, meshopt.
// Aufruf: node tools/waffen/prep.mjs <id> [<id> ...]   ->  public/assets/models/w_<id>.glb
import fs from 'node:fs';
import { prune, dedup, quantize, meshopt, weld, simplify } from '@gltf-transform/functions';
import { makeIO, collectParts, canonMatrix, bboxOf } from './prep_lib.mjs';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import { SPECS } from './specs.mjs';

const io = await makeIO();
for (const id of process.argv.slice(2)) {
  const S = SPECS[id]; if (!S) { console.log('unbekannt', id); continue; }
  const doc = await io.read(S.src);
  const root = doc.getRoot();
  const parts = collectParts(doc);
  const C = canonMatrix({ fwd: S.fwd, up: S.up, scale: S.scale });
  const G = S.grip; // kanonisch (l,u,r) -> Verschiebung in (x=r, y=u, z=-l)
  const shift = [-(G[2] || 0), -G[1], G[0]];
  const roleOf = (name) => { for (const [re, role] of S.roles) if (re.test(name)) return role; return 'body'; };
  // alte Szene leeren
  const scene = root.getDefaultScene() || root.listScenes()[0];
  for (const n of root.listNodes()) { if (n.getMesh()) { /* bleibt bis prune */ } }
  for (const ch of [...scene.listChildren()]) scene.removeChild(ch);
  const buffer = root.listBuffers()[0];
  const groups = {}; // rolle -> material -> {pos,nrm,uv,idx}
  const stats = {};
  for (const p of parts) {
    const role = roleOf(p.name);
    if (role === 'drop') continue;
    for (const q of p.prims) {
      const g = ((groups[role] ||= new Map()).get(q.material) || (() => { const o = { pos: [], nrm: [], uv: [], idx: [], base: 0 }; groups[role].set(q.material, o); return o; })());
      // Normalen gegen die Dreieckswicklung prüfen: zeigen sie (fast) nie in Richtung der Wicklung, sind sie falsch herum -> umdrehen
      const tp = [], tn = [];
      for (let i = 0; i < q.pos.length; i += 3) {
        const c = C.apply([q.pos[i], q.pos[i + 1], q.pos[i + 2]]); tp.push(c);
        tn.push(C.applyDir([q.nrm[i], q.nrm[i + 1], q.nrm[i + 2]]));
      }
      let agree = 0, nt = 0;
      const step = Math.max(1, Math.floor(q.idx.length / 3 / 600));
      for (let t = 0; t < q.idx.length / 3; t += step) {
        const a = tp[q.idx[t * 3]], b = tp[q.idx[t * 3 + 1]], c2 = tp[q.idx[t * 3 + 2]], na = tn[q.idx[t * 3]];
        const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [c2[0] - a[0], c2[1] - a[1], c2[2] - a[2]];
        const gx = e1[1] * e2[2] - e1[2] * e2[1], gy = e1[2] * e2[0] - e1[0] * e2[2], gz = e1[0] * e2[1] - e1[1] * e2[0];
        nt++; if (gx * na[0] + gy * na[1] + gz * na[2] > 0) agree++;
      }
      const sign = nt && agree / nt < 0.3 ? -1 : 1;
      if (sign < 0) console.log('  Normalen umgedreht:', p.name);
      for (let i = 0; i < tp.length; i++) {
        const c = tp[i], nn = tn[i];
        g.pos.push(c[0] + shift[0], c[1] + shift[1], c[2] + shift[2]);
        g.nrm.push(sign * nn[0], sign * nn[1], sign * nn[2]);
      }
      for (let i = 0; i < q.uv.length; i++) g.uv.push(q.uv[i]);
      for (let i = 0; i < q.idx.length; i++) g.idx.push(q.idx[i] + g.base);
      g.base += q.pos.length / 3;
      stats[role] = (stats[role] || 0) + q.idx.length / 3;
    }
  }
  for (const [role, mats] of Object.entries(groups)) {
    const mesh = doc.createMesh(role);
    for (const [mat, g] of mats) {
      const prim = doc.createPrimitive().setMaterial(mat)
        .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(g.pos)).setBuffer(buffer))
        .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(new Float32Array(g.nrm)).setBuffer(buffer))
        .setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(new Float32Array(g.uv)).setBuffer(buffer))
        .setIndices(doc.createAccessor().setType('SCALAR').setArray(g.base > 65535 ? new Uint32Array(g.idx) : new Uint16Array(g.idx)).setBuffer(buffer));
      mesh.addPrimitive(prim);
      if (mat && /BLEND/.test(mat.getAlphaMode())) mat.setAlphaMode('MASK').setAlphaCutoff(0.4);
      if (mat) mat.setDoubleSided(false);
    }
    const node = doc.createNode(role).setMesh(mesh);
    scene.addChild(node);
  }
  // Anschlusspunkte relativ zum Griff. Höhen von Kimme/Korn/Schiene aus dem Modell holen (höchster Punkt nahe der Mittellinie).
  const all0 = Object.entries(groups).filter(([r]) => r !== 'mag').flatMap(([, m]) => [...m.values()]);
  // Punkte in kanonischen Koordinaten VOR der Verschiebung: l = -(z - shift z) usw. -> aus den geschriebenen Daten zurückrechnen
  const topAt = (l, win = 0.008, rwin = 0.006) => {
    let best = -Infinity, rs = 0, n = 0;
    const rc = G[2] || 0;
    for (const g of all0) for (let i = 0; i < g.pos.length; i += 3) {
      const la = -(g.pos[i + 2] - shift[2]), ua = g.pos[i + 1] - shift[1], ra = g.pos[i] - shift[0];
      if (Math.abs(la - l) > win || Math.abs(ra - rc) > rwin) continue;
      if (ua > best) { best = ua; }
    }
    return best;
  };
  const sock = {};
  const put = (k, v) => { sock[k] = [+(v[0] - G[0]).toFixed(4), +(v[1] - G[1]).toFixed(4), +((v[2] || 0) - (G[2] || 0)).toFixed(4)]; };
  for (const [k, v] of Object.entries(S.sockets || {})) put(k, v);
  const rc = G[2] || 0;
  if (S.sights) {
    if (S.sights.rear != null) { const u = topAt(S.sights.rear, 0.012); put('rear', [S.sights.rear, u, rc]); }
    if (S.sights.front != null) { const u = topAt(S.sights.front, 0.008, 0.004); put('front', [S.sights.front, u, rc]); }
  }
  let buis = null;
  if (S.buis) { put('rear', [S.buis.l, S.buis.top, rc]); buis = { type: S.buis.type, base: [+(S.buis.l - G[0]).toFixed(4), +(S.buis.base - G[1]).toFixed(4), 0], height: +(S.buis.top - S.buis.base).toFixed(4) }; }
  for (const [k, l] of Object.entries(S.rails || {})) { const u = topAt(l, 0.02, 0.012); if (k === 'under') { put(k, [l, S.sockets?.fore ? S.sockets.fore[1] : u, rc]); } else put(k, [l, u, rc]); }
  // Mündung = vorderster Punkt aller Teile, Mitte der Höhe/Seite der vordersten 8 mm
  const all = Object.values(groups).flatMap((m) => [...m.values()]);
  let zmin = Infinity; for (const g of all) for (let i = 2; i < g.pos.length; i += 3) zmin = Math.min(zmin, g.pos[i]);
  let sy = 0, sx = 0, n = 0; for (const g of all) for (let i = 0; i < g.pos.length; i += 3) if (g.pos[i + 2] < zmin + 0.008) { sx += g.pos[i]; sy += g.pos[i + 1]; n++; }
  sock.muzzle = [+(-zmin).toFixed(4), +(sy / n).toFixed(4), +(sx / n).toFixed(4)];
  let zmax = -Infinity; for (const g of all) for (let i = 2; i < g.pos.length; i += 3) zmax = Math.max(zmax, g.pos[i]);
  scene.setExtras({ id, kind: S.kind, length: +(-zmin + zmax).toFixed(4), back: +(-zmax).toFixed(4), sockets: sock, buis, roles: Object.keys(groups) });
  // Materialien ohne Metall-Rauheits-Textur: Metall voll wirkt dunkelgrau -> abmildern
  for (const m of doc.getRoot().listMaterials()) if (!m.getMetallicRoughnessTexture() && m.getMetallicFactor() > 0.8) { m.setMetallicFactor(0.6); m.setRoughnessFactor(0.45); }
  const simp = S.simplify ? [simplify({ simplifier: MeshoptSimplifier, ratio: S.simplify, error: 0.002 })] : [];
  await doc.transform(...simp, prune(), dedup(), weld({ tolerance: 0.00001 }), quantize({ quantizePosition: 14, quantizeNormal: 10, quantizeTexcoord: 14 }), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
  const out = `public/assets/models/w_${id}.glb`;
  await io.write(out, doc);
  console.log(id, JSON.stringify(stats), 'länge', (-zmin + zmax).toFixed(3), 'mündung', JSON.stringify(sock.muzzle), (fs.statSync(out).size / 1024).toFixed(0) + ' KB');
}
