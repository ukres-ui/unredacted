import * as THREE from 'three';
import { G } from '../core/Physics.js';
import { ATT_MODS } from './Attachments.js';
import { playShot, reloadSet } from './WeaponSounds.js';
import { reloadStyle, applyBones, releaseBones } from './ReloadStyles.js';

// Schusswaffe (alle Schusswaffen ausser Granate/Messer): Treffer per Strahl (hitscan), Rueckstoss mit festem Muster je Waffe,
// Nachladen mit Tonmarken, Huelsenauswurf, Muendungsfeuer, Schrot, Repetierer, Zielfernrohr, Aufsaetze.
// Klicks gehen nicht verloren: Schuesse werden kurz gemerkt (Einzelfeuer, Sprint, Repetieren), Zielen wird gemerkt (auch waehrend des Nachladens).
// (UE: AWeapon + GameplayAbility "Fire".)

const DEG = Math.PI / 180;
const _o = new THREE.Vector3();
const _d = new THREE.Vector3();
const BUF = 0.22;          // so lange wird ein zu frueher Klick gemerkt (s)

// Rueckstoss-Muster: y = seitlich (-1..1, mal recoilYawDeg), p = Hochschlag-Faktor (mal recoilPitchDeg), je Schuss einer Salve.
// Nach dem Ende wiederholen sich die letzten sechs Eintraege. Das Muster ist fest (lernbar), nur ein kleines Zittern kommt dazu.
const PATTERN = {
  ak: { y: [0, 0.1, -0.25, 0.35, -0.55, -0.9, -1, -0.6, 0.2, 0.8, 1.1, 1, 0.4, -0.5, -1.1, -1.2, -0.7, 0.1], p: [1.35, 1.28, 1.18, 1.1, 1.02, 1, 0.95, 0.92, 0.9, 0.86, 0.84, 0.82, 0.8, 0.8, 0.78, 0.78, 0.78, 0.78] },
  ar: { y: [0, 0.15, 0.3, 0.45, 0.25, -0.1, -0.4, -0.55, -0.3, 0.05, 0.35, 0.5, 0.3, -0.1, -0.4], p: [1.2, 1.1, 1, 0.95, 0.9, 0.86, 0.82, 0.8, 0.78, 0.76, 0.74, 0.72, 0.72, 0.72, 0.72] },
  smg: { y: [0, -0.25, 0.3, 0.5, 0.2, -0.4, -0.7, -0.3, 0.4, 0.7, 0.3, -0.4, -0.7, -0.2], p: [1.15, 1, 0.92, 0.86, 0.8, 0.76, 0.72, 0.7, 0.68, 0.66, 0.66, 0.66, 0.66, 0.66] },
  lmg: { y: [0, 0.2, 0.45, 0.8, 0.9, 0.5, -0.2, -0.8, -1.1, -1, -0.4, 0.4, 1, 1.1, 0.6], p: [1.4, 1.3, 1.2, 1.1, 1, 0.95, 0.9, 0.9, 0.9, 0.9, 0.9, 0.9, 0.9, 0.9, 0.9] },
  pistol: { y: [0, 0.35, -0.3, 0.4, -0.35, 0.2], p: [1, 1.05, 1.05, 1, 1, 1] },
  heavy: { y: [0, 0.5, -0.5], p: [1, 1.05, 1.05] },
  shotgun: { y: [0.2, -0.3, 0.4, -0.2], p: [1, 1, 1, 1] },
  sniper: { y: [0, 0.3], p: [1, 1] },
};
function pat(name, i) {
  const P = PATTERN[name] || PATTERN.ar;
  const n = P.y.length;
  const j = i < n ? i : n - 6 + ((i - n) % 6);
  return { y: P.y[Math.max(0, j)], p: P.p[Math.max(0, j)] };
}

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
    this.pistol = data.cls === 'pistol';
    this.magMax = data.magSize;
    this.mag = data.magSize;
    this.reserve = data.reserve;
    this.auto = data.auto;
    this.nextShot = 0;
    this.trigger = false;
    this.reloading = null;
    this.aimHeld = false;    // rechte Maustaste gedrueckt (wird gemerkt, auch waehrend Nachladen/Sprint)
    this.adsT = 0;
    this.heat = 0;           // Streuung waechst bei Dauerfeuer
    this.flash = null;
    this.buf = 0;            // gemerkter Klick (Zeit bis wann er gilt)
    this.sprintT = 0;        // Sperrzeit nach dem Sprinten
    this.patI = 0;           // Schuss im Rueckstoss-Muster (faellt zurueck, wenn man nicht schiesst)
    this.cycle = null;       // Repetieren
    this.att = 0; this.camo = 'none'; this.kit = null; this.suppressed = false;
    this.mods = { recoil: 1, yaw: 1, kick: 1, spread: 1, range: 1, flash: 1, sound: 1 };
    this.vm.adsDist = data.adsDistance ?? 0.24;
    // eigene Nachlade-Bewegung (ReloadStyles.js); AK-74M und Glock haben keine und laufen wie vorher
    this.rlStyle = reloadStyle(id);
    this.rlPoseS = [0, 0, 0, 0, 0, 0, 0];     // weich nachgezogene Zusatzlage des Profils
    this.rlHold = null;                          // nur zum Testen: Fortschritt des Nachladens festhalten (0..1)
    if (this.rlStyle && this.rlStyle.bones) this.vm.postAnim = () => this._rlBones();
  }

  get name() { return this.data.name; }
  get hud() { return `${this.mag} / ${this.reserve}${this.data.auto ? (this.auto ? '  AUTO' : '  EINZEL') : ''}`; }
  get speedMult() { return this.data.moveSpeedMult ?? 1; }
  get aiming() { return this.aimHeld; }
  set aiming(v) { this.aimHeld = !!v; }
  get scoped() { return !!this.data.scope && this.adsT > 0.9; }

  // Aufsaetze und Tarnung anwenden (bits: 1 Rotpunkt, 2 Daempfer, 4 Griff, 8 grosses Magazin)
  setAttachments(bits = 0, camo = 'none') {
    const d = this.data;
    if (this.pistol) bits &= ~4;
    this.att = bits; this.camo = camo || 'none';
    const m = { recoil: 1, yaw: 1, kick: 1, spread: 1, range: 1, flash: 1, sound: 1 };
    if (bits & 4) { const g = ATT_MODS.grip; m.recoil *= g.recoil; m.yaw *= g.yaw; m.kick *= g.kick; m.spread *= g.spread; }
    if (bits & 2) { const s = ATT_MODS.supp; m.recoil *= s.recoil; m.range *= s.range; m.flash = s.flash; m.sound = s.sound; }
    this.mods = m;
    this.suppressed = !!(bits & 2);
    const big = (bits & 8) ? (d.bigMag || 0) : 0;
    const old = this.magMax;
    this.magMax = d.magSize + big;
    this.mag = Math.min(this.magMax, this.mag + (this.magMax - old > 0 ? this.magMax - old : 0));
    if (this.kit) {
      const r = this.kit.apply(bits, this.camo);
      if (this.ironDrop === undefined) this.ironDrop = this.vm.adsDrop;
      this.vm.adsDrop = r.redot ? 0 : this.ironDrop;      // Rotpunkt genau in der Bildmitte, offene Kimme knapp darunter (Ziel bleibt frei)
      this.vm.adsDist = r.redot ? (d.dotDistance ?? (this.pistol ? 0.3 : 0.235)) : (d.adsDistance ?? 0.24);
    }
    return this;
  }

  onEquip() {
    this.trigger = false;
    this.buf = 0;
    if (this.anims.draw && this.vm.anim.has(this.anims.draw)) {
      const o = this.vm.anim.playOnce(this.anims.draw, { fadeIn: 0.0, fadeOut: 0.1 });
      // schnelles Ziehen: der Clip laeuft so schnell, dass er mit der Ziehzeit (drawTime) fertig ist
      if (o && o.action) { const dur = o.action.getClip().duration; const want = Math.max(0.12, (this.data.drawTime || 0.3) * 1.1); o.action.timeScale = Math.max(1, dur / want); }
    }
  }
  // Waffe wegstecken: Abzug, Zielen, Nachladen, Repetieren sofort beenden (nichts bleibt haengen)
  onHolster() {
    this.trigger = false; this.aimHeld = false; this.reloading = null; this.checking = null; this.cycle = null; this.buf = 0;
    this.adsT = 0; this.vm.ads = 0; this.game.player.aiming = false; this.vm.anim.stopOnce(0.1);
    this.vm.root.visible = true;
    if (this.rlVar && this.rlVar.once && this.rlVar.once.action) this.rlVar.once.action.timeScale = 1;
    this.rlVar = null;
    this.rlPoseS.fill(0);
    if (this.rlStyle && this.rlStyle.bones) releaseBones(this.vm);
  }

  // Eingabe-Zustand jedes Bild (Wahrheit = Maus); Flanken kommen ueber fireDown/altDown
  syncInput(left, right) { this.trigger = left; this.aimHeld = right; }

  fireDown() {
    this.trigger = true;
    if (!this.auto) this.tryFire();
    else this.tryFire();
  }
  fireUp() { this.trigger = false; }
  altDown() { this.aimHeld = true; }
  altUp() { this.aimHeld = false; }
  toggleMode() {
    if (!this.data.auto) return;
    this.auto = !this.auto;
    this.game.audio.play('dryfire', { volume: 0.35, rate: 1.5, reverb: 0 });
    this.mgr.showHud();
  }

  reload() {
    if (this.reloading || this.mag >= this.magMax || this.reserve <= 0) return;
    const empty = this.mag === 0;
    // AK: abwechselnd zwei Varianten des Magazinwechsels
    let name = empty ? this.anims.reloadEmpty : this.anims.reload;
    if (!empty && !this.rlStyle && this.anims.reloadAlt && this.vm.anim.has(this.anims.reloadAlt)) { this.altFlip = !this.altFlip; if (this.altFlip) name = this.anims.reloadAlt; }
    // jedes Nachladen etwas anders: Tempo, Kippwinkel, manchmal ein Patzer (wie unter Stress)
    const p = this.game.player;
    const stress = Math.min(1, (performance.now() / 1000 - (p.lastDamage || -99) < 4 ? 0.6 : 0) + Math.min(0.4, this.heat * 0.15));
    const slow = (this.att & 8) ? 1 / ATT_MODS.bigmag.reloadSlow : 1;
    const rate = (0.92 + Math.random() * 0.16) * (1 + stress * 0.08) * slow;
    const once = this.vm.anim.playOnce(name, { fadeIn: 0.08, fadeOut: 0.2, rate });
    this.rlVar = { roll: 0.75 + Math.random() * 0.5, yaw: (Math.random() - 0.5) * 0.6, fumble: Math.random() < 0.1 + stress * 0.12 ? 0.35 + Math.random() * 0.25 : 0, fumbleAt: 0.38 + Math.random() * 0.12, once, rate };
    const cues = (empty ? this.data.reloadEmpty : this.data.reload).map((c) => ({ ...c, done: false }));
    this.reloading = { cues, empty, name, dropped: false, explicitDrop: cues.some((c) => c.drop) };
    this.checking = null;
    this.mgr.showHud();
  }

  // Magazin pruefen: grobe Schaetzung, wie in echt (kein genaues Zaehlen)
  checkMag() {
    if (this.reloading || this.checking) return;
    const f = this.mag / this.magMax;
    const text = this.mag === 0 ? 'MAGAZIN LEER' : f > 0.85 ? 'MAGAZIN: VOLL' : f > 0.55 ? 'MAGAZIN: ÜBER DIE HÄLFTE' : f > 0.3 ? 'MAGAZIN: ETWA HALB' : 'MAGAZIN: FAST LEER';
    this.checking = { t: 0, dur: 1.1, text, shown: false };
    this.game.audio.play(this._rl('magout'), { volume: 0.25, rate: 1.3, reverb: 0.05, offset: 0 });
  }
  // Nachladeklang je Waffenart (AK-Aufnahmen fuer Langwaffen, Glock fuer Pistolen)
  _rl(kind) { const s = reloadSet(this.id); return kind === 'magout' ? (s === 'ak' ? 'ak_reload' : 'g17_magout') : (s === 'ak' ? 'ak_charge' : 'g17_slide'); }

  // leeres/altes Magazin faellt physikalisch aus der Waffe
  _dropMag() {
    const g = this.game;
    const P = g.physics;
    const pos = new THREE.Vector3();
    if (!this.vm.socketWorld('eject', pos)) g.engine.camera.getWorldPosition(pos);
    const cam = g.engine.camera;
    const down = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 1).negate();
    const fwd = cam.getWorldDirection(new THREE.Vector3());
    pos.addScaledVector(down, 0.12).addScaledVector(fwd, this.pistol ? -0.02 : 0.05);
    if (!Firearm.magMat) Firearm.magMat = new THREE.MeshStandardMaterial({ color: 0x1b1a18, roughness: 0.55, metalness: 0.6 });
    const real = this.vm.dropMag;
    const sz = this.vm.dropSize;        // echte Groesse (Meter) des Magazinmodells
    let mesh, geo = null, half;
    if (real) {
      mesh = real.clone();
      half = sz ? [Math.max(0.008, sz.x / 2), Math.max(0.03, sz.y / 2), Math.max(0.012, sz.z / 2)] : [0.016, 0.1, 0.04];
    } else {
      geo = new THREE.BoxGeometry(0.024, 0.125, 0.034);
      mesh = new THREE.Mesh(geo, Firearm.magMat);
      half = [0.012, 0.062, 0.017];
    }
    mesh.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    // grosse Magazine (Trommel) steckten beim Start in Wand oder Koerper und wurden hochgeschleudert: kleinerer Koerper,
    // tiefer starten und nie durch eine Wand vor der Kamera
    half = half.map((h) => Math.min(h, 0.085) * 0.8);
    pos.addScaledVector(down, Math.max(0, half[1] - 0.05));
    const eye = cam.getWorldPosition(new THREE.Vector3()), to = pos.clone().sub(eye), len = to.length();
    const wall = P.ray(eye, to.normalize(), len + 0.12, { filter: G.WORLD });
    if (wall) pos.copy(eye).addScaledVector(to, Math.max(0.1, wall.distance - 0.14));
    mesh.position.copy(pos);
    mesh.quaternion.copy(cam.quaternion);
    g.engine.scene.add(mesh);
    const big = real && sz ? Math.max(sz.x, sz.y, sz.z) > 0.15 : false;
    const { body } = P.addDynamic(mesh, P.R.ColliderDesc.cuboid(half[0], half[1], half[2]), { mass: big ? 0.33 : 0.12, restitution: 0.25, friction: 0.7,
      member: G.DEBRIS, filter: G.WORLD | G.DYNAMIC, ccd: true, surface: 'metal' });
    const pv = g.player.vel;
    body.setLinvel({ x: pv.x + down.x * 1.2, y: pv.y + down.y * 1.2, z: pv.z + down.z * 1.2 }, true);
    body.setAngvel({ x: (Math.random() - 0.5) * 6, y: (Math.random() - 0.5) * 4, z: (Math.random() - 0.5) * 6 }, true);
    setTimeout(() => g.audio.play('casing', { pos: mesh.position.clone(), volume: 0.6, rate: big ? 0.45 : 0.6, maxDist: 25, reverb: 0.1 }), 420);
    setTimeout(() => { P.removeBody(body); mesh.removeFromParent(); if (geo) geo.dispose(); }, 25000);
  }

  // Schuss ausloesen, wenn moeglich; sonst kurz merken (nur Sperren, die bald enden)
  tryFire() {
    const t = performance.now() / 1000;
    const p = this.game.player;
    const hold = p.fireHoldTime || 0.28;
    if (this.mgr.lowered()) { this.buf = t + BUF; return false; }
    // Sprint: Schiessen beendet den Sprint, nach einer kurzen Zeit (je Waffe) geht der erste Schuss
    if (p.sprinting || this.sprintT > 0) { p.fireHold = hold; this.buf = t + Math.max(BUF, this.sprintT + 0.15); return false; }
    if (this.reloading) { this.buf = t + 0.12; return false; }
    if (this.cycle || t < this.nextShot) { this.buf = t + BUF; return false; }
    this.buf = 0;
    if (this.mag <= 0) {
      this.game.audio.play(this.data.sounds.dry, { volume: 0.6, reverb: 0.05 });
      this.trigger = false;
      this.nextShot = t + 0.25;
      return false;
    }
    // Schussabstand aufsummieren statt ab jetzt neu zu zaehlen: bei wenig Bildern pro Sekunde bleibt die Feuerrate (U/min) richtig
    const iv = 60 / this.data.rpm;
    this.nextShot = t - this.nextShot < iv * 0.9 && this.nextShot > 0 ? this.nextShot + iv : t + iv;
    this.mag--;
    p.fireHold = hold;
    this.shoot();
    this.mgr.showHud();
    return true;
  }

  shoot() {
    const g = this.game;
    const p = g.player;
    const d = this.data;
    const M = this.mods;
    // Animation + Ton
    this.vm.anim.playOnce(this.anims.fire, { fadeIn: 0.0, fadeOut: 0.1, rate: this.data.auto ? 1.25 : 1 });
    playShot(g.audio, this.id, { supp: this.suppressed, indoor: p.indoor, volume: 1 });
    if (!this.suppressed) p.lastMuzzle = performance.now() / 1000;
    // Rueckstoss nach festem Muster (je Waffe): Hochschlag + Seitenweg, dazu ein kleines Zittern. Beim Zielen etwas weniger.
    const adsK = 1 - this.adsT * 0.2;
    const now = performance.now() / 1000;
    // erster Schuss einer Salve: exakt (kein Zufall bei Streuung und Rueckstoss), solange man ruhig steht oder zielt
    const first = this.patI < 0.5 && this.heat < 0.15 && now - (this.lastShotT || 0) > 0.3;
    const still = this.adsT > 0.5 || (p.speedH < 1.5 && p.grounded);
    const exact = first && still;
    this.lastShotT = now;
    const pt = pat(d.pattern, Math.floor(this.patI));
    this.patI += 1;
    const jit = () => (exact ? 0 : Math.random() * 2 - 1);
    const pitchDeg = d.recoilPitchDeg * pt.p * M.recoil * adsK * (1 + this.heat * 0.1) * (1 + jit() * 0.07);
    const yawKick = (pt.y * d.recoilYawDeg + jit() * d.recoilYawDeg * 0.12) * M.yaw * adsK;
    p.addRecoil(pitchDeg, yawKick, d.recoilRecover);
    // Waffe springt sichtbar nach hinten und federt zurueck (Feder in Viewmodel.js)
    this.vm.kick(d.kickBack * 1.45 * M.kick * (0.94 + Math.random() * 0.12), d.recoilPitchDeg * 0.045 * (1 - this.adsT * 0.4), yawKick * 0.008);
    p.addPunch(0, 0, jit() * d.recoilPitchDeg * 6 * M.recoil);   // Kamera rollt kurz
    const heavy = this.id === 'ak74m' || d.cls === 'lmg' || d.cls === 'sniper' || d.cls === 'shotgun' || this.id === 'deagle';
    p.addShake((heavy ? 0.34 : 0.26) * (this.suppressed ? 0.8 : 1));
    if (g.dust) g.dust.blast(muzzleWorld(this.vm), g.engine.camera.getWorldDirection(new THREE.Vector3()), (heavy ? 1.2 : 0.9) * (this.suppressed ? 0.5 : 1));
    const bk = g.engine.bodycam.u.uKick; bk.value = Math.min(1.2, bk.value + (heavy ? 0.75 : 0.55) * (1 - this.adsT * 0.4));
    this.heat = Math.min(4, this.heat + 0.6);

    // Muendungsfeuer + Rauch + Huelse
    const muzzle = new THREE.Vector3(), mdir = new THREE.Vector3();
    this.vm.socketWorld('muzzle', muzzle, mdir);
    g.fx.muzzleFlash(muzzle, mdir, this.vm, (heavy ? 1.6 : 1.3) * M.flash);
    const ej = new THREE.Vector3(), ejDir = new THREE.Vector3();
    this.vm.socketWorld('eject', ej, ejDir);
    const right = new THREE.Vector3().setFromMatrixColumn(g.engine.camera.matrixWorld, 0);
    const up = new THREE.Vector3().setFromMatrixColumn(g.engine.camera.matrixWorld, 1);
    // Repetierer: Huelse kommt erst beim Durchladen
    if (!d.bolt) {
      const vel = right.multiplyScalar(2.2 + Math.random() * 1.6).addScaledVector(up, 1.5 + Math.random() * 1.0).add(p.vel.clone().multiplyScalar(0.9));
      g.fx.casing(ej, vel, d.casing);
    } else this.cycle = { t: 0, dur: Math.min(1.15, 60 / d.rpm * 0.88), anim: false, snd: false, casing: false };

    // Strahl: Kamera + Streuung
    const cam = g.engine.camera;
    cam.getWorldPosition(_o);
    cam.getWorldDirection(_d);
    // freies Zielen: Kugel fliegt dorthin, wohin die Waffe zeigt
    if (p.aimOff && (p.aimOff.x || p.aimOff.y)) {
      const upv = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 1), rt = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0);
      const cf = p.camFollow || { x: 0, y: 0 };
      _d.applyAxisAngle(upv, p.aimOff.x - cf.x).applyAxisAngle(rt, p.aimOff.y - cf.y);
    }
    const moveSpread = Math.min(1, p.speedH / 4) * d.moveSpreadDeg * (p.sliding ? 0.55 : 1);     // im Rutschen liegt die Waffe ruhiger
    const base = (THREE.MathUtils.lerp(d.hipSpreadDeg, d.adsSpreadDeg, this.adsT) + moveSpread * (1 - this.adsT * 0.6) + this.heat * 0.25 + (p.grounded ? 0 : 3)) * M.spread;
    const sf = exact ? (this.adsT > 0.5 ? 0 : 0.25) : first ? 0.6 : 1;     // erster Schuss: beim Zielen gerade, aus der Huefte fast gerade
    const spread = base * DEG * Math.sqrt(Math.random()) * sf;
    const ang = Math.random() * Math.PI * 2;
    const ax = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0);
    const ay = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 1);
    _d.addScaledVector(ax, Math.cos(ang) * Math.tan(spread)).addScaledVector(ay, Math.sin(ang) * Math.tan(spread)).normalize();
    this.mgr.fire(_o.clone(), _d.clone(), d, this.id, { range: (d.range || 120) * M.range });
  }

  // Zusatzbewegung von Verschluss/Magazin nach dem Clip (Viewmodel.postAnim)
  _rlBones() {
    const r = this.reloading;
    if (!r) { releaseBones(this.vm); return; }
    if (this.vm.anim.onceName !== r.name) return;
    applyBones(this.rlStyle, this.vm, this.vm.anim.onceProgress, r.empty);
  }

  update(dt, active) {
    if (!active) return;
    const d = this.data;
    const p = this.game.player;
    const t = performance.now() / 1000;
    // Rueckstoss-Muster faellt zurueck, wenn man nicht schiesst
    if (t - (this.lastShotT || 0) > 0.12) this.patI = Math.max(0, this.patI - dt * (d.auto ? 7 : 4));
    // Sprint-zu-Schuss
    if (p.sprinting) this.sprintT = d.sprintToFire ?? 0.2;
    else this.sprintT = Math.max(0, this.sprintT - dt);
    // Repetieren (Durchladen nach jedem Schuss): Verschluss zurueck und vor, Huelse fliegt, Zielen kurz unterbrochen
    const cyc = this.cycle;
    if (cyc) {
      cyc.t += dt;
      if (!cyc.anim && cyc.t > 0.26) { cyc.anim = true; this.vm.anim.playOnce(this.anims.fire, { fadeIn: 0.05, fadeOut: 0.12, rate: 0.42 }); }
      if (!cyc.snd && cyc.t > 0.42) { cyc.snd = true; this.game.audio.play('ak_charge', { volume: 0.55, rate: 1.15, reverb: 0.1 }); this.vm.kick(0.012, 0.02, 0); }
      if (!cyc.casing && cyc.t > 0.46) {
        cyc.casing = true;
        const ej = new THREE.Vector3();
        this.vm.socketWorld('eject', ej);
        const right = new THREE.Vector3().setFromMatrixColumn(this.game.engine.camera.matrixWorld, 0);
        const upv = new THREE.Vector3().setFromMatrixColumn(this.game.engine.camera.matrixWorld, 1);
        this.game.fx.casing(ej, right.multiplyScalar(1.8).addScaledVector(upv, 1.3).add(p.vel.clone().multiplyScalar(0.9)), d.casing);
      }
      if (cyc.t >= cyc.dur) this.cycle = null;
    }
    // Zielen (gemerkt: bleibt gedrueckt, auch wenn kurz nicht moeglich)
    const cycBlock = this.cycle && this.cycle.t < this.cycle.dur * 0.7;
    const canAim = this.aimHeld && !this.reloading && !p.sprinting && !this.mgr.lowered() && !cycBlock && !this.checking;
    // schneller rein, noch schneller raus
    this.adsT = THREE.MathUtils.clamp(this.adsT + (canAim ? 1 : -1.35) * dt / (d.adsTime || 0.2), 0, 1);
    const k = 1 - (1 - this.adsT) * (1 - this.adsT);       // kommt schnell hin und bremst am Ende (Anlegen wirkt direkter als bei Smoothstep)
    this.vm.ads = k;
    p.aiming = this.adsT > 0.5;
    this.mgr.fov = 1 - (1 - (d.adsFov || 0.8)) * k;
    // Zielfernrohr: Waffe im Bild ausblenden, solange man hindurchschaut
    if (d.scope) this.vm.root.visible = !(this.adsT > 0.93);
    this.heat = Math.max(0, this.heat - dt * 3.5);
    // gemerkter Klick / Dauerfeuer
    if (this.buf > 0) {
      if (t > this.buf) this.buf = 0;
      else if (!this.reloading) this.tryFire();
    }
    if (this.trigger && this.auto) { for (let n = 0; n < 3 && this.trigger && this.tryFire() && t >= this.nextShot; n++); }
    // Nachladen: Tonmarken + Munition
    if (this.reloading) {
      const hv = this.rlVar;
      if (this.rlHold != null && hv && hv.once && hv.once.action) { hv.once.action.timeScale = 1e-5; hv.once.action.time = this.rlHold * hv.once.action.getClip().duration; }
      const prog = this.vm.anim.onceName === this.reloading.name ? this.vm.anim.onceProgress : 1;
      for (const c of this.reloading.cues) {
        if (!c.done && prog >= c.t) {
          c.done = true;
          if (c.sound) this.game.audio.play(c.sound, { volume: c.volume ?? 0.75, reverb: 0.15, ...(c.rate ? { rate: c.rate } : {}) });
          // Zusatzmarken (Profile): Stoss der Waffe, Kamera-Wackeln, Ruck
          if (c.kick) this.vm.kick(c.kick[0], c.kick[1], c.kick[2] || 0);
          if (c.shake) p.addShake(c.shake);
          if (c.punch) p.addPunch(c.punch[0], c.punch[1], c.punch[2]);
          // altes Magazin faellt beim ersten Griff zu Boden (mit Marke "drop": genau dann, wenn es im Clip die Waffe verlaesst)
          const first = c === this.reloading.cues[0];
          const rl = this.reloading;
          if (!rl.dropped && (c.drop || (!rl.explicitDrop && ((c.sound || '').includes('magout') || (!this.pistol && first))))) { rl.dropped = true; this._dropMag(); }
          if (c.event === 'refill') {
            const need = this.magMax - this.mag;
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
    const sty = this.rlStyle, sp = this.rlPoseS;
    let spT = null;
    if (this.reloading) {
      const prog = this.vm.anim.onceName === this.reloading.name ? this.vm.anim.onceProgress : 1;
      if (sty) spT = sty.poseAt(Math.min(1, prog), this.reloading.empty, sty.tmp);
      else tilt = Math.sin(Math.min(1, prog) * Math.PI) ** 0.7;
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
          if (v.fumbling <= 0) { v.fumble = 0; v.once.action.timeScale = v.rate * 1.1; this.game.audio.play(this._rl('magout'), { volume: 0.3, rate: 1.4, reverb: 0.05 }); }
        }
      }
      // Tempo-Verlauf des Profils (nicht waehrend eines Patzers: der haelt den Clip an)
      if (sty && v && v.once && v.once.action && !(v.fumbling > 0) && this.rlHold == null) v.once.action.timeScale = v.rate * sty.speed(Math.min(1, prog), this.reloading.empty);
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
    const long = !this.pistol;
    this.vm.extraRot.set(-T * 0.12, T * (0.06 + V.yaw * 0.1), T * (long ? 0.42 : 0.3) * V.roll);
    this.vm.extraPos.set(-T * 0.02, -T * 0.025, T * 0.02);
    p.reloadLook = T;
    // Profil: Lage weich nachziehen (zurueck auf null, sobald das Nachladen vorbei oder abgebrochen ist)
    if (sty) {
      const kk = Math.min(1, dt * 16);
      for (let i = 0; i < 7; i++) sp[i] += ((spT ? spT[i] : 0) - sp[i]) * kk;
      this.vm.extraPos.x += sp[0]; this.vm.extraPos.y += sp[1]; this.vm.extraPos.z += sp[2];
      this.vm.extraRot.x += sp[3]; this.vm.extraRot.y += sp[4] * (1 + V.yaw * 1.2); this.vm.extraRot.z += sp[5] * V.roll;
      p.reloadLook = T + sp[6];
    }
    // Grundschleife: Stehen, Gehen, Rennen
    if (!this.vm.anim.busy) {
      let name = this.anims.idle, rate = 1;
      if (p.sprinting && this.anims.run) { name = this.anims.run; rate = 1.0; }
      else if (p.speedH > 0.4 && p.grounded && this.adsT < 0.5 && !p.sliding) { name = this.anims.walk; rate = THREE.MathUtils.clamp(p.speedH / 2.4, 0.5, 1.6); }
      this.vm.anim.setLoop(name, { fade: 0.25, rate });
    }
    // Pistole beim Sprinten seitlich wegnehmen (das Rig hat keinen Renn-Clip)
    this.vm.lowerTarget = (p.sprinting && !this.anims.run) || this.mgr.lowered() ? 1 : 0;
  }
}
