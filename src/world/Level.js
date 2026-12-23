import { PROP_MODEL } from '../shared/maps/props.js';
import { moodOf, sunAzimuth } from './Moods.js';
import { dressBox, rubble, weeds, patchShape } from './Dress.js';
import { backdrop } from './Backdrop.js';
import * as THREE from 'three';
import * as BufferGeometryUtils from 'three/addons/utils/BufferGeometryUtils.js';
import { SURFACE, createMaterials, boxGeometry } from './Materials.js';
import { G, groups } from '../core/Physics.js';
import { getMap } from '../shared/maps/index.js';
import { Details, clutterModels } from './Details.js';
import { Life } from './Life.js';
import { LOD_MID, LOD_HIGH } from './lodList.js';

// Baut eine Karte aus src/shared/maps/<id>.js (dieselben Quader nutzt der Server fuer Sichtlinien und Treffer).
// Hier: Grafik, Physik, Licht, Modelle. Karten: "Die Ruine" (Fabrik-Wohnheim), "Der Hinterhof" (Altbau-Block).

const SURF = { ext: 'concrete', int: 'concrete', floor: 'concrete', slab: 'concrete', concrete: 'concrete', tiles: 'concrete', wood: 'wood',
  grass: 'dirt', gravel: 'dirt', rubble: 'dirt', plywood: 'wood', iron: 'metal', metal: 'metal', mattress: 'cardboard',
  brick: 'concrete', plaster: 'concrete', ceiling: 'concrete', wallpaper: 'concrete', planks: 'wood', linoleum: 'concrete', tilesw: 'concrete', cobble: 'concrete',
  asphalt: 'concrete', pavement: 'concrete', garage: 'concrete' };
const UP = new THREE.Vector3(0, 1, 0);
const ONE = new THREE.Vector3(1, 1, 1);

export class Level {
  constructor(game, mapId = 'ruine') {
    this.game = game;
    this.M = getMap(mapId);
    this.mapId = this.M.ID;
    this.scene = game.engine.scene;
    this.physics = game.physics;
    this.assets = game.assets;
    this.static = new Map();
    this.flicker = [];
    this.targets = [];
    this.hums = [];
    this.panels = [];
    this.dynamicProps = [];
    this.glass = this.M.GLASS_LIST;
    const s0 = this.M.SPAWNS.A[0];
    this.spawn = { pos: new THREE.Vector3(s0.p[0], s0.p[1], s0.p[2]), yaw: s0.yaw };
  }

  isIndoor(p) { return this.M.isIndoor(p.x, p.y, p.z); }

  // steht p auf Glasscherben?
  onGlass(p) {
    for (const g of this.glass) if (p.x > g.min[0] && p.x < g.max[0] && p.z > g.min[2] && p.z < g.max[2] && Math.abs(p.y - g.min[1]) < 0.4) return true;
    return false;
  }

  async build(onStep) {
    // nur die Materialien dieser Karte laden
    const keys = new Set(['metal', 'plywood', 'concrete', 'grass', 'gravel', 'iron', this.M.ENV.ground]);
    for (const b of this.M.BOX_LIST) if (b.mat) keys.add(b.mat);
    for (const g of this.M.GROUND_PATCHES) keys.add(g.mat);
    SURFACE.uFloor2.value = this.M.FLOOR2;
    this.mats = await createMaterials(this.assets, keys);
    await this._environment();
    onStep && onStep();
    this._boxes();
    // Rapier kennt neue Kollisionskoerper erst nach einem Schritt: ohne ihn finden die Strahlen der Graffiti keine Wand
    { const PW = this.physics.world, ts = PW.timestep; PW.timestep = 1e-5; PW.step(); PW.timestep = ts; }
    this._groundVisual();
    this._glass();
    // Bau-Details (Putz, Fussleisten, Zargen, Tueren, Fenster, Heizkoerper, Schalter, Kabel)
    this.details = new Details(this);
    this._makeLife();                                   // Life vorab anlegen: braucht Modelle und freie Flaechen (Radio, Fernseher ...)
    if (this.life) try { this.life.reserve(this.details); } catch (e) { console.warn('[Life] reserve', e); }
    this.details.build();
    await this._graffiti();
    await this._decals();
    this._objectiveMarks();
    await this._props();
    this._lights();
    this._finalizeStatic();
    this._buildLife();
    await this._lightmap();
    // erst NACH der Lightmap teilen: die gebackene GLB ordnet pro Mesh-Namen (static_<mat>, detail_<key>) die ganze Geometrie zu
    this._splitStatic();
    onStep && onStep();
  }

  // Teilt jedes Riesen-Mesh (static_*, detail_*) nach Raster (12 m in x/z, 6 m in y, Zelle = Dreiecks-Schwerpunkt)
  // in ein Mesh pro Material und Zelle: Frustum-Culling und Schattenpass koennen dann Teile der Welt weglassen.
  // Alle Attribute (auch der Lightmap-UV-Satz uv1) werden unveraendert mitkopiert, die Optik bleibt identisch.
  // Zum Licht-Backen (__exportBake braucht ein Mesh pro Material) die Seite mit ?nosplit oeffnen.
  _splitStatic() {
    if (typeof location !== 'undefined' && /[?&]nosplit\b/.test(location.search)) return;
    // niedrige Stufe: groessere Zellen = weniger Zeichenaufrufe
    const low = (this.game.settings.get('detail') ?? 2) <= 0, CELL = low ? 24 : 12, CELL_Y = low ? 1000 : 6;
    // ohne Grafikkarte kostet ein Zeichenaufruf mehr als ein paar tausend Dreiecke: kleine Netze ganz lassen, grosse nur so fein teilen wie noetig
    const WHOLE = low ? 7000 : 0;
    const list = [];
    this.scene.traverse((o) => { if (o.isMesh && /^(static|detail)_/.test(o.name) && !Array.isArray(o.material)) list.push(o); });
    let before = 0, after = 0;
    for (const mesh of list) {
      const geo = mesh.geometry, pos = geo.attributes.position;
      const idx = geo.index ? geo.index.array : null;
      const triCount = (idx ? idx.length : pos.count) / 3;
      const vi = (t, k) => (idx ? idx[t * 3 + k] : t * 3 + k);
      const cells = new Map();
      for (let t = 0; t < triCount; t++) {
        let x = 0, y = 0, z = 0;
        for (let k = 0; k < 3; k++) { const v = vi(t, k); x += pos.getX(v); y += pos.getY(v); z += pos.getZ(v); }
        const key = Math.floor(x / 3 / CELL) + ',' + Math.floor((y / 3 + 0.5) / CELL_Y) + ',' + Math.floor(z / 3 / CELL);
        let a = cells.get(key);
        if (!a) cells.set(key, a = []);
        a.push(t);
      }
      before++;
      if (cells.size < 2 || triCount <= WHOLE) { after++; continue; }
      const parent = mesh.parent || this.scene;
      for (const tris of cells.values()) {
        const g = new THREE.BufferGeometry();
        const n = tris.length * 3;
        for (const name of Object.keys(geo.attributes)) {
          const at = geo.attributes[name], sz = at.itemSize;
          const out = new at.array.constructor(n * sz);
          const src = at.isInterleavedBufferAttribute ? null : at.array;
          let o = 0;
          for (let i = 0; i < tris.length; i++) {
            for (let k = 0; k < 3; k++) {
              const v = vi(tris[i], k);
              if (src) { const s = v * sz; for (let c = 0; c < sz; c++) out[o++] = src[s + c]; }
              else { out[o++] = at.getX(v); if (sz > 1) out[o++] = at.getY(v); if (sz > 2) out[o++] = at.getZ(v); if (sz > 3) out[o++] = at.getW(v); }
            }
          }
          g.setAttribute(name, new THREE.BufferAttribute(out, sz, at.normalized));
        }
        const m = new THREE.Mesh(g, mesh.material);
        m.name = mesh.name;
        m.castShadow = mesh.castShadow; m.receiveShadow = mesh.receiveShadow;
        m.renderOrder = mesh.renderOrder; m.userData = mesh.userData;
        m.matrixAutoUpdate = false;
        m.position.copy(mesh.position); m.quaternion.copy(mesh.quaternion); m.scale.copy(mesh.scale);
        m.updateMatrix();
        parent.add(m);
        after++;
      }
      parent.remove(mesh);
      geo.dispose();
    }
    this.staticCells = after;
    console.info(`[Level] statische Meshes: ${before} -> ${after} (Raster ${CELL} m)`);
  }

