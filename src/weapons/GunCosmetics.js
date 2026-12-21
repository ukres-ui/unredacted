import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

// Rein optische Waffen-Teile (alles selbst gebaut). Einheiten: Meter. Ursprung und Richtung wie bei den alten Aufsaetzen:
// Lauf nach -Z, oben +Y. Metall-Materialien tragen userData.paint, dann faerbt der "Lack der Anbauteile" sie um.
const RB = (w, h, d, r = 0.0012) => new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2.2, h / 2.2, d / 2.2));
const mat = (c, r = 0.5, m = 0.6, paint = true) => { const x = new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: m }); if (paint) x.userData.paint = true; return x; };
const glow = (c) => new THREE.MeshBasicMaterial({ color: c, toneMapped: false });
const add = (g, geo, m, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.rotation.set(rx, ry, rz); g.add(o); return o; };
const cylZ = (r0, r1, len, seg = 20) => { const g = new THREE.CylinderGeometry(r0, r1, len, seg); g.rotateX(Math.PI / 2); return g; };   // laeuft entlang Z

// ------------------------------------------------------------------ Visier-Stil (Punkt bleibt immer auf yc = 0.026 und x = 0)
export const SIGHT_YC = 0.026;
// stil: 0 Standard (steht in Attachments.makeRedDot), ab 1 hier. Rueckgabe: Gruppe, deren Mittelpunkt-Lage wie beim Standard ist
export function sightDecor(style, yc, Ln, W, H) {
  const g = new THREE.Group();
  const dark = mat(0x16171a, 0.45, 0.65), alu = mat(0x6e757b, 0.35, 0.9), col = mat(0x3a4a2a, 0.55, 0.3);
  const top = yc + H / 2;
  switch (style) {
    case 1: // Holo: hoeherer Kasten mit Kuehlrippen
      add(g, RB(W + 0.004, 0.006, Ln + 0.006), dark, 0, top + 0.003, 0);
      for (let i = 0; i < 5; i++) add(g, RB(W * 0.9, 0.004, 0.003, 0.0005), alu, 0, top + 0.0075, -Ln * 0.35 + i * 0.011);
      for (const sx of [-1, 1]) add(g, RB(0.004, H + 0.006, Ln * 0.82), dark, sx * (W / 2 + 0.002), yc, 0);
      break;
    case 2: // Mini-Reflex: kleine offene Kappe
      add(g, RB(0.012, 0.004, Ln * 0.8), dark, 0, top + 0.002, 0);
      add(g, RB(W * 1.05, 0.005, 0.01), alu, 0, yc - H / 2 - 0.001, Ln * 0.36);
      break;
    case 3: // Rohr: Sonnenblende vorn und Okularring hinten
      add(g, cylZ(H * 0.72, H * 0.72, 0.03, 24), dark, 0, yc, -Ln / 2 - 0.012);
      add(g, new THREE.TorusGeometry(H * 0.62, 0.0022, 8, 24), alu, 0, yc, Ln / 2 + 0.001);
      break;
    case 4: // Kompakt: Schutzbuegel beidseitig
      for (const sx of [-1, 1]) add(g, RB(0.0035, H + 0.014, 0.008), alu, sx * (W / 2 + 0.003), yc + 0.003, -Ln * 0.2);
      add(g, RB(W + 0.01, 0.0035, 0.008), alu, 0, top + 0.01, -Ln * 0.2);
      break;
    case 5: // Retro: Messing-Ring um das Fenster
      add(g, new THREE.TorusGeometry(H * 0.58, 0.0024, 8, 28), mat(0xb58a3a, 0.3, 0.95), 0, yc, -Ln / 2 + 0.002);
      add(g, new THREE.TorusGeometry(H * 0.58, 0.0024, 8, 28), mat(0xb58a3a, 0.3, 0.95), 0, yc, Ln / 2 - 0.002);
      break;
    case 6: // Weitwinkel: grosse Fenster-Blende mit farbiger Kante
      add(g, RB(W + 0.01, 0.003, Ln + 0.004), col, 0, top + 0.0015, 0);
      add(g, RB(W + 0.01, 0.003, Ln + 0.004), col, 0, yc - H / 2 - 0.0015, 0);
      for (const sx of [-1, 1]) add(g, RB(0.003, H, Ln + 0.004), col, sx * (W / 2 + 0.0035), yc, 0);
      break;
    default: break;
  }
  return g;
}
// Mass-Aenderung der Standard-Visier-Huelle je Stil: [Breite-Faktor, Hoehe-Faktor, Laenge-Faktor]
export const SIGHT_DIM = [[1, 1, 1], [1.12, 1.18, 1.25], [0.82, 0.78, 0.8], [0.85, 0.95, 1.35], [0.95, 0.9, 0.85], [1.05, 1.0, 1.1], [1.18, 1.1, 0.9]];

