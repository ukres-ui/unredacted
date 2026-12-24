import * as THREE from 'three';
import { AnimBlend } from '../core/AnimBlend.js';

// Ego-Waffe (Arme + Waffe als ein Skelett-Modell). Der Kamera-Knochen des Rigs wird genau auf die Spielkamera gelegt,
// so sieht man die Animation exakt aus Sicht des Animators. Danach kommen Schwingen, Rueckstoss, Zielen (ADS) dazu.
// Das ganze Modell wird zur Kamera hin verkleinert: gleiches Bild, aber kein Durchstechen durch Waende.
// (UE: First-Person-Mesh mit "First Person Scale" + Animation Blueprint.)

const _m = new THREE.Matrix4();
const _m2 = new THREE.Matrix4();
const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const AXES = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]].map((a) => new THREE.Vector3(...a));
export const SHRINK = 0.12;

class Spring {
  constructor(k, z) { this.x = 0; this.v = 0; this.k = k; this.c = 2 * z * Math.sqrt(k); }
  // in kleinen Schritten (hoechstens 4 ms): bei 20, 60 und 144 Bildern je Sekunde schwingt die Feder gleich
  update(dt, t = 0) {
    const n = Math.max(1, Math.ceil(dt / 0.004)), e = dt / n;
    for (let i = 0; i < n; i++) { this.v += (-this.k * (this.x - t) - this.c * this.v) * e; this.x += this.v * e; }
    return this.x;
  }
}

export class Viewmodel {
  constructor(game, gltf, { camBone = null, gunBone, gunDist = 0.42, rename = (n) => n, hideMeshes = null, camFrame = null } = {}) {
    this.game = game;
    this.root = gltf.scene;
    this.camBoneTest = camBone;
    this.gunBoneTest = gunBone;
    this.gunDist = gunDist;
    // Grundhaltung aus der Huefte (Kamera-Meter / Radiant), beim Zielen ausgeblendet
    this.hipPos = new THREE.Vector3();
    this.hipRot = new THREE.Vector3();
    // Rigs ohne Kamera-Knochen: Augenpunkt von Hand (Rig-Einheiten), Blick- und Hoch-Richtung, Massstab
    this.camFrame = camFrame;
    this.group = new THREE.Group();
    this.group.name = 'viewmodel';
    this.group.visible = false;
    game.engine.camera.add(this.group);
    this.group.add(this.root);
    this.root.matrixAutoUpdate = false;
    this.root.traverse((o) => {
      if (o.isMesh) {
        o.frustumCulled = false;
        o.castShadow = false;
        o.receiveShadow = true;
        if (hideMeshes && hideMeshes(o)) o.visible = false;
      }
    });
    this.anim = new AnimBlend(this.root, gltf.animations, { rename });
    this.sockets = {};
    this.sway = { x: new Spring(90, 0.6), y: new Spring(90, 0.6) };
    this.kickZ = new Spring(330, 0.5);      // Waffe springt nach hinten und federt sofort zurueck
    this.kickP = new Spring(280, 0.46);
    this.kickY = new Spring(240, 0.52);
    this.ads = 0;
    this.lower = 0;
    this.lowerTarget = 0;
    this.equipT = 0;
    this.adsDist = 0.24;
    this.adsDrop = 0.0;
    this.relCam = new THREE.Matrix4();
    this.relSights = null;
    this.extraPos = new THREE.Vector3();
    this.extraRot = new THREE.Euler();
  }

  findBone(test) {
    if (!test) return null;
    let found = null;
    this.root.traverse((o) => { if (!found && o.isBone && test(o.name)) found = o; });
    return found;
  }

