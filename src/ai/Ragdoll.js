import * as THREE from 'three';
import { G, groups } from '../core/Physics.js';

// Ragdoll: beim Tod wird das Skelett aus der aktuellen Pose in Physik-Koerper (Kapseln) mit Gelenken uebergeben.
// Knie als Scharnier mit Grenzen, der Rest als Kugelgelenke mit Daempfung. (UE: Physics Asset + "Simulate Physics".)

const PARTS = [
  { key: 'pelvis', a: 'Hips', b: 'Spine', r: 0.15, mass: 14, ext: 0.05 },
  { key: 'chest', a: 'Spine1', b: 'Neck', r: 0.16, mass: 22 },
  { key: 'head', a: 'Head', b: 'HeadTop_End', r: 0.11, mass: 5, ext: 0.02 },
  { key: 'uarmL', a: 'LeftArm', b: 'LeftForeArm', r: 0.055, mass: 2.5 },
  { key: 'farmL', a: 'LeftForeArm', b: 'LeftHand', r: 0.045, mass: 1.8, ext: 0.12 },
  { key: 'uarmR', a: 'RightArm', b: 'RightForeArm', r: 0.055, mass: 2.5 },
  { key: 'farmR', a: 'RightForeArm', b: 'RightHand', r: 0.045, mass: 1.8, ext: 0.12 },
  { key: 'thighL', a: 'LeftUpLeg', b: 'LeftLeg', r: 0.08, mass: 9 },
  { key: 'shinL', a: 'LeftLeg', b: 'LeftFoot', r: 0.06, mass: 4.5, ext: 0.08 },
  { key: 'thighR', a: 'RightUpLeg', b: 'RightLeg', r: 0.08, mass: 9 },
  { key: 'shinR', a: 'RightLeg', b: 'RightFoot', r: 0.06, mass: 4.5, ext: 0.08 },
];
const JOINTS = [
  ['chest', 'pelvis', 'Spine1'], ['head', 'chest', 'Neck'],
  ['uarmL', 'chest', 'LeftArm'], ['farmL', 'uarmL', 'LeftForeArm'],
  ['uarmR', 'chest', 'RightArm'], ['farmR', 'uarmR', 'RightForeArm'],
  ['thighL', 'pelvis', 'LeftUpLeg'], ['shinL', 'thighL', 'LeftLeg', 'knee'],
  ['thighR', 'pelvis', 'RightUpLeg'], ['shinR', 'thighR', 'RightLeg', 'knee'],
];
// welcher Knochen folgt welchem Koerper
const FOLLOW = {
  Hips: 'pelvis', Spine: 'pelvis', Spine1: 'chest', Spine2: 'chest', LeftShoulder: 'chest', RightShoulder: 'chest',
  Neck: 'head', Head: 'head', LeftArm: 'uarmL', LeftForeArm: 'farmL', RightArm: 'uarmR', RightForeArm: 'farmR',
  LeftUpLeg: 'thighL', LeftLeg: 'shinL', RightUpLeg: 'thighR', RightLeg: 'shinR',
};

const _pq = new THREE.Quaternion(), _wq = new THREE.Quaternion(), _t = new THREE.Vector3(), _off = new THREE.Vector3(), _p = new THREE.Vector3();
const short = (n) => n.replace(/_\d+$/, '').replace(/^mixamorig:?/, '');