// ------------------------------------------------------------------ Muendung (ohne Daempfer)
export function makeMuzzle(style) {
  if (!style) return null;
  const g = new THREE.Group(); g.name = 'vis_muzzle';
  const m = mat(0x1b1c1f, 0.45, 0.8), m2 = mat(0x2f3237, 0.35, 0.9);
  const r = 0.0125;
  switch (style) {
    case 1: // Feuerdaempfer (Gabel)
      add(g, cylZ(r, r, 0.05), m, 0, 0, -0.025);
      for (const a of [0, 1, 2]) { const k = add(g, RB(0.004, r * 2.4, 0.034), m2, 0, 0, -0.03); k.rotation.z = a * Math.PI / 3; }
      break;
    case 2: // Kompensator: oben geschlitzt
      add(g, cylZ(r * 1.05, r * 1.05, 0.055), m, 0, 0, -0.0275);
      for (let i = 0; i < 3; i++) add(g, RB(r * 1.3, 0.003, 0.005), mat(0x000000, 1, 0, false), 0, r * 1.02, -0.012 - i * 0.012);
      add(g, cylZ(r * 1.12, r * 1.12, 0.006), m2, 0, 0, -0.055);
      break;
    case 3: // Bremse: grosse Seitenschlitze
      add(g, cylZ(r * 1.15, r * 1.15, 0.062), m, 0, 0, -0.031);
      for (let i = 0; i < 3; i++) for (const sx of [-1, 1]) add(g, RB(0.003, 0.014, 0.007), mat(0x000000, 1, 0, false), sx * r * 1.14, 0, -0.016 - i * 0.015);
      break;
    case 4: // Gewindekappe
      add(g, cylZ(r * 0.8, r * 0.8, 0.02), m2, 0, 0, -0.01);
      add(g, cylZ(r * 1.0, r * 1.0, 0.006), m, 0, 0, -0.022);
      break;
    case 5: // Kronenkappe
      add(g, cylZ(r * 1.0, r * 1.0, 0.026), m, 0, 0, -0.013);
      for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3; add(g, RB(0.0035, 0.007, 0.007), m2, Math.cos(a) * r * 0.95, Math.sin(a) * r * 0.95, -0.029, 0, 0, a); }
      break;
    case 6: // Doppelbremse
      add(g, cylZ(r * 1.1, r * 1.1, 0.07), m, 0, 0, -0.035);
      for (let i = 0; i < 2; i++) add(g, cylZ(r * 1.28, r * 1.28, 0.012), m2, 0, 0, -0.02 - i * 0.03);
      break;
    default: break;
  }
  return g;
}

// ------------------------------------------------------------------ Daempfer-Stil: Ursprung hinten, Laenge nach -Z
export const SUPP_STYLES = [
  { len: 1, r: 1 }, { len: 0.62, r: 1.05 }, { len: 1.35, r: 0.95 }, { len: 1, r: 1, ribs: 9 }, { len: 1.1, r: 1, taper: 0.7 }, { len: 0.85, r: 1.35 },
];

