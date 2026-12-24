import * as THREE from 'three';

// Selbst gebaute Modelle der Zusatz-Gegenstaende (nur Grundformen, keine Dateien, keine Lizenzfragen).
// Alle Teile sind in Metern gebaut, Ursprung in der Mitte, "oben" = +Y. Wenige geteilte Materialien (wenig Shader).
// build(kind) -> Gruppe fuer die Hand und fuer fliegende Teile, world(kind, opts) -> Gruppe fuer Dinge, die am Boden stehen.

const std = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.62, metalness: 0.15, ...o });
let MATS = null;
function mats() {
  if (MATS) return MATS;
  MATS = {
    olive: std(0x4f5c3d), oliveDark: std(0x39432d), sand: std(0x8d8466), grey: std(0x777c80, { metalness: 0.65, roughness: 0.42 }),
    steel: std(0xa8adb2, { metalness: 0.85, roughness: 0.3 }), dark: std(0x17191b, { metalness: 0.35, roughness: 0.5 }), black: std(0x0b0c0d, { roughness: 0.8 }),
    white: std(0xd9d6cb, { roughness: 0.75, metalness: 0 }), yellow: std(0xc9a52b, { roughness: 0.55 }), orange: std(0xd9731c, { roughness: 0.45 }),
    blue: std(0x5aa2ff, { emissive: 0x0f2e57, emissiveIntensity: 1, roughness: 0.4 }), brass: std(0xb5893d, { metalness: 0.9, roughness: 0.32 }),
    rubber: std(0x202224, { roughness: 0.95, metalness: 0 }),
    led: new THREE.MeshBasicMaterial({ color: 0x5aa2ff }), ledRed: new THREE.MeshBasicMaterial({ color: 0xff5a45 }),
  };
  return MATS;
}
// Leuchtstab: Farbe je Teamfarbe (Basic-Material, leuchtet ohne Licht)
const glowCache = new Map();
export function glowMat(hex) {
  if (!glowCache.has(hex)) glowCache.set(hex, new THREE.MeshBasicMaterial({ color: hex }));
  return glowCache.get(hex);
}

const cyl = (r, h, m, seg = 14, r2 = r) => new THREE.Mesh(new THREE.CylinderGeometry(r2, r, h, seg), m);
const box = (w, h, d, m) => new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
const at = (o, x, y, z) => { o.position.set(x, y, z); return o; };
const add = (g, ...o) => { for (const k of o) g.add(k); return g; };
const plus = (w, h, m) => { const g = new THREE.Group(); g.add(box(w, h * 0.3, 0.004, m), box(w * 0.3, h, 0.004, m)); return g; };

// Messerklinge: flache Spitze entlang +Y (Spitze oben), 4 mm dick
function blade(len, w, th, m) {
  const s = new THREE.Shape();
  s.moveTo(-w / 2, 0); s.lineTo(w / 2, 0); s.lineTo(w / 2, len * 0.72); s.lineTo(0, len); s.lineTo(-w / 2, len * 0.62); s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: th, bevelEnabled: false });
  g.translate(0, 0, -th / 2);
  return new THREE.Mesh(g, m);
}

// Splintring oben am Zuender; verschwindet, sobald er gezogen ist
function pinRing(g, y) {
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.013, 0.0022, 6, 14), mats().steel);
  ring.position.set(0.016, y, 0); ring.rotation.x = Math.PI / 2;
  g.add(ring); g.userData.ring = ring;
  return g;
}

