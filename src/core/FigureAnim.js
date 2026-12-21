import * as THREE from 'three';
import { AnimBlend } from './AnimBlend.js';
import { short } from './groundFit.js';

// Animation einer Figur (andere Spieler und Bots), getrennt vom Netz- und Waffen-Code.
//  - Beine und Oberkoerper sind zwei Schichten (Layered Blend). Gehen/Joggen/Sprinten werden ueber eine gemeinsame Schritt-Phase
//    gemischt: die Phase laeuft mit Geschwindigkeit / Schrittlaenge, dadurch rutschen die Fuesse nicht und der Gangartwechsel ist weich.
//  - Seitwaerts und rueckwaerts gibt es nicht als Clips: Becken und Oberschenkel werden in Laufrichtung gedreht (Orientation Warping),
//    der Oberkoerper dreht dagegen. Rueckwaerts laeuft derselbe Clip mit negativer Phase.
//  - Die Waffe zeigt immer genau in Blickrichtung: Lauf-Richtung wird gemessen und die Wirbelsaeule nachgeregelt (geschlossener Regelkreis),
//    egal was die Clips gerade mit dem Becken machen.
//  - Prozedural dazu: Atmen, Rueckstoss, Treffer-Federn, Lehnen, Sprint mit gesenkter Waffe, Neigung in Kurven, Kriechen.
// (UE: Animation Blueprint mit Blend Space, Layered Blend per Bone, Orientation Warping, Control Rig.)

const UP = new THREE.Vector3(0, 1, 0);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// Schrittlaenge je Zyklus (m) und Phasenversatz (Standphase des linken Fusses), aus den Clips gemessen (tools: SourceArt/_tmp/fig/stride*.mjs).
// Gehen ~1,0 m/s natuerlich, Joggen ~3,4 m/s, Sprinten ~5,2 m/s, Ducken-Gehen ~0,7 m/s.
export const GAIT = {
  walk: { D: 1.3, off: 0.27 },
  jog: { D: 3.15, off: 0.18 },
  sprint: { D: 3.5, off: 0.23 },
  crouch_walk: { D: 1.4, off: 0 },
};

export class HitSpring {
  constructor(k = 190, c = 15) { this.k = k; this.c = c; this.a = 0; this.v = 0; this.axis = new THREE.Vector3(1, 0, 0); }
  kick(axis, vel) { if (this.a || this.v) this.axis.lerp(axis, 0.6).normalize(); else this.axis.copy(axis); this.v += vel; }
  update(dt) {
    const n = Math.max(1, Math.ceil(dt / 0.008)), h = dt / n;
    for (let i = 0; i < n; i++) { this.v += (-this.k * this.a - this.c * this.v) * h; this.a += this.v * h; }
    if (Math.abs(this.a) < 1e-4 && Math.abs(this.v) < 1e-3) { this.a = 0; this.v = 0; }
  }
}

// Arbeitsobjekte (nie pro Bild neu anlegen)
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _pq = new THREE.Quaternion(), _pos = new THREE.Vector3(), _sc = new THREE.Vector3();
const _pNew = new THREE.Quaternion(), _wNew = new THREE.Quaternion(), _inv = new THREE.Quaternion();
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3(), _ax = new THREE.Vector3(), _left = new THREE.Vector3(), _fw = new THREE.Vector3();
const _i1 = new THREE.Vector3(), _i2 = new THREE.Vector3(), _i3 = new THREE.Vector3(), _i4 = new THREE.Vector3(), _i5 = new THREE.Vector3(), _i6 = new THREE.Vector3();
const _dirQ = [new THREE.Quaternion(), new THREE.Quaternion(), new THREE.Quaternion()];

const worldQ = (bone, out) => { bone.matrixWorld.decompose(_pos, out, _sc); return out; };

