import * as THREE from 'three';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { G, groups } from '../core/Physics.js';
import { Ragdoll } from '../ai/Ragdoll.js';
import { short, fixClips, splitClips } from '../core/groundFit.js';
import { pistolFrame, project, centroid, meshPoints, mainAxis } from '../core/geom.js';
import { FigureAnim } from '../core/FigureAnim.js';
import { traceBullet } from '../weapons/Ballistics.js';
import { WEAPON_IDS, PLAYER_COLORS } from '../shared/Room.js';
import { Outfit } from './Outfit.js';
import { lookMaterial, attachmentMesh } from './GunLook.js';
import { prepareLite, LiteLook } from './FigureLite.js';
import { FigureShadows } from './FigureShadows.js';
import { sanitizeOutfit, isDefaultCode, SLOT_INDEX, BAND_COL, defaultOutfit, encodeOutfit } from '../shared/cosmetics.js';

// Andere Spieler und Bots: animierte Figuren, gesteuert von den Server-Bildern (100 ms interpoliert, zusaetzlich weich nachgefuehrt).
// Treffer werden hier am Skelett geprueft und als "hit" an den Server gemeldet (der prueft nach).
// Die Animation selbst steht in core/FigureAnim.js. (UE: Simulated Proxies mit Animation Blueprint, Lag Compensation auf dem Server.)

const UP = new THREE.Vector3(0, 1, 0);
const ONE = new THREE.Vector3(1, 1, 1);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _v4 = new THREE.Vector3();
const _sphere = new THREE.Sphere(new THREE.Vector3(), 1.3);
const _mat = new THREE.Matrix4(), _q = new THREE.Quaternion();

const HITBOXES = [
  ['Head', 'HeadTop_End', 0.12, 'head'], ['Neck', 'Head', 0.075, 'head'],
  ['Spine2', 'Neck', 0.19, 'chest'], ['Spine', 'Spine2', 0.17, 'body'], ['Hips', 'Spine', 0.17, 'body'],
  ['LeftArm', 'LeftForeArm', 0.065, 'arm'], ['LeftForeArm', 'LeftHand', 0.055, 'arm'],
  ['RightArm', 'RightForeArm', 0.065, 'arm'], ['RightForeArm', 'RightHand', 0.055, 'arm'],
  ['LeftUpLeg', 'LeftLeg', 0.095, 'leg'], ['LeftLeg', 'LeftFoot', 0.07, 'leg'],
  ['RightUpLeg', 'RightLeg', 0.095, 'leg'], ['RightLeg', 'RightFoot', 0.07, 'leg'],
];
const HB_NAMES = [...new Set(HITBOXES.flatMap((h) => [h[0], h[1]]))];

// Strahl gegen Kapsel a-b (Radius r), ohne neue Objekte
const _ab = new THREE.Vector3(), _ao = new THREE.Vector3(), _pr = new THREE.Vector3(), _cl = new THREE.Vector3();
function rayCapsule(o, d, a, b, r, maxT) {
  _ab.subVectors(b, a); _ao.subVectors(o, a);
  const abab = _ab.dot(_ab), abd = _ab.dot(d), abao = _ab.dot(_ao);
  const denom = abab - abd * abd;
  let s, t;
  if (denom < 1e-8) { s = 0; t = -_ao.dot(d); } else { s = THREE.MathUtils.clamp((abao - abd * _ao.dot(d)) / denom, 0, 1); t = (_ab.x * s - _ao.x) * d.x + (_ab.y * s - _ao.y) * d.y + (_ab.z * s - _ao.z) * d.z; }
  if (t < 0 || t > maxT) return -1;
  _pr.copy(o).addScaledVector(d, t);
  const s2 = THREE.MathUtils.clamp(_pr.sub(a).dot(_ab) / Math.max(abab, 1e-8), 0, 1);
  _cl.copy(a).addScaledVector(_ab, s2);
  _pr.copy(o).addScaledVector(d, t);
  const dist = _pr.distanceTo(_cl);
  if (dist > r) return -1;
  return Math.max(0, t - Math.sqrt(Math.max(0, r * r - dist * dist)));
}

// Waffenklasse nach Netznummer: 'pistol' (eine Hand + Stuetzhand), 'long' (Langwaffe, Handschutz-IK), 'knife', 'nade'
const PISTOL_IDS = new Set(['g17', 'deagle']);
function kindOf(w) {
  const id = WEAPON_IDS[w];
  if (id === 'knife') return 'knife';
  if (id === 'm67') return 'nade';
  return PISTOL_IDS.has(id) ? 'pistol' : id ? 'long' : 'pistol';
}

// irgendein Outfit mit Muster auf allen Teilen, nur zum Aufwaermen der Shader
const WARM_OUTFIT = (() => { const o = defaultOutfit(); for (const k of ['oberteil', 'hose', 'westeF', 'helmF', 'haubeF']) if (SLOT_INDEX[k] !== undefined) o[SLOT_INDEX[k]] = 2; for (const k of ['weste', 'rucksack']) if (SLOT_INDEX[k] !== undefined) o[SLOT_INDEX[k]] = 2; o[SLOT_INDEX.gesicht] = 5; return encodeOutfit(o); })();   // Sonnenbrille: Glas und Metall gleich mit bauen
const bandGeo = new THREE.CylinderGeometry(1, 1, 1, 18, 1, true);

export class Avatar {
  constructor(mgr, id, kit = 'A') {
    this.mgr = mgr;
    this.game = mgr.game;
    this.id = id;
    this.kit = kit;
    const R = mgr.kits[kit] || mgr.kits.A;
    this.kitRes = R;
    const model = SkeletonUtils.clone(R.gltf.scene);
    this.hiMeshes = []; this.loMeshes = []; this.farMeshes = [];
    if (R.lite) this._buildLite(model, R);
    else model.traverse((o) => {
      if (!o.isMesh) return;
      o.material = o.material.clone();
      // Augen: "Transmission" loest in three.js einen kompletten Extra-Durchlauf der Szene aus -> als normales Blend-Material
      if (o.material.transmission > 0) { o.material.transmission = 0; o.material.transparent = true; }
      o.castShadow = !mgr.turbo; o.receiveShadow = !mgr.turbo; o.frustumCulled = false;
      this.hiMeshes.push(o);
    });
    this.model = model;
    this.tilt = new THREE.Group();
    this.tilt.add(model);
    this.root = new THREE.Group();
    this.root.add(this.tilt);
    this.game.engine.scene.add(this.root);
    this.anim = new FigureAnim(model, this.root, this.tilt, R, id);
    this.bones = this.anim.B;
    this.legs = this.anim.legs; this.torso = this.anim.torso;
    this._buildLod(R);
    this.springs = this.anim.springs;
    this.guns = new Map();
    this.cur = null;
    this._computeHold();
    this._makeBands();
    // Kapsel: man laeuft nicht durch andere hindurch
    const P = this.game.physics, Rr = P.R;
    this.capsule = P.world.createRigidBody(Rr.RigidBodyDesc.kinematicPositionBased());
    P.world.createCollider(Rr.ColliderDesc.capsule(0.55, 0.3).setTranslation(0, 0.85, 0).setCollisionGroups(groups(G.ENEMY, G.PLAYER)), this.capsule);
    this.pos = new THREE.Vector3();
    this.prev = new THREE.Vector3();
    this.tgt = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.tYaw = 0; this.tPitch = 0; this.tLean = 0;
    this.yaw = 0; this.pitch = 0; this.lean = 0; this.st = 0; this.w = -1; this.fl = 0; this.hp = 100;
    this.alive = false; this.dead = false;
    this.stepAcc = 0;
    this.team = null;
    this.name = '';
    this.colorIdx = 0;
    this.tint = null;
    this.lod = false;
    this.armed = true; this.long = false;
    this.I = { vx: 0, vz: 0, eyaw: 0, st: 0, fl: 0, air: false, armed: true, long: false, pitch: 0, lean: 0, barrel: null };
    this.I.barrel = (out) => this._barrel(out);
    this._foreFn = (out) => this._fore(out);
    this.animAcc = 0; this.needPose = true; this.wasIn = false; this.indoorT = 0;
    this.root.visible = false;
  }

