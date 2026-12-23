// Cosmetics der Figur anlegen: Teile an die Knochen haengen, Originalteile ein-/ausblenden und umfaerben.
//
//   const o = new Outfit(fig);  o.set('0000...', { team: 'A' });  o.setFar(dist > 55);  o.dispose();
//   fig = { model, hiMeshes, loMeshes, bones }  (bones: Kurznamen -> Bone, wie Avatar.bones)
//
// Aufbau: alle Zusatzteile einer Figur werden zu hoechstens fuenf SkinnedMeshes zusammengefasst (Stoff, Kunststoff, Metall, Glas, Leuchten), die am
// selben Skelett haengen (starre Gewichte, ein Knochen je Teil). Die Teile sind im Bind-Rahmen des Skeletts gebaut (siehe OutfitParts.js);
// ein Knochen-Gewicht 1 + Bind-Matrix "Einheit" ergibt: Welt = Knochen * inverse(Bind-Matrix des Knochens) * Punkt.
// Farben und Muster: ein kleiner Shader-Zusatz (Muster im Objektraum, ohne Naehte) auf Jacke/Weste/Hose, Helm, Haube, Taschen, Handschuhen, Stiefeln.
// Fuer Turbo.js tragen alle Zusaetze userData.turboPre.
import * as THREE from 'three';
import { SLOT_INDEX as S, CLOTH, SOLID_CLOTH, SKIN, HAIR, BAND_COL, sanitizeOutfit, defaultOutfit, OUTFIT_LEN, encodeOutfit } from '../shared/cosmetics.js';
import { Parts, buildHead } from './OutfitParts.js';
import { buildBody } from './OutfitBody.js';
import { noiseTexture } from '../render/NoiseTex.js';
import { REGION } from './figureRegions.js';

const _sz = new THREE.Vector3();
const short = (n) => n.replace(/_\d+$/, '').replace(/^mixamorig:?/, '');
const TEAM_COL = { A: '#6fb1ff', B: '#ec7a5c' };

// ------------------------------------------------------------------ Muster-Shader
const GLSL = /* glsl */ `
// Das Rauschen kommt aus einer kleinen vorberechneten 3D-Textur (render/NoiseTex.js). Als Formel im Shader brauchte Firefox auf Intel-Grafik
// rund 90 Sekunden zum Uebersetzen, und zwar mitten im Beitritt (der erste Bot mit Outfit).
uniform highp sampler3D tCN;
float cHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
#define cFbm(p) texture(tCN, (p) * 0.0625).r
vec3 clothPat(int fam, vec3 p, float sc, vec3 c0, vec3 c1, vec3 c2, vec3 c3) {
  vec3 col = c0;
  if (fam == 1) {
    float n1 = cFbm(p * 7.0 / sc), n2 = cFbm(p * 7.0 / sc + vec3(11.7, 3.1, 5.3));
    col = mix(col, c1, smoothstep(0.47, 0.53, n1)); col = mix(col, c2, smoothstep(0.55, 0.6, n2)); col = mix(col, c3, smoothstep(0.64, 0.68, n1 * 0.6 + n2 * 0.5));
  } else if (fam == 2) {
    vec3 q = floor(p / (0.05 * sc)) * 0.35;
    float n1 = cFbm(q), n2 = cFbm(q + vec3(7.3, 1.7, 4.1));
    col = mix(col, c1, step(0.5, n1)); col = mix(col, c2, step(0.58, n2)); col = mix(col, c3, step(0.68, n1 * 0.55 + n2 * 0.55));
  } else if (fam == 3) {
    float w = cFbm(p * 3.0 / sc), v = p.z * 13.0 / sc + w * 4.0 + p.x * 3.0, st = abs(fract(v) - 0.5) * 2.0;
    col = mix(c0, c1, smoothstep(0.52, 0.6, st)); col = mix(col, c2, smoothstep(0.55, 0.62, cFbm(p * 6.0 / sc + 2.0)) * 0.8); col = mix(col, c3, smoothstep(0.82, 0.9, st) * 0.5);
  } else if (fam == 4) {
    vec2 g = vec2(p.x * 7.0 + p.z * 2.5, p.z * 7.0 - p.x * 2.5) / sc; vec2 id = floor(g), fr = fract(g);
    float tri = step(fr.x, fr.y);
    float h = fract(sin(dot(id + tri * vec2(5.3, 2.1), vec2(12.9898, 78.233))) * 43758.5453);
    h = fract(h * 3.0 + cFbm(p * 2.0) * 0.2);
    col = h < 0.28 ? c0 : (h < 0.55 ? c1 : (h < 0.8 ? c2 : c3));
  } else if (fam == 5) {
    float b = cFbm(p * 5.0 / sc); col = mix(c0, c1, smoothstep(0.45, 0.58, b));
    vec3 q = p * 22.0 / sc, id = floor(q); float h = cHash(id); vec3 d = fract(q) - 0.5; float r = 0.18 + 0.2 * cHash(id + 3.7);
    float inD = step(length(d), r) * step(0.55, h); col = mix(col, h > 0.8 ? c3 : c2, inD);
  }
  return col;
}
uniform float uUse[4]; uniform float uFam[4]; uniform float uSc[4]; uniform float uNorm[4]; uniform vec3 uCol[16];
vec3 clothRegion(int r, float lum) {
  vec3 pc = clothPat(int(uFam[r] + 0.5), vCP, uSc[r], uCol[r * 4], uCol[r * 4 + 1], uCol[r * 4 + 2], uCol[r * 4 + 3]);
  return pc * (0.34 + 0.66 * clamp(lum * uNorm[r], 0.0, 2.4));
}
`;
const VERT_PRE = `varying vec3 vCP;`;
const VERT_SET = `#ifdef USE_SKINNING
  vCP = (bindMatrix * vec4(position, 1.0)).xyz;
#else
  vCP = position;
#endif`;

