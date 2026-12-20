import * as THREE from 'three';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { AnimBlend } from '../core/AnimBlend.js';
import { G, groups } from '../core/Physics.js';
import { Ragdoll } from '../ai/Ragdoll.js';
import { short, fixClips, splitClips } from '../core/groundFit.js';
import { pistolFrame, project, centroid, meshPoints, mainAxis } from '../core/geom.js';
import { traceBullet } from '../weapons/Ballistics.js';
import { WEAPON_IDS } from '../shared/Room.js';

// Andere Spieler und Bots: animierte Figuren, gesteuert von den Server-Bildern (100 ms interpoliert).
// Treffer werden hier am Skelett geprueft und als "hit" an den Server gemeldet (der prueft nach).
// (UE: Simulated Proxies mit Animation Blueprint, Lag Compensation auf dem Server.)

const UP = new THREE.Vector3(0, 1, 0);
const _v = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _sphere = new THREE.Sphere(new THREE.Vector3(), 1.3);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

const HITBOXES = [
  ['Head', 'HeadTop_End', 0.12, 'head'], ['Neck', 'Head', 0.075, 'head'],
  ['Spine2', 'Neck', 0.19, 'chest'], ['Spine', 'Spine2', 0.17, 'body'], ['Hips', 'Spine', 0.17, 'body'],
  ['LeftArm', 'LeftForeArm', 0.065, 'arm'], ['LeftForeArm', 'LeftHand', 0.055, 'arm'],
  ['RightArm', 'RightForeArm', 0.065, 'arm'], ['RightForeArm', 'RightHand', 0.055, 'arm'],
  ['LeftUpLeg', 'LeftLeg', 0.095, 'leg'], ['LeftLeg', 'LeftFoot', 0.07, 'leg'],
  ['RightUpLeg', 'RightLeg', 0.095, 'leg'], ['RightLeg', 'RightFoot', 0.07, 'leg'],
];

function rayCapsule(o, d, a, b, r, maxT) {
  const ab = b.clone().sub(a), ao = o.clone().sub(a);
  const abab = ab.dot(ab), abd = ab.dot(d), abao = ab.dot(ao);
  const denom = abab - abd * abd;
  let s, t;
  if (denom < 1e-8) { s = 0; t = -ao.dot(d); } else { s = THREE.MathUtils.clamp((abao - abd * ao.dot(d)) / denom, 0, 1); t = ab.clone().multiplyScalar(s).sub(ao).dot(d); }
  if (t < 0 || t > maxT) return -1;
  const pRay = o.clone().addScaledVector(d, t);
  const s2 = THREE.MathUtils.clamp(pRay.clone().sub(a).dot(ab) / Math.max(abab, 1e-8), 0, 1);
  const dist = pRay.distanceTo(a.clone().addScaledVector(ab, s2));
  if (dist > r) return -1;
  return Math.max(0, t - Math.sqrt(Math.max(0, r * r - dist * dist)));
}

class HitSpring {
  constructor(k = 190, c = 15) { this.k = k; this.c = c; this.a = 0; this.v = 0; this.axis = new THREE.Vector3(1, 0, 0); }
  kick(axis, vel) { if (this.a || this.v) this.axis.lerp(axis, 0.6).normalize(); else this.axis.copy(axis); this.v += vel; }
  update(dt) {
    const n = Math.max(1, Math.ceil(dt / 0.008)), h = dt / n;
    for (let i = 0; i < n; i++) { this.v += (-this.k * this.a - this.c * this.v) * h; this.a += this.v * h; }
    if (Math.abs(this.a) < 1e-4 && Math.abs(this.v) < 1e-3) { this.a = 0; this.v = 0; }
  }
}