  // ------------------------------------------------------------------ Modell
  // leichte Figur: drei Stufen, je ein Netz, ein gemeinsames Skelett und Material (FigureLite.js)
  _buildLite(model, R) {
    const L = [];
    model.traverse((o) => { if (o.isSkinnedMesh) L.push(o); });
    L.sort((a, b) => a.name.localeCompare(b.name));
    this.lite = new LiteLook(R.lite, this.kit);
    L.forEach((o, i) => { if (i) o.skeleton = L[0].skeleton; o.material = this.lite.material; o.frustumCulled = false; o.visible = i === 0; });
    this.hiMeshes = [L[0]]; this.loMeshes = L[1] ? [L[1]] : []; this.farMeshes = L[2] ? [L[2]] : [];
    this.liteLvl = 0;
  }
  _setLiteLvl(l) {
    if (l === this.liteLvl) return;
    this.liteLvl = l;
    [this.hiMeshes[0], this.loMeshes[0], this.farMeshes[0]].forEach((m, i) => { if (m) m.visible = i === l; });
  }

  // leichte Fassung (nur normal, nicht Turbo): gleiche Knochen, wenig Dreiecke fuer die Ferne
  _buildLod(R) {
    if (!R.lodGltf || R.lite) return;
    const lodSrc = R.lodGltf.scene;
    const skinned = [];
    lodSrc.traverse((o) => { if (o.isSkinnedMesh) skinned.push(o); });
    const hi0 = this.hiMeshes.find((m) => m.isSkinnedMesh);
    const parent = hi0 ? hi0.parent : this.model;
    for (const lm of skinned) {
      const bones = lm.skeleton.bones.map((b) => this.bones[short(b.name)]);
      if (bones.some((b) => !b)) continue;
      const mat = lm.material.clone();
      if (mat.transmission > 0) { mat.transmission = 0; mat.transparent = true; }
      const m = new THREE.SkinnedMesh(lm.geometry, mat);
      m.name = lm.name + '_lod';
      if (hi0) { m.position.copy(hi0.position); m.quaternion.copy(hi0.quaternion); m.scale.copy(hi0.scale); }
      parent.add(m); this.root.userData.dirty = true;
      m.updateMatrixWorld(true);
      m.bind(new THREE.Skeleton(bones, lm.skeleton.boneInverses), lm.bindMatrix);
      m.castShadow = false; m.receiveShadow = !this.mgr.turbo; m.frustumCulled = false;
      this.loMeshes.push(m);
    }
  }

  _setLod(low) {
    if (!this.loMeshes.length) return;
    if (this.lod === low && this._lodSet) return;
    this.lod = low; this._lodSet = true;
    for (const m of this.hiMeshes) m.visible = !low && !m.userData.hide;
    for (const m of this.loMeshes) m.visible = low && !m.userData.hide;
  }
  isLow() { return !!this.lod && !!this._lodSet; }

  // Cosmetics: Outfit-Code (Text) anwenden; ohne Outfit kostet die Figur nichts extra
  setOutfit(code) {
    this.root.userData.dirty = true;
    try { this._setOutfit(code); } catch (e) { console.warn('[Outfit]', e); if (this.outfit) { try { this.outfit.dispose(); } catch (e2) { /* egal */ } this.outfit = null; } this._ofArr = null; }
  }
  _setOutfit(code) {
    code = code || '';
    if (code === this._ofCode) return;
    this._ofCode = code;
    this._ofArr = code && !isDefaultCode(code) ? sanitizeOutfit(code) : null;
    if (!this._ofArr && !this.outfit) { this._bandColor(); return; }
    if (!this.outfit) this.outfit = new Outfit(this, { merge: this.mgr.lite });
    this.outfit.set(this._ofArr || code || '', { team: this._ofArr ? this.team : null, force: true });
    this._bandColor();
  }
  _bandColor() {
    const bi = this._ofArr ? this._ofArr[SLOT_INDEX.binde] : 0;
    const c = bi > 0 && BAND_COL[bi] && BAND_COL[bi].c ? BAND_COL[bi].c : PLAYER_COLORS[this.colorIdx];
    this.bandMat.color.set(c).multiplyScalar(0.42);
    if (this.lite) this.lite.band(this.bandMat.color);
  }

  _sleeve(side, bone, child, q) {
    const store = this.kitRes.sleeve || (this.kitRes.sleeve = {});
    if (side in store) return store[side];
    const len = child.position.length(), inv = q.clone().invert(), p = new THREE.Vector3(), X = [], Z = [];
    for (const mesh of this.hiMeshes) {
      if (!mesh.isSkinnedMesh) continue;
      const bi = mesh.skeleton.bones.indexOf(bone), g = mesh.geometry, si = g.attributes.skinIndex, sw = g.attributes.skinWeight;
      if (bi < 0) continue;
      const M = mesh.skeleton.boneInverses[bi].clone().multiply(mesh.bindMatrix);
      for (let i = 0; i < si.count; i++) {
        let w = 0;
        for (let k = 0; k < 4; k++) if (si.getComponent(i, k) === bi) w += sw.getComponent(i, k);
        if (w < 0.5) continue;
        p.fromBufferAttribute(g.attributes.position, i).applyMatrix4(M).applyQuaternion(inv);
        if (Math.abs(p.y - len * 0.5) < len * 0.14) { X.push(p.x); Z.push(p.z); }
      }
    }
    if (X.length < 12) return (store[side] = null);
    const span = (a) => { a.sort((u, v) => u - v); const n = a.length, lo = a[Math.floor(n * 0.03)], hi = a[Math.ceil(n * 0.97) - 1]; return [(lo + hi) / 2, (hi - lo) / 2 * 1.07]; };
    const [x, rx] = span(X), [z, rz] = span(Z);
    return (store[side] = { x, z, rx, rz });
  }