export class Ragdoll {
  constructor(game, model, facing) {
    this.game = game;
    this.model = model;
    this.bones = {};
    model.traverse((o) => { if (o.isBone) this.bones[short(o.name)] = o; });
    if (!this.bones.Spine1) this.bones.Spine1 = this.bones.Spine2 || this.bones.Spine;
    model.updateMatrixWorld(true);
    const P = game.physics, R = P.R, W = P.world;
    const wp = (n) => (this.bones[n] ? this.bones[n].getWorldPosition(new THREE.Vector3()) : null);
    this.bodies = {};
    this.age = 0; this.settled = false; this.asleep = false;
    this.body0 = {};
    this.q0 = new Map();
    this.p0 = new Map();
    for (const b of Object.values(this.bones)) {
      this.q0.set(b, b.getWorldQuaternion(new THREE.Quaternion()));
      this.p0.set(b, b.getWorldPosition(new THREE.Vector3()));
    }
    for (const part of PARTS) {
      const a = wp(part.a);
      let b = wp(part.b);
      if (!a) continue;
      if (!b) b = a.clone().add(new THREE.Vector3(0, 0.2, 0));
      const dir = b.clone().sub(a);
      let len = dir.length();
      if (part.ext) { dir.normalize(); b.addScaledVector(dir, part.ext); len += part.ext; }
      dir.normalize();
      const mid = a.clone().add(b).multiplyScalar(0.5);
      const body = W.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(mid.x, mid.y, mid.z).setLinearDamping(0.35).setAngularDamping(part.key === 'head' || part.key.startsWith('farm') ? 4.2 : 3.4).setCcdEnabled(part.key === 'head' || part.key === 'chest'));
      const hh = Math.max(0.01, len / 2 - part.r);
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
      const desc = R.ColliderDesc.capsule(hh, part.r).setRotation({ x: q.x, y: q.y, z: q.z, w: q.w })
        .setCollisionGroups(groups(G.RAGDOLL, G.WORLD | G.DYNAMIC)).setFriction(1.0).setRestitution(0.02);
      const col = W.createCollider(desc, body);
      col.setDensity(part.mass / Math.max(1e-4, col.volume()));
      // Masse sofort gueltig machen (sonst wirken Impulse im ersten Bild mit fast null Masse: die Figur explodiert)
      if (body.recomputeMassPropertiesFromColliders) body.recomputeMassPropertiesFromColliders();
      P.colliderInfo.set(col.handle, { surface: 'flesh', kind: 'ragdoll', body, ragdoll: this });
      this.bodies[part.key] = body;
      this.body0[part.key] = mid.clone();
    }
    // Gelenke
    const right = new THREE.Vector3().crossVectors(facing, new THREE.Vector3(0, 1, 0)).normalize();
    this.joints = [];
    for (const [ca, pa, at, kind] of JOINTS) {
      const b1 = this.bodies[pa], b2 = this.bodies[ca];
      const p = wp(at);
      if (!b1 || !b2 || !p) continue;
      const c1 = this.body0[pa], c2 = this.body0[ca];
      const a1 = { x: p.x - c1.x, y: p.y - c1.y, z: p.z - c1.z };
      const a2 = { x: p.x - c2.x, y: p.y - c2.y, z: p.z - c2.z };
      let data;
      if (kind === 'knee') {
        // aktuelle Beugung: Knie soll sich ganz strecken und weit beugen koennen
        const side = at.startsWith('Left') ? 'Left' : 'Right';
        const t = wp(side + 'UpLeg'), k = wp(side + 'Leg'), f = wp(side + 'Foot');
        let phi = 0;
        if (t && k && f) phi = k.clone().sub(t).angleTo(f.clone().sub(k));
        data = R.JointData.revolute(a1, a2, { x: right.x, y: right.y, z: right.z });
        data.limitsEnabled = true;
        data.limits = [-(2.4 - phi), phi + 0.05];
      } else {
        data = R.JointData.spherical(a1, a2);
      }
      this.joints.push(W.createImpulseJoint(data, b1, b2, true));
    }
  }

  impulse(point, imp, key = null) {
    // auf den naechstgelegenen Koerper geben
    let best = null, bd = Infinity;
    for (const [k, b] of Object.entries(this.bodies)) {
      if (key && k !== key) continue;
      const t = b.translation();
      const d = (t.x - point.x) ** 2 + (t.y - point.y) ** 2 + (t.z - point.z) ** 2;
      if (d < bd) { bd = d; best = b; }
    }
    if (best) {
      // halb am Schwerpunkt, halb am Treffpunkt: Wucht schiebt den Koerper, ohne ihn wild zu drehen
      const t = best.translation();
      best.applyImpulseAtPoint({ x: imp.x, y: imp.y, z: imp.z }, { x: (t.x + point.x) / 2, y: (t.y + point.y) / 2, z: (t.z + point.z) / 2 }, true);
    }
  }

  // Bewegung der Figur uebernehmen (sie faellt in Laufrichtung weiter, statt auf der Stelle umzukippen)
  setVelocity(x, y, z) {
    for (const b of Object.values(this.bodies)) b.setLinvel({ x, y, z }, true);
  }

  impulseAll(v) {
    for (const b of Object.values(this.bodies)) b.applyImpulse({ x: v.x * b.mass(), y: v.y * b.mass(), z: v.z * b.mass() }, true);
  }

  // Knochen den Koerpern folgen lassen
  sync(dt = 1 / 60) {
    const hips = this.bones.Hips;
    if (!hips) return;
    const list = Object.values(this.bodies);
    if (!list.length) return;
    this.age += dt;
    // Sicherheitsbremse: kein Koerperteil schneller als 14 m/s bzw. 22 rad/s (verhindert "Wegfliegen" und Zittern bei Ausreissern)
    let allSleep = true;
    for (const b of list) {
      if (!b.isSleeping()) allSleep = false;
      const v = b.linvel();
      const sp = Math.hypot(v.x, v.y, v.z);
      if (sp > 14) { const k = 14 / sp; b.setLinvel({ x: v.x * k, y: v.y * k, z: v.z * k }, true); }
      const w = b.angvel();
      const sw = Math.hypot(w.x, w.y, w.z);
      if (sw > 22) { const k = 22 / sw; b.setAngvel({ x: w.x * k, y: w.y * k, z: w.z * k }, true); }
    }
    // nach dem Aufprall staerker daempfen, dann einschlafen lassen: liegt ruhig statt zu wackeln
    if (!this.settled && this.age > 1.6) {
      this.settled = true;
      for (const b of list) { b.setLinearDamping(1.4); b.setAngularDamping(7); }
    }
    if (this.settled && !this.asleep && this.age > 3 && this.resting) { this.asleep = true; for (const b of list) b.sleep(); }
    if (allSleep && this.synced) return;      // nichts bewegt sich: Knochen bleiben, wie sie sind
    this.synced = true;
    hips.parent.matrixWorld.decompose(_t, _pq, _off);
    const bq = this._bq || (this._bq = {});
    for (const [k, b] of Object.entries(this.bodies)) { const r = b.rotation(); (bq[k] || (bq[k] = new THREE.Quaternion())).set(r.x, r.y, r.z, r.w); }
    const visit = (bone, parentQ) => {
      const key = FOLLOW[short(bone.name)];
      let wq;
      if (key && this.bodies[key]) {
        wq = bone.userData.rdW || (bone.userData.rdW = new THREE.Quaternion());
        wq.copy(bq[key]).multiply(this.q0.get(bone));
        bone.quaternion.copy(_wq.copy(parentQ).invert()).multiply(wq);
      } else {
        wq = bone.userData.rdW || (bone.userData.rdW = new THREE.Quaternion());
        wq.copy(parentQ).multiply(bone.quaternion);
      }
      if (bone === hips && this.bodies.pelvis) {
        const t = this.bodies.pelvis.translation();
        const c0 = this.body0.pelvis;
        _off.copy(this.p0.get(bone)).sub(c0).applyQuaternion(bq.pelvis);
        _p.set(t.x, t.y, t.z).add(_off);
        bone.parent.updateWorldMatrix(true, false);
        bone.position.copy(bone.parent.worldToLocal(_p));
      }
      for (const c of bone.children) if (c.isBone) visit(c, wq);
    };
    visit(hips, _pq);
  }

  // Physik abbauen, die Pose bleibt (aeltester Ragdoll bei zu vielen Leichen)
  freeze() { this.sync(); this.dispose(); }

  // liegt die Leiche still?
  get resting() {
    const v = this.bodies.chest ? this.bodies.chest.linvel() : { x: 0, y: 0, z: 0 };
    return v.x * v.x + v.y * v.y + v.z * v.z < 0.01;
  }

  dispose() {
    const P = this.game.physics;
    for (const j of this.joints) P.world.removeImpulseJoint(j, true);
    for (const b of Object.values(this.bodies)) P.removeBody(b);
    this.joints = [];
    this.bodies = {};
  }
}
