import * as THREE from 'three';

// Selbst gebaute Low-Poly-Koerper fuer die lebendige Welt (Taube, Ratte, Katze, Kuerbis, Melone, Flasche, Glas, Fernseher)
// plus der gemeinsame Shader fuer Tiere: Fluegelschlag, Beinschwung, Kopfnicken, Schwanzschwingen laufen im Vertex-Shader,
// ein Zeichenaufruf je Art (InstancedMesh). Keine echten Lichter: einfache Himmels-/Mond-/Lampen-Naeherung im Shader.

// ------------------------------------------------------------------ Mesher: sammelt Dreiecke mit Farbe und Animationsart
export class Mesher {
  constructor() { this.p = []; this.n = []; this.c = []; this.part = []; this.pv = []; this.side = []; }
  tri(a, b, c, col, part = 0, pivot = [0, 0, 0], side = 0, na = null, nb = null, nc = null) {
    let nx, ny, nz;
    if (!na) {
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
      nx = uy * vz - uz * vy; ny = uz * vx - ux * vz; nz = ux * vy - uy * vx;
      const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
      na = nb = nc = [nx, ny, nz];
    }
    for (const [v, n] of [[a, na], [b, nb], [c, nc]]) {
      this.p.push(v[0], v[1], v[2]); this.n.push(n[0], n[1], n[2]); this.c.push(col[0], col[1], col[2]);
      this.part.push(part); this.pv.push(pivot[0], pivot[1], pivot[2]); this.side.push(side);
    }
  }
  quad(a, b, c, d, col, part, pivot, side) { this.tri(a, b, c, col, part, pivot, side); this.tri(a, c, d, col, part, pivot, side); }
  // Ellipsoid mit weichen Normalen; colFn(y01) darf die Farbe je Ring aendern
  ellipsoid(cx, cy, cz, rx, ry, rz, col, part = 0, pivot = [0, 0, 0], side = 0, seg = 8, rings = 5, colFn = null) {
    const P = (i, j) => {
      const th = (j / rings) * Math.PI, ph = (i / seg) * Math.PI * 2;
      const x = Math.sin(th) * Math.cos(ph), y = Math.cos(th), z = Math.sin(th) * Math.sin(ph);
      return { v: [cx + x * rx, cy + y * ry, cz + z * rz], n: [x / rx, y / ry, z / rz] };
    };
    const nm = (n) => { const l = Math.hypot(n[0], n[1], n[2]) || 1; return [n[0] / l, n[1] / l, n[2] / l]; };
    for (let j = 0; j < rings; j++) for (let i = 0; i < seg; i++) {
      const a = P(i, j), b = P(i + 1, j), c = P(i + 1, j + 1), d = P(i, j + 1);
      const k = colFn ? colFn((j + 0.5) / rings, (i + 0.5) / seg) : col;
      if (j > 0) this.tri(a.v, d.v, b.v, k, part, pivot, side, nm(a.n), nm(d.n), nm(b.n));
      if (j < rings - 1) this.tri(b.v, d.v, c.v, k, part, pivot, side, nm(b.n), nm(d.n), nm(c.n));
    }
  }
  box(x0, y0, z0, x1, y1, z1, col, part = 0, pivot = [0, 0, 0], side = 0) {
    const v = (x, y, z) => [x, y, z];
    const f = [[v(x0, y0, z1), v(x1, y0, z1), v(x1, y1, z1), v(x0, y1, z1)], [v(x1, y0, z0), v(x0, y0, z0), v(x0, y1, z0), v(x1, y1, z0)],
      [v(x0, y0, z0), v(x0, y0, z1), v(x0, y1, z1), v(x0, y1, z0)], [v(x1, y0, z1), v(x1, y0, z0), v(x1, y1, z0), v(x1, y1, z1)],
      [v(x0, y1, z1), v(x1, y1, z1), v(x1, y1, z0), v(x0, y1, z0)], [v(x0, y0, z0), v(x1, y0, z0), v(x1, y0, z1), v(x0, y0, z1)]];
    for (const q of f) this.quad(q[0], q[1], q[2], q[3], col, part, pivot, side);
  }
  // Kegel von (x,y,z) in Richtung +z (Schnabel, Ohren, Schnauze)
  coneZ(cx, cy, cz, r, len, col, part = 0, pivot = [0, 0, 0], side = 0, seg = 5) {
    for (let i = 0; i < seg; i++) {
      const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
      this.tri([cx + Math.cos(a0) * r, cy + Math.sin(a0) * r, cz], [cx, cy, cz + len], [cx + Math.cos(a1) * r, cy + Math.sin(a1) * r, cz], col, part, pivot, side);
    }
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('aCol', new THREE.Float32BufferAttribute(this.c, 3));
    g.setAttribute('aPart', new THREE.Float32BufferAttribute(this.part, 1));
    g.setAttribute('aPivot', new THREE.Float32BufferAttribute(this.pv, 3));
    g.setAttribute('aSide', new THREE.Float32BufferAttribute(this.side, 1));
    g.computeBoundingSphere();
    return g;
  }
}

