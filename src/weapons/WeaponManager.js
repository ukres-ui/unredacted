import * as THREE from 'three';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import W from '../data/weapons.json';
import { Viewmodel } from './Viewmodel.js';
import { Firearm } from './Firearm.js';
import { Knife } from './Knife.js';
import { Grenade } from './Grenade.js';
import { pistolFrame, mainAxis, project, centroid, meshPoints, dominantBone, centerTop } from '../core/geom.js';
import { traceBullet } from './Ballistics.js';
import { MedItem } from './MedItem.js';

// Waffenverwaltung: laedt die Ego-Rigs, setzt die Glock 17 in das Pistolen-Rig ein, legt Anschlusspunkte an
// (Muendung, Auswurf, Lampe, Kimme, Korn), wechselt Waffen und wertet Treffer aus. (UE: UInventoryComponent.)

const G17_OVER_XD = 186 / 157; // Schlittenlaenge Glock 17 / Springfield XD Sub-Compact

const PISTOL_CLIPS = { FPS_Pistol_Idle: 'idle', FPS_Pistol_Walk: 'walk', FPS_Pistol_Fire: 'fire', FPS_Pistol_Reload_easy: 'reload', FPS_Pistol_Reload_full: 'reload_empty' };
const AK_CLIPS = { AK_Idle: 'idle', AK_Draw: 'draw', AK_Walk: 'walk', AK_Run: 'run', AK_Shot: 'fire', AK_Reload: 'reload', AK_Reload_var2: 'reload_var2', AK_Reload_full: 'reload_empty' };
const renamer = (map) => (n) => { const s = n.split('|').pop(); return map[s] || s; };

export class WeaponManager {
  constructor(game) {
    this.game = game;
    this.list = [];
    this.index = -1;
    this.current = null;
    this.fov = 1;
    this.switching = null;
    this.lowerUntil = 0;
    this.hudUntil = 0;
    this.quick = null;
  }

  async load() {
    const A = this.game.assets;
    const [pistolG, g17G, akG, akHQ, knifeG, m67G] = await Promise.all([
      A.gltf('assets/models/vm_pistol_rig.glb'), A.gltf('assets/models/g17.glb'), A.gltf('assets/models/vm_ak74m_rig.glb'), A.gltf('assets/models/ak74m_fjh.glb').catch(() => null),
      A.gltf('assets/models/vm_knife_rig.glb'), A.gltf('assets/models/m67.glb'),
    ]);
    this.g17G = g17G;
    this.m67G = m67G;
    const pistol = this._buildPistol(pistolG, g17G);
    const rifle = this._buildRifle(akG, akHQ);
    // gleiche Arme -> gleiche Texturen (spart Grafikspeicher)
    this._shareArms(rifle.vm, pistol.vm);
    // Das Messer-Rig hat keinen Kamera-Knochen: Augenpunkt ueber den Schultern (Rig in cm, Arme zeigen nach +Z)
    const KNIFE_CAM = { pos: [1, 25, -35], fwd: [0, -0.06, 1], scale: 0.01 };
    const knifeVm = new Viewmodel(this.game, knifeG, { gunBone: (n) => /^R_wrist/i.test(n), camFrame: KNIFE_CAM, rename: (n) => n.split('|').pop() });
    knifeVm.calibrate('__none__');
    const knife = new Knife(this, knifeVm, W.knife);
    const grenVm = new Viewmodel(this.game, { scene: SkeletonUtils.clone(knifeG.scene), animations: knifeG.animations }, { gunBone: (n) => /^R_wrist/i.test(n), camFrame: KNIFE_CAM, rename: (n) => n.split('|').pop() });
    grenVm.calibrate('__none__');
    const grenade = new Grenade(this, grenVm, W.m67, m67G);
    // PvP-Ausruestung: Pistole, Sturmgewehr, Messer, Granate (keine Medizin)
    this.list = [pistol, rifle, knife, grenade];
    this.weaponCount = 4;
  }

  _shareArms(from, to) {
    let a = null, b = null;
    from.root.traverse((o) => { if (o.isMesh && /arms/i.test(o.material.name)) a = o; });
    to.root.traverse((o) => { if (o.isMesh && /arms/i.test(o.material.name)) b = o; });
    if (a && b && a.geometry.attributes.position.count === b.geometry.attributes.position.count) b.material = a.material;
  }

