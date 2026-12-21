import * as THREE from 'three';
import { G } from '../core/Physics.js';

// Kampfmesser mit Wucht: Ausfall nach vorn, kurzer Treffer-Stopp (Hit-Stop), Kameraschlag, Blut, echte Stichgeraeusche.
// Die Animationen liegen in einem langen Clip; die Teilstuecke stehen hier in Sekunden (30 Bilder/s).
const F = 1 / 30;
export const KNIFE_CLIPS = {
  idle: [0, 41 * F],
  slash1: [41 * F, 61 * F, 0.1],      // [Start, Ende, Trefferzeitpunkt ab Start]
  slash2: [61 * F, 81 * F, 0.1],
  stab: [81 * F, 103 * F, 0.17],
  heavy: [103 * F, 125 * F, 0.15],
  draw: [135 * F, 145 * F],
};

export class Knife {
  constructor(mgr, vm, data) {
    this.mgr = mgr;
    this.game = mgr.game;
    this.vm = vm;
    this.data = data;
    this.attack = null;
    this.alt = 0;
    this.queued = null;
  }
  get name() { return this.data.name; }
  get hud() { return ''; }
  get speedMult() { return this.data.moveSpeedMult ?? 1; }

  onEquip() {
    const [a, b] = KNIFE_CLIPS.draw;
    this.vm.anim.playOnce('anims', { start: a, end: b, fadeIn: 0, fadeOut: 0.12 });
    this.game.audio.play('knife_draw', { volume: 0.6, reverb: 0.05 });
  }
  onHolster() { this.attack = null; }

  fireDown() { this._start(this.alt++ % 2 === 0 ? 'slash1' : 'slash2', false); }
  altDown() { this._start('stab', true); }
  fireUp() {} altUp() {} reload() {} toggleMode() {}

  _start(kind, heavy) {
    if (this.attack && this.attack.t < (this.attack.end - this.attack.start) * 0.6) { this.queued = [kind, heavy]; return; }
    const [s, e, hitAt] = KNIFE_CLIPS[kind];
    this.vm.anim.playOnce('anims', { start: s, end: e, fadeIn: 0.03, fadeOut: 0.12, rate: heavy ? 1.0 : 1.15 });
    this.attack = { kind, heavy, t: 0, start: s, end: e, hitAt: hitAt / (heavy ? 1.0 : 1.15), done: false };
    this.game.audio.play('knife_swing', { volume: heavy ? 0.9 : 0.7, pitch: 0.1, reverb: 0.05 });
    // Ausfallschritt
    const p = this.game.player;
    const fwd = new THREE.Vector3(-Math.sin(p.yaw), 0, -Math.cos(p.yaw));
    if (p.grounded) { p.vel.addScaledVector(fwd, heavy ? this.data.lunge : this.data.lunge * 0.6); }
    p.addPunch(heavy ? -2 : -1, (Math.random() - 0.5) * 2, kind === 'slash1' ? -3 : kind === 'slash2' ? 3 : 0);
  }

  update(dt, active) {
    if (!active) return;
    const a = this.attack;
    if (a) {
      a.t += dt;
      if (!a.done && a.t >= a.hitAt) { a.done = true; this._hit(a); }
      if (a.t > (a.end - a.start) / (a.heavy ? 1 : 1.15)) {
        this.attack = null;
        if (this.queued) { const [k, h] = this.queued; this.queued = null; this._start(k, h); }
      }
    }
    if (!this.vm.anim.busy) {
      const [s, e] = KNIFE_CLIPS.idle;
      this.vm.anim.setLoop('anims', { start: s, end: e, fade: 0.2 });
    }
    this.vm.lowerTarget = this.mgr.lowered() ? 1 : 0;
    this.mgr.fov = 1;
  }

  _hit(a) {
    const g = this.game;
    const cam = g.engine.camera;
    const o = cam.getWorldPosition(new THREE.Vector3());
    const f = cam.getWorldDirection(new THREE.Vector3());
    const range = this.data.range;
    // mehrere Strahlen im Faecher (wie eine Klingenbahn)
    let best = null;
    const ax = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0);
    const ay = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 1);
    for (const [u, v] of [[0, 0], [0.12, 0], [-0.12, 0], [0, 0.1], [0, -0.12], [0.2, -0.05], [-0.2, -0.05]]) {
      const d = f.clone().addScaledVector(ax, u).addScaledVector(ay, v).normalize();
      const e = g.enemies?.raycast(o, d, range);
      if (e && (!best || e.distance < best.distance)) best = { ...e, dir: d };
    }
    const w = g.physics.ray(o, f, range, { filter: G.WORLD | G.DYNAMIC | G.RAGDOLL });
    if (best && (!w || best.distance < w.distance)) {
      const dmg = a.heavy ? this.data.heavyDamage : this.data.lightDamage;
      this.mgr.lastShot = { t: performance.now(), o: o.clone(), energy: 1, heavy: a.heavy };
      best.enemy.damage(dmg * (best.part === 'head' ? 2 : 1), best.part, best.dir, best.point, 'knife');
      g.fx.blood(best.point, best.dir.clone().negate(), 1.4);
      g.audio.play('knife_stab', { volume: 1.0, pitch: 0.08, reverb: 0.1 });
      g.audio.play('impact_flesh', { volume: 0.6 });
      g.hitStop(this.data.hitStop * (a.heavy ? 1.5 : 1));
      if (best.distance < 1.4 && Math.random() < 0.6) { const e = g; if (e.turbo) e.fx.gore.screen(0.25, 0); else e.engine.bodycam.bloodSplat(0.25, 0); }
      g.player.addShake(a.heavy ? 0.45 : 0.3);
      g.player.addPunch(a.heavy ? 6 : 3.5, 0, (Math.random() - 0.5) * 6);
      this.vm.kick(-0.02, -0.03, 0);
    } else if (w) {
      g.audio.play(w.info.surface === 'metal' ? 'knife_metal' : 'impact_concrete', { pos: w.point, volume: 0.8, reverb: 0.1 });
      g.fx.impact(w.point, w.normal, w.info.surface, f, 0.6);
      g.hitStop(0.035);
      g.player.addShake(0.2);
      g.player.addPunch(2.5, 0, (Math.random() - 0.5) * 3);
      if (w.info.kind === 'dynamic' && w.info.body) w.info.body.applyImpulseAtPoint({ x: f.x * 25, y: f.y * 25, z: f.z * 25 }, w.point, true);
    }
  }
}
