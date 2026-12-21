// Selbst erzeugte Klaenge fuer die Zusatz-Gegenstaende (reine Rechnerei, keine Aufnahmen, keine Lizenzfragen).
// Wie src/world/LifeSound.js: Name -> [Abtastrate, Erzeuger, Varianten]. Die Puffer entstehen beim ersten Bedarf (oder im Voraus mit warm()).
const TAU = Math.PI * 2;
const rnd = (a = 0, b = 1) => a + Math.random() * (b - a);
const a2 = (f, sr) => 1 - Math.exp(-TAU * f / sr);
function lowpass(d, a) { let y = 0; for (let i = 0; i < d.length; i++) { y += a * (d[i] - y); d[i] = y; } return d; }
function highpass(d, a) { let y = 0; for (let i = 0; i < d.length; i++) { y += a * (d[i] - y); d[i] -= y; } return d; }
function norm(d, peak = 0.9) { let m = 1e-6; for (let i = 0; i < d.length; i++) m = Math.max(m, Math.abs(d[i])); const k = peak / m; for (let i = 0; i < d.length; i++) d[i] *= k; return d; }
const noise = () => Math.random() * 2 - 1;

// Splint ziehen: kurzes Metall-Klicken, dann heller Ping
function pin(sr) {
  const len = Math.floor(sr * 0.22), d = new Float32Array(len);
  for (let i = 0; i < sr * 0.012; i++) d[i] += noise() * (1 - i / (sr * 0.012)) * 0.7;
  const s = Math.floor(sr * 0.05);
  for (let i = 0; i + s < len; i++) { const t = i / sr; d[s + i] += (Math.sin(TAU * 3100 * t) * 0.5 + Math.sin(TAU * 4700 * t) * 0.3) * Math.exp(-t * 28); }
  return norm(d, 0.7);
}
// Hebel springt ab: "pling"
function lever(sr) {
  const len = Math.floor(sr * 0.3), d = new Float32Array(len);
  for (let i = 0; i < len; i++) { const t = i / sr; d[i] = (Math.sin(TAU * 2200 * t) * 0.6 + Math.sin(TAU * 3380 * t) * 0.35 + Math.sin(TAU * 5200 * t) * 0.15) * Math.exp(-t * 16) * Math.min(1, i / (sr * 0.001)); }
  return norm(d, 0.6);
}
// dumpfer Knall: Rauch- und Koederdose zuendet
function pop(sr) {
  const len = Math.floor(sr * 0.5), d = new Float32Array(len);
  for (let i = 0; i < len; i++) { const t = i / sr; d[i] = Math.sin(TAU * (90 - 60 * t) * t) * Math.exp(-t * 14) * 0.9 + noise() * Math.exp(-t * 30) * 0.7; }
  lowpass(d, a2(1800, sr));
  return norm(d, 0.9);
}
// Zischen der Rauchgranate: Rauschen mit Hoehen, das ueber ~6 s langsam leiser wird
function hiss(sr) {
  const len = Math.floor(sr * 6.5), d = new Float32Array(len);
  for (let i = 0; i < len; i++) { const t = i / sr; const env = Math.min(1, t / 0.08) * Math.exp(-t * 0.42) * (0.75 + 0.25 * Math.sin(t * 7.1)); d[i] = noise() * env; }
  highpass(d, a2(900, sr)); lowpass(d, a2(7200, sr));
  return norm(d, 0.55);
}
// Entladung: knisternde Blitze, 100-Hz-Brummen, helle Lichtbogen-Schlaege
function zap(sr) {
  const len = Math.floor(sr * 1.3), d = new Float32Array(len);
  for (let i = 0; i < len; i++) { const t = i / sr; d[i] += Math.sin(TAU * 100 * t) * 0.22 * Math.exp(-t * 2.2) + Math.sin(TAU * 220 * t) * 0.1 * Math.exp(-t * 3); }
  const bursts = 28;
  for (let b = 0; b < bursts; b++) {
    const at = Math.floor(Math.pow(Math.random(), 1.4) * sr * 1.0), n = Math.floor(sr * rnd(0.004, 0.03)), amp = rnd(0.25, 1) * (1 - at / len);
    for (let i = 0; i < n && at + i < len; i++) d[at + i] += noise() * amp * (1 - i / n);
  }
  for (let i = 0; i < sr * 0.02; i++) d[i] += noise() * (1 - i / (sr * 0.02)) * 1.2;       // erster Schlag
  highpass(d, a2(300, sr));
  return norm(d, 0.85);
}
// Blendgranate: trockener, sehr lauter Knall mit hellem Zischen
function bang(sr) {
  const len = Math.floor(sr * 0.9), d = new Float32Array(len);
  for (let i = 0; i < len; i++) { const t = i / sr; d[i] = noise() * Math.exp(-t * 9) + Math.sin(TAU * 60 * t) * Math.exp(-t * 7) * 0.6; }
  for (let i = 0; i < sr * 0.004; i++) d[i] *= 1.8;
  return norm(lowpass(d, a2(9000, sr)), 0.95);
}
// Pfeifen im Ohr (leise Folge nach dem Knall), 2,8 s
function ring(sr) {
  const len = Math.floor(sr * 3.2), d = new Float32Array(len);
  for (let i = 0; i < len; i++) { const t = i / sr; d[i] = (Math.sin(TAU * 5300 * t) * 0.55 + Math.sin(TAU * 7600 * t) * 0.22 + Math.sin(TAU * 3900 * t) * 0.18) * Math.min(1, t / 0.05) * Math.exp(-t * 0.9); }
  return norm(d, 0.5);
}
// Aufprall / Ablegen: dumpfes Poltern
function thud(sr) {
  const len = Math.floor(sr * 0.3), d = new Float32Array(len);
  for (let i = 0; i < len; i++) { const t = i / sr; d[i] = Math.sin(TAU * (120 - 60 * t) * t) * Math.exp(-t * 22) + noise() * Math.exp(-t * 60) * 0.5; }
  return norm(lowpass(d, a2(1200, sr)), 0.8);
}
// Messer steckt in Holz/Beton: kurzes "tock" mit Nachschwingen
function stick(sr) {
  const len = Math.floor(sr * 0.35), d = new Float32Array(len);
  for (let i = 0; i < len; i++) { const t = i / sr; d[i] = Math.sin(TAU * 1700 * t) * Math.exp(-t * 55) * 0.6 + Math.sin(TAU * 310 * t) * Math.exp(-t * 28) * 0.7 + noise() * Math.exp(-t * 120) * 0.4; }
  return norm(d, 0.85);
}
// Piepton des Bewegungsmelders: zwei kurze Toene
function beep(sr) {
  const len = Math.floor(sr * 0.26), d = new Float32Array(len);
  for (const [at, f] of [[0, 1760], [0.12, 2349]]) { const s = Math.floor(at * sr), n = Math.floor(sr * 0.08); for (let i = 0; i < n && s + i < len; i++) d[s + i] += Math.sin(TAU * f * i / sr) * Math.min(1, i / (sr * 0.004)) * Math.exp(-i / (n * 0.7)) * 0.6; }
  return norm(d, 0.5);
}
// Leuchtstab knicken: helles Knacken, kurzes Knistern
function crack(sr) {
  const len = Math.floor(sr * 0.3), d = new Float32Array(len);
  for (let c = 0; c < 6; c++) { const at = Math.floor(rnd(0, 0.06) * sr), n = Math.floor(sr * rnd(0.002, 0.01)); for (let i = 0; i < n; i++) d[at + i] += noise() * (1 - i / n) * rnd(0.4, 1); }
  for (let i = 0; i < len; i++) { const t = i / sr; d[i] += Math.sin(TAU * 2600 * t) * Math.exp(-t * 80) * 0.5; }
  return norm(highpass(d, a2(700, sr)), 0.7);
}
// Schild klappt auf: zwei harte Metallschlaege
function clack(sr) {
  const len = Math.floor(sr * 0.5), d = new Float32Array(len);
  for (const at of [0, 0.14]) { const s = Math.floor(at * sr); for (let i = 0; s + i < len; i++) { const t = i / sr; d[s + i] += (Math.sin(TAU * 900 * t) * 0.5 + Math.sin(TAU * 2300 * t) * 0.35 + noise() * 0.4 * Math.exp(-t * 200)) * Math.exp(-t * 26); } }
  return norm(d, 0.8);
}
// Wurfmesser / Granate fliegt: Luftzug
function whoosh(sr) {
  const len = Math.floor(sr * 0.32), d = new Float32Array(len);
  for (let i = 0; i < len; i++) { const t = i / len; d[i] = noise() * Math.sin(Math.PI * t) ** 2; }
  return norm(lowpass(highpass(d, a2(400, sr)), a2(3800, sr)), 0.5);
}
// Stich: kurzes Klicken und Zischen der Spritze
function inject(sr) {
  const len = Math.floor(sr * 0.5), d = new Float32Array(len);
  for (let i = 0; i < sr * 0.01; i++) d[i] += noise() * (1 - i / (sr * 0.01));
  const s = Math.floor(sr * 0.05);
  for (let i = 0; s + i < len; i++) { const t = i / sr; d[s + i] += noise() * Math.exp(-t * 7) * 0.35; }
  return norm(highpass(d, a2(1200, sr)), 0.6);
}

