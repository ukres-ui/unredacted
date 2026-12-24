import * as THREE from 'three';

// Haende richtig greifen lassen (Arm-Rig des Messers). Zwei Teile:
//   Hand      : legt die Finger um einen Gegenstand (Zylinder oder Kugel) und stellt den ganzen Arm per IK an eine Zielstelle.
//   ThrowArms : Ablauf beim Werfen: halten, linke Hand zieht den Splint, ausholen, werfen, nachgreifen.
// Hand-Koordinaten: Ursprung = Grundgelenk Mittelfinger, X = zum Handgelenk, Y = kleiner Finger -> Zeigefinger (Griffachse),
// Z = rechts: aus der Handflaeche heraus, links: umgekehrt (side = -1). Laengen in Rig-Einheiten (cm).
// (UE: Hand IK Retargeting + FABRIK fuer die Finger.)

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const Q = () => new THREE.Quaternion();
const FINGER_R = 0.85, PALM = 1.15;
const NAMES = ['point', 'middle', 'ring', 'pink'];

export class Hand {
  constructor(vm, side = 1) {
    this.vm = vm; this.side = side;
    const S = side > 0 ? 'R' : 'L', f = (n) => vm.findBone((b) => new RegExp('^' + S + '_' + n, 'i').test(b));
    this.arm = f('arm'); this.elbow = f('elbow'); this.wrist = f('wrist'); this.palm = f('palm');
    this.fingers = NAMES.map((n) => this._chain(f(n + '1')));
    this.thumb = this._chain(f('thumb1'));
    this.ok = !!(this.arm && this.elbow && this.wrist && this.thumb.length > 2 && this.fingers.every((c) => c.length > 3));
    if (!this.ok) return;
    this.chain = [this.palm, ...this.fingers.flatMap((c) => c.slice(0, 3)), ...this.thumb.slice(0, 3)].filter(Boolean);
    this._rig();
    const k = this.pos(this.fingers[1][0]), w = this.pos(this.wrist);
    const G = this.pos(this.fingers[0][0]).sub(this.pos(this.fingers[3][0])).normalize();
    const Fw = k.clone().sub(w); Fw.addScaledVector(G, -Fw.dot(G)).normalize();
    const X = Fw.clone().negate();
    const H = new THREE.Matrix4().makeBasis(X, G, new THREE.Vector3().crossVectors(X, G)).setPosition(k);
    this.inWrist = this.mat(this.wrist).invert().multiply(H);       // Hand-Rahmen fest am Handgelenk
    this.center = V(1.6, -0.8, side * 3);
  }
  _chain(b) { const l = []; while (b && b.isBone) { l.push(b); b = b.children.find((c) => c.isBone); } return l; }
  _rig() { const r = this.vm.root; r.updateMatrixWorld(true); this.inv = r.matrixWorld.clone().invert(); this.rq = r.getWorldQuaternion(Q()); }
  pos(b) { return b.getWorldPosition(V()).applyMatrix4(this.inv); }
  mat(b) { return new THREE.Matrix4().multiplyMatrices(this.inv, b.matrixWorld); }
  // Drehung q (im Rig) auf einen Knochen geben
  turn(b, q) {
    const pq = b.parent.getWorldQuaternion(Q()), qw = this.rq.clone().multiply(q).multiply(this.rq.clone().invert());
    b.quaternion.premultiply(pq.clone().invert().multiply(qw).multiply(pq));
    b.updateMatrixWorld(true);
  }
  aim(b, child, target) {
    const p = this.pos(b), a = this.pos(child).sub(p).normalize(), t = target.clone().sub(p).normalize();
    this.turn(b, Q().setFromUnitVectors(a, t));
  }