  // ---------------------------------------------------------------- Glock 17 in das Pistolen-Rig einsetzen
  _buildPistol(rigG, g17G) {
    const vm = new Viewmodel(this.game, rigG, {
      camBone: (n) => /^Head_Cam/.test(n) && !/end/i.test(n),
      gunBone: (n) => /^PBody/.test(n),
      gunDist: 0.42,
      rename: renamer(PISTOL_CLIPS),
    });
    vm.calibrate('idle');
    // Teile der alten XD-Pistole finden (gehaeutete Meshes, die nicht die Arme sind)
    const xd = {};
    vm.root.traverse((o) => {
      if (!o.isSkinnedMesh || /arms/i.test(o.material.name)) return;
      const b = dominantBone(o);
      if (!b) return;
      if (/^Rif/.test(b.name)) xd.slide = o;
      else if (/^Pmag/.test(b.name)) xd.mag = o;
      else if (/^PBody/.test(b.name)) xd.frame = o;
    });
    const bones = {
      PBody: vm.findBone((n) => /^PBody/.test(n)),
      Rif: vm.findBone((n) => /^Rif/.test(n) && !/end/i.test(n)),
      Pmag: vm.findBone((n) => /^Pmag/.test(n) && !/end/i.test(n)),
    };
    const xs = meshPoints(xd.slide, 2), xm = meshPoints(xd.mag, 2);
    const fx = pistolFrame(xs, xm);
    const [xl0, xl1] = project(xs, fx.L), [, xu1] = project(xs, fx.U), [xr0, xr1] = project(xs, fx.R);
    const ax = fx.L.clone().multiplyScalar(xl0).addScaledVector(fx.U, xu1).addScaledVector(fx.R, (xr0 + xr1) / 2);
    // Glock-Teile
    g17G.scene.updateMatrixWorld(true);
    const parts = {};
    g17G.scene.traverse((o) => {
      if (!o.isMesh) return;
      const n = o.name.toLowerCase();
      if (n.includes('slide')) parts.slide = o;
      else if (n.includes('frame')) parts.frame = o;
      else if (n.startsWith('mag_full_')) parts.mag = o;
      else if (n.includes('lens')) parts.lens = o;
      else if (n.includes('olight')) parts.light = o;
    });
    const gs = meshPoints(parts.slide, 2), gm = meshPoints(parts.mag, 3);
    const gf = pistolFrame(gs, gm);
    const [gl0, gl1] = project(gs, gf.L), [, gu1] = project(gs, gf.U), [gr0, gr1] = project(gs, gf.R);
    const ag = gf.L.clone().multiplyScalar(gl0).addScaledVector(gf.U, gu1).addScaledVector(gf.R, (gr0 + gr1) / 2);
    const s = ((xl1 - xl0) * G17_OVER_XD) / (gl1 - gl0);
    const Mx = new THREE.Matrix4().makeBasis(fx.L, fx.U, fx.R);
    const Mg = new THREE.Matrix4().makeBasis(gf.L, gf.U, gf.R).transpose();
    const T = new THREE.Matrix4().makeTranslation(ax.x, ax.y, ax.z)
      .multiply(Mx).multiply(Mg)
      .multiply(new THREE.Matrix4().makeScale(s, s, s))
      .multiply(new THREE.Matrix4().makeTranslation(-ag.x, -ag.y, -ag.z));
    const place = (src, bone) => {
      if (!src) return null;
      const m = new THREE.Mesh(src.geometry, src.material);
      m.matrix.multiplyMatrices(T, src.matrixWorld);
      m.matrix.decompose(m.position, m.quaternion, m.scale);
      m.frustumCulled = false;
      vm.root.add(m);
      m.updateMatrixWorld(true);
      (bone || vm.root).attach(m);
      return m;
    };
    place(parts.frame, bones.PBody);
    place(parts.light, bones.PBody);
    place(parts.lens, bones.PBody);
    place(parts.slide, bones.Rif || bones.PBody);
    place(parts.mag, bones.Pmag || bones.PBody);
    for (const k of Object.keys(xd)) xd[k].visible = false;
    // Anschlusspunkte aus dem eingesetzten Schlitten (in Rig-Koordinaten)
    const sp = gs.map((p) => p.clone().applyMatrix4(T));
    const L = fx.L, U = fx.U, R = fx.R;
    const [l0, l1] = project(sp, L), [u0, u1] = project(sp, U), [r0, r1] = project(sp, R);
    const rc = (r0 + r1) / 2, len = l1 - l0;
    const P = (l, u, r) => L.clone().multiplyScalar(l).addScaledVector(U, u).addScaledVector(R, r);
    vm.addSocket('muzzle', bones.PBody, P(l1 + len * 0.01, u0 + (u1 - u0) * 0.42, rc), L);
    vm.addSocket('eject', bones.Rif || bones.PBody, P(l0 + len * 0.55, u0 + (u1 - u0) * 0.8, r1), R.clone().add(U.clone().multiplyScalar(0.6)));
    // Visier: Oberkante der Kimme hinten, Spitze des Korns vorn (Mittelstreifen), Mitte quer aus der Kimme
    const rearPts = sp.filter((p) => p.dot(L) < l0 + len * 0.14 && p.dot(U) > u1 - len * 0.05);
    const [kr0, kr1] = project(rearPts.length ? rearPts : sp, R);
    const kc = (kr0 + kr1) / 2;
    const kTop = rearPts.reduce((m, p) => Math.max(m, p.dot(U)), -Infinity);
    const kl = rearPts.length ? rearPts.reduce((s2, p) => s2 + p.dot(L), 0) / rearPts.length : l0 + len * 0.05;
    const post = centerTop(sp, L, U, R, kc, l1 - len * 0.14, l1, len * 0.006);
    // Visier sitzt auf dem Schlitten -> an den Schlitten-Knochen haengen (folgt ihm exakt)
    vm.addSocket('rear', bones.Rif || bones.PBody, P(kl, Number.isFinite(kTop) ? kTop : u1, kc));
    vm.addSocket('front', bones.Rif || bones.PBody, P(post ? post.l : l1 - len * 0.05, post ? post.u : u1, kc));
    if (parts.lens) {
      const lp = meshPoints(parts.lens, 1).map((p) => p.applyMatrix4(T));
      const c = centroid(lp);
      const [, ll1] = project(lp, L);
      vm.addSocket('lamp', bones.PBody, c.clone().addScaledVector(L, ll1 - c.dot(L) + len * 0.01), L);
    }
    // Waffe minimal unter die Augenlinie: Korn steht sichtbar in der Kimme
    vm.adsDrop = 0.0010;
    const data = W.g17;
    return new Firearm(this, 'g17', vm, data, { idle: 'idle', walk: 'walk', fire: 'fire', reload: 'reload', reloadEmpty: 'reload_empty' });
  }

