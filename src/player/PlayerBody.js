import * as THREE from 'three';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { AnimBlend } from '../core/AnimBlend.js';
import { fixClips } from '../core/groundFit.js';

// Echter Koerper in der Ego-Sicht: Wer nach unten schaut, sieht Beine und Weste. Kopf und Arme sind am sichtbaren
// Koerper ausgeblendet (die Arme kommen von der Ego-Waffe), ein zweiter, unsichtbarer Koerper wirft den vollen Schatten.
// (UE: Mesh mit "Owner No See" fuer Kopf + "First Person"-Arme; Schatten ueber "Cast Hidden Shadow".)

const UP = new THREE.Vector3(0, 1, 0);
const clipName = (n) => n.split('|').pop();

function findBone(root, short) {
  let found = null;
  root.traverse((o) => {
    if (found || !o.isBone) return;
    const n = o.name.replace(/_\d+$/, '').replace(/^mixamorig:?/, '');
    if (n === short) found = o;
  });
  return found;
}

export class PlayerBody {
  constructor(game) {
    this.game = game;
    this.state = '';
    this.prone = 0;
  }

  async load() {
    const g = await this.game.assets.gltf('assets/models/player_body.glb');
    this.fit = fixClips(g.scene, g.animations);
    // sichtbarer Koerper + Schattenkoerper
    this.visible = this._make(g, false);
    this.shadow = this._make(g, true);
    this.game.engine.scene.add(this.visible.root, this.shadow.root);
    // Blickrichtung des Modells (Fuss -> Zehe in der Stand-Pose, aus groundFit)
    const d = this.fit.fwd.clone();
    this.fwdLocal = d;
    // Spieler bei yaw 0 schaut nach -Z: Drehung, die d auf -Z bringt
    this.yawOffset = Math.PI - Math.atan2(d.x, d.z);
    this.proneAxis = new THREE.Vector3().crossVectors(UP, this.fwdLocal).normalize();
    this.hide = ['Head', 'LeftArm', 'RightArm', 'LeftShoulder', 'RightShoulder'].map((n) => findBone(this.visible.model, n)).filter(Boolean);
  }

  _make(g, shadowOnly) {
    const model = SkeletonUtils.clone(g.scene);
    // Hueftspur ist auf "Sohle = 0" korrigiert (groundFit), Modell steht direkt auf dem Wurzelpunkt
    model.position.set(0, 0, 0);
    const root = new THREE.Group();
    root.add(model);
    model.traverse((o) => {
      if (!o.isMesh) return;
      o.frustumCulled = false;
      if (shadowOnly) {
        o.material = o.material.clone();
        o.material.colorWrite = false;
        o.material.depthWrite = false;
        o.castShadow = true;
        o.receiveShadow = false;
      } else {
        o.castShadow = false;
        o.receiveShadow = true;
      }
    });
    const anim = new AnimBlend(model, g.animations, { rename: clipName });
    anim.setLoop('idle', { fade: 0 });
    return { root, model, anim };
  }

  trigger(what) {
    if (what === 'vault') for (const b of [this.visible, this.shadow]) b.anim.playOnce('vault', { fadeIn: 0.08, fadeOut: 0.2, rate: 1.1 });
  }

  update(dt) {
    const p = this.game.player;
    if (!this.visible) return;
    const sp = p.speedH;
    let name = 'idle', rate = 1;
    if (p.sliding) name = 'slide_loop';
    else if (!p.grounded && p.airTime > 0.25) name = 'jump_loop';
    else if (p.stance === 'crouch' || p.stance === 'prone') {
      if (sp > 0.2) { name = 'crouch_walk'; rate = THREE.MathUtils.clamp(sp / 1.1, 0.5, 1.6); } else name = 'crouch_idle';
    } else if (sp > 4.3) { name = 'sprint'; rate = THREE.MathUtils.clamp(sp / 5.6, 0.8, 1.25); }
    else if (sp > 2.6) { name = 'jog'; rate = THREE.MathUtils.clamp(sp / 3.3, 0.7, 1.3); }
    else if (sp > 0.15) { name = 'walk'; rate = THREE.MathUtils.clamp(sp / 1.45, 0.5, 1.8); }
    // rueckwaerts gehen: Clip rueckwaerts abspielen
    if (p.moveInput.y < -0.1 && sp > 0.15 && !p.sliding) rate = -Math.abs(rate);
    for (const b of [this.visible, this.shadow]) {
      if (b.anim.has(name)) b.anim.setLoop(name, { fade: 0.22, rate, sync: true });
      b.anim.update(dt);
    }

    // Lage: Fuesse am Spieler, Blick nach Kamera-Gier, bei Seitwaertsgang Beine mitdrehen
    let moveYaw = 0;
    if (sp > 0.3 && Math.abs(p.moveInput.x) > 0.1) {
      moveYaw = Math.atan2(-p.moveInput.x, Math.max(0.2, Math.abs(p.moveInput.y))) * (p.moveInput.y < -0.1 ? -1 : 1) * 0.75;
    }
    this.legYaw = this.legYaw === undefined ? moveYaw : this.legYaw + (moveYaw - this.legYaw) * Math.min(1, dt * 8);
    const yaw = p.yaw + this.yawOffset + this.legYaw;
    // Koerper etwas hinter die Kamera. Beim Runterschauen kippt der sichtbare Koerper um die Fuesse nach hinten:
    // Oberkoerper weg aus dem Blick, beide Fuesse bleiben unter einem stehen (man sieht Beine und Schuhe).
    const back = 0.12;
    const tilt = THREE.MathUtils.clamp(-p.pitch - 0.25, 0, 1.2) * 0.26;
    const fwd = new THREE.Vector3(-Math.sin(p.yaw), 0, -Math.cos(p.yaw));
    const proneTarget = p.stance === 'prone' && !p.dead ? 1 : 0;
    this.prone += (proneTarget - this.prone) * Math.min(1, dt * 5);
    for (const b of [this.visible, this.shadow]) {
      b.root.position.copy(p.renderFeet).addScaledVector(fwd, -back - this.prone * 0.7);
      b.root.rotation.set(0, yaw, 0);
      // liegend: Koerper nach vorn kippen (vereinfachte Bauchlage)
      b.model.quaternion.setFromAxisAngle(this.proneAxis, this.prone * Math.PI / 2);
      if (b === this.visible && tilt > 0) b.model.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(this.proneAxis, -tilt));
    }
    // am sichtbaren Koerper Kopf und Arme wegskalieren (nach dem Mischer!)
    for (const bone of this.hide) bone.scale.setScalar(0.0001);
    this.visible.root.visible = this.prone < 0.5 && !p.dead;
  }
}
