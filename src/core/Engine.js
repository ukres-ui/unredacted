import * as THREE from 'three';
import { weakGpu } from './Quality.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { BodycamPass, AutoExposurePass } from '../render/BodycamPass.js';

// Renderer, Szene, Kamera und Nachbearbeitung (UE: Renderer + Post Process Volume).
export class Engine {
  constructor(container, settings) {
    this.settings = settings;
    const r = new THREE.WebGLRenderer({ antialias: settings.get('turbo') && settings.get('preset') === 'low' && !weakGpu(), powerPreference: 'high-performance', stencil: false });
    r.shadowMap.enabled = settings.get('shadows') > 0;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.toneMapping = THREE.AgXToneMapping;
    r.toneMappingExposure = 1.0;
    this.turbo = !!settings.get('turbo');
    if (this.turbo) { r.shadowMap.enabled = false; r.toneMapping = THREE.NoToneMapping; }
    container.appendChild(r.domElement);
    this.renderer = r;
    // Absturzschutz: verliert die Grafikkarte den Kontext, startet das Spiel mit kleineren Einstellungen neu
    r.domElement.addEventListener('webglcontextlost', (e) => { e.preventDefault(); if (this.onContextLost) this.onContextLost(); }, false);

    this.scene = new THREE.Scene();
    // Kamera: near sehr klein, weil die Ego-Waffe verkleinert direkt vor der Linse haengt (gegen Durchclippen)
    this.camera = new THREE.PerspectiveCamera(settings.get('fov'), innerWidth / innerHeight, 0.006, 900);
    this.scene.add(this.camera);

    this._buildComposer();
    this.resize();
    addEventListener('resize', () => this.resize());
    settings.onChange((k) => {
      if (k === 'renderScale') this.resize();
      if (k === 'fov') { this.baseFov = settings.get('fov'); }
      if (k === 'cameraLook') this.bodycam.u.uLook.value = settings.get('cameraLook') ? 1 : 0;
    });
    this.baseFov = settings.get('fov');
    this.fovMult = 1;
    this.exposureBias = 1.0;
  }

