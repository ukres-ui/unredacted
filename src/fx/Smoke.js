import * as THREE from 'three';
import { G } from '../core/Physics.js';

// Rauchwolken der Rauchgranate: wenige grosse, weiche Sprites (Billboards in einem einzigen Zeichenaufruf je Wolke).
// "Tiefenausblendung" ohne Tiefenpuffer: beim Entstehen werden die Waende, der Boden und die Decke um die Wolke herum
// gemessen (Strahlen in die Physik) und als Ebenen in den Shader gegeben. Jedes Sprite blendet weich aus, wenn es einer
// Ebene nahekommt, so schneidet kein Sprite hart in eine Wand. Dazu blenden Sprites nahe der Kamera aus.
// Kostet auf jeder Grafikstufe fast nichts: turbo 6 Sprites, low 8, medium 12, high 16. Keine Lichter, kein Zusatzdurchlauf.
// Gleiche Form wie der Server (src/shared/gear.js, cloudR): waechst in 1,8 s, schrumpft in den letzten 3,5 s auf die Haelfte.

const MAXP = 8;
let TEX = null;
function blobTex() {
  if (TEX) return TEX;
  const s = 128, c = document.createElement('canvas');
  c.width = c.height = s;
  const g = c.getContext('2d'), img = g.createImageData(s, s);
  const h = (x, y, k) => { const v = Math.sin(x * 12.9898 + y * 78.233 + k * 37.719) * 43758.5453; return v - Math.floor(v); };
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
    const dx = x / s - 0.5, dy = y / s - 0.5, r = Math.sqrt(dx * dx + dy * dy) * 2;
    let n = 0, a = 1, f = 3, tot = 0;
    for (let o = 0; o < 4; o++) {
      const gx = x * f / s, gy = y * f / s, ix = Math.floor(gx), iy = Math.floor(gy);
      let fx = gx - ix, fy = gy - iy; fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
      const a0 = h(ix, iy, o), a1 = h(ix + 1, iy, o), b0 = h(ix, iy + 1, o), b1 = h(ix + 1, iy + 1, o);
      n += a * ((a0 + (a1 - a0) * fx) * (1 - fy) + (b0 + (b1 - b0) * fx) * fy); tot += a; a *= 0.5; f *= 2;
    }
    n /= tot;
    const edge = Math.max(0, 1 - r);
    const v = edge * edge * (3 - 2 * edge) * (0.55 + 0.9 * n);
    const i = (y * s + x) * 4, sh = 150 + 105 * n;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = sh;
    img.data[i + 3] = Math.min(255, v * 255);
  }
  g.putImageData(img, 0, 0);
  TEX = new THREE.CanvasTexture(c);
  TEX.colorSpace = THREE.NoColorSpace;
  return TEX;
}

let GEO = null;
function quad() {
  if (GEO) return GEO;
  GEO = new THREE.PlaneGeometry(1, 1);
  return GEO;
}

const VERT = `
  attribute vec4 iOff; attribute vec2 iSeed;
  uniform vec3 uCenter; uniform float uR, uTime, uLift;
  varying vec2 vUv; varying vec3 vW; varying float vD; varying float vS;
  void main() {
    float size = iOff.w * uR;
    vec3 c = uCenter + iOff.xyz * uR * 0.62;
    c.y += uLift * (0.4 + iSeed.y) + sin(uTime * 0.23 + iSeed.x * 6.28) * 0.1;
    vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
    vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
    float a = iSeed.x * 6.2831 + uTime * 0.07 * (iSeed.y - 0.5);
    float ca = cos(a), sa = sin(a);
    vec2 p = vec2(ca * position.x - sa * position.y, sa * position.x + ca * position.y);
    vec3 w = c + (right * p.x + up * p.y) * size;
    vW = w; vUv = uv; vS = iSeed.y;
    vD = -(viewMatrix * vec4(c, 1.0)).z;
    gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
  }`;