  // ---------------------------------------------------------------- AK-74M
  _buildRifle(rigG, hqG = null) {
    const vm = new Viewmodel(this.game, rigG, {
      camBone: (n) => /^Head_Cam/.test(n) && !/end/i.test(n),
      gunBone: (n) => /^PBody/.test(n),
      gunDist: 0.36,
      rename: renamer(AK_CLIPS),
    });
    vm.calibrate('idle');
    let body = null, most = 0;
    vm.root.traverse((o) => {
      if (!o.isSkinnedMesh || /arms/i.test(o.material.name)) return;
      const n = o.geometry.attributes.position.count;
      if (n > most) { most = n; body = o; }
    });
    const gun = vm.findBone((n) => /^PBody/.test(n));
    let pts = meshPoints(body, 3);
    const L = mainAxis(pts);
    const [l0, l1] = project(pts, L);
    const cam = vm.camPos0;
    if (Math.abs(l0 - cam.dot(L)) > Math.abs(l1 - cam.dot(L))) L.negate();
    let [a0, a1] = project(pts, L);
    const up = new THREE.Vector3(0, 1, 0);
    const U = up.clone().addScaledVector(L, -up.dot(L)).normalize();
    const R = new THREE.Vector3().crossVectors(L, U).normalize();
    // hochwertiges AK-74M (FJH, Sketchfab, CC-BY) in das Rig einsetzen; Animationen bleiben, alte Waffe wird versteckt
    if (hqG) {
      const np = this._swapRifle(vm, body, hqG, pts, L, U, R, a0, a1);
      if (np) { pts = np; [a0, a1] = project(pts, L); }
    }
    const len = a1 - a0;
    const tip = pts.filter((p) => p.dot(L) > a1 - len * 0.012);
    const muzzle = centroid(tip).addScaledVector(L, len * 0.004);
    const topIn = (from, to) => {
      let best = null, bu = -Infinity;
      for (const p of pts) {
        const l = p.dot(L);
        if (l < a0 + len * from || l > a0 + len * to) continue;
        const u = p.dot(U);
        if (u > bu) { bu = u; best = p; }
      }
      return best ? best.clone() : muzzle.clone();
    };
    // Visierlinie: Kimme (Oberkante Visierblatt) -> Korn (Spitze des Kornstifts, nicht die Ohren des Kornschutzes)
    const rearTop = topIn(0.42, 0.56);
    const frontHood = topIn(0.84, 0.95);
    const lf = frontHood.dot(L);
    const hood = pts.filter((p) => Math.abs(p.dot(L) - lf) < len * 0.02 && p.dot(U) > frontHood.dot(U) - len * 0.03);
    const [hr0, hr1] = project(hood, R);
    const rc = (hr0 + hr1) / 2;
    const post = centerTop(pts, L, U, R, rc, lf - len * 0.02, lf + len * 0.02, len * 0.0018);
    const fu = post ? post.u : frontHood.dot(U);
    const fl = post ? post.l : lf;
    const front = L.clone().multiplyScalar(fl).addScaledVector(U, fu).addScaledVector(R, rc);
    const rear = L.clone().multiplyScalar(rearTop.dot(L)).addScaledVector(U, rearTop.dot(U)).addScaledVector(R, rc);
    const [u0, u1] = project(pts, U), [r0, r1] = project(pts, R);
    const rMean = pts.reduce((s, p) => s + p.dot(R), 0) / pts.length;
    const eject = L.clone().multiplyScalar(a0 + len * 0.42).addScaledVector(U, u0 + (u1 - u0) * 0.78).addScaledVector(R, rMean + (r1 - r0) * 0.12);
    vm.addSocket('muzzle', gun, muzzle, L);
    vm.addSocket('eject', gun, eject, R.clone().add(U.clone().multiplyScalar(0.5)));
    // Kimme/Korn: auf die Visierlinie (Oberkanten) legen
    vm.addSocket('rear', gun, rear);
    vm.addSocket('front', gun, front);
    vm.adsDist = W.ak74m.adsDistance;
    // tiefer und etwas weiter weg aus der Huefte, leicht gekantet (wie bei Bodycam-Aufnahmen): Gehaeuse verdeckt nicht mehr das halbe Bild
    vm.hipPos.set(0.012, -0.038, -0.03);
    vm.hipRot.set(0.02, 0, 0.06);
    vm.adsDrop = 0.0012;
    return new Firearm(this, 'ak74m', vm, W.ak74m, { idle: 'idle', walk: 'walk', run: 'run', fire: 'fire', reload: 'reload', reloadAlt: 'reload_var2', reloadEmpty: 'reload_empty', draw: 'draw' });
  }

