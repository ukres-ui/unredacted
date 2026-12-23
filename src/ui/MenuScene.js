import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Kit } from '../weapons/Attachments.js';
import { toModel } from '../weapons/GunModels.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { FigureAnim } from '../core/FigureAnim.js';
import { Outfit } from '../net/Outfit.js';
import { PLAYER_COLORS } from '../shared/Room.js';

// Waffen-Studio der Ausruestung: eigene kleine Leinwand mit eigenem Licht, damit die Waffe scharf und sauber beleuchtet
// aussieht, egal welche Karte und Grafikstufe laeuft. Zeichnet nur, solange die Ausruestung offen ist.
const DEG = Math.PI / 180;

export class MenuScene {
  constructor(game) {
    this.game = game;
    this.view = 'play';
    this.gun = null; this.gunId = null; this.spin = 0; this.spinV = 0; this.tilt = 0; this.enter = 1; this.auto = 0;
    addEventListener('pointermove', (e) => {
      if (!this.drag) return;
      this.spinV = e.movementX * 0.011; this.spin += this.spinV;
      this.tilt = THREE.MathUtils.clamp(this.tilt + e.movementY * 0.006, -0.7, 0.7); this.auto = -2.5;
    });
    addEventListener('pointerup', () => { this.drag = false; });
  }

  setView(v) { this.view = v; }
  // true: das Szenenbild deckt alles ab, die 3D-Welt dahinter muss nicht gezeichnet werden (spart Strom und Waerme)
  get covers() { return !!this.game._menuBenchDone; }

  _studio() {
    if (this.r) return;
    const c = this.canvas = document.getElementById('gunstage');
    const r = this.r = new THREE.WebGLRenderer({ canvas: c, alpha: true, antialias: true, powerPreference: 'high-performance' });
    r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.15;
    const s = this.s = new THREE.Scene();
    const pm = new THREE.PMREMGenerator(r);
    s.environment = pm.fromScene(new RoomEnvironment(), 0.03).texture; s.environmentIntensity = 0.42;
    pm.dispose();
    const L = (col, i, x, y, z) => { const l = new THREE.DirectionalLight(col, i); l.position.set(x, y, z); s.add(l); };
    L(0xffffff, 2.6, 1.5, 3, 2.5);          // Hauptlicht von vorn oben
    L(0x6fb1ff, 3.2, -2.5, 1.2, -2.5);      // blaue Kante von hinten
    L(0xffffff, 1.6, 2.5, 2, -2);
    this.cam = new THREE.PerspectiveCamera(26, 1, 0.05, 20);
    this.w = 0;
  }

  _size() {
    const c = this.canvas, w = c.clientWidth, h = c.clientHeight, dpr = Math.min(1.5, devicePixelRatio || 1);
    if (!w || !h || (this.w === w && this.h === h)) return;
    this.w = w; this.h = h;
    this.r.setPixelRatio(dpr); this.r.setSize(w, h, false);
    this.cam.aspect = w / h; this.cam.updateProjectionMatrix();
  }

  // Modell aus der Hand-Fassung, Aufsaetze und Tarnung wie im Spiel
  async showWeapon(id, att = 0, camo = 'none', vis = null, engr = '') {
    this.want = id; this.wantAtt = att; this.wantCamo = camo; this.wantVis = vis; this.wantEngr = engr;
    this.setMode('weapon');
    if (this.fig) this.fig.holder.visible = false;
    if (this.gun) this.gun.visible = true;
    this._studio();
    if (this.gunId !== id) {
      const W = this.game.weapons, m = await W.gunModel(id).catch(() => null);
      if (this.want !== id || !m) return;
      let S = {};
      try { const file = await W._modelFile(id); S = file.scene.userData.sockets || {}; } catch (e) { /* AK und Glock haben keine Punkte im Modell */ }
      if (this.want !== id) return;
      if (this.gun) this.gun.removeFromParent();
      const g = this.gun = new THREE.Group(), inner = new THREE.Group();
      const Q = new THREE.Matrix4().makeBasis(m.frame.R, m.frame.U, m.frame.L.clone().negate()).transpose();   // Modell -> x rechts, y oben, -z vorn
      const list = m.meshes.map((q) => { const o = new THREE.Mesh(q.geometry, q.material); o.userData.role = q.role || ''; q.matrix.decompose(o.position, o.quaternion, o.scale); o.frustumCulled = false; inner.add(o); return o; });
      inner.applyMatrix4(Q);
      inner.updateMatrixWorld(true);
      const bb = new THREE.Box3().setFromObject(inner), c = bb.getCenter(new THREE.Vector3());
      this.len = bb.max.z - bb.min.z;
      const at = (k) => (S[k] ? toModel(S[k]) : null);
      const pistol = m.kind === 'pistol';
      const top = m.frame.U.clone().multiplyScalar(0.088).addScaledVector(m.frame.L, 0.05);
      const anchors = { muzzle: at('muzzle') || m.muzzle, rail: at('rail') || (pistol ? null : top), under: at('under') || (m.fore ? m.fore.clone() : null) };
      this.kit = new Kit(this.game, { root: inner, sockets: {} }, { bones: { body: inner }, frame: { L: m.frame.L, U: m.frame.U, R: m.frame.R, k: 1 }, anchors, kind: m.kind, gunMeshes: list, magMeshes: list.filter((o) => o.userData.role === 'mag') });
      inner.position.sub(c);
      g.add(inner); this.s.add(g);
      this.gunId = id; this.enter = 0; this.spin = 0; this.spinV = 0; this.tilt = 0; this.auto = -1.5;
    }
    try { this.kit.setVisual(this.wantVis, this.wantEngr); this.kit.apply(this.wantAtt & 7, this.wantCamo); } catch (e) { console.warn('[Menue-Waffe]', e); }
    this._clean();
  }

