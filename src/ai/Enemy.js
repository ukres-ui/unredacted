import * as THREE from 'three';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { StateMachine, State } from 'yuka';
import { AnimBlend } from '../core/AnimBlend.js';
import { G, groups } from '../core/Physics.js';
import { Ragdoll } from './Ragdoll.js';
import { short } from '../core/groundFit.js';
import { traceBullet } from '../weapons/Ballistics.js';

// Gegner mit KI: Patrouille -> Verdacht -> Kampf -> Suche, verletzt: Deckung suchen und daraus schiessen.
// Wahrnehmung ueber Sehen (Sichtkegel, Sichtlinie, Helligkeit: Taschenlampe und Muendungsfeuer verraten dich) und
// Hoeren (Schuesse, Schritte, Granaten). Zustaende mit Yuka, Laufwege mit Recast-Crowd.
// Animation in zwei Schichten: Beine (Gehen/Rennen/Ducken) und Oberkoerper (Pistole tief, Zielen, Schuss, Nachladen),
// dazu prozedural: Oberkoerper dreht und neigt sich zum Ziel, Treffer schlagen federnd in den getroffenen Koerperteil,
// Beintreffer lassen humpeln. (UE: AIController + AIPerception + StateTree, AnimBP mit Layered Blend + Aim Offset +
// Physical Animation fuer Treffer.)

const UP = new THREE.Vector3(0, 1, 0);
const _v = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _sphere = new THREE.Sphere(new THREE.Vector3(), 1.25);

const HITBOXES = [
  ['Head', 'HeadTop_End', 0.12, 'head'],
  ['Neck', 'Head', 0.075, 'head'],
  ['Spine2', 'Neck', 0.19, 'chest'],
  ['Spine', 'Spine2', 0.17, 'body'],
  ['Hips', 'Spine', 0.17, 'body'],
  ['LeftArm', 'LeftForeArm', 0.065, 'arm'], ['LeftForeArm', 'LeftHand', 0.055, 'arm'],
  ['RightArm', 'RightForeArm', 0.065, 'arm'], ['RightForeArm', 'RightHand', 0.055, 'arm'],
  ['LeftUpLeg', 'LeftLeg', 0.095, 'leg'], ['LeftLeg', 'LeftFoot', 0.07, 'leg'],
  ['RightUpLeg', 'RightLeg', 0.095, 'leg'], ['RightLeg', 'RightFoot', 0.07, 'leg'],
];

// Abstand Strahl <-> Strecke: liefert Strahlparameter t oder -1
function rayCapsule(o, d, a, b, r, maxT) {
  const ab = b.clone().sub(a);
  const ao = o.clone().sub(a);
  const abab = ab.dot(ab);
  const abd = ab.dot(d);
  const abao = ab.dot(ao);
  const denom = abab - abd * abd;
  let s, t;
  if (denom < 1e-8) { s = 0; t = -ao.dot(d); }
  else {
    s = THREE.MathUtils.clamp((abao - abd * ao.dot(d)) / denom, 0, 1);
    t = ab.clone().multiplyScalar(s).sub(ao).dot(d);
  }
  if (t < 0 || t > maxT) return -1;
  const pRay = o.clone().addScaledVector(d, t);
  const s2 = THREE.MathUtils.clamp(pRay.clone().sub(a).dot(ab) / Math.max(abab, 1e-8), 0, 1);
  const pSeg = a.clone().addScaledVector(ab, s2);
  const dist = pRay.distanceTo(pSeg);
  if (dist > r) return -1;
  return Math.max(0, t - Math.sqrt(Math.max(0, r * r - dist * dist)));
}

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// Gedaempfte Feder fuer Trefferzucken
class HitSpring {
  constructor(k = 190, c = 15) { this.k = k; this.c = c; this.a = 0; this.v = 0; this.axis = new THREE.Vector3(1, 0, 0); }
  kick(axis, vel) {
    if (this.a !== 0 || this.v !== 0) this.axis.lerp(axis, 0.6).normalize(); else this.axis.copy(axis);
    this.v += vel;
  }
  update(dt) {
    const n = Math.max(1, Math.ceil(dt / 0.008));
    const h = dt / n;
    for (let i = 0; i < n; i++) { this.v += (-this.k * this.a - this.c * this.v) * h; this.a += this.v * h; }
    if (Math.abs(this.a) < 1e-4 && Math.abs(this.v) < 1e-3) { this.a = 0; this.v = 0; }
  }
}

