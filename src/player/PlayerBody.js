import * as THREE from 'three';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { AnimBlend } from '../core/AnimBlend.js';
import { fixClips } from '../core/groundFit.js';
import { GAIT } from '../core/FigureAnim.js';

// Echter Koerper in der Ego-Sicht: Wer nach unten schaut, sieht Beine und Weste. Kopf und Arme sind am sichtbaren
// Koerper ausgeblendet (die Arme kommen von der Ego-Waffe), ein zweiter, unsichtbarer Koerper wirft den vollen Schatten.
// (UE: Mesh mit "Owner No See" fuer Kopf + "First Person"-Arme; Schatten ueber "Cast Hidden Shadow".)

const UP = new THREE.Vector3(0, 1, 0);
const _fwd = new THREE.Vector3(), _q = new THREE.Quaternion();
const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
// Kopf-Teile: am sichtbaren Koerper nie zu sehen (Kopf ist weggeskaliert), also gar nicht erst zeichnen
const HEAD_MATS = new Set(['eyes', 'face', 'helmet', 'mask', 'night_vis_goggles']);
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
    this.phase = 0;
    this.gw = { idle: 1, walk: 0, jog: 0, sprint: 0, cidle: 0, cwalk: 0 };
    this.items = [
      { name: 'idle', w: 1, off: 0, free: true }, { name: 'walk', w: 0, off: GAIT.walk.off, free: false },
      { name: 'jog', w: 0, off: GAIT.jog.off, free: false }, { name: 'sprint', w: 0, off: GAIT.sprint.off, free: false },
      { name: 'crouch_idle', w: 0, off: 0, free: true }, { name: 'crouch_walk', w: 0, off: GAIT.crouch_walk.off, free: false },
    ];
    this.back = false;
  }

  async load() {
    const lite = this.game.settings.get('turbo');             // schwache Grafik: ein Netz (tools/make_figures.mjs), kein Schattenkoerper
    const g = (lite && await this.game.assets.gltf('assets/models/fig_p.glb').catch(() => null)) || await this.game.assets.gltf('assets/models/player_body.glb');
    this.fit = fixClips(g.scene, g.animations);
    // sichtbarer Koerper + Schattenkoerper
    this.visible = this._make(g, false);
    this.shadow = lite ? null : this._make(g, true);
    this.all = this.shadow ? [this.visible, this.shadow] : [this.visible];
    for (const b of this.all) this.game.engine.scene.add(b.root);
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
        // "Transmission" (Augen) loest in three.js einen kompletten Extra-Durchlauf der Szene aus
        if (o.material.transmission > 0) { o.material.transmission = 0; o.material.transparent = true; }
        if (HEAD_MATS.has(o.material.name)) o.visible = false;
      }
    });
    const anim = new AnimBlend(model, g.animations, { rename: clipName });
    anim.setLoop('idle', { fade: 0 });
    return { root, model, anim };
  }

  trigger(what) {
    if (what === 'vault') for (const b of this.all) b.anim.playOnce('vault', { fadeIn: 0.08, fadeOut: 0.2, rate: 1.1 });
  }

  update(dt) {
    const p = this.game.player;
    if (!this.visible) return;
    const sp = p.speedH;
    const crouch = p.stance === 'crouch' || p.stance === 'prone';
    // rueckwaerts gehen: Phase laeuft rueckwaerts (Hysterese gegen Flackern)
    const backInput = p.moveInput.y < -0.1 && sp > 0.15;
    this.back = backInput;
    // Gangarten ueber eine gemeinsame Schritt-Phase mischen: Schrittlaenge passt zur Geschwindigkeit, kein Rutschen
    const T = this.gw, k = 1 - Math.exp(-12 * dt);
    const idle = 1 - sstep(0.12, 0.65, sp), mov = 1 - idle, a = sstep(1.3, 3.0, sp), b = sstep(3.9, 5.3, sp);
    const want = crouch ? [0, 0, 0, 0, idle, mov] : [idle, mov * (1 - a), mov * a * (1 - b), mov * a * b, 0, 0];
    T.idle += (want[0] - T.idle) * k; T.walk += (want[1] - T.walk) * k; T.jog += (want[2] - T.jog) * k;
    T.sprint += (want[3] - T.sprint) * k; T.cidle += (want[4] - T.cidle) * k; T.cwalk += (want[5] - T.cwalk) * k;
    const ws = T.walk + T.jog + T.sprint + T.cwalk;
    if (ws > 0.02) {
      const D = (T.walk * GAIT.walk.D + T.jog * GAIT.jog.D + T.sprint * GAIT.sprint.D + T.cwalk * GAIT.crouch_walk.D) / ws;
      this.phase += (sp / D) * dt * (this.back && !p.sliding ? -1 : 1);
      this.phase -= Math.floor(this.phase);
    }
    const it = this.items;
    it[0].w = T.idle; it[1].w = T.walk; it[2].w = T.jog; it[3].w = T.sprint; it[4].w = T.cidle; it[5].w = T.cwalk;
    const special = p.sliding ? 'slide_loop' : !p.grounded && p.airTime > 0.25 ? 'jump_loop' : null;
    for (const bd of this.all) {
      if (special && bd.anim.has(special)) bd.anim.setLoop(special, { fade: 0.15 });
      else bd.anim.setMix(it, this.phase, 0.18);
      bd.anim.update(dt);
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
    const fwd = _fwd.set(-Math.sin(p.yaw), 0, -Math.cos(p.yaw));
    const proneTarget = p.stance === 'prone' && !p.dead ? 1 : 0;
    this.prone += (proneTarget - this.prone) * Math.min(1, dt * 5);
    for (const b of this.all) {
      b.root.position.copy(p.renderFeet).addScaledVector(fwd, -back - this.prone * 0.7);
      b.root.rotation.set(0, yaw, 0);
      // liegend: Koerper nach vorn kippen (vereinfachte Bauchlage)
      b.model.quaternion.setFromAxisAngle(this.proneAxis, this.prone * Math.PI / 2);
      if (b === this.visible && tilt > 0) b.model.quaternion.multiply(_q.setFromAxisAngle(this.proneAxis, -tilt));
    }
    // am sichtbaren Koerper Kopf und Arme wegskalieren (nach dem Mischer!)
    for (const bone of this.hide) bone.scale.setScalar(0.0001);
    this.visible.root.visible = this.prone < 0.5 && !p.dead;
  }
}