const BUILD = {
  // Rauchgranate: graugruene Dose, weisses Band, Hebel und Splint
  smoke() {
    const M = mats(), g = new THREE.Group();
    add(g, cyl(0.031, 0.118, M.oliveDark), at(cyl(0.0315, 0.02, M.white), 0, 0.012, 0), at(cyl(0.033, 0.012, M.dark), 0, 0.064, 0),
      at(cyl(0.012, 0.016, M.steel, 10), 0, 0.078, 0), at(box(0.01, 0.105, 0.005, M.steel), 0.033, 0.01, 0));
    return pinRing(g, 0.082);
  },
  // Blendgranate: schlanke, dunkle Dose mit gelbem Band
  flash() {
    const M = mats(), g = new THREE.Group();
    add(g, cyl(0.027, 0.112, M.dark), at(cyl(0.0275, 0.018, M.yellow), 0, 0.016, 0), at(cyl(0.029, 0.01, M.steel), 0, 0.058, 0), at(cyl(0.01, 0.014, M.steel, 10), 0, 0.07, 0),
      at(box(0.009, 0.1, 0.005, M.steel), 0.029, 0.008, 0));
    for (let i = 0; i < 4; i++) {          // vier Luftschlitze rund um den Boden
      const h = cyl(0.0035, 0.002, M.black, 6), a = i * 1.5708;
      h.position.set(Math.cos(a) * 0.0265, -0.03, Math.sin(a) * 0.0265); h.rotation.set(Math.sin(a) * 1.5708, 0, -Math.cos(a) * 1.5708);
      g.add(h);
    }
    return pinRing(g, 0.074);
  },
  // Schockgranate: graphitfarbene Dose, blaues Band, zwei Elektroden oben
  stun() {
    const M = mats(), g = new THREE.Group();
    add(g, cyl(0.031, 0.116, M.dark), at(cyl(0.0315, 0.022, M.blue), 0, 0.01, 0), at(cyl(0.033, 0.01, M.steel), 0, 0.06, 0),
      at(cyl(0.0035, 0.032, M.steel, 6), -0.012, 0.08, 0), at(cyl(0.0035, 0.032, M.steel, 6), 0.012, 0.08, 0), at(box(0.01, 0.1, 0.005, M.steel), 0.034, 0.008, 0));
    return pinRing(g, 0.07);
  },
  // Koeder: flaches Kaestchen mit Lautsprecher und Antenne
  decoy() {
    const M = mats(), g = new THREE.Group();
    add(g, box(0.105, 0.046, 0.066, M.olive), at(cyl(0.021, 0.006, M.black, 16), 0, 0.026, 0), at(cyl(0.0018, 0.07, M.steel, 5), 0.04, 0.06, -0.02),
      at(box(0.02, 0.006, 0.012, M.grey), -0.03, 0.025, 0.02), at(new THREE.Mesh(new THREE.SphereGeometry(0.004, 6, 5), M.ledRed), 0.038, 0.026, 0.024));
    return g;
  },
  // Farbkugel: orange Kugel mit Naht
  paint() {
    const M = mats(), g = new THREE.Group();
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.036, 14, 10), M.orange);
    const seam = new THREE.Mesh(new THREE.TorusGeometry(0.0362, 0.0025, 5, 20), M.dark);
    seam.rotation.x = Math.PI / 2;
    add(g, ball, seam, at(cyl(0.007, 0.01, M.dark, 8), 0, 0.037, 0));
    return g;
  },
  // Wurfmesser: Klinge nach oben (+Y), Griff unten
  tknife() {
    const M = mats(), g = new THREE.Group();
    const b = blade(0.115, 0.024, 0.0035, M.steel); b.position.y = 0.01;
    add(g, b, at(cyl(0.0085, 0.088, M.rubber, 8), 0, -0.036, 0), at(box(0.03, 0.006, 0.012, M.dark), 0, 0.004, 0), at(cyl(0.0105, 0.008, M.dark, 8), 0, -0.083, 0));
    return g;
  },
  // Adrenalinspritze (Notnagel, bis die Datei geladen ist): Stift mit blauer Kappe
  adrenaline() {
    const M = mats(), g = new THREE.Group();
    add(g, cyl(0.014, 0.12, M.white, 12), at(cyl(0.0145, 0.04, M.blue, 12), 0, 0.045, 0), at(cyl(0.004, 0.028, M.steel, 6), 0, -0.074, 0), at(cyl(0.012, 0.012, M.dark, 12), 0, 0.066, 0));
    return g;
  },
  // Verbandtasche: olivgruene Tasche mit blauem Kreuz, Tragegriff
  medbag() {
    const M = mats(), g = new THREE.Group();
    add(g, box(0.2, 0.115, 0.075, M.olive), at(box(0.2, 0.012, 0.078, M.oliveDark), 0, 0.02, 0), at(box(0.06, 0.012, 0.012, M.dark), 0, 0.066, 0));
    const p = plus(0.06, 0.06, M.blue); p.position.set(0, -0.006, 0.0385); g.add(p);
    return g;
  },
  // Munitionstasche: dunkle Tasche, gelbe Streifen, Magazine als Klotz
  ammo() {
    const M = mats(), g = new THREE.Group();
    add(g, box(0.21, 0.1, 0.08, M.oliveDark), at(box(0.212, 0.014, 0.082, M.sand), 0, 0.03, 0), at(box(0.07, 0.07, 0.006, M.dark), 0, -0.004, 0.043), at(box(0.07, 0.012, 0.012, M.dark), 0, 0.056, 0));
    for (let i = 0; i < 3; i++) add(g, at(box(0.014, 0.05, 0.004, M.brass), -0.02 + i * 0.02, -0.004, 0.0465));
    return g;
  },
  // Leuchtstab (Farbe wird beim Bauen gesetzt)
  glow(col = 0x59ffa6) {
    const g = new THREE.Group();
    add(g, cyl(0.0085, 0.15, glowMat(col), 10), at(cyl(0.0095, 0.012, mats().white, 10), 0, 0.07, 0), at(cyl(0.0095, 0.012, mats().white, 10), 0, -0.07, 0));
    return g;
  },
  // Bewegungsmelder: Kasten mit Kuppel, Antenne, Standfuessen und blinkender Leuchte
  sensor() {
    const M = mats(), g = new THREE.Group();
    const led = new THREE.Mesh(new THREE.SphereGeometry(0.0045, 6, 5), M.led); led.position.set(0.036, 0.021, 0.04);
    add(g, box(0.1, 0.038, 0.1, M.dark), at(new THREE.Mesh(new THREE.SphereGeometry(0.028, 12, 8, 0, 6.2832, 0, 1.5708), M.grey), 0, 0.019, 0),
      at(cyl(0.0018, 0.075, M.steel, 5), 0.036, 0.07, -0.03), led);
    for (const [x, z] of [[-0.04, -0.04], [0.04, -0.04], [-0.04, 0.04], [0.04, 0.04]]) add(g, at(cyl(0.007, 0.012, M.rubber, 6), x, -0.028, z));
    g.userData.led = led;
    return g;
  },
  // Schild zum Tragen (klein, zusammengeklappt) - die grosse Platte baut world('shield')
  shield() {
    const M = mats(), g = new THREE.Group();
    add(g, box(0.34, 0.24, 0.018, M.dark), at(box(0.34, 0.016, 0.022, M.grey), 0, 0.12, 0), at(box(0.34, 0.016, 0.022, M.grey), 0, -0.12, 0), at(box(0.12, 0.012, 0.024, M.black), 0, 0.045, 0),
      at(box(0.016, 0.07, 0.03, M.rubber), 0, -0.01, -0.02));
    return g;
  },
};