  _buildComposer() {
    const r = this.renderer;
    if (this.turbo) {
      // Turbo: direkt auf den Bildschirm, keine Nachbearbeitung. Die Regler bleiben da, damit der uebrige Code sie setzen kann.
      this.autoExposure = new AutoExposurePass();
      this.bodycam = new BodycamPass();
      return;
    }
    // ohne MSAA (kostet auf Laptop-Grafik viel); Kantenglaettung macht SMAA am Ende
    const rt = new THREE.WebGLRenderTarget(16, 16, { type: THREE.HalfFloatType, samples: 0 });
    const c = new EffectComposer(r, rt);
    c.addPass(new RenderPass(this.scene, this.camera));
    // Umgebungsverdeckung (GTAO): weiche Kontaktschatten in Ecken, Fugen, unter Moebeln -> deutlich echter
    if (this.settings.get('ao')) {
      const g = new GTAOPass(this.scene, this.camera, 16, 16);
      g.output = GTAOPass.OUTPUT.Default;
      g.blendIntensity = 0.95;
      g.updateGtaoMaterial({ radius: 0.55, distanceExponent: 1.6, thickness: 1.2, scale: 1.15, distanceFallOff: 1.0, samples: 12 });
      g.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 5, rings: 2, samples: 12 });
      this.gtao = g;
      c.addPass(g);
    }
    this.autoExposure = new AutoExposurePass();
    c.addPass(this.autoExposure);
    // nur Lichtquellen gluehen leicht (staerkerer Bloom legte einen Schleier ueber das ganze Bild)
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.1, 0.22, 1.6);
    this.bloom.enabled = this.settings.get('bloom') !== false;
    c.addPass(this.bloom);
    this.bodycam = new BodycamPass();
    this.bodycam.u.uLook.value = this.settings.get('cameraLook') ? 1 : 0;
    c.addPass(this.bodycam);
    c.addPass(new OutputPass());
    this.smaa = new SMAAPass();
    c.addPass(this.smaa);
    this.composer = c;
  }

  resize() {
    const w = innerWidth, h = innerHeight;
    if (!w || !h) return;   // minimiertes Fenster
    // Bildschirmskalierung (125 %/150 %) nicht vervielfachen: hoechstens 1 Pixel je CSS-Pixel, mal Render-Skala
    let pr = Math.min(devicePixelRatio, 1) * this.settings.get('renderScale');
    // ohne eigene Grafikkarte hoechstens rund 1 Million Bildpunkte (z. B. 1340 x 750)
    if (this.settings.get('turbo') && weakGpu()) pr = Math.min(pr, Math.sqrt(1.0e6 / Math.max(1, w * h)));
    pr *= this.dynScale ?? 1;
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    if (this.turbo) return;
    this.composer.setPixelRatio(pr);
    this.composer.setSize(w, h);
    // Bloom in halber Aufloesung (sieht gleich aus, kostet ein Viertel)
    this.bloom.setSize(Math.max(64, Math.round(w * pr / 2)), Math.max(64, Math.round(h * pr / 2)));
    this.bodycam.setSize(w * pr, h * pr);
  }

  // Schwache Grafik sammelt sonst mehrere fertige Bilder an: das Bild haengt der Maus dann 100 ms und mehr hinterher.
  // Deshalb erst weiterrechnen, wenn das vorletzte Bild wirklich fertig ist.
  gpuBusy() {
    const gl = this.renderer.getContext(), q = this.fences || (this.fences = []);
    if (!gl.fenceSync || gl.isContextLost()) return false;
    while (q.length && gl.getSyncParameter(q[0], gl.SYNC_STATUS) === gl.SIGNALED) gl.deleteSync(q.shift());
    if (q.length < 2) { this.busyN = 0; return false; }
    if ((this.busyN = (this.busyN || 0) + 1) > 20) { for (const f of q) gl.deleteSync(f); q.length = 0; this.busyN = 0; return false; }
    return true;
  }
  gpuMark() {
    const gl = this.renderer.getContext();
    if (!gl.fenceSync || gl.isContextLost()) return;
    const f = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    if (f) { this.fences.push(f); gl.flush(); }
  }

  // Dynamische Aufloesung: faellt die Bildrate, wird intern etwas kleiner gerechnet (wie in Konsolenspielen)
  adaptResolution(real) {
    if (!this.settings.get('autoRes')) { if (this.dynScale !== 1) { this.dynScale = 1; this.resize(); } return; }
    if (real > 0.15 && (this.resGrace = (this.resGrace ?? 0) + 1) < 40) return;   // einzelne Haenger (Laden, Shader) zaehlen nicht
    this.frameAvg = this.frameAvg === undefined ? real : this.frameAvg * 0.95 + real * 0.05;
    this.resT = (this.resT || 0) + real;
    if (this.resT < 1.5) return;
    const s = this.dynScale ?? 1, pre = this.settings.get('preset'), now = performance.now() / 1000, fps = 1 / this.frameAvg;
    const lo = pre === 'turbo' ? 0.8 : pre === 'low' ? 0.72 : 0.65;
    let n = s;
    if (this.resTry) {
      // Hat das Verkleinern etwas gebracht? Wenn nicht, bremst der Prozessor: dann lieber scharf bleiben statt grundlos matschig
      const t = this.resTry; this.resTry = null;
      if (fps < t.fps * 1.08) { n = t.from; this.resHold = now + 25; }
    } else if (now < (this.resHold || 0)) { this.resT = 1.0; return; }
    else if (fps < 45 && s > lo) { n = Math.max(lo, s - (fps < 30 ? 0.2 : 0.1)); this.resTry = { fps, from: s }; }
    else if (fps > 57 && s < 1) { n = Math.min(1, s + 0.1); this.resHold = now + 6; }
    if (n !== s) { this.dynScale = n; this.resize(); this.resT = 0; this.frameAvg = undefined; }
    else this.resT = 1.0;
  }

  // Sichtkegel der Kamera fuer eigene Sichtbarkeitstests (Gegner hinter der Kamera nicht zeichnen)
  updateFrustum() {
    this.frustum = this.frustum || new THREE.Frustum();
    this._pm = this._pm || new THREE.Matrix4();
    this.camera.updateMatrixWorld();
    this._pm.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this._pm);
  }

  render(dt, time) {
    const fov = this.baseFov * this.fovMult;
    if (Math.abs(this.camera.fov - fov) > 0.01) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
    if (this.turbo) { this.renderer.render(this.scene, this.camera); return; }
    const exp = this.autoExposure.update(dt);
    this.renderer.toneMappingExposure = exp * this.exposureBias;
    this.bodycam.u.uTime.value = time;
    this.bodycam.u.uGain.value = exp / 2.0;
    this.composer.render(dt);
  }
}