  // Finger um einen Gegenstand legen: r = Radius (cm), ball = Kugel, along = Lage auf der Griffachse, back = wie tief in der Hand. Liefert die Fingerhaltung.
  wrap({ r = 3, ball = false, along = -0.8, back = 1.6, loose = 0 } = {}) {
    const keep = this.chain.map((b) => b.quaternion.clone());
    this._rig();
    const H = this.mat(this.wrist).multiply(this.inWrist), Hi = H.clone().invert(), s = this.side;
    const C = V(back, along, s * (r + PALM));
    const run = (chain, dir, yTo) => {
      const p0 = this.pos(chain[0]).applyMatrix4(Hi), len = [0, 1, 2].map((i) => this.pos(chain[i]).distanceTo(this.pos(chain[i + 1] || chain[i])) || 2.6);
      let p = p0, a = Math.atan2(s * (p.z - C.z), -(p.x - C.x));
      const pts = [];
      for (let i = 0; i < 3; i++) {
        const y = yTo === null ? p0.y : p0.y + (yTo - p0.y) * (i + 1) / 3, h = y - C.y;
        const rr = Math.max(1.35, (ball ? Math.sqrt(Math.max(0, r * r - h * h)) : r) + FINGER_R + loose);
        let best = null;
        for (let n = 1; n <= 60; n++) {
          const an = a + dir * n * 0.05, q = V(C.x - Math.cos(an) * rr, y, C.z + s * Math.sin(an) * rr), e = Math.abs(q.distanceTo(p) - len[i]);
          if (!best || e < best.e - 1e-4) best = { e, q, an };
        }
        pts.push(best.q); p = best.q; a = best.an;
      }
      for (let i = 0; i < 3; i++) if (chain[i + 1]) this.aim(chain[i], chain[i + 1], pts[i].clone().applyMatrix4(H));
    };
    for (const c of this.fingers) run(c, 1, null);
    run(this.thumb, -1, ball ? Math.max(1, along + 1.6) : 2.6);
    const pose = this.chain.map((b) => b.quaternion.clone());
    this.chain.forEach((b, i) => { b.quaternion.copy(keep[i]); });
    this.wrist.updateMatrixWorld(true);
    pose.center = C;
    return pose;
  }
  // Fingerhaltung anwenden (a, gemischt mit b), w = wie stark gegenueber der Animation
  setFingers(a, b = null, mix = 0, w = 1) {
    this.chain.forEach((bone, i) => {
      const q = b && mix > 0 ? _q.copy(a[i]).slerp(b[i], mix) : a[i];
      if (w >= 1) bone.quaternion.copy(q); else bone.quaternion.slerp(q, w);
    });
  }
  // Gegenstand (Meter) in die Hand haengen. axes = [X, Y, Z] des Modells in Hand-Achsen, at = Griffpunkt im Modell (Meter)
  attach(obj, center, quat, at = V()) {
    const u = 1 / this.vm.k;
    const M = this.inWrist.clone().multiply(new THREE.Matrix4().compose(center, quat, V(u, u, u))).multiply(new THREE.Matrix4().makeTranslation(-at.x, -at.y, -at.z));
    this.wrist.add(obj);
    M.decompose(obj.position, obj.quaternion, obj.scale);
    obj.updateMatrixWorld(true);
  }