function makeUniforms() {
  const u = { tCN: noiseTexture(), uMode: { value: 0 }, uUse: { value: [0, 0, 0, 0] }, uFam: { value: [0, 0, 0, 0] }, uSc: { value: [1, 1, 1, 1] }, uNorm: { value: [4, 4, 4, 4] }, uCol: { value: [] } };
  for (let i = 0; i < 16; i++) u.uCol.value.push(new THREE.Vector3(0.3, 0.3, 0.3));
  return u;
}
function setRegion(u, r, sel, norm) {
  const c = CLOTH[sel] || CLOTH[0];
  u.uUse.value[r] = c.k === 'orig' ? 0 : 1;
  u.uFam.value[r] = c.f || 0;
  u.uSc.value[r] = c.s || 1;
  u.uNorm.value[r] = norm;
  const cols = c.c.length >= 4 ? c.c : [...c.c, ...Array(4 - c.c.length).fill(c.c[c.c.length - 1])];
  for (let i = 0; i < 4; i++) { const col = new THREE.Color(cols[i]); u.uCol.value[r * 4 + i].set(col.r, col.g, col.b); }
}
// Material von Hand mit Muster-Zusatz versehen (Originalteile: ein Bereich oder Koerper-Modus)
function patchOriginal(mat, u, key) {
  mat.userData.turboPre = key;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + VERT_PRE).replace('#include <begin_vertex>', '#include <begin_vertex>\n' + VERT_SET);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCP; uniform float uMode;\n' + GLSL)
      .replace('#include <map_fragment>', `#include <map_fragment>
      { float cl = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
        if (uMode > 0.5) {
          float wP = 1.0 - smoothstep(-0.035, 0.0, vCP.z);
          float wV = smoothstep(0.09, 0.13, vCP.z) * (1.0 - smoothstep(0.62, 0.68, vCP.z)) * (1.0 - smoothstep(0.205, 0.24, abs(vCP.x))) * (1.0 - wP);
          float wT = max(0.0, 1.0 - wP - wV);
          vec3 res = vec3(0.0);
          res += wT * (uUse[0] > 0.5 ? clothRegion(0, cl) : diffuseColor.rgb);
          res += wV * (uUse[1] > 0.5 ? clothRegion(1, cl) : diffuseColor.rgb);
          res += wP * (uUse[2] > 0.5 ? clothRegion(2, cl) : diffuseColor.rgb);
          diffuseColor.rgb = res;
        } else if (uUse[0] > 0.5) diffuseColor.rgb = clothRegion(0, cl);
      }`);
  };
  mat.customProgramCacheKey = () => 'clothO';
  mat.needsUpdate = true;
}
// Zusatzteile (Rollen im Eckpunkt-Attribut aRole)
function patchParts(mat, u) {
  mat.userData.turboPre = 'clothP';
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + VERT_PRE + '\nattribute float aRole; varying float vRole;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvRole = aRole;\n' + VERT_SET);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCP; varying float vRole;\n' + GLSL)
      .replace('#include <color_fragment>', `#include <color_fragment>
      if (vRole > 0.5) { int rr = int(vRole + 0.5) - 1;
        diffuseColor.rgb = clothPat(int(uFam[rr] + 0.5), vCP, uSc[rr], uCol[rr * 4], uCol[rr * 4 + 1], uCol[rr * 4 + 2], uCol[rr * 4 + 3]) * vColor.r; }`);
  };
  mat.customProgramCacheKey = () => 'clothP';
  mat.needsUpdate = true;
}

