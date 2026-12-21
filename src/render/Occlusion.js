import * as THREE from 'three';
import { G } from '../core/Physics.js';

// Verdecktes nicht zeichnen (Stufen Niedrig und Potato): Einrichtung und Figuren hinter Waenden kosten sonst genauso viel wie sichtbare.
// Je Bild werden ein paar Strahlen von der Kamera zu Punkten auf den Dingen geschickt. Ein freier Strahl zeigt das Ding sofort,
// versteckt wird erst, wenn viele Strahlen hintereinander an einer Wand haengen blieben.
const MASK = (0xffff << 16) | G.WORLD;
const N = 24, BUDGET = 130;
const _s = new THREE.Sphere(), _v = new THREE.Vector3(), _r = new THREE.Vector3();

export class Occlusion {
  constructor(game) {
    this.game = game;
    this.W = game.physics.world;
    this.ray = new game.physics.R.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 });
    this.items = []; this.at = 0;
    game.engine.scene.traverse((o) => { if (o.isMesh && o.name === 'prop_merged') this._add(o); });
  }
  _add(o) {
    const p = o.geometry.attributes.position, P = new Float32Array(N * 3);
    o.updateMatrixWorld();
    for (let i = 0; i < N; i++) {
      _v.fromBufferAttribute(p, Math.floor((i + Math.random()) / N * p.count)).applyMatrix4(o.matrixWorld);
      P[i * 3] = _v.x; P[i * 3 + 1] = _v.y; P[i * 3 + 2] = _v.z;
    }
    if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
    this.items.push({ o, P, i: 0, miss: 0, s: o.geometry.boundingSphere.clone().applyMatrix4(o.matrixWorld) });
  }
  _free(c, x, y, z, margin) {
    const r = this.ray, dx = x - c.x, dy = y - c.y, dz = z - c.z, l = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (l < margin + 0.3) return true;
    r.origin.x = c.x; r.origin.y = c.y; r.origin.z = c.z; r.dir.x = dx / l; r.dir.y = dy / l; r.dir.z = dz / l;
    return !this.W.castRay(r, l - margin, true, undefined, MASK);
  }
  update() {
    const g = this.game, cam = g.engine.camera, c = cam.position, F = g.engine.frustum;
    // Karte, Kill-Cam und Drohne schauen von woanders: dort alles zeigen
    if (g.mapView?.open || g.killcam?.on || g.state !== 'play') { this.showAll(); return; }
    this.off = false;
    let left = BUDGET;
    const L = this.items, n = L.length;
    for (let k = 0; k < n && left > 0; k++) {
      const it = L[(this.at + k) % n];
      if (F && !F.intersectsSphere(it.s)) continue;
      const tries = it.o.visible ? 1 : 3;
      for (let t = 0; t < tries; t++) {
        const q = it.i * 3; it.i = (it.i + 1) % N; left--;
        if (this._free(c, it.P[q], it.P[q + 1], it.P[q + 2], 0.45)) { it.miss = 0; it.o.visible = true; break; }
        if (++it.miss >= N * 2) it.o.visible = false;
      }
      if (left <= 0) this.at = (this.at + k + 1) % n;
    }
    // Figuren: neun Punkte rund um den Koerper, davon drei je Bild; einmal frei = sofort sichtbar
    _r.set(1, 0, 0).applyQuaternion(cam.quaternion).setY(0).normalize();
    for (const a of g.avatars.map.values()) {
      if (!a.root.visible || a.dead) { a.occluded = false; a._om = 0; continue; }
      a._oi = (a._oi || 0) + 1;
      let free = false;
      for (let t = 0; t < 3 && !free; t++) {
        const q = (a._oi * 3 + t) % 9, side = (q % 3 - 1) * 0.5, y = [0.25, 1.1, 1.75][(q / 3) | 0];
        free = this._free(c, a.pos.x + _r.x * side, a.pos.y + y, a.pos.z + _r.z * side, 0.05);
      }
      if (free) { a._om = 0; a.occluded = false; } else if (++a._om > 12) a.occluded = true;
    }
  }
  showAll() {
    if (this.off) return;
    this.off = true;
    for (const it of this.items) { it.o.visible = true; it.miss = 0; }
    for (const a of this.game.avatars.map.values()) { a.occluded = false; a._om = 0; }
  }
}