  // Farbiger Akzent: Armbinden an beiden Oberarmen (unbeleuchtet, auch im Dunkeln lesbar)
  _makeBands() {
    this.bandMat = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide, fog: false });
    this.bandMat.userData.band = true;
    this.bands = [];
    if (this.lite) return;                                  // Armbinden stecken schon im Netz
    for (const side of ['Left', 'Right']) {
      const bone = this.bones[side + 'Arm'], child = this.bones[side + 'ForeArm'];
      if (!bone || !child) continue;
      bone.matrixWorld.decompose(_v, _q, _v2);
      const s = _v2.x || 0.01;                              // Knochen-Massstab (Armature in cm)
      const len = child.position.length();
      const m = new THREE.Mesh(bandGeo, this.bandMat);
      m.quaternion.setFromUnitVectors(UP, _v3.copy(child.position).normalize());
      // Weite und Mitte am echten Aermel messen (einmal je Figurensatz), sonst schwebt der Ring neben dem Arm
      const f = this._sleeve(side, bone, child, m.quaternion) || { x: 0, z: 0, rx: 0.076 / s, rz: 0.076 / s };
      m.scale.set(f.rx, 0.05 / s, f.rz);
      m.position.set(f.x, 0, f.z).applyQuaternion(m.quaternion).addScaledVector(child.position, 0.5);
      m.frustumCulled = false; m.castShadow = false; m.receiveShadow = false;
      m.userData.band = true;
      bone.add(m); this.root.userData.dirty = true;
      this.bands.push(m);
      void len;
    }
  }

  setInfo(name, team, bot, colorIdx) {
    this.name = name; this.bot = bot;
    if (colorIdx !== undefined && colorIdx !== null) {
      this.colorIdx = colorIdx % PLAYER_COLORS.length;
      this._bandColor();
    }
    if (this.team === team && this.tint !== null) return;
    this.team = team;
    if (this.outfit && this._ofArr) this.outfit.setTeam(team);
    if (this.lite) { this.tint = team; return; }
    // Team B (Bande): dunklere, braeunliche Kleidung, falls es kein eigenes Modell gibt; Team A (SEK): Originalfarben
    const c = team === 'B' && !this.mgr.kits.B.own ? new THREE.Color(0.62, 0.52, 0.42) : new THREE.Color(1, 1, 1);
    const tint = (o) => { if (o.material.color) { if (!o.userData.baseColor) o.userData.baseColor = o.material.color.clone(); o.material.color.copy(o.userData.baseColor).multiply(c); } };
    this.hiMeshes.forEach(tint); this.loMeshes.forEach(tint);
    this.tint = team;
  }

  get color() { return PLAYER_COLORS[this.colorIdx] || '#ffffff'; }

  // ------------------------------------------------------------------ Waffen in der Hand
  // Griffposition einmal in der Zielhaltung bestimmen (Hand-Koordinaten), damit jede Waffe spaeter passend angelegt werden kann
  _computeHold() {
    const hand = this.bones.RightHand, fa = this.bones.RightForeArm;
    this.hold = null;
    if (!hand || !fa) return;
    this.anim.restPose();
    this.root.updateMatrixWorld(true);
    const hp = hand.getWorldPosition(new THREE.Vector3());
    const fwd = hp.clone().sub(fa.getWorldPosition(new THREE.Vector3())).normalize();
    const side = new THREE.Vector3().crossVectors(fwd, UP).normalize();
    const up = new THREE.Vector3().crossVectors(side, fwd).normalize();
    this.hold = { hp, fwd, up, Mt: new THREE.Matrix4().makeBasis(fwd, up, side), Hinv: hand.matrixWorld.clone().invert() };
  }

  // Waffen-Optik (Lack, Aufsaetze) dieses Spielers: [Waffe, Lack, Aufsaetze, Zweitwaffe, Lack, Aufsaetze]
  setGuns(gl) {
    const k = gl ? gl.join() : '';
    if (k === (this._glKey || '')) return;
    this._glKey = k; this.gl = gl;
    for (const g of this.guns.values()) if (g && !g.body) this._dressGun(g);
  }
  _dressGun(g) {
    const l = this.gl, i = l ? (l[0] === g.w ? 0 : l[3] === g.w ? 3 : -1) : -1, fin = i < 0 ? 0 : l[i + 1] | 0, bits = i < 0 ? 0 : l[i + 2] | 0;
    try {
      g.src.meshes.forEach((p, k) => { const m = g.grp.children[k]; if (m) m.material = lookMaterial(p.material, fin); });
      if (g.att) { g.att.removeFromParent(); g.att = null; }
      g.att = attachmentMesh(g.src, bits);
      if (g.att) { g.grp.add(g.att); g.att.visible = !g.isFar; }
    } catch (e) { console.warn('[Waffen-Optik]', e); }
    this.root.userData.dirty = true;
  }

  _makeGun(w, res) {
    const hand = this.bones.RightHand;
    if (!hand || !this.hold) return null;
    const grp = new THREE.Group();
    for (const p of res.meshes) {
      const m = new THREE.Mesh(p.geometry, p.material);
      m.matrix.copy(p.matrix); m.matrix.decompose(m.position, m.quaternion, m.scale);
      m.castShadow = false; m.frustumCulled = false;
      grp.add(m);
    }
    if (this.lite && grp.children.length > 1 && res.lod) grp.children[1].visible = false;
    const H = this.hold;
    const off = res.kind === 'long' ? [0.05, -0.04] : [0.075, -0.035];
    const Mp = new THREE.Matrix4().makeBasis(res.frame.L, res.frame.U, res.frame.R).transpose();
    const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().multiplyMatrices(H.Mt, Mp));
    const pos = H.hp.clone().addScaledVector(H.fwd, off[0]).addScaledVector(H.up, off[1]);
    new THREE.Matrix4().compose(pos, q, ONE).premultiply(H.Hinv).decompose(grp.position, grp.quaternion, grp.scale);
    hand.add(grp); this.root.userData.dirty = true;
    grp.visible = false;
    return { w, grp, src: res, near: res.lod ? grp.children[0] : null, far: res.lod ? grp.children[1] : null, isFar: false, kind: res.kind, home: { p: grp.position.clone(), q: grp.quaternion.clone(), s: grp.scale.clone() }, muzzle: res.muzzle, fore: res.fore || null, body: null };
  }

  _gun(w) {
    const e = this.mgr.gunRes(w);
    let g = this.guns.get(w);
    if (g && g.src === e.res) return g;
    if (g) { g.grp.removeFromParent(); this.guns.delete(w); }
    g = this._makeGun(w, e.res);
    if (g) { this.guns.set(w, g); if (this.gl) this._dressGun(g); }
    return g;
  }

  _switch(w) {
    this.w = w;
    if (this.cur && !this.cur.body) this.cur.grp.visible = false;
    this.cur = this._gun(w);
    if (this.cur) this.cur.grp.visible = true;
    const k = kindOf(w);
    this.armed = k === 'pistol' || k === 'long';
    this.long = k === 'long';
    this.I.armed = this.armed; this.I.long = this.long;
    this.needPose = true;
  }

  gunFor() { return this.cur; }
  _barrel(out) {
    const g = this.cur;
    if (!g || !g.grp.visible) return false;
    out.copy(g.src.frame.L).transformDirection(g.grp.matrixWorld);
    return true;
  }
  _fore(out) {
    const g = this.cur;
    if (!g || !g.fore || !g.grp.visible) return false;
    out.copy(g.fore).applyMatrix4(g.grp.matrixWorld);
    return true;
  }

  muzzle(out = new THREE.Vector3()) {
    const g = this.cur;
    if (!g) return this.head(out);
    return out.copy(g.muzzle).applyMatrix4(g.grp.matrixWorld);
  }
  head(out = new THREE.Vector3()) {
    if (this.bones.Head) return out.setFromMatrixPosition(this.bones.Head.matrixWorld);
    out.copy(this.pos); out.y += 1.6;
    return out;
  }

  // ------------------------------------------------------------------ Leben
  spawn(p, yaw) {
    if (this.ragdoll) { this.ragdoll.dispose(); this.ragdoll = null; this.mgr.ragdollGone(this); }
    for (const g of this.guns.values()) {
      if (g.grp.parent !== this.bones.RightHand) { if (g.body) { this.game.physics.removeBody(g.body); g.body = null; } this.bones.RightHand.add(g.grp); g.grp.position.copy(g.home.p); g.grp.quaternion.copy(g.home.q); g.grp.scale.copy(g.home.s); }
      g.grp.visible = false;
    }
    this.model.visible = true;
    this.root.visible = true;
    this.pos.copy(p); this.prev.copy(p); this.tgt.copy(p);
    this.yaw = this.tYaw = yaw; this.pitch = this.tPitch = 0; this.lean = this.tLean = 0;
    this.vel.set(0, 0, 0);
    this.anim.reset();
    this.anim.legYaw = wrap(yaw + Math.PI);
    this.anim.restPose();
    this.alive = true; this.dead = false; this.deadT = 0; this.frozen = false; this.hasTgt = false;
    this.pooled = false;
    this._switch(this.w >= 0 ? this.w : 1);
    this.needPose = true; this.animAcc = 0;
    this.root.position.copy(p);
    this.root.updateMatrixWorld(true);
  }

  // Bild vom Server anwenden (interpoliert); Zielwerte, die Figur folgt weich in update()
  applySample(s, dt) {
    const { a, b, k } = s;
    const kk = Math.min(1, k);
    this.tgt.set(a[1] + (b[1] - a[1]) * kk, a[2] + (b[2] - a[2]) * kk, a[3] + (b[3] - a[3]) * kk);
    if (k > 1) { const e = Math.min(0.5, k - 1); this.tgt.x += (b[1] - a[1]) * e; this.tgt.z += (b[3] - a[3]) * e; }
    this.tYaw = a[4] + wrap(b[4] - a[4]) * kk;
    this.tPitch = a[5] + (b[5] - a[5]) * kk;
    this.tLean = a[7] + (b[7] - a[7]) * kk;
    this.st = b[6];
    if (!this.hasTgt) { this.pos.copy(this.tgt); this.prev.copy(this.tgt); this.yaw = this.tYaw; this.pitch = this.tPitch; this.lean = this.tLean; this.hasTgt = true; }
    if (b[8] !== this.w) this._switch(b[8]);
    const prevFl = this.fl;
    this.fl = b[9]; this.hp = b[10];
    if ((this.fl & 8) && !(prevFl & 8) && this.torso.has('reload')) {
      this.torso.playOnce('reload', { fadeIn: 0.1, fadeOut: 0.2 });
      const id = WEAPON_IDS[this.w], a2 = this.game.audio;
      const sn = a2.buffers && a2.buffers.has(id + '_reload') ? id + '_reload' : this.long ? 'ak_reload' : 'g17_reload';
      a2.play(sn, { pos: _v.copy(this.pos).setY(this.pos.y + 1.2), volume: 0.55, maxDist: 22, reverb: 0.15 });
    }
    if (!this.alive && !this.dead) this.spawn(this.pos.clone(), this.yaw);
  }

  // Schuss sichtbar/hoerbar machen (Server meldet)
  onShot(w, o, e) {
    const g = this.game;
    if (this.armed && this.torso.has('shoot')) this.torso.playOnce('shoot', { fadeIn: 0.02, fadeOut: 0.12, rate: 1.3 });
    this.springs.recoil.kick(UP, this.long ? 1.3 : 1.8);
    const mz = _v2.copy(this.alive && this.root.visible ? this.muzzle(_v3) : o);
    if (mz.distanceTo(o) > 1.5) mz.copy(o);
    const quiet = !!(this.fl & 32);
    if (!quiet) g.fx.muzzleFlashWorld(mz);
    const wid = WEAPON_IDS[w] || 'g17';
    const a2 = g.audio;
    const sn = a2.buffers && a2.buffers.has(wid + '_shot') ? wid + '_shot' : kindOf(w) === 'long' ? 'ak_shot' : 'g17_shot';
    a2.play(sn, { pos: mz.clone(), volume: quiet ? 0.5 : 1.0, maxDist: quiet ? 120 : 500, reverb: 0.6, ref: 4 });
    // Flugbahn: Einschlaege (nur Optik) + Vorbeifliegen am eigenen Kopf
    const dir = e.clone().sub(o);
    const len = dir.length();
    if (len < 0.01) return;
    dir.divideScalar(len);
    // weit entfernte Schuesse: nur Ton/Muendungsfeuer, keine teure Flugbahn mit Einschlaegen (spart viel Rechenzeit bei vielen Bots)
    const camPos = g.engine.camera.position;
    const near = Math.min(o.distanceTo(camPos), e.distanceTo(camPos));
    const power = kindOf(w) === 'long' ? 0.42 : 0.16;
    const hits = near > 70 ? [] : traceBullet(g, o, dir, { range: Math.min(150, len + 1), power });
    for (const h of hits) {
      if (h.total > len + 0.5) break;
      g.fx.impact(h.point, h.normal, h.info.surface, dir, 0.8 * h.energy);
      const wood = h.info.surface === 'wood' || h.info.surface === 'cardboard' || h.info.surface === 'crate';
      g.audio.play(wood ? 'impact_wood' : h.info.surface === 'metal' ? 'ricochet' : 'impact_concrete', { pos: h.point, volume: 0.75, maxDist: 60 });
      if (h.info.kind !== 'ragdoll') g.fx.bulletHole(h.point, h.normal, h.info.surface, h.info.kind === 'dynamic' ? h.info.obj : null, {});
      if (!h.exit) break;
    }
    const along = camPos.clone().sub(o).dot(dir);
    if (along > 2 && along < len + 2) {
      const closest = o.clone().addScaledVector(dir, along);
      if (closest.distanceTo(camPos) < 1.8 && !g.player.dead) { g.audio.play('flyby', { pos: closest, volume: 0.9, delay: false, reverb: 0 }); g.player.addShake(0.12); }
    }
  }

  // eigener Treffer auf diese Figur: sofort zucken lassen, Server entscheidet ueber Schaden
  damage(amount, part, dir, point, weapon) {
    if (!this.alive || this.dead) return;
    const ls = this.game.weapons.lastShot;
    const o = ls && performance.now() - ls.t < 200 ? ls.o : this.game.engine.camera.position.clone();
    const en = ls && performance.now() - ls.t < 200 ? ls.energy : 1;
    const w = WEAPON_IDS.indexOf(weapon);
    this.game.net.send({ t: 'hit', v: this.id, part, w: w < 0 ? 0 : w, o: [o.x, o.y, o.z].map((x) => +x.toFixed(3)), p: [point.x, point.y, point.z].map((x) => +x.toFixed(3)),
      en: +en.toFixed(3), heavy: weapon === 'knife' && ls && ls.heavy ? 1 : 0 });
    this.kick(part, dir, amount);
  }

  kick(part, dir, amount = 30) {
    const d = _v.copy(dir).setY(0);
    if (d.lengthSq() < 1e-6) d.set(0, 0, 1);
    d.normalize();
    const axis = _v2.crossVectors(UP, d).normalize();
    const k = THREE.MathUtils.clamp(amount / 35, 0.6, 1.25);
    // Treffer-Reaktion: kurzer Zucker im Oberkoerper (Clip) plus Federn an Brust und Kopf
    const clip = part === 'head' ? 'hit_head' : 'hit_chest';
    const t = performance.now();
    if (this.alive && !this.torso.busy && this.torso.has(clip) && t - (this.lastHitClip || 0) > 250) {
      this.lastHitClip = t;
      this.torso.playOnce(clip, { fadeIn: 0.04, fadeOut: 0.25, rate: 1.4, end: 0.55 });
    }
    if (part === 'head') this.springs.head.kick(axis, 4.5 * k); else this.springs.chest.kick(axis, 2.8 * k);
    this.needPose = true;
  }

  die(dir, weapon, headshot) {
    if (this.dead) return;
    this.dead = true; this.alive = false; this.deadT = 0;
    this.capsule.setNextKinematicTranslation({ x: 0, y: -100, z: 0 });
    const g = this.game;
    g.audio.play('enemy_death', { pos: this.head(_v4).clone(), volume: 0.7, maxDist: 40 });
    this.model.visible = true;
    // Pose sicher aktuell, dann uebergeben
    this.root.updateMatrixWorld(true);
    _v.set(Math.sin(this.anim.legYaw), 0, Math.cos(this.anim.legYaw));
    this.ragdoll = new Ragdoll(g, this.model, _v.clone());
    this.ragdoll.setVelocity(this.vel.x * 0.8, Math.max(-2, Math.min(2, this.vel.y)), this.vel.z * 0.8);
    const d = (dir || _v2.set(0, 0, 1)).clone().normalize();
    if (weapon === 'm67') this.ragdoll.impulseAll(d.clone().add(_v3.set(0, 0.6, 0)).multiplyScalar(4));
    else {
      const strong = kindOf(WEAPON_IDS.indexOf(weapon)) === 'long' ? 5 : 3.5;
      this.ragdoll.impulse(headshot ? this.head(_v3.set(0, 0, 0)) : _v3.copy(this.pos).setY(this.pos.y + 1.2), d.clone().multiplyScalar(strong));
      this.ragdoll.impulseAll(d.clone().setY(0).multiplyScalar(0.35));
    }
    this.fallSoundT = 0.5;
    this.mgr.ragdollAdded(this);
    // Waffe faellt
    const gun = this.cur;
    if (gun && gun.grp.visible) {
      const P = g.physics;
      gun.grp.updateMatrixWorld(true);
      g.engine.scene.attach(gun.grp);
      const half = Math.max(0.07, (gun.src.length || (this.long ? 0.9 : 0.19)) * 0.43);
      const { body } = P.addDynamic(gun.grp, P.R.ColliderDesc.cuboid(half, 0.06, 0.02), { mass: this.long ? 3.4 : 0.7, restitution: 0.2, friction: 0.8, angDamp: 0.4, member: G.DEBRIS, filter: G.WORLD | G.DYNAMIC, ccd: true, surface: 'metal' });
      body.setLinvel({ x: (Math.random() - 0.5) * 1.5, y: 1.2, z: (Math.random() - 0.5) * 1.5 }, true);
      gun.body = body;
    }
  }

  // aeltester Ragdoll wird eingefroren (Physik raus, Pose bleibt) und etwas spaeter ausgeblendet
  freezeRagdoll() {
    if (!this.ragdoll || this.frozen) return;
    this.ragdoll.sync();
    this.ragdoll.dispose();
    this.frozen = true; this.hideAt = this.deadT + 2.5;
  }

  hide() {
    if (this.ragdoll) { this.ragdoll.dispose(); this.ragdoll = null; this.mgr.ragdollGone(this); }
    for (const g of this.guns.values()) if (g.body) { this.game.physics.removeBody(g.body); g.body = null; g.grp.visible = false; }
    this.root.visible = false;
    this.alive = false;
    this.capsule.setNextKinematicTranslation({ x: 0, y: -100, z: 0 });
  }

  dispose() {
    if (this.outfit) { this.outfit.dispose(); this.outfit = null; }
    this.hide();
    for (const g of this.guns.values()) g.grp.removeFromParent();
    this.game.engine.scene.remove(this.root);
    this.game.physics.world.removeRigidBody(this.capsule);
  }

  raycast(o, d, maxDist) {
    if (!this.alive || this.dead || !this.root.visible) return null;
    const c = _v.set(this.pos.x, this.pos.y + 0.9, this.pos.z);
    const oc = _v2.subVectors(c, o);
    const t = oc.dot(d);
    if (t < -1.5 || t > maxDist + 1.5) return null;
    if (oc.lengthSq() - t * t > 1.6 * 1.6) return null;
    const P = this._bp || (this._bp = Object.fromEntries(HB_NAMES.map((n) => [n, new THREE.Vector3()])));
    const has = this._bh || (this._bh = {});
    for (const n of HB_NAMES) { const b = this.bones[n]; has[n] = !!b; if (b) P[n].setFromMatrixPosition(b.matrixWorld); }
    let best = null;
    for (const [a, b, r, part] of HITBOXES) {
      if (!has[a]) continue;
      let pb = P[b];
      if (!has[b]) { pb = _v3.copy(P[a]); pb.y += 0.18; }
      const th = rayCapsule(o, d, P[a], pb, r, maxDist);
      if (th >= 0 && (!best || th < best.distance)) best = { enemy: this, part, bone: a, distance: th, point: o.clone().addScaledVector(d, th) };
    }
    return best;
  }

  update(dt) {
    const g = this.game, mgr = this.mgr;
    if (this.dead) {
      this.deadT += dt;
      if (this.ragdoll) {
        this.fallSoundT -= dt;
        if (this.fallSoundT <= 0 && this.fallSoundT > -1) { this.fallSoundT = -2; g.audio.play('bodyfall', { pos: this.pos.clone(), volume: 0.8, maxDist: 30 }); }
        if (!this.pooled && this.deadT > 1.6 && this.ragdoll.bodies.chest) { this.pooled = true; const c = this.ragdoll.bodies.chest.translation(); g.fx.bloodPool(_v.set(c.x, c.y, c.z)); }
      }
      if (this.frozen ? this.deadT > this.hideAt : this.deadT > 25) this.hide();
      return;
    }
    if (!this.alive) return;
    this.pooled = false;
    // weich zum Server-Ziel (verschluckt die Knicke zwischen den 20 Bildern pro Sekunde)
    const dtc = Math.max(dt, 0.004);
    if (this.hasTgt) {
      if (this.pos.distanceToSquared(this.tgt) > 9) { this.pos.copy(this.tgt); this.prev.copy(this.tgt); }
      this.prev.copy(this.pos);
      const k = 1 - Math.exp(-dt * 30);
      this.pos.x += (this.tgt.x - this.pos.x) * k; this.pos.y += (this.tgt.y - this.pos.y) * k; this.pos.z += (this.tgt.z - this.pos.z) * k;
      const ka = 1 - Math.exp(-dt * 28);
      this.yaw = wrap(this.yaw + wrap(this.tYaw - this.yaw) * ka);
      this.pitch += (this.tPitch - this.pitch) * ka;
      this.lean += (this.tLean - this.lean) * (1 - Math.exp(-dt * 12));
    }
    // Geschwindigkeit (geglaettet) fuer Beine und Schritte
    let vx = (this.pos.x - this.prev.x) / dtc, vy = (this.pos.y - this.prev.y) / dtc, vz = (this.pos.z - this.prev.z) / dtc;
    if (vx * vx + vy * vy + vz * vz > 225) { vx = vy = vz = 0; }
    const kv = Math.min(1, dt * 10);
    this.vel.x += (vx - this.vel.x) * kv; this.vel.y += (vy - this.vel.y) * kv; this.vel.z += (vz - this.vel.z) * kv;
    const eyaw = this.yaw + Math.PI;           // Netz-Blickrichtung -> Figur-Blickrichtung
    const I = this.I;
    I.vx = this.vel.x; I.vz = this.vel.z; I.eyaw = eyaw; I.st = this.st; I.fl = this.fl; I.air = (this.fl & 64) !== 0;
    I.pitch = this.pitch; I.lean = this.lean;
    this.anim.move(dt, I);
    const sp = this.anim.sp;
    // Wurzel (beim Liegen liegt der Koerper um die Position herum, nicht davor)
    const pk = this.anim.proneK;
    this.root.position.copy(this.pos);
    if (pk > 0.01) { this.root.position.x -= Math.sin(eyaw) * 0.7 * pk; this.root.position.z -= Math.cos(eyaw) * 0.7 * pk; }
    this.capsule.setNextKinematicTranslation({ x: this.pos.x, y: this.pos.y, z: this.pos.z });
    const crouch = this.st >= 1;
    // Schritte hoerbar (wichtig zum Orten!)
    if (this.pos.y - this.prev.y > -0.5) {
      this.stepAcc += sp * dt;
      const stepLen = crouch ? 0.6 : this.anim.stepLength;
      if (this.stepAcc > stepLen && sp > 0.4) {
        this.stepAcc = 0;
        const run = sp > 3.6;
        const vol = crouch ? 0.18 : run ? 0.75 : sp < 1.4 ? 0.22 : 0.42;
        const p = _v.copy(this.pos).setY(this.pos.y + 0.05);
        g.audio.play('step_concrete', { pos: p.clone(), volume: vol, maxDist: run ? 40 : 22, pitch: 0.08, reverb: 0.15 });
        if (g.level.onGlass(this.pos)) g.audio.play('glass_step', { pos: p.clone(), volume: vol * 1.3 + 0.15, maxDist: 30, reverb: 0.1 });
      }
    }
    // Sichtbarkeit und Detailstufe
    const cam = g.engine.camera;
    const dist = cam.position.distanceTo(this.pos);
    _sphere.center.set(this.pos.x, this.pos.y + 0.9, this.pos.z);
    const inView = (g.engine.frustum ? g.engine.frustum.intersectsSphere(_sphere) : true) && !this.occluded;   // hinter Waenden: src/render/Occlusion.js
    this.model.visible = (inView || dist < 3) && !this.hiddenForSpectate;
    if (inView && !this.wasIn) this.needPose = true;
    this.wasIn = inView;
    this.dist = dist;
    // Detailstufe: leichte Fassung in der Ferne (Hysterese), Schatten nur nah
    if (this.lite) { const v = this.liteLvl; this._setLiteLvl(dist > (v === 2 ? 20 : 22) ? 2 : dist > (v >= 1 ? 6.5 : 7.5) ? 1 : 0); if (this.cur && this.cur.far) { const f = dist > (this.cur.isFar ? 11 : 13); if (f !== this.cur.isFar) { this.cur.isFar = f; this.cur.near.visible = !f; this.cur.far.visible = f; if (this.cur.att) this.cur.att.visible = !f; } } }
    else if (this.loMeshes.length) this._setLod(mgr.lite ? dist > (this.lod ? 7.5 : 8.5) : dist > (this.lod ? 14 : 17));
    if (this.outfit) this.outfit.setDist(dist);
    const shadowNear = !mgr.turbo && dist < (this._shadowOn ? 26 : 22);
    if (shadowNear !== this._shadowOn) { this._shadowOn = shadowNear; for (const m of this.hiMeshes) m.castShadow = shadowNear; }
    // Pose: weit entfernte oder unsichtbare Figuren seltener rechnen
    const turbo = mgr.turbo;
    const step = !inView ? 0.12 : dist > 40 ? (turbo ? 0.1 : 0.05) : dist > 22 ? (turbo ? 0.05 : 0.033) : (turbo ? 0.033 : 0);
    this.animAcc += dt;
    if (this.animAcc >= step || this.needPose) {
      const a = Math.min(this.animAcc, 0.25);
      this.animAcc = 0; this.needPose = false;
      // Waffe nachtraeglich geliefert (Waffen-Modell wurde erst jetzt geladen)?
      if (this.cur && mgr.gunRes(this.w).res !== this.cur.src) this._switch(this.w);
      this.anim.pose(a, I, this._foreFn);
    }
    this.indoorT -= dt;
    if (this.indoorT <= 0) {
      this.indoorT = 0.25;
      const indoor = g.level.isIndoor(_v.set(this.pos.x, this.pos.y + 1, this.pos.z));
      if (indoor !== this.wasIndoor) {
        this.wasIndoor = indoor;
        const e = indoor ? 0.12 : 1;
        for (const m of this.hiMeshes) m.material.envMapIntensity = e;
        for (const m of this.loMeshes) m.material.envMapIntensity = e;
      }
    }
  }

  postPhysics() { if (this.ragdoll && !this.frozen) this.ragdoll.sync(); }
}

