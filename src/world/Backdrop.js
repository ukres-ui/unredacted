import * as THREE from 'three';
import { seeded } from './Dress.js';

// Kulisse rund um die Karte: vorn ein Waldrand, dahinter im Dunst Huegel, Haeuser, Masten und ein Wasserturm.
// Zwei gemalte Baender (je ein Zeichenaufruf), damit die Karte nicht mehr auf einer leeren Flaeche steht. Farben je Tageszeit.
const PAL = {
  nacht: { near: [[7, 9, 11], [17, 21, 24]], far: [20, 24, 32], wall: [24, 28, 35], win: 'rgba(255,196,110,0.75)' },
  abend: { near: [[46, 40, 28], [126, 100, 60]], far: [132, 108, 92], wall: [150, 118, 94], win: 'rgba(255,214,140,0.8)' },
  tag: { near: [[38, 46, 30], [88, 98, 58]], far: [128, 140, 142], wall: [150, 152, 146], win: null },
};
const rgb = (c, k = 1) => `rgb(${c.map((v) => Math.min(255, v * k) | 0).join(',')})`, mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

function paint(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d');
  // jedes Element auch um eine Breite versetzt zeichnen: der Rundlauf hat keine Naht
  draw(g, (x, r, f) => { f(x); if (x - r < 0) f(x + w); if (x + r > w) f(x - w); });
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.anisotropy = 4; return t;
}
function ring(tex, a, b, height, y, repeat, order) {
  const g = new THREE.CylinderGeometry(1, 1, height, 56, 1, true); tex.repeat.x = repeat;
  const m = new THREE.MeshBasicMaterial({ map: tex, side: THREE.BackSide, transparent: true, alphaTest: 0.02, depthWrite: false, fog: false, toneMapped: false }); m.userData.noSun = true;
  const o = new THREE.Mesh(g, m); o.scale.set(a, 1, b); o.position.y = y + height / 2; o.name = 'kulisse'; o.renderOrder = order; o.frustumCulled = false; return o;
}

