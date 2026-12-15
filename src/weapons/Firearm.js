import * as THREE from 'three';
import { G } from '../core/Physics.js';

// Schusswaffe (Glock 17, AK-74M): Treffer per Strahl (hitscan), Rueckstoss, Nachladen mit Tonmarken,
// Huelsenauswurf, Muendungsfeuer, Einschlaege, Feuermodus. (UE: AWeapon + GameplayAbility "Fire".)

const DEG = Math.PI / 180;
const _o = new THREE.Vector3();
const _d = new THREE.Vector3();

// Muendung in Weltkoordinaten (fuer Staub, der vom Schuss weggedrueckt wird)
function muzzleWorld(vm) { const v = new THREE.Vector3(); vm.socketWorld('muzzle', v); return v; }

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
    // AK: abwechselnd zwei Varianten des Magazinwechsels
    let name = empty ? this.anims.reloadEmpty : this.anims.reload;
    if (!empty && this.anims.reloadAlt && this.vm.anim.has(this.anims.reloadAlt)) { this.altFlip = !this.altFlip; if (this.altFlip) name = this.anims.reloadAlt; }
    // jedes Nachladen etwas anders: Tempo, Kippwinkel, manchmal ein Patzer (wie unter Stress)
    const p = this.game.player;
    const stress = Math.min(1, (performance.now() / 1000 - (p.lastDamage || -99) < 4 ? 0.6 : 0) + Math.min(0.4, this.heat * 0.15));
    const rate = (0.92 + Math.random() * 0.16) * (1 + stress * 0.08);
    const once = this.vm.anim.playOnce(name, { fadeIn: 0.08, fadeOut: 0.2, rate });
    this.rlVar = { roll: 0.75 + Math.random() * 0.5, yaw: (Math.random() - 0.5) * 0.6, fumble: Math.random() < 0.1 + stress * 0.12 ? 0.35 + Math.random() * 0.25 : 0, fumbleAt: 0.38 + Math.random() * 0.12, once, rate };
    const cues = (empty ? this.data.reloadEmpty : this.data.reload).map((c) => ({ ...c, done: false }));
    this.reloading = { cues, empty, name, dropped: false };
    this.checking = null;
    this.aiming = false;
    this.mgr.showHud();
  }

  // Magazin pruefen: grobe Schaetzung, wie in echt (kein genaues Zaehlen)
  checkMag() {
    if (this.reloading || this.checking) return;
    const f = this.mag / this.data.magSize;
    const text = this.mag === 0 ? 'MAGAZIN LEER' : f > 0.85 ? 'MAGAZIN: VOLL' : f > 0.55 ? 'MAGAZIN: UEBER DIE HAELFTE' : f > 0.3 ? 'MAGAZIN: ETWA HALB' : 'MAGAZIN: FAST LEER';
    this.checking = { t: 0, dur: 1.1, text, shown: false };
    this.aiming = false;
    this.game.audio.play(this.id === 'ak74m' ? 'ak_reload' : 'g17_magout', { volume: 0.25, rate: 1.3, reverb: 0.05, offset: 0 });
  }

  // leeres/altes Magazin faellt physikalisch aus der Waffe
  _dropMag() {
    const g = this.game;
    const P = g.physics;
    const pos = new THREE.Vector3(), dir = new THREE.Vector3();
    if (!this.vm.socketWorld('eject', pos, dir)) g.engine.camera.getWorldPosition(pos);
    const cam = g.engine.camera;
    const down = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 1).negate();
    const fwd = cam.getWorldDirection(new THREE.Vector3());
    pos.addScaledVector(down, 0.12).addScaledVector(fwd, this.id === 'ak74m' ? 0.05 : -0.02);
    if (!Firearm.magMat) Firearm.magMat = new THREE.MeshStandardMaterial({ color: 0x1b1a18, roughness: 0.55, metalness: 0.6 });
    const ak = this.id === 'ak74m';
    const geo = ak ? new THREE.BoxGeometry(0.032, 0.2, 0.075) : new THREE.BoxGeometry(0.024, 0.125, 0.034);
    if (ak) { const pa = geo.attributes.position; for (let i = 0; i < pa.count; i++) { const y = pa.getY(i); pa.setZ(i, pa.getZ(i) + (y + 0.1) * (y + 0.1) * 1.2); } geo.computeVertexNormals(); }
    const mesh = ak && this.vm.dropMag ? this.vm.dropMag.clone() : new THREE.Mesh(geo, Firearm.magMat);
    mesh.castShadow = true;
    mesh.position.copy(pos);
    mesh.quaternion.copy(cam.quaternion);
    g.engine.scene.add(mesh);
    const { body } = P.addDynamic(mesh, P.R.ColliderDesc.cuboid(ak ? 0.016 : 0.012, ak ? 0.1 : 0.062, ak ? 0.04 : 0.017), { mass: ak ? 0.33 : 0.09, restitution: 0.25, friction: 0.7,
      member: G.DEBRIS, filter: G.WORLD | G.DYNAMIC, ccd: true, surface: 'metal' });
    const pv = g.player.vel;
    body.setLinvel({ x: pv.x + down.x * 1.2, y: pv.y + down.y * 1.2, z: pv.z + down.z * 1.2 }, true);
    body.setAngvel({ x: (Math.random() - 0.5) * 6, y: (Math.random() - 0.5) * 4, z: (Math.random() - 0.5) * 6 }, true);
    setTimeout(() => g.audio.play('casing', { pos: mesh.position.clone(), volume: 0.6, rate: ak ? 0.45 : 0.6, maxDist: 25, reverb: 0.1 }), 420);
    setTimeout(() => { P.removeBody(body); mesh.removeFromParent(); geo.dispose(); }, 25000);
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
    p.lastMuzzle = performance.now() / 1000;
    // Rueckstoss (Kamera + Waffe)
    // Rueckstoss wie Bodycam: kraeftiger Hochschlag, Seitenausschlag, der bei Dauerfeuer wandert (Muster),
    // Waffe springt im Bild, Kamera ruckt und rollt. Beim Zielen nur wenig weniger (die Waffe arbeitet trotzdem).
    const adsK = 1 - this.adsT * 0.2;
    const now = performance.now() / 1000;
    if (now - (this.lastShotT || 0) > 0.35) { this.burst = 0; this.drift = 0; }
    this.lastShotT = now;
    this.burst = (this.burst || 0) + 1;
    // erste Schuesse gehen fast senkrecht hoch, danach wandert die Waffe seitlich (Zufallsweg)
    this.drift = THREE.MathUtils.clamp((this.drift || 0) + (Math.random() - 0.5) * 0.9 * d.recoilYawDeg, -1.4 * d.recoilYawDeg, 1.4 * d.recoilYawDeg);
    const firstK = this.burst <= 2 ? 1.25 : 1.0;
    const yawKick = (Math.random() * 2 - 1) * d.recoilYawDeg * (this.burst <= 2 ? 0.35 : 0.7) + (this.auto ? this.drift * 0.6 : 0);
    p.addRecoil(d.recoilPitchDeg * adsK * firstK * (1 + this.heat * 0.18) * (0.85 + Math.random() * 0.3), yawKick * adsK);
    this.vm.kick(d.kickBack * (0.85 + Math.random() * 0.3), d.recoilPitchDeg * 0.035 * (1 - this.adsT * 0.4), yawKick * 0.007);
    p.addPunch(0, 0, (Math.random() - 0.5) * d.recoilPitchDeg * 9);   // Kamera rollt kurz
    p.addShake(this.id === 'ak74m' ? 0.34 : 0.26);
    if (g.dust) g.dust.blast(muzzleWorld(this.vm), g.engine.camera.getWorldDirection(new THREE.Vector3()), this.id === 'ak74m' ? 1.2 : 0.9);
    const bk = g.engine.bodycam.u.uKick; bk.value = Math.min(1.2, bk.value + (this.id === 'ak74m' ? 0.75 : 0.55) * (1 - this.adsT * 0.4));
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
    // freies Zielen: Kugel fliegt dorthin, wohin die Waffe zeigt
    if (p.aimOff && (p.aimOff.x || p.aimOff.y)) {
      const up = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 1), rt = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0);
      const cf = p.camFollow || { x: 0, y: 0 };
      _d.applyAxisAngle(up, p.aimOff.x - cf.x).applyAxisAngle(rt, p.aimOff.y - cf.y);
    }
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
          // altes Magazin faellt beim ersten Griff zu Boden
          if (!this.reloading.dropped && (c.sound || '').includes('magout' ) || (!this.reloading.dropped && this.id === 'ak74m' && c === this.reloading.cues[0])) { this.reloading.dropped = true; this._dropMag(); }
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
    // Nachladen/Magazin pruefen von Hand: Waffe kippt nach innen, Blick geht kurz nach unten
    let tilt = 0;
    if (this.reloading) {
      const prog = this.vm.anim.onceName === this.reloading.name ? this.vm.anim.onceProgress : 1;
      tilt = Math.sin(Math.min(1, prog) * Math.PI) ** 0.7;
      // Patzer: Magazin trifft den Schacht nicht -> kurzes Stocken, Klappern, Nachsetzen
      const v = this.rlVar;
      if (v && v.fumble > 0 && v.once && v.once.action && prog >= v.fumbleAt) {
        if (!v.fumbling) {
          v.fumbling = v.fumble;
          v.once.action.timeScale = 0.05;
          this.game.audio.play('casing', { volume: 0.5, rate: 0.55, reverb: 0.05 });
          this.vm.kick(0.012, 0.03, (Math.random() - 0.5) * 0.02);
          p.addShake(0.08);
        } else {
          v.fumbling -= dt;
          if (v.fumbling <= 0) { v.fumble = 0; v.once.action.timeScale = v.rate * 1.1; this.game.audio.play(this.id === 'ak74m' ? 'ak_reload' : 'g17_magout', { volume: 0.3, rate: 1.4, reverb: 0.05 }); }
        }
      }
    }
    if (this.checking) {
      const c = this.checking;
      c.t += dt;
      tilt = Math.max(tilt, Math.sin(Math.min(1, c.t / c.dur) * Math.PI) ** 0.6 * 1.25);
      if (!c.shown && c.t > c.dur * 0.45) { c.shown = true; this.game.hud.feed(c.text); this.game.audio.play('cloth', { volume: 0.3, reverb: 0.02 }); }
      if (c.t >= c.dur) this.checking = null;
    }
    this.tiltS = (this.tiltS || 0) + (tilt - (this.tiltS || 0)) * Math.min(1, dt * 10);
    const T = this.tiltS;
    const V = this.rlVar && this.reloading ? this.rlVar : { roll: 1, yaw: 0 };
    this.vm.extraRot.set(-T * 0.12, T * (0.06 + V.yaw * 0.1), T * (this.id === 'ak74m' ? 0.42 : 0.3) * V.roll);
    this.vm.extraPos.set(-T * 0.02, -T * 0.025, T * 0.02);
    p.reloadLook = T;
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
