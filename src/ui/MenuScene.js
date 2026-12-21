import * as THREE from 'three';
import { WEAPON_IDS } from '../shared/Room.js';
import { Kit } from '../weapons/Attachments.js';
import { toModel } from '../weapons/GunModels.js';

// Hintergrund des Hauptmenues: ein Soldat steht auf der geladenen Karte, die Kamera faehrt je nach Seite weich mit.
// In der Ausruestung verschwindet die Figur, dafuer haengt die gewaehlte Waffe gross und drehbar im Bild.
// Kein eigenes Licht: es leuchtet das Lampenlicht der Karte (neue Lichter wuerden alle Shader neu bauen).

// Standplatz je Karte in Weltkoordinaten, immer neben einer Laterne: [x, z, Hoehe, Richtung zur Kamera (Grad, 0 = -z, 180 = +z, -90 = +x)]
const SPOT = { hof: [-12.4, 20.2, 0, -90], ruine: [-0.4, 16.2, 0, 180], bahnhof: [-8.2, 22.4, 0, 180] };
const DREH = 0.62;                    // Figur leicht seitlich, damit man die Waffe sieht
const FOV = 40;
const SEITE = {                       // Kamera relativ zur Figur: [Abstand, Hoehe, seitlich, Blickhoehe]; seitlich > 0 = Figur steht rechts im Bild
  play: [3.1, 1.32, 1.02, 1.12], servers: [2.5, 1.5, 1.35, 1.32], career: [2.2, 1.55, 1.25, 1.42], gear: [1.75, 1.36, 0.0, 1.27],
};
const ID = -90;
const _t = new THREE.Vector3(), _l = new THREE.Vector3();

export class MenuScene {
  constructor(game) {
    this.game = game;
    this.pos = new THREE.Vector3(); this.look = new THREE.Vector3();
    this.mx = 0; this.my = 0; this.sx = 0; this.sy = 0;
    this.view = 'play'; this.snap = true;
    this.gun = null; this.gunId = null; this.spin = 0; this.spinV = 0; this.tilt = 0; this.enter = 1; this.auto = 0;
    addEventListener('pointermove', (e) => {
      this.mx = e.clientX / Math.max(1, innerWidth) * 2 - 1; this.my = e.clientY / Math.max(1, innerHeight) * 2 - 1;
      if (this.drag) { this.spinV = e.movementX * 0.011; this.spin += this.spinV; this.tilt = THREE.MathUtils.clamp(this.tilt + e.movementY * 0.006, -0.7, 0.7); this.auto = -2.5; }
    });
    addEventListener('pointerup', () => { this.drag = false; });
  }

  _place() {
    const M = this.game.level.M, s = (M.MENU_SPOT || SPOT[this.game.level.mapId] || SPOT.ruine);
    this.base = new THREE.Vector3(s[0], s[2], s[1]);
    const h = this.game.physics.ray(new THREE.Vector3(this.base.x, s[2] + 1.6, this.base.z), new THREE.Vector3(0, -1, 0), 3);
    if (h) this.base.y = h.point.y;
    this.yaw = s[3] * Math.PI / 180;
    this.fwd = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    this.right = new THREE.Vector3(-this.fwd.z, 0, this.fwd.x);
  }

  setView(v) { this.view = v; }

  _figure(on) {
    const A = this.game.avatars;
    if (on && !this.fig) { this.fig = A._make(ID, 'A'); this.fig.setInfo('', null, false, 0); this.fig.bandMat.color.set(0x4c9dff).multiplyScalar(0.3); }
    const f = this.fig;
    if (!f) return;
    if (!on) { if (f.alive) f.hide(); return; }
    const w = Math.max(0, WEAPON_IDS.indexOf(this.game.progress.loadout.primary));
    if (!f.alive) { f.w = w; f.spawn(this.base, this.yaw + DREH); f.st = 0; f.fl = 0; }
    if (f.w !== w) f._switch(w);
    f.tgt.copy(this.base); f.tYaw = this.yaw + DREH + this.sx * -0.06; f.tPitch = 0; f.hasTgt = true;
  }