// ------------------------------------------------------------------ Vordergriff-Stil: Ursprung Oberseite, haengt nach unten
export function makeGripStyle(style) {
  const g = new THREE.Group(); g.name = 'att_grip';
  const rubber = mat(0x131313, 0.88, 0.05, false), metal = mat(0x1f2023, 0.45, 0.7), orange = mat(0x3a4a2a, 0.5, 0.2);
  add(g, RB(0.032, 0.014, 0.05, 0.002), metal, 0, -0.007, 0);
  switch (style) {
    case 1: { // Winkel (schraeg nach vorn)
      const b = add(g, new THREE.CylinderGeometry(0.0145, 0.0165, 0.085, 18), rubber, 0, -0.056, -0.018); b.rotation.x = 0.55;
      break;
    }
    case 2: add(g, new THREE.CylinderGeometry(0.0155, 0.017, 0.04, 18), rubber, 0, -0.034, 0); add(g, RB(0.03, 0.006, 0.034), metal, 0, -0.057, 0); break;
    case 3: // Haltegriff: flach, lang
      add(g, RB(0.022, 0.07, 0.085, 0.006), rubber, 0, -0.049, 0); for (let i = 0; i < 4; i++) add(g, RB(0.024, 0.003, 0.07, 0.001), metal, 0, -0.03 - i * 0.014, 0); break;
    case 4: // Handstopp: Platte vorn
      add(g, RB(0.026, 0.05, 0.034, 0.004), rubber, 0, -0.035, 0.004); add(g, RB(0.03, 0.026, 0.012, 0.004), orange, 0, -0.04, -0.021); break;
    case 5: // Lochgriff
      add(g, new THREE.CylinderGeometry(0.0165, 0.0165, 0.09, 18), rubber, 0, -0.057, 0);
      for (let i = 0; i < 5; i++) for (const sx of [-1, 1]) add(g, new THREE.CylinderGeometry(0.0034, 0.0034, 0.004, 8), mat(0x000000, 1, 0, false), sx * 0.0166, -0.03 - i * 0.012, 0, 0, 0, Math.PI / 2);
      break;
    default: {
      const pts = [[0, 0], [0.0125, 0], [0.0145, -0.012], [0.0165, -0.035], [0.0172, -0.06], [0.0152, -0.086], [0.0125, -0.094], [0, -0.096]].map(([x, y]) => new THREE.Vector2(x, y));
      add(g, new THREE.LatheGeometry(pts, 20), rubber, 0, -0.012, 0);
    }
  }
  return g;
}

// ------------------------------------------------------------------ Laser und Lampe (seitlich am Vorderschaft). Ursprung = Mitte, Lauf nach -Z
export function makeLight(style) {
  if (!style) return null;
  const g = new THREE.Group(); g.name = 'vis_light';
  const body = mat(0x17181a, 0.5, 0.65), alu = mat(0x555b61, 0.35, 0.9);
  const lens = (c) => glow(c);
  switch (style) {
    case 1: add(g, cylZ(0.0105, 0.0105, 0.05), body, 0, 0, 0); add(g, cylZ(0.0125, 0.0125, 0.008), alu, 0, 0, -0.028); add(g, new THREE.CircleGeometry(0.0095, 16), lens(0xf4f8ff), 0, 0, -0.0325).rotation.y = Math.PI; break;
    case 2: add(g, RB(0.02, 0.022, 0.046, 0.003), body, 0, 0, 0); add(g, new THREE.CircleGeometry(0.0022, 10), lens(0xff2a18), 0.0045, 0.004, -0.0235).rotation.y = Math.PI; add(g, RB(0.006, 0.004, 0.01), alu, -0.005, 0.01, -0.01); break;
    case 3: add(g, RB(0.024, 0.026, 0.065, 0.004), body, 0, 0, 0); add(g, new THREE.CircleGeometry(0.0085, 16), lens(0xf4f8ff), -0.004, 0.0, -0.0328).rotation.y = Math.PI; add(g, new THREE.CircleGeometry(0.0022, 10), lens(0xff2a18), 0.0075, -0.007, -0.0328).rotation.y = Math.PI; break;
    case 4: add(g, cylZ(0.014, 0.014, 0.085), body, 0, 0, 0); add(g, cylZ(0.0185, 0.015, 0.02), alu, 0, 0, -0.0525); add(g, new THREE.CircleGeometry(0.0145, 18), lens(0xf4f8ff), 0, 0, -0.0627).rotation.y = Math.PI; add(g, RB(0.008, 0.008, 0.03), alu, 0, 0.014, 0.01); break;
    case 5: add(g, RB(0.022, 0.03, 0.05, 0.003), mat(0x2b2f27, 0.6, 0.4), 0, 0, 0); add(g, new THREE.CircleGeometry(0.0062, 14), lens(0x5a1022), 0, 0.003, -0.0252).rotation.y = Math.PI; add(g, RB(0.014, 0.004, 0.03), alu, 0, 0.017, 0); break;
    case 6: add(g, RB(0.02, 0.022, 0.046, 0.003), body, 0, 0, 0); add(g, new THREE.CircleGeometry(0.0022, 10), lens(0x2aff4a), 0.0045, 0.004, -0.0235).rotation.y = Math.PI; add(g, RB(0.006, 0.004, 0.01), alu, -0.005, 0.01, -0.01); break;
    default: break;
  }
  return g;
}