export class FigureAnim {
  // model: geklonte Figur (Skelett), root/tilt: Gruppen darueber, kit: { fit, layers:{lower,upper} }
  constructor(model, root, tilt, kit, seed = 0) {
    this.model = model; this.root = root; this.tilt = tilt;
    this.kit = kit;
    this.seed = seed;
    this.B = {};
    model.traverse((o) => { if (o.isBone) this.B[short(o.name)] = o; });
    this.legs = new AnimBlend(model, kit.layers.lower);
    this.torso = new AnimBlend(model, kit.layers.upper);
    this.fwdLocal = kit.fit.fwd.clone();
    this.yawOffset = -Math.atan2(this.fwdLocal.x, this.fwdLocal.z);
    this.proneAxis = new THREE.Vector3().crossVectors(UP, this.fwdLocal).normalize();
    this.springs = { chest: new HitSpring(170, 14), head: new HitSpring(230, 16), recoil: new HitSpring(320, 20) };
    this.springList = [this.springs.chest, this.springs.head, this.springs.recoil];
    // Gewichte der Gangarten (weich nachgefuehrt)
    this.gw = { idle: 1, walk: 0, jog: 0, sprint: 0, cidle: 0, cwalk: 0 };
    this.items = [
      { name: 'idle', w: 1, off: 0, free: true }, { name: 'walk', w: 0, off: GAIT.walk.off, free: false },
      { name: 'jog', w: 0, off: GAIT.jog.off, free: false }, { name: 'sprint', w: 0, off: GAIT.sprint.off, free: false },
      { name: 'crouch_idle', w: 0, off: 0, free: true }, { name: 'crouch_walk', w: 0, off: GAIT.crouch_walk.off, free: false },
    ];
    this.itemsUp = this.items.map((i) => ({ ...i }));
    // Knochen, die wir nach dem Mischer veraendern: three.js schreibt unveraenderte Clip-Werte nicht neu -> vor jedem Mischer-Lauf zurueckstellen
    this.modBones = ['Spine', 'Spine1', 'Spine2', 'Neck', 'Head', 'LeftArm', 'LeftForeArm', 'RightArm', 'LeftUpLeg', 'RightUpLeg', 'LeftLeg', 'RightLeg'].map((n) => this.B[n]).filter(Boolean);
    this.snap = this.modBones.map((b) => b.quaternion.clone());
    this.snapOk = false;
    this.reset();
  }

  reset() {
    this.sp = 0; this.moving = false; this.mv = 0; this.back = false;
    this.legYaw = 0; this.turning = false; this.heading = 0; this.phase = 0; this.crawl = 0;
    this.sprintK = 0; this.proneK = 0; this.airK = 0; this.air = false; this.wasAir = false;
    this.roll = 0; this.turnRate = 0; this.prevMv = 0;
    this.ikW = 0; this.warp = 0; this.breath = 0;
    for (const k of Object.keys(this.gw)) this.gw[k] = k === 'idle' ? 1 : 0;
    for (const s of this.springList) { s.a = 0; s.v = 0; }
    this.legs.stopOnce(0); this.torso.stopOnce(0);
  }

  // Grundpose herstellen (Waffen anlegen, Spawn): Stehen mit Zielhaltung
  restPose() {
    this.legs.setMix([{ name: 'idle', w: 1, off: 0, free: true }], 0, 0);
    this.torso.setLoop(this.torso.has('aim') ? 'aim' : 'idle', { fade: 0 });
    this.legs.update(0); this.torso.update(0);
    for (let i = 0; i < this.modBones.length; i++) this.snap[i].copy(this.modBones[i].quaternion);
    this.snapOk = true;
    this.root.updateMatrixWorld(true);
  }