// ------------------------------------------------------------------ Zustaende (Yuka)
class Patrol extends State {
  enter(e) { e.mode = 'patrol'; e.speed = 1.35; e.waitT = 0; e.crouch = false; e.goTo(e.path[e.pathIdx]); }
  execute(e) {
    if (e.alert >= 1) return e.brain.changeTo('combat');
    if (e.suspect) return e.brain.changeTo('investigate');
    if (e.arrived()) {
      e.waitT += e.dt;
      if (e.waitT > 2.5 + e.rand * 2) { e.waitT = 0; e.pathIdx = (e.pathIdx + 1) % e.path.length; e.goTo(e.path[e.pathIdx]); }
    }
  }
}
class Investigate extends State {
  enter(e) { e.mode = 'investigate'; e.speed = 2.4; e.lookT = 0; e.crouch = false; e.goTo(e.suspect); e.voice(); }
  execute(e) {
    if (e.alert >= 1) return e.brain.changeTo('combat');
    if (e.arrived()) {
      e.lookT += e.dt;
      e.lookAround();
      if (e.lookT > 4.5) { e.suspect = null; e.brain.changeTo('patrol'); }
    }
  }
}
class Combat extends State {
  enter(e) {
    e.mode = 'combat'; e.speed = 3.2; e.reactT = (0.6 + Math.random() * 0.5) / e.skill; e.repoT = 1.5 + Math.random() * 2; e.lostT = 0; e.voice();
    // Funk: Kameraden in der Naehe wissen jetzt ungefaehr, wo der Spieler ist
    e.game.enemies.alertNearby(e, e.lastKnown);
  }
  execute(e) {
    // verletzt: Deckung suchen
    if (e.cover) return e.coverLogic();
    if (e.health < 60 && e.coverCool <= 0 && e.findCover()) return;
    e.crouch = false;
    const pl = e.game.player;
    if (e.seesPlayer) {
      e.lostT = 0;
      e.lastKnown.copy(pl.feet);
      const d = e.pos.distanceTo(pl.feet);
      e.repoT -= e.dt;
      if (d > 26) { e.speed = 3.2; e.goTo(pl.feet); }
      else if (d < 4.5) { e.speed = 1.8; e.goTo(e.pos.clone().add(e.pos.clone().sub(pl.feet).setY(0).normalize().multiplyScalar(4))); }
      else if (e.repoT <= 0) {
        e.repoT = 2.5 + Math.random() * 2.5;
        const toP = e.toPlayer();
        const side = new THREE.Vector3().crossVectors(toP, UP).normalize();
        if (e.role === 'flank' && d < 24) {
          // seitlich umgehen: Punkt neben dem Spieler, waehrend die anderen von vorn binden
          const t = pl.feet.clone().addScaledVector(side, e.flankSide * (7 + Math.random() * 4)).addScaledVector(toP, -2);
          e.speed = 3.0;
          e.goTo(t);
        } else {
          e.speed = 1.7;
          e.goTo(e.pos.clone().addScaledVector(side, (Math.random() < 0.5 ? -1 : 1) * (2 + Math.random() * 2.5)));
        }
      } else if (e.arrived()) e.stop();
      e.tryShoot();
    } else {
      e.lostT += e.dt;
      // Spieler versteckt sich: Granate auf die letzte bekannte Stelle
      if (e.lostT > 1.8 && e.canThrow(e.lastKnown)) e.throwGrenade(e.lastKnown);
      if (e.lostT > 1.2) { e.speed = 2.8; e.goTo(e.lastKnown); }
      if (e.lostT > 2.5 && e.arrived()) e.brain.changeTo('search');
      if (e.lostT > 14) e.brain.changeTo('search');
    }
  }
}
class Search extends State {
  enter(e) { e.mode = 'search'; e.speed = 1.7; e.searchT = 0; e.searchN = 0; e.crouch = false; e.cover = null; e.goTo(e.lastKnown); }
  execute(e) {
    if (e.alert >= 1 && e.seesPlayer) return e.brain.changeTo('combat');
    e.searchT += e.dt;
    if (e.arrived()) {
      e.lookAround();
      if (e.searchT > 3 + e.searchN * 3.5) {
        e.searchN++;
        const p = e.game.nav.randomAround(e.lastKnown, 6);
        if (p) e.goTo(p);
      }
    }
    if (e.searchT > 18) { e.alert = 0; e.suspect = null; e.brain.changeTo('patrol'); }
  }
}

