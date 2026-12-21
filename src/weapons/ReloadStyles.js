import * as THREE from 'three';

// Eigene Nachlade-Bewegung je Waffe in der Ego-Sicht. Es gibt nur die Clips des AK-Rigs (und der Glock im Pistolen-Rig);
// darauf wird hier aufgebaut: Waffenlage (Kamera-Meter/Radiant), Tempo des Clips, Zusatzbewegung von Verschluss und Magazin.
// Alles haengt am Fortschritt des Clips (0..1), nicht an der Zeit: Tonmarken und Magazinwechsel (weapons.json) bleiben deckungsgleich.
// AK-74M und Glock haben kein Profil und laufen weiter wie vorher (Vergleichsmassstab).
//
// Zeitleiste der AK-Clips (aus den Knochenwerten gemessen):
//   reload       : 0,10-0,45 neues Magazin holen | 0,45-0,55 altes Magazin raus | 0,55-0,70 neues rein | danach Haende zurueck
//   reload_empty : 0,08-0,33 holen | 0,33-0,42 raus | 0,42-0,55 rein | 0,62-0,82 Durchladen (Verschluss bei 0,725) | danach zurueck
// Pistolen-Clips:
//   reload       : 0,23-0,37 Magazin raus | 0,40-0,80 zurueck rein
//   reload_empty : 0,20-0,33 raus | 0,40-0,63 rein | Schlittenfang bei 0,80-0,83
//
// pose-Zeilen: [p, x, y, z, rx, ry, rz, look]
//   x rechts, y hoch, z zur Kamera hin (Meter) | rx + = Muendung hoch, ry + = Muendung nach links, rz + = Waffe kippt nach links (Radiant)
//   look = Blick geht nach unten (0..1, 1 = 3,5 Grad)
// speed-Zeilen: [p, tempo]  (nur das Verhaeltnis zaehlt; wird so normiert, dass die Gesamtdauer genau dur mal heute ist)
// bolt (Verschluss, nur Langwaffen): [p, zurueck in Meter, Griff hoch in Radiant] | rock (Magazin einschwenken): [p, Radiant]

