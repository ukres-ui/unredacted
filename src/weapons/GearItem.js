import * as THREE from 'three';
import { G } from '../core/Physics.js';
import { KNIFE_CLIPS } from './Knife.js';
import { keyframes } from '../player/Medical.js';
import { ThrowArms, GRIPS, PIN_T } from './HandPose.js';
import { buildProp } from './GearProps.js';
import { GEAR } from '../shared/gear.js';

// Zusatz-Gegenstaende in der Hand (Ego-Sicht). Zwei Plaetze: "Wurf" (Taste G, haelt man, zieht man den Splint, loslassen wirft)
// und "Taktisch" (eigene Taste, wird sofort benutzt). Jeder Gegenstand hat eigene Haltung, Bewegung und eigene Toene.
// Genutzt wird das Arm-Rig des Messers (wie Grenade.js und MedItem.js): Schluesselbilder fuer den ganzen Arm-Rahmen plus Knochen-Drehungen.
// (UE: je Gegenstand eine Montage mit Anim Notifies.)

const Y = new THREE.Vector3(0, 1, 0);

// Haltungen beim Benutzen (Namen aus HandPose.js): [ab Sekunde, Haltung, Tempo, linke Hand]; NICK: Blick nach unten beim Ablegen
const STEPS = {
  adrenaline: [[0, 'shot', 14], [0.36, 'shotUp', 14], [0.56, 'shotIn', 24], [1.1, 'low', 9]],
  bag: [[0, 'carry', 12], [0.85, 'carryDown', 8], [1.35, 'low', 9]],
  glow: [[0, 'stick', 14, 'crack'], [0.62, 'shakeA', 18], [0.78, 'shakeB', 20], [0.92, 'shakeA', 20], [1.06, 'carryDown', 8], [1.5, 'low', 9]],
  palm: [[0, 'palm', 12], [0.75, 'palmDown', 8], [1.4, 'low', 9]],
  shield: [[0, 'shield', 12], [0.8, 'shieldDown', 8], [1.45, 'low', 9]],
};
const NICK = {
  adrenaline: [[0, [0]], [0.52, [0.05]], [0.68, [-0.12]], [1.0, [-0.1]], [1.45, [0]]],
  bag: [[0, [0]], [0.3, [-0.08]], [0.85, [-0.2]], [1.2, [-0.5]], [1.5, [-0.5]], [1.95, [0]]],
  glow: [[0, [0]], [0.3, [-0.05]], [1.1, [-0.05]], [1.45, [-0.45]], [1.95, [0]]],
  palm: [[0, [0]], [0.3, [-0.08]], [0.7, [-0.2]], [1.05, [-0.5]], [1.35, [-0.5]], [2.2, [0]]],
};
NICK.shield = NICK.palm;
// Ablauf je Gegenstand: Anzeit, Toene und der Zeitpunkt, an dem der Gegenstand wirklich benutzt wird ('use')
const TAC = {
  adrenaline: { anim: 'adrenaline', time: 1.45, cues: [[0.05, 'use'], [0.25, 'med_cap'], [0.68, 'med_syringe'], [0.7, 'punch']] },
  medbag: { anim: 'bag', time: 1.95, cues: [[0.25, 'med_zip'], [0.5, 'med_velcro'], [1.15, 'use'], [1.2, 'thud']] },
  ammo: { anim: 'bag', time: 1.95, cues: [[0.25, 'med_zip'], [0.55, 'clack'], [1.15, 'use'], [1.2, 'thud']] },
  glow: { anim: 'glow', time: 1.95, cues: [[0.3, 'cloth'], [0.62, 'crack'], [1.4, 'use'], [1.45, 'thud']] },
  sensor: { anim: 'palm', time: 2.2, cues: [[0.4, 'cloth'], [1.1, 'use'], [1.15, 'thud'], [1.5, 'beep']] },
  shield: { anim: 'shield', time: 2.2, cues: [[0.4, 'cloth'], [0.9, 'clack'], [1.2, 'use'], [1.25, 'thud']] },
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
    vm.root.traverse((o) => { if (o.isMesh && /knife/i.test(o.name)) o.visible = false; });
    const wrist = vm.findBone((n) => /^R_wrist/i.test(n)) || vm.gunBone;
    this.wrist = wrist;
    this.arms = new ThrowArms(vm);
    this.prop = null;
    vm.postAnim = (dt) => this._arms(dt);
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
    const spec = GRIPS[this.kind] || GRIPS.smoke;
    const prop = new THREE.Group();
    prop.add(buildProp(this.kind, { color: this.kind === 'glow' ? 0x59ffa6 : undefined }));
    if (this.arms.ok) this.arms.hold(prop, spec);        // Finger legen sich um genau diese Form
    prop.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.frustumCulled = false; } });
    prop.visible = this.count > 0;
    this.prop = prop;
    // fuer den Turbo-Stil (Materialien ohne Lichtberechnung)
    const T = this.game.turbo;
    if (T && !T.pbr && T.apply) T.apply(prop, true);
  }

  // ------------------------------------------------------------------ Hand-Haltung beim Ausholen (Wurf)
  _arms(dt) {
    const H = this.arms;
    if (this.using) {
      const def = TAC[this.kind], t = this.using.t;
      if (!def) return;
      let st = STEPS[def.anim][0];
      for (const x of STEPS[def.anim]) if (t >= x[0]) st = x;
      H.use(dt, st[1], st[2], st[3], !(this.prop && this.prop.visible));
      return;
    }
    const G = GRIPS[this.kind] || {};
    H.update(dt, this.state, this.state === 'armed' ? this.armT : this.throwT, this.under, !!G.pin, this.state === 'throwing' && !(this.prop && this.prop.visible));
  }

  // ------------------------------------------------------------------ Eingaben
  onEquip() {
    const [a, b] = KNIFE_CLIPS.draw;
    this.vm.anim.playOnce('anims', { start: a, end: b, fadeIn: 0, fadeOut: 0.12 });
    this.state = this.count > 0 ? 'ready' : 'empty';
    if (this.prop) this.prop.visible = this.count > 0;
    this._pin(true);
    this.throwT = 0; this.arms.drawn();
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

  _pin(on) { const r = this.prop && this.prop.children[0] && this.prop.children[0].userData.ring; if (r) r.visible = on; }

  _arm(under) {
    if (this.state !== 'ready' || this.count <= 0 || !this.game.gear.canUse(this.kind)) return;
    this.state = 'armed';
    this.under = under;
    this.armT = 0; this.letGo = false;
    this.pinned = !!(GRIPS[this.kind] || {}).pin;
    if (!this.pinned) this.game.audio.play('cloth', { volume: 0.45 });
  }

  _throw() {
    const ready = (GRIPS[this.kind] || {}).pin ? PIN_T + 0.03 : 0.1;
    if (this.armT < ready) { this.letGo = true; return; }      // erst den Splint ziehen, dann werfen
    this.state = 'throwing';
    this.throwT = 0;
    const knife = this.kind === 'tknife';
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
      g.player.medPitch = keyframes(u.t, NICK[def.anim])[0];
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
      this.armT += dt;
      if (this.pinned && this.armT >= PIN_T * 0.62) { this.pinned = false; this._pin(false); g.gear.snd.play('pin', { volume: 0.6, reverb: 0.05 }); }
      if (this.letGo) this._throw();
    }
    if (this.state === 'throwing') {
      this.throwT += dt;
      const rel = this.kind === 'tknife' ? 0.07 : this.under ? 0.16 : 0.1;
      if (this.prop && this.prop.visible && this.throwT >= rel) this._release();
      if (this.throwT > 0.46) {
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