// ------------------------------------------------------------------ Verwaltung (ersetzt die alte KI-Verwaltung)
export class Avatars {
  constructor(game) {
    this.game = game;
    this.map = new Map();
    this.list = [];
    this.info = new Map();   // id -> { name, team, bot, color }
    this.lights = [];
    this.turbo = !!game.settings.get('turbo');
    this.lite = ['turbo', 'low'].includes(game.settings.get('preset')) || this.turbo;     // schwache Grafik: leichte Figur ab 8 m, Zusatzteile in einem Zeichenaufruf
    this.gunCache = new Map();
    this.ragdolls = [];
    this.maxRagdolls = 4;
  }

  async load() {
    const g = this.game;
    const A = g.assets;
    const turbo = this.turbo;
    const opt = (p) => A.gltf(p).catch(() => null);
    if (this.lite) { try { await this._loadLite(opt); return; } catch (e) { console.warn('[Figuren] leichte Fassung fehlt, nehme die normale', e); } }
    const [eHi, eLo, oHi, oLo, g17, pb] = await Promise.all([opt('assets/models/enemy_operator.glb'), opt('assets/models/enemy_operator_lod.glb'),
      opt('assets/models/opfor_operator.glb'), opt('assets/models/opfor_operator_lod.glb'), A.gltf('assets/models/g17_lod.glb'), opt('assets/models/player_body.glb')]);
    // Sprung-Bewegungen stammen aus dem Koerper-Modell (gleiches Skelett)
    let extra = [];
    if (pb) {
      fixClips(pb.scene, pb.animations);
      extra = splitClips(pb.animations).lower.filter((c) => c.name === 'jump_loop' || c.name === 'jump_land');
    }
    const kit = (hi, lo) => {
      // Nur der Potato-Modus nimmt nah die leichte Fassung: sie sieht aus der Naehe zerknittert aus
      const potato = g.settings.get('preset') === 'turbo';
      const base = potato && lo ? lo : hi;
      const fit = fixClips(base.scene, base.animations);   // zuerst: korrigiert die Hueftspur, danach erst teilen
      const L = splitClips(base.animations);
      return { gltf: base, lodGltf: potato ? null : lo, fit, layers: { lower: [...L.lower, ...extra], upper: L.upper }, own: true };
    };
    const hiA = eHi || eLo;
    if (!hiA) throw new Error('Figuren-Modell fehlt');
    this.kits = { A: kit(hiA, eLo) };
    this.kits.B = oHi || oLo ? kit(oHi || oLo, oLo) : { ...this.kits.A, own: false };
    this.res = { pistol: this._pistolParts(g17), rifle: null, knife: this._knifeRes(), nade: this._nadeRes() };
    // Lang-Fallback: AK ueber die Waffen-Schnittstelle, sonst aus dem Ego-Rig einfrieren
    try { const m = await this._modelRes('ak74m'); if (m) this.res.rifle = m; } catch (e) { /* weiter unten */ }
    if (!this.res.rifle) { try { this.res.rifle = this._rifleParts(); } catch (e) { this.res.rifle = null; } }
    this._finish();
  }

