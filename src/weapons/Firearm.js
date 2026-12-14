import * as THREE from 'three';
import { G } from '../core/Physics.js';

// Schusswaffe (Glock 17, AK-74M): Treffer per Strahl (hitscan), Rueckstoss, Nachladen mit Tonmarken,
// Huelsenauswurf, Muendungsfeuer, Einschlaege, Feuermodus. (UE: AWeapon + GameplayAbility "Fire".)

const DEG = Math.PI / 180;
const _o = new THREE.Vector3();
const _d = new THREE.Vector3();

export class Firearm {
  constructor(mgr, id, vm, data, anims) {
    this.mgr = mgr;
    this.game = mgr.game;
    this.id = id;
    this.vm = vm;
    this.data = data;
    this.anims = anims;      // { idle, walk, run?, fire, reload, reloadEmpty, draw? }
    this.mag = data.magSize;
    this.reserve = data.reserve;
    this.auto = data.auto;
    this.nextShot = 0;
    this.trigger = false;
    this.reloading = null;
    this.aiming = false;
    this.adsT = 0;
    this.heat = 0;           // Streuung waechst bei Dauerfeuer
    this.flash = null;
    this.vm.adsDist = data.adsDistance ?? 0.24;
  }

  get name() { return this.data.name; }
  get hud() { return `${this.mag} / ${this.reserve}${this.data.auto ? (this.auto ? '  AUTO' : '  EINZEL') : ''}`; }
  get speedMult() { return this.data.moveSpeedMult ?? 1; }

  onEquip() {
    this.trigger = false;
    if (this.anims.draw && this.vm.anim.has(this.anims.draw)) this.vm.anim.playOnce(this.anims.draw, { fadeIn: 0.0, fadeOut: 0.15 });
  }
  onHolster() { this.trigger = false; this.aiming = false; this.reloading = null; this.adsT = 0; this.vm.ads = 0; this.game.player.aiming = false; this.vm.anim.stopOnce(0.1); }

  fireDown() {
    this.trigger = true;
    if (!this.auto) this.tryFire();
  }
  fireUp() { this.trigger = false; }
  altDown() { this.aiming = true; }
  altUp() { this.aiming = false; }
  toggleMode() {
    if (!this.data.auto) return;
    this.auto = !this.auto;
    this.game.audio.play('dryfire', { volume: 0.35, rate: 1.5, reverb: 0 });
    this.mgr.showHud();
  }

  reload() {
    if (this.reloading || this.mag >= this.data.magSize || this.reserve <= 0) return;
    const empty = this.mag === 0;
    const name = empty ? this.anims.reloadEmpty : this.anims.reload;
    this.vm.anim.playOnce(name, { fadeIn: 0.08, fadeOut: 0.2 });
    const cues = (empty ? this.data.reloadEmpty : this.data.reload).map((c) => ({ ...c, done: false }));
    this.reloading = { cues, empty, name };
    this.aiming = false;
    this.mgr.showHud();
    this.game.ai?.noise(this.game.player.feet, 4);
  }

  tryFire() {
    const t = performance.now() / 1000;
    if (t < this.nextShot || this.reloading || this.mgr.lowered()) return;
    this.nextShot = t + 60 / this.data.rpm;
    if (this.mag <= 0) {
      this.game.audio.play(this.data.sounds.dry, { volume: 0.6, reverb: 0.05 });
      this.trigger = false;
      return;
    }
    this.mag--;
    this.shoot();
    this.mgr.showHud();
  }