  // Vorberechnetes indirektes Licht (tools/bake_lightmap.py): Licht prallt von Waenden/Decken ab, Ecken werden dunkler.
  // Ersetzt die Geometrie der statischen Meshes durch die gebackene (gleiche Form + 2. UV-Satz).
  async _lightmap() {
    if (this.game.settings.get('lightmap') === false || this.game.settings.get('lightVolume')) return;   // Raster ersetzt die Lightmap
    const base = `assets/lightmaps/${this.mapId}`;
    let info;
    try { const r = await fetch(base + '.json'); if (!r.ok) return; info = await r.json(); } catch { return; }
    let g, tex;
    try {
      const tl = new THREE.TextureLoader();
      [g, tex] = await Promise.all([this.assets.gltf(base + '.glb'), tl.loadAsync(this.assets.url(base + '.jpg'))]);
    } catch { return; }
    tex.flipY = false; tex.channel = 1; tex.colorSpace = THREE.SRGBColorSpace; tex.needsUpdate = true;
    const byName = new Map();
    g.scene.traverse((o) => { if (o.isMesh) byName.set(o.name.replace(/\.\d+$/, '').replace(/_\d+$/, ''), o); });
    // Passt die gebackene Geometrie noch zur Karte? Sonst wuerden neue Waende unsichtbar. Dann lieber ohne Lightmap.
    let same = true;
    const tris = (q) => (q.index ? q.index.count : q.attributes.position.count) / 3;
    this.scene.traverse((o) => {
      if (!o.isMesh || !/^static_/.test(o.name)) return;
      const src = byName.get(o.name);
      if (!src || Math.abs(tris(src.geometry) - tris(o.geometry)) > 2) same = false;
    });
    if (!same) { console.info('[Level] Lightmap passt nicht mehr zur Karte, wird uebersprungen'); this.lightmapStale = true; return; }
    const lit = new Set();
    let n = 0;
    this.scene.traverse((o) => {
      if (!o.isMesh || !/^(static|detail)_/.test(o.name)) return;
      const src = byName.get(o.name);
      if (!src || !src.geometry.attributes.uv1) return;
      o.geometry.dispose();
      o.geometry = src.geometry;
      o.material.lightMap = tex;
      o.material.lightMapIntensity = info.scale * Math.PI * (info.boost || 1.0);
      o.material.needsUpdate = true;
      lit.add(o.material);
      n++;
    });
    // andere Meshes mit denselben Materialien haben keinen 2. UV-Satz: eigene Kopie ohne Lightmap
    this.scene.traverse((o) => {
      if (!o.isMesh || /^(static|detail)_/.test(o.name) || !lit.has(o.material)) return;
      const src = o.material;
      o.material = src.clone(); o.material.lightMap = null;
      // clone() kopiert den Oberflaechen-Shader (Pfuetzen, Schmutz, Anti-Kachel) nicht mit
      o.material.onBeforeCompile = src.onBeforeCompile; o.material.customProgramCacheKey = src.customProgramCacheKey;
    });
    this.lightmapped = n;
  }

  // ---------------------------------------------------------------- Himmel, Mond, Nebel
  async _environment() {
    const s = this.scene;
    const mood = this.mood = moodOf(this.M), low = !!this.game.settings.get('turbo');
    const hdr = await this.assets.hdr(`assets/hdri/${mood.hdr}_${this.assets.maxTex <= 1024 ? '1k' : '2k'}.hdr`);
    this.hdr = hdr;
    s.background = hdr;
    s.backgroundIntensity = low ? mood.bgLow : mood.bg;
    // Himmel so drehen, dass die Sonne im Bild dort steht, wo die Schatten herkommen
    if (mood.bounce) { const r = sunAzimuth(hdr) - Math.atan2(mood.dir[2], mood.dir[0]); s.backgroundRotation.y = r; s.environmentRotation.y = r; }
    s.environment = hdr;
    s.environmentIntensity = mood.env;
    s.fog = new THREE.FogExp2(mood.fog, (this.M.ENV.fog ?? 0.022) * (low ? 1 : mood.hazeK));
    const moon = new THREE.DirectionalLight(mood.color, mood.key ?? this.M.ENV.moon ?? 0.75);
    moon.position.set(...mood.dir).setLength(60);
    moon.castShadow = this.game.settings.get('shadows') > 0;
    const ms = this.game.settings.get('shadows') > 1 ? 2048 : 1024;
    moon.shadow.mapSize.set(ms, ms);
    const sc = moon.shadow.camera;
    const ext = Math.max(0, this.M.MAP_SIZE.w - 60) / 2;            // groessere Karten: groesserer Mondschatten
    sc.left = -36 - ext; sc.right = 36 + ext; sc.top = 32 + ext; sc.bottom = -32 - ext; sc.near = 1; sc.far = 130;
    moon.shadow.bias = -0.0004;
    moon.shadow.normalBias = 0.03;
    moon.target.position.set(0, 0, 0);
    s.add(moon, moon.target);
    this.moon = moon;
    // Schatten der Welt steht still: nur einmal (und nach Bedarf) neu rechnen
    moon.shadow.autoUpdate = false;
    moon.shadow.needsUpdate = true;
    s.add(new THREE.HemisphereLight(...mood.hemi));   // etwas kuehleres Himmelslicht (Mondschein)
  }

  // ---------------------------------------------------------------- Quader aus den Kartendaten
  _boxes() {
    const put = (mat, g) => { if (!this.static.has(mat)) this.static.set(mat, []); this.static.get(mat).push(g); }, has = (m) => !!this.mats[m];
    this.boxCol = new Map();       // Quader -> Collider (Life: Autos zu Alarmanlagen machen)
    for (const b of this.M.BOX_LIST) {
      const w = b.max[0] - b.min[0], h = b.max[1] - b.min[1], d = b.max[2] - b.min[2];
      const c = new THREE.Vector3((b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2);
      if (b.x && b.kind === 'deco' && (this.game.settings.get('detail') ?? 2) <= 0) { /* neuer Schutt, Papier, Kabel: auf Detail 0 weglassen */ }
      else if (b.vis && b.mat && this.mats[b.mat] && (w < 60 || h > 2)) {   // nur riesige Bodenplatten weglassen, nie Waende
        const nice = dressBox(b, has);
        if (nice) for (const [m, q] of nice) put(m, q); else {
        const g = boxGeometry(w, h, d, this.mats[b.mat].userData.tile || 2);
        g.translate(c.x, c.y, c.z);
        if (!this.static.has(b.mat)) this.static.set(b.mat, []);
        this.static.get(b.mat).push(g);
        }
      }
      if (!b.col) continue;
      const surface = b.kind === 'wood' || b.kind === 'ghostwood' ? (b.mat === 'mattress' ? 'cardboard' : 'wood') : SURF[b.mat] || 'concrete';
      const col = this.physics.addStaticBox(c, new THREE.Vector3(w / 2, h / 2, d / 2), null, { surface });
      const ci = this.physics.colliderInfo.get(col.handle); if (ci) { ci.src = 'box'; ci.box = b; }
      this.boxCol.set(b, col);
      // Zaun, Gelaender, Grenze: Kugeln fliegen durch (nur Bewegung blockieren)
      if (b.kind === 'fence' || b.kind === 'bound' || b.kind === 'rail') {
        col.setCollisionGroups(groups(G.BLOCK, G.PLAYER));
        this.physics.colliderInfo.set(col.handle, { surface: 'metal', kind: 'pass' });
      }
    }
  }

  _groundVisual() {
    rubble(this.M.BOX_LIST, (m, g) => { if (this.mats[m]) this.static.get(m)?.push(g); }, (m) => this.mats[m]?.userData.tile || 2);
    if (!this.game.settings.get('turbo') || this.game.settings.get('preset') !== 'turbo') { const w = weeds(this.M, (this.game.settings.get('detail') ?? 2) > 0 ? 1.5 : 1); if (w) this.scene.add(w); }
    if (this.M.ENV.backdrop) for (const o of backdrop(this.M, this.M.ENV.mood || 'nacht')) this.scene.add(o);
    const g = new THREE.PlaneGeometry(140, 120);
    g.rotateX(-Math.PI / 2);
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 140 / 4, uv.getY(i) * 120 / 4);
    const grass = new THREE.Mesh(g, this.mats[this.M.ENV.ground] || this.mats.grass);
    grass.position.y = -0.01;
    grass.receiveShadow = true;
    this.scene.add(grass);
    for (const p of this.M.GROUND_PATCHES) {
      const w = p.max[0] - p.min[0], d = p.max[1] - p.min[1];
      const pg = patchShape(Math.abs(w), Math.abs(d), 11 + this.M.GROUND_PATCHES.indexOf(p));
      const u = pg.attributes.uv; { const q = pg.attributes.position; for (let i = 0; i < u.count; i++) u.setXY(i, q.getX(i) / Math.abs(w), q.getZ(i) / Math.abs(d)); }
      for (let i = 0; i < u.count; i++) u.setXY(i, u.getX(i) * Math.abs(w) / 3, u.getY(i) * Math.abs(d) / 3);
      const m = new THREE.Mesh(pg, this.mats[p.mat] || this.mats.gravel);
      m.renderOrder = -1;
      m.position.set((p.min[0] + p.max[0]) / 2, 0.004, (p.min[1] + p.max[1]) / 2);
      m.receiveShadow = true;
      this.scene.add(m);
    }
  }