  // einmalig: Kamera-Rahmen und Massstab bestimmen (Pose: erster Frame von "idle")
  calibrate(idleName = 'idle') {
    if (this.anim.has(idleName)) { this.anim.setLoop(idleName, { fade: 0 }); }
    this.anim.update(0);
    this.root.matrix.identity();
    this.root.updateMatrixWorld(true);
    this.camBone = this.findBone(this.camBoneTest);
    this.gunBone = this.findBone(this.gunBoneTest);
    if (this.camFrame) { this.setCamFrame(this.camFrame); return; }
    const camPos = new THREE.Vector3(), camQ = new THREE.Quaternion(), sc = new THREE.Vector3();
    if (this.camBone) this.camBone.matrixWorld.decompose(camPos, camQ, sc);
    const gunPos = this.gunBone ? this.gunBone.getWorldPosition(new THREE.Vector3()) : new THREE.Vector3(0, -0.2, -0.5);
    const inv = camQ.clone().invert();
    const dirL = gunPos.clone().sub(camPos).normalize().applyQuaternion(inv);
    const upL = new THREE.Vector3(0, 1, 0).applyQuaternion(inv);
    let fwd = AXES[0], best = -2;
    for (const a of AXES) { const d = a.dot(dirL); if (d > best) { best = d; fwd = a; } }
    let up = AXES[2]; best = -2;
    for (const a of AXES) { if (Math.abs(a.dot(fwd)) > 0.5) continue; const d = a.dot(upL); if (d > best) { best = d; up = a; } }
    const right = new THREE.Vector3().crossVectors(fwd, up);
    const back = fwd.clone().negate();
    this.corr = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(right, up, back));
    this.k = this.gunDist / Math.max(1e-4, gunPos.distanceTo(camPos));
    this.camPos0 = camPos.clone();
    this.camQ0 = camQ.clone().multiply(this.corr);
  }

  // Augenpunkt im Rig festlegen (fuer Rigs ohne Kamera-Knochen)
  setCamFrame({ pos, fwd, up = [0, 1, 0], scale }) {
    this.camFrame = { pos, fwd, up, scale };
    const f = new THREE.Vector3(...fwd).normalize();
    const u = new THREE.Vector3(...up);
    const r = new THREE.Vector3().crossVectors(f, u).normalize();
    u.crossVectors(r, f).normalize();
    const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(r, u, f.clone().negate()));
    this.camFrameM = new THREE.Matrix4().compose(new THREE.Vector3(...pos), q, new THREE.Vector3(1, 1, 1));
    this.corr = new THREE.Quaternion();
    this.k = scale;
    this.camPos0 = new THREE.Vector3(...pos);
    this.camQ0 = q.clone();
  }

  // Anschlusspunkt an einem Knochen anlegen (Position/Richtung in Rig-Koordinaten, Pose der Kalibrierung)
  addSocket(name, bone, pos, dir = null) {
    const o = new THREE.Object3D();
    o.name = 'socket_' + name;
    o.position.copy(pos);
    if (dir) o.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, -1), dir.clone().normalize());
    this.root.add(o);
    o.updateMatrixWorld(true);
    (bone || this.root).attach(o);
    this.sockets[name] = o;
    return o;
  }

  // wahre Weltlage eines Anschlusspunkts (Verkleinerung herausgerechnet)
  socketWorld(name, outPos, outDir = null) {
    const o = this.sockets[name];
    const cam = this.game.engine.camera;
    if (!o) { cam.getWorldPosition(outPos); if (outDir) cam.getWorldDirection(outDir); return false; }
    o.getWorldPosition(outPos);
    const c = cam.getWorldPosition(_p);
    outPos.sub(c).divideScalar(SHRINK).add(c);
    if (outDir) { o.getWorldQuaternion(_q); outDir.set(0, 0, -1).applyQuaternion(_q); }
    return true;
  }

  setVisible(v) { this.group.visible = v; }

  // Knochen zusaetzlich drehen (nach der Animation), Achse im Rig-Raum. Fuer Posen, die der Clip nicht hat.
  rotateBoneRig(bone, axisRig, angle) {
    if (!bone || Math.abs(angle) < 1e-5) return;
    this.root.updateMatrixWorld(true);
    const rq = this.root.getWorldQuaternion(new THREE.Quaternion());
    const axisW = axisRig.clone().applyQuaternion(rq).normalize();
    const pq = bone.parent.getWorldQuaternion(new THREE.Quaternion());
    const axisP = axisW.applyQuaternion(pq.invert());
    bone.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(axisP, angle));
    bone.updateMatrixWorld(true);
  }

  update(dt, ctx) {
    this.anim.update(dt);
    if (this.postAnim) this.postAnim(dt);
    // Lage des Kamera-Knochens relativ zum Rig (unabhaengig von der eigenen Lage)
    this.root.updateMatrixWorld(true);
    const rootInv = _m2.copy(this.root.matrixWorld).invert();
    if (this.camBone) this.relCam.multiplyMatrices(rootInv, this.camBone.matrixWorld);
    else if (this.camFrameM) this.relCam.copy(this.camFrameM);
    else this.relCam.identity();
    this.relCam.decompose(_p, _q, _s);
    const H = new THREE.Matrix4().compose(_p, _q.multiply(this.corr), new THREE.Vector3(1, 1, 1));
    const base = new THREE.Matrix4().makeScale(this.k, this.k, this.k).multiply(H.invert());

    // Visier fuer ADS (in Kamera-Metern, ohne Prozedural)
    let adsM = new THREE.Matrix4();
    if (this.sockets.rear && this.sockets.front && this.ads > 0.001) {
      const pr = this.sockets.rear.getWorldPosition(new THREE.Vector3()).applyMatrix4(rootInv).applyMatrix4(base);
      const pf = this.sockets.front.getWorldPosition(new THREE.Vector3()).applyMatrix4(rootInv).applyMatrix4(base);
      const dir = pf.clone().sub(pr).normalize();
      const q = new THREE.Quaternion().setFromUnitVectors(dir, new THREE.Vector3(0, 0, -1));
      if (this.sockets.up) {      // auch um die Laufachse gerade richten: Visier steht aufrecht
        const pu = this.sockets.up.getWorldPosition(new THREE.Vector3()).applyMatrix4(rootInv).applyMatrix4(base).sub(pr);
        const back = dir.clone().negate(), right = new THREE.Vector3().crossVectors(pu, back).normalize();
        if (right.lengthSq() > 0.5) q.setFromRotationMatrix(new THREE.Matrix4().makeBasis(right, new THREE.Vector3().crossVectors(back, right), back)).invert();
      }
      const t = new THREE.Vector3(0, -this.adsDrop, -this.adsDist).sub(pr.clone().applyQuaternion(q));
      const a = this.ads;
      const qa = new THREE.Quaternion().slerp(q, a);
      adsM.compose(t.multiplyScalar(a), qa, new THREE.Vector3(1, 1, 1));
    }

    // prozedurale Bewegung
    // auf ein 60stel Sekunde umgerechnet: sonst schlaegt die Waffe bei wenig Bildern viel staerker aus
    const lk = Math.min(4, 1 / 60 / Math.max(dt, 1e-3)), ld = ctx.lookDelta || { x: 0, y: 0 };
    const look = { x: ld.x * lk, y: ld.y * lk };
    const swayAmt = 1 - this.ads * 0.8;
    const sx = this.sway.x.update(dt, THREE.MathUtils.clamp(-look.x * 0.0013, -0.085, 0.085) * swayAmt);
    const sy = this.sway.y.update(dt, THREE.MathUtils.clamp(-look.y * 0.0013, -0.07, 0.07) * swayAmt);
    // Schwung beim Laufen: Waffe kippt und wandert in die Gegenrichtung der Seitwaerts- bzw. Vorwaertsbewegung (weich nachgezogen)
    const mv = ctx.move || null;
    const tgtS = mv ? THREE.MathUtils.clamp(mv.strafe / 4, -1.2, 1.2) : 0, tgtF = mv ? THREE.MathUtils.clamp(mv.fwd / 4, -1, 1.3) : 0;
    this.mvS = (this.mvS || 0) + (tgtS - (this.mvS || 0)) * (1 - Math.exp(-7 * dt));
    this.mvF = (this.mvF || 0) + (tgtF - (this.mvF || 0)) * (1 - Math.exp(-7 * dt));
    const mvK = 1 - this.ads * 0.9;
    const kz = this.kickZ.update(dt), kp = this.kickP.update(dt), ky = this.kickY.update(dt);
    this.lower += (this.lowerTarget - this.lower) * (1 - Math.exp(-(this.lowerTarget > this.lower ? 11 : 15) * dt));   // Waffe geht schnell runter (Sprint), kommt noch schneller hoch
    const bob = ctx.bob || new THREE.Vector3();
    const e = (1 - this.equipT) ** 1.7;        // Ziehen: schnell hoch, bremst am Ende
    const pos = new THREE.Vector3(
      sx * 0.12 + bob.x * 0.5 * (1 - this.ads * 0.85) + this.lower * 0.06 + this.extraPos.x - this.mvS * 0.014 * mvK,
      sy * 0.1 + bob.y * 0.6 * (1 - this.ads * 0.85) - this.lower * 0.1 - e * 0.32 + this.extraPos.y - Math.abs(this.mvS) * 0.004 * mvK,
      kz + this.lower * 0.04 + this.extraPos.z + this.mvF * 0.012 * mvK,
    ).addScaledVector(this.hipPos, 1 - this.ads);
    const fa = this.game.player ? this.game.player.aimOff : null;
    const cf = (this.game.player && this.game.player.camFollow) || { x: 0, y: 0 };
    const fax = fa ? (fa.x - cf.x) * (1 - this.ads) : 0, fay = fa ? (fa.y - cf.y) * (1 - this.ads) : 0;
    const rot = new THREE.Euler(
      sy + kp - this.lower * 0.55 - e * 0.9 + this.extraRot.x + fay - this.mvF * 0.012 * mvK,
      sx * 1.2 + ky + this.lower * 0.35 + this.extraRot.y + fax + this.mvS * 0.025 * mvK,
      sx * 0.6 - (ctx.lean || 0) * 0.07 + this.extraRot.z + this.hipRot.z * (1 - this.ads) + this.mvS * 0.05 * mvK, 'YXZ');
    rot.x += this.hipRot.x * (1 - this.ads); rot.y += this.hipRot.y * (1 - this.ads);
    const proc = new THREE.Matrix4().compose(pos, new THREE.Quaternion().setFromEuler(rot), new THREE.Vector3(1, 1, 1));

    const m = new THREE.Matrix4().makeScale(SHRINK, SHRINK, SHRINK).multiply(proc).multiply(adsM).multiply(base);
    this.root.matrix.copy(m);
    this.root.matrixWorldNeedsUpdate = true;
    this.root.updateMatrixWorld(true);

    // Kamerabewegung aus der Animation leicht auf die echte Kamera geben (wie bei grossen Shootern)
    if (this.camBone) {
      const qNow = _q.clone();
      const d = this.camQ0.clone().invert().multiply(qNow);
      this.camAnim = new THREE.Euler().setFromQuaternion(d, 'YXZ');
    }
  }

  kick(back, pitch, yaw) {
    this.kickZ.v += back * 30;
    this.kickP.v += pitch * 30;
    this.kickY.v += yaw * 30;
  }
}
