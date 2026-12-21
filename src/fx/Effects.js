import * as THREE from 'three';
import { G } from '../core/Physics.js';
import { SHRINK } from '../weapons/Viewmodel.js';

// Effekte: Muendungsfeuer, Rauch, Funken, Staub, Blut, Einschussloecher, Huelsen mit Physik, Explosion.
// Texturen werden beim Start gemalt (keine Zusatzdateien noetig). (UE: Niagara-Systeme + Decals.)

function canvasTex(size, draw, srgb = true) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function noise2(x, y, seed) {
  const s = Math.sin(x * 12.9898 + y * 78.233 + seed * 37.719) * 43758.5453;
  return s - Math.floor(s);
}

const TEX = {
  soft: () => canvasTex(64, (g, s) => {
    const r = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.4, 'rgba(255,255,255,0.55)'); r.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = r; g.fillRect(0, 0, s, s);
  }),
  smoke: () => canvasTex(128, (g, s) => {
    const img = g.createImageData(s, s);
    for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
      const dx = x / s - 0.5, dy = y / s - 0.5;
      const r = Math.sqrt(dx * dx + dy * dy) * 2;
      let n = 0, a = 1, f = 3;
      // weich interpolierter Wertrauschen (statt Bloecken): Rauch wirkt wolkig, nicht pixelig
      for (let o = 0; o < 4; o++) {
        const gx = x * f / s, gy = y * f / s, ix = Math.floor(gx), iy = Math.floor(gy);
        let fx = gx - ix, fy = gy - iy; fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
        const a0 = noise2(ix, iy, o), a1 = noise2(ix + 1, iy, o), b0 = noise2(ix, iy + 1, o), b1 = noise2(ix + 1, iy + 1, o);
        n += a * ((a0 + (a1 - a0) * fx) * (1 - fy) + (b0 + (b1 - b0) * fx) * fy);
        a *= 0.5; f *= 2;
      }
      const v = Math.max(0, 1 - r) * (0.3 + 0.7 * Math.min(1, n / 1.0));
      const i = (y * s + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = 255;
      img.data[i + 3] = Math.min(255, v * v * 330);
    }
    g.putImageData(img, 0, 0);
    // weicher machen
    g.filter = 'blur(3px)'; g.drawImage(g.canvas, 0, 0);
  }),
  // Muendungsfeuer: weiss-heisser Kern, orange Hof und ungleichmaessige, spitz zulaufende Gasstrahlen
  // (additiv gemalt, damit sich ueberlappende Strahlen aufhellen wie echtes Muendungsgas)
  flash: () => canvasTex(256, (g, s) => {
    g.translate(s / 2, s / 2);
    g.globalCompositeOperation = 'lighter';
    const nR = 7 + Math.floor(Math.random() * 4);
    for (let i = 0; i < nR; i++) {
      const a = (i / nR) * Math.PI * 2 + (Math.random() - 0.5) * 0.5;
      const len = s * (0.26 + Math.random() * 0.22), w = s * (0.035 + Math.random() * 0.04);
      g.save(); g.rotate(a);
      const lg = g.createLinearGradient(0, 0, len, 0);
      lg.addColorStop(0, 'rgba(255,205,120,0.85)'); lg.addColorStop(0.5, 'rgba(255,140,50,0.4)'); lg.addColorStop(1, 'rgba(255,90,10,0)');
      g.fillStyle = lg;
      g.beginPath(); g.moveTo(0, -w); g.quadraticCurveTo(len * 0.5, -w * 0.6, len, 0); g.quadraticCurveTo(len * 0.5, w * 0.6, 0, w); g.closePath(); g.fill();
      g.restore();
    }
    let r = g.createRadialGradient(0, 0, 0, 0, 0, s * 0.3);
    r.addColorStop(0, 'rgba(255,255,245,1)'); r.addColorStop(0.18, 'rgba(255,225,160,0.9)'); r.addColorStop(0.5, 'rgba(255,140,45,0.32)'); r.addColorStop(1, 'rgba(255,80,0,0)');
    g.fillStyle = r; g.beginPath(); g.arc(0, 0, s * 0.3, 0, Math.PI * 2); g.fill();
  }),
  hole: () => canvasTex(64, (g, s) => {
    const c = s / 2;
    const r = g.createRadialGradient(c, c, 0, c, c, c);
    r.addColorStop(0, 'rgba(5,5,5,1)'); r.addColorStop(0.18, 'rgba(10,10,10,0.98)'); r.addColorStop(0.3, 'rgba(40,38,35,0.75)');
    r.addColorStop(0.55, 'rgba(70,66,60,0.35)'); r.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = r; g.fillRect(0, 0, s, s);
    g.strokeStyle = 'rgba(20,20,20,0.6)';
    for (let i = 0; i < 7; i++) {
      const a = Math.random() * Math.PI * 2, l = s * (0.18 + Math.random() * 0.22);
      g.beginPath(); g.moveTo(c, c); g.lineTo(c + Math.cos(a) * l, c + Math.sin(a) * l); g.stroke();
    }
  }),
  scorch: () => canvasTex(256, (g, s) => {
    const c = s / 2;
    for (let i = 0; i < 260; i++) {
      const a = Math.random() * Math.PI * 2, d = Math.pow(Math.random(), 0.7) * c;
      const r = 6 + Math.random() * 26;
      const x = c + Math.cos(a) * d, y = c + Math.sin(a) * d;
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      const al = 0.22 * (1 - d / c);
      gr.addColorStop(0, `rgba(8,7,6,${al})`); gr.addColorStop(1, 'rgba(8,7,6,0)');
      g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2);
    }
  }),
  // Einschussloecher je Material (Atlas 2x2: Beton, Metall, Holz, Holz-Austritt)
  holes: () => canvasTex(512, (g, S) => {
    const s = S / 2;
    const cell = (ix, iy, fn) => { g.save(); g.translate(ix * s, iy * s); g.beginPath(); g.rect(0, 0, s, s); g.clip(); fn(s / 2); g.restore(); };
    const rnd = (a, b) => a + Math.random() * (b - a);
    // Beton: Krater mit abgeplatztem Rand, Staubhof, Risse
    cell(0, 1, (c) => {
      let r = g.createRadialGradient(c, c, 0, c, c, c);
      r.addColorStop(0, 'rgba(150,146,138,0.0)'); r.addColorStop(0.35, 'rgba(160,156,148,0.35)'); r.addColorStop(0.75, 'rgba(120,116,110,0.18)'); r.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = r; g.fillRect(0, 0, 2 * c, 2 * c);
      g.fillStyle = 'rgba(70,68,64,0.9)';
      g.beginPath();
      for (let i = 0; i <= 14; i++) { const a = i / 14 * Math.PI * 2, rr = c * rnd(0.22, 0.38); g.lineTo(c + Math.cos(a) * rr, c + Math.sin(a) * rr); }
      g.fill();
      r = g.createRadialGradient(c, c, 0, c, c, c * 0.2);
      r.addColorStop(0, 'rgba(6,6,6,1)'); r.addColorStop(1, 'rgba(25,24,22,0.95)');
      g.fillStyle = r; g.beginPath(); g.arc(c, c, c * 0.17, 0, Math.PI * 2); g.fill();
      g.strokeStyle = 'rgba(30,29,27,0.7)'; g.lineWidth = 1.4;
      for (let i = 0; i < 6; i++) { const a = rnd(0, 6.28); let x = c, y = c; g.beginPath(); g.moveTo(x, y); for (let k = 0; k < 4; k++) { x += Math.cos(a + rnd(-0.5, 0.5)) * c * 0.17; y += Math.sin(a + rnd(-0.5, 0.5)) * c * 0.17; g.lineTo(x, y); } g.stroke(); }
    });
    // Metall: kleines Loch, blanker Ring
    cell(1, 1, (c) => {
      const r = g.createRadialGradient(c, c, c * 0.12, c, c, c * 0.5);
      r.addColorStop(0, 'rgba(225,222,215,0.95)'); r.addColorStop(0.45, 'rgba(160,158,152,0.55)'); r.addColorStop(1, 'rgba(60,58,55,0)');
      g.fillStyle = r; g.fillRect(0, 0, 2 * c, 2 * c);
      g.fillStyle = 'rgba(4,4,4,1)'; g.beginPath(); g.arc(c, c, c * 0.14, 0, Math.PI * 2); g.fill();
      g.strokeStyle = 'rgba(40,38,36,0.8)'; g.lineWidth = 2; g.beginPath(); g.arc(c, c, c * 0.17, 0, Math.PI * 2); g.stroke();
    });
    // Holz: Loch mit hellen, aufgerissenen Fasern; Mitte bleibt offen (echtes Loch kommt aus der Maske der Platte)
    const woodHole = (c, exit) => {
      // Loch-Rand passend zum echten Loch in der Holzplatte: Mitte offen, ausgefranster dunkler Rand, helle Fasern
      const r0 = c * (exit ? 0.3 : 0.24);
      g.fillStyle = 'rgba(48,32,18,0.9)';
      g.beginPath();
      for (let i = 0; i <= 28; i++) { const a = i / 28 * Math.PI * 2, rr = r0 * (1.25 + Math.random() * (exit ? 0.6 : 0.3)); g.lineTo(c + Math.cos(a) * rr, c + Math.sin(a) * rr); }
      g.closePath(); g.fill();
      g.globalCompositeOperation = 'destination-out';
      g.beginPath();
      for (let i = 0; i <= 22; i++) { const a = i / 22 * Math.PI * 2, rr = r0 * (0.95 + Math.random() * 0.12); g.lineTo(c + Math.cos(a) * rr, c + Math.sin(a) * rr); }
      g.closePath(); g.fill();
      g.globalCompositeOperation = 'source-over';
      // aufgerissene, helle Holzfasern rundherum
      g.strokeStyle = 'rgba(222,190,140,0.95)';
      for (let i = 0; i < (exit ? 34 : 18); i++) {
        const a = rnd(0, 6.28), l = r0 * (exit ? rnd(1.6, 3.2) : rnd(1.3, 2.0));
        g.lineWidth = exit ? rnd(2, 5) : rnd(1, 2.5);
        g.beginPath(); g.moveTo(c + Math.cos(a) * r0 * 1.15, c + Math.sin(a) * r0 * 1.15);
        g.lineTo(c + Math.cos(a + rnd(-0.1, 0.1)) * l, c + Math.sin(a + rnd(-0.1, 0.1)) * l); g.stroke();
      }
      const r = g.createRadialGradient(c, c, r0, c, c, r0 * (exit ? 3.4 : 2.4));
      r.addColorStop(0, 'rgba(60,40,22,0.45)'); r.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = r; g.fillRect(0, 0, 2 * c, 2 * c);
    };
    cell(0, 0, (c) => woodHole(c, false));
    cell(1, 0, (c) => woodHole(c, true));
  }),
  // Holzsplitter (schmaler heller Strich) fuer Partikel
  splinter: () => canvasTex(64, (g, s) => {
    const r = g.createLinearGradient(0, s / 2, s, s / 2);
    r.addColorStop(0, 'rgba(255,255,255,0)'); r.addColorStop(0.2, 'rgba(255,255,255,1)'); r.addColorStop(0.8, 'rgba(255,255,255,1)'); r.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = r; g.fillRect(4, s / 2 - 3, s - 8, 6);
  }),
  blood: () => canvasTex(256, (g, s) => {
    const c = s / 2;
    // dunkler Kern, Spritzer mit Auslaeufern in eine Richtung
    for (let i = 0; i < 70; i++) {
      const a = Math.random() * Math.PI * 2, d = Math.pow(Math.random(), 1.8) * c * 0.85;
      const r = 3 + Math.random() * 20 * (1 - d / c);
      g.fillStyle = `rgba(${55 + Math.random() * 25},${3 + Math.random() * 4},${3 + Math.random() * 4},${0.55 + Math.random() * 0.45})`;
      g.beginPath(); g.ellipse(c + Math.cos(a) * d, c + Math.sin(a) * d, r, r * (0.6 + Math.random() * 0.5), a, 0, Math.PI * 2); g.fill();
    }
    g.strokeStyle = 'rgba(60,4,4,0.85)';
    for (let i = 0; i < 14; i++) {
      const a = Math.random() * Math.PI * 2, l = c * (0.5 + Math.random() * 0.45);
      g.lineWidth = 1 + Math.random() * 3;
      g.beginPath(); g.moveTo(c, c); g.lineTo(c + Math.cos(a) * l, c + Math.sin(a) * l); g.stroke();
      g.fillStyle = 'rgba(60,4,4,0.9)'; g.beginPath(); g.arc(c + Math.cos(a) * l, c + Math.sin(a) * l, 2 + Math.random() * 3, 0, 6.28); g.fill();
    }
  }),
};