  // ---------------------------------------------------------------- Glasscherben am Boden
  _glass() {
    const c = document.createElement('canvas');
    c.width = c.height = 512;
    const x = c.getContext('2d');
    for (let i = 0; i < 260; i++) {
      const px = Math.random() * 512, py = Math.random() * 512;
      const r = 2 + Math.random() ** 2 * 22;
      x.beginPath();
      const n = 3 + Math.floor(Math.random() * 3);
      for (let k = 0; k < n; k++) { const a = (k / n) * Math.PI * 2 + Math.random(); x.lineTo(px + Math.cos(a) * r * (0.4 + Math.random()), py + Math.sin(a) * r * (0.4 + Math.random())); }
      x.closePath();
      const l = 170 + Math.random() * 80;
      x.fillStyle = `rgba(${l},${l + 8},${l + 14},${0.25 + Math.random() * 0.45})`;
      x.fill();
      x.strokeStyle = `rgba(255,255,255,${0.3 + Math.random() * 0.5})`;
      x.lineWidth = 0.8;
      x.stroke();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.MeshStandardMaterial({ map: tex, transparent: true, roughness: 0.05, metalness: 0.6, envMapIntensity: 2.5, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -2 });
    const shardGeos = [];
    for (const gl of this.glass) {
      const w = gl.max[0] - gl.min[0], d = gl.max[2] - gl.min[2];
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat);
      m.rotation.x = -Math.PI / 2;
      m.rotation.z = Math.random() * 0.4 - 0.2;
      m.position.set((gl.min[0] + gl.max[0]) / 2, gl.min[1] + 0.045, (gl.min[2] + gl.max[2]) / 2);
      m.updateMatrix();
      shardGeos.push(m.geometry.applyMatrix4(m.matrix));
    }
    if (shardGeos.length) {
      const sm = new THREE.Mesh(BufferGeometryUtils.mergeGeometries(shardGeos, false), mat);
      sm.receiveShadow = true; sm.matrixAutoUpdate = false; sm.name = 'glass_floor';
      this.scene.add(sm);
    }
  }