  shoot() {
    const g = this.game;
    const p = g.player;
    const d = this.data;
    // Animation + Ton
    this.vm.anim.playOnce(this.anims.fire, { fadeIn: 0.0, fadeOut: 0.1, rate: this.data.auto ? 1.25 : 1 });
    g.audio.play(d.sounds.shot, { volume: 1.0, pitch: 0.04, reverb: 0.55 + p.indoor * 0.35 });
    g.ai?.noise(p.feet, 140, 'shot');
    p.lastMuzzle = performance.now() / 1000;
    // Rueckstoss (Kamera + Waffe)
    const adsK = 1 - this.adsT * 0.35;
    const yawKick = (Math.random() * 2 - 1) * d.recoilYawDeg + (this.auto ? d.recoilYawDeg * 0.3 : 0);
    p.addRecoil(d.recoilPitchDeg * adsK * (1 + this.heat * 0.25), yawKick * adsK);
    this.vm.kick(d.kickBack, d.recoilPitchDeg * 0.02 * (1 - this.adsT * 0.5), yawKick * 0.004);
    p.addShake(0.12);
    this.heat = Math.min(4, this.heat + 0.6);

    // Muendungsfeuer + Rauch + Huelse
    const muzzle = new THREE.Vector3(), mdir = new THREE.Vector3();
    this.vm.socketWorld('muzzle', muzzle, mdir);
    g.fx.muzzleFlash(muzzle, mdir, this.vm, this.id === 'ak74m' ? 1.25 : 1.0);
    const ej = new THREE.Vector3(), ejDir = new THREE.Vector3();
    this.vm.socketWorld('eject', ej, ejDir);
    const right = new THREE.Vector3().setFromMatrixColumn(g.engine.camera.matrixWorld, 0);
    const up = new THREE.Vector3().setFromMatrixColumn(g.engine.camera.matrixWorld, 1);
    const vel = right.multiplyScalar(1.6 + Math.random() * 1.2).addScaledVector(up, 1.0 + Math.random() * 0.8).add(p.vel.clone().multiplyScalar(0.9));
    g.fx.casing(ej, vel, d.casing);

    // Strahl: Kamera + Streuung
    const cam = g.engine.camera;
    cam.getWorldPosition(_o);
    cam.getWorldDirection(_d);
    const moveSpread = Math.min(1, p.speedH / 4) * d.moveSpreadDeg;
    const base = THREE.MathUtils.lerp(d.hipSpreadDeg, d.adsSpreadDeg, this.adsT) + moveSpread * (1 - this.adsT * 0.6) + this.heat * 0.25 + (p.grounded ? 0 : 3);
    const spread = base * DEG * Math.sqrt(Math.random());
    const ang = Math.random() * Math.PI * 2;
    const ax = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0);
    const ay = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 1);
    _d.addScaledVector(ax, Math.cos(ang) * Math.tan(spread)).addScaledVector(ay, Math.sin(ang) * Math.tan(spread)).normalize();
    this.mgr.hitscan(_o.clone(), _d.clone(), d, this.id);
  }

  update(dt, active) {
    if (!active) return;
    const d = this.data;
    const p = this.game.player;
    // Zielen
    const canAim = this.aiming && !this.reloading && !p.sprinting && !this.mgr.lowered();
    this.adsT = THREE.MathUtils.clamp(this.adsT + (canAim ? 1 : -1) * dt / (d.adsTime || 0.2), 0, 1);
    const k = this.adsT * this.adsT * (3 - 2 * this.adsT);
    this.vm.ads = k;
    p.aiming = this.adsT > 0.5;
    this.mgr.fov = 1 - (1 - (d.adsFov || 0.8)) * k;
    this.heat = Math.max(0, this.heat - dt * 3.5);
    // Dauerfeuer
    if (this.trigger && this.auto) this.tryFire();
    // Nachladen: Tonmarken + Munition
    if (this.reloading) {
      const prog = this.vm.anim.onceName === this.reloading.name ? this.vm.anim.onceProgress : 1;
      for (const c of this.reloading.cues) {
        if (!c.done && prog >= c.t) {
          c.done = true;
          if (c.sound) this.game.audio.play(c.sound, { volume: 0.75, reverb: 0.15 });
          if (c.event === 'refill') {
            const need = d.magSize - this.mag + (this.reloading.empty ? 0 : 0);
            const take = Math.min(need, this.reserve);
            this.mag += take; this.reserve -= take;
            this.mgr.showHud();
          }
        }
      }
      if (prog >= 1 || !this.vm.anim.busy) this.reloading = null;
    }
    // Grundschleife: Stehen, Gehen, Rennen
    if (!this.vm.anim.busy) {
      let name = this.anims.idle, rate = 1;
      if (p.sprinting && this.anims.run) { name = this.anims.run; rate = 1.0; }
      else if (p.speedH > 0.4 && p.grounded && this.adsT < 0.5) { name = this.anims.walk; rate = THREE.MathUtils.clamp(p.speedH / 2.4, 0.5, 1.6); }
      this.vm.anim.setLoop(name, { fade: 0.25, rate });
    }
    // Pistole beim Sprinten seitlich wegnehmen (das Rig hat keinen Renn-Clip)
    this.vm.lowerTarget = (p.sprinting && !this.anims.run) || this.mgr.lowered() ? 1 : 0;
  }
}
