import * as THREE from 'three';
import * as BufferGeometryUtils from 'three/addons/utils/BufferGeometryUtils.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import { createMaterials, boxGeometry } from './Materials.js';
import { G, groups } from '../core/Physics.js';

// Die Karte: naechtlicher Uebungshof mit Hindernisparcours, Lagerhalle mit Uebungsraeumen ("Kill House")
// und Schiessstand. Koordinaten in Metern, Y oben, Norden = -Z. (UE: ein Level mit Static Meshes.)

const UP = new THREE.Vector3(0, 1, 0);
const ONE = new THREE.Vector3(1, 1, 1);
const SURF = { floor_in: 'concrete', ground: 'concrete', asphalt: 'concrete', wall: 'concrete', plywood: 'wood', iron: 'metal', rust: 'metal', plate: 'metal', pipe: 'metal', paint: 'wood', black: 'metal', steel: 'metal' };

export const HALL = { minX: -20, maxX: 20, minZ: -50, maxZ: -22, height: 8 };

export class Level {
  constructor(game) {
    this.game = game;
    this.scene = game.engine.scene;
    this.physics = game.physics;
    this.assets = game.assets;
    this.static = new Map();
    this.navPos = [];
    this.navIdx = [];
    this.flicker = [];
    this.targets = [];
    this.hums = [];
    this.indoorMats = new Set();
    this.dynamicProps = [];
    this.spawn = { pos: new THREE.Vector3(0, 0, 36), yaw: 0 };
    this.courseStartZ = 33.5;
    this.courseEndZ = -21.5;
    this.enemySpots = [
      { pos: [-25, 0, 18], path: [[-25, 0, 18], [-26, 0, -2], [-14, 0, -14], [-26, 0, -2]] },
      { pos: [-33, 0, -14], path: [[-33, 0, -14], [-20, 0, 8], [-36, 0, 6]] },
      { pos: [-6, 0, -39], path: [[-6, 0, -39], [-3, 0, -40.5], [-8, 0, -33]] },
      { pos: [9, 0, -45.5], path: [[9, 0, -45.5], [-9, 0, -45.5], [6, 0, -36]] },
    ];
  }

  isIndoor(p) {
    return p.x > HALL.minX && p.x < HALL.maxX && p.z > HALL.minZ && p.z < HALL.maxZ && p.y < HALL.height;
  }

  async build(onStep) {
    const mats = this.mats = await createMaterials(this.assets);
    RectAreaLightUniformsLib.init();
    await this._environment();
    onStep && onStep();
    this._ground();
    this._hall();
    this._killHouse();
    this._course();
    this._range();
    await this._props();
    this._finalizeStatic();
    onStep && onStep();
  }

  // ---------------------------------------------------------------- Umgebung & Licht
  async _environment() {
    const s = this.scene;
    const hdr = await this.assets.hdr('assets/hdri/kloppenheim_07_2k.hdr');
    this.hdr = hdr;
    s.background = hdr;
    s.backgroundIntensity = 0.42;
    s.environment = hdr;
    s.environmentIntensity = 0.55;
    s.fog = new THREE.FogExp2(0x0d0f14, 0.0105);

    // Mondlicht (kuehl, schwach) mit Schatten, folgt dem Spieler
    const moon = new THREE.DirectionalLight(0x9fb2d6, 0.55);
    moon.position.set(-30, 60, 20);
    moon.castShadow = this.game.settings.get('shadows') > 0;
    const ms = this.game.settings.get('shadows') > 1 ? 2048 : 1024;
    moon.shadow.mapSize.set(ms, ms);
    const sc = moon.shadow.camera;
    sc.left = -30; sc.right = 30; sc.top = 30; sc.bottom = -30; sc.near = 1; sc.far = 140;
    moon.shadow.bias = -0.0004;
    moon.shadow.normalBias = 0.03;
    s.add(moon, moon.target);
    this.moon = moon;
    s.add(new THREE.HemisphereLight(0x1d2430, 0x0b0a08, 0.25));
  }

