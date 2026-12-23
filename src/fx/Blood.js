import * as THREE from 'three';

// Blut: Nebel und Tropfen beim Treffer, Spritzer an der Wand dahinter (je nach Abstand und Wucht), Laufspuren, die langsam
// nach unten wachsen, Tropfen auf dem Boden, Tropfspur schwer Verletzter, Lache unter Gefallenen und Spritzer auf der Kameralinse.
const rnd = (a, b) => a + Math.random() * (b - a);
const Z = new THREE.Vector3(0, 0, 1), UP = new THREE.Vector3(0, 1, 0), DOWN = new THREE.Vector3(0, -1, 0);

function tex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
const red = (a = 1) => `rgba(${Math.round(rnd(118, 158))},${Math.round(rnd(4, 12))},${Math.round(rnd(5, 12))},${a})`;
// unregelmaessiger Fleck aus vielen ueberlappenden Kreisen
function blob(g, x, y, r, n = 9) {
  g.fillStyle = red(0.95);
  g.beginPath(); g.arc(x, y, r * 0.7, 0, 6.29); g.fill();
  for (let i = 0; i < n; i++) { const a = rnd(0, 6.28), d = r * rnd(0.35, 0.75); g.fillStyle = red(0.95); g.beginPath(); g.arc(x + Math.cos(a) * d, y + Math.sin(a) * d, r * rnd(0.2, 0.45), 0, 6.29); g.fill(); }
}
// Spritzer: Fleck in der Mitte, Tropfen fliegen als spitze Traenen nach aussen
const splat = (core, drops) => tex(256, 256, (g, s) => {
  const c = s / 2;
  if (core) blob(g, c, c, s * core);
  for (let i = 0; i < drops; i++) {
    const a = rnd(0, 6.28), d = c * (0.2 + Math.pow(Math.random(), 0.8) * 0.74), r = rnd(1.5, 7.5) * (1.15 - d / c), l = r * rnd(1.2, 4.5);
    g.save(); g.translate(c + Math.cos(a) * d, c + Math.sin(a) * d); g.rotate(a); g.fillStyle = red(rnd(0.75, 1));
    g.beginPath(); g.arc(0, 0, r, -1.57, 1.57); g.lineTo(-l, 0); g.closePath(); g.fill(); g.restore();
  }
});
const poolTex = () => tex(256, 256, (g, s) => {
  const c = s / 2;
  g.beginPath();
  const ph = [rnd(0, 6), rnd(0, 6), rnd(0, 6)];
  for (let i = 0; i <= 90; i++) { const a = i / 90 * 6.283, r = c * (0.76 + 0.09 * Math.sin(a * 2 + ph[0]) + 0.06 * Math.sin(a * 3 + ph[1]) + 0.04 * Math.sin(a * 7 + ph[2])); g.lineTo(c + Math.cos(a) * r, c + Math.sin(a) * r); }
  const r = g.createRadialGradient(c, c, 0, c, c, c * 0.9);
  r.addColorStop(0, 'rgba(92,4,6,0.98)'); r.addColorStop(0.75, 'rgba(112,6,8,0.97)'); r.addColorStop(1, 'rgba(142,14,14,0.92)');
  g.fillStyle = r; g.fill();
});
const runTex = () => tex(32, 256, (g, w, h) => {
  const c = w / 2, r = g.createLinearGradient(0, 0, 0, h);
  r.addColorStop(0, 'rgba(125,6,8,0.95)'); r.addColorStop(0.85, 'rgba(138,8,9,0.85)'); r.addColorStop(1, 'rgba(128,6,8,0.95)');
  g.fillStyle = r; g.beginPath(); g.moveTo(c - 5, 0); g.lineTo(c - 2.5, h - 12); g.arc(c, h - 10, 5, Math.PI, 0, true); g.lineTo(c + 5, 0); g.closePath(); g.fill();
});

export class Blood {
  constructor(fx) {
    this.fx = fx; this.game = fx.game;
    const M = (map, rough = 0.32) => new THREE.MeshStandardMaterial({ map, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, roughness: rough });
    this.big = [M(splat(0.17, 60)), M(splat(0.12, 85))];      // Einschlag an der Wand
    this.fine = M(splat(0, 75));                              // feine Tropfen
    this.drop = M(splat(0.3, 9));                             // einzelner Tropfen am Boden
    this.pool = M(poolTex(), 0.12);
    this.run = M(runTex());
    this.runGeo = new THREE.PlaneGeometry(1, 1).translate(0, -0.5, 0);   // haengt am oberen Rand
    this.grow = []; this.later = [];
    // Alle Flecken einer Sorte in EINEM Zeichenaufruf (frueher einer je Fleck, bis zu 100 je Bild). Ist eine Sorte voll, verschwindet ihr aeltester Fleck.
    this.sets = new Map();
    for (const [mat, n] of [[this.big[0], 40], [this.big[1], 40], [this.fine, 60], [this.drop, 90], [this.pool, 24], [this.run, 60]]) {
      const im = new THREE.InstancedMesh(mat === this.run ? this.runGeo : new THREE.PlaneGeometry(1, 1), mat, n);
      im.instanceMatrix.array.fill(0); im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      im.count = 1; im.frustumCulled = false; im.receiveShadow = true; im.renderOrder = 1; im.name = 'blut';       // ein unsichtbarer Fleck: so ist der Shader beim ersten Treffer schon fertig
      this.game.engine.scene.add(im);
      this.sets.set(mat, { im, n: 0, max: n, own: [] });
    }
    this.lens = null; this.lensT = 0; this.trail = new Map(); this.trT = 0;
  }

