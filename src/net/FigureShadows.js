import * as THREE from 'three';
import { G } from '../core/Physics.js';
import { moodOf } from '../world/Moods.js';

// Schatten der Figuren auf den leichten Stufen (dort gibt es keine Schattenkarte fuer Bewegliches). Ein Zeichenaufruf fuer alle:
// je Figur ein weicher Fleck unter den Fuessen und, wenn sie in der Sonne steht, ein langer Schatten von der Sonne weg.
const MAX = 40, _o = new THREE.Vector3(), _dn = new THREE.Vector3(0, -1, 0), _m = new THREE.Object3D();

function tex() {
  const c = document.createElement('canvas'); c.width = 128; c.height = 128; const g = c.getContext('2d');
  // links: runder Fleck, rechts: Umriss einer Figur (Beine unten, Kopf oben), weichgezeichnet
  const r = g.createRadialGradient(32, 64, 2, 32, 64, 31); r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.45, 'rgba(255,255,255,0.6)'); r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r; g.fillRect(0, 0, 64, 128);
  g.filter = 'blur(2.5px)'; g.fillStyle = '#fff';
  const box = (x, y, w, h) => { g.beginPath(); g.roundRect(x, y, w, h, 5); g.fill(); };
  box(82, 68, 11, 54); box(99, 68, 11, 54); box(80, 30, 32, 44); box(74, 32, 10, 34); box(108, 32, 10, 34); g.beginPath(); g.arc(96, 19, 9, 0, 7); g.fill();
  const t = new THREE.CanvasTexture(c); t.anisotropy = 4; return t;
}

export class FigureShadows {
  constructor(game) {
    this.game = game;
    const p = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const g = new THREE.InstancedBufferGeometry(); g.index = p.index; g.attributes.position = p.attributes.position; g.attributes.uv = p.attributes.uv;
    this.kind = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 2), 2); this.kind.setUsage(THREE.DynamicDrawUsage); g.setAttribute('aKind', this.kind);
    const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, uniforms: { t: { value: tex() } },
      vertexShader: 'attribute vec2 aKind; varying vec2 vU; varying float vA; void main() { vU = vec2(uv.x * 0.5 + aKind.x * 0.5, uv.y); vA = aKind.y; gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform sampler2D t; varying vec2 vU; varying float vA; void main() { gl_FragColor = vec4(0.0, 0.0, 0.0, texture2D(t, vU).a * vA); }' });
    this.mesh = new THREE.InstancedMesh(g, m, MAX); this.mesh.frustumCulled = false; this.mesh.renderOrder = 1; this.mesh.count = 0; this.mesh.name = 'figurenschatten';
    game.engine.scene.add(this.mesh);
    const mood = moodOf(game.level.M), d = mood.dir, l = Math.hypot(...d);
    this.sun = new THREE.Vector3(d[0] / l, d[1] / l, d[2] / l);
    this.yaw = Math.atan2(this.sun.x, this.sun.z);                                        // Texturseite "Fuesse" zeigt zur Sonne
    this.len = Math.min(4.2, 1.75 * Math.hypot(this.sun.x, this.sun.z) / this.sun.y);
    this.dark = mood.bounce ? 0.5 : 0.22;
    this.tick = 0;
  }

  update(list) {
    const cam = this.game.engine.camera.position, P = this.game.physics, im = this.mesh; let n = 0; this.tick++;
    const put = (x, y, z, w, d, yaw, kind, a) => { if (n >= MAX) return; _m.position.set(x, y, z); _m.rotation.set(0, yaw, 0); _m.scale.set(w, 1, d); _m.updateMatrix(); im.setMatrixAt(n, _m.matrix); this.kind.setXY(n, kind, a); n++; };
    for (const a of list) {
      if (!a.alive || a.dead || a.hiddenForSpectate) continue;
      const q = a.pos.distanceToSquared(cam); if (q > 45 * 45) continue;
      const s = a._sh || (a._sh = { y: a.pos.y, sun: 0, on: false, at: -99 });
      // Boden und Sonne nur alle paar Bilder nachsehen (je Figur versetzt)
      if (this.tick - s.at > (q < 225 ? 4 : 10)) {
        s.at = this.tick;
        const h = P.ray(_o.set(a.pos.x, a.pos.y + 0.6, a.pos.z), _dn, 5, { filter: G.WORLD }); s.y = h ? h.point.y : -99;
        s.on = !P.ray(_o.set(a.pos.x, a.pos.y + 1.2, a.pos.z), this.sun, 70, { filter: G.WORLD });
      }
      s.sun += ((s.on ? 1 : 0) - s.sun) * 0.12;
      const up = a.pos.y - s.y; if (up > 4) continue;
      const k = Math.max(0, 1 - up / 2.2);
      put(a.pos.x, s.y + 0.015, a.pos.z, 1.05, 1.05, 0, 0, 0.62 * k);
      if (s.sun > 0.03) put(a.pos.x - this.sun.x / this.sun.y * up - Math.sin(this.yaw) * this.len * 0.47, s.y + 0.02, a.pos.z - this.sun.z / this.sun.y * up - Math.cos(this.yaw) * this.len * 0.47, 1.15, this.len, this.yaw, 1, this.dark * s.sun);
    }
    im.count = n; if (n) { im.instanceMatrix.needsUpdate = true; this.kind.needsUpdate = true; }
  }
}