  // ------------------------------------------------------------------ jedes Bild (billig): Bewegung, Phase, Gewichte, Drehung der Beine
  // I: { vx, vz (gegl. Welt-Geschwindigkeit), eyaw (Blickrichtung der Figur), st, fl, armed, air }
  move(dt, I) {
    const sp = Math.hypot(I.vx, I.vz);
    this.sp = sp;
    const prone = I.st === 2, crouch = I.st === 1;
    this.moving = sp > (this.moving ? 0.2 : 0.4);
    if (sp > 0.35) this.mv = Math.atan2(I.vx, I.vz);
    const eyaw = I.eyaw;
    const d = wrap(this.mv - eyaw);
    // vorwaerts / rueckwaerts mit Hysterese (kein Hin- und Herspringen beim reinen Seitwaertsgehen)
    if (prone) this.back = false;
    else if (!this.back && Math.abs(d) > 2.05) this.back = true;
    else if (this.back && Math.abs(d) < 1.15) this.back = false;
    const o = prone ? 0 : this.back ? wrap(d + Math.PI) : d;     // Richtung der Fuesse relativ zum Blick
    this.heading = eyaw + o;
    // Becken: dreht nur teilweise in Laufrichtung, der Rest kommt aus den Oberschenkeln (siehe pose)
    let target = this.legYaw, rate = 8;
    if (this.moving && !prone) { target = eyaw + o * 0.45; rate = 10; this.turning = false; }
    else {
      const err = wrap(eyaw - this.legYaw);
      if (Math.abs(err) > 0.8) this.turning = true; else if (Math.abs(err) < 0.12) this.turning = false;
      if (prone || this.turning) target = eyaw;
      rate = prone ? 8 : 7;
    }
    const diff = wrap(target - this.legYaw);
    this.legYaw = wrap(this.legYaw + clamp(diff * (1 - Math.exp(-rate * dt)), -9 * dt, 9 * dt));
    // Gewichte der Gangarten
    const idle = 1 - sstep(0.12, 0.65, sp), mov = 1 - idle;
    const a = sstep(1.3, 3.0, sp), b = sstep(3.9, 5.3, sp);
    const T = this.gw;
    const k = 1 - Math.exp(-12 * dt);
    const want = crouch || prone
      ? [0, 0, 0, 0, idle, mov]
      : [idle, mov * (1 - a), mov * a * (1 - b), mov * a * b, 0, 0];
    T.idle += (want[0] - T.idle) * k; T.walk += (want[1] - T.walk) * k; T.jog += (want[2] - T.jog) * k;
    T.sprint += (want[3] - T.sprint) * k; T.cidle += (want[4] - T.cidle) * k; T.cwalk += (want[5] - T.cwalk) * k;
    // Phase: Strecke / Zyklus-Laenge
    let D = 0, ws = 0;
    D += T.walk * GAIT.walk.D; D += T.jog * GAIT.jog.D; D += T.sprint * GAIT.sprint.D; D += T.cwalk * GAIT.crouch_walk.D;
    ws = T.walk + T.jog + T.sprint + T.cwalk;
    if (ws > 0.02 && !prone) {
      this.phase += (sp / (D / ws)) * dt * (this.back ? -1 : 1);
      this.phase -= Math.floor(this.phase);
    }
    if (prone) this.crawl += sp * dt / 0.8;
    // Sprint mit gesenkter Waffe
    const spr = !crouch && !prone && !this.back && Math.abs(d) < 1.0 && ((I.fl & 2) ? sp > 2.5 : sp > 4.6);
    this.sprintK += ((spr ? 1 : 0) - this.sprintK) * (1 - Math.exp(-8 * dt));
    this.proneK += ((prone ? 1 : 0) - this.proneK) * (1 - Math.exp(-5 * dt));
    // Neigung in Kurven (nach innen lehnen), aus der Drehung der Laufrichtung
    if (sp > 1.5 && dt > 0) {
      const tr = clamp(wrap(this.mv - this.prevMv) / dt, -6, 6);
      this.turnRate += (tr - this.turnRate) * (1 - Math.exp(-6 * dt));
    } else this.turnRate *= Math.exp(-4 * dt);
    this.prevMv = this.mv;
    const rollT = prone ? 0 : clamp(-this.turnRate * sp * 0.012, -0.11, 0.11);
    this.roll += (rollT - this.roll) * (1 - Math.exp(-8 * dt));
    // Luft
    this.air = !!I.air;
    this.airK += ((this.air ? 1 : 0) - this.airK) * (1 - Math.exp(-14 * dt));
    // Wurzel und Kippen (liegen / Kurve)
    this.root.rotation.y = this.legYaw + this.yawOffset;
    _q.setFromAxisAngle(this.proneAxis, this.proneK * 1.5);
    if (Math.abs(this.roll) > 1e-3) { _q2.setFromAxisAngle(this.fwdLocal, this.roll); _q.multiply(_q2); }
    this.tilt.quaternion.copy(_q);
    this.tilt.position.y = this.proneK * 0.13;
    this.tilt.position.z = 0;
    // ruhiger Takt fuers Atmen
    this.breath += dt;
  }

