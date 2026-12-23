import * as THREE from 'three';
import { G } from '../core/Physics.js';
import { KNIFE_CLIPS } from './Knife.js';
import { keyframes } from '../player/Medical.js';
import { centroid, meshPoints } from '../core/geom.js';
import { buildProp } from './GearProps.js';
import { GEAR } from '../shared/gear.js';

// Zusatz-Gegenstaende in der Hand (Ego-Sicht). Zwei Plaetze: "Wurf" (Taste G, haelt man, zieht man den Splint, loslassen wirft)
// und "Taktisch" (eigene Taste, wird sofort benutzt). Jeder Gegenstand hat eigene Haltung, Bewegung und eigene Toene.
// Genutzt wird das Arm-Rig des Messers (wie Grenade.js und MedItem.js): Schluesselbilder fuer den ganzen Arm-Rahmen plus Knochen-Drehungen.
// (UE: je Gegenstand eine Montage mit Anim Notifies.)

const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
const REST = [0, -0.25, 0, -0.7, 0, 0, 0, 0, 0, 0, 0, 0, 0];

// Schluesselbilder: t -> [posX, posY, posZ, rotX, rotY, rotZ, rArmX, rArmY, rElbowX, lArmX, lArmY, lElbowX, kamNick]
const ANIMS = {
  adrenaline: [
    [0.00, REST],
    [0.28, [0.02, 0.0, 0.0, 0.0, 0.05, 0.1, -0.15, 0.2, -0.3, 0.15, 0, 0, 0]],
    [0.52, [0.04, 0.04, 0.03, 0.15, 0.1, 0.2, -0.55, 0.15, -0.7, 0.15, 0, 0, 0.05]],
    [0.68, [0.06, -0.2, -0.02, -0.6, 0.15, 0.25, 0.9, 0.0, 0.2, 0.15, 0, 0, -0.12]],
    [1.00, [0.06, -0.2, -0.02, -0.6, 0.15, 0.25, 0.9, 0.0, 0.2, 0.15, 0, 0, -0.1]],
    [1.45, REST],
  ],
  // Tasche vor den Bauch nehmen, oeffnen, abstellen
  bag: [
    [0.00, REST],
    [0.30, [0.0, -0.02, 0.03, -0.1, 0.04, 0, 0, 0.15, -0.25, 0.05, -0.2, 0.2, -0.12]],
    [0.85, [0.0, -0.03, 0.04, -0.16, 0.0, 0.05, -0.1, 0.25, -0.35, 0.05, -0.3, 0.3, -0.3]],
    [1.20, [0.0, -0.17, 0.08, -0.8, 0.0, 0.05, 0.25, 0.3, -0.1, 0, -0.2, 0.15, -0.62]],     // nach unten, ablegen
    [1.50, [0.0, -0.2, 0.08, -0.85, 0.0, 0.05, 0.25, 0.3, -0.1, 0, -0.2, 0.15, -0.62]],
    [1.95, REST],
  ],
  // Leuchtstab knicken: beide Haende, kurzes Schuetteln, dann vor die Fuesse legen
  glow: [
    [0.00, REST],
    [0.30, [0.0, -0.01, 0.02, -0.12, 0.0, 0.0, -0.2, 0.3, -0.4, 0.15, -0.35, 0.5, -0.05]],
    [0.50, [0.0, -0.02, 0.03, -0.18, 0.1, -0.1, -0.25, 0.35, -0.5, 0.1, -0.4, 0.55, -0.1]],
    [0.62, [0.01, -0.02, 0.03, -0.2, -0.1, 0.1, -0.1, 0.3, -0.5, 0.2, -0.3, 0.45, -0.1]],      // knicken
    [0.95, [0.02, -0.03, 0.02, -0.15, 0.1, 0.0, -0.3, 0.2, -0.6, 0.1, -0.2, 0.3, 0]],           // schuetteln
    [1.15, [-0.02, -0.03, 0.02, -0.15, -0.1, 0.0, -0.2, 0.3, -0.6, 0.1, -0.2, 0.3, 0]],
    [1.45, [0.0, -0.16, 0.07, -0.75, 0.0, 0.0, 0.3, 0.3, -0.1, 0, -0.2, 0.15, -0.55]],
    [1.95, REST],
  ],
  // Melder / Schild: in die Hocke gehen und hinstellen
  place: [
    [0.00, REST],
    [0.30, [0.0, -0.02, 0.03, -0.1, 0.05, 0, -0.05, 0.15, -0.3, 0.05, -0.2, 0.2, -0.1]],
    [0.70, [0.0, -0.04, 0.04, -0.18, 0.05, 0, -0.05, 0.15, -0.3, 0.05, -0.2, 0.2, -0.3]],
    [1.05, [0.0, -0.16, 0.08, -0.8, 0.0, 0.05, 0.3, 0.3, -0.1, 0, -0.2, 0.15, -0.65]],
    [1.35, [0.01, -0.17, 0.08, -0.82, 0.05, 0.05, 0.3, 0.3, -0.1, 0, -0.2, 0.15, -0.65]],
    [1.75, [0.0, -0.1, 0.05, -0.5, 0.0, 0, 0.1, 0.2, -0.2, 0, -0.1, 0.1, -0.3]],
    [2.2, REST],
  ],
};
// Ablauf je Gegenstand: Anzeit, Toene und der Zeitpunkt, an dem der Gegenstand wirklich benutzt wird ('use')
const TAC = {
  adrenaline: { anim: 'adrenaline', time: 1.45, cues: [[0.05, 'use'], [0.25, 'med_cap'], [0.68, 'med_syringe'], [0.7, 'punch']] },
  medbag: { anim: 'bag', time: 1.95, cues: [[0.25, 'med_zip'], [0.5, 'med_velcro'], [1.15, 'use'], [1.2, 'thud']] },
  ammo: { anim: 'bag', time: 1.95, cues: [[0.25, 'med_zip'], [0.55, 'clack'], [1.15, 'use'], [1.2, 'thud']] },
  glow: { anim: 'glow', time: 1.95, cues: [[0.3, 'cloth'], [0.62, 'crack'], [1.4, 'use'], [1.45, 'thud']] },
  sensor: { anim: 'place', time: 2.2, cues: [[0.4, 'cloth'], [1.1, 'use'], [1.15, 'thud'], [1.5, 'beep']] },
  shield: { anim: 'place', time: 2.2, cues: [[0.4, 'cloth'], [0.9, 'clack'], [1.2, 'use'], [1.25, 'thud']] },
};
// Lage der Modelle in der Hand: Drehung (Rig-Achsen) und Versatz in cm
const PROP = {
  smoke: { rot: [0, 0, 0], off: [3.5, 0, 0] }, flash: { rot: [0, 0, 0], off: [3.5, 0, 0] }, stun: { rot: [0, 0, 0], off: [3.5, 0, 0] },
  decoy: { rot: [0, 0, 0], off: [3.5, 0, 0] }, paint: { rot: [0, 0, 0], off: [3.5, 0, 0] }, tknife: { rot: [Math.PI / 2, 0, 0], off: [3, 0, 1] },
  adrenaline: { rot: [Math.PI / 2, 0, 0], off: [0, 1.5, 4] }, medbag: { rot: [0, 0, 0], off: [3, -7, 1] }, ammo: { rot: [0, 0, 0], off: [3, -6, 1] },
  glow: { rot: [0, 0, Math.PI / 2], off: [5, 0, 0] }, sensor: { rot: [0, 0, 0], off: [4, 2.5, 0] }, shield: { rot: [0, 0, 0], off: [4, -5, 2] },
};