export class Avatar {
  constructor(mgr, id, kit = 'A') {
    this.mgr = mgr;
    this.game = mgr.game;
    this.id = id;
    this.kit = kit;
    const R = mgr.kits[kit] || mgr.kits.A;
    const model = SkeletonUtils.clone(R.gltf.scene);
    model.traverse((o) => { if (o.isMesh) { o.material = o.material.clone(); o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false; } });
    this.model = model;
    this.tilt = new THREE.Group();
    this.tilt.add(model);
    this.root = new THREE.Group();
    this.root.add(this.tilt);
    this.game.engine.scene.add(this.root);
    this.bones = {};
    model.traverse((o) => { if (o.isBone) { this.bones[short(o.name)] = o; o.userData.rest = { p: o.position.clone(), q: o.quaternion.clone() }; } });
    this.legs = new AnimBlend(model, R.layers.lower);
    this.torso = new AnimBlend(model, R.layers.upper);
    this.fwdLocal = R.fit.fwd.clone();
    this.yawOffset = -Math.atan2(this.fwdLocal.x, this.fwdLocal.z);
    this.springs = { chest: new HitSpring(170, 14), head: new HitSpring(230, 16) };
    this._attachGuns();
    // Kapsel: man laeuft nicht durch andere hindurch
    const P = this.game.physics, Rr = P.R;
    this.capsule = P.world.createRigidBody(Rr.RigidBodyDesc.kinematicPositionBased());
    P.world.createCollider(Rr.ColliderDesc.capsule(0.55, 0.3).setTranslation(0, 0.85, 0).setCollisionGroups(groups(G.ENEMY, G.PLAYER)), this.capsule);
    this.pos = new THREE.Vector3();
    this.prev = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.yaw = 0; this.legYaw = 0; this.pitch = 0; this.lean = 0; this.st = 0; this.w = 0; this.fl = 0; this.hp = 100;
    this.alive = false;
    this.stepAcc = 0;
    this.team = null;
    this.name = '';
    this.tint = null;
    this.root.visible = false;
  }

  setInfo(name, team, bot) {
    this.name = name; this.bot = bot;
    if (this.team === team && this.tint !== null) return;
    this.team = team;
    // Team B (Bande): dunklere, braeunliche Kleidung; Team A (SEK): Originalfarben
    const c = team === 'B' && !this.mgr.kits.B.own ? new THREE.Color(0.62, 0.52, 0.42) : new THREE.Color(1, 1, 1);
    this.model.traverse((o) => { if (o.isMesh && o.material.color) { if (!o.userData.baseColor) o.userData.baseColor = o.material.color.clone(); o.material.color.copy(o.userData.baseColor).multiply(c); } });
    this.tint = team;
  }

  _attachGuns() {
    const R = this.mgr.res;
    const hand = this.bones.RightHand;
    this.kitRes = this.mgr.kits[this.kit] || this.mgr.kits.A;
    if (!hand) return;
    this.legs.setLoop('idle', { fade: 0 }); this.torso.setLoop('aim', { fade: 0 });
    this.legs.update(0); this.torso.update(0);
    this.model.updateMatrixWorld(true);
    const fa = this.bones.RightForeArm.getWorldPosition(new THREE.Vector3());
    const hp = hand.getWorldPosition(new THREE.Vector3());
    const fwd = hp.clone().sub(fa).normalize();
    const side = new THREE.Vector3().crossVectors(fwd, UP).normalize();
    const up = new THREE.Vector3().crossVectors(side, fwd).normalize();
    const make = (parts, frame, muzzle, off) => {
      const grp = new THREE.Group();
      for (const p of parts) { const m = new THREE.Mesh(p.geometry, p.material); m.matrix.copy(p.matrix); m.matrix.decompose(m.position, m.quaternion, m.scale); m.castShadow = false; grp.add(m); }
      const Mt = new THREE.Matrix4().makeBasis(fwd, up, side);
      const Mp = new THREE.Matrix4().makeBasis(frame.L, frame.U, frame.R).transpose();
      grp.quaternion.setFromRotationMatrix(Mt.multiply(Mp));
      grp.position.copy(hp).addScaledVector(fwd, off[0]).addScaledVector(up, off[1]);
      this.game.engine.scene.add(grp);
      grp.updateMatrixWorld(true);
      hand.attach(grp);
      return { grp, muzzle: muzzle.clone(), home: { p: grp.position.clone(), q: grp.quaternion.clone(), s: grp.scale.clone() } };
    };
    this.foreLocal = R.rifle && R.rifle.fore ? R.rifle.fore.clone() : null;
    this.guns = [make(R.pistol.meshes, R.pistol.frame, R.pistol.muzzle, [0.075, -0.035])];
    this.guns.push(R.rifle ? make(R.rifle.meshes, R.rifle.frame, R.rifle.muzzle, [0.05, -0.04]) : this.guns[0]);
    this.guns[1].grp.visible = false;
  }