  // Neues AK-Modell auf die alte Waffe ausrichten (Laenge, Oberkante Gehaeuse, Mitte) und Teile an die Knochen haengen:
  // Gehaeuse an PBody, Verschluss an Rif, Abzug/Sicherung an ihre Knochen, Magazin an Pmag (+ Kopie an Pmag2 fuer das Nachlade-Magazin).
  _swapRifle(vm, oldBody, hqG, oldPts, L, U, R, a0, a1) {
    hqG.scene.updateMatrixWorld(true);
    const parts = [];
    hqG.scene.traverse((o) => { if (o.isMesh) parts.push(o); });
    if (!parts.length) return null;
    const kind = (o) => {
      const n = o.name.toLowerCase();
      if (n.startsWith('shell')) return 'skip';
      if (n.startsWith('magazine') || n.startsWith('round')) return 'mag';
      if (n.startsWith('shutter')) return 'bolt';
      if (n.startsWith('trigger')) return 'trigger';
      if (n.startsWith('modeswitch')) return 'safety';
      return 'body';
    };
    const ptsOf = (list, step = 2) => list.flatMap((o) => meshPoints(o, step));
    const bodyParts = parts.filter((o) => kind(o) !== 'mag' && kind(o) !== 'skip');
    const magParts = parts.filter((o) => kind(o) === 'mag');
    const np = ptsOf(bodyParts, 2), nm = ptsOf(magParts, 2);
    const barrel = ptsOf(parts.filter((o) => /^barrel/i.test(o.name)), 2);
    const nL = mainAxis(np);
    const nc = centroid(np);
    if (barrel.length && centroid(barrel).sub(nc).dot(nL) < 0) nL.negate();
    let nU = nm.length ? nc.clone().sub(centroid(nm)) : new THREE.Vector3(0, 1, 0);
    nU.addScaledVector(nL, -nU.dot(nL)).normalize();
    const nR = new THREE.Vector3().crossVectors(nL, nU).normalize();
    const [b0, b1] = project(np, nL);
    const sc = (a1 - a0) / (b1 - b0);
    // Ankerpunkte: hinteres Ende entlang L, Oberkante Gehaeusedeckel (30-40 % der Laenge), Mitte quer
    const topU = (P, A, Uu, l0, l1, f0, f1) => P.reduce((m, p) => { const l = (p.dot(A) - l0) / (l1 - l0); return l > f0 && l < f1 ? Math.max(m, p.dot(Uu)) : m; }, -Infinity);
    const midR = (P, Rr) => { const [r0, r1] = project(P, Rr); return (r0 + r1) / 2; };
    const oldTop = topU(oldPts, L, U, a0, a1, 0.3, 0.4), newTop = topU(np, nL, nU, b0, b1, 0.3, 0.4);
    const ax = L.clone().multiplyScalar(a0).addScaledVector(U, oldTop).addScaledVector(R, midR(oldPts.filter((p) => p.dot(U) > oldTop - 0.05 * (a1 - a0)), R));
    const ag = nL.clone().multiplyScalar(b0).addScaledVector(nU, newTop).addScaledVector(nR, midR(np.filter((p) => p.dot(nU) > newTop - 0.05 * (b1 - b0)), nR));
    const T = new THREE.Matrix4().makeTranslation(ax.x, ax.y, ax.z)
      .multiply(new THREE.Matrix4().makeBasis(L, U, R))
      .multiply(new THREE.Matrix4().makeBasis(nL, nU, nR).transpose())
      .multiply(new THREE.Matrix4().makeScale(sc, sc, sc))
      .multiply(new THREE.Matrix4().makeTranslation(-ag.x, -ag.y, -ag.z));
    const bone = {
      body: vm.findBone((n) => /^PBody/.test(n)),
      bolt: vm.findBone((n) => /^Rif/.test(n) && !/end/i.test(n)),
      trigger: vm.findBone((n) => /^Trigger/.test(n) && !/end/i.test(n)),
      safety: vm.findBone((n) => /^Safety/.test(n) && !/end/i.test(n)),
      mag: vm.findBone((n) => /^Pmag_/.test(n) || n === 'Pmag'),
      mag2: vm.findBone((n) => /^Pmag2/.test(n) && !/end/i.test(n)),
    };
    const placed = [];
    const put = (src, b, extra = null) => {
      const m = new THREE.Mesh(src.geometry, src.material);
      m.matrix.multiplyMatrices(T, src.matrixWorld);
      if (extra) m.matrix.premultiply(extra);
      m.matrix.decompose(m.position, m.quaternion, m.scale);
      m.frustumCulled = false;
      m.name = 'AKHQ_' + src.name;
      vm.root.add(m);
      m.updateMatrixWorld(true);
      (b || bone.body || vm.root).attach(m);
      placed.push(m);
      return m;
    };
    for (const o of parts) {
      const k = kind(o);
      if (k === 'skip') continue;
      put(o, bone[k] || bone.body);
    }
    // zweites Magazin (wird beim Nachladen eingesetzt): gleiche Lage relativ zu Pmag2 wie das erste relativ zu Pmag
    if (bone.mag && bone.mag2) {
      vm.root.updateMatrixWorld(true);
      const rel = new THREE.Matrix4().multiplyMatrices(bone.mag2.matrixWorld, new THREE.Matrix4().copy(bone.mag.matrixWorld).invert());
      for (const o of magParts) put(o, bone.mag2, rel);
    }
    // alte Waffe ausblenden (Arme bleiben)
    vm.root.traverse((o) => { if (o.isSkinnedMesh && !/arms/i.test(o.material.name)) o.visible = false; });
    // Material: Metall glaenzt etwas, damit die Taschenlampe Kanten zeichnet
    for (const m of placed) { m.castShadow = false; m.receiveShadow = true; if (m.material.envMapIntensity !== undefined) m.material.envMapIntensity = 0.6; }
    vm.hqParts = placed.filter((m) => m.parent !== bone.mag2);
    // echtes Magazin als Fallteil (beim Nachladen faellt es auf den Boden), auf 20 cm Hoehe normiert
    const mg = new THREE.Group();
    const bb = new THREE.Box3();
    for (const o of magParts) {
      const m = new THREE.Mesh(o.geometry, o.material);
      m.matrix.copy(o.matrixWorld); m.matrix.decompose(m.position, m.quaternion, m.scale);
      m.castShadow = true;
      mg.add(m);
    }
    mg.updateMatrixWorld(true);
    bb.setFromObject(mg);
    const sz = bb.getSize(new THREE.Vector3()), ctr = bb.getCenter(new THREE.Vector3());
    const k = 0.21 / Math.max(sz.x, sz.y, sz.z);
    for (const m of mg.children) { m.position.sub(ctr).multiplyScalar(k); m.scale.multiplyScalar(k); }
    vm.dropMag = mg;
    return np.map((p) => p.clone().applyMatrix4(T));
  }