const STYLES = {
  // PP-19: leicht und knapp, alles dicht vor der Brust, schnell. Kaum Kippen, die Muendung bleibt oben.
  pp19: {
    dur: 0.84,
    speed: [[0, 1.2], [0.1, 1.35], [0.42, 1.3], [0.5, 1.05], [0.6, 0.9], [0.72, 1.2], [1, 1.25]],
    speedE: [[0, 1.25], [0.33, 1.3], [0.42, 1.0], [0.55, 0.95], [0.62, 1.4], [0.82, 1.35], [1, 1.2]],
    pose: [[0, 0, 0, 0, 0, 0, 0, 0], [0.12, -0.022, 0.024, 0.018, 0.07, 0.10, 0.10, 0.1], [0.45, -0.030, 0.034, 0.030, 0.09, 0.13, 0.14, 0.16],
      [0.66, -0.028, 0.030, 0.022, 0.14, 0.11, 0.11, 0.14], [0.80, -0.014, 0.014, 0.008, 0.05, 0.05, 0.05, 0.05], [0.9, -0.003, 0.003, 0, 0.01, 0.01, 0.01, 0.01], [0.95, 0, 0, 0, 0, 0, 0, 0]],
    poseE: [[0, 0, 0, 0, 0, 0, 0, 0], [0.1, -0.022, 0.024, 0.018, 0.07, 0.10, 0.10, 0.1], [0.36, -0.030, 0.034, 0.030, 0.09, 0.13, 0.14, 0.16],
      [0.53, -0.028, 0.030, 0.022, 0.14, 0.11, 0.11, 0.14], [0.70, -0.024, 0.028, 0.016, 0.10, 0.06, 0.04, 0.08], [0.84, -0.010, 0.010, 0.005, 0.03, 0.03, 0.03, 0.03], [0.93, 0, 0, 0, 0, 0, 0, 0]],
  },

  // Saiga-12: schweres Magazin. Erst vorn einhaken (Waffe schiebt nach vorn), dann nach hinten einschwenken: deutlicher Ruck, Muendung kippt kurz.
  saiga: {
    dur: 1.10,
    speed: [[0, 0.95], [0.1, 0.9], [0.4, 0.85], [0.52, 0.8], [0.6, 0.85], [0.66, 1.5], [0.74, 1.15], [1, 1.1]],
    speedE: [[0, 0.95], [0.08, 0.9], [0.3, 0.85], [0.4, 0.8], [0.47, 0.8], [0.53, 1.5], [0.6, 1.0], [0.8, 1.1], [1, 1.1]],
    pose: [[0, 0, 0, 0, 0, 0, 0, 0], [0.14, 0.004, -0.004, 0.02, -0.06, 0.04, 0.20, 0.2], [0.45, 0.008, -0.012, 0.03, -0.09, 0.07, 0.30, 0.3],
      [0.57, 0.006, -0.004, -0.014, -0.02, 0.04, 0.26, 0.26], [0.665, 0.004, -0.018, 0.042, -0.13, 0.05, 0.22, 0.3], [0.73, 0.003, -0.004, 0.010, 0.02, 0.03, 0.12, 0.14],
      [0.86, 0, 0, 0.002, -0.01, 0.01, 0.03, 0.03], [0.94, 0, 0, 0, 0, 0, 0, 0]],
    poseE: [[0, 0, 0, 0, 0, 0, 0, 0], [0.1, 0.004, -0.004, 0.02, -0.06, 0.04, 0.20, 0.2], [0.34, 0.008, -0.012, 0.03, -0.09, 0.07, 0.30, 0.3],
      [0.46, 0.006, -0.004, -0.014, -0.02, 0.04, 0.26, 0.26], [0.535, 0.004, -0.018, 0.042, -0.13, 0.05, 0.22, 0.3], [0.60, 0.003, -0.004, 0.010, 0.02, 0.03, 0.12, 0.14],
      [0.72, 0.004, 0.004, 0.012, 0.06, 0.07, 0.06, 0.06], [0.84, 0, 0, 0.002, 0.01, 0.02, 0.02, 0.02], [0.93, 0, 0, 0, 0, 0, 0, 0]],
    rock: [[0.5, 0], [0.57, 0.10], [0.66, -0.06], [0.72, 0]],
    rockE: [[0.4, 0], [0.46, 0.10], [0.535, -0.06], [0.6, 0]],
  },

  // AR-15: ruhig und sauber. Waffe leicht gekippt, Magazin faellt auf den Knopf. Leer: kein Durchladehebel, die Hand schlaegt auf den Verschlussfang.
  ar15: {
    dur: 0.95,
    speed: [[0, 1.05], [0.1, 1.1], [0.4, 1.1], [0.46, 1.0], [0.56, 1.0], [0.66, 1.1], [1, 1.05]],
    speedE: [[0, 1.05], [0.1, 1.1], [0.3, 1.1], [0.38, 1.0], [0.52, 1.0], [0.6, 1.25], [0.72, 1.0], [0.8, 1.35], [1, 1.05]],
    pose: [[0, 0, 0, 0, 0, 0, 0, 0], [0.12, -0.004, 0.004, 0.004, -0.02, 0.03, 0.14, 0.06], [0.44, -0.006, 0.006, 0.006, -0.03, 0.04, 0.20, 0.1],
      [0.50, -0.006, 0.004, 0.012, 0.00, 0.04, 0.20, 0.1], [0.68, -0.005, 0.005, 0.008, -0.02, 0.03, 0.16, 0.08], [0.86, -0.001, 0.001, 0.001, -0.005, 0.005, 0.02, 0.01], [0.94, 0, 0, 0, 0, 0, 0, 0]],
    poseE: [[0, 0, 0, 0, 0, 0, 0, 0], [0.1, -0.004, 0.004, 0.004, -0.02, 0.03, 0.14, 0.06], [0.33, -0.006, 0.006, 0.006, -0.03, 0.04, 0.20, 0.1],
      [0.40, -0.006, 0.004, 0.012, 0.00, 0.04, 0.20, 0.1], [0.55, -0.006, 0.006, 0.006, -0.02, 0.05, 0.12, 0.08], [0.69, -0.008, 0.008, 0.012, 0.02, 0.06, 0.05, 0.05],
      [0.75, -0.010, 0.006, 0.022, 0.05, 0.05, 0.04, 0.04], [0.84, -0.002, 0.002, 0.004, 0.005, 0.01, 0.01, 0.01], [0.93, 0, 0, 0, 0, 0, 0, 0]],
  },

  // RPK-16: schwer und langsam. Die Waffe sackt ab, das grosse Magazin schlaegt beim Einsetzen spuerbar durch.
  rpk16: {
    dur: 1.08,
    speed: [[0, 0.95], [0.1, 0.85], [0.4, 0.85], [0.5, 0.8], [0.6, 0.8], [0.68, 1.0], [0.76, 1.3], [1, 1.2]],
    speedE: [[0, 0.95], [0.08, 0.85], [0.3, 0.85], [0.4, 0.8], [0.5, 0.8], [0.56, 1.0], [0.66, 1.1], [0.82, 1.25], [1, 1.2]],
    pose: [[0, 0, 0, 0, 0, 0, 0, 0], [0.12, 0, -0.014, 0.010, -0.06, 0.03, 0.20, 0.2], [0.45, 0.004, -0.024, 0.016, -0.10, 0.05, 0.26, 0.34],
      [0.60, 0.004, -0.028, 0.020, -0.12, 0.05, 0.24, 0.38], [0.68, 0.003, -0.044, 0.036, -0.15, 0.05, 0.20, 0.42], [0.78, 0.002, -0.024, 0.016, -0.08, 0.03, 0.12, 0.26],
      [0.90, 0, -0.005, 0.003, -0.02, 0.01, 0.03, 0.05], [0.96, 0, 0, 0, 0, 0, 0, 0]],
    poseE: [[0, 0, 0, 0, 0, 0, 0, 0], [0.1, 0, -0.014, 0.010, -0.06, 0.03, 0.20, 0.2], [0.34, 0.004, -0.024, 0.016, -0.10, 0.05, 0.26, 0.34],
      [0.48, 0.004, -0.028, 0.020, -0.12, 0.05, 0.24, 0.38], [0.565, 0.003, -0.044, 0.036, -0.15, 0.05, 0.20, 0.42], [0.66, 0.003, -0.030, 0.020, -0.09, 0.06, 0.12, 0.28],
      [0.76, 0.002, -0.024, 0.018, -0.08, 0.09, 0.05, 0.22], [0.88, 0, -0.005, 0.003, -0.02, 0.01, 0.02, 0.04], [0.95, 0, 0, 0, 0, 0, 0, 0]],
    rock: [[0.58, 0], [0.65, 0.06], [0.74, 0]],
    rockE: [[0.46, 0], [0.54, 0.06], [0.62, 0]],
  },

  // SV-98: ruhig und kaum gekippt, Waffe bleibt fast stehen. Leer: danach Kammerstengel hoch, zurueck, vor, runter.
  sv98: {
    dur: 1.08,
    speed: [[0, 1], [0.1, 0.95], [0.4, 0.9], [0.55, 0.9], [0.7, 1.0], [1, 1.1]],
    speedE: [[0, 1], [0.1, 0.95], [0.3, 0.9], [0.5, 0.9], [0.6, 0.85], [0.66, 0.8], [0.8, 0.85], [0.9, 1.1], [1, 1.1]],
    pose: [[0, 0, 0, 0, 0, 0, 0, 0], [0.15, 0.002, -0.006, 0.006, -0.025, 0.02, 0.07, 0.08], [0.5, 0.003, -0.010, 0.010, -0.04, 0.03, 0.10, 0.12],
      [0.68, 0.002, -0.012, 0.012, -0.045, 0.03, 0.09, 0.11], [0.86, 0, -0.002, 0.002, -0.01, 0.005, 0.02, 0.02], [0.94, 0, 0, 0, 0, 0, 0, 0]],
    poseE: [[0, 0, 0, 0, 0, 0, 0, 0], [0.12, 0.002, -0.006, 0.006, -0.025, 0.02, 0.07, 0.08], [0.4, 0.003, -0.010, 0.010, -0.04, 0.03, 0.10, 0.12],
      [0.56, 0.003, -0.010, 0.010, -0.04, 0.03, 0.10, 0.10], [0.68, 0.002, -0.006, 0.006, -0.03, 0.05, -0.05, 0.08], [0.80, 0.002, -0.006, 0.006, -0.03, 0.04, -0.04, 0.08],
      [0.88, 0, -0.002, 0.002, -0.01, 0.01, 0.0, 0.02], [0.94, 0, 0, 0, 0, 0, 0, 0]],
    boltE: [[0.60, 0, 0], [0.65, 0, 0.9], [0.72, 0.07, 0.9], [0.745, 0.07, 0.9], [0.79, 0, 0.9], [0.83, 0, 0], [0.88, 0, 0]],
  },

  // Desert Eagle: Muendung hoch, wuchtig. Magazin raus mit hochgerissener Waffe, beim Einsetzen und am Schlittenfang ein harter Ruck.
  deagle: {
    dur: 1.06,
    speed: [[0, 1.0], [0.2, 1.1], [0.4, 1.05], [0.6, 0.9], [0.7, 0.9], [0.76, 1.3], [1, 1.1]],
    speedE: [[0, 1.0], [0.18, 1.1], [0.4, 1.0], [0.55, 0.9], [0.63, 1.1], [0.78, 1.0], [0.84, 1.4], [1, 1.1]],
    pose: [[0, 0, 0, 0, 0, 0, 0, 0], [0.14, 0, 0.012, 0.012, 0.11, -0.02, 0.06, 0], [0.30, 0, 0.02, 0.02, 0.20, -0.03, 0.08, 0.05],
      [0.45, 0, 0.018, 0.018, 0.16, -0.02, 0.08, 0.05], [0.62, 0, 0.012, 0.012, 0.11, -0.01, 0.05, 0.04], [0.74, 0, -0.002, 0.030, 0.06, 0, 0, 0],
      [0.82, 0, 0, 0.006, 0.01, 0, 0, 0], [0.92, 0, 0, 0, 0, 0, 0, 0]],
    poseE: [[0, 0, 0, 0, 0, 0, 0, 0], [0.12, 0, 0.012, 0.012, 0.11, -0.02, 0.06, 0], [0.27, 0, 0.02, 0.02, 0.20, -0.03, 0.08, 0.05],
      [0.50, 0, 0.018, 0.018, 0.16, -0.02, 0.08, 0.05], [0.62, 0, 0.002, 0.030, 0.07, 0, 0.02, 0.02], [0.76, 0, 0.012, 0.014, 0.10, -0.01, 0.03, 0.03],
      [0.83, 0, 0.004, 0.026, 0.16, 0, 0, 0], [0.90, 0, 0, 0.004, 0.02, 0, 0, 0], [0.94, 0, 0, 0, 0, 0, 0, 0]],
  },
};

