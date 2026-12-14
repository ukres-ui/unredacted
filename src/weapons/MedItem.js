import * as THREE from 'three';
import { KNIFE_CLIPS } from './Knife.js';
import { MEDS, keyframes } from '../player/Medical.js';
import { centroid, meshPoints } from '../core/geom.js';

// Medizin in der Hand mit Heil-Animation in der Ego-Sicht. Genutzt wird das Arm-Rig des Messers (Messer ausgeblendet),
// die Bewegungen entstehen aus Schluesselbildern fuer den ganzen Arm-Rahmen plus Knochen-Drehungen der Arme.
// (UE: je Gegenstand eine Montage mit Anim Notifies fuer Toene und Wirkung.)

const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);

// Schluesselbilder je Gegenstand: t (Sekunden) -> [posX, posY, posZ, rotX, rotY, rotZ, rArmX, rArmY, rElbowX, lArmX, lArmY, lElbowX, kamPitch]
const ANIMS = {
  bandage: [
    [0.00, [0, -0.25, 0, -0.7, 0, 0, 0, 0, 0, 0, 0, 0, 0]],
    [0.35, [0, -0.02, 0, -0.12, 0, 0, 0, 0, 0, 0, 0, 0, -0.10]],
    [0.65, [0.01, -0.04, 0.01, -0.22, 0.05, 0, -0.15, 0.25, -0.35, -0.1, -0.3, 0.2, -0.16]],
    [1.10, [0.0, -0.05, 0.0, -0.26, 0.0, 0.08, -0.3, 0.45, -0.5, -0.1, -0.3, 0.2, -0.18]],
    [1.55, [0.02, -0.05, 0.0, -0.24, 0.08, -0.06, 0.05, 0.1, -0.2, -0.1, -0.3, 0.2, -0.18]],
    [2.00, [0.0, -0.05, 0.0, -0.26, 0.0, 0.08, -0.3, 0.45, -0.5, -0.1, -0.3, 0.2, -0.18]],
    [2.45, [0.02, -0.05, 0.0, -0.24, 0.08, -0.06, 0.05, 0.1, -0.2, -0.1, -0.3, 0.2, -0.18]],
    [2.95, [0.01, -0.04, 0.0, -0.2, 0.02, 0.0, -0.1, 0.2, -0.3, -0.1, -0.3, 0.2, -0.14]],
    [3.40, [0, -0.25, 0, -0.7, 0, 0, 0, 0, 0, 0, 0, 0, 0]],
  ],
  painkiller: [
    [0.00, [0, -0.25, 0, -0.7, 0, 0, 0, 0, 0, 0, 0, 0, 0]],
    [0.40, [0.0, -0.01, 0.0, -0.05, 0, 0, -0.1, 0.2, -0.2, 0.1, 0, 0, 0]],
    [0.75, [0.0, 0.0, 0.0, -0.03, 0.04, 0.05, -0.12, 0.25, -0.25, 0.1, 0, 0, 0]],   // Deckel auf
    [1.10, [0.0, -0.01, 0.0, -0.05, -0.04, -0.05, -0.12, 0.25, -0.25, 0.1, 0, 0, 0]],
    [1.55, [0.02, 0.05, 0.06, 0.25, 0.1, 0.1, -0.7, 0.45, -0.9, 0.25, 0, 0, 0.12]],   // zum Mund
    [1.90, [0.02, 0.05, 0.06, 0.25, 0.1, 0.1, -0.7, 0.45, -0.9, 0.25, 0, 0, 0.16]],
    [2.60, [0, -0.25, 0, -0.7, 0, 0, 0, 0, 0, 0, 0, 0, 0]],
  ],
  ifak: [
    [0.00, [0, -0.25, 0, -0.7, 0, 0, 0, 0, 0, 0, 0, 0, 0]],
    [0.45, [0.0, -0.08, 0.04, -0.45, 0.05, 0, 0, 0.1, -0.2, 0, -0.1, 0.1, -0.35]],    // Tasche vor den Bauch, Blick runter
    [1.20, [0.02, -0.09, 0.04, -0.5, 0.08, 0.05, -0.1, 0.25, -0.35, 0, -0.2, 0.15, -0.42]],
    [2.00, [-0.02, -0.08, 0.04, -0.48, -0.05, -0.05, 0.05, 0.05, -0.15, 0, -0.25, 0.2, -0.42]],
    [2.80, [0.02, -0.09, 0.04, -0.5, 0.08, 0.05, -0.25, 0.4, -0.45, 0, -0.2, 0.15, -0.45]],
    [3.60, [-0.02, -0.08, 0.04, -0.48, -0.05, -0.05, 0.05, 0.05, -0.15, 0, -0.25, 0.2, -0.45]],
    [4.40, [0.02, -0.09, 0.04, -0.5, 0.08, 0.05, -0.25, 0.4, -0.45, 0, -0.2, 0.15, -0.45]],
    [5.40, [0.0, -0.08, 0.04, -0.46, 0.0, 0.0, -0.1, 0.2, -0.3, 0, -0.2, 0.15, -0.38]],
    [6.20, [0, -0.25, 0, -0.7, 0, 0, 0, 0, 0, 0, 0, 0, 0]],
  ],
  adrenaline: [
    [0.00, [0, -0.25, 0, -0.7, 0, 0, 0, 0, 0, 0, 0, 0, 0]],
    [0.30, [0.02, 0.0, 0.0, 0.0, 0.05, 0.1, -0.15, 0.2, -0.3, 0.15, 0, 0, 0]],      // Injektor zeigen
    [0.55, [0.04, 0.04, 0.03, 0.15, 0.1, 0.2, -0.55, 0.15, -0.7, 0.15, 0, 0, 0.05]], // ausholen
    [0.70, [0.06, -0.2, -0.02, -0.6, 0.15, 0.25, 0.9, 0.0, 0.2, 0.15, 0, 0, -0.12]], // in den Oberschenkel
    [1.00, [0.06, -0.2, -0.02, -0.6, 0.15, 0.25, 0.9, 0.0, 0.2, 0.15, 0, 0, -0.1]],
    [1.50, [0, -0.25, 0, -0.7, 0, 0, 0, 0, 0, 0, 0, 0, 0]],
  ],
};
// Toene und Ereignisse: [Zeit, Ton | Funktion]
const CUES = {
  bandage: [[0.15, 'med_rip'], [0.5, 'med_velcro'], [0.8, 'med_bandage'], [1.45, 'med_bandage'], [2.15, 'med_bandage'], [2.8, 'med_velcro']],
  painkiller: [[0.2, 'med_pills_grab'], [0.75, 'med_cap'], [1.0, 'med_pills'], [1.85, 'med_gulp']],
  ifak: [[0.3, 'med_zip'], [1.0, 'med_rip'], [1.6, 'med_bandage'], [2.5, 'med_bandage'], [3.3, 'med_bandage'], [4.2, 'med_bandage'], [5.1, 'med_velcro']],
  adrenaline: [[0.25, 'med_cap'], [0.7, 'med_syringe'], [0.72, 'punch']],
};
// Groesse der Modelle in der Hand (laengste Kante in Metern) und Lage zur Hand
const PROP = {
  bandage:    { size: 0.1, rot: [0, 0, Math.PI / 2], off: [-0.8, 1.6, 1.2] },
  painkiller: { size: 0.085, rot: [0, 0, 0], off: [0, 2.2, 0.8] },
  ifak:       { size: 0.2, rot: [Math.PI / 2, 0, 0], off: [-3, 4, 4] },
  adrenaline: { size: 0.16, rot: [Math.PI / 2, 0, 0], off: [0, 1.5, 6] },
};

