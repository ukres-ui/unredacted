import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

// Laedt Modelle, Texturen und Umgebungslicht. Verkleinert Texturen auf die eingestellte Hoechstgroesse
// (4K/2K/1K), damit auch Grafikkarten mit 4 GB Speicher mitkommen. (UE: Texture Streaming + LOD-Bias.)
const plain = new WeakMap();
function plainMaterial(m) {
  let n = plain.get(m);
  if (!n) {
    n = new THREE.MeshStandardMaterial();
    THREE.MeshStandardMaterial.prototype.copy.call(n, m);
    if (m.transmission > 0) { n.transparent = true; n.opacity = Math.min(n.opacity, 0.35); n.depthWrite = false; }
    plain.set(m, n);
  }
  return n;
}

export class Assets {
  constructor(renderer, maxTex = 4096, turbo = false) {
    this.turbo = turbo;
    this.renderer = renderer;
    this.maxTex = maxTex;
    this.manager = new THREE.LoadingManager();
    this.gltfLoader = new GLTFLoader(this.manager);
    this.gltfLoader.setMeshoptDecoder(MeshoptDecoder);   // Modelle sind mit meshopt gepackt (deutlich kleinere Downloads)
    this.texLoader = new THREE.TextureLoader(this.manager);
    this.hdrLoader = new HDRLoader(this.manager);
    this.cache = new Map();
    this.total = 0;
    this.done = 0;
    this.onProgress = null;
    this.aniso = turbo ? 1 : Math.min(8, renderer.capabilities.getMaxAnisotropy());
  }

  _track(p) {
    this.total++;
    this._report();
    return p.finally(() => { this.done++; this._report(); });
  }
  _report() { if (this.onProgress) this.onProgress(this.done, this.total); }

  url(path) { return new URL(path, document.baseURI).href; }

  gltf(path) {
    if (this.cache.has(path)) return this.cache.get(path);
    // Ego-Waffen und Arme bleiben scharf (sieht man immer aus der Naehe), der Rest richtet sich nach der Einstellung
    const limit = /(^|\/)(vm_|w_|g17|ak74m|m67)/.test(path) && !this.turbo ? Math.max(this.maxTex, 2048) : this.maxTex;
    const p = this._track(this.gltfLoader.loadAsync(this.url(path)).then(async (g) => {
      await this.capTextures(g.scene, limit);
      g.scene.traverse((o) => {
        if (o.isMesh) {
          // Lack-/Glas-Zusaetze aus den Modelldateien kosten je Kombination einen eigenen teuren Shader: normales Material genuegt
          if (!Array.isArray(o.material) && o.material.isMeshPhysicalMaterial) o.material = plainMaterial(o.material);
          const mats = Array.isArray(o.material) ? o.material : [o.material];
          for (const m of mats) for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap']) if (m[k]) m[k].anisotropy = this.aniso;
        }
      });
      return g;
    }));
    this.cache.set(path, p);
    p.catch(() => this.cache.delete(path));   // fehlgeschlagene Ladevorgaenge nicht fuer immer merken
    return p;
  }

  texture(path, { srgb = false, repeat = null } = {}) {
    const key = path + (srgb ? '#s' : '') + (repeat ? '#' + repeat.join('x') : '');
    if (this.cache.has(key)) return this.cache.get(key);
    const p = this._track(this.texLoader.loadAsync(this.url(path)).then(async (t) => {
      await this.capOne(t);
      t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = this.aniso;
      if (repeat) t.repeat.set(repeat[0], repeat[1]);
      return t;
    }));
    this.cache.set(key, p);
    p.catch(() => this.cache.delete(key));
    return p;
  }

  hdr(path) {
    return this._track(this.hdrLoader.loadAsync(this.url(path)).then((t) => {
      t.mapping = THREE.EquirectangularReflectionMapping;
      return t;
    }));
  }

  async capOne(tex, limit = this.maxTex) {
    const img = tex.image;
    if (!img || !img.width) return;
    const m = Math.max(img.width, img.height);
    if (m <= limit) return;
    const f = limit / m;
    try {
      // ImageBitmaps werden von WebGL nie gespiegelt: Spiegelung deshalb schon beim Verkleinern einrechnen
      const wasBitmap = typeof ImageBitmap !== 'undefined' && img instanceof ImageBitmap;
      const bmp = await createImageBitmap(img, {
        resizeWidth: Math.max(1, Math.round(img.width * f)),
        resizeHeight: Math.max(1, Math.round(img.height * f)),
        resizeQuality: 'high',
        imageOrientation: !wasBitmap && tex.flipY ? 'flipY' : 'none',
      });
      if (img.close) img.close();
      tex.image = bmp;
      tex.flipY = false;
      tex.needsUpdate = true;
    } catch (e) {
      console.warn('Textur konnte nicht verkleinert werden', e);
    }
  }

  async capTextures(root, limit = this.maxTex) {
    const jobs = [];
    const seen = new Set();
    root.traverse((o) => {
      if (!o.isMesh) return;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) {
        for (const v of Object.values(m)) {
          if (v && v.isTexture && !seen.has(v)) { seen.add(v); jobs.push(this.capOne(v, limit)); }
        }
      }
    });
    await Promise.all(jobs);
  }
}