  // ---------------------------------------------------------------- Graffiti (Bilder aus der Dunkelkammer, sonst gemalt)
  async _graffiti() {
    const imgs = [];
    for (let i = 0; i < 6; i++) {
      const name = ['graffiti_tag_1', 'graffiti_tag_2', 'graffiti_tag_3', 'graffiti_skull', 'graffiti_tag_4', 'graffiti_arrow'][i];
      let t = null;
      try { t = await this.assets.texture(`assets/graffiti/${name}.png`, { srgb: true }); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; } catch (e) { t = null; }
      imgs.push(t || this._paintGraffiti(i));
    }
    const rot = { '+x': Math.PI / 2, '-x': -Math.PI / 2, '+z': 0, '-z': Math.PI };
    const gmats = [], gplanes = [];
    for (const g of this.M.GRAFFITI) {
      const tex = imgs[g.img % imgs.length];
      const asp = tex.image && tex.image.width ? tex.image.height / tex.image.width : 0.5;
      // schwarzer Hintergrund der Bilder wird ueber die Helligkeit weggerechnet (Spruehfarbe bleibt)
      const gi = g.img % imgs.length;
      let mat = gmats[gi];
      if (!mat) {
        mat = gmats[gi] = new THREE.MeshStandardMaterial({ map: tex, transparent: true, roughness: 0.85, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 });
        mat.userData.turboPre = 'graffiti';
        mat.onBeforeCompile = (sh) => {
          sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
          float lum = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b));
          diffuseColor.a *= smoothstep(0.08, 0.3, lum) * 0.92;`);
        };
      }
      const m = new THREE.Mesh(new THREE.PlaneGeometry(g.w, g.w * asp), mat);
      m.position.set(g.p[0], g.p[1], g.p[2]);
      const n = { '+x': [1, 0, 0], '-x': [-1, 0, 0], '+z': [0, 0, 1], '-z': [0, 0, -1] }[g.side];
      m.position.x += n[0] * 0.2; m.position.z += n[2] * 0.2;
      // an die Wand schieben (Strahl entgegen der Normalen)
      const hit = this.physics.ray(m.position, new THREE.Vector3(-n[0], 0, -n[2]), 1.0, { filter: G.WORLD });
      if (hit) m.position.copy(hit.point).addScaledVector(new THREE.Vector3(n[0], 0, n[2]), 0.012);
      m.rotation.y = rot[g.side];
      // nicht ueber Fenster/Tueren: an allen vier Ecken muss dieselbe Wand dahinter sein
      if (hit) {
        const side = new THREE.Vector3(-n[2], 0, n[0]), hh = (g.w * asp) / 2 * 0.8, hw = g.w / 2 * 0.85;
        let ok = true;
        for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
          const o = m.position.clone().addScaledVector(side, a * hw).add(new THREE.Vector3(0, b * hh, 0)).addScaledVector(new THREE.Vector3(n[0], 0, n[2]), 0.2);
          const h2 = this.physics.ray(o, new THREE.Vector3(-n[0], 0, -n[2]), 0.5, { filter: G.WORLD });
          if (!h2 || Math.abs(h2.distance - 0.21) > 0.08) { ok = false; break; }
        }
        if (!ok) continue;
      } else continue;
      m.updateMatrix();
      (gplanes[gi] = gplanes[gi] || []).push(m.geometry.clone().applyMatrix4(m.matrix));
    }
    // je Bild ein Mesh (statt eines je Spruch): wenige Zeichenaufrufe
    gplanes.forEach((list, gi) => {
      if (!list || !list.length) return;
      const geo = BufferGeometryUtils.mergeGeometries(list, false);
      if (!geo) return;
      const mesh = new THREE.Mesh(geo, gmats[gi]);
      mesh.name = 'graffiti_' + gi;
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      this.scene.add(mesh);
    });
  }

  _paintGraffiti(i) {
    const c = document.createElement('canvas');
    c.width = 512; c.height = 256;
    const x = c.getContext('2d');
    x.fillStyle = '#000'; x.fillRect(0, 0, 512, 256);
    const cols = ['#d33', '#ddd', '#4d4', '#eee', '#39f', '#f80'];
    const words = ['NO COPS', 'R1P', 'KAOS', '☠', 'ACAB?', '→ 23'];
    x.font = 'bold 110px Impact, sans-serif';
    x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillStyle = cols[i]; x.strokeStyle = '#111'; x.lineWidth = 8;
    x.save(); x.translate(256, 128); x.rotate(-0.08 + i * 0.03);
    x.strokeText(words[i], 0, 0); x.fillText(words[i], 0, 0);
    x.restore();
    for (let k = 0; k < 14; k++) { x.fillStyle = cols[i]; x.fillRect(60 + Math.random() * 390, 150 + Math.random() * 30, 3, 20 + Math.random() * 60); }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }

  // Ziele: leuchtende Kreidemarkierung am Boden
  _objectiveMarks() {
    this.objMarks = [];
    for (const o of this.M.OBJECTIVES) {
      const c = document.createElement('canvas'); c.width = c.height = 256;
      const x = c.getContext('2d');
      x.strokeStyle = 'rgba(255,210,90,0.9)'; x.lineWidth = 10; x.setLineDash([22, 14]);
      x.strokeRect(10, 10, 236, 236);
      x.setLineDash([]); x.font = 'bold 120px Impact, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
      x.fillStyle = 'rgba(255,210,90,0.85)'; x.fillText(o.id, 128, 134);
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
      const w = o.max[0] - o.min[0], d = o.max[2] - o.min[2];
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshBasicMaterial({ map: t, transparent: true, opacity: 0.35, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
      m.rotation.x = -Math.PI / 2;
      m.position.set((o.min[0] + o.max[0]) / 2, o.min[1] + 0.55, (o.min[2] + o.max[2]) / 2);
      this.scene.add(m);
      this.objMarks.push(m);
    }
  }

  // ---------------------------------------------------------------- Decals (ambientCG, CC0)
  // Echte, fotografierte Wasser- und Rostlaeufe an Waenden, Schachtdeckel, Asphaltschaeden, Reifenspuren.
  async _decals() {
    const A = this.assets, MAP = this.M;
    const LEAK = ['Leaking013A', 'Leaking015A', 'Leaking017A', 'Leaking019A', 'Leaking012B', 'Leaking016C'];
    const load = async (id) => {
      const [col, nor] = await Promise.all([A.texture(`assets/decals/${id}/col.webp`, { srgb: true }).catch(() => null),
        A.texture(`assets/decals/${id}/nor.webp`).catch(() => null)]);
      if (!col) return null;
      col.anisotropy = 4;
      return new THREE.MeshStandardMaterial({ map: col, normalMap: id.startsWith('Leak') ? null : nor, transparent: true, depthWrite: false,
        roughness: id.startsWith('Leak') ? 0.42 : 0.85,
        polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, envMapIntensity: 0.15 });
    };
    const ids = [...LEAK, 'ManholeCover010', 'ManholeCover011', 'AsphaltDamage001', 'TireTracks001'];
    const mats = {};
    (await Promise.all(ids.map(load))).forEach((m, i) => { if (m) mats[ids[i]] = m; });
    if (mats.AsphaltDamage001) mats.AsphaltDamage001.color.setScalar(0.36);     // Bild ist heller als unser Asphalt: sah wie weisse Platten aus
    const leaks = LEAK.filter((id) => mats[id]);
    // Zufall mit festem Startwert: jede Runde sieht gleich aus
    let seed = 1337;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const solid = MAP.BOX_LIST.filter((b) => b.vis && b.kind !== 'bush' && b.kind !== 'deco');
    const inside = (x, y, z) => solid.some((b) => x > b.min[0] && x < b.max[0] && y > b.min[1] && y < b.max[1] && z > b.min[2] && z < b.max[2]);
    const groups = {};
    const add = (id, pos, quat, w, h) => { (groups[id] = groups[id] || []).push(new THREE.Matrix4().compose(pos, quat, new THREE.Vector3(w, h, 1))); };
    const q = new THREE.Quaternion(), e = new THREE.Euler();
    // 1) Laeufe an Waenden: von der Oberkante (Dach, Fenstersturz) nach unten
    if (leaks.length) {
      let n = 0;
      const walls = solid.filter((b) => (b.kind === 'wall' || b.kind === 'wood') && b.max[1] - b.min[1] > 1.4);
      for (const b of walls) {
        if (n > 70) break;
        const sx = b.max[0] - b.min[0], sz = b.max[2] - b.min[2], sy = b.max[1] - b.min[1];
        const alongX = sx > sz;
        const len = alongX ? sx : sz;
        if (len < 1.3) continue;
        for (const side of [-1, 1]) {
          if (rnd() > 0.38) continue;
          const w = Math.min(len - 0.2, 0.9 + rnd() * 1.6), h = Math.min(sy, w * (0.9 + rnd() * 0.6));
          const t = (len - w) * rnd() + w / 2;
          const cy = b.max[1] - h / 2 - 0.02;
          const pos = alongX ? new THREE.Vector3(b.min[0] + t, cy, side > 0 ? b.max[2] + 0.004 : b.min[2] - 0.004)
            : new THREE.Vector3(side > 0 ? b.max[0] + 0.004 : b.min[0] - 0.004, cy, b.min[2] + t);
          // nicht in andere Bauteile hinein (Wand ist dort verdeckt) und nicht ins Leere unter der Erde
          const probe = pos.clone().add(alongX ? new THREE.Vector3(0, 0, side * 0.12) : new THREE.Vector3(side * 0.12, 0, 0));
          if (inside(probe.x, cy, probe.z) || inside(probe.x, b.max[1] - 0.1, probe.z) || cy - h / 2 < -0.05) continue;
          e.set(0, alongX ? (side > 0 ? 0 : Math.PI) : (side > 0 ? Math.PI / 2 : -Math.PI / 2), 0);
          q.setFromEuler(e);
          add(leaks[(n + (rnd() * 3 | 0)) % leaks.length], pos, q.clone(), w, h);
          n++;
        }
      }
    }
    // 2) Boden: Schachtdeckel, Asphaltschaeden, Reifenspuren auf Strasse/Pflaster/Kies
    const flat = (id, x, z, size, rot, h = size) => {
      if (!mats[id] || inside(x, 0.3, z)) return;
      e.set(-Math.PI / 2, 0, rot); q.setFromEuler(e);
      add(id, new THREE.Vector3(x, 0.012, z), q.clone(), size, h);
    };
    const pads = MAP.GROUND_PATCHES.filter((p) => p.mat === 'asphalt' || p.mat === 'gravel' || p.mat === 'pavement');
    pads.forEach((p, i) => {
      const x0 = Math.min(p.min[0], p.max[0]), x1 = Math.max(p.min[0], p.max[0]), z0 = Math.min(p.min[1], p.max[1]), z1 = Math.max(p.min[1], p.max[1]);
      const at = () => [x0 + 1 + rnd() * Math.max(0.1, x1 - x0 - 2), z0 + 1 + rnd() * Math.max(0.1, z1 - z0 - 2)];
      if (p.mat !== 'pavement') {
        let [x, z] = at(); flat(i % 2 ? 'ManholeCover010' : 'ManholeCover011', x, z, 0.9, rnd() * 6);
        [x, z] = at(); flat('AsphaltDamage001', x, z, 2.2 + rnd() * 1.5, rnd() * 6);
        [x, z] = at(); flat('AsphaltDamage001', x, z, 1.6 + rnd(), rnd() * 6);
      }
      if (p.mat === 'asphalt' && x1 - x0 > 20) for (let k = 0; k < 3; k++) { const [x, z] = at(); flat('TireTracks001', x, z, 4.4, (rnd() - 0.5) * 0.3, 1.1); }
    });
    if (MAP.ENV.ground === 'cobble') {
      flat('ManholeCover011', MAP.W(30), MAP.Z(27), 0.8, 0.4);
    }
    const plane = new THREE.PlaneGeometry(1, 1);
    for (const [id, list] of Object.entries(groups)) {
      const im = new THREE.InstancedMesh(plane, mats[id], list.length);
      list.forEach((m, i) => im.setMatrixAt(i, m));
      im.receiveShadow = true;
      im.renderOrder = 1;
      im.computeBoundingSphere();
      im.name = 'decal_' + id;
      this.scene.add(im);
    }
  }

  // ---------------------------------------------------------------- Modelle
  async _props() {
    const A = this.assets, MAP = this.M;
    // niedrige Stufe (Detail 0 / Turbo): stark vereinfachte Fassung <name>_lod.glb (tools/make_lods.mjs), sonst das Original
    const lodMode = (this.game.settings.get('detail') ?? 2) <= 0;
    this.lodMode = lodMode;
    // Mittel und Hoch: nur kleine Dinge und Dreiecksfresser vereinfacht (Liste: tools/make_lodlist.mjs)
    const det = this.game.settings.get('detail') ?? 2, slim = det === 1 ? LOD_MID : LOD_HIGH;
    const load = (n) => (lodMode || slim.has(n) ? A.gltf(`assets/models/${n}_lod.glb`).catch(() => A.gltf(`assets/models/${n}.glb`)) : A.gltf(`assets/models/${n}.glb`)).catch(() => null);
    // nur die Modelle laden, die diese Karte braucht
    const need = new Set(['ph_shrub_01', 'ph_shrub_02', 'ph_shrub_04', 'ph_caged_hanging_light', 'ph_street_lamp_01']);
    for (const pr of MAP.PROP_LIST) if (pr.id && PROP_MODEL[pr.id] && !(lodMode && pr.x)) need.add(PROP_MODEL[pr.id]);
    for (const d of MAP.DECOR || []) if (!(lodMode && d[9])) need.add(d[0]);
    for (const n of clutterModels(MAP, this.game.settings.get('detail'))) need.add(n);
    if (this.life) for (const n of this.life.models()) need.add(n);
    if (MAP.TREE_LIST.length) need.add('ph_tree_small_02');
    if ((MAP.FENCES || []).length && !lodMode) need.add('ph_modular_chainlink_fence');
    if (MAP.LIGHTS.some((l) => l.type === 'bulb' && l.p[1] > 4)) need.add('ph_hanging_industrial_lamp');
    const names = [...need];
    const M = {};
    (await Promise.all(names.map(load))).forEach((g, i) => { M[names[i]] = g; });
    this.kit = M;
    for (const pr of MAP.PROP_LIST) {
      if (!pr.id) continue;
      const b = pr.box;
      const w = b.max[0] - b.min[0], d = b.max[2] - b.min[2];
      if (pr.id === 'boiler') { this._boiler(b); continue; }
      const g = M[PROP_MODEL[pr.id]];
      if (!g || (lodMode && pr.x)) { this._fallbackBox(b); continue; }   // neue Einrichtung auf Detail 0: einfacher Quader statt Modell
      // Modell in den Quader einpassen (lange Seite des Modells entlang der langen Seite des Quaders)
      this.fitInto(g, b, { rotate: w < d });
    }
    // Buesche und Baeume
    const shrubs = [M.ph_shrub_01, M.ph_shrub_02, M.ph_shrub_04].filter(Boolean);
    MAP.BUSH_LIST.forEach(([x, z, r], i) => {
      const g = shrubs[i % shrubs.length];
      if (!g) return;
      this.place(g, { pos: [x, 0, z], rotY: i * 1.7, fit: { axis: 'maxXZ', size: r * 1.9 }, collider: 'none', shadow: false });
    });
    if (M.ph_tree_small_02) MAP.TREE_LIST.forEach(([x, z], i) => this.place(M.ph_tree_small_02, { pos: [x, 0, z], rotY: i * 2.1, fit: { axis: 'y', size: 6.5 + (i % 2) * 1.5 }, collider: 'none' }));
    // Waldrand ausserhalb der Karte (nur Kulisse)
    if (shrubs.length && MAP.ENV.backdrop) {
      const hw = MAP.MAP_SIZE.w / 2 + 4, hd = MAP.MAP_SIZE.d / 2 + 2;
      for (let i = 0; i < 46; i++) {
        const side = i % 4, t = (i / 46) * 2 - 1;
        const pos = side === 0 ? [t * hw, 0, -hd - (i % 3)] : side === 1 ? [hw - 2 + (i % 3), 0, t * hd] : side === 2 ? [-hw + 2 - (i % 3), 0, t * hd] : null;
        if (!pos) continue;
        this.place(shrubs[i % shrubs.length], { pos, rotY: i, fit: { axis: 'maxXZ', size: 3 + (i % 4) }, collider: 'none', shadow: false });
      }
    }
    if (M.ph_modular_chainlink_fence) this._fence(M.ph_modular_chainlink_fence);
    else if (lodMode && (MAP.FENCES || []).length) this._fenceLite();
    // Kleinkram (aus den Kartendaten): ohne Kollision, mit Kollision oder beweglich
    this.decorBB = [];                                   // Umrisse der festen Kleinkram-Modelle (Details.clutter stellt nichts hinein)
    (MAP.DECOR || []).forEach(([n, px, py, y, size, axis, dyn, rot, tilt, d9], i) => {      // rot = Drehung (Bogenmass, sonst nach Reihenfolge), tilt = umgekippt (Bogenmass um die Laengsachse)
      if (!M[n]) return;
      if (lodMode && d9) return;                              // neue Einrichtung: auf Detail 0 weglassen (schwache Grafik)
      const pos = [MAP.W(px), y, MAP.Z(py)];
      const soft = n.includes('cardboard') || n.includes('crate_01') && n.includes('plastic');
      const dr = this.place(M[n], { pos, rotY: rot ?? i * 1.3, tilt: tilt || 0, fit: { axis, size }, collider: dyn ? 'none' : (size < 0.5 ? 'none' : 'box'), surface: n.includes('sofa') || n.includes('wood') || n.includes('table') ? 'wood' : 'metal',
        dynamic: dyn ? { shape: n.includes('tyre') ? 'tyre' : 'box', mass: n.includes('tyre') ? 9 : n.includes('jerry') ? 14 : n.includes('chair') ? 4 : n.includes('table') ? 9 : 2.5, surface: soft ? 'cardboard' : n.includes('chair') || n.includes('table') ? 'wood' : 'metal' } : null });
      if (dr && size >= 0.3) { dr.updateMatrixWorld(true); const b = new THREE.Box3().setFromObject(dr); this.decorBB.push([b.min.x, b.min.z, b.max.x, b.max.z, b.min.y, b.max.y, i, !!dyn]); }
    });
    // Kleinkram in jedem Raum (Scans von Poly Haven)
    if (this.details) this.details.clutter(M);
    // schwache PCs: alle festen Requisiten je Material und Raster-Zelle zu einem Mesh zusammenfassen (wenige Zeichenaufrufe)
    if ((this.game.settings.get('detail') ?? 2) <= 1) this._mergeProps();
  }

  // Feste Requisiten (place/fitInto, nicht beweglich) zu je einem Mesh pro Material, Schattenflag und 12-m-Zelle verschmelzen.
  // Quantisierte GLB-Attribute werden dabei in Float umgerechnet. Meshes mit Mehrfachmaterial/Vertexfarben bleiben einzeln.
  _mergeProps() {
    const CELL = 12, CELL_Y = 6;
    const roots = this.scene.children.filter((o) => o.userData && o.userData.mergeProp);
    const buckets = new Map();
    const toFloat = (src, m) => {
      const pos = src.attributes.position, n = pos.count;
      const P = new Float32Array(n * 3), N = new Float32Array(n * 3), U = new Float32Array(n * 2);
      const nor = src.attributes.normal, uv = src.attributes.uv;
      for (let i = 0; i < n; i++) {
        P[i * 3] = pos.getX(i); P[i * 3 + 1] = pos.getY(i); P[i * 3 + 2] = pos.getZ(i);
        if (nor) { N[i * 3] = nor.getX(i); N[i * 3 + 1] = nor.getY(i); N[i * 3 + 2] = nor.getZ(i); } else N[i * 3 + 1] = 1;
        if (uv) { U[i * 2] = uv.getX(i); U[i * 2 + 1] = uv.getY(i); }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(P, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(N, 3));
      g.setAttribute('uv', new THREE.BufferAttribute(U, 2));
      let idx;
      if (src.index) idx = new Uint32Array(src.index.array); else { idx = new Uint32Array(n); for (let i = 0; i < n; i++) idx[i] = i; }
      g.setIndex(new THREE.BufferAttribute(idx, 1));
      g.applyMatrix4(m);
      return g;
    };
    let merged = 0;
    for (const root of roots) {
      root.updateMatrixWorld(true);
      const parts = [];
      let ok = true;
      root.traverse((o) => {
        if (!o.isMesh) return;
        if (o.isSkinnedMesh || o.isInstancedMesh || Array.isArray(o.material) || !o.geometry.attributes.position || o.material.vertexColors) ok = false;
        else parts.push(o);
      });
      if (!ok || !parts.length) continue;
      const cell = Math.floor(root.position.x / CELL) + ',' + Math.floor(root.position.y / CELL_Y) + ',' + Math.floor(root.position.z / CELL);
      for (const o of parts) {
        const key = o.material.uuid + '|' + cell + '|' + (o.castShadow ? 1 : 0);
        let b = buckets.get(key);
        if (!b) buckets.set(key, b = { mat: o.material, shadow: o.castShadow, list: [] });
        b.list.push(toFloat(o.geometry, o.matrixWorld));
      }
      root.removeFromParent();
      merged++;
    }
    for (const b of buckets.values()) {
      const geo = BufferGeometryUtils.mergeGeometries(b.list, false);
      for (const g of b.list) g.dispose();
      if (!geo) continue;
      const mesh = new THREE.Mesh(geo, b.mat);
      mesh.castShadow = b.shadow; mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      mesh.name = 'prop_merged';
      this.scene.add(mesh);
    }
    if (this.details) this.details.roots = this.details.roots.filter((r) => r.parent);
    this.mergedProps = { roots: merged, meshes: buckets.size };
    console.info(`[Level] Requisiten: ${merged} Gruppen -> ${buckets.size} Meshes`);
  }

  // Modell genau in einen Kartenquader setzen
  fitInto(g, b, { rotate = false } = {}) {
    const w = b.max[0] - b.min[0], h = b.max[1] - b.min[1], d = b.max[2] - b.min[2];
    const obj = g.scene.clone(true);
    // Ausrichtung selbst waehlen: lange Seite des Modells entlang der langen Seite des Quaders (vorher standen Autos und Betten quer, der
    // Quader ragte als unsichtbare Wand heraus). Fast quadratische Modelle/Quader behalten die Vorgabe.
    const nat = new THREE.Box3().setFromObject(obj).getSize(new THREE.Vector3());
    const ra = Math.max(nat.x, nat.z) / Math.max(1e-3, Math.min(nat.x, nat.z)), rb = Math.max(w, d) / Math.max(1e-3, Math.min(w, d));
    if (ra > 1.25 && rb > 1.25) rotate = (nat.x >= nat.z) !== (w >= d);
    const inner = new THREE.Group();
    inner.add(obj);
    if (rotate) inner.rotation.y = Math.PI / 2;
    inner.updateMatrixWorld(true);
    let bb = new THREE.Box3().setFromObject(inner);
    const sz = bb.getSize(new THREE.Vector3());
    // Hoehe exakt, Grundflaeche 0,5..1,6 x verzerrt; ist das Modell entlang der langen Seite viel zu kurz, wird es mehrfach gekachelt (Regalreihe)
    const s = h / Math.max(1e-3, sz.y);
    const LO = 0.5, HI = 1.6, cl = THREE.MathUtils.clamp;
    const alongX = w >= d, longBox = alongX ? w : d, longModel = (alongX ? sz.x : sz.z) * s;
    let n = 1;
    if (longModel * HI < longBox * 0.8) n = Math.min(6, Math.max(1, Math.round(longBox / (longModel * 1.1))));
    inner.scale.set(cl((alongX ? w / n : w) / Math.max(1e-3, sz.x), s * LO, s * HI), s, cl((alongX ? d : d / n) / Math.max(1e-3, sz.z), s * LO, s * HI));
    inner.updateMatrixWorld(true);
    bb = new THREE.Box3().setFromObject(inner);
    const c = bb.getCenter(new THREE.Vector3());
    const root = new THREE.Group();
    inner.position.set(-c.x, -bb.min.y, -c.z);
    if (n === 1) root.add(inner);
    else {
      const step = longBox / n;
      for (let k = 0; k < n; k++) {
        const part = k === 0 ? inner : inner.clone(true);
        const off = -longBox / 2 + step * (k + 0.5);
        part.position.set(-c.x + (alongX ? off : 0), -bb.min.y, -c.z + (alongX ? 0 : off));
        root.add(part);
      }
    }
    root.position.set((b.min[0] + b.max[0]) / 2, b.min[1], (b.min[2] + b.max[2]) / 2);
    root.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    root.userData.mergeProp = true;
    this.scene.add(root);
    root.updateMatrixWorld(true);
    if (this.isIndoor(new THREE.Vector3(root.position.x, root.position.y + 0.5, root.position.z))) this._indoorMaterials(root);
    return root;
  }

  _fallbackBox(b) {
    const w = b.max[0] - b.min[0], h = b.max[1] - b.min[1], d = b.max[2] - b.min[2];
    const g = boxGeometry(w, h, d, 1);
    g.translate((b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2);
    const k = b.kind === 'ghostwood' ? 'plywood' : 'metal';
    if (!this.static.has(k)) this.static.set(k, []);
    this.static.get(k).push(g);
  }

  _boiler(b) {
    const w = b.max[0] - b.min[0], h = b.max[1] - b.min[1], d = b.max[2] - b.min[2];
    const grp = new THREE.Group();
    const r = Math.min(w, d) / 2;
    const body = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.92, r * 0.92, h * 0.82, 28), this.mats.metal);
    body.position.y = h * 0.41 + 0.12;
    const top = new THREE.Mesh(new THREE.SphereGeometry(r * 0.92, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2), this.mats.metal);
    top.position.y = h * 0.82 + 0.12;
    top.scale.y = 0.35;
    const feet = new THREE.Mesh(new THREE.BoxGeometry(w * 0.8, 0.12, d * 0.8), this.mats.metal);
    feet.position.y = 0.06;
    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 3.0, 10), this.mats.metal);
    pipe.position.set(0, h + 0.9, 0);
    grp.add(body, top, feet, pipe);
    grp.position.set((b.min[0] + b.max[0]) / 2, b.min[1], (b.min[2] + b.max[2]) / 2);
    grp.traverse((o) => { if (o.isMesh) { o.castShadow = o.receiveShadow = true; } });
    this.scene.add(grp);
    this._indoorMaterials(grp);
  }

  // Maschendrahtzaun fuer schwache PCs: je Feld nur zwei Dreiecke mit gemalter Raute (Alpha-Test) + Pfosten, zwei Instanz-Meshes je Abschnitt
  _fenceLite() {
    const c = document.createElement('canvas'); c.width = c.height = 512;
    const x = c.getContext('2d');
    // Maschendraht: duenne Draehte mit 9 cm Maschen, oben und unten ein Spanndraht
    x.strokeStyle = '#a3a9ac'; x.lineWidth = 2.6;
    for (let i = -512; i < 1024; i += 512 / 21) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i + 512, 512); x.stroke(); x.beginPath(); x.moveTo(i + 512, 0); x.lineTo(i, 512); x.stroke(); }
    x.fillStyle = '#7d8386'; x.fillRect(0, 0, 512, 7); x.fillRect(0, 505, 512, 7); x.fillRect(0, 254, 512, 4);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace; tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.anisotropy = 8;
    const wire = new THREE.MeshStandardMaterial({ map: tex, transparent: true, alphaTest: 0.03, depthWrite: false, side: THREE.DoubleSide, roughness: 0.7, metalness: 0.3 }); wire.userData.noSun = true;
    const postM = new THREE.MeshStandardMaterial({ color: 0x70767a, roughness: 0.6, metalness: 0.6 });
    const pg = new THREE.PlaneGeometry(2, 1.9); pg.translate(-1, 0.95 + 0.05, 0);
    const qg = new THREE.BoxGeometry(0.07, 2.0, 0.07); qg.translate(0, 1.0, 0);
    const MAP = this.M, Mx = new THREE.Matrix4();
    for (const [a, b, py, dir] of MAP.FENCES || []) {
      const spots = [], zs = [], rots = [];
      if (dir === 'v') for (let y = a; y + 2 <= b + 0.01; y += 2) { spots.push(MAP.W(py)); zs.push(MAP.Z(y + 2)); rots.push(Math.PI / 2); }
      else for (let x0 = a; x0 + 2 <= b + 0.01; x0 += 2) { spots.push(MAP.W(x0 + 2)); zs.push(MAP.Z(py)); rots.push(0); }
      for (let s0 = 0; s0 < spots.length; s0 += 14) {
        const n = Math.min(14, spots.length - s0);
        const pm = new THREE.InstancedMesh(pg, wire, n), qm = new THREE.InstancedMesh(qg, postM, n);
        for (let i = 0; i < n; i++) { Mx.makeRotationY(rots[s0 + i]); Mx.setPosition(spots[s0 + i], 0, zs[s0 + i]); pm.setMatrixAt(i, Mx); qm.setMatrixAt(i, Mx); }
        for (const m of [pm, qm]) { m.instanceMatrix.needsUpdate = true; m.computeBoundingSphere(); m.name = 'zaun'; this.scene.add(m); }
      }
    }
  }

  _fence(fenceG) {
    fenceG.scene.updateMatrixWorld(true);
    let panel = null, post = null;
    fenceG.scene.traverse((o) => {
      if (!o.isMesh) return;
      if (o.name === 'modular_chainlink_fence_double') panel = o;
      if (o.name === 'modular_chainlink_fence_post') post = o;
    });
    if (!panel || !post) return;
    const MAP = this.M;
    // je Zaunabschnitt ein eigenes Instanz-Paar: so wird nur die sichtbare Seite gezeichnet (Sichtkegel-Test je Abschnitt)
    for (const [a, b, py, dir] of MAP.FENCES || []) {
      const spots = [], zs = [], rots = [];
      if (dir === 'v') for (let y = a; y + 2 <= b + 0.01; y += 2) { spots.push(MAP.W(py)); zs.push(MAP.Z(y + 2)); rots.push(Math.PI / 2); }
      else for (let x = a; x + 2 <= b + 0.01; x += 2) { spots.push(MAP.W(x + 2)); zs.push(MAP.Z(py)); rots.push(0); }
      if (!spots.length) continue;
      // Abschnitte von hoechstens 14 Feldern, damit auch lange Seiten teilweise ausgeblendet werden koennen
      for (let s0 = 0; s0 < spots.length; s0 += 14) {
        const n = Math.min(14, spots.length - s0);
        const mk = (src) => { const m = new THREE.InstancedMesh(src.geometry, src.material, n); m.castShadow = !this.lodMode; m.receiveShadow = true; m.name = 'zaun'; this.scene.add(m); return m; };
        const pm = mk(panel), qm = mk(post);
        const Mx = new THREE.Matrix4();
        for (let i = 0; i < n; i++) { Mx.makeRotationY(rots[s0 + i]); Mx.setPosition(spots[s0 + i], 0, zs[s0 + i]); pm.setMatrixAt(i, Mx); qm.setMatrixAt(i, Mx); }
        pm.instanceMatrix.needsUpdate = qm.instanceMatrix.needsUpdate = true;
        pm.computeBoundingSphere(); qm.computeBoundingSphere();
      }
    }
  }

  // ---------------------------------------------------------------- Licht
  _lights() {
    const shadows = this.game.settings.get('shadows') > 0;
    if (!this.haloTex) {
      const c = document.createElement('canvas'); c.width = c.height = 128;
      const g = c.getContext('2d');
      const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
      r.addColorStop(0, 'rgba(255,255,255,0.9)'); r.addColorStop(0.15, 'rgba(255,255,255,0.35)'); r.addColorStop(0.5, 'rgba(255,255,255,0.08)'); r.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = r; g.fillRect(0, 0, 128, 128);
      this.haloTex = new THREE.CanvasTexture(c);
      this.haloTex.colorSpace = THREE.SRGBColorSpace;
    }
    const halo = (p, color, size, op) => {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.haloTex, color, transparent: true, opacity: op, depthWrite: false, blending: THREE.AdditiveBlending }));
      s.position.copy(p); s.scale.setScalar(size); this.scene.add(s); return s;
    };
    const dim = this.mood.lamps;
    for (const L0 of this.M.LIGHTS) {
      const L = L0.power && L0.type !== 'fire' ? { ...L0, power: L0.power * dim } : L0, p = new THREE.Vector3(...L.p);
      if (L.type === 'lamp') {
        if (this.kit.ph_street_lamp_01) this._streetLamp(this.kit.ph_street_lamp_01, p, shadows);
        continue;
      }
      let light, bulb = null;
      if (L.type === 'security') {
        light = new THREE.SpotLight(L.color, L.power, 24, 0.75, 0.6, 2);
        light.position.copy(p);
        light.target.position.copy(p).add(new THREE.Vector3(...L.dir).multiplyScalar(6));
        this.scene.add(light.target);
        halo(p, L.color, 1.2, 0.12);
      } else if (L.type === 'work') {
        light = new THREE.PointLight(L.color, L.power, 11, 2);
        light.position.copy(p).add(new THREE.Vector3(0, 0.45, 0));
        const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.28, 0.12), new THREE.MeshStandardMaterial({ color: 0xffe08a, emissive: 0xfff2c0, emissiveIntensity: 3 }));
        lamp.position.copy(p).add(new THREE.Vector3(0, 0.3, 0));
        const stand = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.18, 0.3), this.mats.metal);
        stand.position.copy(p).add(new THREE.Vector3(0, 0.09, 0));
        this.scene.add(lamp, stand);
        bulb = lamp;
        halo(light.position, L.color, 0.9, 0.12);
      } else if (L.type === 'fire') {
        light = new THREE.PointLight(L.color, L.power, 9, 2);
        light.position.copy(p).add(new THREE.Vector3(0, 0.9, 0));
        const glow = new THREE.Mesh(new THREE.CircleGeometry(0.28, 16), new THREE.MeshBasicMaterial({ color: 0xff7a2a }));
        glow.rotation.x = -Math.PI / 2; glow.position.copy(p).add(new THREE.Vector3(0, 0.74, 0));
        this.scene.add(glow);
        this.fire = { light, glow, base: L.power };
        halo(light.position, L.color, 1.6, 0.18);
      } else {
        // Gluehbirne im Drahtkorb
        light = new THREE.PointLight(L.color, L.power, 9, 2);
        light.position.copy(p);
        const lampG = p.y > 4 && this.kit.ph_hanging_industrial_lamp ? this.kit.ph_hanging_industrial_lamp : this.kit.ph_caged_hanging_light;
        if (lampG) {
          bulb = this.place(lampG, { pos: [p.x, 0, p.z], fit: { axis: 'y', size: p.y > 4 ? 0.55 : 0.4 }, collider: 'none' });
          bulb.position.y = p.y - 0.1;
          bulb.traverse((o) => { if (o.isMesh) { o.castShadow = false; const n = (o.material.name || '').toLowerCase(); if (n.includes('glass') || n.includes('bulb') || n.includes('light')) { o.material = o.material.clone(); o.material.emissive = new THREE.Color(L.color); o.material.emissiveIntensity = 2.5; } } });
        }
        halo(p, L.color, 0.8, 0.12);
      }
      this.scene.add(light);
      if (L.flicker) this.flicker.push({ pl: light, basePl: L.power, t: 0, state: 1, bulb });
      this.hums.push(p);
      if (light.isPointLight) (this.shadowCands = this.shadowCands || []).push(light);
    }
    // Eine Gluehbirne in der Naehe wirft echte Schatten: ein Schatten-Licht springt immer zur naechsten Lampe
    // und uebernimmt deren Helligkeit (die Zahl der Lichter bleibt gleich -> kein Shader-Neubau, kein Ruckeln).
    if (this.game.settings.get('shadows') > 1 && (this.shadowCands || []).length) {
      const sl = new THREE.PointLight(0xffffff, 0, 9, 2);
      sl.castShadow = true;
      sl.shadow.mapSize.set(512, 512);
      sl.shadow.bias = -0.0025;
      sl.shadow.normalBias = 0.03;
      sl.shadow.camera.near = 0.15;
      sl.shadow.camera.far = 10;
      this.scene.add(sl);
      this.shadowLamp = { light: sl, cur: null, want: 0, t: 0, frame: 0 };
    }
  }

  // Schatten-Licht an die naechste Lampe haengen (pro Bild)
  _updateShadowLamp(dt) {
    const S = this.shadowLamp;
    if (!S) return;
    const cam = this.game.engine.camera.position;
    S.t -= dt;
    if (S.t <= 0) {
      S.t = 0.3;
      let best = null, bd = 13 * 13;
      for (const l of this.shadowCands) { const d = l.position.distanceToSquared(cam); if (d < bd) { bd = d; best = l; } }
      if (best !== S.cur) {
        if (S.cur) S.cur.intensity = S.want;
        S.cur = best;
        S.want = best ? best.intensity : 0;
        if (best) { S.light.position.copy(best.position); S.light.color.copy(best.color); S.light.distance = best.distance; }
        S.light.shadow.needsUpdate = true;
      }
    }
    if (!S.cur) { S.light.intensity = 0; return; }
    if (S.cur.intensity > 0) S.want = S.cur.intensity;     // Flackern schreibt neue Werte in die Originallampe
    S.cur.intensity = 0;
    S.light.intensity = S.want;
    // Schattenbild nur jedes zweite Bild neu (Figuren bewegen sich, Waende nicht)
    S.frame++;
    S.light.shadow.autoUpdate = false;
    if (S.frame % 2 === 0) S.light.shadow.needsUpdate = true;
  }

  _streetLamp(lampG, p, shadows) {
    const lamp = this.place(lampG, { pos: [p.x, 0, p.z], rotY: Math.PI, collider: 'none' });
    this.physics.addStaticBox(new THREE.Vector3(p.x, 3, p.z), new THREE.Vector3(0.12, 3, 0.12), null, { surface: 'metal' });
    let bulb = null;
    lamp.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = false;
      const n = (o.material.name || '').toLowerCase();
      if (n.includes('bulb')) { o.material = o.material.clone(); o.material.emissive = new THREE.Color(0xffb36b); o.material.emissiveIntensity = 4; bulb = o; }
      else if (n.includes('glass')) { o.material = o.material.clone(); o.material.emissive = new THREE.Color(0xff9d55); o.material.emissiveIntensity = 0.35; }
    });
    const head = new THREE.Vector3();
    if (bulb) new THREE.Box3().setFromObject(bulb).getCenter(head);
    else { const bb = new THREE.Box3().setFromObject(lamp); head.set(p.x, bb.max.y - 0.35, p.z); }
    // Natriumdampf-Ton, Candela (cd): 520 cd statt 800, damit Waende direkt neben dem Mast nicht ausbrennen; breiter, weicher Rand
    const spot = new THREE.SpotLight(0xffb36e, 520 * this.mood.lamps, 28, 1.2, 1.0, 2);
    spot.position.copy(head);
    spot.target.position.set(head.x, 0, head.z);
    spot.castShadow = shadows && this.game.settings.get('lampShadows') !== false;
    if (shadows) {
      spot.shadow.mapSize.set(1024, 1024); spot.shadow.bias = -0.0005; spot.shadow.normalBias = 0.03; spot.shadow.camera.near = 0.3;
      spot.shadow.autoUpdate = false; spot.shadow.needsUpdate = true;
    }
    this.scene.add(spot, spot.target);
  }

  // ---------------------------------------------------------------- Hilfen
  subScene(gltf, test) {
    gltf.scene.updateMatrixWorld(true);
    const grp = new THREE.Group();
    gltf.scene.traverse((o) => {
      if (!o.isMesh || !(test(o.name || '') || (o.parent && test(o.parent.name || '')))) return;
      const m = new THREE.Mesh(o.geometry, o.material);
      o.matrixWorld.decompose(m.position, m.quaternion, m.scale);
      m.name = o.name;
      grp.add(m);
    });
    return { scene: grp };
  }

  place(gltf, { pos, rotY = 0, tilt = 0, fit = null, collider = 'box', surface = 'concrete', dynamic = null, shadow = true, merge = true }) {
    const obj = gltf.scene.clone(true);
    let bb = new THREE.Box3().setFromObject(obj);
    const size = bb.getSize(new THREE.Vector3());
    let s = 1;
    if (fit) {
      const cur = fit.axis === 'y' ? size.y : Math.max(size.x, size.z);
      if (cur > 1e-4) s = fit.size / cur;
    }
    const inner = new THREE.Group();
    inner.add(obj);
    obj.scale.setScalar(s);
    obj.updateMatrixWorld(true);
    bb = new THREE.Box3().setFromObject(obj);
    const c = bb.getCenter(new THREE.Vector3());
    obj.position.set(-c.x, -bb.min.y, -c.z);
    const root = new THREE.Group();
    root.add(inner);
    root.position.set(pos[0], pos[1], pos[2]);
    root.rotation.y = rotY;
    if (tilt) {
      // umgekippt (tilt um die eigene x-Achse; Reifen liegen mit pi/2 flach): erst kippen, dann Unterkante wieder genau auf pos[1] und Mitte auf pos[0]/pos[2] setzen (sonst steckt das Teil im Boden)
      root.rotation.order = 'YXZ'; root.rotation.x = tilt; root.updateMatrixWorld(true);       // erst kippen (eigene x-Achse), dann drehen
      const tb = new THREE.Box3().setFromObject(root), tc = tb.getCenter(new THREE.Vector3());
      root.position.set(pos[0] + pos[0] - tc.x, pos[1] + pos[1] - tb.min.y, pos[2] + pos[2] - tc.z);
    }
    root.traverse((o) => { if (o.isMesh) { o.castShadow = shadow; o.receiveShadow = true; } });
    if (!dynamic && merge) root.userData.mergeProp = true;
    this.scene.add(root);
    root.updateMatrixWorld(true);
    if (this.isIndoor(new THREE.Vector3(pos[0], pos[1] + 0.5, pos[2]))) this._indoorMaterials(root);
    if (dynamic) {
      root.updateMatrixWorld(true);
      const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
      const lb = new THREE.Box3();
      inner.traverse((o) => {
        if (!o.isMesh) return;
        o.geometry.computeBoundingBox();
        lb.union(o.geometry.boundingBox.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld)));
      });
      const ls = lb.getSize(new THREE.Vector3()), lc = lb.getCenter(new THREE.Vector3());
      const R = this.physics.R;
      const desc = dynamic.shape === 'box' ? R.ColliderDesc.cuboid(ls.x / 2, ls.y / 2, ls.z / 2) : R.ColliderDesc.cylinder(ls.y / 2, Math.min(ls.x, ls.z) / 2);
      const { body } = this.physics.addDynamic(root, desc, { mass: dynamic.mass, offset: lc, surface: dynamic.surface || 'metal', friction: 0.8, restitution: 0.15, angDamp: 0.4 });
      this.dynamicProps.push({ root, body });
      return root;
    }
    if (collider === 'box') {
      const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
      const lb = new THREE.Box3();
      inner.traverse((o) => {
        if (!o.isMesh) return;
        o.geometry.computeBoundingBox();
        lb.union(o.geometry.boundingBox.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld)));
      });
      const ls = lb.getSize(new THREE.Vector3()), lc = lb.getCenter(new THREE.Vector3());
      const col = this.physics.addStaticBox(lc.clone().applyMatrix4(root.matrixWorld), ls.multiplyScalar(0.5), root.quaternion, { surface });
      const ci = this.physics.colliderInfo.get(col.handle); if (ci) ci.src = 'place';
    }
    return root;
  }

  _indoorMaterials(root) {
    root.traverse((o) => {
      if (!o.isMesh) return;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      // pro Quellmaterial nur eine Kopie (statt hunderte): weniger Zustandswechsel beim Zeichnen
      this._indoorCache = this._indoorCache || new Map();
      const out = mats.map((m) => {
        let c = this._indoorCache.get(m);
        if (!c) { c = m.clone(); c.envMap = this.hdr; c.envMapIntensity = 0.1; c.onBeforeCompile = m.onBeforeCompile; c.customProgramCacheKey = m.customProgramCacheKey; this._indoorCache.set(m, c); }
        return c;
      });
      o.material = Array.isArray(o.material) ? out : out[0];
    });
  }

  _finalizeStatic() {
    for (const [mat, geos] of this.static) {
      const merged = BufferGeometryUtils.mergeGeometries(geos.map((g) => (g.index ? g.toNonIndexed() : g)), false);
      // in Stuecke teilen, damit Sichtbarkeitstests (frustum culling) noch greifen: nach Raster 12 m
      const mesh = new THREE.Mesh(merged, this.mats[mat]);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.name = 'static_' + mat;
      mesh.matrixAutoUpdate = false;
      this.scene.add(mesh);
    }
    // Innenmaterialien bekommen kaum Himmelslicht
    for (const key of ['int', 'floor', 'tiles', 'wood', 'slab', 'concrete', 'plywood', 'metal', 'mattress']) {
      const m = this.mats[key];
      if (!m) continue;
      m.envMap = this.hdr;
      m.envMapIntensity = key === 'floor' ? 0.2 : 0.12;
    }
  }

  // ---------------------------------------------------------------- pro Bild
  update(dt, time) {
    if (this.details) this.details.update(dt, this.game.engine.camera.position);
    for (const f of this.flicker) {
      f.t -= dt;
      if (f.t <= 0) {
        if (f.state === 1) { f.state = Math.random() < 0.35 ? 0 : 1; f.t = f.state ? 0.4 + Math.random() * 2.5 : 0.03 + Math.random() * 0.12; }
        else { f.state = 1; f.t = Math.random() < 0.5 ? 0.04 + Math.random() * 0.1 : 0.6 + Math.random() * 3; }
        const on = f.state;
        if (f.pl) f.pl.intensity = on ? f.basePl : f.basePl * 0.03;
        if (f.bulb) f.bulb.traverse((o) => { if (o.isMesh && o.material.emissive) o.material.emissiveIntensity = on ? 2.5 : 0.1; });
      }
    }
    if (this.fire) {
      const k = 0.75 + Math.sin(time * 11) * 0.1 + Math.sin(time * 23.7) * 0.08 + Math.random() * 0.12;
      this.fire.light.intensity = this.fire.base * k;
    }
    if (this.objMarks) for (const m of this.objMarks) m.material.opacity = 0.25 + Math.sin(time * 2) * 0.08;
    // zuletzt: das Schattenlicht schaltet die Originallampe ab; Flackern und Feuer duerfen sie vorher nicht wieder anschalten
    this._updateShadowLamp(dt);
    if (this.life) this.life.update(dt, this.game.engine.camera.position);
  }

  hitTarget() { /* keine Stahlziele auf dieser Karte */ }

  // Alte Schnittstelle der Waffen: Treffer auf einen Koerper mit info.kind === 'panel' (WeaponManager._hitSurface, Avatars, Enemy).
  // Unsere zerstoerbaren Dinge, Autos und Fenster haengen so mit info.kind = 'panel' und info.panel = { life: ... } an der Physik.
  panelHole(panel, point /* , radius, exit */) {
    if (panel && panel.life && this.life) this.life.hit(panel.life, point, null);
  }

  // Bessere Schnittstelle (fuer die Hauptsitzung, siehe Bericht): level.onHit(info, point, dir) VOR den Einschlag-Effekten aufrufen.
  // Gibt true zurueck, wenn die Welt den Treffer selbst behandelt hat (Glas splittert usw.): dann kein Einschussloch zeichnen.
  onHit(info, point, dir) {
    if (!info || !this.life) return false;
    const L = info.panel && info.panel.life;
    if (!L) return false;
    return this.life.hit(L, point, dir);
  }

  // Schuss/Explosion/Laerm an der Stelle pos (Meter): Tauben fliegen auf, Ratten und Katzen laufen weg
  noise(pos, radius = 30, kind = 'shot') { if (this.life) this.life.noise(pos, radius, kind); }

  _makeLife() {
    try { this.life = new Life(this, this.game); } catch (e) { console.warn('[Life] Anlegen fehlgeschlagen:', e); this.life = null; }
  }

  _buildLife() {
    if (!this.life) return;
    try { this.life.build(); } catch (e) { console.warn('[Life] Aufbau fehlgeschlagen, Karte laeuft ohne:', e); try { this.life.dispose(); } catch (e2) { /* egal */ } this.life = null; }
  }

  followShadow() {
    // Mondschatten jedes zweite Bild (Figuren bewegen sich), die Welt selbst steht still
    this.shadowT = (this.shadowT || 0) + 1;
    const every = this.game.settings.get('preset') === 'low' ? 4 : 2;
    if (this.moon.castShadow) this.moon.shadow.needsUpdate = this.shadowT % every === 0;
  }

}