  // PC ohne Grafikkarte: Figuren aus einem Netz, Waffen in einem gemeinsamen Atlas (tools/make_figures.mjs, make_farguns.mjs)
  async _loadLite(opt) {
    const [a, b, guns, body] = await Promise.all([opt('assets/models/fig_a.glb'), opt('assets/models/fig_b.glb'), opt('assets/models/farguns.glb'), opt('assets/models/fig_p.glb')]);
    if (!a || !b) throw new Error('fig_a/fig_b.glb fehlt');
    let extra = [];
    if (body) { fixClips(body.scene, body.animations); extra = splitClips(body.animations).lower.filter((c) => c.name === 'jump_loop' || c.name === 'jump_land'); }
    const kit = (g) => { const fit = fixClips(g.scene, g.animations), L = splitClips(g.animations); return { gltf: g, lodGltf: null, lite: prepareLite(g), fit, layers: { lower: [...L.lower, ...extra], upper: L.upper }, own: true }; };
    this.kits = { A: kit(a), B: kit(b) };
    this.farGuns = {};
    if (guns) {
      guns.scene.updateMatrixWorld(true);
      let mat = null;                       // alle Waffen teilen sich ein Material
      const get = (n) => { const o = guns.scene.getObjectByName(n); mat = mat || (o && o.material); return o && { geometry: o.geometry, material: mat, matrix: o.matrixWorld.clone() }; };
      for (const id of WEAPON_IDS) { const n = get('near_' + id), f = get('far_' + id); if (n && f) this.farGuns[id] = [n, f]; }
    }
    this.res = { pistol: null, rifle: null, knife: this._knifeRes(), nade: this._nadeRes() };
    this.res.pistol = await this._modelRes('g17'); this.res.rifle = await this._modelRes('ak74m').catch(() => null) || this.res.pistol;
    this._finish();
  }