export function backdrop(M, mood) {
  const P = PAL[mood] || PAL.nacht, S = M.MAP_SIZE, out = [];
  const far = paint(2048, 256, (g, wrap) => {
    const r = seeded(77);
    const hill = (base, amp, col, s) => { g.fillStyle = rgb(col); g.beginPath(); g.moveTo(0, 256); for (let x = 0; x <= 2048; x += 8) { const u = x / 2048 * Math.PI * 2; g.lineTo(x, base - amp * (Math.sin(u * 3 + s) * 0.5 + Math.sin(u * 7 + s * 2) * 0.3 + Math.sin(u * 13 + s * 3) * 0.2)); } g.lineTo(2048, 256); g.fill(); };
    hill(150, 26, mix(P.far, mood === 'nacht' ? [30, 35, 46] : [150, 160, 170], 0.4), 1.3);
    for (let i = 0; i < 26; i++) { const x = r() * 2048, w = 26 + r() * 46, h = 24 + r() * 34, tall = r() < 0.2;
      wrap(x, w, (X) => { const H = tall ? h * 1.7 : h, y = 196 - H; g.fillStyle = rgb(P.wall, 0.82 + (i % 5) * 0.06); g.fillRect(X - w / 2, y, w, H + 20);
        g.fillStyle = rgb(P.far, 0.72); if (!tall) { g.beginPath(); g.moveTo(X - w / 2 - 3, y + 1); g.lineTo(X, y - h * 0.38); g.lineTo(X + w / 2 + 3, y + 1); g.fill(); } else g.fillRect(X - w / 2, y - 3, w, 4);
        for (let q = 0; q < (tall ? 12 : 4); q++) { g.fillStyle = P.win && (i * 7 + q * 3) % 4 === 0 ? P.win : rgb(P.far, 0.62); g.fillRect(X - w / 2 + 6 + (q % 3) * (w / 3.4), y + 8 + Math.floor(q / 3) * 13, 5, 7); } }); }
    // Wasserturm und Strommasten
    wrap(640, 30, (X) => { g.fillStyle = rgb(P.far, 0.7); g.fillRect(X - 12, 88, 24, 24); g.beginPath(); g.moveTo(X - 14, 89); g.lineTo(X, 76); g.lineTo(X + 14, 89); g.fill(); g.fillRect(X - 10, 110, 3, 80); g.fillRect(X + 7, 110, 3, 80); g.fillRect(X - 1, 110, 2, 80); });
    g.strokeStyle = rgb(P.far, 0.66); g.lineWidth = 1.6;
    for (let i = 0; i < 8; i++) { const X = 130 + i * 256; g.beginPath(); g.moveTo(X - 9, 198); g.lineTo(X, 92); g.lineTo(X + 9, 198); g.moveTo(X - 19, 108); g.lineTo(X + 19, 108); g.moveTo(X - 14, 122); g.lineTo(X + 14, 122); g.stroke();
      g.lineWidth = 0.7; for (const [dx, y] of [[-19, 108], [19, 108]]) { g.beginPath(); g.moveTo(X + dx, y); g.quadraticCurveTo(X + dx + 128, y + 24, X + dx + 256, y); g.stroke(); } g.lineWidth = 1.6; }
    hill(196, 12, P.far, 4.1);
    for (let i = 0; i < 320; i++) { const x = r() * 2048, s = 5 + r() * 12; wrap(x, s, (X) => { g.fillStyle = rgb(P.far, 0.74 + r() * 0.16); g.beginPath(); g.ellipse(X, 200 - s * 0.3, s, s * (0.8 + r() * 0.6), 0, 0, 7); g.fill(); }); }
    g.fillStyle = rgb(P.far, 0.86); g.fillRect(0, 202, 2048, 54);
  });
  out.push(ring(far, S.w * 0.707 + 34, S.d * 0.707 + 34, 24, -5.2, 1, -3));
  const near = paint(2048, 256, (g, wrap) => {
    const r = seeded(31), [dk, lt] = P.near;
    for (let layer = 0; layer < 3; layer++) for (let i = 0; i < 44; i++) {
      const x = r() * 2048, tree = r() < 0.62, h = tree ? 90 + r() * 120 : 34 + r() * 40, w = tree ? 26 + r() * 34 : 34 + r() * 40, base = mix(dk, lt, 0.1 + layer * 0.22 + r() * 0.18), sd = 1 + ((r() * 1e6) | 0);
      wrap(x, w + 20, (X) => {
        const q = seeded(sd);
        if (tree) { g.strokeStyle = rgb(mix(dk, [70, 60, 50], 0.25)); g.lineWidth = 2 + q() * 3; g.beginPath(); g.moveTo(X, 256); g.quadraticCurveTo(X + 6 * (q() - 0.5), 256 - h * 0.5, X + 8 * (q() - 0.5), 256 - h * 0.8); g.stroke(); }
        // Laub aus vielen kleinen Tupfern: oben hell, unten dunkel, Rand ausgefranst
        const n = tree ? 300 : 180; for (let k = 0; k < n; k++) { const a = q() * 6.28, d = Math.sqrt(q()), lx = Math.cos(a) * d * w * (0.75 + q() * 0.4), cy = tree ? 256 - h * 0.62 : 256 - h * 0.45, ly = Math.sin(a) * d * h * (tree ? 0.4 : 0.55), up = -ly / (h * 0.5);
          g.fillStyle = rgb(mix(base, up > 0 ? lt : dk, Math.min(1, Math.abs(up) * 0.75)), 0.85 + q() * 0.3); g.beginPath(); g.ellipse(X + lx, cy + ly, 1.6 + q() * 4, 1.2 + q() * 3, q() * 3, 0, 7); g.fill(); }
      });
    }
    for (let i = 0; i < 1500; i++) { const x = r() * 2048, h = 8 + r() * 22; g.strokeStyle = rgb(mix(dk, lt, r() * 0.8)); g.lineWidth = 1 + r(); g.beginPath(); g.moveTo(x, 256); g.lineTo(x + (r() - 0.5) * 10, 256 - h); g.stroke(); }
  });
  out.push(ring(near, S.w * 0.707 + 13, S.d * 0.707 + 13, 9.5, -0.15, 3, -2));
  return out;
}