  // Waffe fuer die Ausruestung: Modell aus der Hand-Fassung, Aufsaetze und Tarnung wie im Spiel
  async showWeapon(id, att = 0, camo = 'none') {
    const key = id;
    this.want = key; this.wantAtt = att; this.wantCamo = camo;
    if (this.gunId !== key) {
      const W = this.game.weapons, m = await W.gunModel(id).catch(() => null);
      if (this.want !== key || !m) return;
      if (this.gun) this.gun.removeFromParent();
      const g = this.gun = new THREE.Group(), inner = new THREE.Group();
      const Q = new THREE.Matrix4().makeBasis(m.frame.R, m.frame.U, m.frame.L.clone().negate()).transpose();   // Modell -> x rechts, y oben, -z vorn
      const list = m.meshes.map((q) => { const o = new THREE.Mesh(q.geometry, q.material); o.matrix.copy(q.matrix); o.matrix.decompose(o.position, o.quaternion, o.scale); o.frustumCulled = false; inner.add(o); return o; });
      inner.applyMatrix4(Q);
      inner.updateMatrixWorld(true);
      const bb = new THREE.Box3().setFromObject(inner), c = bb.getCenter(new THREE.Vector3());
      this.len = bb.max.z - bb.min.z;
      // Aufsaetze: gleicher Baukasten wie in der Hand, nur ohne Knochen
      let S = {};
      try { const file = await W._modelFile(id); S = file.scene.userData.sockets || {}; } catch (e) { /* AK und Glock haben keine Punkte im Modell */ }
      const at = (k) => (S[k] ? toModel(S[k]) : null);
      const pistol = m.kind === 'pistol';
      const top = m.frame.U.clone().multiplyScalar(0.088).addScaledVector(m.frame.L, 0.05);
      const anchors = { muzzle: at('muzzle') || m.muzzle, rail: at('rail') || (pistol ? null : top), under: at('under') || (m.fore ? m.fore.clone() : null) };
      this.kit = new Kit(this.game, { root: inner, sockets: {} }, { bones: { body: inner }, frame: { L: m.frame.L, U: m.frame.U, R: m.frame.R, k: 1 }, anchors, kind: m.kind, gunMeshes: list, magMeshes: [] });
      inner.position.sub(c);
      g.add(inner);
      g.visible = false;
      this.game.engine.scene.add(g);
      this.gunId = key; this.enter = 0; this.spin = -0.9; this.spinV = 0; this.tilt = 0; this.auto = 0;
    }
    try { this.kit.apply(this.wantAtt & 7, this.wantCamo); } catch (e) { console.warn('[Menue-Waffe]', e); }
    if (this.game.turbo && !this.game.turbo.pbr) this.game.turbo.apply(this.gun, true);
  }

  startDrag() { if (this.view === 'gear') this.drag = true; }

  // Menue verlassen: alles wegraeumen, das Spiel stellt Sichtfeld und Kamera selbst wieder ein
  leave() {
    this._figure(false);
    if (this.gun) this.gun.visible = false;
    this.snap = true; this.drag = false;
    this.game.engine.fovMult = 1;
  }

  update(dt) {
    if (!this.base || this.map !== this.game.level.mapId) { this.map = this.game.level.mapId; this._place(); this.snap = true; }
    const g = this.game, cam = g.engine.camera, gear = this.view === 'gear';
    const s = SEITE[this.view] || SEITE.servers;
    this.sx += (this.mx - this.sx) * (1 - Math.exp(-3 * dt)); this.sy += (this.my - this.sy) * (1 - Math.exp(-3 * dt));
    const br = Math.sin(performance.now() / 2600) * 0.012;                      // ruhiges Atmen der Kamera
    // Kamera steht vor der Figur und blickt an ihr vorbei, die Figur steht dadurch rechts im Bild
    _t.copy(this.base).addScaledVector(this.fwd, s[0]).addScaledVector(this.right, this.sx * 0.1); _t.y += s[1] + br - this.sy * 0.05;
    _l.copy(this.base).addScaledVector(this.right, s[2]); _l.y += s[3];
    const k = this.snap ? 1 : 1 - Math.exp(-4.2 * dt);
    this.pos.lerp(_t, k); this.look.lerp(_l, k); this.snap = false;
    cam.position.copy(this.pos); cam.up.set(0, 1, 0); cam.lookAt(this.look);
    g.engine.fovMult = FOV / g.engine.baseFov;
    g.engine.updateFrustum();
    const wc = g.weapons.current; if (wc) wc.vm.group.visible = false;
    if (g.body && g.body.visible) g.body.visible.root.visible = false;
    this._figure(!gear);
    if (this.fig && this.fig.alive) this.fig.update(dt);
    if (this.gun) {
      this.gun.visible = gear;
      if (gear) {
        this.enter = Math.min(1, this.enter + dt / 0.55);
        const e = 1 - Math.pow(1 - this.enter, 3);                              // schnell herein, weich ausrollen
        if (!this.drag) { this.spinV *= Math.exp(-3 * dt); this.spin += this.spinV; this.auto = Math.min(1, this.auto + dt); if (this.auto > 0) this.spin += dt * 0.22 * this.auto; this.tilt *= Math.exp(-0.8 * dt); }
        const fit = Math.min(1.5, 0.86 / Math.max(0.2, this.len));              // Pistolen groesser zeigen, lange Waffen passend
        this.gun.position.copy(this.base).addScaledVector(this.right, (1 - e) * 0.5); this.gun.position.y += 1.4;
        this.gun.scale.setScalar(fit);
        this.gun.rotation.set(0, 0, 0);
        this.gun.rotation.order = 'YXZ';
        this.gun.rotation.y = this.yaw + Math.PI / 2 + this.spin + (1 - e) * 1.2;
        this.gun.rotation.z = this.tilt;
      }
    }
  }
}