  // Materialien ohne die Licht-Zusaetze der Karte (Turbo.js): dieselben Texturen, normales Licht
  _clean() {
    const C = this.mats || (this.mats = new Map());
    this.gun.traverse((o) => {
      if (!o.isMesh || !o.material || o.material.userData.studio) return;
      let m = C.get(o.material);
      if (!m) {
        m = o.material.clone();
        if (o.material.userData.turboPre && o.material.onBeforeCompile) { m.onBeforeCompile = o.material.onBeforeCompile; m.customProgramCacheKey = o.material.customProgramCacheKey; }
        m.userData.studio = true; if (m.envMapIntensity !== undefined) m.envMapIntensity = 1;
        C.set(o.material, m);
      }
      o.material = m;
    });
  }

  startDrag() { if (this.view === 'gear') this.drag = true; }
  leave() { this.drag = false; }

  update(dt) {
    if (this.view === 'gear' && this.cmode && this.r && this.fig) { this._updateChar(dt); return; }
    if (this.view !== 'gear' || !this.gun || !this.r || this.cmode) return;
    this._size();
    this.enter = Math.min(1, this.enter + dt / 0.5);
    const e = 1 - Math.pow(1 - this.enter, 3);                                  // schnell herein, weich ausrollen
    if (!this.drag) {
      this.spinV *= Math.exp(-3 * dt); this.spin += this.spinV;
      this.auto = Math.min(1, this.auto + dt);
      if (this.auto > 0) this.spin += (Math.sin(performance.now() / 3400) * 0.3 - this.spin) * (1 - Math.exp(-0.9 * dt));   // pendelt ruhig um die Seitenansicht
      this.tilt *= Math.exp(-0.8 * dt);
    }
    const G = this.gun, cam = this.cam;
    const half = Math.tan(cam.fov * DEG / 2) * 3, wide = half * cam.aspect * 2;
    G.scale.setScalar(Math.min(wide * 0.9 / this.len, 3.6));                      // lange Waffen passend, Pistolen groesser
    G.rotation.set(this.tilt, 0, 0, 'XYZ');
    G.rotation.y = Math.PI / 2 * -1 + this.spin + (1 - e) * 0.9;
    G.position.set((1 - e) * 0.35, 0, 0);
    cam.position.set(0, 0.12, 3); cam.lookAt(0, 0, 0);
    this.r.render(this.s, cam);
  }