  _finish() {
    const g = this.game;
    // Taschenlampen der anderen (die drei naechsten leuchten echt)
    for (let i = 0; i < 3; i++) {
      const s = new THREE.SpotLight(0xf2f6ff, 0, 30, 0.42, 0.5, 2);
      g.engine.scene.add(s, s.target);
      this.lights.push(s);
    }
    // Vorrat an Figuren anlegen (Shader schon beim Laden bauen)
    for (let i = 0; i < 4; i++) this._pool(this._make(-1 - i, i % 2 ? 'B' : 'A'));
    // zwei davon einmal mit Outfit: sonst baut der Browser den Muster-Shader erst beim ersten Bot im Spiel, und das Bild steht
    for (const a of this.free.slice(0, 2)) { a.setGuns([1, 2, 7, 0, 0, 0]); a._switch(1); a.team = 'A'; a.setOutfit(WARM_OUTFIT); a.team = null; a.outfit?._updateFar(); }
  }

  _make(id, kit) { const a = new Avatar(this, id, kit); this.list.push(a); return a; }
  _pool(a) { a.hide(); a.id = 0; this.free = this.free || []; this.free.push(a); }
  // welches Modell: Team B bekommt den Tarnfleck-Operator, ohne Teams (FFA) abwechselnd
  kitFor(id) { const t = this.info.get(id)?.team; return t === 'B' || (!t && id % 2) ? 'B' : 'A'; }

