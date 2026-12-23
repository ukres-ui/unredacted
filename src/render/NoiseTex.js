import * as THREE from 'three';

// Fraktales Rauschen als kleine 3D-Textur (64 x 64 x 64, 256 KB, einmal fuer alle): Tarnmuster auf Kleidung und Waffen lesen es,
// statt es je Bildpunkt auszurechnen. Als Formel im Shader brauchte Firefox auf Intel-Grafik rund 30 Sekunden zum Uebersetzen je Muster
// und fror dabei ein, mitten im Beitritt (sobald der erste Bot mit Outfit auftauchte).
// Nahtlos: 16 Zellen je Kante, drei Oktaven. Im Shader:  texture(tCN, punkt * 0.0625).r   (Werte etwa 0..1, Mitte 0,5)
const NOISE = { value: null };
export function noiseTexture() {
  if (NOISE.value) return NOISE;
  const N = 64, out = new Float32Array(N * N * N);
  let seed = 1337;
  const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  const f = (t) => t * t * (3 - 2 * t);
  for (let o = 0, amp = 0.5; o < 3; o++, amp *= 0.5) {
    const C = 16 << o, st = N / C, lat = new Float32Array(C * C * C);
    for (let i = 0; i < lat.length; i++) lat[i] = rnd();
    for (let z = 0; z < N; z++) {
      const k = (z / st) | 0, w = f(z / st - k), k0 = k * C * C, k1 = ((k + 1) % C) * C * C;
      for (let y = 0; y < N; y++) {
        const j = (y / st) | 0, v = f(y / st - j), j0 = j * C, j1 = ((j + 1) % C) * C;
        for (let x = 0; x < N; x++) {
          const i = (x / st) | 0, u = f(x / st - i), i1 = (i + 1) % C;
          const a = lat[k0 + j0 + i] + (lat[k0 + j0 + i1] - lat[k0 + j0 + i]) * u, b = lat[k0 + j1 + i] + (lat[k0 + j1 + i1] - lat[k0 + j1 + i]) * u;
          const c = lat[k1 + j0 + i] + (lat[k1 + j0 + i1] - lat[k1 + j0 + i]) * u, d = lat[k1 + j1 + i] + (lat[k1 + j1 + i1] - lat[k1 + j1 + i]) * u;
          const p = a + (b - a) * v, q = c + (d - c) * v;
          out[(z * N + y) * N + x] += amp * (p + (q - p) * w);
        }
      }
    }
  }
  const t = new THREE.Data3DTexture(Uint8Array.from(out, (x) => Math.min(255, Math.round(x * 1.14 * 255))), N, N, N);
  t.format = THREE.RedFormat; t.type = THREE.UnsignedByteType; t.minFilter = t.magFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping; t.unpackAlignment = 1; t.needsUpdate = true;
  NOISE.value = t;
  return NOISE;
}