// ------------------------------------------------------------------ Anhaenger: haengt an einem Ring nach unten (-Y). Ursprung = Aufhaengepunkt
export function makeCharm(style) {
  if (!style) return null;
  const g = new THREE.Group(); g.name = 'vis_charm';
  const chain = mat(0x9aa0a5, 0.3, 0.95), brass = mat(0xb58a3a, 0.3, 0.95), rub = mat(0xc4402a, 0.6, 0.1, false);
  add(g, new THREE.TorusGeometry(0.0035, 0.0009, 6, 12), chain, 0, -0.003, 0);
  const link = (y) => add(g, new THREE.TorusGeometry(0.0022, 0.0006, 6, 10), chain, 0, y, 0, 0, Math.PI / 2 * (Math.round(-y * 400) % 2));
  for (let i = 0; i < 4; i++) link(-0.008 - i * 0.0042);
  const y0 = -0.03;
  switch (style) {
    case 1: add(g, RB(0.022, 0.032, 0.002, 0.0008), mat(0xc9ced1, 0.3, 0.9, false), 0, y0 - 0.016, 0); add(g, RB(0.014, 0.003, 0.0022, 0.0005), mat(0x2a2d30, 0.5, 0.5, false), 0, y0 - 0.01, 0); add(g, RB(0.014, 0.003, 0.0022, 0.0005), mat(0x2a2d30, 0.5, 0.5, false), 0, y0 - 0.017, 0); break;
    case 2: add(g, RB(0.02, 0.02, 0.02, 0.002), mat(0xe8ecee, 0.4, 0.1, false), 0, y0 - 0.011, 0, 0.4, 0.5, 0); for (const [x, y] of [[-0.005, 0.005], [0.005, -0.005]]) add(g, new THREE.CircleGeometry(0.0021, 8), mat(0x15171a, 0.5, 0, false), x, y0 - 0.011 + y, 0.0102); break;
    case 3: add(g, new THREE.TorusGeometry(0.011, 0.0028, 8, 20), brass, 0, y0 - 0.012, 0); break;
    case 4: add(g, new THREE.CylinderGeometry(0.0045, 0.0055, 0.03, 12), brass, 0, y0 - 0.014, 0); add(g, new THREE.CylinderGeometry(0.0052, 0.0052, 0.004, 12), mat(0xcfa04a, 0.3, 0.95, false), 0, y0 - 0.0285, 0); break;
    case 5: { const s = new THREE.Shape(); for (let i = 0; i < 10; i++) { const a = i * Math.PI / 5 + Math.PI / 2, r = i % 2 ? 0.0055 : 0.0125; (i ? s.lineTo : s.moveTo).call(s, Math.cos(a) * r, Math.sin(a) * r); } s.closePath();
      add(g, new THREE.ExtrudeGeometry(s, { depth: 0.003, bevelEnabled: false }), mat(0xe0b81c, 0.3, 0.9, false), 0, y0 - 0.012, -0.0015); break; }
    case 6: add(g, new THREE.TorusGeometry(0.0045, 0.0014, 6, 12), brass, 0, y0 - 0.005, 0); add(g, RB(0.004, 0.026, 0.002, 0.0006), brass, 0, y0 - 0.0215, 0); add(g, RB(0.008, 0.004, 0.002, 0.0006), brass, 0.003, y0 - 0.03, 0); add(g, RB(0.006, 0.004, 0.002, 0.0006), brass, 0.003, y0 - 0.024, 0); break;
    case 7: add(g, RB(0.002, 0.03, 0.002, 0.0006), chain, 0, y0 - 0.012, 0); add(g, RB(0.026, 0.016, 0.0016, 0.0006), rub, 0.0145, y0 - 0.006, 0); break;
    case 8: add(g, new THREE.CylinderGeometry(0.0095, 0.0095, 0.006, 6), mat(0x8a9096, 0.4, 0.9, false), 0, y0 - 0.012, 0, Math.PI / 2, 0, 0); break;
    default: break;
  }
  return g;
}

// ------------------------------------------------------------------ Schaft-Zubehoer (am hinteren Ende, Ursprung = hinterster Punkt auf der Mitte, nach vorn -Z)
export function makeStockPad(style, h = 0.1) {
  if (!style) return null;
  const g = new THREE.Group(); g.name = 'vis_stock';
  const rub = mat(0x101010, 0.9, 0.05, false), alu = mat(0x555b61, 0.35, 0.9), col = mat(0x3a4a2a, 0.55, 0.3);
  switch (style) {
    case 1: add(g, RB(0.034, h * 0.95, 0.014, 0.004), rub, 0, 0, 0.0); break;
    case 2: add(g, RB(0.03, 0.026, 0.12, 0.007), rub, 0, h * 0.5 + 0.012, -0.08); break;
    case 3: add(g, RB(0.036, h * 0.95, 0.012, 0.004), rub, 0, 0, 0); add(g, new THREE.TorusGeometry(0.0085, 0.0018, 8, 16), alu, 0, -h * 0.35, 0.014); break;
    case 4: add(g, RB(0.038, h, 0.026, 0.01), col, 0, 0, 0.006); break;
    default: break;
  }
  return g;
}