// ------------------------------------------------------------------ Kurven
// Hermite-Kurve durch Schluesselbilder (Zeile = [p, werte...]); Steigung null an Gipfeln und Raendern: keine Ueberschwinger, weiche Ruhepunkte.
class Curve {
  constructor(keys) {
    this.k = keys;
    this.n = keys[0].length - 1;
    this.m = keys.map((r, i) => r.slice(1).map((v, c) => {
      if (i === 0 || i === keys.length - 1) return 0;
      const a = v - keys[i - 1][c + 1], b = keys[i + 1][c + 1] - v;
      if (a * b <= 0) return 0;
      return (keys[i + 1][c + 1] - keys[i - 1][c + 1]) / (keys[i + 1][0] - keys[i - 1][0]);
    }));
    this.i = 0;
  }
  // Wert an der Stelle p; out = Feld mit n Werten (wird wiederverwendet)
  at(p, out) {
    const K = this.k, n = K.length;
    if (p <= K[0][0]) { for (let c = 0; c < this.n; c++) out[c] = K[0][c + 1]; return out; }
    if (p >= K[n - 1][0]) { for (let c = 0; c < this.n; c++) out[c] = K[n - 1][c + 1]; return out; }
    let i = this.i;
    if (!(K[i][0] <= p && p < K[i + 1][0])) { i = 0; while (K[i + 1][0] <= p) i++; this.i = i; }
    const p0 = K[i][0], h = K[i + 1][0] - p0, t = (p - p0) / h, t2 = t * t, t3 = t2 * t;
    const h00 = 2 * t3 - 3 * t2 + 1, h10 = t3 - 2 * t2 + t, h01 = -2 * t3 + 3 * t2, h11 = t3 - t2;
    for (let c = 0; c < this.n; c++) out[c] = h00 * K[i][c + 1] + h10 * h * this.m[i][c] + h01 * K[i + 1][c + 1] + h11 * h * this.m[i + 1][c];
    return out;
  }
}

