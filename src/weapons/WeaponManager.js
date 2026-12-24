import * as THREE from 'three';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import W from '../data/weapons.json';
import { Viewmodel } from './Viewmodel.js';
import { Firearm } from './Firearm.js';
import { Knife } from './Knife.js';
import { Grenade } from './Grenade.js';
import { pistolFrame, mainAxis, project, centroid, meshPoints, dominantBone, centerTop } from '../core/geom.js';
import { traceBullet, falloffFactor } from './Ballistics.js';
import { MedItem } from './MedItem.js';
import { WEAPON_IDS } from '../shared/Room.js';
import { MODEL_IDS, FIT, rigClone, akRigFrame, pistolRigFrame, fitLong, fitPistol, placeGun, addGunSockets, gunModelFromScene, toModel } from './GunModels.js';
import { Kit, makeRearSight } from './Attachments.js';
import { Scope } from './Scope.js';

// Waffenverwaltung: laedt die Ego-Rigs, setzt die Glock 17 in das Pistolen-Rig ein, legt Anschlusspunkte an
// (Muendung, Auswurf, Lampe, Kimme, Korn), wechselt Waffen und wertet Treffer aus. (UE: UInventoryComponent.)

const G17_OVER_XD = 186 / 157; // Schlittenlaenge Glock 17 / Springfield XD Sub-Compact