  // ------------------------------------------------------------------ Charakter-Studio (grosse Figur, frei drehbar)
  setMode(m) {
    const c = m === 'char';
    if (this.cmode === c) return;
    this.cmode = c;
    const menu = document.getElementById('menu');
    if (menu) { if (c) menu.dataset.cs = 'char'; else delete menu.dataset.cs; }
  }
  async showCharacter(outfit) {
    this._studio();
    this.setMode('char');
    this.want = null;                       // laufende Waffenladung verwerfen
    if (this.gun) this.gun.visible = false;
    if (!this.fig) await this._buildFigure();
    if (!this.cmode || !this.fig) return;
    this.fig.holder.visible = true;
    this.charSet(outfit);
  }
  leaveCharacter() { if (this.fig) this.fig.holder.visible = false; if (this.gun) this.gun.visible = true; this.setMode('weapon'); }
  async _buildFigure() {
    const kit = this.game.avatars && this.game.avatars.kits && this.game.avatars.kits.A;
    if (!kit) return;
    // Studio zeigt immer die volle Figur, auch wenn das Spiel die leichte nimmt (hier steht nur eine)
    const full = kit.lite ? await this.game.assets.gltf('assets/models/enemy_operator.glb') : kit.gltf;
    if (this.fig) return;
    const model = SkeletonUtils.clone(full.scene), hi = [];
    model.traverse((o) => {
      if (!o.isMesh) return;
      o.material = o.material.clone();
      if (o.material.transmission > 0) { o.material.transmission = 0; o.material.transparent = true; }
      o.frustumCulled = false; hi.push(o);
    });
    const tilt = new THREE.Group(); tilt.add(model);
    const root = new THREE.Group(); root.add(tilt);
    const holder = new THREE.Group(); holder.add(root); this.s.add(holder);
    const anim = new FigureAnim(model, root, tilt, kit, 7);
    anim.restPose();
    const fig = { model, hiMeshes: hi, loMeshes: [], bones: anim.B, holder, root, anim, I: { vx: 0, vz: 0, eyaw: 0, st: 0, fl: 0, air: false, armed: false, long: false, pitch: 0, lean: 0, barrel: null } };
    fig.outfit = new Outfit(fig, { band: true, bandDefault: PLAYER_COLORS[0] });
    this.fig = fig;
    this.cspin = 0.5; this.cspinV = 0; this.cty = 1.0; this.cdist = 4.4; this.ctyT = 1.0; this.cdistT = 4.4; this.cauto = 0;
    this.cplate = null;
  }
  charSet(outfit) { if (this.fig) this.fig.outfit.set(outfit, { team: null }); }
  // Kamera zu einem Platz: 'all' oder Platz-Nummer
  charFocus(kind) {
    const F = { head: [1.74, 1.55], torso: [1.32, 2.5], legs: [0.72, 3.4], feet: [0.3, 2.4], all: [1.0, 4.4] };
    const f = F[kind] || F.all; this.ctyT = f[0]; this.cdistT = f[1];
  }
  charDrag(dx) { this.cspinV = dx * 0.011; this.cspin += this.cspinV; this.cauto = -3; }
  _updateChar(dt) {
    this._size();
    const f = this.fig, cam = this.cam;
    f.anim.move(dt, f.I); f.anim.pose(dt, f.I, () => {});
    if (!this.drag) { this.cspinV *= Math.exp(-3 * dt); this.cspin += this.cspinV; this.cauto = Math.min(1, this.cauto + dt); if (this.cauto > 0) this.cspin += (Math.sin(performance.now() / 5200) * 0.5 + 0.35 - this.cspin) * (1 - Math.exp(-0.5 * dt)); }
    const k = 1 - Math.exp(-5 * dt);
    this.cty += (this.ctyT - this.cty) * k; this.cdist += (this.cdistT - this.cdist) * k;
    f.holder.rotation.y = this.cspin;
    cam.fov = 26; cam.updateProjectionMatrix();
    cam.position.set(0, this.cty + 0.1, this.cdist); cam.lookAt(0, this.cty, 0);
    cam.updateMatrixWorld(true);
    this.r.render(this.s, cam);
  }
  // Bildschirmlage eines Knochens (+ Versatz in Kamera-Richtungen, Meter), relativ zur Leinwand
  charScreen(bone, dx = 0, dy = 0) {
    const f = this.fig, b = f && f.bones[bone];
    if (!b || !this.w) return null;
    const v = b.getWorldPosition(new THREE.Vector3());
    v.x += dx; v.y += dy;
    v.project(this.cam);
    return { x: (v.x * 0.5 + 0.5) * this.w, y: (-v.y * 0.5 + 0.5) * this.h, z: v.z };
  }
  // Klick auf die Figur: nahe Kugeln an den Knochen -> Platz-Name
  charPick(px, py) {
    const f = this.fig; if (!f || !this.w) return null;
    const ray = new THREE.Raycaster(), nd = new THREE.Vector2(px / this.w * 2 - 1, -(py / this.h) * 2 + 1);
    ray.setFromCamera(nd, this.cam);
    const T = [['Head', 0.14, 'helm'], ['Spine2', 0.2, 'weste'], ['Spine', 0.18, 'weste'], ['Hips', 0.17, 'guertel'], ['LeftArm', 0.075, 'abzeichen'], ['RightArm', 0.075, 'abzeichen'], ['LeftForeArm', 0.06, 'abzeichen'], ['RightForeArm', 0.06, 'abzeichen'],
      ['LeftHand', 0.08, 'handschuhe'], ['RightHand', 0.08, 'handschuhe'], ['LeftUpLeg', 0.11, 'hose'], ['RightUpLeg', 0.11, 'hose'], ['LeftLeg', 0.1, 'knie'], ['RightLeg', 0.1, 'knie'], ['LeftFoot', 0.11, 'stiefel'], ['RightFoot', 0.11, 'stiefel']];
    let best = null; const sp = new THREE.Sphere(), hit = new THREE.Vector3();
    for (const [n, r, slot] of T) {
      const b = f.bones[n]; if (!b) continue;
      sp.center.setFromMatrixPosition(b.matrixWorld); sp.radius = r;
      if (ray.ray.intersectSphere(sp, hit)) { const t = hit.distanceTo(ray.ray.origin); if (!best || t < best.t) best = { t, slot }; }
    }
    return best && best.slot;
  }
}