export class GearItem {
  constructor(mgr, vm, slot) {
    this.mgr = mgr;
    this.game = mgr.game;
    this.vm = vm;
    this.slot = slot;
    this.isGear = true;
    this.id = slot === 'throw' ? 'm67' : undefined;
    this.kind = null;
    this.count = 0;
    this.state = 'empty';
    this.data = { name: '', drawTime: 0.22, moveSpeedMult: 1 };
    this.using = null;
    this.throwT = 0;
    this.armK = 0;
    // Messer ausblenden, aber seinen Griff als Haltepunkt nehmen
    const knifeMesh = [];
    vm.root.traverse((o) => { if (o.isMesh && /knife/i.test(o.name)) knifeMesh.push(o); });
    const wrist = vm.findBone((n) => /^R_wrist/i.test(n)) || vm.gunBone;
    vm.root.updateMatrixWorld(true);
    let grip = wrist ? wrist.getWorldPosition(new THREE.Vector3()) : new THREE.Vector3();
    if (knifeMesh.length) {
      const pts = meshPoints(knifeMesh[0], 3);
      if (wrist) { pts.sort((a, b) => a.distanceTo(grip) - b.distanceTo(grip)); grip = centroid(pts.slice(0, Math.max(1, Math.floor(pts.length * 0.3)))); }
      for (const m of knifeMesh) m.visible = false;
    }
    this.wrist = wrist;
    // Lage der Hand in der Grundhaltung merken: der Gegenstand kann spaeter mitten in einer Bewegung wechseln und sitzt trotzdem richtig
    const inv = new THREE.Matrix4().copy(vm.root.matrixWorld).invert();
    this.grip = grip.applyMatrix4(inv);                                                                   // im Rahmen des Rigs
    this.rest = wrist ? new THREE.Matrix4().copy(wrist.matrixWorld).invert().multiply(vm.root.matrixWorld) : null;     // Rig -> Handgelenk
    this.bones = {
      rArm: vm.findBone((n) => /^R_arm/i.test(n)), rElbow: vm.findBone((n) => /^R_elbow/i.test(n)), rWrist: wrist,
      lArm: vm.findBone((n) => /^L_arm/i.test(n)), lElbow: vm.findBone((n) => /^L_elbow/i.test(n)),
    };
    this.pose = { rArmX: -0.95, rArmY: -0.35, rArmZ: 0.25, rElbowX: -0.9, rWristX: 0.5, lArmX: -0.12, lArmY: -0.18, lElbowX: 0.35 };
    this.prop = null;
    vm.postAnim = () => this._arms();
  }