  // Arm so stellen, dass der Griffpunkt bei pos (Kamera-Meter) liegt und die Hand die Drehung q hat (Kamera). w = Staerke gegenueber der Animation.
  reach(pos, q, center, w = 1, pole = null) {
    if (w <= 0.002) return;
    const vm = this.vm, u = 1 / vm.k;
    this._rig();
    const wm = this.mat(this.wrist), wp0 = V(), wq0 = Q(), ws = V(); wm.decompose(wp0, wq0, ws);
    const hq = vm.camQ0.clone().multiply(q), grip = pos.clone().multiplyScalar(u).applyQuaternion(vm.camQ0).add(vm.camPos0);
    const H = new THREE.Matrix4().compose(grip, hq, V(1, 1, 1)).multiply(new THREE.Matrix4().makeTranslation(-center.x, -center.y, -center.z));
    const T = H.multiply(this.inWrist.clone().invert()), tp = V(), tq = Q(); T.decompose(tp, tq, V());
    if (w < 1) { tp.lerpVectors(wp0, tp, w); tq.copy(wq0.clone().slerp(tq, w)); }
    // zwei Glieder: Ellbogen in der Ebene Schulter-Ziel-Richtung "pole"
    const S = this.pos(this.arm), E = this.pos(this.elbow), a = S.distanceTo(E), b = E.distanceTo(wp0);
    const d = tp.clone().sub(S); let L = d.length(); d.normalize();
    L = Math.max(Math.abs(a - b) + 1, Math.min(a + b - 0.3, L));
    const pl = (pole || V(this.side * 0.75, -0.75, 0.1)).clone().applyQuaternion(vm.camQ0); pl.addScaledVector(d, -pl.dot(d)).normalize();
    if (w < 1) { const cur = E.clone().sub(S); cur.addScaledVector(d, -cur.dot(d)).normalize(); pl.lerpVectors(cur, pl, w).normalize(); }
    const c = (a * a + L * L - b * b) / (2 * a * L), h = Math.sqrt(Math.max(0, 1 - c * c));
    this.aim(this.arm, this.elbow, S.clone().addScaledVector(d, a * c).addScaledVector(pl, a * h));
    this.aim(this.elbow, this.wrist, tp);
    // Unterarm dreht mit, sonst verdreht sich der Aermel nur am Handgelenk
    const ax = this.pos(this.wrist).sub(this.pos(this.elbow)).normalize(), nq = Q(); this.mat(this.wrist).decompose(V(), nq, V());
    const rel = tq.clone().multiply(nq.invert()), pr = V(rel.x, rel.y, rel.z).dot(ax);
    let tw = 2 * Math.atan2(pr, rel.w); if (tw > Math.PI) tw -= 2 * Math.PI; if (tw < -Math.PI) tw += 2 * Math.PI;
    this.turn(this.elbow, Q().setFromAxisAngle(ax, tw * 0.6));
    this.mat(this.wrist).decompose(V(), nq, V());
    this.turn(this.wrist, tq.multiply(nq.invert()));
  }
}
const _q = Q();