  // ---------------------------------------------------------------- Wechseln
  switchTo(i) {
    if (i < 0 || i >= this.list.length || i === this.index) return;
    if (this.list[i] instanceof Grenade && this.list[i].count <= 0) return;
    if (this.list[i] instanceof MedItem) {
      if (this.list[i].count <= 0) { this.showHud(); return; }
      if (this.current instanceof MedItem && this.current.using) return;
      if (!(this.current instanceof MedItem)) this.medBack = this.index;
    }
    const prev = this.current;
    this.prevIndex = this.index;
    this.switching = { to: i, t: 0, phase: prev ? 'down' : 'up' };
    if (prev) prev.onHolster();
    this.game.audio.play('cloth', { volume: 0.35 });
  }

  quickGrenade() {
    const gi = this.list.findIndex((w) => w instanceof Grenade);
    const g = this.list[gi];
    if (!g || g.count <= 0 || this.current === g) return;
    this.quick = { back: this.index, stage: 'equip' };
    this.switchTo(gi);
  }

  quickMelee() {
    const ki = this.list.findIndex((w) => w instanceof Knife);
    if (this.current === this.list[ki]) { this.current.fireDown(); return; }
    this.quickKnife = true;
    this.switchTo(ki);
  }

  // nach dem Benutzen von Medizin zur Waffe zurueck
  afterMed() {
    const back = this.medBack >= 0 && this.medBack < (this.weaponCount || 4) ? this.medBack : 0;
    this.switchTo(back);
  }