// mittlere Farbe einer Textur (linear), fuer die Helligkeitsabgleichung der Muster
const AVG = new WeakMap();
export function meanColor(tex) {
  if (!tex) return [0.2, 0.2, 0.2];
  if (AVG.has(tex)) return AVG.get(tex);
  let out = [0.2, 0.2, 0.2];
  try {
    const img = tex.image;
    if (img && img.width && typeof document !== 'undefined') {
      const c = document.createElement('canvas'); c.width = c.height = 24;
      const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0, 24, 24);
      const d = x.getImageData(0, 0, 24, 24).data; let r = 0, g = 0, b = 0, n = 0;
      const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
      for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 20) { r += lin(d[i]); g += lin(d[i + 1]); b += lin(d[i + 2]); n++; }
      if (n) out = [r / n, g / n, b / n];
    }
  } catch (e) { /* Standardwert */ }
  AVG.set(tex, out);
  return out;
}
// Frisches Standard-Material aus dem alten (auch aus einem von Turbo umgewandelten) bauen: so zieht Turbo/Licht-Raster danach den eigenen Zusatz mit
function freshMaterial(old) {
  const m = new THREE.MeshStandardMaterial({
    map: old.map || null, normalMap: old.normalMap || old.userData.tn || null, roughnessMap: old.roughnessMap || old.userData.ta || null, metalnessMap: old.metalnessMap || null,
    aoMap: old.aoMap || null, emissiveMap: old.emissiveMap || null, color: old.color ? old.color.clone() : new THREE.Color(1, 1, 1),
    roughness: old.roughness ?? 0.9, metalness: old.metalness ?? 0, side: old.side, transparent: old.transparent, opacity: old.opacity, alphaTest: old.alphaTest,
  });
  if (old.emissive) { m.emissive.copy(old.emissive); m.emissiveIntensity = old.emissiveIntensity; }
  if (old.normalScale) m.normalScale.copy(old.normalScale);
  m.name = old.name; m.envMapIntensity = old.envMapIntensity;
  return m;
}
const lumOf = (c) => c[0] * 0.299 + c[1] * 0.587 + c[2] * 0.114;

// ------------------------------------------------------------------ gemeinsame Materialien der Zusatzteile (je Figur eigene Kopie, Programme werden geteilt)
function classMaterials() {
  const fabU = makeUniforms();
  const fab = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0.0, side: THREE.DoubleSide });
  patchParts(fab, fabU);
  const hard = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.12 });
  const metal = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.36, metalness: 0.9 });
  const glass = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.06, metalness: 0.0, transparent: true, depthWrite: false, side: THREE.DoubleSide, envMapIntensity: 1.4 });
  const glow = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, fog: false });
  for (const [k, m] of Object.entries({ fab, hard, metal, glass, glow })) m.name = 'outfit_' + k;
  return { mats: { fab, hard, metal, glass, glow }, fabU };
}