const FRAG = `
  uniform sampler2D map; uniform vec3 uTint; uniform float uFade, uDens, uSoft, uNear;
  uniform vec4 uPlanes[${MAXP}];
  varying vec2 vUv; varying vec3 vW; varying float vD; varying float vS;
  void main() {
    vec4 t = texture2D(map, vUv);
    float a = t.a * uDens * uFade * (0.8 + 0.4 * vS);
    for (int i = 0; i < ${MAXP}; i++) a *= smoothstep(0.0, uSoft, dot(uPlanes[i].xyz, vW) + uPlanes[i].w);
    a *= smoothstep(0.2, uNear, vD);
    if (a < 0.004) discard;
    gl_FragColor = vec4(uTint * (0.72 + 0.5 * t.r), min(0.96, a));
  }`;

const _v = new THREE.Vector3(), _d = new THREE.Vector3();
const DIRS = [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0.707, 0, 0.707], [-0.707, 0, 0.707], [0.707, 0, -0.707], [-0.707, 0, -0.707], [0, 1, 0], [0, -1, 0]];

class Cloud {
  constructor(sys, id, pos, age, dur, R) {
    this.sys = sys; this.id = id; this.age = age; this.dur = dur; this.R = R;
    this.center = new THREE.Vector3(pos.x, pos.y + 1.3, pos.z);
    this.dying = 0;
    const n = sys.count, rs = ((id * 9301 + 49297) % 233280) / 233280;
    let seed = rs * 1000 + 7;
    const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const off = new Float32Array(n * 4), sd = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      // gleichmaessig in einer abgeflachten Kugel, ein paar Sprites sehr nahe der Mitte
      let x, y, z;
      do { x = rand() * 2 - 1; y = rand() * 2 - 1; z = rand() * 2 - 1; } while (x * x + y * y + z * z > 1);
      off.set([x * 1.15, y * 0.42, z * 1.15, 0.85 + rand() * 0.55], i * 4);
      sd.set([rand(), rand()], i * 2);
    }
    const g = new THREE.InstancedBufferGeometry();
    const q = quad();
    g.index = q.index; g.setAttribute('position', q.attributes.position); g.setAttribute('uv', q.attributes.uv);
    g.setAttribute('iOff', new THREE.InstancedBufferAttribute(off, 4));
    g.setAttribute('iSeed', new THREE.InstancedBufferAttribute(sd, 2));
    g.instanceCount = n;
    this.planes = this._measure();
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, depthTest: true, fog: false, toneMapped: false,
      uniforms: {
        map: { value: blobTex() }, uCenter: { value: this.center }, uR: { value: 1 }, uTime: { value: 0 }, uLift: { value: 0 }, uTint: { value: new THREE.Vector3(0.5, 0.5, 0.5) },
        uFade: { value: 1 }, uDens: { value: sys.dens }, uSoft: { value: 0.9 }, uNear: { value: 1.7 }, uPlanes: { value: this.planes },
      },
    });
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 6;
    sys.game.engine.scene.add(this.mesh);
  }

  // Waende, Boden und Decke rund um die Wolke messen
  _measure() {
    const P = this.sys.game.physics, out = [];
    const o = this.center, reach = this.R + 1.8;
    const hits = [];
    for (const [x, y, z] of DIRS) {
      _d.set(x, y, z);
      const h = P.ray(o, _d, reach, { filter: G.WORLD });
      if (h) hits.push({ n: h.normal.clone(), w: -h.normal.dot(h.point), d: h.distance });
    }
    hits.sort((a, b) => a.d - b.d);
    for (const h of hits) {
      if (out.some((q) => q.n.dot(h.n) > 0.97 && Math.abs(q.w - h.w) < 0.2)) continue;
      out.push(h);
      if (out.length >= MAXP) break;
    }
    const arr = [];
    for (let i = 0; i < MAXP; i++) arr.push(out[i] ? new THREE.Vector4(out[i].n.x, out[i].n.y, out[i].n.z, out[i].w) : new THREE.Vector4(0, 0, 0, 1000));
    this.hit = out;
    return arr;
  }

  // Radius wie auf dem Server
  radius() {
    const grow = Math.min(1, 0.3 + this.age / 1.8), left = this.dur - this.age;
    return this.R * grow * (left < 3.5 ? 0.5 + 0.5 * Math.max(0, left) / 3.5 : 1);
  }

  update(dt, time, tint) {
    this.age += dt;
    if (this.dying > 0) this.dying += dt;
    const left = this.dur - this.age;
    const u = this.mat.uniforms;
    u.uR.value = this.radius() * 1.18;
    u.uTime.value = time;
    u.uLift.value = Math.min(0.9, this.age * 0.06);
    const fadeIn = Math.min(1, 0.2 + this.age / 0.9);
    u.uFade.value = fadeIn * (left < 3.5 ? Math.max(0, left) / 3.5 : 1) * (this.dying ? Math.max(0, 1 - this.dying / 0.7) : 1);
    u.uTint.value.set(tint, tint * 1.01, tint * 1.03);
    return left > 0 && !(this.dying && this.dying > 0.7);
  }

  // Wie dicht ist der Rauch an diesem Punkt (0..1)? Fuer das graue Bild, wenn man mittendrin steht.
  densityAt(p) {
    const R = this.radius();
    _v.copy(p).sub(this.center); _v.y *= 1.5;
    const d = _v.length();
    const k = Math.max(0, Math.min(1, (R * 0.95 - d) / (R * 0.6)));
    if (k <= 0) return 0;
    for (const h of this.hit) if (h.n.dot(p) + h.w < -0.1) return 0;      // hinter einer Wand
    return k * k * (3 - 2 * k) * this.mat.uniforms.uFade.value;
  }

  dispose() { this.mesh.removeFromParent(); this.mesh.geometry.dispose(); this.mat.dispose(); }
}