// Tempo-Kurve, so normiert, dass die Gesamtdauer des Clips genau dur mal der bisherigen ist (Faktor ist das Tempo gegenueber vorher)
class Tempo {
  constructor(keys, dur) {
    this.c = new Curve(keys);
    this.o = [0];
    let sum = 0;
    const N = 200;
    for (let i = 0; i < N; i++) sum += 1 / Math.max(0.05, this.c.at((i + 0.5) / N, this.o)[0]);
    this.f = (sum / N) / dur;
  }
  at(p) { return Math.max(0.05, this.c.at(p, this.o)[0]) * this.f; }
}

class Style {
  constructor(id, d) {
    this.id = id;
    this.dur = d.dur;
    this.tempo = [new Tempo(d.speed, d.dur), new Tempo(d.speedE || d.speed, d.dur)];
    this.pose = [new Curve(d.pose), new Curve(d.poseE || d.pose)];
    this.rock = [d.rock ? new Curve(d.rock) : null, d.rockE ? new Curve(d.rockE) : null];
    this.bolt = [d.bolt ? new Curve(d.bolt) : null, d.boltE ? new Curve(d.boltE) : null];
    this.bones = !!(d.rock || d.rockE || d.bolt || d.boltE);
    this.tmp = [0, 0, 0, 0, 0, 0, 0];
    this.t2 = [0, 0];
    this.alt = false;       // kein zweiter Magazinwechsel-Clip (reload_var2): die Zeitleiste oben gilt nur fuer den ersten
  }
  speed(p, empty) { return this.tempo[empty ? 1 : 0].at(p); }
  // Waffenlage bei Fortschritt p (Feld wird wiederverwendet)
  poseAt(p, empty, out) { return this.pose[empty ? 1 : 0].at(p, out); }
}