export class MedItem {
  constructor(mgr, vm, type, gltf) {
    this.mgr = mgr;
    this.game = mgr.game;
    this.vm = vm;
    this.type = type;
    this.def = MEDS[type];
    this.data = { name: this.def.name, drawTime: 0.18, moveSpeedMult: 0.75 };
    this.count = this.def.count;
    this.using = null;
    // Messer ausblenden, aber seinen Griff als Haltepunkt nehmen (liegt mitten in der Faust)
    const knifeMesh = [];
    vm.root.traverse((o) => { if (o.isMesh && /knife/i.test(o.name)) { knifeMesh.push(o); } });
    const wrist = vm.findBone((n) => /^R_wrist/i.test(n)) || vm.gunBone;
    vm.root.updateMatrixWorld(true);
    let gripW = wrist.getWorldPosition(new THREE.Vector3());
    if (knifeMesh.length) {
      const pts = meshPoints(knifeMesh[0], 3).sort((a, b) => a.distanceTo(gripW) - b.distanceTo(gripW));
      gripW = centroid(pts.slice(0, Math.max(1, Math.floor(pts.length * 0.3))));
      for (const m of knifeMesh) m.visible = false;
    }
    this.bones = {
      rArm: vm.findBone((n) => /^R_arm/i.test(n)), rElbow: vm.findBone((n) => /^R_elbow/i.test(n)),
      lArm: vm.findBone((n) => /^L_arm/i.test(n)), lElbow: vm.findBone((n) => /^L_elbow/i.test(n)), wrist,
    };
    // Modell in Metern, mittig, auf Zielgroesse
    const P = PROP[type];
    const model = gltf.scene.clone(true);
    const bb = new THREE.Box3().setFromObject(model);
    const sz = bb.getSize(new THREE.Vector3());
    const s = P.size / Math.max(sz.x, sz.y, sz.z, 1e-4);
    const c = bb.getCenter(new THREE.Vector3());
    const inner = new THREE.Group();
    model.position.sub(c);
    inner.add(model);
    inner.scale.setScalar(s);
    inner.rotation.set(...P.rot);
    const prop = new THREE.Group();
    prop.add(inner);
    prop.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.frustumCulled = false; } });
    // in Rig-Einheiten (cm) an den Griffpunkt der Hand
    vm.root.updateMatrixWorld(true);
    prop.scale.setScalar(1 / vm.k);
    const grip = gripW.clone();
    vm.root.add(prop);
    const inv = new THREE.Matrix4().copy(vm.root.matrixWorld).invert();
    prop.position.copy(grip.applyMatrix4(inv)).add(new THREE.Vector3(...P.off));
    prop.updateMatrixWorld(true);
    wrist.attach(prop);
    this.prop = prop;
    vm.postAnim = () => this._pose();
  }

  get name() { return this.def.name; }
  get hud() { return `${this.count}x`; }
  get speedMult() { return this.using ? 0.55 : 0.85; }

  onEquip() {
    this.prop.visible = this.count > 0;
    const [a, b] = KNIFE_CLIPS.draw;
    this.vm.anim.playOnce('anims', { start: a, end: b, fadeIn: 0, fadeOut: 0.12 });
    // sofort anwenden (wie in Tarkov): Taste druecken = benutzen
    if (this.count > 0) this.start();
    else this.mgr.afterMed();
  }
  onHolster() { if (this.using) this.cancel(); }

  start() {
    if (this.using || this.count <= 0) return;
    this.using = { t: 0, cues: CUES[this.type].map((c) => ({ t: c[0], what: c[1], done: false })) };
    this.game.audio.play('cloth', { volume: 0.4, reverb: 0.02 });
  }
  cancel() { this.using = null; this.vm.extraPos.set(0, 0, 0); this.vm.extraRot.set(0, 0, 0); this.game.player.medPitch = 0; }

  fireDown() { this.start(); }
  fireUp() {} altDown() {} altUp() {} reload() {} toggleMode() {}

  _pose() {
    const u = this.using;
    if (!u) return;
    const k = keyframes(u.t, ANIMS[this.type]);
    const B = this.bones, vm = this.vm;
    vm.rotateBoneRig(B.rArm, X, k[6]);
    vm.rotateBoneRig(B.rArm, Y, k[7]);
    vm.rotateBoneRig(B.rElbow, X, k[8]);
    vm.rotateBoneRig(B.lArm, X, k[9]);
    vm.rotateBoneRig(B.lArm, Y, k[10]);
    vm.rotateBoneRig(B.lElbow, X, k[11]);
  }

  update(dt, active) {
    if (!active) return;
    const u = this.using;
    if (!this.vm.anim.busy) {
      const [s, e] = KNIFE_CLIPS.idle;
      this.vm.anim.setLoop('anims', { start: s, end: e, fade: 0.2 });
    }
    this.mgr.fov = 1;
    if (!u) { this.vm.lowerTarget = 1; return; }
    this.vm.lowerTarget = 0;
    u.t += dt;
    const k = keyframes(u.t, ANIMS[this.type]);
    this.vm.extraPos.set(k[0], k[1], k[2]);
    this.vm.extraRot.set(k[3], k[4], k[5]);
    this.game.player.medPitch = k[12];
    for (const c of u.cues) {
      if (c.done || u.t < c.t) continue;
      c.done = true;
      if (c.what === 'punch') { this.game.player.addPunch(4, 0, 3); this.game.player.addShake(0.25); this.game.player.damageFlash = Math.min(1, this.game.player.damageFlash + 0.25); }
      else this.game.audio.play(c.what, { volume: 0.75, reverb: 0.04, pitch: 0.05 });
    }
    if (u.t >= this.def.time) {
      this.using = null;
      this.count--;
      this.game.player.medPitch = 0;
      this.game.medical.apply(this.type);
      this.vm.extraPos.set(0, 0, 0); this.vm.extraRot.set(0, 0, 0);
      this.mgr.showHud();
      this.mgr.afterMed();
    }
  }
}