export class SmokeSystem {
  constructor(game) {
    this.game = game;
    this.clouds = new Map();
    const pre = game.settings.get('preset');
    this.count = pre === 'turbo' ? 6 : pre === 'low' ? 8 : pre === 'medium' ? 12 : 16;     // wenige grosse Sprites: muss auch auf einer Intel-UHD fluessig bleiben
    this.dens = pre === 'turbo' ? 0.8 : 0.72;
    this.time = 0;
    this.tintT = 0; this.tint = 0.45;
  }

  add(id, pos, age, dur, R) {
    this.remove(id, true);
    const c = new Cloud(this, id, pos, age, dur, R);
    this.clouds.set(id, c);
    return c;
  }
  remove(id, now = false) {
    const c = this.clouds.get(id);
    if (!c) return;
    if (now) { c.dispose(); this.clouds.delete(id); } else if (!c.dying) c.dying = 0.001;
  }
  clear() { for (const c of this.clouds.values()) c.dispose(); this.clouds.clear(); }

  // Helligkeit des Rauchs: auf turbo/low zeichnet alles ohne Lichtberechnung (heller), sonst etwas dunkler
  _tint() { return this.game.settings.get('turbo') ? 0.56 : 0.44; }

  update(dt) {
    this.time += dt;
    this.tintT -= dt;
    for (const [id, c] of this.clouds) {
      if (this.tintT <= 0) c.tint = this._tint();
      if (!c.update(dt, this.time, c.tint ?? this.tint)) { c.dispose(); this.clouds.delete(id); }
    }
    if (this.tintT <= 0) this.tintT = 0.6;
  }

  // dichtester Rauch an einem Punkt (Kamera)
  densityAt(p) {
    let m = 0;
    for (const c of this.clouds.values()) m = Math.max(m, c.densityAt(p));
    return m;
  }
}