// Teile: 0 fest, 1 Fluegel, 3 Beine, 4 Kopf, 5 Schwanz, 6 leuchtend (Augen)
// ------------------------------------------------------------------ Taube (blickt nach +z, Spannweite ca. 0,62 m)
export function pigeonGeometry() {
  const m = new Mesher();
  const grey = [0.44, 0.48, 0.56], dark = [0.16, 0.17, 0.2], neckC = [0.2, 0.42, 0.4], chest = [0.4, 0.38, 0.48], white = [0.82, 0.82, 0.86];
  m.ellipsoid(0, 0.115, 0, 0.062, 0.058, 0.12, grey, 0, [0, 0, 0], 0, 8, 5, (y) => (y > 0.55 ? chest : grey));
  m.ellipsoid(0, 0.13, 0.065, 0.055, 0.052, 0.065, chest, 0, [0, 0, 0], 0, 7, 4);
  m.ellipsoid(0, 0.135, -0.085, 0.04, 0.03, 0.045, white, 0, [0, 0, 0], 0, 6, 3);
  const neckP = [0, 0.17, 0.085];
  m.ellipsoid(0, 0.19, 0.098, 0.03, 0.05, 0.036, neckC, 4, neckP, 0, 7, 4);
  m.ellipsoid(0, 0.226, 0.122, 0.027, 0.027, 0.033, [0.5, 0.54, 0.6], 4, neckP, 0, 7, 4);
  m.coneZ(0, 0.221, 0.15, 0.0075, 0.03, [0.62, 0.58, 0.54], 4, neckP, 0, 4);
  for (const s of [-1, 1]) m.ellipsoid(s * 0.021, 0.231, 0.13, 0.006, 0.006, 0.006, [1.1, 0.5, 0.1], 4, neckP, 0, 4, 3);
  // Schwanz (flache Platte)
  m.quad([-0.035, 0.125, -0.1], [0.035, 0.125, -0.1], [0.05, 0.1, -0.235], [-0.05, 0.1, -0.235], [0.22, 0.23, 0.26], 5, [0, 0.12, -0.1], 0);
  m.quad([-0.05, 0.1, -0.235], [0.05, 0.1, -0.235], [0.035, 0.125, -0.1], [-0.035, 0.125, -0.1], [0.14, 0.15, 0.17], 5, [0, 0.12, -0.1], 0);
  // Fluegel: Schulter (+-0.05, 0.155, 0.02), vier Segmente nach aussen, Vorder- und Hinterkante nach hinten gepfeilt
  for (const s of [-1, 1]) {
    const sh = [s * 0.05, 0.155, 0.02];
    const seg = 4, span = 0.3;
    const edge = (k) => { const x = sh[0] + s * span * (k / seg), cam = Math.sin(Math.PI * k / seg) * 0.012; return [[x, sh[1] + cam, sh[2] + 0.055 - 0.07 * (k / seg)], [x, sh[1] + cam, sh[2] - 0.085 - 0.1 * (k / seg) ** 1.4]]; };
    for (let k = 0; k < seg; k++) {
      const a = edge(k), b = edge(k + 1);
      const col = k === 1 || k === 2 ? (k === 1 ? dark : [0.3, 0.32, 0.36]) : k === 3 ? [0.18, 0.19, 0.22] : grey;
      const pa = s > 0 ? [a[0], b[0], b[1], a[1]] : [a[1], b[1], b[0], a[0]];
      m.quad(pa[0], pa[1], pa[2], pa[3], col, 1, sh, s);
    }
  }
  // Beine
  for (const s of [-1, 1]) {
    const hip = [s * 0.026, 0.075, -0.005];
    m.box(s * 0.026 - 0.004, 0.0, -0.012, s * 0.026 + 0.004, 0.075, -0.004, [0.72, 0.4, 0.42], 3, hip, s);
    m.box(s * 0.026 - 0.011, 0.0, -0.012, s * 0.026 + 0.011, 0.006, 0.03, [0.72, 0.4, 0.42], 3, hip, s);
  }
  return m.geometry();
}