  get(id) {
    let a = this.map.get(id);
    if (!a) {
      const kit = this.kitFor(id);
      const fi = this.free ? this.free.findIndex((f) => f.kit === kit) : -1;
      a = fi >= 0 ? this.free.splice(fi, 1)[0] : this._make(id, kit);
      a.id = id;
      a.dead = false; a.alive = false; a.hiddenForSpectate = false; a.pooled = false; a.hasTgt = false; a.frozen = false; a.w = -1; a.vel.set(0, 0, 0);
      a.anim.reset();
      this.map.set(id, a);
      const inf = this.info.get(id);
      if (inf) { a.setInfo(inf.name, inf.team, inf.bot, inf.color); a.setOutfit(inf.of); a.setGuns(inf.gl); }
      else { a.setOutfit(''); a.setGuns(null); }
    }
    return a;
  }

  remove(id) { const a = this.map.get(id); if (!a) return; this.map.delete(id); this._pool(a); }
  clear() { for (const id of [...this.map.keys()]) this.remove(id); this.info.clear(); }

  setRoster(list, myId, ofs, gls) {
    const ids = new Set();
    for (const row of list) {
      const [id, name, team, bot] = row;
      const color = Number.isInteger(row[11]) ? row[11] : Math.abs(id) % PLAYER_COLORS.length;   // fehlt die Farbe noch: aus der id
      ids.add(id);
      const of = ofs && typeof ofs[id] === 'string' ? ofs[id] : '';
      const gl = gls && Array.isArray(gls[id]) ? gls[id] : null;
      this.info.set(id, { name, team, bot: !!bot, color, of, gl });
      const a = this.map.get(id);
      if (a && a.kit !== this.kitFor(id) && this.kits.B.own) {
        // Teamwechsel: anderes Modell noetig
        const was = a.alive; const p = a.pos.clone(), y = a.yaw;
        this.remove(id);
        const n = this.get(id);
        if (was) n.spawn(p, y);
      } else if (a) { a.setInfo(name, team, !!bot, color); a.setOutfit(of); a.setGuns(gl); }
    }
    for (const id of [...this.map.keys()]) if (!ids.has(id) && id !== myId) this.remove(id);
  }

  // ---- Ragdolls: hoechstens vier gleichzeitig, der aelteste wird eingefroren
  ragdollAdded(a) {
    this.ragdolls.push(a);
    while (this.ragdolls.length > this.maxRagdolls) { const o = this.ragdolls.shift(); o.freezeRagdoll(); }
  }
  ragdollGone(a) { const i = this.ragdolls.indexOf(a); if (i >= 0) this.ragdolls.splice(i, 1); }

  // ---- Waffen-Modelle fuer die Hand (Netznummer -> Ergebnis, bis das echte Modell da ist: Rueckfall)
  gunRes(w) {
    let e = this.gunCache.get(w);
    if (!e) {
      e = { res: this._fallback(w), real: false };
      this.gunCache.set(w, e);
      const id = WEAPON_IDS[w];
      if (id) this._modelRes(id).then((r) => { if (r) { e.res = r; e.real = true; } }).catch(() => {});
    }
    return e;
  }
  _fallback(w) {
    const k = kindOf(w);
    return (k === 'knife' ? this.res.knife : k === 'nade' ? this.res.nade : k === 'long' ? this.res.rifle : null) || this.res.pistol;
  }
  // weapons.gunModel(id) -> { meshes, frame, muzzle, fore, kind, length }
  async _modelRes(id) {
    const wm = this.game.weapons;
    if (!wm || typeof wm.gunModel !== 'function') return null;
    const m = await wm.gunModel(id);
    if (!m || !m.meshes || !m.meshes.length || !m.frame) return null;
    const fg = this.farGuns && this.farGuns[id];                       // schwache Grafik: ein Netz je Waffe, zwei Stufen
    const kind = m.kind === 'long' ? 'long' : m.kind === 'pistol' ? 'pistol' : kindOf(WEAPON_IDS.indexOf(id)) === 'long' ? 'long' : 'pistol';
    const len = m.length || (kind === 'long' ? 0.9 : 0.19);
    const L = m.frame.L, U = m.frame.U;
    const muzzle = m.muzzle ? m.muzzle.clone() : L.clone().multiplyScalar(len * 0.6);
    const fore = m.fore ? m.fore.clone() : kind === 'long' ? L.clone().multiplyScalar(len * 0.27).addScaledVector(U, -0.01) : null;
    return { meshes: fg || m.meshes, lod: !!fg, frame: m.frame, muzzle, fore, kind, length: len };
  }

  // Messer und Granate: einfache Teile (kommen nicht aus der Waffen-Schnittstelle)
  _knifeRes() {
    const mk = (geo, mat, x) => ({ geometry: geo, material: mat, matrix: new THREE.Matrix4().makeTranslation(x, 0, 0) });
    const handle = new THREE.BoxGeometry(0.11, 0.024, 0.02), blade = new THREE.BoxGeometry(0.15, 0.03, 0.004);
    const mh = new THREE.MeshStandardMaterial({ color: 0x1c1c1c, roughness: 0.8, metalness: 0.1 }), mb = new THREE.MeshStandardMaterial({ color: 0x9aa0a6, roughness: 0.35, metalness: 0.9 });
    return { meshes: [mk(handle, mh, 0), mk(blade, mb, 0.13)], frame: { L: new THREE.Vector3(1, 0, 0), U: new THREE.Vector3(0, 1, 0), R: new THREE.Vector3(0, 0, 1) }, muzzle: new THREE.Vector3(0.2, 0, 0), fore: null, kind: 'pistol', length: 0.2 };
  }
  _nadeRes() {
    const body = new THREE.SphereGeometry(0.036, 12, 10), cap = new THREE.CylinderGeometry(0.012, 0.012, 0.03, 8);
    const mb = new THREE.MeshStandardMaterial({ color: 0x3d4630, roughness: 0.7, metalness: 0.2 });
    const T = (x, y) => new THREE.Matrix4().makeTranslation(x, y, 0);
    return { meshes: [{ geometry: body, material: mb, matrix: T(0.03, 0) }, { geometry: cap, material: mb, matrix: T(0.03, 0.04) }], frame: { L: new THREE.Vector3(1, 0, 0), U: new THREE.Vector3(0, 1, 0), R: new THREE.Vector3(0, 0, 1) }, muzzle: new THREE.Vector3(0.05, 0, 0), fore: null, kind: 'pistol', length: 0.08 };
  }

  // Glock in echter Groesse, Ursprung im Griff
  _pistolParts(g17) {
    g17.scene.updateMatrixWorld(true);
    const parts = {};
    g17.scene.traverse((o) => {
      if (!o.isMesh) return;
      const n = o.name.toLowerCase();
      if (n.includes('slide')) parts.slide = o; else if (n.includes('frame')) parts.frame = o; else if (n.startsWith('mag_full_')) parts.mag = o;
      else if (n.includes('lens')) parts.lens = o; else if (n.includes('olight')) parts.light = o;
    });
    const sp = meshPoints(parts.slide, 3), mp = meshPoints(parts.mag, 4);
    const fr = pistolFrame(sp, mp);
    const [l0, l1] = project(sp, fr.L), [u0, u1] = project(sp, fr.U), [r0, r1] = project(sp, fr.R);
    const s = 0.186 / (l1 - l0);
    const grip = centroid(mp);
    const M = new THREE.Matrix4().makeScale(s, s, s).multiply(new THREE.Matrix4().makeTranslation(-grip.x, -grip.y, -grip.z));
    const meshes = [];
    for (const k of ['frame', 'slide', 'mag', 'light', 'lens']) { const m = parts[k]; if (m) meshes.push({ geometry: m.geometry, material: m.material, matrix: new THREE.Matrix4().multiplyMatrices(M, m.matrixWorld) }); }
    const muzzle = fr.L.clone().multiplyScalar(l1).addScaledVector(fr.U, u0 + (u1 - u0) * 0.42).addScaledVector(fr.R, (r0 + r1) / 2).applyMatrix4(M);
    return { meshes, frame: fr, muzzle, fore: null, kind: 'pistol', length: 0.186 };
  }

