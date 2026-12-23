import * as THREE from 'three';

// Schatten der stehenden Welt fuer die leichten Stufen, beide nur EINMAL beim Laden gerechnet:
//  sunMap()   Schattenbild von Sonne oder Mond. Kostet spaeter einen Texturgriff je Bildpunkt statt eines Schattendurchgangs je Bild.
//  distance() Abstandsraster: wie weit ist die naechste Wand (R) oder das naechste Moebel (G)? Daraus werden dunkle Ecken und Kontaktschatten.
const CELL = 0.25, CELL_Y = 0.3, FAR = 1.2, TOP = 9;

export function sunMap(renderer, level, dir, skip) {
  const S = level.M.MAP_SIZE, D = new THREE.Vector3(...dir).normalize(), size = 2048;
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 400);
  cam.position.copy(D).multiplyScalar(160); cam.lookAt(0, 0, 0); cam.updateMatrixWorld(true);
  // Ausschnitt genau um die Karte legen: jeder Bildpunkt des Schattenbilds zaehlt
  const b = new THREE.Box3(), p = new THREE.Vector3(), inv = cam.matrixWorld.clone().invert();
  for (const x of [-1, 1]) for (const y of [0, 14]) for (const z of [-1, 1]) b.expandByPoint(p.set(x * (S.w / 2 + 2), y, z * (S.d / 2 + 2)).applyMatrix4(inv));
  cam.left = b.min.x; cam.right = b.max.x; cam.bottom = b.min.y; cam.top = b.max.y; cam.near = Math.max(1, -b.max.z - 60); cam.far = -b.min.z + 5; cam.updateProjectionMatrix();
  const depth = new THREE.DepthTexture(size, size, THREE.UnsignedIntType);
  depth.compareFunction = THREE.LessEqualCompare; depth.minFilter = depth.magFilter = THREE.LinearFilter;
  const rt = new THREE.WebGLRenderTarget(size, size, { format: THREE.RedFormat, depthTexture: depth, generateMipmaps: false });
  const solid = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), leafy = new Map(), back = [], hide = new Set(skip);
  const off = (o) => { if (o.visible) { o.visible = false; back.push([o, null]); } };
  const walk = (o) => {
    if (!o.visible) return;
    if (hide.has(o) || o.isSkinnedMesh || o.isSprite || o.isPoints || o.isLine) { off(o); return; }
    if (o.isMesh && o.material) {
      const m = Array.isArray(o.material) ? o.material[0] : o.material;
      if ((m.transparent && !m.alphaTest) || m.colorWrite === false || m.userData.noSun) { off(o); return; }
      back.push([o, o.material]);
      if (m.alphaTest > 0 && m.map) { let l = leafy.get(m.map); if (!l) leafy.set(m.map, l = new THREE.MeshBasicMaterial({ map: m.map, alphaTest: m.alphaTest, side: THREE.DoubleSide })); o.material = l; } else o.material = solid;
    }
    for (const c of o.children) walk(c);
  };
  const s = level.scene, bg = s.background, fog = s.fog;
  walk(s); s.background = null; s.fog = null;
  const old = renderer.getRenderTarget();
  try { renderer.setRenderTarget(rt); renderer.clear(); renderer.render(s, cam); } finally {
    renderer.setRenderTarget(old); s.background = bg; s.fog = fog;
    for (const [o, m] of back) if (m) o.material = m; else o.visible = true;
  }
  solid.dispose(); for (const m of leafy.values()) m.dispose();
  const mat = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(cam.projectionMatrix).multiply(cam.matrixWorldInverse);
  return { tex: depth, mat, rt };
}

const WALL = new Set(['wall', 'floor', 'prop', 'wood']);
export function distance(level) {
  const S = level.M.MAP_SIZE, x0 = -S.w / 2 - 1.5, z0 = -S.d / 2 - 1.5, y0 = -0.45;
  const nx = Math.ceil((S.w + 3) / CELL) + 1, nz = Math.ceil((S.d + 3) / CELL) + 1, ny = Math.ceil((TOP - y0) / CELL_Y) + 1;
  const data = new Uint8Array(nx * ny * nz * 2).fill(255);
  const put = (ch, ax, ay, az, bx, by, bz) => {
    const r = FAR, i0 = Math.max(0, Math.ceil((ax - r - x0) / CELL)), i1 = Math.min(nx - 1, Math.floor((bx + r - x0) / CELL)), k0 = Math.max(0, Math.ceil((az - r - z0) / CELL)), k1 = Math.min(nz - 1, Math.floor((bz + r - z0) / CELL)),
      j0 = Math.max(0, Math.ceil((ay - r - y0) / CELL_Y)), j1 = Math.min(ny - 1, Math.floor((by + r - y0) / CELL_Y));
    for (let k = k0; k <= k1; k++) { const z = z0 + k * CELL, dz = z < az ? az - z : z > bz ? z - bz : 0;
      for (let j = j0; j <= j1; j++) { const y = y0 + j * CELL_Y, dy = y < ay ? ay - y : y > by ? y - by : 0, d1 = dz * dz + dy * dy; if (d1 >= r * r) continue;
        let q = ((k * ny + j) * nx + i0) * 2 + ch;
        for (let i = i0; i <= i1; i++, q += 2) { const x = x0 + i * CELL, dx = x < ax ? ax - x : x > bx ? x - bx : 0, d = Math.sqrt(d1 + dx * dx) * (255 / FAR); if (d < data[q]) data[q] = d; } } }
  };
  put(0, x0, -1, z0, -x0, 0, -z0);                          // Boden
  for (const b of level.M.BOX_LIST) {
    if (b.mat && b.vis !== false && WALL.has(b.kind)) put(0, b.min[0], b.min[1], b.min[2], b.max[0], b.max[1], b.max[2]);
    else if ((b.kind === 'ghost' || b.kind === 'ghostwood') && b.max[1] - b.min[1] > 0.15) put(1, b.min[0], b.min[1], b.min[2], b.max[0], b.max[1], b.max[2]);
  }
  for (const b of level.decorBB || []) if (b[5] - b[4] > 0.12 && b[2] - b[0] < 6 && b[3] - b[1] < 6) put(1, b[0], b[4], b[1], b[2], b[5], b[3]);
  const t = new THREE.Data3DTexture(data, nx, ny, nz);
  t.format = THREE.RGFormat; t.type = THREE.UnsignedByteType; t.minFilter = t.magFilter = THREE.LinearFilter; t.unpackAlignment = 1; t.needsUpdate = true;
  return { tex: t, min: new THREE.Vector3(x0 - CELL / 2, y0 - CELL_Y / 2, z0 - CELL / 2), inv: new THREE.Vector3(1 / (nx * CELL), 1 / (ny * CELL_Y), 1 / (nz * CELL)) };
}