  // Schrittlaenge fuer Fussgeraeusche (m je Schritt)
  get stepLength() {
    const T = this.gw;
    const ws = T.walk + T.jog + T.sprint + T.cwalk;
    if (ws < 0.02) return 0.7;
    return (T.walk * GAIT.walk.D + T.jog * GAIT.jog.D + T.sprint * GAIT.sprint.D + T.cwalk * GAIT.crouch_walk.D) / ws / 2;
  }

  // ------------------------------------------------------------------ Pose (teuer, in der Ferne seltener)
  // I: wie move() plus pitch, lean, armed, long (zwei Haende), barrel(out) -> Lauf-Richtung der Waffe, fore (Handschutz-Punkt, Welt) oder null
  pose(dt, I, getFore) {
    const B = this.B, legs = this.legs, torso = this.torso, T = this.gw;
    // Beine
    const air = this.airK > 0.5 && legs.has('jump_loop');
    if (air) legs.setLoop('jump_loop', { fade: 0.12 });
    else {
      if (this.wasAir && legs.has('jump_land')) legs.playOnce('jump_land', { fadeIn: 0.04, fadeOut: 0.2, rate: 2.2, end: 0.5 });
      const it = this.items;
      it[0].w = T.idle; it[1].w = T.walk; it[2].w = T.jog; it[3].w = T.sprint; it[4].w = T.cidle; it[5].w = T.cwalk;
      legs.setMix(it, this.phase, 0.18);
    }
    this.wasAir = air;
    // Oberkoerper: bewaffnet = feste Zielhaltung, sonst Arme schwingen im Gleichschritt mit den Beinen
    if (I.armed) torso.setLoop(torso.has('aim') ? 'aim' : 'idle', { fade: 0.2 });
    else {
      const it = this.itemsUp;
      it[0].w = T.idle; it[1].w = T.walk; it[2].w = T.jog; it[3].w = T.sprint; it[4].w = T.cidle; it[5].w = T.cwalk;
      torso.setMix(it, this.phase, 0.18);
    }
    if (this.snapOk) for (let i = 0; i < this.modBones.length; i++) this.modBones[i].quaternion.copy(this.snap[i]);
    legs.update(dt); torso.update(dt);
    for (let i = 0; i < this.modBones.length; i++) this.snap[i].copy(this.modBones[i].quaternion);
    this.snapOk = true;
    for (const s of this.springList) s.update(dt);
    this.root.updateMatrixWorld(true);

    const eyaw = I.eyaw;
    _fw.set(Math.sin(eyaw), 0, Math.cos(eyaw));
    _left.crossVectors(UP, _fw);   // "links" der Blickrichtung (Drehung um diese Achse mit + = nach unten kippen)

    // --- Beine: Oberschenkel in Laufrichtung drehen (Fuesse laufen genau in Bewegungsrichtung, ohne Rutschen)
    const moveW = 1 - T.idle - T.cidle;
    let warp = 0;
    if (!air && this.proneK < 0.5 && moveW > 0.05) warp = clamp(wrap(this.heading - this.legYaw), -1.25, 1.25) * clamp(moveW * 1.5, 0, 1);
    this.warp += (warp - this.warp) * Math.min(1, dt * 18);
    if (Math.abs(this.warp) > 0.01) { this._yaw(B.LeftUpLeg, this.warp); this._yaw(B.RightUpLeg, this.warp); }
    // Kriechen: Beine abwechselnd anwinkeln
    if (this.proneK > 0.3 && this.sp > 0.08) {
      const s = Math.sin(this.crawl * Math.PI * 2), k = this.proneK * Math.min(1, this.sp / 0.4);
      _ax.copy(_left);
      this._worldRot(B.LeftUpLeg, _ax, s * 0.5 * k); this._worldRot(B.RightUpLeg, _ax, -s * 0.5 * k);
      B.LeftUpLeg.updateMatrixWorld(true); B.RightUpLeg.updateMatrixWorld(true);
      this._worldRot(B.LeftLeg, _ax, -Math.max(0, s) * 0.8 * k); this._worldRot(B.RightLeg, _ax, -Math.max(0, -s) * 0.8 * k);
    }

    // --- Oberkoerper: Blickrichtung und Neigung per Regelkreis
    let E = 0, P = 0;
    const dir = _a;
    let haveDir = false;
    if (I.armed && I.barrel) haveDir = I.barrel(dir);
    if (!haveDir && B.LeftArm && B.RightArm) {
      B.LeftArm.getWorldPosition(_b); B.RightArm.getWorldPosition(_c);
      _d.subVectors(_b, _c);                       // rechts -> links
      dir.set(-_d.z, 0, _d.x);                     // Blickrichtung der Brust
      if (dir.lengthSq() > 1e-8) haveDir = true;
    }
    if (haveDir && this.proneK < 0.5) {
      E = clamp(wrap(eyaw - Math.atan2(dir.x, dir.z)), -1.3, 1.3);
      if (I.armed) {
        const el = Math.asin(clamp(dir.y / (dir.length() || 1), -1, 1));
        P = clamp(I.pitch, -1.0, 1.0) - el;
      } else P = 0;
    }
    // nicht-bewaffnet: nur leichtes Mitneigen mit dem Blick
    let alpha = I.armed ? clamp(-P, -0.9, 0.9) : -clamp(I.pitch, -0.9, 0.8) * 0.5;
    // Atmen
    const br = this.sp < 0.3 ? Math.sin(this.breath * 1.7 + this.seed) * 0.012 : 0;
    // Sprint: nach vorn beugen
    const lean = I.lean || 0;
    const ch = this.springs.chest, rc = this.springs.recoil;
    const sprintLean = this.sprintK * 0.14;
    const wts = [0.3, 0.35, 0.35];
    const spine = [B.Spine, B.Spine1, B.Spine2];
    for (let i = 0; i < 3; i++) {
      const D = _dirQ[i];
      D.setFromAxisAngle(UP, E * wts[i]);
      _q.setFromAxisAngle(_left, (alpha + sprintLean + (i === 2 ? br : 0)) * wts[i] - (i > 0 ? rc.a * 0.4 : 0)); D.multiply(_q);
      if (lean) { _q.setFromAxisAngle(_fw, lean * 0.17); D.multiply(_q); }
      if (ch.a && i < 2) { _q.setFromAxisAngle(ch.axis, ch.a * 0.35); D.multiply(_q); }
    }
    this._chain(spine, _dirQ, null);
    const hs = this.springs.head;
    if ((hs.a || this.proneK > 0.1) && B.Neck && B.Head && this._spNew) {
      _dirQ[0].setFromAxisAngle(hs.axis, hs.a * 0.45); _dirQ[1].setFromAxisAngle(hs.axis, hs.a * 0.55);
      if (this.proneK > 0.1) { _q.setFromAxisAngle(_left, -0.5 * this.proneK); _dirQ[0].multiply(_q); _dirQ[1].multiply(_q); }   // liegend: Kopf hebt sich nach vorn
      // Elternteil des Halses ist Spine2: dessen neue Welt-Drehung von dort
      this._chain([B.Neck, B.Head], _dirQ, this._spNew);
    }
    this.model.updateMatrixWorld(true);

    // --- liegend: Arme mit der Waffe nach vorn heben (Koerper liegt waagerecht, die Zielhaltung zeigt sonst in den Boden)
    if (this.proneK > 0.3 && I.armed && I.barrel && B.RightArm && B.LeftArm && I.barrel(_a)) {
      const pt = clamp(I.pitch, -1.0, 1.0), cp = Math.cos(pt);
      _b.set(Math.sin(eyaw) * cp, Math.sin(pt), Math.cos(eyaw) * cp);
      const ang = _a.angleTo(_b);
      _c.crossVectors(_a, _b);
      if (ang > 0.01 && _c.lengthSq() > 1e-10) {
        _c.normalize();
        this._worldRot(B.RightArm, _c, ang * this.proneK); this._worldRot(B.LeftArm, _c, ang * this.proneK);
        B.RightArm.updateMatrixWorld(true); B.LeftArm.updateMatrixWorld(true);
      }
    }
    // --- Arme: bei Sprint Waffe senken (rechter Arm; der linke folgt dem Handschutz per IK)
    if (this.sprintK > 0.02 && I.armed) {
      const ang = this.sprintK * 0.55;
      this._worldRot(B.RightArm, _left, ang); this._worldRot(B.LeftArm, _left, ang * 0.8);
      B.RightArm.updateMatrixWorld(true); B.LeftArm.updateMatrixWorld(true);
    }
    // --- linke Hand an den Handschutz (nicht waehrend Nachladen/Wurf)
    const busy = torso.busy && torso.onceName !== 'shoot';
    const ikT = I.armed && I.long && !busy && getFore ? 1 : 0;
    this.ikW += (ikT - this.ikW) * Math.min(1, dt * 8);
    if (this.ikW > 0.02 && getFore && getFore(_a)) {
      if (this.ikW < 0.98) { B.LeftHand.getWorldPosition(_b); _a.lerp(_b, 1 - this.ikW); }
      this._leftHandIK(_a);
    }
  }