  afterGrenadeEmpty() {
    const back = this.quick ? this.quick.back : (this.prevIndex >= 0 ? this.prevIndex : 0);
    this.quick = null;
    this.switchTo(back);
  }

  lowered() {
    const p = this.game.player;
    return !!this.switching || !!p.mantle || performance.now() / 1000 < this.lowerUntil || p.dead;
  }
  lowerFor(t) { this.lowerUntil = performance.now() / 1000 + t; }

  showHud() { this.hudUntil = performance.now() / 1000 + 2.6; }

  // ---------------------------------------------------------------- jedes Bild
  update(dt) {
    const g = this.game;
    const i = g.input;
    const p = g.player;
    // Tod: Abzug, Zielen und gespannte Granate sofort loslassen (sonst feuert die Waffe nach dem Respawn von allein weiter)
    if (p.dead) {
      if (!this._deadHandled && this.current) { this._deadHandled = true; this.current.onHolster(); this.rHeld = null; }
    } else this._deadHandled = false;
    // Eingaben
    if (!p.dead && g.state === 'play' && !(g.mapView && g.mapView.open)) {
      if (i.hit('w1')) this.switchTo(0);
      if (i.hit('w2')) this.switchTo(1);
      if (i.hit('w3')) this.switchTo(2);
      if (i.hit('w4')) this.switchTo(3);
      if (i.hit('w5')) this.switchTo(4);
      if (i.hit('w6')) this.switchTo(5);
      if (i.hit('w7')) this.switchTo(6);
      if (i.hit('w8')) this.switchTo(7);
      if (i.mouse.wheel) {
        let n = this.index;
        const nW = this.weaponCount || this.list.length;
        if (n >= nW) n = 0;
        for (let k = 0; k < nW; k++) {
          n = (n + Math.sign(i.mouse.wheel) + nW) % nW;
          if (!(this.list[n] instanceof Grenade) || this.list[n].count > 0) break;
        }
        this.switchTo(n);
      }
      if (i.hit('grenade')) this.quickGrenade();
      if (i.hit('melee')) this.quickMelee();
      const w = this.current;
      if (w && !this.switching) {
        if (i.mouse.leftPressed) w.fireDown();
        if (i.mouse.leftReleased) w.fireUp();
        if (i.mouse.rightPressed) w.altDown();
        if (i.mouse.rightReleased) w.altUp();
        // R kurz: nachladen, R halten: Magazin pruefen (wie in Bodycam-Spielen)
        if (i.hit('reload')) this.rHeld = 0;
        if (i.is('reload') && this.rHeld !== null && this.rHeld !== undefined) {
          this.rHeld += dt;
          if (this.rHeld > 0.3 && w.checkMag) { w.checkMag(); this.rHeld = null; }
        }
        if (i.up('reload') && this.rHeld !== null && this.rHeld !== undefined) { this.rHeld = null; w.reload(); this.showHud(); }
        if (i.hit('fireMode')) w.toggleMode();
      }
      if (i.hit('flashlight')) g.flashlight.toggle();
    }

    // Wechselablauf: Waffe runter, naechste hoch
    const s = this.switching;
    if (s) {
      s.t += dt;
      if (s.phase === 'down') {
        if (this.current) this.current.vm.equipT = Math.max(0, 1 - s.t / 0.2);
        if (s.t >= 0.2) {
          if (this.current) this.current.vm.setVisible(false);
          s.phase = 'up'; s.t = 0;
        }
      } else {
        if (this.index !== s.to) {
          this.index = s.to;
          this.current = this.list[s.to];
          this.current.vm.setVisible(true);
          this.current.vm.equipT = 0;
          this.current.onEquip();
          this.showHud();
        }
        const dur = this.current.data.drawTime || 0.4;
        this.current.vm.equipT = Math.min(1, s.t / dur);
        if (s.t >= dur) {
          this.switching = null;
          if (this.quick && this.quick.stage === 'equip') { this.quick.stage = 'throw'; this.current.fireDown(); setTimeout(() => this.current && this.current.fireUp && this.current.fireUp(), 120); }
          if (this.quickKnife) { this.quickKnife = false; this.current.fireDown(); }
        }
      }
    }
    // Rueckkehr nach Schnellwurf
    if (this.quick && this.quick.stage === 'throw' && this.current instanceof Grenade && this.current.state === 'ready') {
      const back = this.quick.back; this.quick = null; this.switchTo(back);
    }

    for (const w of this.list) w.update(dt, w === this.current && !this.switching ? true : w === this.current);
    this.fov = this.current && !this.switching ? this.fov : 1;
    if (!(this.current instanceof Firearm)) p.aiming = false;
    p.fovMult = this.fov;
    p.speedMult = this.current ? this.current.speedMult : 1;
    const ctx = { lookDelta: p.lookDelta, bob: p.bob, lean: p.lean * p.leanLimit };
    if (this.current) this.current.vm.update(dt, ctx);
  }