  _put(point, n, mat, size, rot = rnd(0, 6.28), geo = null) {
    const S = this.sets.get(mat), m = new THREE.Object3D();
    m.position.copy(point).addScaledVector(n, 0.003 + Math.random() * 0.002);
    if (geo === this.runGeo) { const x = new THREE.Vector3().crossVectors(UP, n).normalize(); m.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, new THREE.Vector3().crossVectors(n, x), n)); }
    else { m.quaternion.setFromUnitVectors(Z, n); m.rotateZ(rot); }
    m.scale.setScalar(size);
    m.slot = S.n++ % S.max; m.set = S;
    S.own[m.slot] = m; S.im.count = Math.min(S.max, S.n);
    this._write(m);
    return m;
  }
  _write(m) { m.updateMatrix(); m.set.im.setMatrixAt(m.slot, m.matrix); m.set.im.instanceMatrix.needsUpdate = true; }
  _ray(p, d, far) { return this.game.physics.ray(p, d, far, { filter: 1 }); }

  // Treffer: dir = Richtung, in die es spritzt
  hit(point, dir, k = 1) {
    const F = this.fx, v = new THREE.Vector3();
    for (let i = 0; i < 5 * k; i++) F.dust.emit(point, v.copy(dir).multiplyScalar(rnd(0.4, 1.8)).add(new THREE.Vector3(rnd(-0.3, 0.3), rnd(-0.1, 0.4), rnd(-0.3, 0.3))), { life: rnd(0.25, 0.6), size0: 0.05, size1: rnd(0.22, 0.45), color: [1.5, 0.05, 0.05], alpha: 0.5 });
    for (let i = 0; i < 22 * k; i++) F.bloodP.emit(point, v.copy(dir).multiplyScalar(rnd(1.2, 5.5)).add(new THREE.Vector3(rnd(-1, 1), rnd(-0.2, 1.9), rnd(-1, 1))), { life: rnd(0.35, 0.8), size0: rnd(0.014, 0.036), size1: 0.01, color: [0.95, 0.03, 0.03], alpha: 1 });
    // Tropfen landen etwas spaeter verstreut auf dem Boden
    const n = Math.round(rnd(2, 4) * k);
    for (let i = 0; i < n; i++) this.later.push({ t: rnd(0.18, 0.5), p: point.clone().addScaledVector(dir, rnd(0, 1.1)).add(new THREE.Vector3(rnd(-0.35, 0.35), 0, rnd(-0.35, 0.35))), s: rnd(0.06, 0.17) });
    if (this.later.length > 60) this.later.splice(0, this.later.length - 60);
  }

  // Wand hinter dem Getroffenen: nah gross und satt, weiter weg feiner; oft laeuft es herunter
  wall(point, normal, dist = 1, k = 1) {
    const near = Math.max(0.25, 1 - dist / 3.4), wallish = Math.abs(normal.y) < 0.4;
    this._put(point, normal, this.fine, rnd(0.7, 1.05) * (0.7 + k * 0.3));
    if (near > 0.35) {
      this._put(point, normal, this.big[Math.random() < 0.5 ? 0 : 1], rnd(0.35, 0.6) * (0.6 + near * 0.6) * k);
      if (wallish) for (let i = 0, n = 1 + Math.floor(Math.random() * 3 * near * k); i < n; i++) {
        const side = new THREE.Vector3().crossVectors(UP, normal).normalize().multiplyScalar(rnd(-0.11, 0.11));
        const m = this._put(point.clone().add(side), normal, this.run, 1, 0, this.runGeo);
        m.scale.set(rnd(0.03, 0.055), 0.02, 1);
        this.grow.push({ m, t: 0, len: rnd(0.2, 0.75), v: rnd(0.35, 0.8) });
      }
    }
  }

  puddle(pos) {
    const r = this._ray(pos.clone().addScaledVector(UP, 0.5), DOWN, 2);
    if (!r) return;
    const m = this._put(r.point, r.normal, this.pool, 0.05);
    this.grow.push({ m, t: 0, pool: rnd(0.8, 1.35), v: 0.32 });
  }

  // Spritzer auf der Linse, wenn die Bodycam-Nachbearbeitung nicht laeuft (Niedrig und Potato)
  screen(k = 0.5, side = 0) {
    if (!this.lens) {
      const c = this.lens = document.createElement('canvas');
      c.width = 480; c.height = 270; c.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:3;opacity:0;filter:blur(2.5px)';
      document.body.appendChild(c);
    }
    const c = this.lens, g = c.getContext('2d');
    if (this.lensT < 0.05) g.clearRect(0, 0, c.width, c.height);
    for (let i = 0, n = 2 + Math.round(k * 4); i < n; i++) {
      const x = (side > 0 ? rnd(0.68, 1) : side < 0 ? rnd(0, 0.32) : Math.random() < 0.5 ? rnd(0, 0.28) : rnd(0.72, 1)) * c.width, y = rnd(0.02, 0.98) * c.height, r = rnd(3, 11) * (0.6 + k);
      // unregelmaessiger, zur Mitte dichter Fleck, leicht in Spritzrichtung gezogen
      const a = rnd(0, 6.28), lens = (q) => `rgba(${Math.round(rnd(70, 105))},3,5,${q})`;
      for (let q = 0; q < 26; q++) { const b = rnd(0, 6.28), d = r * Math.pow(Math.random(), 1.6) * 1.5; g.fillStyle = lens(rnd(0.35, 0.7)); g.beginPath(); g.ellipse(x + Math.cos(b) * d + Math.cos(a) * d * 0.7, y + Math.sin(b) * d + Math.sin(a) * d * 0.7, r * rnd(0.12, 0.6), r * rnd(0.1, 0.4), a, 0, 6.29); g.fill(); }
      for (let q = 0; q < 16; q++) { const b = a + rnd(-0.7, 0.7), d = r * rnd(1.2, 4.5); g.fillStyle = lens(0.8); g.beginPath(); g.arc(x + Math.cos(b) * d, y + Math.sin(b) * d, r * rnd(0.05, 0.17), 0, 6.29); g.fill(); }
      if (Math.random() < 0.5) { const l = r * rnd(2, 5); g.fillStyle = lens(0.6); g.beginPath(); g.moveTo(x - r * 0.12, y); g.lineTo(x + r * 0.12, y); g.lineTo(x + r * 0.05, y + l); g.arc(x, y + l, r * 0.09, 0, 3.15); g.closePath(); g.fill(); }
    }
    this.lensT = Math.min(1, this.lensT + 0.35 + k * 0.5);
  }

  update(dt) {
    for (let i = this.later.length - 1; i >= 0; i--) {
      const l = this.later[i]; l.t -= dt;
      if (l.t > 0) continue;
      this.later.splice(i, 1);
      const r = this._ray(l.p, DOWN, 2.6);
      if (r) this._put(r.point, r.normal, this.drop, l.s);
    }
    for (let i = this.grow.length - 1; i >= 0; i--) {
      const g = this.grow[i]; g.t += dt;
      const k = 1 - Math.exp(-g.t * g.v);
      if (g.pool) g.m.scale.setScalar(0.05 + g.pool * k); else g.m.scale.y = 0.02 + g.len * k;
      const alt = g.m.set.own[g.m.slot] !== g.m;          // Platz schon von einem neueren Fleck belegt
      if (!alt) this._write(g.m);
      if (k > 0.985 || alt) this.grow.splice(i, 1);
    }
    // Tropfspur: wer schwer verletzt laeuft, hinterlaesst Tropfen
    this.trT -= dt;
    if (this.trT <= 0 && this.game.avatars) {
      this.trT = 0.25;
      for (const a of this.game.avatars.map.values()) {
        if (!a.alive || a.dead || !(a.hp < 45) || a.id === this.game.net.myId) { if (this.trail.size) this.trail.delete(a.id); continue; }
        const l = this.trail.get(a.id);
        if (l && l.distanceToSquared(a.pos) < 1.4) continue;
        this.trail.set(a.id, a.pos.clone());
        this.later.push({ t: 0, p: a.pos.clone().add(new THREE.Vector3(rnd(-0.15, 0.15), 0.6, rnd(-0.15, 0.15))), s: rnd(0.05, 0.13) });
      }
    }
    if (this.lens) {
      const v = Math.min(0.85, this.lensT * 1.1);
      this.lensT = Math.max(0, this.lensT - dt * 0.14);
      const o = this.game.state === 'play' && !this.game.killcam?.on && !this.game.drone?.active ? v.toFixed(2) : '0';
      if (o !== this.lo) { this.lo = o; this.lens.style.opacity = o; }
    }
  }
}