// Gruppen der Originalteile nach Materialname (Kit A und B benutzen dieselben Namen, B hat 'pouch.002')
const GROUPS = {
  uniform: 'uniform', helmet: 'helmet', mask: 'mask', gloves: 'gloves', boots: 'boots', face: 'face',
  pouch: 'pouch', 'pouch.002': 'pouch', 'lambert1.003': 'pouch', night_vis_goggles: 'nvg',
};
const GLOVE_COL = [null, '#17181a', '#9c8a64', '#4b5232', '#6c7378', null, '#17181a', '#17181a', '#d6b81c'];
const BOOT_COL = [null, '#15161a', '#4f3a28', '#9c8a64', '#4b5232', '#6c7378', '#d9dcdc', '#a5231c'];
const CLS = ['fab', 'hard', 'metal', 'glass', 'glow'];

export class Outfit {
  constructor(fig, opts = {}) {
    this.fig = fig;
    this.o = defaultOutfit();
    this.code = '';
    this.team = null;
    this.far = false; this.lvl = 0;
    this.band = !!opts.band; this.bandDefault = opts.bandDefault || '#ffffff';
    this.merge = !!opts.merge;            // Niedrig/Turbo: alle Zusatzteile in EINEM Zeichenaufruf, in der Ferne nur die grossen Teile
    this.loSet = new Set(fig.loMeshes);
    this.team_ = null;
    const first = fig.hiMeshes.find((m) => m.isSkinnedMesh);
    this.skin0 = first || null;
    this.parent = first ? first.parent : fig.model;
    this.skeleton = first ? first.skeleton : null;
    this.boneIdx = {};
    if (this.skeleton) this.skeleton.bones.forEach((b, i) => { this.boneIdx[short(b.name)] = i; });
    const cm = classMaterials();
    this.mats = cm.mats; this.fabU = cm.fabU;
    this.meshes = {};
    this.lite = fig.lite || null;         // Figur aus einem Netz (FigureLite.js): umfaerben und ausblenden laeuft dort ueber Zahlen
    if (this.lite) { this.groups = {}; this._applyOriginals(this.o); return; }
    // Originalteile gruppieren (hohe und leichte Fassung zusammen)
    this.groups = {};
    for (const m of [...fig.hiMeshes, ...fig.loMeshes]) {
      const g = GROUPS[m.material.name];
      if (!g) continue;
      (this.groups[g] || (this.groups[g] = { meshes: [], u: makeUniforms(), norm: 4 })).meshes.push(m);
    }
    for (const [gname, g] of Object.entries(this.groups)) {
      if (gname === 'face' || gname === 'nvg') continue;
      const tex = g.meshes[0].material.map;
      g.base = meanColor(tex); g.norm = 1 / Math.max(0.02, lumOf(g.base));
      g.u.uMode.value = gname === 'uniform' ? 1 : 0;
      for (const m of g.meshes) { m.material = freshMaterial(m.material); patchOriginal(m.material, g.u, 'cloth_' + (gname === 'uniform' ? 'b' : 's')); }
    }
    const face = this.groups.face; if (face) { face.baseColor = face.meshes.map((m) => m.material.color.clone()); face.avg = meanColor(face.meshes[0].material.map); }
    this.tabMesh = null;
    this._applyOriginals(this.o);
  }

  get materials() { return Object.values(this.mats); }

  // Hoehe/Gruppe sichtbar schalten (beruecksichtigt das Umschalten zwischen hoher und leichter Fassung in Avatar)
  _vis(group, on) {
    if (this.lite) { this.lite.show(group, on); return; }
    const g = this.groups[group]; if (!g) return;
    const low = !!(this.fig.isLow && this.fig.isLow());
    for (const m of g.meshes) { m.userData.hide = !on; m.visible = on && (this.loSet.has(m) ? low : !low); }
  }