// Handdrehung aus Griffachse (G, zeigt zum Daumen) und Fingerrichtung (F), beides in Kamera-Achsen (x rechts, y oben, z zum Spieler)
export function handQuat(G, F) {
  const y = V(...G).normalize(), x = V(...F).negate(); x.addScaledVector(y, -x.dot(y)).normalize();
  return Q().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, V().crossVectors(x, y)));
}
const P = (p, G, F) => ({ p: V(...p), q: handQuat(G, F) });
const R = {
  low: P([0.15, -0.36, -0.30], [-0.1, 0.9, 0.35], [-0.2, 0.3, -0.9]),
  ready: P([0.125, -0.118, -0.36], [-0.28, 0.95, 0.05], [-0.55, 0.1, -0.85]),
  pin: P([0.06, -0.10, -0.33], [-0.2, 0.96, 0.12], [-0.6, 0.12, -0.8]),
  cock: P([0.215, 0.035, -0.25], [-0.45, 0.72, 0.5], [0.0, 0.72, -0.6]),
  cockU: P([0.17, -0.165, -0.29], [-0.2, 0.75, 0.6], [-0.1, -0.35, -0.9]),
  out: P([0.03, 0.01, -0.56], [-0.75, 0.6, -0.1], [-0.15, 0.1, -0.95]),
  outU: P([0.08, -0.14, -0.55], [-0.3, 0.8, 0.3], [-0.1, 0.25, -0.95]),
  follow: P([-0.08, -0.26, -0.46], [-0.85, 0.3, -0.3], [-0.3, -0.6, -0.75]),
};
// taktische Gegenstaende: Haltung und Ablegen
const CARRY_G = [-1, 0.12, -0.18], CARRY_F = [-0.12, 0.12, -1];
Object.assign(R, {
  carry: P([0.06, -0.09, -0.36], CARRY_G, CARRY_F), carryDown: P([0.04, -0.27, -0.46], CARRY_G, [-0.1, -0.25, -1]),
  palm: P([0.07, -0.135, -0.37], [0.75, 0.62, 0.2], [-0.35, 0.15, -0.9]), palmDown: P([0.05, -0.27, -0.47], [0.8, 0.5, 0.2], [-0.3, -0.2, -0.9]),
  shield: P([0.09, -0.13, -0.40], [-0.12, 1, 0], [-0.25, 0, -1]), shieldDown: P([0.05, -0.27, -0.48], [-0.05, 1, -0.1], [-0.1, -0.1, -1]),
  shot: P([0.10, -0.075, -0.33], [-0.35, 0.93, 0.1], [-0.7, 0.1, -0.7]), shotUp: P([0.13, 0.0, -0.30], [-0.25, 0.95, 0.2], [-0.6, 0.2, -0.75]), shotIn: P([0.09, -0.27, -0.27], [-0.2, 0.95, -0.25], [-0.7, -0.2, -0.65]),
  stick: P([0.045, -0.09, -0.32], [-0.75, 0.65, 0.05], [-0.45, 0.1, -0.85]), shakeA: P([0.09, -0.06, -0.33], [-0.5, 0.85, 0.1], [-0.5, 0.1, -0.85]), shakeB: P([0.03, -0.10, -0.33], [-0.95, 0.3, 0.1], [-0.4, 0.1, -0.9]),
});
const Lh = {
  crack: P([-0.055, -0.075, -0.315], [0.75, 0.65, 0.1], [0.45, 0.1, -0.85]),
  ring: P([0.035, -0.035, -0.325], [0.25, 0.75, 0.55], [0.85, -0.1, -0.45]),
  pull: P([-0.13, -0.05, -0.29], [0.1, 0.8, 0.5], [0.8, 0.0, -0.55]),
};
export const PIN_T = 0.24;            // Zeit, bis der Splint gezogen ist (vorher wird noch nicht geworfen)