  gunFor(w) { return w === 1 ? this.guns[1] : this.guns[0]; }

  muzzle(out = new THREE.Vector3()) {
    const g = this.gunFor(this.w);
    if (!g) return this.head(out);
    return out.copy(g.muzzle).applyMatrix4(g.grp.matrixWorld);
  }
  head(out = new THREE.Vector3()) { return this.bones.Head ? this.bones.Head.getWorldPosition(out) : out.copy(this.pos).add(new THREE.Vector3(0, 1.6, 0)); }

  spawn(p, yaw) {
    if (this.ragdoll) { this.ragdoll.dispose(); this.ragdoll = null; }
    for (const g of this.guns) if (g.grp.parent !== this.bones.RightHand) { if (g.body) { this.game.physics.removeBody(g.body); g.body = null; } this.bones.RightHand.add(g.grp); g.grp.position.copy(g.home.p); g.grp.quaternion.copy(g.home.q); g.grp.scale.copy(g.home.s); }
    this.model.traverse((o) => { if (o.isBone && o.userData.rest) { o.position.copy(o.userData.rest.p); o.quaternion.copy(o.userData.rest.q); } });
    this.pos.copy(p); this.prev.copy(p);
    this.yaw = yaw; this.legYaw = yaw;
    this.alive = true; this.dead = false; this.deadT = 0;
    this.root.visible = true;
    this.legs.stopOnce(0); this.torso.stopOnce(0);
  }

  // Bild vom Server anwenden (interpoliert)
  applySample(s, dt) {
    const { a, b, k } = s;
    const kk = Math.min(1, k);
    this.prev.copy(this.pos);
    this.pos.set(a[1] + (b[1] - a[1]) * kk, a[2] + (b[2] - a[2]) * kk, a[3] + (b[3] - a[3]) * kk);
    if (k > 1) { const e = Math.min(0.5, k - 1); this.pos.x += (b[1] - a[1]) * e; this.pos.z += (b[3] - a[3]) * e; }
    this.yaw = a[4] + wrap(b[4] - a[4]) * kk;
    this.pitch = a[5] + (b[5] - a[5]) * kk;
    this.st = b[6]; this.lean += ((a[7] + (b[7] - a[7]) * kk) - this.lean) * Math.min(1, dt * 12);
    if (b[8] !== this.w) this._switch(b[8]);
    const prevFl = this.fl;
    this.fl = b[9]; this.hp = b[10];
    if ((this.fl & 8) && !(prevFl & 8) && this.torso.has('reload')) {
      this.torso.playOnce('reload', { fadeIn: 0.1, fadeOut: 0.2 });
      this.game.audio.play(this.w === 1 ? 'ak_reload' : 'g17_reload', { pos: this.pos.clone().add(new THREE.Vector3(0, 1.2, 0)), volume: 0.55, maxDist: 22, reverb: 0.15 });
    }
    if (!this.alive && !this.dead) this.spawn(this.pos.clone(), this.yaw);
  }

  _switch(w) {
    this.w = w;
    this.guns[0].grp.visible = w === 0 || w === 3;
    if (this.guns[1] !== this.guns[0]) this.guns[1].grp.visible = w === 1;
    if (w === 2 || w === 3) this.guns[0].grp.visible = false;
  }