  // ---------------------------------------------------------------- Treffer
  // Kugel verfolgen: Holz und Pappe werden durchschlagen (mit Energieverlust), Gegner dahinter werden getroffen.
  hitscan(o, d, data, id) {
    const g = this.game;
    const range = data.range || 120;
    const hits = traceBullet(g, o, d, { range, power: data.penetration ?? 0.2 });
    const e = g.enemies ? g.enemies.raycast(o, d, range) : null;
    // Ende der Flugbahn bestimmen und den Schuss zuerst melden (der Server prueft Treffer danach)
    let endT = range, en = 1;
    for (const h of hits) { if (e && e.distance < h.total) break; endT = h.total; if (!h.exit) break; en = h.energyAfter; }
    if (e && e.distance < endT) endT = e.distance;
    const end = o.clone().addScaledVector(d, endT);
    if (g.net && g.net.connected) g.net.send({ t: 'shot', w: Math.max(0, ['g17', 'ak74m', 'knife', 'm67'].indexOf(id)), o: [o.x, o.y, o.z].map((v) => +v.toFixed(3)), e: [end.x, end.y, end.z].map((v) => +v.toFixed(2)) });
    let energy = 1;
    for (const h of hits) {
      if (e && e.distance < h.total) { this.lastShot = { t: performance.now(), o: o.clone(), energy }; this._hitEnemy(e, d, data, id, energy); return; }
      this._hitSurface(h, d, data, id, energy);
      if (!h.exit) return;
      energy = h.energyAfter;
    }
    if (e) { this.lastShot = { t: performance.now(), o: o.clone(), energy }; this._hitEnemy(e, d, data, id, energy); }
  }