// ------------------------------------------------------------------ Gegner
export class Enemy {
  constructor(game, gltf, layers, fit, pistolParts, spot, index) {
    this.game = game;
    this.index = index;
    this.spot = spot;
    this.rand = Math.random();
    const model = SkeletonUtils.clone(gltf.scene);
    model.traverse((o) => {
      if (o.isMesh) {
        o.material = o.material.clone();
        o.castShadow = true; o.receiveShadow = true;
        o.frustumCulled = false;
      }
    });
    // Hueftspur ist auf "Sohle = 0" berechnet: Modell steht direkt auf dem Wurzelpunkt
    model.position.set(0, 0, 0);
    model.scale.setScalar(0.98 + Math.random() * 0.05);
    this.model = model;
    this.root = new THREE.Group();
    this.root.add(model);
    game.engine.scene.add(this.root);
    this.bones = {};
    model.traverse((o) => { if (o.isBone) this.bones[short(o.name)] = o; });
    this.rememberRest();
    this.legs = new AnimBlend(model, layers.lower);
    this.torso = new AnimBlend(model, layers.upper);
    this.fwdLocal = fit.fwd.clone();
    this.yawOffset = -Math.atan2(this.fwdLocal.x, this.fwdLocal.z);
    this.springs = { chest: new HitSpring(170, 14), head: new HitSpring(230, 16), armL: new HitSpring(140, 10), armR: new HitSpring(140, 10), legL: new HitSpring(160, 12), legR: new HitSpring(160, 12) };
    this._attachPistol(pistolParts);
    // Kapsel, damit der Spieler nicht durch Gegner laeuft
    const P = game.physics, R = P.R;
    this.capsule = P.world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased());
    P.world.createCollider(R.ColliderDesc.capsule(0.55, 0.3).setTranslation(0, 0.85, 0).setCollisionGroups(groups(G.ENEMY, G.PLAYER)), this.capsule);
    this.pos = new THREE.Vector3();
    this.yaw = 0;          // Blick/Oberkoerper
    this.legYaw = 0;       // Beine/Becken
    this.floorY = 0;
    this.brain = new StateMachine(this);
    this.brain.add('patrol', new Patrol());
    this.brain.add('investigate', new Investigate());
    this.brain.add('combat', new Combat());
    this.brain.add('search', new Search());
    this.lastKnown = new THREE.Vector3();
    this.active = false;
    this.skill = 1;
    this.reset();
  }

  _attachPistol(parts) {
    const hand = this.bones.RightHand;
    if (!hand || !parts) return;
    this.legs.setLoop('idle', { fade: 0 });
    this.torso.setLoop('aim', { fade: 0 });
    this.legs.update(0); this.torso.update(0);
    this.model.updateMatrixWorld(true);
    const grp = new THREE.Group();
    for (const p of parts.meshes) { const m = new THREE.Mesh(p.geometry, p.material); m.matrix.copy(p.matrix); m.matrix.decompose(m.position, m.quaternion, m.scale); m.castShadow = false; grp.add(m); }
    // Rahmen der Pistole -> Unterarm-Richtung (zeigt in der Zielhaltung nach vorn)
    const fa = this.bones.RightForeArm.getWorldPosition(new THREE.Vector3());
    const hp = hand.getWorldPosition(new THREE.Vector3());
    const fwd = hp.clone().sub(fa).normalize();
    const side = new THREE.Vector3().crossVectors(fwd, UP).normalize();
    const up = new THREE.Vector3().crossVectors(side, fwd).normalize();
    const Mt = new THREE.Matrix4().makeBasis(fwd, up, side);
    const Mp = new THREE.Matrix4().makeBasis(parts.frame.L, parts.frame.U, parts.frame.R).transpose();
    const rot = new THREE.Quaternion().setFromRotationMatrix(Mt.multiply(Mp));
    grp.quaternion.copy(rot);
    // Griff in die Hand: etwas vor dem Handgelenk, leicht unten
    grp.position.copy(hp).addScaledVector(fwd, 0.075).addScaledVector(up, -0.035);
    this.game.engine.scene.add(grp);
    grp.updateMatrixWorld(true);
    hand.attach(grp);
    this.pistol = grp;
    this.pistolHome = { parent: hand, p: grp.position.clone(), q: grp.quaternion.clone() };
    this.muzzleLocal = parts.muzzle.clone();
  }

  reset() {
    this.spawnAt(new THREE.Vector3(...this.spot.pos), { path: this.spot.path.map((a) => new THREE.Vector3(...a)) });
  }

  // Gegner (wieder) ins Spiel bringen: an Position p, mit Streifenweg oder direkt auf der Jagd nach dem Spieler
  spawnAt(p, { path = null, hunt = false, skill = 1 } = {}) {
    if (this.ragdoll) { this.ragdoll.dispose(); this.ragdoll = null; }
    this._restorePistol();
    this.model.traverse((o) => { if (o.isBone && o.userData.rest) { o.position.copy(o.userData.rest.p); o.quaternion.copy(o.userData.rest.q); } });
    const nv = this.game.nav;
    this.path = path || [p.clone(), nv.randomAround(p, 9) || p.clone(), nv.randomAround(p, 9) || p.clone()];
    this.pathIdx = 0;
    this.active = true;
    this.skill = skill;
    this.role = Math.random() < 0.4 ? 'flank' : 'assault';
    this.flankSide = Math.random() < 0.5 ? -1 : 1;
    this.grenades = skill >= 1.15 ? 2 : 1;
    this.throwCool = 5 + Math.random() * 8;
    this.pendingThrow = null;
    this.deadT = 0;
    this.target = null;
    this.flee = 0;
    this.pooled = false;
    this.health = 100;
    this.dead = false;
    this.alert = 0;
    this.suspect = null;
    this.mag = 17;
    this.nextShot = 0;
    this.seenT = 0;
    this.mode = 'patrol';
    this.flinch = 0;
    this.limp = 0;
    this.limpSide = 'Left';
    this.armHurt = 0;
    this.cover = null;
    this.coverCool = 0;
    this.crouch = false;
    this.aimPitch = 0;
    this.lowReady = 1;
    for (const s of Object.values(this.springs)) { s.a = 0; s.v = 0; }
    const nav = this.game.nav;
    if (this.agent) { nav.crowd.removeAgent(this.agent); this.agent = null; }
    this.agent = nav.addAgent(p, { radius: 0.38, height: 1.8, maxAcceleration: 6, maxSpeed: 1.4, collisionQueryRange: 2.5, pathOptimizationRange: 8, separationWeight: 1.5 });
    const ap = this.agent.position();
    this.pos.set(ap.x, ap.y, ap.z);
    this.floorY = this._floor(this.pos);
    this.root.position.set(this.pos.x, this.floorY, this.pos.z);
    this.root.visible = true;
    if (this.pistol) this.pistol.visible = true;
    this.legs.stopOnce(0); this.torso.stopOnce(0);
    this.legs.setLoop('idle', { fade: 0 });
    this.torso.setLoop('aim', { fade: 0 });
    this.brain.changeTo('patrol');
    if (hunt) {
      // weiss ungefaehr, wo der Spieler ist (Funkmeldung), und rueckt vor
      const pf = this.game.player.feet;
      this.suspect = pf.clone().add(new THREE.Vector3((Math.random() - 0.5) * 14, 0, (Math.random() - 0.5) * 14));
      this.alert = 0.6;
      this.brain.changeTo('investigate');
      this.speed = 2.6;
    }
  }

  deactivate() {
    if (this.ragdoll) { this.ragdoll.dispose(); this.ragdoll = null; }
    if (this.agent) { this.game.nav.crowd.removeAgent(this.agent); this.agent = null; }
    this._restorePistol();
    this.capsule.setNextKinematicTranslation({ x: 0, y: -200, z: 0 });
    this.root.visible = false;
    this.active = false;
    this.dead = true;
  }

  _restorePistol() {
    if (!this.pistol || !this.pistolHome) return;
    if (this.pistolBody) { this.game.physics.removeBody(this.pistolBody); this.pistolBody = null; }
    if (this.pistol.parent !== this.pistolHome.parent) {
      this.pistolHome.parent.add(this.pistol);
      this.pistol.position.copy(this.pistolHome.p);
      this.pistol.quaternion.copy(this.pistolHome.q);
    }
  }

  // ---------------------------------------------------------------- Granate werfen
  canThrow(target) {
    const g = this.game;
    if (this.dead || this.grenades <= 0 || this.throwCool > 0 || g.enemies.grenadeCool > 0 || this.torso.busy || this.pendingThrow) return false;
    if (!g.enemies.allowGrenades) return false;
    const d = this.pos.distanceTo(target);
    return d > 7 && d < 24;
  }

  throwGrenade(target) {
    const g = this.game;
    this.grenades--;
    this.throwCool = 16 + Math.random() * 10;
    g.enemies.grenadeCool = 7 + Math.random() * 4;
    this.torso.playOnce('throw', { fadeIn: 0.1, fadeOut: 0.3, rate: 1.15 });
    g.audio.play('grenade_handle', { pos: this.head(), volume: 0.9, maxDist: 30 });
    this.pendingThrow = { t: 0.55, target: target.clone().add(new THREE.Vector3((Math.random() - 0.5) * 3, 0, (Math.random() - 0.5) * 3)) };
  }

  _releaseGrenade() {
    const g = this.game, pt = this.pendingThrow;
    this.pendingThrow = null;
    if (this.dead) return;
    const item = g.weapons.list.find((w) => w.gltf && w.data && w.data.fuse);
    if (!item) return;
    const fwd = new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    const start = this.head().addScaledVector(fwd, 0.45).add(new THREE.Vector3(0, 0.15, 0));
    const d = pt.target.clone().sub(start);
    const horiz = Math.hypot(d.x, d.z);
    const T = THREE.MathUtils.clamp(horiz / 11, 0.7, 1.7);
    const vel = new THREE.Vector3(d.x / T, (d.y + 0.5 * 9.81 * T * T) / T, d.z / T);
    g.grenades.spawn(start, vel, item.data, item.gltf);
    g.audio.play('casing', { pos: start, volume: 0.35, rate: 0.7 });
  }

  rememberRest() {
    this.model.traverse((o) => { if (o.isBone) o.userData.rest = { p: o.position.clone(), q: o.quaternion.clone() }; });
  }

  _floor(p) {
    const h = this.game.physics.ray(_v.set(p.x, p.y + 0.9, p.z), new THREE.Vector3(0, -1, 0), 2.2, { filter: G.WORLD });
    return h ? h.point.y : p.y;
  }

  // ---------------------------------------------------------------- Bewegung
  goTo(p) {
    if (!p || this.dead || !this.agent) return;
    if (this.target && this.goRaw && this.goRaw.distanceToSquared(p) < 0.36) return;   // gleiches Ziel: nicht neu planen
    this.goRaw = (this.goRaw || new THREE.Vector3()).copy(p);
    const c = this.game.nav.closest(p) || p;
    this.target = c;
    this.agent.requestMoveTarget({ x: c.x, y: c.y, z: c.z });
  }
  stop() { if (this.agent) this.agent.resetMoveTarget(); this.target = null; }
  arrived() { return !this.target || this.pos.distanceTo(this.target) < 0.8; }
  toPlayer() { return this.game.player.feet.clone().sub(this.pos).setY(0).normalize(); }
  lookAround() { this.lookYaw = (this.lookYaw || 0) + this.dt * 0.8; }
  voice() { if (Math.random() < 0.5) this.game.audio.play('enemy_hit', { pos: this.head(), volume: 0.35, rate: 0.85, maxDist: 25 }); }
  head() { return this.bones.Head ? this.bones.Head.getWorldPosition(new THREE.Vector3()) : this.pos.clone().add(new THREE.Vector3(0, 1.65, 0)); }

  // ---------------------------------------------------------------- Deckung (verletzt)
  findCover() {
    const g = this.game, p = g.player;
    const eye = p.eye.clone();
    let best = null, bs = -Infinity;
    for (let i = 0; i < 16; i++) {
      const c = g.nav.randomAround(this.pos, 9);
      if (!c) continue;
      const fy = this._floor(c);
      const low = new THREE.Vector3(c.x, fy + 0.95, c.z);
      const high = new THREE.Vector3(c.x, fy + 1.55, c.z);
      if (g.physics.lineOfSight(eye, low)) continue;           // keine Deckung
      const peek = g.physics.lineOfSight(eye, high);           // stehend sieht man raus -> ideal
      const dMe = c.distanceTo(this.pos), dPl = c.distanceTo(p.feet);
      if (dPl < 5) continue;
      const s = (peek ? 3 : 0) - dMe * 0.35 + Math.min(dPl, 18) * 0.08;
      if (s > bs) { bs = s; best = { pos: c, peek, t: 0, phase: 'go' }; }
    }
    if (!best) { this.coverCool = 3; return false; }
    this.cover = best;
    this.speed = this.limp ? 1.5 : 3.4;
    this.goTo(best.pos);
    if (Math.random() < 0.7) this.game.audio.play('enemy_hit', { pos: this.head(), volume: 0.5, rate: 0.75, maxDist: 30 });
    return true;
  }

  coverLogic() {
    const c = this.cover, p = this.game.player;
    c.t += this.dt;
    if (c.phase === 'go') {
      if (this.seesPlayer) this.tryShoot();
      if (this.arrived() || c.t > 8) { c.phase = 'hide'; c.t = 0; this.stop(); }
      return;
    }
    // Deckung noch gut? (Spieler hat sich bewegt)
    const fy = this.floorY;
    const low = new THREE.Vector3(this.pos.x, fy + 0.95, this.pos.z);
    if (this.game.physics.lineOfSight(p.eye, low) && c.phase === 'hide' && c.t > 0.6) { this.cover = null; this.coverCool = 1.5; return; }
    if (c.phase === 'hide') {
      this.crouch = true;
      if (c.t > 1.8 + Math.random() * 0.03 + this.rand * 1.6) { c.phase = 'peek'; c.t = 0; this.reactT = 0.35; }
    } else if (c.phase === 'peek') {
      this.crouch = !c.peek;          // hohe Deckung: seitlich nicht modelliert -> geduckt bleiben und ueber Kante schiessen
      if (this.seesPlayer) { this.lastKnown.copy(p.feet); this.tryShoot(); }
      if (c.t > 2.2 + this.rand) { c.phase = 'hide'; c.t = 0; }
    }
    // laenger nichts gesehen -> wieder suchen
    if (!this.seesPlayer) { this.lostT = (this.lostT || 0) + this.dt; if (this.lostT > 12) { this.cover = null; this.coverCool = 6; this.brain.changeTo('search'); } }
    else this.lostT = 0;
  }

  // ---------------------------------------------------------------- Wahrnehmung
  perceive(dt) {
    const g = this.game, p = g.player;
    this.seesPlayer = false;
    if (p.dead) { this.alert = Math.max(0, this.alert - dt * 0.3); return; }
    const eye = this.head();
    const target = p.chest;
    const to = target.clone().sub(eye);
    const dist = to.length();
    const fwd = new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    const ang = fwd.angleTo(to.clone().setY(0).normalize());
    const now = performance.now() / 1000;
    const lit = g.flashlight.intensity > 0.5;
    let vis = 0.22;
    if (lit) vis += 0.75;
    if (now - p.lastMuzzle < 1.2) vis += 1.2;
    if (g.level.isIndoor(p.feet) && !lit) vis *= 0.7;
    vis *= p.stance === 'prone' ? 0.35 : p.stance === 'crouch' ? 0.65 : 1;
    vis *= 1 + Math.min(1, p.speedH / 5) * 0.4;
    const range = 15 + vis * 45;
    const inCone = ang < (this.mode === 'combat' ? 100 : 62) * Math.PI / 180 || dist < 2.2;
    if (inCone && dist < range && g.physics.lineOfSight(eye, target)) {
      this.seesPlayer = this.alert >= 1 || this.mode === 'combat';
      const rate = vis * 2.4 / (1 + dist / 10);
      this.alert = Math.min(1.5, this.alert + rate * dt);
      if (this.alert >= 1) { this.seesPlayer = true; this.lastKnown.copy(p.feet); }
      else if (this.alert > 0.45 && !this.suspect) this.suspect = p.feet.clone();
    } else {
      const decay = this.mode === 'combat' ? 0.05 : 0.18;
      this.alert = Math.max(this.mode === 'combat' ? 1 : 0, this.alert - decay * dt);
    }
  }

  hear(pos, radius, kind) {
    if (this.dead || !this.active) return;
    const d = this.pos.distanceTo(pos);
    const blocked = !this.game.physics.lineOfSight(this.head(), pos.clone().add(new THREE.Vector3(0, 0.5, 0)));
    const r = radius * (blocked ? 0.5 : 1);
    if (d > r) return;
    if (kind === 'shot' && d < r * 0.6) { this.alert = Math.max(this.alert, 1); this.lastKnown.copy(pos); if (this.mode !== 'combat') this.brain.changeTo('combat'); return; }
    if (this.mode === 'patrol' || this.mode === 'search') { this.suspect = pos.clone(); this.alert = Math.max(this.alert, 0.5); }
  }

  // ---------------------------------------------------------------- Schiessen
  tryShoot() {
    const g = this.game, p = g.player;
    const now = performance.now() / 1000;
    this.reactT -= this.dt;
    if (this.reactT > 0 || now < this.nextShot || this.flinch > 0) return;
    // nur schiessen, wenn Oberkoerper ungefaehr zum Spieler zeigt
    const tp = this.toPlayer();
    if (Math.abs(wrap(Math.atan2(tp.x, tp.z) - this.yaw)) > 0.35) return;
    if (this.mag <= 0) {
      this.torso.playOnce('reload', { fadeIn: 0.1, fadeOut: 0.2 });
      g.audio.play('g17_reload', { pos: this.pos.clone(), volume: 0.6, maxDist: 20 });
      this.mag = 17;
      this.nextShot = now + 1.9;
      return;
    }
    this.mag--;
    this.nextShot = now + 0.32 + Math.random() * 0.45 + (Math.random() < 0.25 ? 0.8 : 0);
    this.torso.playOnce('shoot', { fadeIn: 0.03, fadeOut: 0.15, rate: 1.3 });
    const muzzle = this.pistol ? this.muzzleLocal.clone().applyMatrix4(this.pistol.matrixWorld) : this.head();
    g.fx.muzzleFlashWorld(muzzle);
    g.audio.play('g17_shot', { pos: muzzle.clone(), volume: 1.0, maxDist: 400, reverb: 0.6, ref: 4 });
    const target = p.chest.clone().add(new THREE.Vector3(0, (Math.random() - 0.3) * 0.5, 0));
    const dir = target.clone().sub(muzzle);
    const dist = dir.length();
    dir.normalize();
    const moving = Math.min(1, p.speedH / 4);
    let spreadDeg = 1.5 + dist * 0.06 + moving * 2.6 + (p.stance === 'prone' ? 1.5 : p.stance === 'crouch' ? 0.6 : 0) + 2.4 * (1 - Math.min(1, this.seenT / 2.5)) + (this.game.flashlight.intensity > 0.5 ? 0 : 0.6);
    spreadDeg += this.armHurt * 2.2 + (this.cover && this.cover.phase === 'go' ? 2 : 0);
    spreadDeg = Math.max(0.6, spreadDeg / this.skill);
    const sp = spreadDeg * Math.PI / 180 * Math.sqrt(Math.random());
    const a = Math.random() * Math.PI * 2;
    const ax = new THREE.Vector3().crossVectors(dir, UP).normalize();
    const ay = new THREE.Vector3().crossVectors(ax, dir).normalize();
    dir.addScaledVector(ax, Math.cos(a) * Math.tan(sp)).addScaledVector(ay, Math.sin(a) * Math.tan(sp)).normalize();
    // Kugelbahn (Holz wird durchschlagen)
    const hits = traceBullet(g, muzzle, dir, { range: 150, power: 0.16 });
    let block = Infinity, energy = 1;
    for (const h of hits) { if (!h.exit) { block = h.total; break; } }
    const feet = p.feet;
    const capA = feet.clone().add(new THREE.Vector3(0, 0.3, 0));
    const capB = feet.clone().add(new THREE.Vector3(0, Math.max(0.35, p.eyeH - 0.05), 0));
    const tHit = rayCapsule(muzzle, dir, capA, capB, 0.3, Math.min(150, block));
    // Einschlaege bis zum Spieler bzw. bis die Kugel steckt
    for (const h of hits) {
      if (tHit >= 0 && h.total > tHit) break;
      g.fx.impact(h.point, h.normal, h.info.surface, dir, 0.8 * h.energy);
      const wood = h.info.surface === 'wood' || h.info.surface === 'cardboard' || h.info.surface === 'crate';
      g.audio.play(wood ? 'impact_wood' : h.info.surface === 'metal' ? 'ricochet' : 'impact_concrete', { pos: h.point, volume: 0.8, maxDist: 60 });
      if (h.info.kind !== 'ragdoll') g.fx.bulletHole(h.point, h.normal, h.info.surface, h.info.kind === 'dynamic' ? h.info.obj : null, { panel: h.info.kind === 'panel' });
      if (h.info.kind === 'panel') g.level.panelHole(h.info.panel, h.point, 0.012);
      if (h.exit) {
        g.fx.exitWound(h.exit.point, h.exit.normal, dir, h.info.surface);
        if (h.info.kind !== 'ragdoll') g.fx.bulletHole(h.exit.point, h.exit.normal, h.info.surface, h.info.kind === 'dynamic' ? h.info.obj : null, { panel: h.info.kind === 'panel', exit: true });
        if (h.info.kind === 'panel') g.level.panelHole(h.info.panel, h.exit.point, 0.021, true);
        energy = h.energyAfter;
      }
    }
    if (tHit >= 0) {
      p.damage((17 + Math.random() * 10) * energy, muzzle);
      g.audio.play('impact_flesh', { volume: 0.5 });
    } else {
      const eye = p.eye;
      const toEye = eye.clone().sub(muzzle);
      const along = toEye.dot(dir);
      if (along > 0) {
        const closest = muzzle.clone().addScaledVector(dir, along);
        if (closest.distanceTo(eye) < 2.0) {
          g.audio.play('flyby', { pos: closest, volume: 0.9, delay: false, reverb: 0 });
          p.addShake(0.15);
        }
      }
    }
  }

  // ---------------------------------------------------------------- Schaden
  damage(amount, part, dir, point, weapon, bone = null) {
    if (this.dead) {
      if (this.ragdoll && point) this.ragdoll.impulse(point, dir.clone().multiplyScalar(weapon === 'ak74m' ? 3.5 : 2.5));
      return;
    }
    this.health -= amount;
    this.lastHitPart = part;
    this.alert = Math.max(this.alert, 1);
    this.lastKnown.copy(this.game.player.feet);
    if (this.mode !== 'combat') this.brain.changeTo('combat');
    if (this.health <= 0) { this.die(dir, point, weapon); return; }
    // Trefferzucken je Zone: nur kleine, gedaempfte Federn (die Clips "Hit_Chest/Hit_Head" sahen verdreht aus)
    const d = dir.clone().setY(0);
    if (d.lengthSq() < 1e-6) d.set(0, 0, 1);
    d.normalize();
    const axis = new THREE.Vector3().crossVectors(UP, d).normalize();
    const k = THREE.MathUtils.clamp(amount / 35, 0.6, 1.25);
    const side = bone && bone.startsWith('Right') ? 'R' : 'L';
    if (part === 'head') this.springs.head.kick(axis, 4.5 * k);
    else if (part === 'arm') { this.springs['arm' + side].kick(axis, 5 * k); this.armHurt = Math.min(1, this.armHurt + 0.5); }
    else if (part === 'leg') {
      this.springs['leg' + side].kick(axis, 3 * k);
      this.springs.chest.kick(axis, 1.2 * k);
      this.limp = Math.min(1, this.limp + 0.65);
      this.limpSide = side === 'R' ? 'Right' : 'Left';
    } else this.springs.chest.kick(axis, (part === 'chest' ? 2.6 : 3.2) * k);
    this.flinch = part === 'leg' ? 0.45 : 0.22;
    this.game.audio.play('enemy_hit', { pos: this.head(), volume: 0.8, maxDist: 40 });
    if (weapon === 'grenade') this.flinch = 0.9;
  }

  die(dir, point, weapon, explosion = null) {
    this.dead = true;
    this.mode = 'dead';
    this.game.nav.crowd.removeAgent(this.agent);
    this.agent = null;
    this.capsule.setNextKinematicTranslation({ x: 0, y: -100, z: 0 });
    this.game.audio.play('enemy_death', { pos: this.head(), volume: 0.8, maxDist: 40 });
    const fwd = new THREE.Vector3(Math.sin(this.legYaw), 0, Math.cos(this.legYaw));
    this.model.updateMatrixWorld(true);
    this.ragdoll = new Ragdoll(this.game, this.model, fwd);
    if (explosion) {
      this.ragdoll.impulseAll(explosion);
    } else if (point && dir) {
      // Kugeln stossen kaum (Impuls weniger Ns), die Figur sackt vor allem zusammen
      const k = weapon === 'knife' ? 3 : weapon === 'ak74m' ? 5 : 3.5;
      this.ragdoll.impulse(point, dir.clone().multiplyScalar(k));
      this.ragdoll.impulseAll(dir.clone().setY(0).multiplyScalar(0.35));
    }
    this.fallSoundT = 0.5;
    this.deadT = 0;
    // Pistole faellt aus der Hand
    if (this.pistol && this.pistol.parent) {
      const P = this.game.physics;
      this.pistol.updateMatrixWorld(true);
      this.game.engine.scene.attach(this.pistol);
      const { body } = P.addDynamic(this.pistol, P.R.ColliderDesc.cuboid(0.09, 0.06, 0.016), { mass: 0.7, restitution: 0.2, friction: 0.8, angDamp: 0.4, member: G.DEBRIS, filter: G.WORLD | G.DYNAMIC, ccd: true, surface: 'metal' });
      body.setLinvel({ x: (Math.random() - 0.5) * 1.5, y: 1.2, z: (Math.random() - 0.5) * 1.5 }, true);
      body.setAngvel({ x: (Math.random() - 0.5) * 8, y: (Math.random() - 0.5) * 8, z: (Math.random() - 0.5) * 8 }, true);
      this.pistolBody = body;
    }
    this.game.director?.onKill(this, this.lastHitPart, weapon);
    this.game.loot?.drop(this.pos.clone().add(new THREE.Vector3(0, 0.6, 0)));
  }

  // ---------------------------------------------------------------- Strahltest (Treffer)
  raycast(o, d, maxDist) {
    if (this.dead || !this.active) return null;
    const c = this.pos.clone().set(this.pos.x, this.floorY + 0.9, this.pos.z);
    const oc = c.clone().sub(o);
    const t = oc.dot(d);
    if (t < -1.2 || t > maxDist + 1.2) return null;
    if (oc.lengthSq() - t * t > 1.3 * 1.3) return null;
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

  // ---------------------------------------------------------------- Knochen nachdrehen (nach dem Mischer)
  _rotWorld(bone, axis, angle) {
    if (!bone || Math.abs(angle) < 1e-5) return;
    bone.parent.getWorldQuaternion(_q);
    _v.copy(axis).applyQuaternion(_q.invert());
    _q2.setFromAxisAngle(_v, angle);
    bone.quaternion.premultiply(_q2);
    bone.updateMatrixWorld(true);
  }

  _procedural(dt) {
    const B = this.bones;
    this.model.updateMatrixWorld(true);
    const fwdAim = new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    // 1) Oberkoerper zum Ziel drehen (Beine bleiben in Laufrichtung)
    const twist = THREE.MathUtils.clamp(wrap(this.yaw - this.legYaw), -0.6, 0.6);
    for (const n of ['Spine', 'Spine1', 'Spine2']) this._rotWorld(B[n], UP, twist / 3);
    // 2) nach oben/unten zielen
    const right = new THREE.Vector3().crossVectors(UP, fwdAim).normalize();
    for (const n of ['Spine1', 'Spine2']) this._rotWorld(B[n], right, -this.aimPitch / 2);
    // 3) Humpeln: Oberkoerper kippt beim Auftreten auf das verletzte Bein
    if (this.limp > 0 && this.legs.loopName !== 'idle' && this.legs.loopName !== 'crouch_idle') {
      const ph = this.legs.loopPhase * Math.PI * 2 + (this.limpSide === 'Left' ? 0 : Math.PI);
      const fwdLeg = new THREE.Vector3(Math.sin(this.legYaw), 0, Math.cos(this.legYaw));
      this._rotWorld(B.Spine, fwdLeg, Math.max(0, Math.sin(ph)) * 0.16 * this.limp * (this.limpSide === 'Left' ? 1 : -1));
      this._rotWorld(B.Spine1, new THREE.Vector3().crossVectors(UP, fwdLeg), Math.max(0, Math.sin(ph)) * 0.1 * this.limp);
    }
    // 4) Trefferfedern
    for (const s of Object.values(this.springs)) s.update(dt);
    const S = this.springs;
    if (S.chest.a) { this._rotWorld(B.Spine, S.chest.axis, S.chest.a * 0.35); this._rotWorld(B.Spine1, S.chest.axis, S.chest.a * 0.35); this._rotWorld(B.Spine2, S.chest.axis, S.chest.a * 0.3); }
    if (S.head.a) { this._rotWorld(B.Neck, S.head.axis, S.head.a * 0.45); this._rotWorld(B.Head, S.head.axis, S.head.a * 0.55); this._rotWorld(B.Spine2, S.head.axis, S.head.a * 0.15); }
    if (S.armL.a) { this._rotWorld(B.LeftArm, S.armL.axis, S.armL.a * 0.7); this._rotWorld(B.LeftShoulder, S.armL.axis, S.armL.a * 0.3); }
    if (S.armR.a) { this._rotWorld(B.RightArm, S.armR.axis, S.armR.a * 0.7); this._rotWorld(B.RightShoulder, S.armR.axis, S.armR.a * 0.3); }
    if (S.legL.a) this._rotWorld(B.LeftUpLeg, S.legL.axis, S.legL.a * 0.6);
    if (S.legR.a) this._rotWorld(B.RightUpLeg, S.legR.axis, S.legR.a * 0.6);
  }

  // ---------------------------------------------------------------- pro Bild
  update(dt) {
    this.dt = dt;
    if (!this.active) return;
    if (this.dead) {
      this.deadT += dt;
      if (this.ragdoll) {
        this.fallSoundT -= dt;
        if (this.fallSoundT <= 0 && this.fallSoundT > -1) { this.fallSoundT = -2; this.game.audio.play('bodyfall', { pos: this.pos.clone(), volume: 0.8, maxDist: 30 }); }
        if (!this.pooled && this.deadT > 1.6 && this.ragdoll.bodies.chest) {
          this.pooled = true;
          const c = this.ragdoll.bodies.chest.translation();
          this.game.fx.bloodPool(new THREE.Vector3(c.x, c.y, c.z));
        }
      }
      return;
    }
    this.flinch = Math.max(0, this.flinch - dt);
    this.coverCool = Math.max(0, this.coverCool - dt);
    this.throwCool = Math.max(0, this.throwCool - dt);
    if (this.pendingThrow) { this.pendingThrow.t -= dt; if (this.pendingThrow.t <= 0) this._releaseGrenade(); }
    this.perceive(dt);
    if (this.seesPlayer) this.seenT += dt; else this.seenT = Math.max(0, this.seenT - dt);
    this.brain.update();
    // Agent -> Figur
    const ap = this.agent.position();
    const v = this.agent.velocity();
    let maxSp = this.flinch > 0 ? 0.35 : this.speed || 1.4;
    if (this.limp > 0) maxSp = Math.min(maxSp, 1.65 - this.limp * 0.5);
    if (this.crouch) maxSp = Math.min(maxSp, 1.2);
    this.agent.maxSpeed = maxSp;
    this.pos.set(ap.x, ap.y, ap.z);
    const sp = Math.hypot(v.x, v.z);
    // Boden unter dem Agenten (NavMesh liegt bis 20 cm daneben)
    this.floorY += (this._floor(this.pos) - this.floorY) * Math.min(1, dt * 12);

    // Blick (Oberkoerper) und Beine
    const aiming = this.mode === 'combat' && (this.seesPlayer || (this.cover && this.cover.phase !== 'go'));
    let wantYaw = this.yaw;
    if (aiming) { const tp = this.lastKnown.clone().sub(this.pos).setY(0); if (this.seesPlayer) tp.copy(this.toPlayer()); if (tp.lengthSq() > 1e-4) wantYaw = Math.atan2(tp.x, tp.z); }
    else if (sp > 0.2) wantYaw = Math.atan2(v.x, v.z);
    else if (this.lookYaw !== undefined && (this.mode === 'investigate' || this.mode === 'search')) wantYaw = this.yaw + Math.sin(this.lookYaw) * dt * 0.8;
    this.yaw += wrap(wantYaw - this.yaw) * Math.min(1, dt * 8);
    let legWant = this.legYaw, backward = false;
    if (sp > 0.25) {
      const mv = Math.atan2(v.x, v.z);
      const diff = wrap(mv - this.yaw);
      if (aiming && Math.abs(diff) > 1.9) { legWant = mv + Math.PI; backward = true; }   // rueckwaerts gehen
      else legWant = mv;
      // Beine hoechstens 80 Grad gegen den Oberkoerper verdreht
      const tw = wrap(this.yaw - legWant);
      if (Math.abs(tw) > 1.0) legWant = this.yaw - Math.sign(tw) * 1.0;
    } else if (Math.abs(wrap(this.yaw - this.legYaw)) > 0.45) legWant = this.yaw;    // auf der Stelle nachdrehen
    this.legYaw += wrap(legWant - this.legYaw) * Math.min(1, dt * 6);
    this.root.position.set(this.pos.x, this.floorY, this.pos.z);
    this.root.rotation.y = this.legYaw + this.yawOffset;
    this.capsule.setNextKinematicTranslation({ x: this.pos.x, y: this.floorY, z: this.pos.z });
    // Zielhoehe
    if (aiming) {
      const eye = this.head();
      const tgt = this.seesPlayer ? this.game.player.chest : this.lastKnown.clone().add(new THREE.Vector3(0, 1.2, 0));
      const d = tgt.clone().sub(eye);
      const want = THREE.MathUtils.clamp(Math.atan2(d.y, Math.hypot(d.x, d.z)), -0.7, 0.6);
      this.aimPitch += (want - this.aimPitch) * Math.min(1, dt * 6);
    } else this.aimPitch *= Math.max(0, 1 - dt * 4);

    // Animation: Beine
    if (!this.legs.busy) {
      let name, rate = 1;
      if (this.crouch) { name = sp > 0.2 ? 'crouch_walk' : 'crouch_idle'; rate = THREE.MathUtils.clamp(sp / 1.1, 0.6, 1.4); }
      else if (sp > 2.8 && !this.limp) { name = 'sprint'; rate = THREE.MathUtils.clamp(sp / 4.6, 0.7, 1.3); }
      else if (sp > 1.75 && !this.limp) { name = 'jog'; rate = THREE.MathUtils.clamp(sp / 3.2, 0.7, 1.3); }
      else if (sp > 0.2) { name = 'walk'; rate = THREE.MathUtils.clamp(sp / 1.45, 0.55, 1.5); }
      else name = 'idle';
      if (this.limp > 0 && name !== 'idle' && name !== 'crouch_idle') {
        // ungleichmaessiger Schritt: auf dem verletzten Bein kurz
        const ph = this.legs.loopPhase * Math.PI * 2 + (this.limpSide === 'Left' ? 0 : Math.PI);
        rate *= 1 + 0.55 * this.limp * Math.max(0, Math.sin(ph));
      }
      if (backward) rate = -rate;
      this.legs.setLoop(name, { fade: 0.22, rate, sync: true });
    }
    // Animation: Oberkoerper
    const sprinting = sp > 2.8 && !this.limp && !this.crouch;
    // Patrouille: Pistole locker an der Seite (Oberkoerper wie die Beine); alarmiert/Kampf: Waffe oben im Anschlag
    const relaxed = this.mode === 'patrol' && !aiming;
    this.lowReady = relaxed ? 1 : 0;
    if (!this.torso.busy) {
      let up;
      if (sprinting) up = 'sprint';
      else if (relaxed) up = this.legs.loopName || 'idle';
      else up = 'aim';
      if (!this.torso.has(up)) up = 'idle';
      // gleiche Gangart wie die Beine: gleiche Phase, damit Arme und Beine zusammenpassen
      const same = up === this.legs.loopName;
      this.torso.setLoop(up, { fade: 0.25, rate: same ? Math.abs(this.legs.loops.find((l) => l.target > 0)?.action.timeScale || 1) : 1 });
      if (same) {
        const la = this.legs.loops.find((l) => l.target > 0), ta = this.torso.loops.find((l) => l.target > 0);
        if (la && ta) ta.action.time = la.action.time;
      }
    }
    // Sichtbarkeit und Detailstufe: hinter der Kamera nicht zeichnen, weit weg seltener animieren
    const cam = this.game.engine.camera;
    const dist = cam.position.distanceTo(this.pos);
    _sphere.center.set(this.pos.x, this.floorY + 0.9, this.pos.z);
    const inView = this.game.engine.frustum ? this.game.engine.frustum.intersectsSphere(_sphere) : true;
    this.model.visible = inView || dist < 3;
    const step = !inView ? 1 / 6 : dist > 45 ? 1 / 15 : dist > 25 ? 1 / 30 : 0;
    this.animAcc = (this.animAcc || 0) + dt;
    if (this.animAcc >= step) {
      const a = this.animAcc;
      this.animAcc = 0;
      this.legs.update(a);
      this.torso.update(a);
      if (inView && dist < 35) this._procedural(a);
      else for (const s of Object.values(this.springs)) s.update(a);
    }
    // Licht: drinnen weniger Himmelslicht
    const indoor = this.game.level.isIndoor(this.pos);
    if (indoor !== this.wasIndoor) {
      this.wasIndoor = indoor;
      this.model.traverse((o) => { if (o.isMesh) { o.material.envMapIntensity = indoor ? 0.12 : 1; o.material.needsUpdate = true; } });
    }
  }

  postPhysics() { if (this.ragdoll) this.ragdoll.sync(); }
}