  // ---------------------------------------------------------------- Bausteine
  box(mat, cx, cy, cz, w, h, d, { rotY = 0, collide = true, nav = true, surface = null, panel = false } = {}) {
    const g = boxGeometry(w, h, d, this.mats[mat].userData.tile || 2);
    const q = new THREE.Quaternion().setFromAxisAngle(UP, rotY);
    if (panel) return this._panel(mat, g, cx, cy, cz, w, h, d, q, { collide, nav, surface });
    g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(cx, cy, cz), q, ONE));
    if (!this.static.has(mat)) this.static.set(mat, []);
    this.static.get(mat).push(g);
    if (nav) this._navAdd(g);
    if (collide) this.physics.addStaticBox(new THREE.Vector3(cx, cy, cz), new THREE.Vector3(w / 2, h / 2, d / 2), q, { surface: surface || SURF[mat] });
    return g;
  }

  // Wand von (x1,z1) nach (x2,z2) mit Durchgaengen gaps = [[von, bis, hoehe]] (entlang der Wand, ab x1/z1)
  wall(mat, x1, z1, x2, z2, y0, h, t, gaps = [], opts = {}) {
    const dx = x2 - x1, dz = z2 - z1;
    const len = Math.hypot(dx, dz);
    const ux = dx / len, uz = dz / len;
    const rot = Math.atan2(-dz, dx);
    const seg = (a, b, yA, yB) => {
      if (b - a < 0.01 || yB - yA < 0.01) return;
      const m = (a + b) / 2;
      this.box(mat, x1 + ux * m, (yA + yB) / 2, z1 + uz * m, b - a, yB - yA, t, { rotY: rot, ...opts });
    };
    let cur = 0;
    for (const [a, b, gh] of [...gaps].sort((p, q) => p[0] - q[0])) {
      seg(cur, a, y0, y0 + h);
      if (gh < h) seg(a, b, y0 + gh, y0 + h);
      cur = b;
    }
    seg(cur, len, y0, y0 + h);
  }

  // Holzplatte als eigenes Objekt: eigene Alpha-Maske, in die Einschuesse echte Loecher stanzen (man sieht hindurch,
  // Licht faellt durch). Vorder- und Rueckseite teilen sich die Maske. (UE: Decal + Render Target als Opacity Mask.)
  _panel(mat, g, cx, cy, cz, w, h, d, q, { collide = true, nav = true, surface = null } = {}) {
    const pos = g.attributes.position;
    const uv1 = new Float32Array(pos.count * 2);
    for (let i = 0; i < pos.count; i++) { uv1[i * 2] = pos.getX(i) / w + 0.5; uv1[i * 2 + 1] = pos.getY(i) / h + 0.5; }
    g.setAttribute('uv1', new THREE.BufferAttribute(uv1, 2));
    const PPM = 160; // Pixel je Meter (ca. 6 mm)
    const cw = THREE.MathUtils.clamp(Math.round(w * PPM), 8, 2048), chh = THREE.MathUtils.clamp(Math.round(h * PPM), 8, 2048);
    const canvas = document.createElement('canvas');
    canvas.width = cw; canvas.height = chh;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cw, chh);
    const tex = new THREE.CanvasTexture(canvas);
    tex.channel = 1;
    tex.generateMipmaps = false;
    tex.minFilter = THREE.LinearFilter;
    const m = this.mats[mat].clone();
    m.alphaMap = tex;
    m.alphaTest = 0.5;
    m.side = THREE.FrontSide;
    const center = new THREE.Vector3(cx, cy, cz);
    if (this.isIndoor(center)) { m.envMap = this.hdr; m.envMapIntensity = 0.12; }
    const mesh = new THREE.Mesh(g, m);
    mesh.position.copy(center);
    mesh.quaternion.copy(q);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.name = 'panel_' + mat;
    this.scene.add(mesh);
    mesh.updateMatrixWorld(true);
    const panel = { mesh, canvas, ctx, tex, w, h, d, holes: 0 };
    this.panels = this.panels || [];
    this.panels.push(panel);
    if (nav) { const ng = g.clone(); ng.applyMatrix4(mesh.matrixWorld); this._navAdd(ng); ng.dispose(); }
    if (collide) {
      const c = this.physics.addStaticBox(center, new THREE.Vector3(w / 2, h / 2, d / 2), q, { surface: surface || SURF[mat] });
      this.physics.colliderInfo.set(c.handle, { surface: 'wood', kind: 'panel', panel, obj: mesh });
    }
    return g;
  }

  // Einschussloch in eine Holzplatte stanzen (Weltpunkt). r in Metern.
  panelHole(panel, point, r = 0.012, exit = false) {
    const lp = panel.mesh.worldToLocal(point.clone());
    const x = (lp.x / panel.w + 0.5) * panel.canvas.width;
    const y = (1 - (lp.y / panel.h + 0.5)) * panel.canvas.height;
    const ppm = panel.canvas.width / panel.w;
    const rp = Math.max(2, r * ppm);
    const c = panel.ctx;
    // rundes, ausgefranstes Loch (kein Schlitz): viele Zacken, leicht unregelmaessig
    c.fillStyle = '#000';
    c.beginPath();
    const n = 16;
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * Math.PI * 2;
      const rr = rp * (exit ? 0.75 + Math.random() * 0.55 : 0.85 + Math.random() * 0.3);
      c.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    }
    c.closePath();
    c.fill();
    panel.tex.needsUpdate = true;
    panel.holes++;
  }

  _navAdd(geo) {
    const p = geo.attributes.position;
    const base = this.navPos.length / 3;
    for (let i = 0; i < p.count; i++) this.navPos.push(p.getX(i), p.getY(i), p.getZ(i));
    if (geo.index) for (let i = 0; i < geo.index.count; i++) this.navIdx.push(base + geo.index.getX(i));
    else for (let i = 0; i < p.count; i++) this.navIdx.push(base + i);
  }
  _navAddObject(obj) {
    obj.updateWorldMatrix(true, true);
    obj.traverse((o) => {
      if (!o.isMesh) return;
      const g = o.geometry.clone();
      g.applyMatrix4(o.matrixWorld);
      this._navAdd(g);
      g.dispose();
    });
  }

  _finalizeStatic() {
    for (const [mat, geos] of this.static) {
      const merged = BufferGeometryUtils.mergeGeometries(geos.map((g) => { const c = g.toNonIndexed(); return c; }), false);
      const mesh = new THREE.Mesh(merged, this.mats[mat]);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.name = 'static_' + mat;
      mesh.matrixAutoUpdate = false;
      this.scene.add(mesh);
    }
    // Innenmaterialien bekommen kaum Himmelslicht (eine geschlossene Halle sieht den Nachthimmel nicht)
    for (const key of ['floor_in', 'wall', 'plywood']) {
      const m = this.mats[key];
      // eigenes envMap ueberschreibt scene.environment; geringe Staerke = dunkel innen
      // (draussen werden diese Materialien nur wenig genutzt)
      m.envMap = this.hdr;
      m.envMapIntensity = key === 'floor_in' ? 0.22 : 0.12;
    }
  }

  // ---------------------------------------------------------------- Boden
  _ground() {
    // Asphalt rundherum (nur sichtbar, Kollision ueber grossen Quader)
    const g = new THREE.PlaneGeometry(260, 260);
    g.rotateX(-Math.PI / 2);
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 260 / 5, uv.getY(i) * 260 / 5);
    const asphalt = new THREE.Mesh(g, this.mats.asphalt);
    asphalt.position.y = -0.03;
    asphalt.receiveShadow = true;
    this.scene.add(asphalt);
    this.physics.addStaticBox(new THREE.Vector3(0, -0.5, 0), new THREE.Vector3(130, 0.5, 130), null, { surface: 'concrete' });
    // Betonplatte des Uebungshofs (4K-Bodentextur)
    this.box('floor_in', 5, -0.06, -6, 110, 0.12, 100, { collide: false, nav: false });
    // Navigationsflaeche (unsichtbar, nur fuer die KI)
    const ng = new THREE.PlaneGeometry(120, 110, 1, 1);
    ng.rotateX(-Math.PI / 2);
    ng.translate(8, 0, -5);
    this._navAdd(ng);
  }

  // ---------------------------------------------------------------- Lagerhalle
  _hall() {
    const H = HALL;
    const t = 0.3;
    const base = 3.0; // Betonsockel, darueber Wellblech
    const ironH = H.height - base;
    // Suedwand mit Rolltor (halb offen) bei x -3..3
    const doorA = 20 - 3, doorB = 20 + 3;
    this.wall('wall', H.minX, H.maxZ, H.maxX, H.maxZ, 0, base, t, [[doorA, doorB, 2.6]]);
    this.wall('iron', H.minX, H.maxZ, H.maxX, H.maxZ, base, ironH, t, [[doorA, doorB, 4.4 - base]]);
    // Rolltor-Lamellen (halb hochgezogen)
    this.box('iron', 0, 3.5, H.maxZ + 0.05, 6.0, 1.8, 0.08);
    // Nordwand
    this.wall('wall', H.minX, H.minZ, H.maxX, H.minZ, 0, base, t);
    this.wall('iron', H.minX, H.minZ, H.maxX, H.minZ, base, ironH, t);
    // Westwand mit Seitentuer
    const wl = H.maxZ - H.minZ;
    this.wall('wall', H.minX, H.maxZ, H.minX, H.minZ, 0, base, t, [[6.0, 7.3, 2.2]]);
    this.wall('iron', H.minX, H.maxZ, H.minX, H.minZ, base, ironH, t);
    // Ostwand
    this.wall('wall', H.maxX, H.maxZ, H.maxX, H.minZ, 0, base, t);
    this.wall('iron', H.maxX, H.maxZ, H.maxX, H.minZ, base, ironH, t);
    // Dach (dunkel, mit Traegern)
    this.box('iron', 0, H.height + 0.12, (H.minZ + H.maxZ) / 2, 40.6, 0.24, wl + 0.6, { nav: false });
    for (let z = H.minZ + 3; z < H.maxZ; z += 5) this.box('rust', 0, H.height - 0.35, z, 39.4, 0.5, 0.25, { nav: false, collide: false });
    // Stuetzen
    for (const x of [-10, 10]) for (const z of [-27, -45]) this.box('rust', x, H.height / 2, z, 0.35, H.height, 0.35);
    // Leuchtstoffroehren (zwei Leuchten, eine flackert) + Brummen
    this._tube(-6, -34, false);
    this._tube(7, -44, true);
    // Haengende Gluehbirnen kommen bei den Requisiten
  }

  _tube(x, z, flicker) {
    const y = 4.2;
    // Fassung (wird spaeter durch das Leuchten-Modell ersetzt, falls geladen)
    const tubeMat = this.mats.tube.clone();
    this.tubes = this.tubes || [];
    this.tubes.push({ x, y, z, mat: tubeMat });
    // Ketten
    for (const o of [-0.4, 0.4]) this.box('black', x + o, (y + 8) / 2, z, 0.02, 8 - y, 0.02, { collide: false, nav: false });
    const light = null;
    const pl = new THREE.PointLight(0xdfe8ff, 7, 7.5, 2);
    pl.position.set(x, y - 0.3, z);
    this.scene.add(pl);
    if (flicker) this.flicker.push({ light, pl, mat: tubeMat, base: 9.0, basePl: 7, t: 0, state: 1 });
    this.hums.push(new THREE.Vector3(x, y, z));
  }

  // ---------------------------------------------------------------- Uebungsraeume in der Halle
  _killHouse() {
    const h = 2.45, t = 0.1;
    // vordere Wand mit Durchgang in der Mitte
    const P = { panel: true };
    this.wall('plywood', -12, -30, 12, -30, 0, h, t, [[10, 14, 2.1]], P);
    // Seitenwaende mit Tueren
    this.wall('plywood', -12, -30, -12, -42, 0, h, t, [[4.0, 5.2, 2.1]], P);
    this.wall('plywood', 12, -30, 12, -42, 0, h, t, [[6.5, 7.7, 2.1]], P);
    // hintere Wand mit Durchgang
    this.wall('plywood', -12, -42, 12, -42, 0, h, t, [[15.5, 17.0, 2.1]], P);
    // Mittelwand mit Tuer
    this.wall('plywood', 0, -30, 0, -42, 0, h, t, [[7.0, 8.2, 2.1]], P);
    // Querwand im Westraum (L-Gang)
    this.wall('plywood', -12, -36, -5, -36, 0, h, t, [], P);
    // Tuerrahmen-Oberkanten aus Holz sind ueber die Luecken schon da (gh < h)
  }

  // ---------------------------------------------------------------- Hindernisparcours im Hof
  _course() {
    // 1: niedrige Wand (Ueberspringen)
    this.box('plywood', 0, 0.475, 27, 4.0, 0.95, 0.12, { panel: true });
    this._posts(0, 27, 4.0, 0.95);
    // 2: hohe Wand (Hochziehen/Ueberklettern)
    this.box('plywood', 0, 0.625, 21, 4.0, 1.25, 0.12, { panel: true });
    this._posts(0, 21, 4.0, 1.25);
    // 3: Kriechstrecke: Rohre auf 0.62 m Hoehe, Laenge 4 m
    for (const x of [-2.6, 2.6]) for (const z of [15, 11]) this.box('rust', x, 0.4, z, 0.1, 0.8, 0.1);
    for (let z = 15; z >= 11; z -= 0.8) this.box('pipe', 0, 0.64, z, 5.2, 0.05, 0.05, { surface: 'metal' });
    for (const x of [-2.6, 2.6]) this.box('pipe', x, 0.64, 13, 0.05, 0.05, 4.1);
    // 4: Rutsch-/Duckstange in einem engen Gang
    this.box('plywood', -1.65, 1.2, 6, 0.1, 2.4, 4.0, { panel: true });
    this.box('plywood', 1.65, 1.2, 6, 0.1, 2.4, 4.0, { panel: true });
    this.box('pipe', 0, 1.18, 6, 3.2, 0.08, 0.08);
    // 6: Containerkletterei: Kisten als Stufen (Container kommt bei den Modellen)
    // 7: Sandsackmauer + Betonsperren (Modelle)
    // Schilder
    // START als Banner ueber dem Weg (vorher stand es direkt vor dem Startpunkt im Weg - auch fuer Granatenwuerfe)
    this._sign('START', 0, 3.15, 33.6, 0, 1.6);
    for (const x of [-0.9, 0.9]) this.box('rust', x, 1.6, 33.6, 0.06, 3.2, 0.06);
    this._sign('1', -2.6, 1.3, 27.3, 0, 0.5);
    this._sign('2', -2.6, 1.6, 21.3, 0, 0.5);
    this._sign('3  KRIECHEN', -4.2, 1.2, 15.4, 0, 1.6);
    this._sign('4  DUCKEN', -2.4, 2.75, 8.2, 0, 1.3);
    this._sign('5  ROHR', -2.8, 2.0, 1.6, 0, 1.2);
    this._sign('6  CONTAINER', -4.2, 1.4, -6.4, 0, 1.8);
    this._sign('ZIEL', 0, 5.0, -21.8, 0, 1.4);
    this._sign('SCHIESSSTAND  >', 7.5, 1.6, 22, -Math.PI / 2, 2.4);
  }

  _posts(x, z, w, h) {
    for (const s of [-1, 1]) this.box('plywood', x + s * (w / 2 + 0.05), h / 2 + 0.05, z, 0.1, h + 0.1, 0.2);
  }

  _sign(text, x, y, z, rotY, w) {
    const c = document.createElement('canvas');
    const ratio = 0.32;
    c.width = 512; c.height = Math.round(512 * ratio);
    const g = c.getContext('2d');
    g.fillStyle = '#c9c2b0'; g.fillRect(0, 0, c.width, c.height);
    // Schmutz
    for (let i = 0; i < 400; i++) {
      g.fillStyle = `rgba(40,35,28,${Math.random() * 0.08})`;
      g.fillRect(Math.random() * c.width, Math.random() * c.height, Math.random() * 30, Math.random() * 6);
    }
    g.fillStyle = '#1a1714';
    g.font = `bold ${Math.round(c.height * 0.62)}px "Arial Black", Impact, sans-serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(text, c.width / 2, c.height / 2 + 4);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, w * ratio), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9 }));
    m.position.set(x, y, z);
    m.rotation.y = rotY;
    m.castShadow = true;
    this.scene.add(m);
    const back = new THREE.Mesh(new THREE.PlaneGeometry(w, w * ratio), this.mats.black);
    back.position.copy(m.position);
    back.rotation.y = rotY + Math.PI;
    this.scene.add(back);
  }

  // ---------------------------------------------------------------- Schiessstand mit Stahlzielen
  _range() {
    // Feuerlinie (Tresen)
    this.box('plywood', 9, 0.55, 22, 0.6, 1.1, 10);
    for (const [dx, z] of [[10, 17], [25, 22], [50, 27], [25, 15], [50, 18], [10, 26]]) {
      this._steelTarget(9 + dx, z);
    }
    // Erdwall hinter den Zielen
    this.box('ground', 64, 1.5, 22, 4, 3, 26);
    // Holzwaende vor zwei Zielen: man muss durch das Holz schiessen (Durchschuss + Loecher)
    for (const z of [17, 26]) {
      this.box('plywood', 16, 1.0, z, 1.8, 2.0, 0.035, { rotY: Math.PI / 2, panel: true });
      for (const s of [-1, 1]) this.box('rust', 16, 1.05, z + s * 0.93, 0.06, 2.1, 0.06);
    }
    // Bretterzaeune als Deckung im Hof (Kugeln gehen durch!)
    this._plankFence(-20, 13, 0.15, 4.2);
    this._plankFence(-27, -2, Math.PI / 2 - 0.1, 3.6);
    this._plankFence(8.5, -3, Math.PI / 2, 3.2);
  }

  _plankFence(x, z, rotY, len) {
    const c = Math.cos(rotY), s = Math.sin(rotY);
    // Pfosten
    for (const t of [-len / 2, 0, len / 2]) this.box('rust', x + c * t, 0.65, z - s * t, 0.08, 1.3, 0.08, { rotY });
    // Bretter mit Luecken
    for (let i = 0; i < 6; i++) {
      const y = 0.18 + i * 0.2;
      this.box('plywood', x, y, z, len + 0.1, 0.16, 0.028, { rotY, panel: true, nav: i < 2 });
    }
  }

  _steelTarget(x, z) {
    // Pfosten + Querbalken
    this.box('rust', x, 0.75, z - 0.35, 0.06, 1.5, 0.06);
    this.box('rust', x, 0.75, z + 0.35, 0.06, 1.5, 0.06);
    this.box('rust', x, 1.5, z, 0.06, 0.06, 0.8, { surface: 'metal' });
    const pivot = new THREE.Group();
    pivot.position.set(x, 1.47, z);
    const plateMat = new THREE.MeshStandardMaterial({ color: 0xd9d6cc, metalness: 0.2, roughness: 0.75 });
    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.6, 0.45), plateMat);
    plate.position.y = -0.36;
    plate.castShadow = plate.receiveShadow = true;
    pivot.add(plate);
    this.scene.add(pivot);
    const R = this.physics.R;
    const body = this.physics.world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(x, 1.11, z));
    const col = this.physics.world.createCollider(R.ColliderDesc.cuboid(0.012, 0.3, 0.225).setCollisionGroups(groups(G.WORLD, 0xffff)), body);
    const target = { pivot, plate, body, col, angle: 0, vel: 0, x, z };
    this.physics.colliderInfo.set(col.handle, { surface: 'metal', kind: 'target', target });
    this.targets.push(target);
  }

  hitTarget(target, dir, force) {
    // Treffer schiebt die Platte nach hinten (Pendel)
    target.vel += Math.sign(dir.x || 1) * force;
  }

  // ---------------------------------------------------------------- Modelle
  async _props() {
    const A = this.assets;
    const load = (n) => A.gltf(`assets/models/${n}.glb`);
    const [container, jersey, pipe, sandbags, pallet, barrel1, barrel3, crate, cardboard, trash, tyre, utility, sign, shelves, aircon,
      flood, generator, hangLamp, fluoro, milCrateOld, milCrate, jerrycan, cement, plasticCrate, powerBox, camera, fence] = await Promise.all([
      load('container'), load('jersey_barrier'), load('concrete_pipe'), load('sandbags'), load('pallet_box'),
      load('ph_barrel_01'), load('ph_barrel_03'), load('ph_wooden_crate_01'), load('ph_cardboard_box_01'),
      load('ph_metal_trash_can'), load('ph_old_tyre'),
      load('ph_utility_box_02'), load('ph_wetfloorsign_01'), load('ph_steel_frame_shelves_01'), load('ph_exterior_aircon_unit'),
      load('ph_flood_lights'), load('ph_portable_generator'), load('ph_hanging_industrial_lamp'), load('ph_mounted_fluorescent_lights'),
      load('ph_old_military_crate'), load('ph_wooden_military_crate'), load('ph_metal_jerrycan'), load('ph_cement_bag'),
      load('ph_plastic_crate_01'), load('ph_power_box_01'), load('ph_security_camera_01'), load('ph_modular_chainlink_fence'),
    ]);
    this.kit = { hangLamp, fluoro };
    for (const t of this.tubes || []) {
      const part = this.subScene(fluoro, (n) => n === 'mounted_fluorescent_lights_a');
      const r = this.place(part, { pos: [t.x, 0, t.z], rotY: 0, collider: 'none' });
      r.position.y = t.y;
      r.traverse((o) => {
        if (!o.isMesh) return;
        o.castShadow = false;
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        o.material = mats.map((m) => (m.name || '').includes('glass') ? t.mat : m);
        if (o.material.length === 1) o.material = o.material[0];
      });
    }

    // --- Container: Hindernis 6 + Deckung im Westhof
    this.place(container, { pos: [0, 0, -10], rotY: Math.PI / 2, fit: { axis: 'y', size: 2.59 }, collider: 'box', surface: 'metal' });
    this.place(container, { pos: [-22, 0, 4], rotY: 0.08, fit: { axis: 'y', size: 2.59 }, collider: 'box', surface: 'metal' });
    this.place(container, { pos: [-30, 0, -9], rotY: Math.PI / 2 + 0.05, fit: { axis: 'y', size: 2.59 }, collider: 'box', surface: 'metal' });
    this.place(container, { pos: [-30, 2.6, -9.3], rotY: Math.PI / 2 - 0.04, fit: { axis: 'y', size: 2.59 }, collider: 'box', surface: 'metal' });
    // Kistenstufen zum Container (statisch)
    this.place(crate, { pos: [0.3, 0, -6.6], rotY: 0.1, fit: { axis: 'y', size: 0.9 }, collider: 'box', surface: 'crate' });
    this.place(crate, { pos: [-1.2, 0, -7.6], rotY: -0.05, fit: { axis: 'y', size: 0.9 }, collider: 'box', surface: 'wood' });
    this.place(crate, { pos: [-1.2, 0.9, -7.6], rotY: 0.2, fit: { axis: 'y', size: 0.9 }, collider: 'box', surface: 'wood' });
    // --- 5: Betonrohr zum Durchducken (Achse entlang Z)
    this.place(pipe, { pos: [0, 0, -1.6], rotY: 0, fit: { axis: 'diameter', size: 1.6 }, collider: 'trimesh', surface: 'concrete', pipe: true });
    // --- 7: Sandsaecke + Betonsperren vor der Halle
    this.place(sandbags, { pos: [0, 0, -16], rotY: 0, fit: { axis: 'y', size: 0.85 }, collider: 'box', surface: 'dirt' });
    for (const [x, z, r] of [[-3.5, -18.5, 0.25], [3.6, -18.8, -0.3], [-7, -14, 1.3], [7, -13, 1.6], [12, 3, 0.1], [-9, 24, 0.4]]) {
      this.place(jersey, { pos: [x, 0, z], rotY: r, fit: { axis: 'y', size: 0.81 }, collider: 'hull', surface: 'concrete' });
    }
    // --- mobile Flutlichter auf Stativen (LED, kaltweiss) wie bei einer naechtlichen Uebung, mit Generator
    // Jede Lichtquelle kostet in jedem Bildpunkt Rechenzeit -> wenige, gut gesetzte Flutlichter
    const towers = [
      ['a', -9.5, 31.5, 0, 22, true], ['b', 7.0, 27.5, 26, 21, true], ['c', -10, -7, 0, -14, true], ['b', -26, 9, -24, -2, true],
    ];
    for (const [v, x, z, ax, az, sh] of towers) this._floodStand(flood, v, x, z, ax, az, sh);
    this.place(generator, { pos: [-11.2, 0, 33.2], rotY: 0.4, fit: { axis: 'maxXZ', size: 0.62 }, collider: 'box', surface: 'metal' });
    this.place(generator, { pos: [-11.8, 0, -8.6], rotY: -0.9, fit: { axis: 'maxXZ', size: 0.62 }, collider: 'box', surface: 'metal' });
    // --- Holzkisten (Kugeln gehen durch), Kanister, Saecke, Kisten
    const sub = (g, re) => this.subScene(g, (n) => re.test(n));
    const oldA = sub(milCrateOld, /_a$/), oldB = sub(milCrateOld, /_b$/);
    for (const [g, x, z, r] of [[oldA, -19.5, 12, 0.3], [oldB, -20.6, 12.4, -0.2], [oldA, 4.2, -14.5, 1.3], [oldB, -14.2, -29, 0.1], [oldA, 9.5, -40.5, 2.1]]) {
      this.place(g, { pos: [x, 0, z], rotY: r, fit: { axis: 'maxXZ', size: 0.85 }, collider: 'box', surface: 'crate' });
    }
    for (const [x, y, z, r] of [[-19.9, 0, 11.2, 0.1], [6.5, 0, -15, 0.4], [-8.5, 0, -46.8, 1.2], [-8.4, 0.45, -46.7, 1.0]]) {
      this.place(milCrate, { pos: [x, y, z], rotY: r, fit: { axis: 'maxXZ', size: 1.1 }, collider: 'box', surface: 'crate' });
    }
    for (const [x, z, r] of [[-12, 32.6, 0.5], [-12.4, 32.1, 1.9], [-11.6, -9.4, 0.2], [13.6, -26.5, 0.8], [-17.2, 9.6, 2.4]]) {
      this.place(jerrycan, { pos: [x, 0, z], rotY: r, fit: { axis: 'y', size: 0.47 }, dynamic: { shape: 'box', mass: 14, surface: 'metal' } });
    }
    for (const [x, y, z, r] of [[-3.2, 0, -16.6, 0.1], [-2.6, 0, -16.7, -0.1], [-2.9, 0.16, -16.6, 0.05], [17.5, 0, -46, 0.3], [17.4, 0.16, -46.1, 0.6]]) {
      this.place(cement, { pos: [x, y, z], rotY: r, fit: { axis: 'maxXZ', size: 0.62 }, collider: 'box', surface: 'dirt' });
    }
    for (const [x, y, z, r] of [[15.6, 0, -40, 0.2], [15.7, 0.3, -40.1, -0.1], [16.4, 0, -39.6, 0.9], [-6.2, 0, 26.5, 0.3]]) {
      this.place(plasticCrate, { pos: [x, y, z], rotY: r, fit: { axis: 'maxXZ', size: 0.5 }, dynamic: { shape: 'box', mass: 1.5, surface: 'cardboard' } });
    }
    // Stromkasten und Ueberwachungskameras an der Halle
    this.place(powerBox, { pos: [6, 1.0, -21.82], rotY: 0, fit: { axis: 'y', size: 0.9 }, collider: 'none' });
    for (const [x, z, r] of [[-19.6, -22.2, -0.7], [19.6, -22.2, 0.7], [-19.6, -49.6, -2.4]]) {
      const cam = this.place(camera, { pos: [x, 4.6, z], rotY: r, fit: { axis: 'maxXZ', size: 0.42 }, collider: 'none' });
      cam.rotation.x = 0.0;
    }
    // Maschendrahtzaun rund um den Hof (Instanzen: wenige Zeichenaufrufe)
    this._perimeterFence(fence);
    // --- bewegliche Requisiten (Physik!)
    const dyn = [
      [barrel1, [-17, 0, 10], 'cyl', 22], [barrel1, [-17.8, 0, 10.6], 'cyl', 22], [barrel3, [-16.9, 0, 11.4], 'cyl', 22],
      [barrel1, [5.5, 0, -12], 'cyl', 22], [barrel3, [6.3, 0, -12.6], 'cyl', 22],
      [barrel1, [-15, 0, -40], 'cyl', 22], [barrel3, [-15.6, 0, -40.8], 'cyl', 22], [barrel1, [14.5, 0, -26], 'cyl', 22],
      [crate, [-18, 0, -4], 'box', 18], [crate, [-18.2, 0.9, -4.1], 'box', 18], [crate, [16, 0, -33], 'box', 18], [crate, [16, 0, -34.2], 'box', 18],
      [cardboard, [-5, 0, -44], 'box', 2.5], [cardboard, [-5.6, 0, -44.2], 'box', 2.5], [cardboard, [-5.3, 0.45, -44.1], 'box', 2.5],
      [cardboard, [6, 0, -33], 'box', 2.5], [cardboard, [-9, 0, -38], 'box', 2.5],
      [pallet, [10, 0, -47], 'box', 35], [pallet, [-16, 0, -27], 'box', 35], [pallet, [3, 0, 30], 'box', 35],
      [trash, [-8, 0, 29], 'cyl', 7], [trash, [17, 0, -24], 'cyl', 7],
      [tyre, [-4, 0, 18], 'tyre', 9], [tyre, [-4.7, 0, 18.4], 'tyre', 9], [tyre, [5, 0, 13], 'tyre', 9],
      [sign, [2, 0, -27], 'box', 1.2],
    ];
    for (const [g, pos, shape, mass] of dyn) {
      const fit = g === crate ? { axis: 'y', size: 0.9 } : g === pallet ? { axis: 'y', size: 1.05 } : g === cardboard ? { axis: 'y', size: 0.45 } : null;
      this.place(g, { pos, rotY: Math.random() * Math.PI, fit, dynamic: { shape, mass, surface: g === cardboard ? 'cardboard' : (g === crate || g === pallet) ? 'crate' : undefined } });
    }
    // --- feste Einrichtung
    for (const z of [-28, -33, -38]) this.place(shelves, { pos: [18.8, 0, z], rotY: Math.PI / 2, fit: { axis: 'y', size: 2.2 }, collider: 'box', surface: 'metal' });
    for (const z of [-44, -47]) this.place(shelves, { pos: [-18.8, 0, z], rotY: -Math.PI / 2, fit: { axis: 'y', size: 2.2 }, collider: 'box', surface: 'metal' });
    this.place(utility, { pos: [-20.35, 0, -25], rotY: -Math.PI / 2, fit: { axis: 'y', size: 1.6 }, collider: 'box', surface: 'metal' });
    this.place(aircon, { pos: [20.6, 0, -30], rotY: -Math.PI / 2, fit: { axis: 'y', size: 0.9 }, collider: 'box', surface: 'metal' });
    this.place(aircon, { pos: [20.6, 0, -34], rotY: -Math.PI / 2, fit: { axis: 'y', size: 0.9 }, collider: 'box', surface: 'metal' });
    // --- Gluehbirnen in den Raeumen (warm, schwach)
    for (const [x, z, fl, on] of [[-6, -39, false, true], [6, -36, true, true], [3, -46, false, false], [-14, -27, false, false]]) this._bulb(hangLamp, x, z, fl, on);
  }

  _streetLamp(lampG, x, z, rotY, shadow) {
    const lamp = this.place(lampG, { pos: [x, 0, z], rotY, collider: 'none' });
    // Mast-Kollision
    this.physics.addStaticBox(new THREE.Vector3(x, 3, z), new THREE.Vector3(0.12, 3, 0.12), null, { surface: 'metal' });
    // Laterne mit Gluehbirne: Birne leuchtet, Glas schimmert, die Laterne selbst wirft keinen Schatten (Licht sitzt innen)
    let bulb = null;
    lamp.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = false;
      const n = (o.material.name || '').toLowerCase();
      if (n.includes('bulb')) {
        o.material = o.material.clone();
        o.material.emissive = new THREE.Color(0xffb36b);
        o.material.emissiveIntensity = 4.0;
        bulb = o;
      } else if (n.includes('glass')) {
        o.material = o.material.clone();
        o.material.emissive = new THREE.Color(0xff9d55);
        o.material.emissiveIntensity = 0.35;
      }
    });
    const head = new THREE.Vector3();
    if (bulb) new THREE.Box3().setFromObject(bulb).getCenter(head);
    else { const bb = new THREE.Box3().setFromObject(lamp); head.set(x, bb.max.y - 0.35, z); }
    // warmes Licht nach unten (Laterne strahlt breit), weich auslaufend
    const spot = new THREE.SpotLight(0xffb066, 950, 26, 1.3, 0.9, 2);
    spot.position.copy(head);
    spot.target.position.set(head.x, 0, head.z);
    spot.castShadow = shadow && this.game.settings.get('shadows') > 0;
    if (spot.castShadow) {
      spot.shadow.mapSize.set(1024, 1024);
      spot.shadow.bias = -0.0005;
      spot.shadow.normalBias = 0.03;
      spot.shadow.camera.near = 0.3;
      // Schatten nur ab und zu neu berechnen (Welt steht still) -> spart viel Leistung
      spot.shadow.autoUpdate = false;
      spot.shadow.needsUpdate = true;
      this.lampShadows = this.lampShadows || [];
      this.lampShadows.push(spot);
    }
    this.scene.add(spot, spot.target);
    // weicher Lichthof im Dunst um die Laterne
    if (!this.haloTex) {
      const c = document.createElement('canvas'); c.width = c.height = 128;
      const g = c.getContext('2d');
      const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
      r.addColorStop(0, 'rgba(255,255,255,0.9)'); r.addColorStop(0.15, 'rgba(255,255,255,0.35)'); r.addColorStop(0.5, 'rgba(255,255,255,0.08)'); r.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = r; g.fillRect(0, 0, 128, 128);
      this.haloTex = new THREE.CanvasTexture(c);
      this.haloTex.colorSpace = THREE.SRGBColorSpace;
    }
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.haloTex, color: 0xffb070, transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending }));
    halo.position.copy(head);
    halo.scale.setScalar(1.9);
    this.scene.add(halo);
  }

  _bulb(lampG, x, z, flick, on = true) {
    // Industrie-Haengelampe: Schirm auf 3,6 m, Kabel bis zur Decke, warmes Licht nach unten
    const y = 3.6;
    const b = this.place(lampG, { pos: [x, 0, z], collider: 'none', fit: { axis: 'y', size: 1.36 } });
    b.position.y = y - 0.02;
    b.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = false;
      const n = (o.material.name || '').toLowerCase();
      if (n.includes('glass') && on) { o.material = o.material.clone(); o.material.emissive = new THREE.Color(0xffc488); o.material.emissiveIntensity = 3.2; }
    });
    if (!on) return;
    this.box('black', x, (y + 1.36 + 8) / 2, z, 0.012, Math.max(0.05, 8 - y - 1.36), 0.012, { collide: false, nav: false });
    const pl = new THREE.SpotLight(0xffbf80, 240, 7, 0.95, 0.8, 2);
    pl.position.set(x, y - 0.05, z);
    pl.target.position.set(x, 0, z);
    this.scene.add(pl, pl.target);
    if (flick) this.flicker.push({ pl, basePl: 240, t: 0, state: 1, bulb: b });
  }

  // Teilmodell aus einem Baukasten-GLB: nur Meshes, deren Name passt, in eigener Gruppe (Weltlage uebernommen)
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

  // Flutlicht-Stativ (Variante a/b/c), Leuchten zeigen auf (ax, az)
  _floodStand(floodG, v, x, z, ax, az, shadow) {
    const part = this.subScene(floodG, (n) => n.startsWith(`flood_lights_standing_double_${v}`));
    const root = this.place(part, { pos: [x, 0, z], rotY: 0, collider: 'none' });
    // Ausrichtung: Gruppe so drehen, dass die Leuchten (Glas vorn) zum Ziel zeigen
    root.updateMatrixWorld(true);
    let glassC = new THREE.Vector3(), bodyC = new THREE.Vector3(), ng = 0, nb = 0;
    root.traverse((o) => {
      if (!o.isMesh || !/light_0/.test(o.name)) return;
      const bb = new THREE.Box3().setFromObject(o);
      const c = bb.getCenter(new THREE.Vector3());
      if ((o.material.name || '').includes('glass')) { glassC.add(c); ng++; } else { bodyC.add(c); nb++; }
    });
    // Leuchtenmaterial: Glas leuchtet kaltweiss
    root.traverse((o) => {
      if (!o.isMesh) return;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      o.material = mats.map((m) => {
        if (!(m.name || '').includes('glass')) return m;
        const c = m.clone(); c.emissive = new THREE.Color(0xe9f1ff); c.emissiveIntensity = 1.1; return c;
      });
      if (o.material.length === 1) o.material = o.material[0];
    });
    let face = new THREE.Vector3(0, 0, 1);
    if (ng && nb) { face = glassC.divideScalar(ng).sub(bodyC.divideScalar(nb)); face.y = 0; if (face.lengthSq() < 1e-6) face.set(0, 0, 1); face.normalize(); }
    const want = new THREE.Vector3(ax - x, 0, az - z).normalize();
    root.rotation.y = Math.atan2(want.x, want.z) - Math.atan2(face.x, face.z);
    root.updateMatrixWorld(true);
    // Kollision fuer das Stativ
    this.physics.addStaticBox(new THREE.Vector3(x, 0.8, z), new THREE.Vector3(0.25, 0.8, 0.25), null, { surface: 'metal' });
    // Licht: von der Leuchtenleiste schraeg zum Ziel
    const bb = new THREE.Box3().setFromObject(root);
    const head = new THREE.Vector3(x, bb.max.y - 0.12, z).addScaledVector(want, 0.15);
    const spot = new THREE.SpotLight(0xe6eeff, 620, 28, 0.6, 0.6, 2);
    spot.position.copy(head);
    spot.target.position.set(ax, 0, az);
    spot.castShadow = shadow && this.game.settings.get('shadows') > 0;
    if (spot.castShadow) {
      spot.shadow.mapSize.set(1024, 1024);
      spot.shadow.bias = -0.0004;
      spot.shadow.normalBias = 0.03;
      spot.shadow.camera.near = 0.4;
      spot.shadow.autoUpdate = false;
      spot.shadow.needsUpdate = true;
      this.lampShadows = this.lampShadows || [];
      this.lampShadows.push(spot);
    }
    this.scene.add(spot, spot.target);
    // Lichthof der LED-Leisten
    if (!this.haloTex) {
      const c = document.createElement('canvas'); c.width = c.height = 128;
      const g = c.getContext('2d');
      const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
      r.addColorStop(0, 'rgba(255,255,255,0.9)'); r.addColorStop(0.15, 'rgba(255,255,255,0.35)'); r.addColorStop(0.5, 'rgba(255,255,255,0.08)'); r.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = r; g.fillRect(0, 0, 128, 128);
      this.haloTex = new THREE.CanvasTexture(c);
      this.haloTex.colorSpace = THREE.SRGBColorSpace;
    }
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.haloTex, color: 0xdfe9ff, transparent: true, opacity: 0.05, depthWrite: false, blending: THREE.AdditiveBlending }));
    halo.position.copy(head).addScaledVector(want, 0.12);
    halo.scale.setScalar(1.5);
    this.scene.add(halo);
  }

  // Zaun um den Hof: Felder + Pfosten als Instanzen, dazu unsichtbare Kollisionswand
  _perimeterFence(fenceG) {
    fenceG.scene.updateMatrixWorld(true);
    let panel = null, post = null;
    fenceG.scene.traverse((o) => {
      if (!o.isMesh) return;
      if (o.name === 'modular_chainlink_fence_double') panel = o;
      if (o.name === 'modular_chainlink_fence_post') post = o;
    });
    if (!panel || !post) return;
    const lines = [[-44, 46, 70, 46], [70, 46, 70, -56], [70, -56, -44, -56], [-44, -56, -44, 46]];
    const mats = [];
    for (const [x1, z1, x2, z2] of lines) {
      const len = Math.hypot(x2 - x1, z2 - z1), n = Math.floor(len / 2);
      const ux = (x2 - x1) / len, uz = (z2 - z1) / len, rot = Math.atan2(-uz, ux);
      for (let i = 0; i < n; i++) mats.push({ x: x1 + ux * (i * 2 + 2), z: z1 + uz * (i * 2 + 2), rot });
      const cx = (x1 + x2) / 2, cz = (z1 + z2) / 2;
      this.physics.addStaticBox(new THREE.Vector3(cx, 1.3, cz), new THREE.Vector3(len / 2, 1.3, 0.05), new THREE.Quaternion().setFromAxisAngle(UP, rot), { surface: 'metal' });
    }
    const mk = (src, count) => {
      const geo = src.geometry.clone();
      // Lage des Teils im Baukasten herausrechnen (Felder liegen links vom Ursprung)
      const m = new THREE.InstancedMesh(geo, src.material, count);
      m.castShadow = true; m.receiveShadow = true;
      m.frustumCulled = false;
      this.scene.add(m);
      return m;
    };
    const pm = mk(panel, mats.length), qm = mk(post, mats.length);
    const M = new THREE.Matrix4(), q = new THREE.Quaternion();
    mats.forEach((t, i) => {
      q.setFromAxisAngle(UP, t.rot);
      M.compose(new THREE.Vector3(t.x, 0, t.z), q, ONE);
      pm.setMatrixAt(i, M);
      qm.setMatrixAt(i, M);
    });
    pm.instanceMatrix.needsUpdate = qm.instanceMatrix.needsUpdate = true;
  }

  /**
   * Modell platzieren.
   * fit: { axis: 'y'|'maxXZ', size } skaliert auf echte Groesse
   * collider: 'box' | 'hull' | 'trimesh' | 'none'; dynamic: { shape: 'box'|'cyl'|'tyre', mass }
   */
  place(gltf, { pos, rotY = 0, fit = null, collider = 'box', surface = 'concrete', dynamic = null, pipe = false }) {
    const obj = gltf.scene.clone(true);
    // Material teilen ist ok (gleiche Texturen)
    let bb = new THREE.Box3().setFromObject(obj);
    const size = bb.getSize(new THREE.Vector3());
    let s = 1;
    if (fit) {
      const dims = [size.x, size.y, size.z].sort((a, b) => a - b);
      const cur = fit.axis === 'y' ? size.y : fit.axis === 'diameter' ? dims[1] : Math.max(size.x, size.z);
      if (cur > 1e-4) s = fit.size / cur;
    }
    // Modell so ausrichten, dass der Boden auf y = 0 steht und es um die Mitte zentriert ist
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
    if (pipe) {
      // Rohr liegt: laengste Achse soll entlang Z zeigen und das Rohr auf dem Boden liegen
      const sz = bb.getSize(new THREE.Vector3());
      if (sz.y > sz.x && sz.y > sz.z) {
        inner.rotation.x = Math.PI / 2;
        inner.updateMatrixWorld(true);
        const b2 = new THREE.Box3().setFromObject(inner);
        inner.position.y = -b2.min.y;
      } else if (sz.x > sz.z) {
        inner.rotation.y = Math.PI / 2;
      }
    }
    root.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    this.scene.add(root);
    root.updateMatrixWorld(true);
    const indoor = this.isIndoor(new THREE.Vector3(pos[0], pos[1] + 0.5, pos[2]));
    if (indoor) this._indoorMaterials(root);

    const wb = new THREE.Box3().setFromObject(root);
    if (dynamic) {
      // Lage relativ zum Ursprung im eigenen Raum
      const local = new THREE.Box3().setFromObject(inner); // inner relativ zu root? -> root-Rotation herausrechnen
      root.updateMatrixWorld(true);
      const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
      const lb = new THREE.Box3();
      inner.traverse((o) => {
        if (!o.isMesh) return;
        o.geometry.computeBoundingBox();
        const b = o.geometry.boundingBox.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld));
        lb.union(b);
      });
      const ls = lb.getSize(new THREE.Vector3()), lc = lb.getCenter(new THREE.Vector3());
      const R = this.physics.R;
      let desc;
      if (dynamic.shape === 'cyl') desc = R.ColliderDesc.cylinder(ls.y / 2, Math.min(ls.x, ls.z) / 2);
      else if (dynamic.shape === 'tyre') {
        desc = R.ColliderDesc.cylinder(ls.y / 2, Math.min(ls.x, ls.z) / 2);
      } else desc = R.ColliderDesc.cuboid(ls.x / 2, ls.y / 2, ls.z / 2);
      const surf = dynamic.surface || (dynamic.shape === 'cyl' ? 'metal' : dynamic.shape === 'tyre' ? 'rubber' : 'wood');
      const { body } = this.physics.addDynamic(root, desc, { mass: dynamic.mass, offset: lc, surface: surf, friction: 0.8, restitution: 0.15, angDamp: 0.4 });
      this.dynamicProps.push({ root, body });
      return root;
    }
    if (collider === 'box') {
      const ctr = wb.getCenter(new THREE.Vector3());
      // Drehung beachten: lokales Volumen nehmen
      const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
      const lb = new THREE.Box3();
      inner.traverse((o) => {
        if (!o.isMesh) return;
        o.geometry.computeBoundingBox();
        lb.union(o.geometry.boundingBox.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld)));
      });
      const ls = lb.getSize(new THREE.Vector3()), lc = lb.getCenter(new THREE.Vector3());
      const wc = lc.clone().applyMatrix4(root.matrixWorld);
      this.physics.addStaticBox(wc, ls.multiplyScalar(0.5), root.quaternion, { surface });
      this._navAddBox(wc, ls, root.quaternion);
    } else if (collider === 'trimesh') {
      this.physics.addStaticTrimesh(root, { surface });
      this._navAddObject(root);
    } else if (collider === 'hull') {
      const pts = [];
      const v = new THREE.Vector3();
      root.traverse((o) => {
        if (!o.isMesh) return;
        const p = o.geometry.attributes.position;
        const step = Math.max(1, Math.floor(p.count / 600));
        for (let i = 0; i < p.count; i += step) { v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld); pts.push(v.x, v.y, v.z); }
      });
      const R = this.physics.R;
      const body = this.physics.world.createRigidBody(R.RigidBodyDesc.fixed());
      const desc = R.ColliderDesc.convexHull(new Float32Array(pts));
      if (desc) {
        const col = this.physics.world.createCollider(desc.setCollisionGroups(groups(G.WORLD, 0xffff)), body);
        this.physics.colliderInfo.set(col.handle, { surface, kind: 'world' });
      }
      this._navAddObject(root);
    }
    return root;
  }

  _navAddBox(center, size, quat) {
    const g = new THREE.BoxGeometry(size.x * 2 || 0.01, size.y * 2 || 0.01, size.z * 2 || 0.01);
    g.applyMatrix4(new THREE.Matrix4().compose(center, quat, ONE));
    this._navAdd(g);
    g.dispose();
  }

  _indoorMaterials(root) {
    root.traverse((o) => {
      if (!o.isMesh) return;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      const out = mats.map((m) => {
        const c = m.clone();
        c.envMap = this.hdr;
        c.envMapIntensity = 0.12;
        return c;
      });
      o.material = Array.isArray(o.material) ? out : out[0];
    });
  }

  // ---------------------------------------------------------------- pro Bild
  update(dt, time) {
    // flackernde Leuchten
    for (const f of this.flicker) {
      f.t -= dt;
      if (f.t <= 0) {
        // meist an, manchmal kurze Aussetzer in Serien
        if (f.state === 1) { f.state = Math.random() < 0.35 ? 0 : 1; f.t = f.state ? 0.4 + Math.random() * 2.5 : 0.03 + Math.random() * 0.12; }
        else { f.state = 1; f.t = Math.random() < 0.5 ? 0.04 + Math.random() * 0.1 : 0.6 + Math.random() * 3; }
        const on = f.state;
        if (f.light) f.light.intensity = on ? f.base : 0.02;
        if (f.pl) f.pl.intensity = on ? f.basePl : 0.05;
        if (f.mat) f.mat.emissiveIntensity = on ? 6 : 0.15;
        if (f.bulb) f.bulb.traverse((o) => { if (o.isMesh) o.material.emissiveIntensity = on ? 3 : 0.1; });
      }
    }
    // Stahlziele pendeln
    const R = this.physics.R;
    for (const t of this.targets) {
      const acc = -38 * Math.sin(t.angle) - 2.2 * t.vel;
      t.vel += acc * dt;
      t.angle += t.vel * dt;
      t.angle = Math.max(-1.3, Math.min(1.3, t.angle));
      t.pivot.rotation.z = t.angle;
      const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), t.angle);
      const off = new THREE.Vector3(0, -0.36, 0).applyQuaternion(q);
      t.body.setNextKinematicTranslation({ x: t.x + off.x, y: 1.47 + off.y, z: t.z + off.z });
      t.body.setNextKinematicRotation({ x: q.x, y: q.y, z: q.z, w: q.w });
    }
  }

  followShadow(p) {
    const m = this.moon;
    // Mondschatten nur jedes zweite Bild, Laternenschatten reihum alle paar Bilder (Leistung)
    this.shadowFrame = (this.shadowFrame || 0) + 1;
    if (m.castShadow) { m.shadow.autoUpdate = false; m.shadow.needsUpdate = this.shadowFrame % 2 === 0; }
    if (this.lampShadows && this.shadowFrame % 5 === 0) {
      const l = this.lampShadows[(this.shadowFrame / 5) % this.lampShadows.length | 0];
      if (l) l.shadow.needsUpdate = true;
    }
    // Schattenkamera am Raster einrasten, damit Schatten nicht flimmern
    const snap = 0.5;
    const x = Math.round(p.x / snap) * snap, z = Math.round(p.z / snap) * snap;
    m.position.set(x - 30, 60, z + 20);
    m.target.position.set(x, 0, z);
  }
}