// fliegende Teile und alles in der Hand
export function buildProp(kind, opts = {}) {
  const f = BUILD[kind];
  const g = f ? f(opts.color) : BUILD.smoke();
  g.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; o.frustumCulled = false; } });
  return g;
}

// Dinge am Boden. Rueckgabe: Gruppe mit Ursprung am Boden, Blickrichtung (Vorderseite) nach -Z.
export function buildWorld(kind, opts = {}) {
  const M = mats(), g = new THREE.Group();
  if (kind === 'shield') {
    // 1,4 m x 1,1 m Platte mit Sichtschlitz, Rahmen und zwei Standfuessen
    add(g, at(box(1.4, 1.1, 0.06, M.dark), 0, 0.55, 0), at(box(1.4, 0.06, 0.08, M.grey), 0, 1.1, 0), at(box(0.06, 1.1, 0.08, M.grey), -0.7, 0.55, 0), at(box(0.06, 1.1, 0.08, M.grey), 0.7, 0.55, 0),
      at(box(0.56, 0.1, 0.07, M.black), 0, 0.86, 0.004), at(box(1.3, 0.025, 0.075, M.white), 0, 0.28, 0.002));
    for (const x of [-0.5, 0.5]) { const s = box(0.05, 0.05, 0.5, M.grey); s.position.set(x, 0.025, 0.2); g.add(s); const k = box(0.05, 0.34, 0.04, M.grey); k.position.set(x, 0.17, 0.3); k.rotation.x = 0.7; g.add(k); }
    return g;
  }
  const p = buildProp(kind, opts);
  // Hoehe der Unterkante auf den Boden
  const bb = new THREE.Box3().setFromObject(p);
  const out = new THREE.Group();
  p.position.y = -bb.min.y;
  if (kind === 'glow') { p.rotation.z = Math.PI / 2; p.position.y = 0.01; }
  if (kind === 'tknife') { p.rotation.z = Math.PI / 2; p.position.y = 0.012; }
  p.traverse((o) => { if (o.isMesh) o.frustumCulled = true; });      // am Boden darf es aus dem Bild fallen
  out.add(p);
  out.userData.led = p.userData.led || null;
  return out;
}