  // AK-74M aus dem Ego-Rig "einfrieren" (gehaeutetes Modell in der Ruhepose -> festes Modell in echter Groesse)
  _rifleParts() {
    const rifle = this.game.weapons && this.game.weapons.list[1];
    if (!rifle || !rifle.vm) return null;
    const root = rifle.vm.root;
    root.updateMatrixWorld(true);
    const rootInv = new THREE.Matrix4().copy(root.matrixWorld).invert();
    // neues AK (Einzelteile an den Knochen) -> fuer die Figuren in Waffen-Koordinaten einfrieren
    if (rifle.vm.hqParts && rifle.vm.hqParts.length) return this._rifleFromParts(rifle, root, rootInv);
    let body = null, most = 0;
    root.traverse((o) => { if (o.isSkinnedMesh && !/arms/i.test(o.material.name)) { const n = o.geometry.attributes.position.count; if (n > most) { most = n; body = o; } } });
    if (!body) return null;
    const src = body.geometry;
    const pos = src.attributes.position;
    const out = new Float32Array(pos.count * 3);
    const v = new THREE.Vector3();
    const toRig = new THREE.Matrix4().multiplyMatrices(rootInv, body.matrixWorld);
    for (let i = 0; i < pos.count; i++) { body.getVertexPosition(i, v); v.applyMatrix4(toRig); out[i * 3] = v.x; out[i * 3 + 1] = v.y; out[i * 3 + 2] = v.z; }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(out, 3));
    if (src.attributes.uv) geo.setAttribute('uv', src.attributes.uv);
    if (src.index) geo.setIndex(src.index);
    geo.computeVertexNormals();
    const pts = [];
    for (let i = 0; i < pos.count; i += 3) pts.push(new THREE.Vector3(out[i * 3], out[i * 3 + 1], out[i * 3 + 2]));
    const L = mainAxis(pts);
    // Muendung liegt vorn (Socket "muzzle" im Rig)
    const mz = new THREE.Vector3();
    if (rifle.vm.sockets.muzzle) { rifle.vm.sockets.muzzle.getWorldPosition(mz); mz.applyMatrix4(rootInv); }
    const c = centroid(pts);
    if (mz.clone().sub(c).dot(L) < 0) L.negate();
    const up = new THREE.Vector3(0, 1, 0);
    const U = up.clone().addScaledVector(L, -up.dot(L)).normalize();
    const R = new THREE.Vector3().crossVectors(L, U).normalize();
    const [l0, l1] = project(pts, L), [u0, u1] = project(pts, U);
    const s = 0.943 / (l1 - l0);
    // Griff: etwa 35 % von hinten, unten
    const grip = L.clone().multiplyScalar(l0 + (l1 - l0) * 0.36).addScaledVector(U, u0 + (u1 - u0) * 0.35).addScaledVector(R, c.dot(R));
    const M = new THREE.Matrix4().makeScale(s, s, s).multiply(new THREE.Matrix4().makeTranslation(-grip.x, -grip.y, -grip.z));
    const muzzle = (mz.lengthSq() > 0 ? mz : L.clone().multiplyScalar(l1)).clone().applyMatrix4(M);
    // Handschutz: hier greift die linke Hand zu (Zweihand-Griff)
    const fore = L.clone().multiplyScalar(l0 + (l1 - l0) * 0.63).addScaledVector(U, u0 + (u1 - u0) * 0.32).addScaledVector(R, c.dot(R)).applyMatrix4(M);
    return { meshes: [{ geometry: geo, material: body.material, matrix: M }], frame: { L, U, R }, muzzle, fore, kind: 'long', length: 0.943 };
  }

  _rifleFromParts(rifle, root, rootInv) {
    const items = rifle.vm.hqParts.map((m) => ({ m, toRig: new THREE.Matrix4().multiplyMatrices(rootInv, m.matrixWorld) }));
    const pts = [];
    const v = new THREE.Vector3();
    for (const { m, toRig } of items) {
      const pos = m.geometry.attributes.position;
      for (let i = 0; i < pos.count; i += 3) pts.push(v.fromBufferAttribute(pos, i).clone().applyMatrix4(toRig));
    }
    const L = mainAxis(pts);
    const mz = new THREE.Vector3();
    if (rifle.vm.sockets.muzzle) { rifle.vm.sockets.muzzle.getWorldPosition(mz); mz.applyMatrix4(rootInv); }
    const c = centroid(pts);
    if (mz.clone().sub(c).dot(L) < 0) L.negate();
    const up = new THREE.Vector3(0, 1, 0);
    const U = up.clone().addScaledVector(L, -up.dot(L)).normalize();
    const R = new THREE.Vector3().crossVectors(L, U).normalize();
    const [l0, l1] = project(pts, L), [u0, u1] = project(pts, U);
    const s = 0.943 / (l1 - l0);
    const grip = L.clone().multiplyScalar(l0 + (l1 - l0) * 0.36).addScaledVector(U, u0 + (u1 - u0) * 0.35).addScaledVector(R, c.dot(R));
    const M = new THREE.Matrix4().makeScale(s, s, s).multiply(new THREE.Matrix4().makeTranslation(-grip.x, -grip.y, -grip.z));
    const muzzle = (mz.lengthSq() > 0 ? mz : L.clone().multiplyScalar(l1)).clone().applyMatrix4(M);
    const fore = L.clone().multiplyScalar(l0 + (l1 - l0) * 0.63).addScaledVector(U, u0 + (u1 - u0) * 0.32).addScaledVector(R, c.dot(R)).applyMatrix4(M);
    const meshes = items.map(({ m, toRig }) => ({ geometry: m.geometry, material: m.material, matrix: M.clone().multiply(toRig) }));
    return { meshes, frame: { L, U, R }, muzzle, fore, kind: 'long', length: 0.943 };
  }

  // fuer Waffen: wie die alte Gegner-Verwaltung
  raycast(o, d, maxDist) {
    let best = null;
    for (const a of this.map.values()) {
      if (this.game.mode?.teams && a.team && a.team === this.game.myTeam) continue;   // keine Teamtreffer
      const h = a.raycast(o, d, maxDist);
      if (h && (!best || h.distance < best.distance)) best = h;
    }
    return best;
  }
  noise() {}
  explosion() {}
  get alive() { return [...this.map.values()].filter((a) => a.alive); }

  update(dt) {
    const net = this.game.net;
    // Figuren fuer alle anlegen, die im Server-Bild leben (auch die, die schon vor uns da waren)
    for (const id of net.ids()) if (id !== net.myId && !this.map.has(id)) this.get(id);
    for (const [id, a] of this.map) {
      if (id === net.myId) continue;
      if (a.alive || !a.dead) {
        const kc = this.game.killcam, s = kc && kc.on ? kc.sample(id) : net.sample(id);
        if (s && (a.alive || net.latest(id))) a.applySample(s, dt);
      }
      a.update(dt);
    }
    if (this.turbo) (this.shadows || (this.shadows = new FigureShadows(this.game))).update(this.map.values());
    // Taschenlampen der naechsten drei
    const cam = this.game.engine.camera.position;
    let lit = this._lit || (this._lit = []);
    lit.length = 0;
    for (const a of this.map.values()) if (a.alive && (a.fl & 4) && a.id !== net.myId && !a.hiddenForSpectate) lit.push(a);
    if (lit.length > 1) lit.sort((x, y) => x.pos.distanceToSquared(cam) - y.pos.distanceToSquared(cam));
    this.lights.forEach((L, i) => {
      const a = lit[i];
      if (!a) { L.intensity = 0; return; }
      const p = a.muzzle(_v);
      const cp = Math.cos(a.pitch);
      _v2.set(-Math.sin(a.yaw) * cp, Math.sin(a.pitch), -Math.cos(a.yaw) * cp);
      L.position.copy(p).addScaledVector(_v2, -0.05);
      L.target.position.copy(p).addScaledVector(_v2, 5);
      L.intensity = 260;
    });
  }

  postPhysics() { for (const a of this.map.values()) a.postPhysics(); }
}