  _applyOriginals(o) {
    if (this.lite) {
      const L = this.lite, u = L.u, R = REGION, z = o[S.zubehoerF], gl = o[S.handschuhe], bo = o[S.stiefel], k = o[S.haut];
      setRegion(u, R.top, o[S.oberteil], L.norm('uniform')); setRegion(u, R.vest, o[S.westeF], L.norm('uniform')); setRegion(u, R.pants, o[S.hose], L.norm('uniform'));
      setRegion(u, R.helmet, o[S.helmF], L.norm('helmet')); setRegion(u, R.mask, o[S.haubeF], L.norm('mask'));
      setRegion(u, R.pouch, z === 0 ? 0 : SOLID_CLOTH[z - 1], L.norm('pouch'));
      if (gl === 0) setRegion(u, R.gloves, 0, 1); else setRegionRaw(u, R.gloves, [gl === 5 ? SKIN[k].c : GLOVE_COL[gl]], L.norm('gloves'));
      if (bo === 0) setRegion(u, R.boots, 0, 1); else setRegionRaw(u, R.boots, [BOOT_COL[bo]], L.norm('boots'));
      const s0 = new THREE.Color(SKIN[0].c), s1 = new THREE.Color(SKIN[k].c), q = (a, b) => (k ? Math.min(2.5, a / b) : 1);
      L.skin(q(s1.r, s0.r), q(s1.g, s0.g), q(s1.b, s0.b));
      return;
    }
    const G = this.groups, cl = (i) => CLOTH[i] || CLOTH[0];
    if (G.uniform) {
      const u = G.uniform.u, n = G.uniform.norm;
      setRegion(u, 0, o[S.oberteil], n); setRegion(u, 1, o[S.westeF], n); setRegion(u, 2, o[S.hose], n);
    }
    if (G.helmet) setRegion(G.helmet.u, 0, o[S.helmF], G.helmet.norm);
    if (G.mask) setRegion(G.mask.u, 0, o[S.haubeF], G.mask.norm);
    if (G.pouch) { const z = o[S.zubehoerF]; setRegion(G.pouch.u, 0, z === 0 ? 0 : SOLID_CLOTH[z - 1], G.pouch.norm); }
    if (G.gloves) {
      const id = o[S.handschuhe], u = G.gloves.u;
      if (id === 0) setRegion(u, 0, 0, 1);
      else setRegionRaw(u, 0, [id === 5 ? SKIN[o[S.haut]].c : GLOVE_COL[id]], G.gloves.norm);
    }
    if (G.boots) { const id = o[S.stiefel], u = G.boots.u; if (id === 0) setRegion(u, 0, 0, 1); else setRegionRaw(u, 0, [BOOT_COL[id]], G.boots.norm); }
    if (G.face) {
      const k = o[S.haut], s0 = new THREE.Color(SKIN[0].c), s1 = new THREE.Color(SKIN[k].c);
      G.face.meshes.forEach((m, i) => { const b = G.face.baseColor[Math.min(i, G.face.baseColor.length - 1)]; m.material.color.copy(b); if (k) m.material.color.multiply(new THREE.Color(Math.min(2.5, s1.r / s0.r), Math.min(2.5, s1.g / s0.g), Math.min(2.5, s1.b / s0.b))); });
    }
  }

  // ---- Hauptaufruf
  set(input, opts = {}) {
    const o = sanitizeOutfit(input);
    const code = encodeOutfit(o);
    const team = opts.team !== undefined ? opts.team : this.team;
    if (code === this.code && team === this.team && !opts.force) return false;
    this.code = code; this.o = o; this.team = team;
    this._build();
    return true;
  }
  setTeam(team) { if (team !== this.team) { this.team = team; this._build(); } }