// ------------------------------------------------------------------ Ratte (blickt nach +z, ca. 0,2 m Koerper, 0,17 m Schwanz)
export function ratGeometry() {
  const m = new Mesher();
  const fur = [0.24, 0.2, 0.18], light = [0.34, 0.28, 0.25], pink = [0.55, 0.36, 0.34];
  m.ellipsoid(0, 0.042, -0.01, 0.034, 0.034, 0.085, fur, 0, [0, 0, 0], 0, 7, 4);
  const neckP = [0, 0.04, 0.06];
  m.ellipsoid(0, 0.042, 0.1, 0.021, 0.021, 0.042, light, 4, neckP, 0, 6, 4);
  m.coneZ(0, 0.04, 0.138, 0.012, 0.03, pink, 4, neckP, 0, 5);
  for (const s of [-1, 1]) { m.ellipsoid(s * 0.017, 0.062, 0.092, 0.012, 0.012, 0.004, pink, 4, neckP, 0, 5, 3); m.ellipsoid(s * 0.012, 0.052, 0.122, 0.004, 0.004, 0.004, [1.0, 0.2, 0.1], 6, neckP, 0, 3, 2); }
  for (const s of [-1, 1]) { m.box(s * 0.024 - 0.005, 0, 0.04, s * 0.024 + 0.005, 0.02, 0.06, pink, 3, [s * 0.024, 0.02, 0.05], s); m.box(s * 0.024 - 0.005, 0, -0.07, s * 0.024 + 0.005, 0.02, -0.05, pink, 3, [s * 0.024, 0.02, -0.06], -s); }
  // Schwanz: duenner Streifen in drei Stuecken, schwingt
  const tp = [0, 0.04, -0.09];
  let z0 = -0.09, y0 = 0.04;
  for (let k = 0; k < 4; k++) { const z1 = z0 - 0.045, y1 = y0 - 0.006; m.quad([-0.004, y0, z0], [0.004, y0, z0], [0.004, y1, z1], [-0.004, y1, z1], pink, 5, tp, 0); m.quad([0.004, y0 - 0.003, z0], [-0.004, y0 - 0.003, z0], [-0.004, y1 - 0.003, z1], [0.004, y1 - 0.003, z1], pink, 5, tp, 0); z0 = z1; y0 = y1; }
  return m.geometry();
}

// ------------------------------------------------------------------ Katze (stehend, blickt nach +z, ca. 0,45 m lang)
export function catGeometry() {
  const m = new Mesher();
  const fur = [0.2, 0.19, 0.2], light = [0.32, 0.3, 0.3], stripe = [0.12, 0.12, 0.13];
  m.ellipsoid(0, 0.2, -0.02, 0.075, 0.085, 0.2, fur, 0, [0, 0, 0], 0, 9, 5, (y, x) => (Math.sin(x * 40) > 0.55 ? stripe : fur));
  m.ellipsoid(0, 0.215, 0.14, 0.07, 0.085, 0.1, light, 0, [0, 0, 0], 0, 8, 4);
  const neckP = [0, 0.26, 0.17];
  m.ellipsoid(0, 0.3, 0.215, 0.06, 0.055, 0.06, fur, 4, neckP, 0, 8, 5);
  m.coneZ(0, 0.288, 0.268, 0.025, 0.03, light, 4, neckP, 0, 5);
  for (const s of [-1, 1]) {
    m.tri([s * 0.02, 0.335, 0.21], [s * 0.052, 0.345, 0.215], [s * 0.045, 0.39, 0.2], stripe, 4, neckP, 0);
    m.tri([s * 0.052, 0.345, 0.215], [s * 0.02, 0.335, 0.21], [s * 0.045, 0.39, 0.2], stripe, 4, neckP, 0);
    m.ellipsoid(s * 0.027, 0.31, 0.262, 0.0075, 0.009, 0.004, [1.0, 0.85, 0.25], 6, neckP, 0, 4, 3);
  }
  // Beine: diagonale Paare schwingen gegeneinander (aSide)
  const legs = [[-1, 0.11, 1], [1, 0.11, -1], [-1, -0.14, -1], [1, -0.14, 1]];
  for (const [sx, z, ph] of legs) m.box(sx * 0.05 - 0.016, 0, z - 0.016, sx * 0.05 + 0.016, 0.16, z + 0.016, fur, 3, [sx * 0.05, 0.16, z], ph);
  // Schwanz: lang, nach oben gebogen
  const tp = [0, 0.24, -0.2];
  let z0 = -0.2, y0 = 0.24;
  for (let k = 0; k < 6; k++) { const z1 = z0 - 0.045, y1 = y0 + 0.012 + k * 0.012; m.quad([-0.01, y0, z0], [0.01, y0, z0], [0.01, y1, z1], [-0.01, y1, z1], stripe, 5, tp, 0); m.quad([0.01, y0, z0], [-0.01, y0, z0], [-0.01, y1, z1], [0.01, y1, z1], stripe, 5, tp, 0); z0 = z1; y0 = y1; }
  return m.geometry();
}