  get name() { return this.kind ? GEAR[this.kind].name : ''; }
  get hotName() { return this.kind ? GEAR[this.kind].short : ''; }
  get hud() { return `${this.count}x`; }
  get speedMult() { return this.using ? 0.6 : this.state === 'armed' ? 0.9 : 0.95; }
  get busy() { return !!(this.using && this.using.sent) || this.state === 'throwing'; }

  // Gegenstand und Anzahl setzen (Spawn, Auswahl geaendert, Server-Zaehler)
  setKind(kind, count) {
    if (kind !== this.kind) {
      this.kind = kind;
      this.data.name = kind ? GEAR[kind].name : '';
      this._buildProp();
    }
    this.setCount(count);
  }
  setCount(n) {
    this.count = Math.max(0, n | 0);
    if (!this.using && this.state !== 'throwing' && this.state !== 'armed') this.state = this.count > 0 ? 'ready' : 'empty';
    if (this.prop && !this.using && this.state !== 'throwing') this.prop.visible = this.count > 0;
  }

  _buildProp() {
    if (this.prop) { this.prop.removeFromParent(); this.prop = null; }
    if (!this.kind || !this.wrist) return;
    const vm = this.vm, P = PROP[this.kind] || PROP.smoke;
    const color = this.kind === 'glow' ? 0x59ffa6 : undefined;
    const inner = buildProp(this.kind, { color });
    inner.rotation.set(...P.rot);
    const prop = new THREE.Group();
    prop.add(inner);
    prop.scale.setScalar(1 / vm.k);
    prop.position.copy(this.grip).add(new THREE.Vector3(...P.off));
    prop.updateMatrix();
    prop.applyMatrix4(this.rest);
    this.wrist.add(prop);
    prop.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.frustumCulled = false; } });
    prop.visible = this.count > 0;
    this.prop = prop;
    // fuer den Turbo-Stil (Materialien ohne Lichtberechnung)
    const T = this.game.turbo;
    if (T && !T.pbr && T.apply) T.apply(prop, true);
  }

  // ------------------------------------------------------------------ Hand-Haltung beim Ausholen (Wurf)
  _arms() {
    const B = this.bones, vm = this.vm;
    if (this.using) {
      const def = TAC[this.kind];
      if (!def) return;
      const k = keyframes(this.using.t, ANIMS[def.anim]);
      vm.rotateBoneRig(B.rArm, X, k[6]); vm.rotateBoneRig(B.rArm, Y, k[7]); vm.rotateBoneRig(B.rElbow, X, k[8]);
      vm.rotateBoneRig(B.lArm, X, k[9]); vm.rotateBoneRig(B.lArm, Y, k[10]); vm.rotateBoneRig(B.lElbow, X, k[11]);
      return;
    }
    const k = this.armK;
    if (k < 0.001) return;
    const P = this.pose;
    const s = this.under ? -0.6 : 1;
    vm.rotateBoneRig(B.rArm, X, P.rArmX * k * s); vm.rotateBoneRig(B.rArm, Y, P.rArmY * k); vm.rotateBoneRig(B.rArm, Z, P.rArmZ * k);
    vm.rotateBoneRig(B.rElbow, X, P.rElbowX * k * (this.under ? 0.3 : 1));
    vm.rotateBoneRig(B.rWrist, X, P.rWristX * k);
    vm.rotateBoneRig(B.lArm, X, P.lArmX * k); vm.rotateBoneRig(B.lArm, Y, P.lArmY * k); vm.rotateBoneRig(B.lElbow, X, P.lElbowX * k);
  }

  // ------------------------------------------------------------------ Eingaben
  onEquip() {
    const [a, b] = KNIFE_CLIPS.draw;
    this.vm.anim.playOnce('anims', { start: a, end: b, fadeIn: 0, fadeOut: 0.12 });
    this.state = this.count > 0 ? 'ready' : 'empty';
    if (this.prop) this.prop.visible = this.count > 0;
    this._pin(true);
    this.throwT = 0; this.armK = 0;
    if (this.slot === 'tac') {
      // sofort benutzen (Taste druecken = benutzen)
      if (this.count > 0 && this.game.gear.canUse(this.kind)) this._start();
      else { if (this.count > 0) this.game.gear.denied(this.kind, 'zeit'); this.mgr.gearBack(); }
    } else if (this.count <= 0) this.mgr.afterGrenadeEmpty();
    else this.game.audio.play('cloth', { volume: 0.25 });
  }
  onHolster() {
    if (this.state === 'armed') this.state = this.count > 0 ? 'ready' : 'empty';
    this._pin(true);
    if (this.using) this._cancel();
  }
  fireDown() { if (this.slot === 'throw') this._arm(false); else if (!this.using) this._start(); }
  altDown() { if (this.slot === 'throw' && this.kind !== 'tknife') this._arm(true); }
  fireUp() { if (this.state === 'armed' && !this.under) this._throw(); }
  altUp() { if (this.state === 'armed' && this.under) this._throw(); }
  reload() {} toggleMode() {}

  _pin(on) { if (this.prop && this.prop.userData) this.prop.userData.pinned = on; }

  _arm(under) {
    if (this.state !== 'ready' || this.count <= 0 || !this.game.gear.canUse(this.kind)) return;
    this.state = 'armed';
    this.under = under;
    this.armT = 0;
    const a = this.game.audio, S = this.game.gear.snd;
    if (this.kind === 'tknife') a.play('cloth', { volume: 0.4 });
    else if (this.kind === 'paint') a.play('cloth', { volume: 0.5 });
    else { S.play('pin', { volume: 0.6, reverb: 0.05 }); }
  }

  _throw() {
    this.state = 'throwing';
    this.throwT = 0;
    const [s, e] = KNIFE_CLIPS.heavy;
    const knife = this.kind === 'tknife';
    this.vm.anim.playOnce('anims', { start: s, end: e, fadeIn: 0.02, fadeOut: 0.15, rate: knife ? 1.7 : this.under ? 1.0 : 1.35 });
    this.game.gear.snd.play('whoosh', { volume: knife ? 0.55 : 0.3, rate: knife ? 1.2 : 0.8 });
  }

  _release() {
    const g = this.game;
    if (g.player.dead) { if (this.prop) this.prop.visible = false; return; }
    const cam = g.engine.camera;
    const o = cam.getWorldPosition(new THREE.Vector3());
    const f = cam.getWorldDirection(new THREE.Vector3());
    const r = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0);
    const u = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 1);
    const knife = this.kind === 'tknife';
    const pos = o.clone().addScaledVector(f, 0.35).addScaledVector(r, knife ? 0.1 : 0.16).addScaledVector(u, this.under ? -0.35 : 0.05);
    const hit = g.physics.ray(o, pos.clone().sub(o).normalize(), o.distanceTo(pos), { filter: G.WORLD | G.DYNAMIC });
    if (hit) pos.copy(hit.point).addScaledVector(f, -0.1);
    let vel;
    if (knife) {
      // gerade auf das Fadenkreuz: Schwerkraft des Messers (4,5) ueber die Entfernung ausgleichen
      const T = GEAR_TUNE_KNIFE;
      const h = g.physics.ray(o, f, 40, { filter: G.WORLD | G.DYNAMIC });
      const D = h ? Math.max(3, h.distance) : 22;
      const t = D / T.speed, drop = 0.5 * T.grav * t * t;
      const tgt = o.clone().addScaledVector(f, D).addScaledVector(Y, drop);
      vel = tgt.sub(pos).normalize().multiplyScalar(T.speed);
    } else {
      const data = this.under ? { s: 8 } : { s: 17.5 };
      vel = f.clone().multiplyScalar(data.s).addScaledVector(u, this.under ? 1.4 : 2.8).add(g.player.vel.clone().multiplyScalar(0.8));
    }
    g.gear.launch(this.kind, pos, vel);          // zaehlt selbst herunter (setCount)
    if (this.prop) this.prop.visible = false;
  }

  // ------------------------------------------------------------------ Taktisch
  _start() {
    const def = TAC[this.kind];
    if (!def || this.using || this.count <= 0) return;
    const gs = this.game.gear;
    let place = null;
    if (this.kind !== 'adrenaline') {
      place = gs.findPlace(this.kind);
      if (!place) { gs.noRoom(); this.mgr.gearBack(); return; }
    }
    this.using = { t: 0, place, sent: false, cues: def.cues.map((c) => ({ t: c[0], what: c[1], done: false })) };
    this.game.audio.play('cloth', { volume: 0.4, reverb: 0.02 });
  }
  _cancel() {
    this.using = null;
    this.vm.extraPos.set(0, 0, 0); this.vm.extraRot.set(0, 0, 0);
    this.game.player.medPitch = 0;
  }

  update(dt, active) {
    if (!active) return;
    const vm = this.vm, g = this.game;
    if (this.using) {
      const u = this.using, def = TAC[this.kind];
      u.t += dt;
      vm.lowerTarget = 0;
      const k = keyframes(u.t, ANIMS[def.anim]);
      vm.extraPos.set(k[0], k[1], k[2]);
      vm.extraRot.set(k[3], k[4], k[5]);
      g.player.medPitch = k[12];
      for (const c of u.cues) {
        if (c.done || u.t < c.t) continue;
        c.done = true;
        if (c.what === 'use') {
          if (g.player.dead) continue;
          u.sent = true;
          g.gear.useTac(this.kind, u.place);         // zaehlt selbst herunter (setCount)
          if (this.kind !== 'adrenaline' && this.prop) this.prop.visible = false;
        } else if (c.what === 'punch') { g.player.addPunch(4, 0, 3); g.player.addShake(0.25); g.player.damageFlash = Math.min(1, g.player.damageFlash + 0.25); }
        else if (['med_cap', 'med_syringe', 'med_zip', 'med_velcro', 'cloth'].includes(c.what)) g.audio.play(c.what, { volume: 0.75, reverb: 0.04, pitch: 0.05 });
        else g.gear.snd.play(c.what, { volume: c.what === 'thud' ? 0.5 : 0.65, reverb: 0.05 });
      }
      if (u.t >= def.time) {
        this.using = null;
        g.player.medPitch = 0;
        vm.extraPos.set(0, 0, 0); vm.extraRot.set(0, 0, 0);
        this.state = this.count > 0 ? 'ready' : 'empty';
        this.mgr.showHud();
        this.mgr.gearBack();
      }
      if (!vm.anim.busy) { const [s, e] = KNIFE_CLIPS.idle; vm.anim.setLoop('anims', { start: s, end: e, fade: 0.2 }); }
      this.mgr.fov = 1;
      return;
    }
    if (this.state === 'armed') {
      this.armT = Math.min(1, (this.armT || 0) + dt * 4);
      const e = this.armT * this.armT * (3 - 2 * this.armT);
      this.armK = e;
      vm.extraPos.set(0.01 * e, -0.015 * e, 0.03 * e);
      vm.extraRot.set(0.04 * e, -0.06 * e, 0.05 * e);
    } else {
      this.armK *= Math.exp(-14 * dt);
      vm.extraPos.multiplyScalar(Math.exp(-10 * dt));
      vm.extraRot.x *= Math.exp(-10 * dt); vm.extraRot.y *= Math.exp(-10 * dt); vm.extraRot.z *= Math.exp(-10 * dt);
    }
    if (this.state === 'throwing') {
      this.throwT += dt;
      const rel = this.kind === 'tknife' ? 0.07 : this.under ? 0.16 : 0.1;
      if (this.prop && this.prop.visible && this.throwT >= rel) this._release();
      if (!vm.anim.busy && this.throwT > 0.3) {
        if (this.count > 0) {
          this.state = 'ready';
          if (this.prop) this.prop.visible = true;
          this.onEquip();
        } else {
          this.state = 'empty';
          this.mgr.afterGrenadeEmpty();
        }
      }
    }
    if (!vm.anim.busy) { const [s, e] = KNIFE_CLIPS.idle; vm.anim.setLoop('anims', { start: s, end: e, fade: 0.2 }); }
    vm.lowerTarget = this.mgr.lowered() ? 1 : 0;
    this.mgr.fov = 1;
  }
}

const GEAR_TUNE_KNIFE = { speed: 26, grav: 4.5 };