const _cache = {};
// Profil einer Waffe oder null (AK-74M, Glock: unveraendert)
export function reloadStyle(id) {
  if (!STYLES[id]) return null;
  return _cache[id] || (_cache[id] = new Style(id, STYLES[id]));
}

// ------------------------------------------------------------------ Knochen
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _ax = new THREE.Vector3();
const AXES = { mag2: /^Pmag2/, bolt: /^Rif/ };

// Knochen um rigUnits in Richtung dirRig (Rig-Raum) verschieben, nachdem der Clip gelaufen ist
function moveBone(vm, bone, dirRig, rigUnits) {
  _b.copy(dirRig).multiplyScalar(rigUnits).applyMatrix4(vm.root.matrixWorld).sub(_c.setFromMatrixPosition(vm.root.matrixWorld));
  bone.getWorldPosition(_a).add(_b);
  bone.parent.worldToLocal(_a);
  bone.position.copy(_a);
}

// Der Mixer schreibt einen Knochen nur neu, wenn sich sein Clip-Wert aendert. Darum merken wir uns den Clip-Wert (pos/quat) und stellen ihn
// vor jeder Zusatzbewegung wieder her, sonst wuerde sie sich Bild fuer Bild aufaddieren. lp/lq = was wir zuletzt hingeschrieben haben.
function begin(vm, bone) {
  const S = vm.rlState || (vm.rlState = new Map());
  let s = S.get(bone);
  if (!s) { s = { bone, pos: new THREE.Vector3(), quat: new THREE.Quaternion(), lp: new THREE.Vector3(), lq: new THREE.Quaternion(), on: false }; S.set(bone, s); }
  if (s.on && bone.position.equals(s.lp)) bone.position.copy(s.pos); else s.pos.copy(bone.position);
  if (s.on && bone.quaternion.equals(s.lq)) bone.quaternion.copy(s.quat); else s.quat.copy(bone.quaternion);
  s.on = true;
  return s;
}
function done(s) { s.lp.copy(s.bone.position); s.lq.copy(s.bone.quaternion); }

// Zusatzbewegung zuruecknehmen (Nachladen vorbei oder abgebrochen)
export function releaseBones(vm) {
  if (!vm.rlState) return;
  for (const s of vm.rlState.values()) {
    if (!s.on) continue;
    if (s.bone.position.equals(s.lp)) s.bone.position.copy(s.pos);
    if (s.bone.quaternion.equals(s.lq)) s.bone.quaternion.copy(s.quat);
    s.on = false;
  }
}

// Zusatzbewegung von Verschluss (bolt) und Magazin-Einschwenken (rock), nach dem Clip, vor dem Bild. Nur Langwaffen mit rigFrame.
export function applyBones(st, vm, p, empty) {
  const F = vm.rigFrame;
  if (!st || !st.bones || !F) return;
  const bk = vm.rlBones || (vm.rlBones = { mag2: vm.findBone((n) => AXES.mag2.test(n) && !/end/i.test(n)), bolt: vm.findBone((n) => AXES.bolt.test(n) && !/end/i.test(n)) });
  const e = empty ? 1 : 0;
  const bc = st.bolt[e], rc = st.rock[e];
  if (!(bc || rc)) return;
  vm.root.updateMatrixWorld(true);
  if (bc && bk.bolt) {
    const s = begin(vm, bk.bolt);
    const v = bc.at(p, st.t2);
    if (v[0] > 1e-4) moveBone(vm, bk.bolt, _ax.copy(F.L).negate(), v[0] * (vm.rigPerM || F.k || 1));
    if (Math.abs(v[1]) > 1e-4) vm.rotateBoneRig(bk.bolt, F.L, v[1]);
    done(s);
  }
  if (rc && bk.mag2) {
    const s = begin(vm, bk.mag2);
    const v = rc.at(p, st.t2);
    if (Math.abs(v[0]) > 1e-4) vm.rotateBoneRig(bk.mag2, F.R, v[0]);
    done(s);
  }
}