  // Drehung eines Knochens um eine Welt-Achse (Eltern-Matrix muss aktuell sein, Kinder werden NICHT aktualisiert)
  _worldRot(bone, axis, angle) {
    if (!bone || Math.abs(angle) < 1e-5) return;
    worldQ(bone.parent, _pq);
    _q2.setFromAxisAngle(axis, angle);
    // lokal: q' = inv(pq) * R * pq * q
    _inv.copy(_pq).invert();
    bone.quaternion.premultiply(_pq).premultiply(_q2).premultiply(_inv);
  }
  _yaw(bone, angle) { this._worldRot(bone, UP, angle); }

  // Kette von Knochen mit Welt-Drehungen: deltas[i] wird zusaetzlich zur Drehung der schon veraenderten Eltern auf Knochen i gelegt
  // (die Wirkung summiert sich also die Kette hinauf). Ohne Matrix-Update dazwischen.
  // startNew: neue Welt-Drehung des Elternteils (sonst aus der Matrix des ersten Elternteils, der unveraendert ist).
  _chain(bones, deltas, startNew) {
    if (!bones[0]) return;
    if (startNew) _pNew.copy(startNew); else worldQ(bones[0].parent, _pNew);
    for (let i = 0; i < bones.length; i++) {
      const b = bones[i];
      if (!b) continue;
      _wNew.copy(_pNew).multiply(b.quaternion).premultiply(deltas[i]);
      _inv.copy(_pNew).invert();
      b.quaternion.copy(_inv).multiply(_wNew);
      _pNew.copy(_wNew);
      if (b === this.B.Spine2) { if (!this._spNew) this._spNew = new THREE.Quaternion(); this._spNew.copy(_wNew); }
    }
  }