export const GEAR_SOUNDS = {
  pin: [32000, pin, 3], lever: [32000, lever, 2], pop: [22050, pop, 3], hiss: [32000, hiss, 2], zap: [32000, zap, 3], bang: [32000, bang, 2], ring: [22050, ring, 1],
  thud: [22050, thud, 3], stick: [32000, stick, 3], beep: [32000, beep, 1], crack: [32000, crack, 2], clack: [32000, clack, 2], whoosh: [22050, whoosh, 3], inject: [32000, inject, 2],
};

export class GearSounds {
  constructor(audio) { this.audio = audio; this.bufs = new Map(); this.queue = Object.keys(GEAR_SOUNDS); }
  get ready() { return !!(this.audio && this.audio.ctx); }
  make(name) {
    if (this.bufs.has(name) || !GEAR_SOUNDS[name] || !this.ready) return this.bufs.get(name);
    const [sr, gen, n] = GEAR_SOUNDS[name], list = [];
    for (let i = 0; i < n; i++) {
      const data = gen(sr);
      const b = this.audio.ctx.createBuffer(1, data.length, sr);
      b.copyToChannel(data, 0);
      list.push(b);
    }
    this.bufs.set(name, list);
    return list;
  }
  warm() { for (const k of this.queue) this.make(k); this.queue = []; }
  pick(name) { const l = this.make(name); return l && l.length ? l[Math.floor(Math.random() * l.length)] : null; }
  // opts wie AudioSystem.play (pos, volume, maxDist, rate ...)
  play(name, opts = {}) {
    const buffer = this.pick(name);
    if (!buffer || !this.audio.play) return null;
    return this.audio.play('gear_' + name, { reverb: 0.12, ...opts, buffer });
  }
}