  _ctx(o) {
    const sel = (role) => (role === 1 ? o[S.helmF] : role === 2 ? o[S.westeF] : role === 3 ? (o[S.zubehoerF] === 0 ? o[S.westeF] : SOLID_CLOTH[o[S.zubehoerF] - 1]) : o[S.haubeF]);
    return { o, sel };
  }

  _build() {
    const o = this.o, ctx = this._ctx(o);
    const P = new Parts(ctx);
    const head = buildHead(P, ctx), body = buildBody(P, ctx);
    // Teamkennung: kleine Schulterschilder, die kein Outfit verdecken oder abschalten kann (nur in Team-Modi)
    if (this.team && TEAM_COL[this.team]) for (const sx of [-1, 1]) P.box('Spine2', 'glow', [0.07, 0.012, 0.1], [sx * 0.178, 1.69, -0.012], TEAM_COL[this.team], { r: [0, 0, sx * -0.3] });
    if (this.band) { const bc = BAND_COL[o[S.binde]] && BAND_COL[o[S.binde]].c || this.bandDefault; for (const sx of [-1, 1]) P.tube(sx > 0 ? 'LeftArm' : 'RightArm', 'glow', 0.07, 0.07, 0.05, [sx * 0.262, 1.345, -0.03], new THREE.Color(bc).multiplyScalar(0.55).getStyle(), { s: [1, 0.05, 1], r: [0, 0, sx * 0.42] }); }
    // Originalteile
    this._applyOriginals(o);
    this._vis('helmet', head.helm); this._vis('nvg', head.nvg); this._vis('mask', head.mask); this._vis('pouch', body.origPouches);
    // Muster der Zusatzteile
    for (let r = 1; r <= 4; r++) { const s = ctx.sel(r); setRegion(this.fabU, r - 1, s, 1); }
    this._bake(P, ctx);
    this._updateFar();
  }