export class ThrowArms {
  constructor(vm) {
    this.vm = vm;
    this.right = new Hand(vm, 1); this.left = new Hand(vm, -1);
    this.ok = this.right.ok && this.left.ok;
    if (!this.ok) return;
    this.open = this.right.wrap({ r: 5.2, loose: 0.8 });
    this.hook = this.left.wrap({ r: 0.7, back: -0.6, along: 1.5 });
    this.grip = this.right.wrap({ r: 3.1 });
    this.p = R.low.p.clone(); this.q = R.low.q.clone(); this.lp = Lh.pull.p.clone(); this.lq = Lh.pull.q.clone();
    this.lw = 0; this.op = 0; this.t = 0;
  }
  // neuer Gegenstand in der Hand
  hold(obj, spec) {
    this.grip = this.right.wrap(spec);
    this.right.attach(obj, this.grip.center, spec.quat || Q(), spec.at || V());
  }
  // Taktisch: feste Haltung ansteuern (Name aus R), left = linke Hand hilft (Name aus Lh)
  use(dt, name, rate, left, gone) { this._go(dt, R[name] || R.ready, rate, left ? 1 : 0, Lh[left] || Lh.pull, 18, gone); }
  drawn() { if (this.ok) { this.p.copy(R.low.p); this.q.copy(R.low.q); this.lw = 0; this.op = 0; } }
  // st: Zustand des Gegenstands (ready | armed | throwing), t = Zeit im Zustand, under = rollen, pin = hat einen Splint
  update(dt, st, t, under, pin, gone) {
    if (!this.ok) return;
    let goal = R.ready, rate = 11, lg = 0, l = Lh.pull, lr = 16;
    if (st === 'armed') {
      if (pin && t < PIN_T) { goal = R.pin; rate = 20; lg = 1; l = t < PIN_T * 0.62 ? Lh.ring : Lh.pull; lr = 26; }
      else { goal = under ? R.cockU : R.cock; rate = 13; lg = t < PIN_T + 0.12 && pin ? 1 : 0; }
    } else if (st === 'throwing') {
      if (t < 0.13) { goal = under ? R.outU : R.out; rate = 26; } else { goal = t < 0.32 ? R.follow : R.low; rate = 12; }
    } else if (st === 'empty') goal = R.low;
    this._go(dt, goal, rate, lg, l, lr, gone);
  }
  _go(dt, goal, rate, lg, l, lr, gone) {
    if (!this.ok) return;
    this.t += dt;
    const k = 1 - Math.exp(-rate * dt);
    this.p.lerp(goal.p, k); this.q.slerp(goal.q, k);
    if (lg && this.lw < 0.05) { this.lp.copy(Lh.pull.p); this.lq.copy(Lh.pull.q); }
    const kl = 1 - Math.exp(-lr * dt); this.lp.lerp(l.p, kl); this.lq.slerp(l.q, kl);
    this.lw += (lg - this.lw) * (1 - Math.exp(-(lg ? 22 : 9) * dt));
    this.op += ((gone ? 1 : 0) - this.op) * (1 - Math.exp(-(gone ? 30 : 14) * dt));
    // ruhiges Atmen
    _b.copy(this.p); _b.y += Math.sin(this.t * 1.7) * 0.0022; _b.x += Math.sin(this.t * 0.9 + 1) * 0.0015;
    this.right.reach(_b, this.q, this.grip.center);
    this.right.setFingers(this.grip, this.open, this.op);
    if (this.lw > 0.01) { this.left.reach(this.lp, this.lq, this.hook.center, this.lw); this.left.setFingers(this.hook, null, 0, this.lw); }
  }
}
const _b = V();

// Wie jeder Gegenstand in der Hand liegt: Radius in cm (wo die Finger anliegen), Drehung Modell -> Hand, Griffpunkt im Modell (Meter)
const basis = (x, y) => { const X = V(...x), Y = V(...y); return Q().setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, V().crossVectors(X, Y))); };
const UP = Q();                                    // Dose steht senkrecht, Buegel (+X) liegt zum Daumen
export const GRIPS = {
  smoke: { r: 3.1, along: 0.2, quat: UP, at: V(0, 0.004, 0), pin: true },
  flash: { r: 2.75, along: 0.2, quat: UP, at: V(0, 0.004, 0), pin: true },
  stun: { r: 3.1, along: 0.2, quat: UP, at: V(0, 0.004, 0), pin: true },
  paint: { r: 3.6, ball: true, along: 0.8, quat: UP },
  decoy: { r: 2.4, along: 0.4, back: 1.2, quat: basis([0, 1, 0], [0, 0, 1]) },
  tknife: { r: 0.9, along: -1.2, back: 0.6, quat: UP, at: V(0, -0.04, 0) },
  adrenaline: { r: 1.4, along: -1, back: 0.8, quat: UP },
  glow: { r: 1.2, along: -1, back: 0.6, quat: UP },
  medbag: { r: 1.0, along: -1.2, back: 0.4, quat: basis([0, 1, 0], [0, 0, -1]), at: V(0, 0.066, 0) },
  ammo: { r: 1.0, along: -1.2, back: 0.4, quat: basis([0, 1, 0], [0, 0, -1]), at: V(0, 0.066, 0) },
  sensor: { r: 4.4, along: -0.6, back: 0.2, loose: 0.6, quat: basis([0, 1, 0], [0, 0, 1]), at: V(0, 0.026, 0) },      // liegt auf der offenen Hand
  shield: { r: 1.1, along: -1.2, back: 0.4, quat: basis([0, 0, 1], [0, 1, 0]), at: V(0, -0.01, -0.03) },
};
