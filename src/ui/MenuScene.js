import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Kit } from '../weapons/Attachments.js';
import { toModel } from '../weapons/GunModels.js';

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
  async showWeapon(id, att = 0, camo = 'none') {
    this.want = id; this.wantAtt = att; this.wantCamo = camo;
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
      const list = m.meshes.map((q) => { const o = new THREE.Mesh(q.geometry, q.material); q.matrix.decompose(o.position, o.quaternion, o.scale); o.frustumCulled = false; inner.add(o); return o; });
      inner.applyMatrix4(Q);
      inner.updateMatrixWorld(true);
      const bb = new THREE.Box3().setFromObject(inner), c = bb.getCenter(new THREE.Vector3());
      this.len = bb.max.z - bb.min.z;
      const at = (k) => (S[k] ? toModel(S[k]) : null);
      const pistol = m.kind === 'pistol';
      const top = m.frame.U.clone().multiplyScalar(0.088).addScaledVector(m.frame.L, 0.05);
      const anchors = { muzzle: at('muzzle') || m.muzzle, rail: at('rail') || (pistol ? null : top), under: at('under') || (m.fore ? m.fore.clone() : null) };
      this.kit = new Kit(this.game, { root: inner, sockets: {} }, { bones: { body: inner }, frame: { L: m.frame.L, U: m.frame.U, R: m.frame.R, k: 1 }, anchors, kind: m.kind, gunMeshes: list, magMeshes: [] });
      inner.position.sub(c);
      g.add(inner); this.s.add(g);
      this.gunId = id; this.enter = 0; this.spin = 0; this.spinV = 0; this.tilt = 0; this.auto = -1.5;
    }
    try { this.kit.apply(this.wantAtt & 7, this.wantCamo); } catch (e) { console.warn('[Menue-Waffe]', e); }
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
    if (this.view !== 'gear' || !this.gun || !this.r) return;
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
}