  _bake(P, ctx) {
    const keys = this.merge ? ['fab', 'fabF'] : CLS;
    const per = {}; for (const c of keys) per[c] = { pos: [], nor: [], col: [], role: [], si: [], count: 0 };
    const tmp = new THREE.Color();
    for (const it of P.items) {
      const bi = this.boneIdx[it.bone];
      if (bi === undefined) { it.geo.dispose(); continue; }
      const g = it.geo, n = g.attributes.position.count;
      let role = 0, rgb;
      if (it.role > 0) { const sel = ctx.sel(it.role); if (CLOTH[sel] && CLOTH[sel].k !== 'orig') role = it.role; }
      if (role) rgb = [it.sh, it.sh, it.sh]; else { tmp.set(it.c); rgb = [tmp.r, tmp.g, tmp.b]; }
      const glassOn = !this.merge && it.cls === 'glass', a = glassOn ? it.op : 1, cc = new Float32Array(n * 4);
      if (this.merge && it.cls === 'glass') { const k = 0.55 + 0.45 * (1 - it.op); rgb = [rgb[0] * k, rgb[1] * k, rgb[2] * k]; }   // Glas ohne Durchsicht: dunkler getoent
      for (let i = 0; i < n; i++) { cc[i * 4] = rgb[0]; cc[i * 4 + 1] = rgb[1]; cc[i * 4 + 2] = rgb[2]; cc[i * 4 + 3] = a; }
      const rl = new Float32Array(n); rl.fill(role);
      const si = new Uint16Array(n * 4); for (let i = 0; i < n; i++) si[i * 4] = bi;
      let big = false;
      if (this.merge) { g.computeBoundingBox(); const d = g.boundingBox.getSize(_sz); big = Math.max(d.x, d.y, d.z) >= 0.075; }
      const targets = this.merge ? (big ? [per.fab, per.fabF] : [per.fab]) : [per[it.cls] || per.hard];
      for (const cat of targets) { cat.pos.push(g.attributes.position.array); cat.nor.push(g.attributes.normal.array); cat.col.push(cc); cat.role.push(rl); cat.si.push(si); cat.count += n; }
      it.geo.dispose();
    }
    for (const c of keys) {
      const cat = per[c];
      let mesh = this.meshes[c];
      if (!cat.count) { if (mesh) { mesh.geometry.dispose(); mesh.geometry = new THREE.BufferGeometry(); mesh.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(0), 3)); } continue; }
      const cat2 = (arr, T, size) => { const out = new T(cat.count * size); let k = 0; for (const a of arr) { out.set(a, k); k += a.length; } return out; };
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(cat2(cat.pos, Float32Array, 3), 3));
      geo.setAttribute('normal', new THREE.BufferAttribute(cat2(cat.nor, Float32Array, 3), 3));
      const glass = c === 'glass';
      const col4 = cat2(cat.col, Float32Array, 4);
      if (glass) geo.setAttribute('color', new THREE.BufferAttribute(col4, 4));
      else { const col3 = new Float32Array(cat.count * 3); for (let i = 0; i < cat.count; i++) { col3[i * 3] = col4[i * 4]; col3[i * 3 + 1] = col4[i * 4 + 1]; col3[i * 3 + 2] = col4[i * 4 + 2]; } geo.setAttribute('color', new THREE.BufferAttribute(col3, 3)); }
      geo.setAttribute('aRole', new THREE.BufferAttribute(cat2(cat.role, Float32Array, 1), 1));
      geo.setAttribute('skinIndex', new THREE.BufferAttribute(cat2(cat.si, Uint16Array, 4), 4));
      const w = new Float32Array(cat.count * 4); for (let i = 0; i < cat.count; i++) w[i * 4] = 1;
      geo.setAttribute('skinWeight', new THREE.BufferAttribute(w, 4));
      geo.computeBoundingSphere(); geo.boundingSphere.radius = 3;
      if (!mesh) {
        mesh = new THREE.SkinnedMesh(geo, this.mats[c === 'fabF' ? 'fab' : c]);
        mesh.name = 'outfit_' + c; mesh.frustumCulled = false; mesh.castShadow = false; mesh.receiveShadow = false;
        mesh.renderOrder = glass ? 4 : 0;
        this.parent.add(mesh);
        mesh.bind(this.skeleton, new THREE.Matrix4());
        this.meshes[c] = mesh;
      } else { mesh.geometry.dispose(); mesh.geometry = geo; }
    }
    this._updateFar();
  }

  // Abstand in Metern: Stufe 0 nah (alles), 1 weiter (nur grosse Teile, nur Niedrig/Turbo), 2 aus
  setDist(d) {
    const midOn = this.merge ? (this.lvl === 1 ? 9 : 8) : 1e9, offAt = this.merge ? (this.lvl === 2 ? 38 : 45) : (this.lvl === 2 ? 48 : 55);
    const lvl = d > offAt ? 2 : d > midOn ? 1 : 0;
    if (lvl !== this.lvl) { this.lvl = lvl; this.far = lvl === 2; this._updateFar(); }
  }
  _updateFar() {
    for (const [k, m] of Object.entries(this.meshes)) {
      const has = m.geometry.attributes.position.count > 0;
      m.visible = has && this.lvl < 2 && (k === 'fabF' ? this.lvl === 1 : !(this.merge && this.lvl === 1));
    }
  }

  dispose() {
    for (const m of Object.values(this.meshes)) { m.removeFromParent(); m.geometry.dispose(); }
    for (const m of Object.values(this.mats)) m.dispose();
    this.meshes = {};
  }
}

function setRegionRaw(u, r, cols, norm) {
  u.uUse.value[r] = 1; u.uFam.value[r] = 0; u.uSc.value[r] = 1; u.uNorm.value[r] = norm;
  const col = new THREE.Color(cols[0]);
  for (let i = 0; i < 4; i++) u.uCol.value[r * 4 + i].set(col.r, col.g, col.b);
}

export { OUTFIT_LEN, TEAM_COL, GLSL as CLOTH_GLSL };
export const bandColorOf = (outfit) => { const i = sanitizeOutfit(outfit)[S.binde]; return BAND_COL[i] ? BAND_COL[i].c : null; };