  // Schuss sichtbar/hoerbar machen (Server meldet)
  onShot(w, o, e) {
    const g = this.game;
    if (this.torso.has('shoot')) this.torso.playOnce('shoot', { fadeIn: 0.02, fadeOut: 0.12, rate: 1.3 });
    const mz = this.alive && this.root.visible ? this.muzzle(new THREE.Vector3()) : o.clone();
    if (mz.distanceTo(o) > 1.5) mz.copy(o);
    g.fx.muzzleFlashWorld(mz);
    const wid = WEAPON_IDS[w] || 'g17';
    g.audio.play(wid === 'ak74m' ? 'ak_shot' : 'g17_shot', { pos: mz.clone(), volume: 1.0, maxDist: 500, reverb: 0.6, ref: 4 });
    // Flugbahn: Einschlaege (nur Optik) + Vorbeifliegen am eigenen Kopf
    const dir = e.clone().sub(o);
    const len = dir.length();
    if (len < 0.01) return;
    dir.divideScalar(len);
    // weit entfernte Schuesse: nur Ton/Muendungsfeuer, keine teure Flugbahn mit Einschlaegen (spart viel Rechenzeit bei vielen Bots)
    const camPos = g.engine.camera.position;
    const near = Math.min(o.distanceTo(camPos), e.distanceTo(camPos));
    const hits = near > 70 ? [] : traceBullet(g, o, dir, { range: Math.min(150, len + 1), power: wid === 'ak74m' ? 0.42 : 0.16 });
    for (const h of hits) {
      if (h.total > len + 0.5) break;
      g.fx.impact(h.point, h.normal, h.info.surface, dir, 0.8 * h.energy);
      const wood = h.info.surface === 'wood' || h.info.surface === 'cardboard' || h.info.surface === 'crate';
      g.audio.play(wood ? 'impact_wood' : h.info.surface === 'metal' ? 'ricochet' : 'impact_concrete', { pos: h.point, volume: 0.75, maxDist: 60 });
      if (h.info.kind !== 'ragdoll') g.fx.bulletHole(h.point, h.normal, h.info.surface, h.info.kind === 'dynamic' ? h.info.obj : null, {});
      if (!h.exit) break;
    }
    const eye = g.engine.camera.position;
    const along = eye.clone().sub(o).dot(dir);
    if (along > 2 && along < len + 2) {
      const closest = o.clone().addScaledVector(dir, along);
      if (closest.distanceTo(eye) < 1.8 && !g.player.dead) { g.audio.play('flyby', { pos: closest, volume: 0.9, delay: false, reverb: 0 }); g.player.addShake(0.12); }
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
    const d = dir.clone().setY(0);
    if (d.lengthSq() < 1e-6) d.set(0, 0, 1);
    d.normalize();
    const axis = new THREE.Vector3().crossVectors(UP, d).normalize();
    const k = THREE.MathUtils.clamp(amount / 35, 0.6, 1.25);
    // kurze Treffer-Reaktion aus der Bewegungsbibliothek (Oberkoerper)
    const clip = part === 'head' ? 'hit_head' : 'hit_chest';
    if (this.alive && !this.torso.busy && this.torso.has(clip) && Math.random() < 0.7) this.torso.playOnce(clip, { fadeIn: 0.04, fadeOut: 0.25, rate: 1.4, end: 0.55 });
    if (part === 'head') this.springs.head.kick(axis, 4.5 * k); else this.springs.chest.kick(axis, 2.8 * k);
  }

  die(dir, weapon, headshot) {
    if (this.dead) return;
    this.dead = true; this.alive = false; this.deadT = 0;
    this.capsule.setNextKinematicTranslation({ x: 0, y: -100, z: 0 });
    const g = this.game;
    g.audio.play('enemy_death', { pos: this.head(), volume: 0.7, maxDist: 40 });
    const fwd = new THREE.Vector3(Math.sin(this.legYaw), 0, Math.cos(this.legYaw));
    this.model.updateMatrixWorld(true);
    this.ragdoll = new Ragdoll(g, this.model, fwd);
    const d = (dir || new THREE.Vector3(0, 0, 1)).clone().normalize();
    if (weapon === 'm67') this.ragdoll.impulseAll(d.clone().add(new THREE.Vector3(0, 0.6, 0)).multiplyScalar(4));
    else { this.ragdoll.impulse(headshot ? this.head() : this.pos.clone().add(new THREE.Vector3(0, 1.2, 0)), d.clone().multiplyScalar(weapon === 'ak74m' ? 5 : 3.5)); this.ragdoll.impulseAll(d.clone().setY(0).multiplyScalar(0.35)); }
    this.fallSoundT = 0.5;
    // Waffe faellt
    const gun = this.gunFor(this.w);
    if (gun && gun.grp.visible) {
      const P = g.physics;
      gun.grp.updateMatrixWorld(true);
      g.engine.scene.attach(gun.grp);
      const { body } = P.addDynamic(gun.grp, P.R.ColliderDesc.cuboid(this.w === 1 ? 0.4 : 0.09, 0.06, 0.02), { mass: this.w === 1 ? 3.4 : 0.7, restitution: 0.2, friction: 0.8, angDamp: 0.4, member: G.DEBRIS, filter: G.WORLD | G.DYNAMIC, ccd: true, surface: 'metal' });
      body.setLinvel({ x: (Math.random() - 0.5) * 1.5, y: 1.2, z: (Math.random() - 0.5) * 1.5 }, true);
      gun.body = body;
    }
  }

  hide() {
    if (this.ragdoll) { this.ragdoll.dispose(); this.ragdoll = null; }
    for (const g of this.guns) if (g.body) { this.game.physics.removeBody(g.body); g.body = null; g.grp.visible = false; }
    this.root.visible = false;
    this.alive = false;
    this.capsule.setNextKinematicTranslation({ x: 0, y: -100, z: 0 });
  }

  dispose() {
    this.hide();
    for (const g of this.guns) g.grp.removeFromParent();
    this.game.engine.scene.remove(this.root);
    this.game.physics.world.removeRigidBody(this.capsule);
  }

  raycast(o, d, maxDist) {
    if (!this.alive || this.dead || !this.root.visible) return null;
    const c = _v.set(this.pos.x, this.pos.y + 0.9, this.pos.z);
    const oc = c.clone().sub(o);
    const t = oc.dot(d);
    if (t < -1.5 || t > maxDist + 1.5) return null;
    if (oc.lengthSq() - t * t > 1.6 * 1.6) return null;
    let best = null;
    const wp = (n) => (this.bones[n] ? this.bones[n].getWorldPosition(new THREE.Vector3()) : null);
    for (const [a, b, r, part] of HITBOXES) {
      const pa = wp(a);
      let pb = wp(b);
      if (!pa) continue;
      if (!pb) pb = pa.clone().add(new THREE.Vector3(0, 0.18, 0));
      const th = rayCapsule(o, d, pa, pb, r, maxDist);
      if (th >= 0 && (!best || th < best.distance)) best = { enemy: this, part, bone: a, distance: th, point: o.clone().addScaledVector(d, th) };
    }
    return best;
  }

  _rotWorld(bone, axis, angle) {
    if (!bone || Math.abs(angle) < 1e-5) return;
    bone.parent.getWorldQuaternion(_q);
    _v.copy(axis).applyQuaternion(_q.invert());
    _q2.setFromAxisAngle(_v, angle);
    bone.quaternion.premultiply(_q2);
    bone.updateMatrixWorld(true);
  }

  // Zwei-Knochen-IK: linke Hand an den Handschutz der AK (Ellbogen bleibt natuerlich unten/aussen)
  _leftHandIK(target) {
    const B = this.bones;
    const sh = B.LeftArm, el = B.LeftForeArm, ha = B.LeftHand;
    if (!sh || !el || !ha) return;
    const a = sh.getWorldPosition(new THREE.Vector3()), b = el.getWorldPosition(new THREE.Vector3()), c = ha.getWorldPosition(new THREE.Vector3());
    const l1 = a.distanceTo(b), l2 = b.distanceTo(c);
    const d = THREE.MathUtils.clamp(a.distanceTo(target), Math.abs(l1 - l2) + 0.01, l1 + l2 - 0.005);
    const want = Math.acos(THREE.MathUtils.clamp((l1 * l1 + l2 * l2 - d * d) / (2 * l1 * l2), -1, 1));
    const ba = a.clone().sub(b), bc = c.clone().sub(b);
    const cur = ba.angleTo(bc);
    let axis = new THREE.Vector3().crossVectors(ba, bc);
    if (axis.lengthSq() < 1e-8) axis.set(0, 1, 0);
    this._rotWorld(el, axis.normalize(), want - cur);
    const c2 = ha.getWorldPosition(new THREE.Vector3());
    const ac = c2.sub(a), at = target.clone().sub(a);
    const ax2 = new THREE.Vector3().crossVectors(ac, at);
    if (ax2.lengthSq() > 1e-10) this._rotWorld(sh, ax2.normalize(), ac.angleTo(at));
  }

  _procedural(dt, eyaw) {
    const B = this.bones;
    this.model.updateMatrixWorld(true);
    const fwdAim = new THREE.Vector3(Math.sin(eyaw), 0, Math.cos(eyaw));
    const twist = THREE.MathUtils.clamp(wrap(eyaw - this.legYaw), -0.7, 0.7);
    for (const n of ['Spine', 'Spine1', 'Spine2']) this._rotWorld(B[n], UP, twist / 3);
    const right = new THREE.Vector3().crossVectors(UP, fwdAim).normalize();
    const pitch = THREE.MathUtils.clamp(this.pitch, -0.9, 0.8);
    for (const n of ['Spine1', 'Spine2']) this._rotWorld(B[n], right, -pitch / 2);
    // Lehnen (Peeken): Oberkoerper seitlich kippen
    if (Math.abs(this.lean) > 0.01) for (const n of ['Spine', 'Spine1', 'Spine2']) this._rotWorld(B[n], fwdAim, this.lean * 0.17);
    for (const s of Object.values(this.springs)) s.update(dt);
    const S = this.springs;
    if (S.chest.a) { this._rotWorld(B.Spine, S.chest.axis, S.chest.a * 0.35); this._rotWorld(B.Spine1, S.chest.axis, S.chest.a * 0.35); }
    if (S.head.a) { this._rotWorld(B.Neck, S.head.axis, S.head.a * 0.45); this._rotWorld(B.Head, S.head.axis, S.head.a * 0.55); }
    // AK mit beiden Haenden halten (nicht waehrend Nachladen/Wurf)
    const rifle = this.guns && this.guns[1];
    const busy = this.torso.busy && this.torso.onceName !== 'shoot';
    this.ikW = (this.ikW || 0) + ((this.w === 1 && rifle && rifle.grp.visible && this.foreLocal && !busy ? 1 : 0) - (this.ikW || 0)) * Math.min(1, dt * 8);
    if (this.ikW > 0.02) {
      rifle.grp.updateMatrixWorld(true);
      const tgt = this.foreLocal.clone().applyMatrix4(rifle.grp.matrixWorld);
      if (this.ikW < 0.98) tgt.lerp(B.LeftHand.getWorldPosition(new THREE.Vector3()), 1 - this.ikW);
      this._leftHandIK(tgt);
    }
  }

  update(dt) {
    const g = this.game;
    if (this.dead) {
      this.deadT += dt;
      if (this.ragdoll) {
        this.fallSoundT -= dt;
        if (this.fallSoundT <= 0 && this.fallSoundT > -1) { this.fallSoundT = -2; g.audio.play('bodyfall', { pos: this.pos.clone(), volume: 0.8, maxDist: 30 }); }
        if (!this.pooled && this.deadT > 1.6 && this.ragdoll.bodies.chest) { this.pooled = true; const c = this.ragdoll.bodies.chest.translation(); g.fx.bloodPool(new THREE.Vector3(c.x, c.y, c.z)); }
      }
      if (this.deadT > 25) this.hide();
      return;
    }
    if (!this.alive) return;
    this.pooled = false;
    // Geschwindigkeit (geglaettet) fuer Beine und Schritte
    const inst = this.pos.clone().sub(this.prev).divideScalar(Math.max(1e-3, dt));
    if (inst.length() > 15) inst.set(0, 0, 0);
    this.vel.lerp(inst, Math.min(1, dt * 10));
    const sp = Math.hypot(this.vel.x, this.vel.z);
    const eyaw = this.yaw + Math.PI;           // Netz-Blickrichtung -> Figur-Blickrichtung
    let legWant = this.legYaw, backward = false;
    if (sp > 0.3) {
      const mv = Math.atan2(this.vel.x, this.vel.z);
      const diff = wrap(mv - eyaw);
      if (Math.abs(diff) > 1.9) { legWant = mv + Math.PI; backward = true; } else legWant = mv;
      const tw = wrap(eyaw - legWant);
      if (Math.abs(tw) > 1.0) legWant = eyaw - Math.sign(tw) * 1.0;
    } else if (Math.abs(wrap(eyaw - this.legYaw)) > 0.5) legWant = eyaw;
    this.legYaw += wrap(legWant - this.legYaw) * Math.min(1, dt * 7);
    this.root.position.copy(this.pos);
    this.root.rotation.y = this.legYaw + this.yawOffset;
    this.capsule.setNextKinematicTranslation({ x: this.pos.x, y: this.pos.y, z: this.pos.z });
    // Hinlegen: ganze Figur nach vorn kippen
    const proneK = this.st === 2 ? 1 : 0;
    this.proneS = (this.proneS || 0) + (proneK - (this.proneS || 0)) * Math.min(1, dt * 5);
    const ax = new THREE.Vector3().crossVectors(UP, this.fwdLocal).normalize();
    this.tilt.quaternion.setFromAxisAngle(ax, this.proneS * 1.4);
    this.tilt.position.y = this.proneS * 0.12;
    // Beine
    const crouch = this.st >= 1;
    if (!this.legs.busy) {
      let name, rate = 1;
      if (crouch) { name = sp > 0.2 ? 'crouch_walk' : 'crouch_idle'; rate = THREE.MathUtils.clamp(sp / 1.1, 0.6, 1.5); }
      else if (sp > 3.6) { name = 'sprint'; rate = THREE.MathUtils.clamp(sp / 4.8, 0.7, 1.3); }
      else if (sp > 1.9) { name = 'jog'; rate = THREE.MathUtils.clamp(sp / 3.2, 0.7, 1.3); }
      else if (sp > 0.25) { name = 'walk'; rate = THREE.MathUtils.clamp(sp / 1.45, 0.55, 1.6); }
      else name = 'idle';
      if (!this.legs.has(name)) name = 'idle';
      if (backward) rate = -rate;
      this.legs.setLoop(name, { fade: 0.2, rate, sync: true });
    }
    if (!this.torso.busy) {
      let up = sp > 3.6 && !crouch ? 'sprint' : 'aim';
      if (this.w === 2 || this.w === 3) up = this.legs.loopName || 'idle';
      if (!this.torso.has(up)) up = 'idle';
      this.torso.setLoop(up, { fade: 0.25 });
    }
    // Schritte hoerbar (wichtig zum Orten!)
    if (this.pos.y - this.prev.y > -0.5) {
      this.stepAcc += sp * dt;
      const stepLen = crouch ? 0.55 : sp > 3.6 ? 1.1 : 0.75;
      if (this.stepAcc > stepLen && sp > 0.4) {
        this.stepAcc = 0;
        const vol = crouch ? 0.18 : sp > 3.6 ? 0.75 : sp < 1.4 ? 0.22 : 0.42;
        const p = this.pos.clone().add(new THREE.Vector3(0, 0.05, 0));
        g.audio.play('step_concrete', { pos: p, volume: vol, maxDist: sp > 3.6 ? 40 : 22, pitch: 0.08, reverb: 0.15 });
        if (g.level.onGlass(this.pos)) g.audio.play('glass_step', { pos: p, volume: vol * 1.3 + 0.15, maxDist: 30, reverb: 0.1 });
      }
    }
    // Sichtbarkeit und Detailstufe
    const cam = g.engine.camera;
    const dist = cam.position.distanceTo(this.pos);
    _sphere.center.set(this.pos.x, this.pos.y + 0.9, this.pos.z);
    const inView = g.engine.frustum ? g.engine.frustum.intersectsSphere(_sphere) : true;
    this.model.visible = (inView || dist < 3) && !this.hiddenForSpectate;
    const step = !inView ? 1 / 8 : dist > 40 ? 1 / 20 : dist > 22 ? 1 / 40 : 0;
    this.animAcc = (this.animAcc || 0) + dt;
    if (this.animAcc >= step) {
      const a = this.animAcc;
      this.animAcc = 0;
      this.legs.update(a);
      this.torso.update(a);
      this._procedural(a, eyaw);
    }
    const indoor = g.level.isIndoor(this.pos.clone().add(new THREE.Vector3(0, 1, 0)));
    if (indoor !== this.wasIndoor) {
      this.wasIndoor = indoor;
      this.model.traverse((o) => { if (o.isMesh) o.material.envMapIntensity = indoor ? 0.12 : 1; });
    }
  }

  postPhysics() { if (this.ragdoll) this.ragdoll.sync(); }
}

// ------------------------------------------------------------------ Verwaltung (ersetzt die alte KI-Verwaltung)
export class Avatars {
  constructor(game) {
    this.game = game;
    this.map = new Map();
    this.list = [];
    this.info = new Map();   // id -> { name, team, bot }
    this.lights = [];
  }

