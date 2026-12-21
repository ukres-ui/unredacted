import * as THREE from 'three';

// Taktische Karte (Taste M): die echte 3D-Welt als aufgeschnittenes Architekturmodell von schraeg oben.
// Alles ueber der Schnitthoehe wird weggeschnitten (Daecher, obere Etage), die Schnittflaechen der Waende
// werden dunkel gefuellt wie in einem Bauplan. Eingezeichnet: du selbst (mit Blickrichtung), deine Mitspieler
// und die Ziele. Gegner werden NICHT angezeigt (auch nicht im 3D-Bild).
// Bedienung: Maus = drehen/kippen, Mausrad = zoomen, linke Maustaste = Etage wechseln, M oder ESC = zu.

const _v = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

export class MapView {
  constructor(game) {
    this.game = game;
    this.open = false;
    this.cam = new THREE.PerspectiveCamera(38, 1, 0.5, 400);
    this.plane = new THREE.Plane(new THREE.Vector3(0, -1, 0), 100);
    this.overlay = new THREE.Scene();
    this.yaw = 0.6; this.pitch = 0.95; this.dist = 60; this.distT = 60;
    this.level = 0; this.cut = 100; this.cutT = 100;
    this.t = 0;
    this.wheelAcc = 0;
    this.capKey = '';
    this.ui = document.getElementById('mapui');
    this.labels = new Map();
    this._buildMarkers();
  }

  get levels() {
    const M = this.game.level.M;
    const f = M.FLOOR2;
    return [{ name: 'ERDGESCHOSS', cut: f - 0.35 }, { name: 'OBERGESCHOSS', cut: f + 1.7 }];
  }

  toggle(force) {
    const g = this.game;
    const want = force !== undefined ? force : !this.open;
    if (want === this.open) return;
    this.open = want;
    this.ui.classList.toggle('show', want);
    document.body.classList.toggle('mapopen', want);
    g.audio.play('cloth', { volume: 0.35, reverb: 0.02 });
    g.audio.play('dryfire', { volume: 0.12, rate: 2.2, reverb: 0 });
    if (want) {
      // Etage, auf der man gerade steht
      const p = g.player.feet;
      this.level = p.y > g.level.M.FLOOR2 - 0.6 ? 1 : 0;
      this.cutT = this.levels[this.level].cut;
      this.cut = this.cutT + 2.5;
      this.yaw = -g.player.yaw + Math.PI;   // hinter dem eigenen Ruecken
      const ms = g.level.M.MAP_SIZE;
      this.distT = Math.max(ms.w, ms.d) * 1.05;
      this.dist = this.distT * 1.25;
      this.target = new THREE.Vector3(0, 0, 0).lerp(p.clone().setY(0), 0.35);
      this._updateLevelUi();
    } else {
      this._clearLabels();
    }
  }