// Partikel als Punkte mit eigener Groesse/Farbe/Transparenz pro Teilchen
class Particles {
  constructor(scene, tex, { max = 1500, blending = THREE.NormalBlending, gravity = 0, drag = 0.5, lit = false } = {}) {
    this.max = max;
    this.gravity = gravity;
    this.drag = drag;
    this.n = 0;
    this.pos = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.col = new Float32Array(max * 4);
    this.size = new Float32Array(max);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max);
    this.size0 = new Float32Array(max);
    this.size1 = new Float32Array(max);
    this.alpha0 = new Float32Array(max);
    this.rot = new Float32Array(max);
    const geo = new THREE.BufferGeometry();
    this.aPos = new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage);
    this.aCol = new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage);
    this.aSize = new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage);
    this.aRot = new THREE.BufferAttribute(this.rot, 1).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', this.aPos);
    geo.setAttribute('color', this.aCol);
    geo.setAttribute('size', this.aSize);
    geo.setAttribute('rot', this.aRot);
    geo.setDrawRange(0, 0);
    this.mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending,
      uniforms: { map: { value: tex }, scale: { value: innerHeight / 2 }, lightBoost: { value: 1 }, nearFade: { value: 0 }, maxSize: { value: 380 } },
      vertexShader: `
        attribute float size; attribute vec4 color; attribute float rot;
        uniform float scale; uniform float nearFade; uniform float maxSize; varying vec4 vC; varying float vR;
        void main(){ vC = color; vR = rot; vec4 mv = modelViewMatrix * vec4(position,1.0);
          float d = max(0.05, -mv.z);
          // nahe Teilchen ausblenden und Groesse deckeln: ein Rauchball direkt vor der Linse wuerde sonst den ganzen Schirm fuellen
          vC.a *= nearFade > 0.0 ? smoothstep(nearFade * 0.35, nearFade, d) : 1.0;
          gl_PointSize = min(maxSize, size * scale / d); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `
        uniform sampler2D map; uniform float lightBoost; varying vec4 vC; varying float vR;
        void main(){ vec2 p = gl_PointCoord - 0.5; float c = cos(vR), s = sin(vR); p = vec2(c*p.x - s*p.y, s*p.x + c*p.y) + 0.5;
          vec4 t = texture2D(map, p); gl_FragColor = vec4(t.rgb * vC.rgb * lightBoost, t.a * vC.a); if (gl_FragColor.a < 0.003) discard; }`,
    });
    this.points = new THREE.Points(geo, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 4;
    scene.add(this.points);
    this.colors = new Float32Array(max * 3);
  }

  // q = Anteil der Teilchen, die wirklich entstehen (Turbo-Grafik: weniger)
  emit(p, v, { life = 1, size0 = 0.1, size1 = 0.3, color = [1, 1, 1], alpha = 1, rot = Math.random() * 6.28 } = {}) {
    if (this.q < 1 && Math.random() > this.q) return;
    let i = this.n;
    if (i >= this.max) {
      // aeltestes ersetzen
      let oldest = 0, ol = Infinity;
      for (let k = 0; k < this.max; k++) { const rem = this.maxLife[k] - this.life[k]; if (rem < ol) { ol = rem; oldest = k; } }
      i = oldest;
    } else this.n++;
    this.pos.set([p.x, p.y, p.z], i * 3);
    this.vel.set([v.x, v.y, v.z], i * 3);
    this.colors.set(color, i * 3);
    this.life[i] = 0; this.maxLife[i] = life;
    this.size0[i] = size0; this.size1[i] = size1; this.alpha0[i] = alpha; this.rot[i] = rot;
  }

  update(dt) {
    // nichts in der Luft: nichts rechnen und nichts zur Grafikkarte schicken
    if (!this.n) { if (this.points.visible) { this.points.visible = false; this.points.geometry.setDrawRange(0, 0); } return; }
    this.points.visible = true;
    const g = this.gravity, dr = Math.exp(-this.drag * dt);
    let i = 0;
    while (i < this.n) {
      this.life[i] += dt;
      if (this.life[i] >= this.maxLife[i]) {
        // mit dem letzten tauschen
        const j = this.n - 1;
        if (i !== j) {
          for (const [arr, w] of [[this.pos, 3], [this.vel, 3], [this.colors, 3]]) arr.copyWithin(i * w, j * w, j * w + w);
          for (const arr of [this.life, this.maxLife, this.size0, this.size1, this.alpha0, this.rot]) arr[i] = arr[j];
        }
        this.n--;
        continue;
      }
      const k = this.life[i] / this.maxLife[i];
      const b = i * 3;
      this.vel[b + 1] -= g * dt;
      this.vel[b] *= dr; this.vel[b + 1] *= dr; this.vel[b + 2] *= dr;
      this.pos[b] += this.vel[b] * dt; this.pos[b + 1] += this.vel[b + 1] * dt; this.pos[b + 2] += this.vel[b + 2] * dt;
      if (g > 0 && this.pos[b + 1] < 0.01) { this.pos[b + 1] = 0.01; this.vel[b + 1] *= -0.3; this.vel[b] *= 0.6; this.vel[b + 2] *= 0.6; }
      this.size[i] = this.size0[i] + (this.size1[i] - this.size0[i]) * Math.sqrt(k);
      const fadeIn = Math.min(1, k * 8);
      const a = this.alpha0[i] * fadeIn * (1 - k) * (1 - k * 0.3);
      const c4 = i * 4; this.col[c4] = this.colors[b]; this.col[c4 + 1] = this.colors[b + 1]; this.col[c4 + 2] = this.colors[b + 2]; this.col[c4 + 3] = a;
      this.rot[i] += dt * 0.25;
      i++;
    }
    // nur den benutzten Teil hochladen
    for (const a of [this.aPos, this.aCol, this.aSize, this.aRot]) { a.clearUpdateRanges(); a.addUpdateRange(0, this.n * a.itemSize); a.needsUpdate = true; }
    this.points.geometry.setDrawRange(0, this.n);
    this.mat.uniforms.scale.value = (innerHeight * (this.pixelRatio || 1)) / 2 / Math.tan((this.camFov || 68) * Math.PI / 360);
  }
}

export class Effects {
  constructor(game) {
    this.game = game;
    const s = game.engine.scene;
    this.tex = {};
    for (const [k, f] of Object.entries(TEX)) this.tex[k] = f();
    this.smoke = new Particles(s, this.tex.smoke, { max: 1200, drag: 0.8 });
    this.fire = new Particles(s, this.tex.soft, { max: 600, blending: THREE.AdditiveBlending, drag: 2.0 });
    this.sparks = new Particles(s, this.tex.soft, { max: 900, blending: THREE.AdditiveBlending, gravity: 9.81, drag: 0.4 });
    this.dust = new Particles(s, this.tex.smoke, { max: 1400, gravity: 0.4, drag: 1.4 });
    this.bloodP = new Particles(s, this.tex.soft, { max: 600, gravity: 9.81, drag: 0.8 });
    this.debris = new Particles(s, this.tex.soft, { max: 600, gravity: 9.81, drag: 0.15 });
    this.splinters = new Particles(s, this.tex.splinter, { max: 500, gravity: 9.81, drag: 0.6 });
    this.chips = new Particles(s, this.tex.soft, { max: 500, gravity: 9.81, drag: 0.3 });
    this.systems = [this.smoke, this.fire, this.sparks, this.dust, this.bloodP, this.debris, this.splinters, this.chips];
    this.splinters.mat.uniforms.lightBoost.value = 0.35;
    // grosse, weiche Teilchen nahe der Kamera ausblenden (Fuellrate)
    this.smoke.mat.uniforms.nearFade.value = 2.2;
    this.dust.mat.uniforms.nearFade.value = 1.4;
    this.fire.mat.uniforms.nearFade.value = 1.2;
    this.chips.mat.uniforms.lightBoost.value = 0.3;
    // unbeleuchtete Teilchen an das Nachtlicht anpassen (Rauch und Staub sonst zu hell)
    this.smoke.mat.uniforms.lightBoost.value = 0.32;
    this.dust.mat.uniforms.lightBoost.value = 0.22;
    this.debris.mat.uniforms.lightBoost.value = 0.25;
    this.bloodP.mat.uniforms.lightBoost.value = 0.4;
    this.sparks.mat.uniforms.lightBoost.value = 2.5;
    this.fire.mat.uniforms.lightBoost.value = 1.5;
    // Muendungsblitz (im verkleinerten Raum der Ego-Waffe) + Lichtblitz in der Welt
    this.flashMat = new THREE.SpriteMaterial({ map: this.tex.flash, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, color: 0xffffff });
    this.flashSprites = [];
    this.muzzleLight = new THREE.PointLight(0xffb066, 0, 12, 2);
    this.muzzleLight.castShadow = false;
    s.add(this.muzzleLight);
    this.muzzleT = 0;
    // Einschussloecher / Blut / Brandflecken
    this.decals = [];
    this.holeMat = new THREE.MeshStandardMaterial({ map: this.tex.hole, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, roughness: 0.9 });
    // Einschussloecher als Instanzen (ein Zeichenaufruf fuer alle, statt einem je Loch)
    this.holeGeo = new THREE.PlaneGeometry(1, 1);
    this.holeGeo.setAttribute('cell', new THREE.InstancedBufferAttribute(new Float32Array(400 * 2), 2));
    const hm = new THREE.MeshStandardMaterial({ map: this.tex.holes, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, roughness: 0.85, metalness: 0 });
    hm.userData.turboPre = 'loch';
    hm.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 cell;')
        .replace('#include <uv_vertex>', '#include <uv_vertex>\n#ifdef USE_MAP\nvMapUv = vMapUv * 0.5 + cell * 0.5;\n#endif');
    };
    this.holes = new THREE.InstancedMesh(this.holeGeo, hm, 400);
    this.holes.count = 0;
    this.holes.frustumCulled = false;
    this.holes.receiveShadow = true;
    this.holes.renderOrder = 2;
    s.add(this.holes);
    this.holeN = 0;
    this._hm = new THREE.Matrix4();
    this.bloodMat = new THREE.MeshStandardMaterial({ map: this.tex.blood, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, roughness: 0.4 });
    this.scorchMat = new THREE.MeshBasicMaterial({ map: this.tex.scorch, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 });
    this.decalGeo = new THREE.PlaneGeometry(1, 1);
    // Huelsen
    this.casings = [];
    this.casingGeo = new THREE.CylinderGeometry(1, 1, 1, 10);
    this.brass = new THREE.MeshStandardMaterial({ color: 0xb5893d, metalness: 1, roughness: 0.32 });
    this.steelCase = new THREE.MeshStandardMaterial({ color: 0x7a6a45, metalness: 0.85, roughness: 0.45 });
    // Explosionslicht
    this.boomLight = new THREE.PointLight(0xffa860, 0, 40, 2);
    s.add(this.boomLight);
    this.boomT = 0;
  }

  // Turbo-Grafik: ein Drittel der Teilchen, keine bildschirmfuellenden Rauchballen
  setQuality(turbo) {
    this.turbo = turbo;
    for (const p of this.systems) { p.q = turbo ? 0.35 : 1; p.mat.uniforms.maxSize.value = turbo ? 90 : 380; }
  }

  muzzleFlash(pos, dir, vm, scale = 1) {
    // Sprite haengt am Muendungs-Anschluss der Ego-Waffe (verkleinerter Raum)
    const sock = vm.sockets.muzzle;
    if (sock) {
      for (let i = 0; i < 2; i++) {
        let sp = this.flashSprites.find((s) => !s.visible);
        if (!sp) { sp = new THREE.Sprite(this.flashMat.clone()); sp.renderOrder = 10; this.flashSprites.push(sp); }
        sock.add(sp);
        const base = (0.09 + Math.random() * 0.05) * scale / vm.k;
        sp.scale.setScalar(base * (i ? 0.6 : 1));
        sp.position.set(0, 0, -base * (i ? 0.9 : 0.3));
        sp.material.rotation = Math.random() * Math.PI * 2;
        sp.material.opacity = 1;
        sp.visible = true;
        sp.userData.t = 0.045 + Math.random() * 0.02;
      }
    }
    this.muzzleLight.position.copy(pos).addScaledVector(dir, 0.1);
    this.muzzleLight.intensity = 140 * scale;
    this.muzzleT = 0.05;
    // Rauch aus der Muendung: schneller Druckwellen-Puff nach vorn/zur Seite + langsamer Schleier, der stehen bleibt
    for (let i = 0; i < 3; i++) {
      this.smoke.emit(pos, dir.clone().multiplyScalar(0.6 + Math.random() * 0.8).add(new THREE.Vector3(0, 0.25, 0)), { life: 1.2 + Math.random(), size0: 0.03, size1: 0.35, color: [0.75, 0.75, 0.75], alpha: 0.18 });
    }
    const side = new THREE.Vector3(-dir.z, 0, dir.x).normalize();
    for (let i = 0; i < 4; i++) {
      const v = dir.clone().multiplyScalar(2.5 + Math.random() * 3).addScaledVector(side, (Math.random() - 0.5) * 3.5).add(new THREE.Vector3(0, (Math.random() - 0.3) * 1.2, 0));
      this.smoke.emit(pos.clone().addScaledVector(dir, 0.15), v, { life: 0.35 + Math.random() * 0.3, size0: 0.05, size1: 0.45, color: [0.82, 0.8, 0.76], alpha: 0.22 });
    }
    const indoor = this.game.player ? (this.game.player.indoor || 0) : 0;
    this.smoke.emit(pos.clone().addScaledVector(dir, 0.6), dir.clone().multiplyScalar(0.35).add(new THREE.Vector3(0, 0.06, 0)),
      { life: 3 + Math.random() * 2.5, size0: 0.25, size1: 1.3 + indoor * 0.6, color: [0.7, 0.69, 0.66], alpha: 0.05 + indoor * 0.04 });
    for (let i = 0; i < 4; i++) {
      const v = dir.clone().multiplyScalar(8 + Math.random() * 10).add(new THREE.Vector3((Math.random() - 0.5) * 3, (Math.random() - 0.5) * 3, (Math.random() - 0.5) * 3));
      this.sparks.emit(pos, v, { life: 0.06 + Math.random() * 0.06, size0: 0.015, size1: 0.005, color: [1, 0.75, 0.4], alpha: 1 });
    }
  }

  // Muendungsfeuer eines Gegners (in der Welt)
  muzzleFlashWorld(pos) {
    // feste kleine Sammlung wiederverwenden (frueher entstand je Schuss ein neues Material, das nie freigegeben wurde)
    const pool = this.worldFlash || (this.worldFlash = Array.from({ length: 10 }, () => { const s = new THREE.Sprite(this.flashMat.clone()); s.visible = false; this.game.engine.scene.add(s); return s; }));
    const s = pool[this.wfI = ((this.wfI || 0) + 1) % pool.length];
    s.position.copy(pos);
    s.scale.setScalar(0.22 + Math.random() * 0.1);
    s.material.rotation = Math.random() * 6.28;
    s.userData.t = 0.05;
    s.visible = true;
    // gleiches Licht wie beim Spieler (jede weitere Lichtquelle kostet ueberall Leistung)
    this.muzzleLight.position.copy(pos);
    this.muzzleLight.intensity = 150;
    this.muzzleT = 0.05;
    for (let i = 0; i < 3; i++) this.smoke.emit(pos, new THREE.Vector3((Math.random() - 0.5) * 0.4, 0.3, (Math.random() - 0.5) * 0.4), { life: 1.2, size0: 0.04, size1: 0.4, color: [0.7, 0.7, 0.7], alpha: 0.18 });
    if (this.game.dust) this.game.dust.push(pos, 1.6, 0.7);
  }

  casing(pos, vel, data) {
    const g = this.game;
    const P = g.physics;
    const maxC = this.game.settings.get('turbo') ? 10 : 40;
    let c = this.casings.length >= maxC ? this.casings.shift() : null;
    if (c) { P.removeBody(c.body); g.engine.scene.remove(c.mesh); }
    const mesh = new THREE.Mesh(this.casingGeo, data.length > 0.03 ? this.steelCase : this.brass);
    mesh.scale.set(data.radius, data.length, data.radius);
    mesh.position.copy(pos);
    mesh.quaternion.setFromEuler(new THREE.Euler(Math.random(), Math.random() * 6, Math.PI / 2));
    mesh.castShadow = true;
    // Huelse haengt an einem Elternobjekt, damit die Skalierung nicht in die Physik geht
    const holder = new THREE.Group();
    holder.position.copy(pos);
    holder.quaternion.copy(mesh.quaternion);
    mesh.position.set(0, 0, 0); mesh.quaternion.identity();
    holder.add(mesh);
    g.engine.scene.add(holder);
    const desc = P.R.ColliderDesc.cylinder(data.length / 2, data.radius);
    const { body } = P.addDynamic(holder, desc, { mass: data.length > 0.03 ? 0.009 : 0.004, restitution: 0.55, friction: 0.5, angDamp: 0.6, member: G.DEBRIS, filter: G.WORLD | G.DYNAMIC, ccd: true, surface: 'metal' });
    body.setLinvel({ x: vel.x, y: vel.y, z: vel.z }, true);
    body.setAngvel({ x: (Math.random() - 0.5) * 40, y: (Math.random() - 0.5) * 20, z: (Math.random() - 0.5) * 40 }, true);
    this.casings.push({ mesh: holder, body, t: 0, prevVy: vel.y, bounces: 0 });
  }

  impact(point, normal, surface, dir, strength = 1) {
    const n = normal;
    if (this.game.dust) this.game.dust.push(point, 1.1, 0.9 * strength);
    const refl = dir.clone().reflect(n);
    const rnd = (a, b) => a + Math.random() * (b - a);
    const jitter = (k) => new THREE.Vector3(rnd(-k, k), rnd(-k, k), rnd(-k, k));
    if (surface === 'metal') {
      for (let i = 0; i < 14 * strength; i++) {
        const v = refl.clone().multiplyScalar(rnd(4, 11)).add(jitter(3.5));
        this.sparks.emit(point, v, { life: rnd(0.12, 0.45), size0: 0.022, size1: 0.006, color: [1, 0.8, 0.5], alpha: 1 });
      }
      for (let i = 0; i < 2; i++) this.smoke.emit(point.clone().addScaledVector(n, 0.02), n.clone().multiplyScalar(0.3).add(jitter(0.1)), { life: rnd(0.6, 1.1), size0: 0.03, size1: 0.18, color: [0.6, 0.6, 0.6], alpha: 0.2 });
      this.muzzleLight.position.copy(point).addScaledVector(n, 0.1);
      this.muzzleLight.intensity = Math.max(this.muzzleLight.intensity, 40);
      this.muzzleT = Math.max(this.muzzleT, 0.03);
      return;
    }
    if (surface === 'wood' || surface === 'cardboard' || surface === 'crate') {
      // Splitter fliegen gegen die Schussrichtung zurueck, Saegemehl staubt
      const col = surface === 'wood' ? [0.82, 0.66, 0.45] : [0.62, 0.52, 0.38];
      for (let i = 0; i < 12 * strength; i++) {
        const v = n.clone().multiplyScalar(rnd(1.5, 4.5)).add(refl.clone().multiplyScalar(rnd(0.5, 2))).add(jitter(1.4));
        this.splinters.emit(point, v, { life: rnd(0.5, 1.1), size0: rnd(0.03, 0.06), size1: 0.03, color: col, alpha: 1 });
      }
      for (let i = 0; i < 5 * strength; i++) {
        this.dust.emit(point.clone().addScaledVector(n, 0.02), n.clone().multiplyScalar(rnd(0.4, 1.2)).add(jitter(0.35)), { life: rnd(0.7, 1.4), size0: 0.03, size1: 0.22, color: [0.5, 0.41, 0.3], alpha: 0.3 });
      }
      return;
    }
    if (surface === 'dirt') {
      for (let i = 0; i < 14 * strength; i++) {
        const v = n.clone().multiplyScalar(rnd(1.5, 4)).add(new THREE.Vector3(0, rnd(0.5, 2.5), 0)).add(jitter(0.9));
        this.chips.emit(point, v, { life: rnd(0.4, 0.9), size0: 0.018, size1: 0.014, color: [0.3, 0.25, 0.19], alpha: 1 });
      }
      for (let i = 0; i < 6 * strength; i++) this.dust.emit(point, n.clone().multiplyScalar(rnd(0.5, 1.5)).add(new THREE.Vector3(0, rnd(0.3, 1), 0)), { life: rnd(1, 2), size0: 0.05, size1: 0.45, color: [0.42, 0.36, 0.28], alpha: 0.35 });
      return;
    }
    // Beton/Stein: harte Brocken, Staubwolke, ab und zu ein Funke
    for (let i = 0; i < 9 * strength; i++) {
      const v = refl.clone().multiplyScalar(rnd(1.5, 5)).add(n.clone().multiplyScalar(rnd(0.5, 2.5))).add(jitter(1.2));
      this.chips.emit(point, v, { life: rnd(0.45, 1.0), size0: rnd(0.01, 0.02), size1: 0.012, color: [0.42, 0.41, 0.39], alpha: 1 });
    }
    for (let i = 0; i < 9 * strength; i++) {
      const v = n.clone().multiplyScalar(rnd(0.6, 2.4)).add(jitter(0.5));
      this.dust.emit(point.clone().addScaledVector(n, 0.02), v, { life: rnd(1.2, 2.8), size0: 0.04, size1: rnd(0.35, 0.7), color: [0.6, 0.59, 0.56], alpha: 0.34 });
    }
    // feiner Putzstaub, der noch eine Weile vor der Wand haengt und nach unten rieselt
    for (let i = 0; i < 4 * strength; i++) {
      this.dust.emit(point.clone().addScaledVector(n, rnd(0.05, 0.25)), new THREE.Vector3(rnd(-0.1, 0.1), rnd(-0.35, -0.1), rnd(-0.1, 0.1)).addScaledVector(n, rnd(0.05, 0.2)),
        { life: rnd(2.5, 4.0), size0: 0.1, size1: rnd(0.5, 0.9), color: [0.64, 0.62, 0.58], alpha: 0.12 });
    }
    // Druckwelle direkt am Einschlag: ein heller, schneller Kranz
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const t1 = new THREE.Vector3(-n.z, 0, n.x); if (t1.lengthSq() < 0.01) t1.set(1, 0, 0); t1.normalize();
      const t2 = new THREE.Vector3().crossVectors(n, t1);
      const v = t1.clone().multiplyScalar(Math.cos(a) * 2.2).addScaledVector(t2, Math.sin(a) * 2.2).addScaledVector(n, 0.8);
      this.dust.emit(point.clone().addScaledVector(n, 0.03), v, { life: rnd(0.25, 0.45), size0: 0.03, size1: 0.22, color: [0.75, 0.73, 0.7], alpha: 0.3 });
    }
    if (Math.random() < 0.35) for (let i = 0; i < 3; i++) this.sparks.emit(point, refl.clone().multiplyScalar(rnd(5, 9)).add(jitter(2)), { life: rnd(0.05, 0.12), size0: 0.018, size1: 0.005, color: [1, 0.85, 0.6], alpha: 1 });
  }

  // Austritt auf der Rueckseite (Holz): Splitter fliegen in Schussrichtung weiter
  exitWound(point, normal, dir, surface) {
    const rnd = (a, b) => a + Math.random() * (b - a);
    const col = surface === 'cardboard' ? [0.62, 0.52, 0.38] : [0.85, 0.7, 0.48];
    for (let i = 0; i < 16; i++) {
      const v = dir.clone().multiplyScalar(rnd(2, 6)).add(new THREE.Vector3(rnd(-1.5, 1.5), rnd(-0.5, 1.8), rnd(-1.5, 1.5)));
      this.splinters.emit(point, v, { life: rnd(0.5, 1.2), size0: rnd(0.04, 0.08), size1: 0.04, color: col, alpha: 1 });
    }
    for (let i = 0; i < 4; i++) this.dust.emit(point, dir.clone().multiplyScalar(rnd(0.8, 2)), { life: rnd(0.8, 1.5), size0: 0.04, size1: 0.3, color: [0.5, 0.42, 0.3], alpha: 0.28 });
  }

  // Einschussloch: Instanz (statische Welt) oder angehaengtes Mesh (bewegliche Teile)
  bulletHole(point, normal, surface, obj, opts = {}) {
    const woodish = surface === 'wood' || surface === 'cardboard' || surface === 'crate';
    // Atlas-Zelle (u, v): Beton/Metall unten (v = 0), Holz oben (v = 1) - Leinwand ist beim Hochladen gespiegelt
    const cell = surface === 'metal' ? [1, 0] : woodish ? (opts.exit ? [1, 1] : [0, 1]) : [0, 0];
    const base = surface === 'metal' ? 0.035 : woodish ? (opts.exit ? 0.17 : 0.1) * (opts.big ? 1.15 : 1) : 0.075;
    const size = base * (0.85 + Math.random() * 0.3);
    if (obj) {
      // bewegliches Teil: eigenes kleines Mesh, faehrt mit
      const geo = this.holeGeo.clone();
      geo.deleteAttribute('cell');
      const uv = geo.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 0.5 + cell[0] * 0.5, uv.getY(i) * 0.5 + cell[1] * 0.5);
      const mat = this.holeMatSingle || (this.holeMatSingle = new THREE.MeshStandardMaterial({ map: this.tex.holes, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, roughness: 0.85 }));
      const m = new THREE.Mesh(geo, mat);
      m.position.copy(point).addScaledVector(normal, 0.003);
      m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal);
      m.rotateZ(Math.random() * Math.PI * 2);
      m.scale.setScalar(size);
      this.game.engine.scene.add(m);
      obj.attach(m);
      this.decals.push(m);
      if (this.decals.length > (this.turbo ? 40 : 120)) { const old = this.decals.shift(); old.removeFromParent(); if (old.geometry !== this.decalGeo) old.geometry.dispose(); }
      return;
    }
    const i = this.holeN % 400;
    this.holeN++;
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal);
    q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.random() * Math.PI * 2));
    this._hm.compose(point.clone().addScaledVector(normal, 0.003), q, new THREE.Vector3(size, size, size));
    this.holes.setMatrixAt(i, this._hm);
    const ca = this.holeGeo.attributes.cell;
    ca.setXY(i, cell[0], cell[1]);
    ca.needsUpdate = true;
    this.holes.instanceMatrix.needsUpdate = true;
    this.holes.count = Math.min(400, this.holeN);
  }
  bloodDecal(point, normal, size = null) { this._decal(point, normal, size || 0.35 + Math.random() * 0.4, this.bloodMat, null); }

  _decal(point, normal, size, mat, obj) {
    const m = new THREE.Mesh(this.decalGeo, mat);
    m.position.copy(point).addScaledVector(normal, 0.003);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal);
    m.rotateZ(Math.random() * Math.PI * 2);
    m.scale.setScalar(size);
    m.receiveShadow = true;
    this.game.engine.scene.add(m);
    if (obj) obj.attach(m);
    this.decals.push(m);
    if (this.decals.length > (this.turbo ? 40 : 220)) { const old = this.decals.shift(); old.removeFromParent(); if (old.geometry !== this.decalGeo) old.geometry.dispose(); }
  }

  blood(point, dir, strength = 1) {
    const rnd = (a, b) => a + Math.random() * (b - a);
    // feiner Nebel
    for (let i = 0; i < 4 * strength; i++) {
      this.dust.emit(point, dir.clone().multiplyScalar(rnd(0.3, 0.9)).add(new THREE.Vector3(rnd(-0.2, 0.2), rnd(0, 0.3), rnd(-0.2, 0.2))), { life: rnd(0.5, 0.9), size0: 0.06, size1: rnd(0.3, 0.5), color: [0.3, 0.02, 0.02], alpha: 0.45 });
    }
    // Tropfen, die herunterfallen
    for (let i = 0; i < 18 * strength; i++) {
      const v = dir.clone().multiplyScalar(rnd(1, 3.5)).add(new THREE.Vector3(rnd(-0.9, 0.9), rnd(0, 1.6), rnd(-0.9, 0.9)));
      this.bloodP.emit(point, v, { life: rnd(0.4, 0.9), size0: rnd(0.012, 0.03), size1: 0.01, color: [0.28, 0.01, 0.01], alpha: 0.95 });
    }
    // Spritzer auf dem Boden darunter
    const r = this.game.physics.ray(point, new THREE.Vector3(dir.x * 0.4, -1, dir.z * 0.4).normalize(), 2.4, { filter: 1 });
    if (r) this.bloodDecal(r.point, r.normal, 0.25 + Math.random() * 0.3);
  }

  // Blutlache unter einer Leiche, waechst langsam
  bloodPool(pos) {
    const r = this.game.physics.ray(pos.clone().add(new THREE.Vector3(0, 0.5, 0)), new THREE.Vector3(0, -1, 0), 2, { filter: 1 });
    if (!r) return;
    this.pools = this.pools || [];
    if (this.pools.length >= 10) { const o = this.pools.shift(); o.mesh.removeFromParent(); }
    const m = new THREE.Mesh(this.decalGeo, this.poolMat || (this.poolMat = new THREE.MeshStandardMaterial({ map: this.tex.blood, color: 0x6a0606, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, roughness: 0.15, metalness: 0 })));
    m.position.copy(r.point).addScaledVector(r.normal, 0.003);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), r.normal);
    m.rotateZ(Math.random() * 6.28);
    m.scale.setScalar(0.05);
    m.receiveShadow = true;
    this.game.engine.scene.add(m);
    this.pools.push({ mesh: m, t: 0, size: 0.9 + Math.random() * 0.5 });
  }

  explosion(pos) {
    if (this.game.dust) this.game.dust.push(pos, 7, 4);
    const rnd = (a, b) => a + Math.random() * (b - a);
    const V = (x, y, z) => new THREE.Vector3(x, y, z);
    // Lichtblitz (kurz, nicht blendend)
    this.boomLight.position.copy(pos).add(V(0, 0.8, 0));
    this.boomLight.intensity = 1400;
    this.boomT = 0.25;
    // Blitz-Sprite: ein einziges grosses Bild statt Dutzender Feuerteilchen
    const fl = this.boomFlash || (this.boomFlash = (() => {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex.flash, color: 0xffd9a0, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
      this.game.engine.scene.add(sp); return sp;
    })());
    fl.position.copy(pos).add(V(0, 0.5, 0));
    fl.material.opacity = 0.45; fl.scale.setScalar(2.6); fl.visible = true; fl.userData.t = 0;
    // Feuerball: wenige, kurze Teilchen
    for (let i = 0; i < 14; i++) {
      const v = V(Math.random() - 0.5, Math.random() * 0.8 + 0.15, Math.random() - 0.5).normalize().multiplyScalar(rnd(3, 8));
      this.fire.emit(pos.clone().add(V(0, 0.3, 0)), v, { life: rnd(0.14, 0.3), size0: 0.7, size1: 2.4, color: [1, rnd(0.5, 0.7), 0.22], alpha: 1 });
    }
    // Rauchsaeule: wenige grosse, langsam wachsende Ballen (dunkel, steigt auf)
    for (let i = 0; i < 18; i++) {
      const v = V(Math.random() - 0.5, rnd(0.3, 1.0), Math.random() - 0.5).normalize().multiplyScalar(rnd(0.8, 3.2));
      const c = rnd(0.22, 0.34);
      this.smoke.emit(pos.clone().add(V(rnd(-0.4, 0.4), rnd(0.3, 0.9), rnd(-0.4, 0.4))), v, { life: rnd(4, 7), size0: 0.9, size1: rnd(3.2, 4.6), color: [c, c * 0.97, c * 0.94], alpha: 0.7 });
    }
    // Staubring am Boden
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      this.dust.emit(pos.clone().add(V(0, 0.15, 0)), V(Math.cos(a), 0.04, Math.sin(a)).multiplyScalar(rnd(5, 9)), { life: rnd(1.3, 2.2), size0: 0.5, size1: 2.6, color: [0.42, 0.4, 0.37], alpha: 0.42 });
    }
    // Funken + kleine Splitter
    for (let i = 0; i < 45; i++) {
      const v = V(Math.random() - 0.5, Math.random() * 0.9, Math.random() - 0.5).normalize().multiplyScalar(rnd(9, 26));
      this.sparks.emit(pos.clone().add(V(0, 0.2, 0)), v, { life: rnd(0.3, 0.9), size0: 0.035, size1: 0.01, color: [1, 0.72, 0.38], alpha: 1 });
    }
    for (let i = 0; i < 24; i++) {
      const v = V(Math.random() - 0.5, Math.random() * 1.2, Math.random() - 0.5).normalize().multiplyScalar(rnd(3, 9));
      this.chips.emit(pos.clone().add(V(0, 0.15, 0)), v, { life: rnd(1.2, 2.4), size0: 0.03, size1: 0.025, color: [0.13, 0.12, 0.11], alpha: 1 });
    }
    // Druckwelle als flacher, schnell wachsender Ring (ein Mesh)
    const ring = this.shockRing || (this.shockRing = (() => {
      const m = new THREE.Mesh(new THREE.RingGeometry(0.85, 1, 48), new THREE.MeshBasicMaterial({ color: 0xbfb6a6, transparent: true, depthWrite: false, opacity: 0.0, side: THREE.DoubleSide }));
      m.rotation.x = -Math.PI / 2; this.game.engine.scene.add(m); return m;
    })());
    ring.position.copy(pos).setY(pos.y + 0.06);
    ring.userData.t = 0; ring.visible = true;
    // echte Brocken mit Physik (Erde/Beton), verschwinden nach einigen Sekunden
    this._chunks(pos, this.turbo ? 2 : 6);
    // Brandfleck
    const r = this.game.physics.ray(pos.clone().add(V(0, 0.3, 0)), V(0, -1, 0), 1.5);
    if (r) {
      const m = new THREE.Mesh(this.decalGeo, this.scorchMat);
      m.position.copy(r.point).addScaledVector(r.normal, 0.004);
      m.quaternion.setFromUnitVectors(V(0, 0, 1), r.normal);
      m.rotateZ(Math.random() * 6.28);
      m.scale.setScalar(3.2);
      this.game.engine.scene.add(m);
      this.decals.push(m);
    }
  }

  // Alles, was erst spaeter zum ersten Mal erscheint, schon beim Laden anlegen (sonst ruckelt es beim ersten Mal,
  // weil dann erst der Shader gebaut wird)
  prewarm(group) {
    const V = new THREE.Vector3(0, -40, 0);
    this.explosion(V);
    this._chunks(V, 1);
    this.bloodPool(new THREE.Vector3(0, 0.2, 60));
    if (!this.poolMat) this.poolMat = new THREE.MeshStandardMaterial({ map: this.tex.blood, color: 0x6a0606, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, roughness: 0.15, metalness: 0 });
    const add = (mat, geo) => group.add(new THREE.Mesh(geo || this.decalGeo, mat));
    add(this.chunkMat, this.chunkGeo);
    add(this.poolMat || this.bloodMat);
    add(this.holeMatSingle || (this.holeMatSingle = new THREE.MeshStandardMaterial({ map: this.tex.holes, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, roughness: 0.85 })));
    add(this.scorchMat);
    if (this.boomFlash) { this.boomFlash.visible = true; }
    if (this.shockRing) { this.shockRing.visible = true; }
  }

  _chunks(pos, n) {
    const g = this.game, P = g.physics, R = P.R;
    if (!this.chunkGeo) {
      this.chunkGeo = new THREE.DodecahedronGeometry(1, 0);
      this.chunkMat = new THREE.MeshStandardMaterial({ color: 0x3a3632, roughness: 0.95 });
      this.chunkList = [];
    }
    for (let i = 0; i < n; i++) {
      if (this.chunkList.length >= 18) { const old = this.chunkList.shift(); P.removeBody(old.body); old.mesh.removeFromParent(); }
      const s = 0.03 + Math.random() * 0.05;
      const holder = new THREE.Group();
      const mesh = new THREE.Mesh(this.chunkGeo, this.chunkMat);
      mesh.scale.setScalar(s); mesh.castShadow = true;
      holder.add(mesh);
      holder.position.copy(pos).add(new THREE.Vector3((Math.random() - 0.5) * 0.4, 0.25, (Math.random() - 0.5) * 0.4));
      g.engine.scene.add(holder);
      const { body } = P.addDynamic(holder, R.ColliderDesc.ball(s), { mass: 0.3, restitution: 0.25, friction: 0.8, angDamp: 0.5, member: 8, filter: 1 | 4, ccd: true, surface: 'concrete' });
      const v = new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.6 + 0.3, Math.random() - 0.5).normalize().multiplyScalar(2.5 + Math.random() * 4);
      body.setLinvel({ x: v.x, y: v.y, z: v.z }, true);
      body.setAngvel({ x: (Math.random() - 0.5) * 20, y: (Math.random() - 0.5) * 20, z: (Math.random() - 0.5) * 20 }, true);
      this.chunkList.push({ body, mesh: holder, t: 0 });
    }
  }

  update(dt) {
    const fov = this.game.engine.camera.fov;
    const pr = this.game.engine.renderer.getPixelRatio();
    for (const s of this.systems) { s.camFov = fov; s.pixelRatio = pr; s.update(dt); }
    for (const sp of this.flashSprites) {
      if (!sp.visible) continue;
      sp.userData.t -= dt;
      sp.material.opacity = Math.max(0, sp.userData.t / 0.05);
      if (sp.userData.t <= 0) { sp.visible = false; sp.removeFromParent(); }
    }
    if (this.worldFlash) {
      for (const s of this.worldFlash) { if (!s.visible) continue; s.userData.t -= dt; s.material.opacity = Math.max(0, s.userData.t / 0.05); if (s.userData.t <= 0) s.visible = false; }
    }
    this.muzzleT -= dt;
    this.muzzleLight.intensity = this.muzzleT > 0 ? this.muzzleLight.intensity : Math.max(0, this.muzzleLight.intensity * Math.exp(-60 * dt));
    this.boomT -= dt;
    this.boomLight.intensity = Math.max(0, this.boomLight.intensity * Math.exp(-18 * dt));
    if (this.boomFlash && this.boomFlash.visible) {
      const f = this.boomFlash; f.userData.t += dt;
      f.material.opacity = Math.max(0, 0.45 * (1 - f.userData.t / 0.12));
      f.scale.setScalar(3.6 + f.userData.t * 8);
      if (f.userData.t > 0.16) f.visible = false;
    }
    if (this.shockRing && this.shockRing.visible) {
      const r = this.shockRing; r.userData.t += dt;
      const k = r.userData.t / 0.45;
      r.scale.setScalar(0.5 + k * 9);
      r.material.opacity = Math.max(0, 0.35 * (1 - k));
      if (k >= 1) r.visible = false;
    }
    if (this.pools) for (const p of this.pools) { if (p.t < 8) { p.t += dt; p.mesh.scale.setScalar(0.05 + (p.size - 0.05) * (1 - Math.exp(-p.t * 0.45))); } }
    if (this.chunkList) {
      for (const c of this.chunkList) c.t += dt;
      while (this.chunkList.length && this.chunkList[0].t > 9) { const old = this.chunkList.shift(); this.game.physics.removeBody(old.body); old.mesh.removeFromParent(); }
    }
    // Huelsen: Klimpern bei Aufprall
    const g = this.game;
    for (const c of this.casings) {
      c.t += dt;
      const v = c.body.linvel();
      if (c.bounces < 3 && c.prevVy < -0.8 && v.y > c.prevVy * 0.2 + 0.3) {
        c.bounces++;
        g.audio.play('casing', { pos: c.mesh.position.clone(), volume: Math.min(0.8, 0.15 + Math.abs(c.prevVy) * 0.12), maxDist: 25, reverb: 0.12, pitch: 0.12 });
      }
      c.prevVy = v.y;
    }
    const old = this.casings.filter((c) => c.t > 12);
    for (const c of old) { g.physics.removeBody(c.body); g.engine.scene.remove(c.mesh); }
    if (old.length) this.casings = this.casings.filter((c) => c.t <= 12);
  }
}