  async load() {
    const g = this.game;
    const [gltf, g17, opfor] = await Promise.all([g.assets.gltf('assets/models/enemy_operator.glb'), g.assets.gltf('assets/models/g17_lod.glb'),
      g.assets.gltf('assets/models/opfor_operator.glb').catch(() => null)]);
    const kit = (gl) => ({ gltf: gl, fit: fixClips(gl.scene, gl.animations), layers: splitClips(gl.animations), own: true });
    // Team A (SEK): schwarzer SWAT-Operator, Team B: Tarnfleck-Operator (falls vorhanden, sonst eingefaerbt)
    this.kits = { A: kit(gltf), B: opfor ? kit(opfor) : { ...kit(gltf), own: false } };
    this.res = { pistol: this._pistolParts(g17), rifle: this._rifleParts() };
    // Taschenlampen der anderen (die drei naechsten leuchten echt)
    for (let i = 0; i < 3; i++) {
      const s = new THREE.SpotLight(0xf2f6ff, 0, 30, 0.42, 0.5, 2);
      g.engine.scene.add(s, s.target);
      this.lights.push(s);
    }
    // Vorrat an Figuren anlegen (Shader schon beim Laden bauen)
    for (let i = 0; i < 4; i++) this._pool(this._make(-1 - i, i % 2 ? 'B' : 'A'));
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
      a.dead = false; a.alive = false; a.hiddenForSpectate = false; a.proneS = 0; a.pooled = false; a.ikW = 0; a.vel.set(0, 0, 0);
      this.map.set(id, a);
      const inf = this.info.get(id);
      if (inf) a.setInfo(inf.name, inf.team, inf.bot);
    }
    return a;
  }