  // Zwei-Knochen-IK: linke Hand an den Zielpunkt (Ellbogen bleibt natuerlich unten/aussen)
  _leftHandIK(target) {
    const B = this.B;
    const sh = B.LeftArm, el = B.LeftForeArm, ha = B.LeftHand;
    if (!sh || !el || !ha) return;
    sh.getWorldPosition(_i1); el.getWorldPosition(_i2); ha.getWorldPosition(_i3);
    const l1 = _i1.distanceTo(_i2), l2 = _i2.distanceTo(_i3);
    const dd = clamp(_i1.distanceTo(target), Math.abs(l1 - l2) + 0.01, l1 + l2 - 0.005);
    const want = Math.acos(clamp((l1 * l1 + l2 * l2 - dd * dd) / (2 * l1 * l2), -1, 1));
    _i4.subVectors(_i1, _i2); _i5.subVectors(_i3, _i2);
    const cur = _i4.angleTo(_i5);
    _i6.crossVectors(_i4, _i5);
    if (_i6.lengthSq() < 1e-8) _i6.set(0, 1, 0);
    this._rotWorldU(el, _i6.normalize(), want - cur);
    ha.getWorldPosition(_i3);
    _i4.subVectors(_i3, _i1); _i5.subVectors(target, _i1);
    _i6.crossVectors(_i4, _i5);
    if (_i6.lengthSq() > 1e-10) this._rotWorldU(sh, _i6.normalize(), _i4.angleTo(_i5));
  }
  _rotWorldU(bone, axis, angle) {
    if (Math.abs(angle) < 1e-5) return;
    this._worldRot(bone, axis, angle);
    bone.updateMatrixWorld(true);
  }
}