  _hitEnemy(e, d, data, id, energy) {
    const g = this.game;
    const part = e.part;
    const mult = part === 'head' ? data.headMult : (part === 'arm' || part === 'leg') ? data.limbMult : part === 'chest' ? data.armorMult : 1;
    e.enemy.damage(data.damage * mult * energy, part, d, e.point, id, e.bone);
    g.fx.blood(e.point, d.clone().negate(), part === 'head' ? 1.6 : 1);
    g.fx.blood(e.point, d.clone(), 0.6);
    g.audio.play('impact_flesh', { pos: e.point, volume: 0.9, maxDist: 60, reverb: 0.1 });
    // Blut an der Wand dahinter
    const behind = g.physics.ray(e.point.clone().addScaledVector(d, 0.3), d, 3);
    if (behind) g.fx.bloodDecal(behind.point, behind.normal);
  }

  _hitSurface(h, d, data, id, energy) {
    const g = this.game;
    const info = h.info;
    const wood = info.surface === 'wood' || info.surface === 'crate' || info.surface === 'cardboard';
    g.fx.impact(h.point, h.normal, info.surface, d, energy);
    if (info.kind === 'target') {
      g.level.hitTarget(info.target, d, 7 * energy);
      g.audio.play('knife_metal', { pos: h.point, volume: 1.0, maxDist: 150, reverb: 0.3, rate: 1.25 });
    } else if (wood) {
      g.audio.play('impact_wood', { pos: h.point, volume: 0.9 * energy + 0.1, maxDist: 60, reverb: 0.2, pitch: 0.1 });
      if (h.exit && Math.random() < 0.5) g.audio.play('wood_crack', { pos: h.point, volume: 0.35, maxDist: 25, reverb: 0.1, rate: 1.3 });
    } else {
      const snd = info.surface === 'metal' ? (Math.random() < 0.4 ? 'ricochet' : 'knife_metal') : 'impact_concrete';
      g.audio.play(snd, { pos: h.point, volume: 0.85, maxDist: 70, reverb: 0.2 });
      if (Math.random() < 0.12 && info.surface !== 'dirt') g.audio.play('ricochet', { pos: h.point, volume: 0.55, maxDist: 60, reverb: 0.2 });
    }
    // Stoss auf bewegliche Teile und Leichen (klein: eine Kugel hat nur wenige Newtonsekunden)
    if ((info.kind === 'dynamic' || info.kind === 'ragdoll') && info.body) {
      const imp = (data.damage || 30) * (id === 'ak74m' ? 0.07 : 0.05) * energy;
      info.body.applyImpulseAtPoint({ x: d.x * imp, y: d.y * imp, z: d.z * imp }, h.point, true);
    }
    if (info.kind !== 'ragdoll') {
      g.fx.bulletHole(h.point, h.normal, info.surface, info.kind === 'dynamic' ? info.obj : null, { panel: info.kind === 'panel' });
      if (info.kind === 'panel') g.level.panelHole(info.panel, h.point, id === 'ak74m' ? 0.014 : 0.012);
    }
    if (h.exit) {
      g.fx.exitWound(h.exit.point, h.exit.normal, d, info.surface);
      if (info.kind !== 'ragdoll') g.fx.bulletHole(h.exit.point, h.exit.normal, info.surface, info.kind === 'dynamic' ? info.obj : null, { panel: info.kind === 'panel', exit: true });
      if (info.kind === 'panel') g.level.panelHole(info.panel, h.exit.point, id === 'ak74m' ? 0.026 : 0.021, true);
    }
  }

  // Munitionskiste: Reserven und Granaten auffuellen, ein Verband falls keiner mehr da ist
  refillAmmo() {
    for (const w of this.list) {
      if (w instanceof Firearm) w.reserve = Math.max(w.reserve, w.data.reserve);
      if (w instanceof Grenade) { w.count = Math.max(w.count, w.data.count); if (w.state === 'empty') w.state = 'ready'; w.inHand.visible = true; }
      if (w instanceof MedItem && w.type === 'bandage' && w.count < 1) w.count = 1;
    }
    this.showHud();
  }

  refill() {
    for (const w of this.list) {
      if (w instanceof Firearm) { w.mag = w.data.magSize; w.reserve = w.data.reserve; w.reloading = null; }
      if (w instanceof Grenade) { w.count = w.data.count; w.state = 'ready'; w.inHand.visible = true; }
      if (w instanceof MedItem) { w.count = w.def.count; w.using = null; }
    }
  }
}