// ------------------------------------------------------------------ Gemeinsamer Tier-Shader (Instanz-Attribute: iAnim, iMisc, iCol)
export function creatureMaterial(level) {
  const U = {
    uMoonDir: { value: new THREE.Vector3(-0.4, 0.85, 0.3).normalize() }, uMoon: { value: new THREE.Color(0.22, 0.26, 0.36) },
    uAmb: { value: new THREE.Color(0.14, 0.17, 0.24) }, uLamp: { value: new THREE.Color(1.0, 0.72, 0.45) },
    uFogC: { value: new THREE.Color(0x0b0d12) }, uFogD: { value: 0.025 }, uGain: { value: 1 },
  };
  const m = new THREE.ShaderMaterial({
    uniforms: U, side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      attribute vec3 aCol; attribute float aPart; attribute vec3 aPivot; attribute float aSide;
      attribute vec4 iAnim; attribute vec4 iMisc; attribute vec3 iCol;
      uniform vec3 uMoonDir, uMoon, uAmb, uLamp, uFogC; uniform float uFogD, uGain;
      varying vec3 vCol; varying float vFog; varying float vGlow;
      mat3 rotX(float a){ float c=cos(a), s=sin(a); return mat3(1.0,0.0,0.0, 0.0,c,s, 0.0,-s,c); }
      mat3 rotY(float a){ float c=cos(a), s=sin(a); return mat3(c,0.0,-s, 0.0,1.0,0.0, s,0.0,c); }
      mat3 rotZ(float a){ float c=cos(a), s=sin(a); return mat3(c,s,0.0, -s,c,0.0, 0.0,0.0,1.0); }
      void main(){
        vec3 p = position; vec3 n = normal;
        float ph = iAnim.x, spread = iAnim.y, hb = iAnim.z, lg = iAnim.w;
        if (aPart > 0.5 && aPart < 1.5) {
          float flap = sin(ph) * 0.85 * iMisc.y * spread + 0.12 * spread;
          mat3 R = rotZ(aSide * flap) * rotY(aSide * 1.5708 * (1.0 - spread));
          p = R * (p - aPivot) + aPivot; n = R * n;
        } else if (aPart > 2.5 && aPart < 3.5) {
          float a = mix(sin(lg + aSide * 1.5708) * 0.6, -1.15, spread);
          mat3 R = rotX(a); p = R * (p - aPivot) + aPivot; n = R * n;
        } else if (aPart > 3.5 && aPart < 4.5) {
          vec3 w = p - aPivot;
          if (hb < 0.0) { mat3 R = rotX(-hb * 1.1); w = R * w; n = R * n; }
          p = w + aPivot + vec3(0.0, 0.0, max(hb, 0.0) * 0.03);
        } else if (aPart > 4.5 && aPart < 5.5) {
          float a = sin(ph * 0.7) * 0.35 * (0.3 + 0.7 * max(spread, iMisc.z));
          mat3 R = rotY(a); p = R * (p - aPivot) + aPivot; n = R * n;
        }
        vec4 wp = modelMatrix * instanceMatrix * vec4(p, 1.0);
        vec3 wn = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * n);
        gl_Position = projectionMatrix * viewMatrix * wp;
        float hemi = 0.5 + 0.5 * wn.y;
        vec3 light = uAmb * (0.55 + 0.45 * hemi) + uMoon * max(dot(wn, uMoonDir), 0.0) + uLamp * iMisc.x * (0.45 + 0.55 * hemi);
        vGlow = aPart > 5.5 ? 1.0 : 0.0;
        vCol = (vGlow > 0.5 ? aCol * 0.6 : aCol * iCol * light * uGain);
        float d = length(wp.xyz - cameraPosition);
        vFog = 1.0 - exp(-uFogD * uFogD * d * d);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uFogC; varying vec3 vCol; varying float vFog; varying float vGlow;
      void main(){
        gl_FragColor = vec4(mix(vCol, uFogC, vFog * (1.0 - vGlow * 0.6)), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  m.userData.life = true;
  return m;
}

// Tier-Instanzen: iAnim (x Phase, y Spreizung/Lauf, z Kopfnicken, w Beinphase), iMisc (x Lampenlicht, y Flugschlag, z Schwanz), iCol
export function creatureMesh(geometry, material, count) {
  const g = geometry.clone();
  const anim = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4).setUsage(THREE.DynamicDrawUsage);
  const misc = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4).setUsage(THREE.DynamicDrawUsage);
  const col = new THREE.InstancedBufferAttribute(new Float32Array(count * 3).fill(1), 3);
  g.setAttribute('iAnim', anim); g.setAttribute('iMisc', misc); g.setAttribute('iCol', col);
  const mesh = new THREE.InstancedMesh(g, material, count);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.castShadow = false; mesh.receiveShadow = false;
  const z = new THREE.Matrix4().makeScale(0, 0, 0);
  for (let i = 0; i < count; i++) mesh.setMatrixAt(i, z);
  mesh.userData = { anim, misc, col };
  return mesh;
}

// ------------------------------------------------------------------ Dinge zum Zerschiessen
// Flasche (Drehkoerper), Glas, Kuerbis, Melone: kleine Geometrien mit Vertexfarben (Attribut "color"), werden je Art instanziert
export function bottleGeometry(color = [0.1, 0.28, 0.14], h = 1, w = 1) {
  const pts = [[0, 0], [0.034, 0], [0.036, 0.02], [0.036, 0.15], [0.03, 0.19], [0.014, 0.23], [0.013, 0.285], [0.016, 0.29], [0.016, 0.3], [0, 0.3]].map(([x, y]) => new THREE.Vector2(x * w, y * h));
  const g = new THREE.LatheGeometry(pts, 8);
  return paint(g, color);
}
// Getraenkedose (Aluminium, Bauch mit Farbband; Farbe je Instanz ueber setColorAt), Einmachglas, Eimer, Tasse
export function canGeometry() {
  const pts = [[0, 0], [0.027, 0], [0.033, 0.008], [0.033, 0.112], [0.027, 0.12], [0.027, 0.124], [0, 0.124]].map(([x, y]) => new THREE.Vector2(x, y));
  const g = new THREE.LatheGeometry(pts, 10);
  const p = g.attributes.position, c = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i), band = y > 0.012 && y < 0.108 ? 1 : 0;          // Boden und Deckel bleiben silbern, der Bauch traegt die Farbe
    const k = band ? 1.0 : 0.78;
    c[i * 3] = c[i * 3 + 1] = c[i * 3 + 2] = k;
  }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g;
}
export function jarGeometry() {
  const pts = [[0, 0.004], [0.04, 0.004], [0.046, 0.012], [0.046, 0.11], [0.038, 0.122], [0.038, 0.13], [0.042, 0.132], [0.042, 0.148], [0, 0.148]].map(([x, y]) => new THREE.Vector2(x, y));
  const g = new THREE.LatheGeometry(pts, 9);
  const p = g.attributes.position, c = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) { const lid = p.getY(i) > 0.126; c[i * 3] = lid ? 0.75 : 0.62; c[i * 3 + 1] = lid ? 0.6 : 0.74; c[i * 3 + 2] = lid ? 0.2 : 0.7; }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g;
}
export function bucketGeometry() {
  const pts = [[0, 0], [0.085, 0], [0.112, 0.24], [0.104, 0.24], [0.08, 0.012], [0, 0.012]].map(([x, y]) => new THREE.Vector2(x, y));
  const g = new THREE.LatheGeometry(pts, 10);
  return paint(g, [0.36, 0.4, 0.42]);
}
export function mugGeometry() {
  const pts = [[0, 0], [0.032, 0], [0.04, 0.01], [0.04, 0.09], [0.036, 0.09], [0.03, 0.014], [0, 0.014]].map(([x, y]) => new THREE.Vector2(x, y));
  const g = paint(new THREE.LatheGeometry(pts, 9), [0.92, 0.9, 0.85]);
  const h = new THREE.TorusGeometry(0.02, 0.006, 5, 8, Math.PI); h.rotateZ(-Math.PI / 2); h.translate(0.04, 0.05, 0);
  paint(h, [0.92, 0.9, 0.85]);
  return merge([g, h]);
}
export function glassGeometry() {
  const pts = [[0, 0.004], [0.026, 0.004], [0.034, 0.1], [0.032, 0.1], [0.024, 0.012], [0, 0.012]].map(([x, y]) => new THREE.Vector2(x, y));
  return paint(new THREE.LatheGeometry(pts, 8), [0.6, 0.72, 0.78]);
}
export function pumpkinGeometry(rgb = [0.85, 0.36, 0.06], ribs = 8, r = 0.17, squash = 0.78) {
  const g = new THREE.SphereGeometry(r, 16, 10);
  const p = g.attributes.position;
  const c = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), a = Math.atan2(z, x);
    const rib = 1 + 0.07 * Math.cos(a * ribs) * Math.sqrt(Math.max(0, 1 - (y / r) ** 2));
    p.setXYZ(i, x * rib, y * squash + r * squash, z * rib);
    const k = 0.82 + 0.18 * Math.cos(a * ribs);
    c[i * 3] = rgb[0] * k; c[i * 3 + 1] = rgb[1] * k; c[i * 3 + 2] = rgb[2] * k;
  }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  g.computeVertexNormals();
  // Stiel
  const st = new THREE.CylinderGeometry(0.014, 0.02, 0.05, 6); st.translate(0, r * squash * 2 + 0.01, 0);
  paint(st, [0.25, 0.35, 0.1]);
  return merge([g, st]);
}
export function melonGeometry() {
  const g = pumpkinGeometry([0.1, 0.42, 0.14], 10, 0.13, 0.84);
  const p = g.attributes.position;
  // laenglich und mit hellen Streifen
  const c = g.attributes.color;
  for (let i = 0; i < p.count; i++) { p.setZ(i, p.getZ(i) * 1.25); const a = Math.atan2(p.getZ(i), p.getX(i)); const s = Math.cos(a * 10) > 0.5 ? 1.7 : 1; c.setXYZ(i, c.getX(i) * s, c.getY(i) * (s > 1 ? 1.3 : 1), c.getZ(i) * s); }
  g.computeVertexNormals();
  return g;
}
function paint(g, rgb) {
  const n = g.attributes.position.count, c = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { c[i * 3] = rgb[0]; c[i * 3 + 1] = rgb[1]; c[i * 3 + 2] = rgb[2]; }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g;
}
function merge(list) {
  let n = 0;
  const gs = list.map((g) => (g.index ? g.toNonIndexed() : g));
  for (const g of gs) n += g.attributes.position.count;
  const out = {};
  for (const name of ['position', 'normal', 'color']) out[name] = new Float32Array(n * 3);
  let o = 0;
  for (const g of gs) { for (const name of ['position', 'normal', 'color']) out[name].set(g.attributes[name].array, o * 3); o += g.attributes.position.count; }
  const r = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'color']) r.setAttribute(name, new THREE.BufferAttribute(out[name], 3));
  return r;
}

// Fernseher: Kasten (Roehrengeraet) mit Bildschirmflaeche vorn (+z); Rueckgabe { body, screen } (Geometrien in Metern, Unterkante y = 0)
export function tvGeometry() {
  const m = new Mesher();
  const body = [0.16, 0.15, 0.14], wood = [0.28, 0.2, 0.13];
  m.box(-0.36, 0, -0.22, 0.36, 0.5, 0.2, wood);                // Kommode darunter
  m.box(-0.3, 0.5, -0.2, 0.3, 0.94, 0.18, body);              // Geraet
  m.box(-0.2, 0.5, -0.38, 0.2, 0.84, -0.2, body);             // Roehre hinten
  m.box(0.21, 0.54, 0.18, 0.27, 0.58, 0.19, [0.5, 0.5, 0.45]);
  const geo = m.geometry();
  const scr = new THREE.PlaneGeometry(0.46, 0.34); scr.translate(-0.03, 0.73, 0.184);
  return { body: geo, screen: scr };
}