const PISTOL_CLIPS = { FPS_Pistol_Idle: 'idle', FPS_Pistol_Walk: 'walk', FPS_Pistol_Fire: 'fire', FPS_Pistol_Reload_easy: 'reload', FPS_Pistol_Reload_full: 'reload_empty' };
const AK_CLIPS = { AK_Idle: 'idle', AK_Draw: 'draw', AK_Walk: 'walk', AK_Run: 'run', AK_Shot: 'fire', AK_Reload: 'reload', AK_Reload_var2: 'reload_var2', AK_Reload_full: 'reload_empty' };
const DEG = Math.PI / 180;
// Reihenfolge der Plaetze: 0 Zweitwaffe, 1 Hauptwaffe, 2 Messer, 3 Granate
const DEFAULT_LOADOUT = { primary: 'ak74m', secondary: 'g17', att: {}, camo: {} };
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
    this.firearms = {};          // id -> Firearm (gebaut, bei Bedarf)
    this.models = {};            // id -> Promise (Modell + Figuren-Daten)
    this.loadout = null;
    this.clickBuf = 0;
    this.needRelease = false;
    this._buildQ = Promise.resolve();
    this._mv = { strafe: 0, fwd: 0 };
    this._v1 = new THREE.Vector3(); this._v2 = new THREE.Vector3();
    this.scope = new Scope(game);
  }

  // Ego-Rig bereitstellen: das erste Mal das Original, danach Kopien (mehrere Waffen teilen sich ein Rig)
  _rig(kind) {
    // immer eine frische Kopie: das Original bleibt leer. Frueher bekam die erste Waffe das Original selbst,
    // und jede spaetere Waffe erbte beim Kopieren deren Teile und Aufsaetze (zwei Visiere ineinander).
    return rigClone(this.rigs[kind].g);
  }

  async load() {
    const A = this.game.assets;
    const [pistolG, g17G, akG, akHQ, knifeG, m67G] = await Promise.all([
      A.gltf('assets/models/vm_pistol_rig.glb'), A.gltf('assets/models/g17.glb'), A.gltf('assets/models/vm_ak74m_rig.glb'), A.gltf('assets/models/ak74m_fjh.glb').catch(() => null),
      A.gltf('assets/models/vm_knife_rig.glb'), A.gltf('assets/models/m67.glb'),
    ]);
    this.g17G = g17G;
    this.akHQ = akHQ;
    this.m67G = m67G;
    // Handschuhe und Aermel des Messer-Rigs sind blauschwarz, die der Schusswaffen khaki: angleichen, sonst wechselt man beim Granatenziehen die Kleidung
    knifeG.scene.traverse((o) => { if (o.isMesh && /arms/i.test(o.material.name)) o.material.color.setRGB(2.1, 1.7, 1.08); });
    this.knifeG = knifeG;          // Arm-Rig fuer die Zusatz-Gegenstaende (GearSystem.install)
    this.rigs = { pistol: { g: pistolG }, rifle: { g: akG } };
    // Das Messer-Rig hat keinen Kamera-Knochen: Augenpunkt ueber den Schultern (Rig in cm, Arme zeigen nach +Z)
    const KNIFE_CAM = { pos: [1, 25, -35], fwd: [0, -0.06, 1], scale: 0.01 };
    const knifeVm = new Viewmodel(this.game, knifeG, { gunBone: (n) => /^R_wrist/i.test(n), camFrame: KNIFE_CAM, rename: (n) => n.split('|').pop() });
    knifeVm.calibrate('__none__');
    const knife = new Knife(this, knifeVm, W.knife);
    knife.id = 'knife';
    const grenVm = new Viewmodel(this.game, { scene: SkeletonUtils.clone(knifeG.scene), animations: knifeG.animations }, { gunBone: (n) => /^R_wrist/i.test(n), camFrame: KNIFE_CAM, rename: (n) => n.split('|').pop() });
    grenVm.calibrate('__none__');
    const grenade = new Grenade(this, grenVm, W.m67, m67G);
    grenade.id = 'm67';
    // PvP-Ausruestung: Zweitwaffe, Hauptwaffe, Messer, Granate (keine Medizin). Die Schusswaffen kommen aus setLoadout.
    this.list = [null, null, knife, grenade];
    this.weaponCount = 4;
    const lo = (this.game.progress && this.game.progress.loadout) || DEFAULT_LOADOUT;
    await this.setLoadout(lo);
  }

  // Netznummer (Room.WEAPON_IDS) einer Waffe bzw. der aktuellen
  netIdOf(w) { const i = w && w.id ? WEAPON_IDS.indexOf(w.id) : -1; return i < 0 ? 0 : i; }
  get netId() { return this.netIdOf(this.current); }
  // Nachricht {t:'lo'} fuer den Server: Netznummern Haupt-/Zweitwaffe, Bits der Aufsaetze der Hauptwaffe
  loadoutNet() {
    const p = this.list[1], s = this.list[0];
    return { t: 'lo', p: this.netIdOf(p), s: this.netIdOf(s), a: p ? p.att | 0 : 0 };
  }

  // Ausruestung anwenden: laedt fehlende Modelle nach (nur die gewaehlten), baut Plaetze 0/1 um. Im Spiel erst beim naechsten Spawn aufrufen.
  async setLoadout(lo) {
    lo = { ...DEFAULT_LOADOUT, ...(lo || {}) };
    const okId = (id, pistol) => W[id] && WEAPON_IDS.includes(id) && (W[id].cls === 'pistol') === pistol && id !== 'knife' && id !== 'm67';
    const prim = okId(lo.primary, false) ? lo.primary : 'ak74m';
    const sec = okId(lo.secondary, true) ? lo.secondary : 'g17';
    const [p, s] = [await this.getFirearm(prim), await this.getFirearm(sec)];
    const att = lo.att || {}, camo = lo.camo || {};
    const PR = this.game.progress;      // Cosmetics: Waffen-Optik und Gravur (rein optisch)
    for (const [f, id] of [[p, prim], [s, sec]]) { try { if (f.kit && PR && PR.cleanGunVis) f.kit.setVisual(PR.cleanGunVis(id), PR.engraving(id)); } catch (e) { console.warn('[Waffen-Optik]', e); } f.setAttachments(att[id] | 0, camo[id] || 'none'); }
    // aktuelle Waffe wird ersetzt: sauber wegstecken, damit Game die neue wieder zieht
    const old = [this.list[0], this.list[1]];
    if (this.current && (this.current === old[0] || this.current === old[1]) && this.current !== s && this.current !== p) {
      this.current.onHolster(); this.current.vm.setVisible(false);
      this.index = -1; this.current = null; this.switching = null;
    }
    for (const f of [p, s]) { f.mag = f.magMax; f.reserve = f.data.reserve; f.reloading = null; }
    this.list[0] = s; this.list[1] = p;
    this.loadout = { primary: prim, secondary: sec, att: { ...att }, camo: { ...camo } };
    return this.loadout;
  }

  // Schusswaffe bauen (einmal je id; Bauen laeuft nacheinander)
  getFirearm(id) {
    if (this.firearms[id]) return this.firearms[id] instanceof Promise ? this.firearms[id] : Promise.resolve(this.firearms[id]);
    const pr = this._buildQ.then(async () => {
      let f;
      if (id === 'g17') f = this._buildPistol(this._rig('pistol'), this.g17G);
      else if (id === 'ak74m') f = this._buildRifle(this._rig('rifle'), this.akHQ);
      else if (W[id].cls === 'pistol') f = await this._buildModelPistol(id);
      else f = await this._buildLong(id);
      this._unifyArms(f.vm);
      this.firearms[id] = f;
      return f;
    });
    this._buildQ = pr.catch(() => {});
    this.firearms[id] = pr;
    pr.catch(() => { delete this.firearms[id]; });
    return pr;
  }

  // gleiche Arme -> gleiche Texturen (spart Grafikkarten-Speicher)
  _unifyArms(vm) {
    let arms = null;
    vm.root.traverse((o) => { if (o.isMesh && /arms/i.test(o.material.name)) arms = o; });
    if (!arms) return;
    if (!this._arms) { this._arms = arms; return; }
    if (this._arms.geometry.attributes.position.count === arms.geometry.attributes.position.count) arms.material = this._arms.material;
  }

  // Modelldatei + Figuren-Daten einer Waffe (Promise); fuer die Waffen anderer Spieler
  gunModel(id) {
    if (this.models[id]) return this.models[id];
    const A = this.game.assets;
    let p;
    if (MODEL_IDS.includes(id)) p = this._modelFile(id).then((g) => gunModelFromScene(g.scene, g.scene.userData));
    else if (id === 'ak74m') p = Promise.resolve(this.akHQ || A.gltf('assets/models/ak74m_fjh.glb')).then((g) => this._akModel(g));
    else if (id === 'g17') p = Promise.resolve(this._pistolModel());
    else p = Promise.resolve(null);
    this.models[id] = p;
    return p;
  }

  // AK-74M fuer Figuren: HQ-Modell (cm, x rechts, y oben, z -vorn) in Meter, Ursprung Pistolengriff
  _akModel(g) {
    g.scene.updateMatrixWorld(true);
    const grip = new THREE.Vector3(-0.008, -0.0865, 0.157).multiplyScalar(100);
    const M = new THREE.Matrix4().makeScale(0.01, 0.01, 0.01).multiply(new THREE.Matrix4().makeTranslation(-grip.x, -grip.y, -grip.z));
    const meshes = [];
    g.scene.traverse((o) => { if (o.isMesh && !/^shell/i.test(o.name)) meshes.push({ geometry: o.geometry, material: o.material, matrix: new THREE.Matrix4().multiplyMatrices(M, o.matrixWorld) }); });
    return { meshes, frame: { L: new THREE.Vector3(0, 0, -1), U: new THREE.Vector3(0, 1, 0), R: new THREE.Vector3(1, 0, 0) }, muzzle: toModel([0.661, 0.0905, 0]), fore: toModel([0.307, 0.0615, 0]), kind: 'long', length: 0.943 };
  }

  // Glock fuer Figuren: wie bisher (Ursprung im Griff, 186 mm Schlitten)
  _pistolModel() {
    const g17 = this.g17G;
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
    // Quellkoordinaten -> Waffen-Koordinaten (x rechts, y oben, z -vorn): erst Griff in den Ursprung, dann Meter, dann drehen
    const Mfull = new THREE.Matrix4().makeBasis(fr.R, fr.U, fr.L.clone().negate()).transpose()
      .multiply(new THREE.Matrix4().makeScale(s, s, s)).multiply(new THREE.Matrix4().makeTranslation(-grip.x, -grip.y, -grip.z));
    const meshes = [];
    for (const k of ['frame', 'slide', 'mag', 'light', 'lens']) { const m = parts[k]; if (m) meshes.push({ geometry: m.geometry, material: m.material, matrix: new THREE.Matrix4().multiplyMatrices(Mfull, m.matrixWorld) }); }
    const mz = fr.L.clone().multiplyScalar(l1).addScaledVector(fr.U, u0 + (u1 - u0) * 0.42).addScaledVector(fr.R, (r0 + r1) / 2).applyMatrix4(Mfull);
    return { meshes, frame: { L: new THREE.Vector3(0, 0, -1), U: new THREE.Vector3(0, 1, 0), R: new THREE.Vector3(1, 0, 0) }, muzzle: mz, fore: null, kind: 'pistol', length: 0.186 };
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
    const gm1 = [place(parts.frame, bones.PBody), place(parts.light, bones.PBody), place(parts.lens, bones.PBody), place(parts.slide, bones.Rif || bones.PBody)].filter(Boolean);
    const gmag = place(parts.mag, bones.Pmag || bones.PBody);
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
    vm.adsDrop = 0.0018;
    const data = W.g17;
    const fire = new Firearm(this, 'g17', vm, data, { idle: 'idle', walk: 'walk', fire: 'fire', reload: 'reload', reloadEmpty: 'reload_empty' });
    // Aufsaetze: Rotpunkt auf dem Schlitten (35 % von hinten), Daempfer an der Muendung
    const prf = pistolRigFrame(fx, xs);
    vm.gunMeshes = [...gm1, gmag].filter(Boolean);
    fire.kit = new Kit(this.game, vm, { bones: { body: bones.PBody, rail: bones.Rif || bones.PBody }, frame: { L, U, R, k: prf.k }, kind: 'pistol', gunMeshes: vm.gunMeshes, magMeshes: gmag ? [gmag] : [],
      anchors: { rail: P(l0 + len * 0.3, u1, rc), muzzle: P(l1 + len * 0.01, u0 + (u1 - u0) * 0.42, rc), under: null } });
    return fire;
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
    this.akFrame = akRigFrame(vm, body);           // Handpunkte und Massstab des Rigs (fuer alle Langwaffen)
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
    vm.adsDrop = 0.0026;
    const ak = new Firearm(this, 'ak74m', vm, W.ak74m, { idle: 'idle', walk: 'walk', run: 'run', fire: 'fire', reload: 'reload', reloadAlt: 'reload_var2', reloadEmpty: 'reload_empty', draw: 'draw' });
    // Aufsaetze: Punkte aus den Handpunkten des Rigs (Griff = Mitte Pistolengriff des HQ-Modells)
    const F = this.akFrame;
    if (F.grip) {
      const at = (l, u, r) => F.grip.clone().addScaledVector(F.L, (l + 0.157) * F.k).addScaledVector(F.U, (u + 0.0865) * F.k).addScaledVector(F.R, (r + 0.008) * F.k);
      const mags = vm.magMeshes || [];
      ak.kit = new Kit(this.game, vm, { bones: { body: gun }, frame: F, kind: 'long', gunMeshes: vm.gunMeshes || [], magMeshes: mags,
        anchors: { rail: at(-0.05, 0.043, -0.008), muzzle, under: at(0.205, -0.034, -0.008) } });
    }
    return ak;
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
    const nU = new THREE.Vector3(0, 1, 0);      // Modell steht aufrecht (y = oben). Frueher aus der Magazin-Mitte geschaetzt: die Waffe lag leicht gekippt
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
    const magPlaced = [];
    for (const o of parts) {
      const k = kind(o);
      if (k === 'skip') continue;
      const m = put(o, bone[k] || bone.body);
      if (k === 'mag') magPlaced.push(m);
    }
    // zweites Magazin (wird beim Nachladen eingesetzt): gleiche Lage relativ zu Pmag2 wie das erste relativ zu Pmag
    if (bone.mag && bone.mag2) {
      vm.root.updateMatrixWorld(true);
      const rel = new THREE.Matrix4().multiplyMatrices(bone.mag2.matrixWorld, new THREE.Matrix4().copy(bone.mag.matrixWorld).invert());
      for (const o of magParts) magPlaced.push(put(o, bone.mag2, rel));
    }
    // alte Waffe ausblenden (Arme bleiben)
    vm.root.traverse((o) => { if (o.isSkinnedMesh && !/arms/i.test(o.material.name)) o.visible = false; });
    // Material: Metall glaenzt etwas, damit die Taschenlampe Kanten zeichnet
    for (const m of placed) { m.castShadow = false; m.receiveShadow = true; if (m.material.envMapIntensity !== undefined) m.material.envMapIntensity = 0.6; }
    vm.hqParts = placed.filter((m) => m.parent !== bone.mag2);
    vm.gunMeshes = placed;
    vm.magMeshes = magPlaced;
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

  // ---------------------------------------------------------------- Langwaffen aus aufbereiteten Modellen (w_<id>.glb) im AK-Rig
  // Waffenmodell laden
  async _modelFile(id) {
    return this.game.assets.gltf(`assets/models/w_${id}.glb`);
  }

  async _buildLong(id) {
    const gltf = await this._modelFile(id);
    const ud = gltf.scene.userData;
    const rigG = this._rig('rifle');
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
    const F = this.akFrame || akRigFrame(vm, body);
    const tune = FIT[id] || {}, sock = { ...ud.sockets };
    if (tune.sightR) for (const k of ['rear', 'front']) sock[k] = [sock[k][0], sock[k][1], tune.sightR];      // Kimme sitzt am Modell nicht genau mittig
    const fit = fitLong(F, sock.fore);
    const bones = {
      body: vm.findBone((n) => /^PBody/.test(n)),
      bolt: vm.findBone((n) => /^Rif/.test(n) && !/end/i.test(n)),
      trigger: vm.findBone((n) => /^Trigger/.test(n) && !/end/i.test(n)),
      mag: vm.findBone((n) => /^Pmag_/.test(n) || n === 'Pmag'),
      mag2: vm.findBone((n) => /^Pmag2/.test(n) && !/end/i.test(n)),
    };
    const res = placeGun(vm, gltf.scene, fit.M, bones, { prefix: id.toUpperCase() + '_' });
    // alte Waffe ausblenden (Arme bleiben)
    vm.root.traverse((o) => { if (o.isSkinnedMesh && !/arms/i.test(o.material.name)) o.visible = false; });
    // Modell ohne Kimme: selbst gebaute Kimme auf die Schiene setzen
    if (ud.buis) {
      const rs = makeRearSight(ud.buis.type, ud.buis.height); vm.foldSight = rs;
      const Mb = new THREE.Matrix4().multiplyMatrices(fit.M, new THREE.Matrix4().makeTranslation(...toModel(ud.buis.base).toArray()));
      Mb.decompose(rs.position, rs.quaternion, rs.scale);
      vm.root.add(rs); rs.updateMatrixWorld(true); bones.body.attach(rs);
      rs.traverse((o) => { if (o.isMesh) { o.frustumCulled = false; o.castShadow = false; res.placed.push(o); o.userData.role = 'sight'; } });
    }
    const pts = addGunSockets(vm, sock, fit.M, bones, F);
    if (tune.hip) vm.hipPos.set(...tune.hip); else vm.hipPos.set(0.012, -0.038, -0.03);
    if (tune.hipRot) vm.hipRot.set(...tune.hipRot); else vm.hipRot.set(0.02, 0, 0.06);
    vm.adsDrop = tune.adsDrop ?? 0.0012;
    vm.hqParts = res.placed.filter((m) => m.userData.role !== 'mag2' && m.userData.role !== 'sight');
    vm.gunMeshes = res.placed;
    vm.magMeshes = res.placed.filter((m) => m.userData.role === 'mag' || m.userData.role === 'mag2');
    vm.dropMag = res.dropMag; vm.dropSize = res.dropSize;
    vm.rigPerM = fit.k;
    vm.rigFrame = F;      // Achsen des Rigs (fuer Verschluss-/Magazinbewegung beim Nachladen, ReloadStyles.js)
    const data = { ...W[id] };
    if (tune.adsDist) data.adsDistance = tune.adsDist;
    if (tune.dotDist) data.dotDistance = tune.dotDist;
    const f = new Firearm(this, id, vm, data, { idle: 'idle', walk: 'walk', run: 'run', fire: 'fire', reload: 'reload', reloadAlt: 'reload_var2', reloadEmpty: 'reload_empty', draw: 'draw' });
    f.kit = new Kit(this.game, vm, { bones: { body: bones.body }, frame: { L: F.L, U: F.U, R: F.R, k: fit.k }, kind: 'long', gunMeshes: vm.gunMeshes, magMeshes: vm.magMeshes,
      anchors: { rail: pts.rail, muzzle: pts.muzzle, under: pts.under }, suppLen: id === 'sv98' ? 0.26 : 0.2, railLift: tune.railLift || 0 });
    return f;
  }

  // ---------------------------------------------------------------- Pistolen aus aufbereiteten Modellen (Desert Eagle) im Pistolen-Rig
  async _buildModelPistol(id) {
    const gltf = await this._modelFile(id);
    const ud = gltf.scene.userData;
    const rigG = this._rig('pistol');
    const vm = new Viewmodel(this.game, rigG, {
      camBone: (n) => /^Head_Cam/.test(n) && !/end/i.test(n),
      gunBone: (n) => /^PBody/.test(n),
      gunDist: 0.42,
      rename: renamer(PISTOL_CLIPS),
    });
    vm.calibrate('idle');
    // Teile der alten XD-Pistole (Schlitten, Magazin) -> Rahmen des Rigs
    const xd = {};
    vm.root.traverse((o) => {
      if (!o.isSkinnedMesh || /arms/i.test(o.material.name)) return;
      const b = dominantBone(o);
      if (!b) return;
      if (/^Rif/.test(b.name)) xd.slide = o;
      else if (/^Pmag/.test(b.name)) xd.mag = o;
    });
    const xs = meshPoints(xd.slide, 2), xm = meshPoints(xd.mag, 2);
    const fx = pistolFrame(xs, xm);
    const F = pistolRigFrame(fx, xs);
    const bones = {
      body: vm.findBone((n) => /^PBody/.test(n)),
      bolt: vm.findBone((n) => /^Rif/.test(n) && !/end/i.test(n)),
      mag: vm.findBone((n) => /^Pmag/.test(n) && !/end/i.test(n)),
    };
    const fit = fitPistol(F, ud.sockets.anchor);
    const res = placeGun(vm, gltf.scene, fit.M, bones, { prefix: id.toUpperCase() + '_' });
    for (const k of Object.keys(xd)) xd[k].visible = false;
    vm.root.traverse((o) => { if (o.isSkinnedMesh && !/arms/i.test(o.material.name)) o.visible = false; });
    const sock = ud.sockets;
    const pts = addGunSockets(vm, sock, fit.M, { body: bones.body }, { L: F.L, U: F.U, R: F.R }, { ejectBone: bones.bolt, sightBone: bones.bolt });
    const tune = FIT[id] || {};
    vm.adsDrop = tune.adsDrop ?? 0.001;
    vm.gunMeshes = res.placed;
    vm.magMeshes = res.placed.filter((m) => m.userData.role === 'mag');
    vm.dropMag = res.dropMag; vm.dropSize = res.dropSize;
    vm.rigPerM = fit.k;
    const data = { ...W[id] };
    if (tune.adsDist) data.adsDistance = tune.adsDist;
    if (tune.dotDist) data.dotDistance = tune.dotDist;
    const f = new Firearm(this, id, vm, data, { idle: 'idle', walk: 'walk', fire: 'fire', reload: 'reload', reloadEmpty: 'reload_empty' });
    f.kit = new Kit(this.game, vm, { bones: { body: bones.body, rail: bones.bolt }, frame: { L: F.L, U: F.U, R: F.R, k: fit.k }, kind: 'pistol', gunMeshes: vm.gunMeshes, magMeshes: vm.magMeshes,
      anchors: { rail: pts.rail, muzzle: pts.muzzle, under: null } });
    return f;
  }

  // ---------------------------------------------------------------- Wechseln
  switchTo(i) {
    const gear = this.game.gear;
    if (i === 3 && gear && gear.usesGear()) i = this.list.indexOf(gear.throwItem);      // Wurf-Platz: gewaehlter Gegenstand statt Splittergranate
    if (i < 0 || i >= this.list.length || i === this.index || !this.list[i]) return;
    if (this.current && this.current.busy) return;                                      // Zusatz-Gegenstand wird gerade benutzt
    if ((this.list[i] instanceof Grenade || this.list[i].isGear) && this.list[i].count <= 0) return;
    if (this.list[i].isGear && this.list[i].slot === 'tac' && !(this.current instanceof MedItem) && !(this.current && this.current.isGear && this.current.slot === 'tac')) this.medBack = this.index;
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
    const gear = this.game.gear;
    const gi = gear && gear.usesGear() ? this.list.indexOf(gear.throwItem) : this.list.findIndex((w) => w instanceof Grenade);
    const g = this.list[gi];
    if (!g || g.count <= 0 || this.current === g) return;
    this.quick = { back: this.index, stage: 'equip' };
    this.switchTo(gi);
  }

  // Taktischer Gegenstand (Taste Z/Y): ziehen, sofort benutzen, danach zur Waffe zurueck
  quickTactical() {
    const gear = this.game.gear, t = gear && gear.tacItem;
    if (!t || !t.kind || t.count <= 0 || this.current === t) return;
    if (!gear.canUse(t.kind)) { if (t.count > 0) gear.denied(t.kind, 'zeit'); return; }
    this.switchTo(this.list.indexOf(t));
  }
  gearBack() { this.afterMed(); }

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
    const now = performance.now() / 1000;
    // Tod: Abzug, Zielen und gespannte Granate sofort loslassen (sonst feuert die Waffe nach dem Respawn von allein weiter)
    if (p.dead) {
      if (!this._deadHandled && this.current) { this._deadHandled = true; this.current.onHolster(); this.rHeld = null; this.needRelease = true; }
    } else this._deadHandled = false;
    if (!i.mouse.left) this.needRelease = false;      // nach Tod/Respawn muss die Taste erst losgelassen werden
    // Eingaben
    if (!p.dead && g.state === 'play' && !(g.mapView && g.mapView.open)) {
      if (i.hit('w1')) this.switchTo(0);
      if (i.hit('w2')) this.switchTo(1);
      if (i.hit('w3')) this.switchTo(2);
      if (i.hit('w4')) this.switchTo(3);
      if (i.hit('w5') && (this.weaponCount || this.list.length) > 4) this.switchTo(4);       // Plaetze ab 5 gehoeren den Zusatz-Gegenstaenden (eigene Tasten)
      if (i.hit('w6') && (this.weaponCount || this.list.length) > 5) this.switchTo(5);
      if (i.hit('w7') && (this.weaponCount || this.list.length) > 6) this.switchTo(6);
      if (i.hit('w8') && (this.weaponCount || this.list.length) > 7) this.switchTo(7);
      if (i.mouse.wheel) {
        let n = this.index;
        const nW = this.weaponCount || this.list.length;
        if (n >= nW) n = this.list[n] && this.list[n].slot === 'throw' ? 3 : 0;
        const gear = g.gear;
        for (let k = 0; k < nW; k++) {
          n = (n + Math.sign(i.mouse.wheel) + nW) % nW;
          const w3 = n === 3 && gear && gear.usesGear() ? gear.throwItem : this.list[n];
          if (!(w3 instanceof Grenade || (w3 && w3.isGear)) || w3.count > 0) break;
        }
        this.switchTo(n);
      }
      if (i.hit('grenade')) this.quickGrenade();
      if (i.hit('tactical')) this.quickTactical();
      if (i.hit('melee')) this.quickMelee();
      // Klick waehrend des Wechselns: merken, nach dem Ziehen feuern
      if (i.mouse.leftPressed && this.switching) this.clickBuf = now + 0.45;
      const w = this.current;
      if (w && !this.switching) {
        // Schusswaffen: Zustand der Maus ist die Wahrheit (Zielen/Abzug bleiben nie haengen), Flanken zusaetzlich
        // Einstellung "Zielen umschalten": ein Rechtsklick schaltet an, der naechste aus (Sprint beendet es)
        const tog = w.syncInput && g.settings.get('adsToggle');
        if (tog && i.mouse.rightPressed) this.adsOn = !this.adsOn;
        if (!tog || i.is('sprint') || p.dead) this.adsOn = false;
        if (w.syncInput) w.syncInput(i.mouse.left && !this.needRelease, tog ? this.adsOn : i.mouse.right);
        if (i.mouse.leftPressed) { this.needRelease = false; w.fireDown(); }
        if (i.mouse.leftReleased) w.fireUp();
        if (i.mouse.rightPressed && !tog) w.altDown();
        if (i.mouse.rightReleased && !tog) w.altUp();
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
        if (this.current) this.current.vm.equipT = Math.max(0, 1 - s.t / 0.1);      // alte Waffe geht in 0,1 s weg (Wechsel flott)
        if (s.t >= 0.1) {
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
        const dur = this.current.data.drawTime || 0.26;
        this.current.vm.equipT = Math.min(1, s.t / dur);
        if (s.t >= dur) {
          this.switching = null;
          if (this.quick && this.quick.stage === 'equip') { this.quick.stage = 'throw'; this.current.fireDown(); setTimeout(() => this.current && this.current.fireUp && this.current.fireUp(), 120); }
          if (this.quickKnife) { this.quickKnife = false; this.current.fireDown(); }
          if (this.current instanceof Firearm && !p.dead && (this.clickBuf > now || (i.mouse.left && !this.needRelease))) { this.clickBuf = 0; this.current.fireDown(); }
        }
      }
    }
    // Rueckkehr nach Schnellwurf
    if (this.quick && this.quick.stage === 'throw' && (this.current instanceof Grenade || (this.current && this.current.isGear)) && this.current.state === 'ready') {
      const back = this.quick.back; this.quick = null; this.switchTo(back);
    }

    for (const w of this.list) if (w) w.update(dt, w === this.current && !this.switching ? true : w === this.current);
    this.fov = this.current && !this.switching ? this.fov : 1;
    if (!(this.current instanceof Firearm)) p.aiming = false;
    p.fovMult = this.fov;
    p.speedMult = (this.current ? this.current.speedMult : 1) * (g.gear ? g.gear.moveMult() : 1);
    // Bewegung relativ zur Blickrichtung (fuer Waffenschwung)
    const cam = g.engine.camera, mv = this._mv;
    cam.matrixWorld.extractBasis(this._v1, this._v2, this._v3 || (this._v3 = new THREE.Vector3()));
    this._v1.y = 0; this._v3.y = 0;
    if (this._v1.lengthSq() > 1e-6 && this._v3.lengthSq() > 1e-6) {
      this._v1.normalize(); this._v3.normalize();
      const air = p.grounded ? 1 : 0.4;
      mv.strafe = p.vel.dot(this._v1) * air; mv.fwd = -p.vel.dot(this._v3) * air;
    }
    const ctx = { lookDelta: p.lookDelta, bob: p.bob, lean: p.lean * p.leanLimit, move: mv };
    if (this.current) this.current.vm.update(dt, ctx);
    // Zielfernrohr (nur Waffen mit scope)
    const sw = this.current instanceof Firearm && this.current.data.scope && !this.switching && !p.dead ? this.current : null;
    this.scope.update(dt, sw ? sw.adsT : 0, sw ? sw.data.scope : 0, !!sw);
  }

  // ---------------------------------------------------------------- Treffer
  // Schuss abgeben: Einzelkugel oder Schrot. Meldet den Schuss (eine Linie, bei Schrot mit n = Kugelzahl) und danach die Treffer.
  fire(o, d, data, id, { range } = {}) {
    const R = range ?? data.range ?? 120;
    const n = data.pellets | 0;
    if (!n) { this.hitscan(o, d, data, id, R); return; }
    const g = this.game;
    // Streuung der Kugeln: gleichmaessig ueber die Scheibe, die erste Kugel genau in der Mitte
    const spr = Math.tan((data.pelletSpreadDeg || 3) * DEG);
    const ax = this._pa || (this._pa = new THREE.Vector3()), ay = this._pb || (this._pb = new THREE.Vector3());
    ax.crossVectors(d, Math.abs(d.y) > 0.95 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0)).normalize();
    ay.crossVectors(ax, d).normalize();
    const lines = [];
    for (let k = 0; k < n; k++) {
      const r = k === 0 ? 0 : spr * Math.sqrt(Math.random()), a = Math.random() * Math.PI * 2;
      const dir = d.clone().addScaledVector(ax, Math.cos(a) * r).addScaledVector(ay, Math.sin(a) * r).normalize();
      lines.push(dir);
    }
    const groups = new Map();       // Gegner -> { n, parts:{part:count}, best, energy }
    let centerEnd = R, fxLeft = 6;
    lines.forEach((dir, k) => {
      const hits = traceBullet(g, o, dir, { range: R, power: data.penetration ?? 0.2 });
      const e = g.enemies ? g.enemies.raycast(o, dir, R) : null;
      let endT = R, en = 1;
      for (const h of hits) { if (e && e.distance < h.total) break; endT = h.total; if (!h.exit) break; en = h.energyAfter; }
      if (e && e.distance < endT) endT = e.distance;
      if (k === 0) centerEnd = endT;
      let energy = 1, enemyDone = false;
      for (const h of hits) {
        if (e && e.distance < h.total) break;
        if (fxLeft > 0 || k === 0) { this._hitSurface(h, dir, data, id, energy); fxLeft--; }
        if (!h.exit) break;
        energy = h.energyAfter;
      }
      if (e && !enemyDone) {
        let G = groups.get(e.enemy);
        if (!G) { G = { n: 0, parts: {}, best: e, energy: 1, dir }; groups.set(e.enemy, G); }
        G.n++; G.parts[e.part] = (G.parts[e.part] || 0) + 1; G.energy = Math.min(G.energy, energy);
        if (e.distance < G.best.distance) G.best = e;
      }
    });
    const end = o.clone().addScaledVector(d, centerEnd);
    if (g.net && g.net.connected) g.net.send({ t: 'shot', w: Math.max(0, WEAPON_IDS.indexOf(id)), n, o: [o.x, o.y, o.z].map((v) => +v.toFixed(3)), e: [end.x, end.y, end.z].map((v) => +v.toFixed(2)) });
    for (const [enemy, G] of groups) {
      // Zone: Kopf, wenn mindestens die Haelfte der Treffer am Kopf sass, sonst die haeufigste andere Zone
      let part = 'chest', cnt = -1;
      for (const [pn, c] of Object.entries(G.parts)) if (pn !== 'head' && c > cnt) { cnt = c; part = pn; }
      if ((G.parts.head || 0) * 2 >= G.n) part = 'head';
      this.lastShot = { t: performance.now(), o: o.clone(), energy: G.energy };
      this._hitEnemyBundle(enemy, G, part, o, data, id);
    }
  }

  // Schrot: eine Meldung je Gegner (n Treffer-Kugeln), Anzeige wie bei einer Kugel
  _hitEnemyBundle(enemy, G, part, o, data, id) {
    const g = this.game;
    const e = G.best;
    if (!enemy.alive || enemy.dead) return;
    const w = Math.max(0, WEAPON_IDS.indexOf(id));
    const p = e.point;
    const dist = e.distance;
    if (g.net) g.net.send({ t: 'hit', v: enemy.id, part, w, o: [o.x, o.y, o.z].map((x) => +x.toFixed(3)), p: [p.x, p.y, p.z].map((x) => +x.toFixed(3)), en: +G.energy.toFixed(3), heavy: 0, n: Math.min(9, G.n) });
    const mult = part === 'head' ? data.headMult : (part === 'arm' || part === 'leg') ? data.limbMult : part === 'chest' ? data.armorMult : 1;
    const amount = data.damage * G.n * mult * G.energy * falloffFactor(data.falloff, dist);
    enemy.kick(part, G.dir, amount);
    g.fx.blood(p, G.dir.clone().negate(), part === 'head' ? 1.6 : 1.1);
    g.fx.blood(p, G.dir.clone(), 0.8);
    g.audio.play('impact_flesh', { pos: p, volume: 0.9, maxDist: 60, reverb: 0.1 });
    const behind = g.physics.ray(p.clone().addScaledVector(G.dir, 0.3), G.dir, 3);
    if (behind) g.fx.bloodDecal(behind.point, behind.normal, behind.distance, part === 'head' ? 1.35 : 1);
  }

  hitscan(o, d, data, id, rangeIn) {
    const g = this.game;
    const range = rangeIn ?? data.range ?? 120;
    const hits = traceBullet(g, o, d, { range, power: data.penetration ?? 0.2 });
    const e = g.enemies ? g.enemies.raycast(o, d, range) : null;
    // Ende der Flugbahn bestimmen und den Schuss zuerst melden (der Server prueft Treffer danach)
    let endT = range, en = 1;
    for (const h of hits) { if (e && e.distance < h.total) break; endT = h.total; if (!h.exit) break; en = h.energyAfter; }
    if (e && e.distance < endT) endT = e.distance;
    const end = o.clone().addScaledVector(d, endT);
    if (g.net && g.net.connected) g.net.send({ t: 'shot', w: Math.max(0, WEAPON_IDS.indexOf(id)), o: [o.x, o.y, o.z].map((v) => +v.toFixed(3)), e: [end.x, end.y, end.z].map((v) => +v.toFixed(2)) });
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
    e.enemy.damage(data.damage * mult * energy * falloffFactor(data.falloff, e.distance), part, d, e.point, id, e.bone);
    g.fx.blood(e.point, d.clone().negate(), part === 'head' ? 1.6 : 1);
    g.fx.blood(e.point, d.clone(), 0.6);
    g.audio.play('impact_flesh', { pos: e.point, volume: 0.9, maxDist: 60, reverb: 0.1 });
    // Blut an der Wand dahinter
    const behind = g.physics.ray(e.point.clone().addScaledVector(d, 0.3), d, 3);
    if (behind) g.fx.bloodDecal(behind.point, behind.normal, behind.distance);
  }

  _hitSurface(h, d, data, id, energy) {
    const g = this.game;
    const info = h.info;
    // Tauben, Flaschen, Radio usw.: eigene Wirkung, kein Einschussloch
    if (info.src === 'life' && g.level.onHit && g.level.onHit(info, h.point, d)) return;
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
      const imp = (data.damage || 30) * (data.cls === 'pistol' || data.cls === 'smg' ? 0.05 : 0.07) * (data.pellets ? 0.35 : 1) * energy;
      info.body.applyImpulseAtPoint({ x: d.x * imp, y: d.y * imp, z: d.z * imp }, h.point, true);
    }
    if (info.kind !== 'ragdoll') {
      g.fx.bulletHole(h.point, h.normal, info.surface, info.kind === 'dynamic' ? info.obj : null, { panel: info.kind === 'panel' });
      if (info.kind === 'panel') g.level.panelHole(info.panel, h.point, data.cls === 'pistol' || data.cls === 'smg' ? 0.012 : 0.014);
    }
    if (h.exit) {
      g.fx.exitWound(h.exit.point, h.exit.normal, d, info.surface);
      if (info.kind !== 'ragdoll') g.fx.bulletHole(h.exit.point, h.exit.normal, info.surface, info.kind === 'dynamic' ? info.obj : null, { panel: info.kind === 'panel', exit: true });
      if (info.kind === 'panel') g.level.panelHole(info.panel, h.exit.point, data.cls === 'pistol' || data.cls === 'smg' ? 0.021 : 0.026, true);
    }
  }

  // Munitionskiste: Reserven und Granaten auffuellen, ein Verband falls keiner mehr da ist
  refillAmmo() {
    for (const w of this.list) {
      if (!w) continue;
      if (w instanceof Firearm) w.reserve = Math.max(w.reserve, w.data.reserve);
      if (w instanceof Grenade) { w.count = Math.max(w.count, w.data.count); if (w.state === 'empty') w.state = 'ready'; w.inHand.visible = true; }
      if (w instanceof MedItem && w.type === 'bandage' && w.count < 1) w.count = 1;
    }
    this.showHud();
    if (this.game.gear) this.game.gear.syncGrenade();
  }

  refill() {
    for (const w of this.list) {
      if (!w) continue;
      if (w instanceof Firearm) { w.mag = w.magMax; w.reserve = w.data.reserve; w.reloading = null; }
      if (w instanceof Grenade) { w.count = w.data.count; w.state = 'ready'; w.inHand.visible = true; }
      if (w instanceof MedItem) { w.count = w.def.count; w.using = null; }
    }
    if (this.game.gear) this.game.gear.onRefill();
  }
}