  _buildMarkers() {
    const O = this.overlay;
    // eigener Standort: Pfeil + pulsierender Ring
    const arrowShape = new THREE.Shape();
    arrowShape.moveTo(0, 0.9); arrowShape.lineTo(0.55, -0.55); arrowShape.lineTo(0, -0.25); arrowShape.lineTo(-0.55, -0.55); arrowShape.closePath();
    const ag = new THREE.ShapeGeometry(arrowShape);
    ag.rotateX(-Math.PI / 2);
    this.me = new THREE.Mesh(ag, new THREE.MeshBasicMaterial({ color: 0xd8cfb0, depthTest: false, transparent: true }));
    this.me.renderOrder = 10;
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.9, 1.05, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xd8cfb0, transparent: true, depthTest: false }));
    this.ring.renderOrder = 9;
    // Sichtkegel
    const cone = new THREE.Shape();
    cone.moveTo(0, 0); cone.absarc(0, 0, 7, Math.PI / 2 - 0.45, Math.PI / 2 + 0.45, false); cone.closePath();
    const cg = new THREE.ShapeGeometry(cone, 16);
    cg.rotateX(-Math.PI / 2);
    this.view = new THREE.Mesh(cg, new THREE.MeshBasicMaterial({ color: 0xd8cfb0, transparent: true, opacity: 0.16, depthTest: false }));
    this.view.renderOrder = 8;
    // senkrechter Strahl, damit man sich auch durch Waende findet
    this.beam = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1, 8).translate(0, 0.5, 0), new THREE.MeshBasicMaterial({ color: 0xd8cfb0, transparent: true, opacity: 0.5, depthTest: false }));
    this.beam.renderOrder = 8;
    O.add(this.view, this.ring, this.me, this.beam);
    // Mitspieler (bis 12)
    this.mates = [];
    for (let i = 0; i < 12; i++) {
      const m = new THREE.Mesh(new THREE.CircleGeometry(0.55, 20).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x9fb0c0, transparent: true, depthTest: false }));
      m.renderOrder = 9;
      m.visible = false;
      O.add(m);
      this.mates.push(m);
    }
    // Schnittflaechen (werden je Etage neu gebaut)
    this.capMat = new THREE.MeshBasicMaterial({ color: 0x15171b, depthTest: false });
    this.capLine = new THREE.LineBasicMaterial({ color: 0xc9c0a0, transparent: true, opacity: 0.55, depthTest: false });
    this.objGroup = new THREE.Group();
    O.add(this.objGroup);
  }

  // dunkle Fuellung der aufgeschnittenen Waende + helle Kanten (Bauplan-Look)
  _buildCaps(cut) {
    const key = this.game.level.mapId + ':' + cut.toFixed(2);
    if (key === this.capKey) return;
    this.capKey = key;
    if (this.caps) { this.overlay.remove(this.caps, this.capEdges); this.caps.geometry.dispose(); this.capEdges.geometry.dispose(); }
    const pos = [], lines = [];
    for (const b of this.game.level.M.BOX_LIST) {
      if (!b.vis && b.kind !== 'ghost' && b.kind !== 'ghostwood') continue;
      if (b.kind === 'deco' || b.kind === 'bush' || b.kind === 'bound') continue;
      if (!(b.min[1] < cut && b.max[1] > cut)) continue;
      const [x0, , z0] = b.min, [x1, , z1] = b.max;
      if (x1 - x0 > 50 || z1 - z0 > 50) continue;
      const y = cut;
      pos.push(x0, y, z0, x0, y, z1, x1, y, z1, x0, y, z0, x1, y, z1, x1, y, z0);
      lines.push(x0, y, z0, x1, y, z0, x1, y, z0, x1, y, z1, x1, y, z1, x0, y, z1, x0, y, z1, x0, y, z0);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    const lg = new THREE.BufferGeometry();
    lg.setAttribute('position', new THREE.Float32BufferAttribute(lines, 3));
    this.caps = new THREE.Mesh(g, this.capMat);
    this.caps.renderOrder = 2;
    this.capEdges = new THREE.LineSegments(lg, this.capLine);
    this.capEdges.renderOrder = 3;
    this.overlay.add(this.caps, this.capEdges);
  }

  // Beschriftungen restlos entfernen (sonst bleiben verwaiste DOM-Elemente liegen)
  _clearLabels() {
    for (const el of this.labels.values()) el.remove();
    this.labels.clear();
  }

  _label(key, text, cls) {
    let el = this.labels.get(key);
    if (!el) { el = document.createElement('div'); el.className = 'mlabel ' + (cls || ''); this.ui.appendChild(el); this.labels.set(key, el); }
    if (el.textContent !== text) el.textContent = text;
    return el;
  }

  _place(el, p) {
    _v.copy(p).project(this.cam);
    const vis = _v.z < 1 && Math.abs(_v.x) < 1.1 && Math.abs(_v.y) < 1.1;
    el.style.display = vis ? 'block' : 'none';
    if (vis) el.style.transform = `translate(${((_v.x + 1) / 2 * innerWidth).toFixed(1)}px, ${((1 - _v.y) / 2 * innerHeight).toFixed(1)}px) translate(-50%, -120%)`;
  }

  _updateLevelUi() {
    const lv = this.levels[this.level];
    document.getElementById('map-level').textContent = lv.name;
    document.getElementById('map-name').textContent = this.game.level.M.NAME.toUpperCase();
  }

  update(dt) {
    if (!this.open) return;
    const g = this.game, i = g.input;
    this.t += dt;
    if (!g.paused) {
      this.yaw -= i.mouse.dx * 0.004;
      this.pitch = THREE.MathUtils.clamp(this.pitch + i.mouse.dy * 0.003, 0.45, 1.45);
      if (i.mouse.wheel) {
        // Touchpads feuern sehr viele Rad-Ereignisse: pro Bild begrenzen und sanft zoomen
        const ms = g.level.M.MAP_SIZE;
        this.wheelAcc += THREE.MathUtils.clamp(i.mouse.wheel, -3, 3);
        this.distT = THREE.MathUtils.clamp(this.distT * Math.exp(this.wheelAcc * 0.06), 14, Math.max(ms.w, ms.d) * 1.6);
        this.wheelAcc = 0;
      }
      if (i.mouse.leftPressed) { this.level = (this.level + 1) % this.levels.length; this.cutT = this.levels[this.level].cut; this._updateLevelUi(); g.audio.play('dryfire', { volume: 0.1, rate: 2.6, reverb: 0 }); }
    }
    this.dist += (this.distT - this.dist) * Math.min(1, dt * 6);
    this.cut += (this.cutT - this.cut) * Math.min(1, dt * 8);
    if (Math.abs(this.cut - this.cutT) < 0.02) this.cut = this.cutT;
    // Blickpunkt folgt langsam dem Spieler
    const p = g.player.dead && g.spec ? g.spec.pos : g.player.feet;
    this.target.lerp(_v.set(p.x * 0.5, 0, p.z * 0.5), Math.min(1, dt * 1.5));
    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    this.cam.position.set(this.target.x + Math.sin(this.yaw) * cp * this.dist, sp * this.dist, this.target.z + Math.cos(this.yaw) * cp * this.dist);
    this.cam.lookAt(this.target);
    this.cam.aspect = innerWidth / innerHeight;
    this.cam.updateProjectionMatrix();
  }

  // wird statt des normalen Bildes gezeichnet, solange die Karte offen ist
  render() {
    const g = this.game, r = g.engine.renderer, s = g.engine.scene;
    const cut = this.cut;
    this._buildCaps(this.cutT);
    // Marker setzen
    const me = g.player;
    const mp = me.dead && g.spec ? g.spec.pos : me.feet;
    const myaw = me.dead && g.spec ? g.spec.yaw : me.yaw;
    const k = 1 + Math.sin(this.t * 4) * 0.08;
    const sc = THREE.MathUtils.clamp(this.dist / 45, 0.6, 1.8);
    for (const o of [this.me, this.ring, this.view]) { o.position.set(mp.x, Math.min(mp.y + 0.15, cut), mp.z); o.rotation.y = myaw; }
    this.me.scale.setScalar(sc);
    this.ring.scale.setScalar(sc * (1 + (this.t * 0.8 % 1) * 0.8));
    this.ring.material.opacity = 1 - (this.t * 0.8 % 1);
    this.view.rotation.y = myaw;
    this.beam.position.set(mp.x, mp.y, mp.z);
    this.beam.scale.set(sc, 6, sc);
    // Mitspieler (gleiches Team, leben); Gegner nie
    const teams = g.mode && g.mode.teams;
    let n = 0;
    const seen = new Set();
    if (teams) {
      for (const a of g.avatars.map.values()) {
        if (!a.alive || a.dead || a.team !== g.myTeam || n >= this.mates.length) continue;
        const m = this.mates[n++];
        m.visible = true;
        m.position.set(a.pos.x, Math.min(a.pos.y + 0.12, cut), a.pos.z);
        m.scale.setScalar(sc);
        const el = this._label('mate' + a.id, a.name, 'mate');
        this._place(el, m.position.clone().add(new THREE.Vector3(0, 0.4, 0)));
        seen.add('mate' + a.id);
      }
    }
    for (let i = n; i < this.mates.length; i++) this.mates[i].visible = false;
    // Ziele (Team-Runden)
    const rounds = g.modeId === 'rounds';
    if (rounds && !this.objGroup.children.length) {
      for (const o of g.level.M.OBJECTIVES) {
        const bx = new THREE.Box3(new THREE.Vector3(...o.min), new THREE.Vector3(...o.max));
        const h = new THREE.Box3Helper(bx, 0xd0a860);
        h.material.depthTest = false; h.material.transparent = true; h.renderOrder = 7;
        h.userData.o = o;
        this.objGroup.add(h);
      }
    }
    this.objGroup.visible = rounds;
    if (rounds) for (const h of this.objGroup.children) {
      const o = h.userData.o;
      h.material.opacity = 0.55 + Math.sin(this.t * 3) * 0.3;
      const el = this._label('obj' + o.id, `${o.id} · ${o.name}`, 'obj');
      this._place(el, new THREE.Vector3((o.min[0] + o.max[0]) / 2, o.max[1], (o.min[2] + o.max[2]) / 2));
      seen.add('obj' + o.id);
    }
    const meEl = this._label('me', 'DU', 'me');
    this._place(meEl, _v.set(mp.x, mp.y + 2.0, mp.z).clone());
    seen.add('me');
    // nicht mehr gebrauchte Beschriftungen (z. B. gegangene Mitspieler) wirklich loeschen
    for (const [key, el] of this.labels) if (!seen.has(key)) { el.remove(); this.labels.delete(key); }
    // Kompass: Norden (-z) relativ zur Kamera
    const nEl = document.getElementById('map-north');
    if (nEl) nEl.style.transform = `rotate(${(-this.yaw + Math.PI) * 180 / Math.PI}deg)`;

    // ---- 3D-Welt mit Schnitt, ohne Nebel, hell, ohne Gegner und ohne eigene Waffe
    const fogD = s.fog ? s.fog.density : 0;
    const envI = s.environmentIntensity, bgI = s.backgroundIntensity, exp = r.toneMappingExposure, smU = r.shadowMap.autoUpdate;
    const hidden = [];
    const hide = (o) => { if (o && o.visible) { o.visible = false; hidden.push(o); } };
    for (const a of g.avatars.map.values()) if (!teams || a.team !== g.myTeam) hide(a.root);
    if (g.weapons.current) hide(g.weapons.current.vm.group);
    if (g.body) { hide(g.body.visible && g.body.visible.root); hide(g.body.shadow && g.body.shadow.root); }
    if (g.flashlight) hide(g.flashlight.cone);
    if (g.dust) hide(g.dust.points);
    if (s.fog) s.fog.density = 0;
    s.environmentIntensity = envI * 4.0;
    s.backgroundIntensity = 0.12;
    r.toneMappingExposure = 1.25;
    r.shadowMap.autoUpdate = false;
    this.plane.constant = cut;
    const ac = r.autoClear;
    try {
      // Schnitt ueber eine schraege vordere Sichtgrenze: braucht keine zweiten Shader (die haben das Laden fast verdoppelt)
      r.setRenderTarget(null);
      this._cutProjection();
      r.render(s, this.cam);
      this.cam.updateProjectionMatrix();
      // Bauplan-Schnitt und Marker obendrauf
      r.autoClear = false;
      r.clearDepth();
      this.caps.position.y = cut - this.cutT;
      this.capEdges.position.y = cut - this.cutT;
      r.render(this.overlay, this.cam);
    } finally {
      // immer zuruecksetzen, auch wenn das Rendern eine Ausnahme wirft
      r.autoClear = ac;
      this.cam.updateProjectionMatrix();
      for (const o of hidden) o.visible = true;
      if (s.fog) s.fog.density = fogD;
      s.environmentIntensity = envI; s.backgroundIntensity = bgI; r.toneMappingExposure = exp; r.shadowMap.autoUpdate = smU;
    }
  }

  // Vordere Sichtgrenze der Kamera auf die Schnittebene legen (Lengyel): alles ueber dem Schnitt faellt weg
  _cutProjection() {
    const c = this.cam;
    c.updateMatrixWorld();
    const p = (this._pl || (this._pl = new THREE.Plane())).copy(this.plane).applyMatrix4(c.matrixWorldInverse), n = p.normal;
    if (p.constant >= 0) return;                    // Kamera unter dem Schnitt: normal zeichnen
    const e = c.projectionMatrix.elements;
    const qx = (Math.sign(n.x) + e[8]) / e[0], qy = (Math.sign(n.y) + e[9]) / e[5], qw = (1 + e[10]) / e[14];
    const k = 2 / (n.x * qx + n.y * qy - n.z + p.constant * qw);
    if (!Number.isFinite(k)) return;
    e[2] = n.x * k; e[6] = n.y * k; e[10] = n.z * k + 1; e[14] = p.constant * k;
    c.projectionMatrixInverse.copy(c.projectionMatrix).invert();
  }

  async warm() { /* braucht nichts mehr vorzubereiten */ }
}