// ------------------------------------------------------------------ Magazin-Optik: Baender um das Magazin (Mitte, Richtung = Magazin laenge entlang y)
export function makeMagLook(style, w = 0.03, d = 0.045, hgt = 0.09) {
  if (!style) return null;
  const g = new THREE.Group(); g.name = 'vis_mag';
  const rub = mat(0x101010, 0.9, 0.05, false), alu = mat(0x555b61, 0.35, 0.9), col = mat(0x3a4a2a, 0.55, 0.3), led = glow(0xaaff3c);
  switch (style) {
    case 1: add(g, RB(w + 0.006, 0.012, d + 0.006, 0.003), alu, 0, -hgt / 2, 0); break;
    case 2: for (const y of [0.3, 0.0, -0.3]) add(g, RB(w + 0.004, 0.008, d + 0.004, 0.002), rub, 0, y * hgt, 0); break;
    case 3: add(g, RB(w + 0.003, 0.01, d + 0.003, 0.002), rub, 0, -hgt / 2, 0); add(g, RB(0.006, 0.03, 0.003), col, 0, -hgt / 2 - 0.02, d / 2 + 0.002); break;
    case 4: for (const sx of [-1, 1]) add(g, RB(0.002, hgt * 0.8, 0.004), led, sx * (w / 2 + 0.0012), 0, 0); break;
    case 5: add(g, RB(w + 0.008, 0.012, d * 0.6, 0.002), col, 0, hgt * 0.15, 0); add(g, RB(w + 0.008, 0.012, d * 0.6, 0.002), col, 0, -hgt * 0.15, 0); break;
    default: break;
  }
  return g;
}

// ------------------------------------------------------------------ Gravur: kleines Namensschild (haengt an der Unterseite), Text auf beiden Seiten
export function makeEngravePlate(text) {
  if (!text) return null;
  const c = document.createElement('canvas'); c.width = 256; c.height = 64;
  const x = c.getContext('2d');
  x.fillStyle = '#c9cdd0'; x.fillRect(0, 0, 256, 64);
  const grd = x.createLinearGradient(0, 0, 0, 64); grd.addColorStop(0, 'rgba(255,255,255,0.45)'); grd.addColorStop(0.5, 'rgba(0,0,0,0)'); grd.addColorStop(1, 'rgba(0,0,0,0.3)'); x.fillStyle = grd; x.fillRect(0, 0, 256, 64);
  x.fillStyle = '#1b1d20'; x.textAlign = 'center'; x.textBaseline = 'middle';
  let fs = 38; x.font = `700 ${fs}px Quantico, "Arial Narrow", sans-serif`;
  while (x.measureText(text).width > 232 && fs > 14) { fs -= 2; x.font = `700 ${fs}px Quantico, "Arial Narrow", sans-serif`; }
  x.fillText(text, 128, 34);
  x.strokeStyle = '#1b1d20'; x.lineWidth = 3; x.strokeRect(3, 3, 250, 58);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  const g = new THREE.Group(); g.name = 'vis_engr';
  const face = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.35, metalness: 0.7 });
  const edge = mat(0x6f767c, 0.4, 0.9);
  const W = 0.046, H = 0.0115, T = 0.0022;
  const plate = new THREE.Mesh(RB(T, H, W, 0.0008), [edge, edge, edge, edge, face, face]);
  // Seitenflaechen +X und -X tragen den Text: BoxGeometry-Reihenfolge px, nx, py, ny, pz, nz -> Text auf px und nx
  plate.material = [face, face, edge, edge, edge, edge];
  g.add(plate);
  add(g, new THREE.TorusGeometry(0.0035, 0.0009, 6, 12), mat(0x9aa0a5, 0.3, 0.95), 0, H / 2 + 0.003, -W / 2 + 0.006, 0, Math.PI / 2, 0);
  // Textur laeuft auf der Plattenflaeche entlang Z: Drehen, damit die Schrift waagrecht liegt
  for (const m of plate.material) if (m.map) { m.map.center.set(0.5, 0.5); }
  return g;
}