  remove(id) { const a = this.map.get(id); if (!a) return; this.map.delete(id); this._pool(a); }
  clear() { for (const id of [...this.map.keys()]) this.remove(id); this.info.clear(); }

  setRoster(list, myId) {
    const ids = new Set();
    for (const [id, name, team, bot] of list) {
      ids.add(id);
      this.info.set(id, { name, team, bot: !!bot });
      const a = this.map.get(id);
      if (a && a.kit !== this.kitFor(id) && this.kits.B.own) {
        // Teamwechsel: anderes Modell noetig
        const was = a.alive; const p = a.pos.clone(), y = a.yaw;
        this.remove(id);
        const n = this.get(id);
        if (was) n.spawn(p, y);
      } else if (a) a.setInfo(name, team, !!bot);
    }
    for (const id of [...this.map.keys()]) if (!ids.has(id) && id !== myId) this.remove(id);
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
    return { meshes, frame: fr, muzzle };
  }

  // AK-74M aus dem Ego-Rig "einfrieren" (gehaeutetes Modell in der Ruhepose -> festes Modell in echter Groesse)
  _rifleParts() {
    const rifle = this.game.weapons && this.game.weapons.list[1];
    if (!rifle) return null;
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
    return { meshes: [{ geometry: geo, material: body.material, matrix: M }], frame: { L, U, R }, muzzle, fore };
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
    return { meshes, frame: { L, U, R }, muzzle, fore };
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
        const s = net.sample(id);
        if (s && (a.alive || net.latest(id))) a.applySample(s, dt);
      }
      a.update(dt);
    }
    // Taschenlampen der naechsten drei
    const cam = this.game.engine.camera.position;
    const lit = [...this.map.values()].filter((a) => a.alive && (a.fl & 4) && a.id !== net.myId && !a.hiddenForSpectate)
      .sort((x, y) => x.pos.distanceToSquared(cam) - y.pos.distanceToSquared(cam));
    this.lights.forEach((L, i) => {
      const a = lit[i];
      if (!a) { L.intensity = 0; return; }
      const p = a.muzzle(new THREE.Vector3());
      const dir = new THREE.Vector3(-Math.sin(a.yaw) * Math.cos(a.pitch), Math.sin(a.pitch), -Math.cos(a.yaw) * Math.cos(a.pitch));
      L.position.copy(p).addScaledVector(dir, -0.05);
      L.target.position.copy(p).addScaledVector(dir, 5);
      L.intensity = 260;
    });
  }

  postPhysics() { for (const a of this.map.values()) a.postPhysics(); }
}
