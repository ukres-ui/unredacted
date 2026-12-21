// Selbst erzeugte Klaenge fuer die lebendige Welt (src/world/Life.js): Taubengurren, Fluegelschlag, Glas, Krähen, Sirene,
// Hubschrauber, Donner, Radio-Musik, Autoalarm, Tropfen, Zischen, Fernseher-Gemurmel ... Alles Rechnerei, keine Aufnahmen
// (keine Lizenzfragen). Jeder Klang entsteht erst beim ersten Bedarf bzw. im Leerlauf (ein Klang pro Bild).
const TAU = Math.PI * 2;
const rnd = (a = 0, b = 1) => a + Math.random() * (b - a);

// Einpol-Tiefpass (in place)
function lowpass(d, a) { let y = 0; for (let i = 0; i < d.length; i++) { y += a * (d[i] - y); d[i] = y; } return d; }
function highpass(d, a) { let y = 0; for (let i = 0; i < d.length; i++) { y += a * (d[i] - y); d[i] -= y; } return d; }
function norm(d, peak = 0.9) { let m = 1e-6; for (let i = 0; i < d.length; i++) m = Math.max(m, Math.abs(d[i])); const k = peak / m; for (let i = 0; i < d.length; i++) d[i] *= k; return d; }
const a2 = (f, sr) => 1 - Math.exp(-TAU * f / sr);      // Grenzfrequenz -> Filterfaktor

// Taubengurren: "hrr-ruuuh": kurzer Anlauf, langer Ton mit Vibrato, abfallender Schluss
function coo(sr) {
  const len = Math.floor(sr * rnd(0.85, 1.15)), d = new Float32Array(len);
  const base = rnd(330, 420);
  let ph = 0;
  for (let i = 0; i < len; i++) {
    const t = i / sr, T = len / sr;
    let f, amp;
    if (t < 0.16) { f = base * 0.82; amp = 0.45 * Math.min(1, t / 0.03) * (1 - (t / 0.16) * 0.5); }
    else if (t < T * 0.72) { const k = (t - 0.16) / (T * 0.72 - 0.16); f = base * (1.1 - 0.12 * k) + 11 * Math.sin(TAU * 6.5 * t) * Math.min(1, k * 4); amp = Math.min(1, (t - 0.16) / 0.05) * (1 - 0.25 * k); }
    else { const k = (t - T * 0.72) / (T * 0.28); f = base * (0.98 - 0.25 * k); amp = 0.75 * (1 - k) * (1 - k); }
    ph += TAU * f / sr;
    let s = 0;
    for (let h = 1; h <= 5; h++) s += Math.sin(ph * h) / (h * h * 0.6);
    d[i] = s * amp * (0.9 + 0.1 * Math.sin(TAU * 38 * t));
  }
  lowpass(d, a2(1700, sr));
  return norm(d, 0.7);
}

// Fluegelschlag beim Auffliegen: schnelle, weiche Luftstoesse
function flap(sr, n = 9) {
  const len = Math.floor(sr * (0.1 * n + 0.35)), d = new Float32Array(len);
  let t0 = 0;
  for (let k = 0; k < n; k++) {
    const g = (1 - k / (n * 1.15)) * rnd(0.7, 1);
    const at = Math.floor(t0 * sr), dur = Math.floor(sr * 0.06);
    for (let i = 0; i < dur && at + i < len; i++) {
      const e = Math.sin(Math.PI * i / dur) ** 2;
      d[at + i] += (Math.random() * 2 - 1) * e * g * 0.8 + Math.sin(TAU * 140 * i / sr) * e * g * 0.25;
    }
    t0 += rnd(0.065, 0.1);
  }
  highpass(d, a2(500, sr)); lowpass(d, a2(4200, sr));
  return norm(d, 0.75);
}

// Glas zerspringt: Knall, dann viele Splitter, die klirren und nachklingen
function glass(sr, big = true) {
  const T = big ? 1.7 : 1.1, len = Math.floor(sr * T), d = new Float32Array(len);
  for (let i = 0; i < sr * 0.012; i++) d[i] += (Math.random() * 2 - 1) * (1 - i / (sr * 0.012));
  const clicks = big ? 120 : 70;
  for (let c = 0; c < clicks; c++) {
    const at = Math.floor(Math.pow(Math.random(), 1.8) * len * (big ? 0.55 : 0.5));
    const f = rnd(big ? 1800 : 1400, big ? 9500 : 7000), amp = rnd(0.1, 0.55) * (1 - at / len * 0.6), dec = sr * rnd(0.004, 0.03);
    for (let i = 0; i < dec * 6 && at + i < len; i++) d[at + i] += Math.sin(TAU * f * i / sr) * amp * Math.exp(-i / dec);
  }
  const ring = big ? 14 : 9;
  for (let c = 0; c < ring; c++) {
    const at = Math.floor(rnd(0.15, T * 0.85) * sr), f = rnd(2600, 8200), amp = rnd(0.05, 0.22), dec = sr * rnd(0.05, 0.16);
    for (let i = 0; i < dec * 5 && at + i < len; i++) d[at + i] += Math.sin(TAU * f * i / sr) * amp * Math.exp(-i / dec);
  }
  const n = new Float32Array(len);
  for (let i = 0; i < len; i++) n[i] = (Math.random() * 2 - 1) * Math.exp(-i / (sr * 0.18)) * 0.25;
  highpass(n, a2(3000, sr));
  for (let i = 0; i < len; i++) d[i] += n[i];
  if (!big) for (let i = 0; i < sr * 0.04; i++) d[i] += Math.sin(TAU * 220 * i / sr) * Math.exp(-i / (sr * 0.012)) * 0.5;   // dumpfer Flaschenknall
  return norm(d, 0.85);
}

// Krähe: raues, absteigendes "kraah" (2 bis 3 Mal)
function caw(sr) {
  const n = 2 + Math.floor(Math.random() * 2), len = Math.floor(sr * (0.34 * n + 0.1)), d = new Float32Array(len);
  for (let k = 0; k < n; k++) {
    const at = Math.floor(k * 0.34 * sr), dur = Math.floor(sr * rnd(0.22, 0.3)), f0 = rnd(520, 640);
    let ph = 0;
    for (let i = 0; i < dur && at + i < len; i++) {
      const t = i / dur, f = f0 * (1 - 0.3 * t) * (1 + 0.02 * Math.sin(i * 0.02));
      ph += TAU * f / sr;
      let s = 0;
      for (let h = 1; h <= 16; h++) { const fr = f * h; s += Math.sin(ph * h + h) * (Math.exp(-(((fr - 1300) / 800) ** 2)) + 0.12 / h); }
      const env = Math.min(1, i / (sr * 0.012)) * (1 - t) ** 0.8;
      d[at + i] += s * env * (0.65 + 0.35 * Math.sin(TAU * 72 * i / sr));
    }
  }
  return norm(lowpass(d, a2(5000, sr)), 0.7);
}

// Donner: Knacken, dann tiefes, langes Grollen
function thunder(sr) {
  const T = 6.5, len = Math.floor(sr * T), d = new Float32Array(len);
  for (let i = 0; i < sr * 0.25; i++) d[i] += (Math.random() * 2 - 1) * Math.exp(-i / (sr * 0.05));
  for (let b = 0; b < 7; b++) {
    const at = Math.floor(rnd(0.05, 2.6) * sr), dec = sr * rnd(0.5, 1.8), g = rnd(0.4, 1) * (1 - at / len);
    for (let i = 0; i < dec * 4 && at + i < len; i++) d[at + i] += (Math.random() * 2 - 1) * Math.exp(-i / dec) * g;
  }
  lowpass(d, a2(520, sr)); lowpass(d, a2(380, sr));
  for (let i = 0; i < len; i++) d[i] *= Math.min(1, i / (sr * 0.02)) * (0.8 + 0.2 * Math.sin(TAU * 7 * i / sr));
  return norm(d, 0.9);
}

// ferne Sirene (Tatü-Tata, zwei Toene) ueber 8 s, ein- und ausgeblendet
function siren(sr) {
  const T = 8, len = Math.floor(sr * T), d = new Float32Array(len);
  let ph = 0;
  for (let i = 0; i < len; i++) {
    const t = i / sr, f = (Math.floor(t / 0.95) % 2) ? 580 : 435;
    ph += TAU * f / sr;
    const env = Math.min(1, t / 2) * Math.min(1, (T - t) / 2.5);
    d[i] = (Math.sin(ph) + 0.4 * Math.sin(ph * 2) + 0.22 * Math.sin(ph * 3) + 0.1 * Math.sin(ph * 5)) * env;
  }
  lowpass(d, a2(2400, sr));
  return norm(d, 0.7);
}

// ferner Hubschrauber: Rotorschlag (ca. 11 Hz) + Turbinenbrummen
function heli(sr) {
  const T = 12, len = Math.floor(sr * T), d = new Float32Array(len), n = new Float32Array(len);
  for (let i = 0; i < len; i++) n[i] = Math.random() * 2 - 1;
  lowpass(n, a2(700, sr));
  for (let i = 0; i < len; i++) {
    const t = i / sr, ch = Math.max(0, Math.sin(TAU * 10.8 * t)) ** 3;
    const env = Math.min(1, t / 4) * Math.min(1, (T - t) / 5);
    d[i] = (n[i] * (0.25 + 1.2 * ch) + Math.sin(TAU * 86 * t) * 0.25 + Math.sin(TAU * 172 * t) * 0.12 + Math.sin(TAU * 54 * t) * 0.1 * (0.5 + 0.5 * Math.sin(TAU * 0.7 * t))) * env;
  }
  return norm(lowpass(d, a2(900, sr)), 0.8);
}

// Radio: kleine, schnarrende Musik (Am - F - G), Schleife 12 s, wie aus einem alten Lautsprecher
function radio(sr) {
  const bpm = 120, beat = 60 / bpm, T = 24 * beat, len = Math.floor(sr * T), d = new Float32Array(len);
  const nf = (m) => 440 * Math.pow(2, (m - 69) / 12);
  const chords = [[57, 60, 64], [53, 57, 60], [55, 59, 62]];       // Am, F, G (je 8 Schlaege)
  const roots = [45, 41, 43];
  const mel = [81, 0, 76, 79, 81, 0, 84, 81, 79, 0, 76, 74, 76, 0, 72, 0, 74, 76, 79, 0, 77, 76, 74, 0, 71, 0, 74, 0, 79, 0, 76, 0, 72, 74, 76, 77, 79, 0, 0, 0, 71, 74, 79, 0, 78, 0, 74, 0];
  const note = (at, dur, f, kind, amp) => {
    const s0 = Math.floor(at * sr), n = Math.floor(dur * sr);
    let ph = 0;
    for (let i = 0; i < n && s0 + i < len; i++) {
      ph += f / sr;
      const fr = ph % 1;
      let v = kind === 'sq' ? (fr < 0.28 ? 1 : -1) : kind === 'tri' ? (Math.abs(fr * 4 - 2) - 1) : Math.sin(TAU * fr);
      const env = Math.min(1, i / (sr * 0.006)) * Math.exp(-i / (n * 0.55));
      d[s0 + i] += v * env * amp;
    }
  };
  for (let b = 0; b < 24; b++) {
    const ci = Math.floor(b / 8), t = b * beat;
    if (b % 2 === 0) note(t, beat * 1.7, nf(roots[ci]), 'tri', 0.35);
    for (const m of chords[ci]) note(t + beat * 0.5, beat * 0.4, nf(m + 12), 'sq', 0.07);
  }
  for (let i = 0; i < mel.length; i++) if (mel[i]) note(i * beat * 0.5, beat * 0.55, nf(mel[i]), 'sq', 0.16);
  // Lautsprecher: Bass weg, Hoehen weg, Rauschen und Knistern
  highpass(d, a2(380, sr)); lowpass(d, a2(3200, sr));
  for (let i = 0; i < len; i++) { d[i] = Math.tanh(d[i] * 2.4) * 0.5 + (Math.random() * 2 - 1) * 0.02; if (Math.random() < 0.0004) d[i] += (Math.random() - 0.5) * 0.5; }
  return norm(d, 0.7);
}

// Autoalarm: auf- und abschwellende Hupe, 4 s Schleife
function carAlarm(sr) {
  const T = 4, len = Math.floor(sr * T), d = new Float32Array(len);
  let ph = 0;
  for (let i = 0; i < len; i++) {
    const t = i / sr, k = (t % 0.5) / 0.5, f = 720 * Math.pow(2.1, k);
    ph += TAU * f / sr;
    d[i] = (Math.sign(Math.sin(ph)) * 0.5 + Math.sin(ph) * 0.5 + Math.sin(ph * 3) * 0.15) * (k < 0.04 ? k / 0.04 : 1) * (k > 0.96 ? (1 - k) / 0.04 : 1);
  }
  return norm(lowpass(d, a2(4200, sr)), 0.75);
}

// Fernseher: dumpfes Stimmengemurmel (Selbstlaute mit Formanten), 9 s Schleife, niedrige Abtastrate genuegt
function tv(sr) {
  const T = 9, len = Math.floor(sr * T), d = new Float32Array(len);
  const V = [[730, 1090], [530, 1840], [270, 2290], [570, 840], [300, 870], [660, 1720]];
  const g = (f, F, bw) => 1 / (1 + ((f - F) / bw) ** 2);
  let t = 0.1;
  while (t < T - 0.4) {
    const dur = rnd(0.1, 0.26), v = V[Math.floor(Math.random() * V.length)], f0 = rnd(95, 150) * (Math.random() < 0.3 ? 1.9 : 1);
    const s0 = Math.floor(t * sr), n = Math.floor(dur * sr);
    let ph = 0;
    for (let i = 0; i < n && s0 + i < len; i++) {
      const k = i / n, f = f0 * (1 + 0.1 * Math.sin(k * 3));
      ph += TAU * f / sr;
      let s = 0;
      for (let h = 1; h <= 18; h++) { const fr = f * h; s += Math.sin(ph * h) * (g(fr, v[0], 110) + 0.55 * g(fr, v[1], 160)) / Math.sqrt(h); }
      d[s0 + i] += s * Math.sin(Math.PI * k) * 0.5;
    }
    t += dur + (Math.random() < 0.25 ? rnd(0.25, 0.7) : rnd(0, 0.07));
  }
  for (let i = 0; i < len; i++) d[i] += (Math.random() * 2 - 1) * 0.015;
  return norm(lowpass(d, a2(3000, sr)), 0.55);
}

function drip(sr) {
  const len = Math.floor(sr * 0.3), d = new Float32Array(len);
  let ph = 0;
  for (let i = 0; i < len; i++) { const t = i / sr, f = 1700 * Math.exp(-t * 9) + 600; ph += TAU * f / sr; d[i] = Math.sin(ph) * Math.exp(-t * 28) * (0.8 + 0.2 * Math.sin(ph * 2)); }
  return norm(d, 0.5);
}

// Zischen (Feuerloescher, Gas, Dampf)
function hiss(sr) {
  const T = 3.6, len = Math.floor(sr * T), d = new Float32Array(len);
  for (let i = 0; i < len; i++) { const t = i / sr; d[i] = (Math.random() * 2 - 1) * Math.min(1, t / 0.05) * (t > T - 1.3 ? (T - t) / 1.3 : 1) * (0.85 + 0.15 * Math.sin(TAU * 9 * t)); }
  highpass(d, a2(1800, sr)); lowpass(d, a2(7500, sr));
  return norm(d, 0.6);
}

// Melone/Kuerbis platzt: nasser Klatsch
function splat(sr) {
  const len = Math.floor(sr * 0.45), d = new Float32Array(len);
  for (let i = 0; i < len; i++) { const t = i / sr; d[i] = (Math.random() * 2 - 1) * Math.exp(-t * 14) * 0.9 + Math.sin(TAU * 95 * t) * Math.exp(-t * 18) * 0.9; }
  return norm(lowpass(d, a2(1300, sr)), 0.85);
}

function squeak(sr) {
  const len = Math.floor(sr * 0.2), d = new Float32Array(len);
  let ph = 0;
  for (let i = 0; i < len; i++) { const t = i / len, f = 3600 + 1800 * Math.sin(Math.PI * t) * (1 + 0.15 * Math.sin(i * 0.07)); ph += TAU * f / sr; d[i] = Math.sin(ph) * Math.sin(Math.PI * t) ** 0.6 * (0.7 + 0.3 * Math.sin(TAU * 60 * i / sr)); }
  return norm(d, 0.5);
}

// Quietscheente
function duck(sr) {
  const len = Math.floor(sr * 0.36), d = new Float32Array(len);
  let ph = 0;
  for (let i = 0; i < len; i++) { const t = i / len, f = 900 + 500 * Math.sin(Math.PI * Math.min(1, t * 1.6)) ; ph += TAU * f / sr; d[i] = (Math.sin(ph) + 0.5 * Math.sin(ph * 2) + 0.3 * Math.sin(ph * 3)) * Math.sin(Math.PI * t) ** 0.5; }
  return norm(lowpass(d, a2(4200, sr)), 0.55);
}

function meow(sr) {
  const len = Math.floor(sr * 0.75), d = new Float32Array(len);
  let ph = 0;
  for (let i = 0; i < len; i++) {
    const t = i / len, f = 420 + 380 * Math.sin(Math.PI * Math.min(1, t * 1.2)) ** 1.3 - 60 * t;
    ph += TAU * f / sr;
    let s = 0;
    for (let h = 1; h <= 12; h++) { const fr = f * h; s += Math.sin(ph * h) * (Math.exp(-(((fr - (t < 0.4 ? 1100 : 750)) / 500) ** 2)) + 0.05 / h); }
    d[i] = s * Math.sin(Math.PI * t) ** 0.7;
  }
  return norm(lowpass(d, a2(5000, sr)), 0.6);
}

// Knistern/Funken (Fernseher, Radio kaputt)
function zap(sr) {
  const len = Math.floor(sr * 0.55), d = new Float32Array(len);
  for (let c = 0; c < 38; c++) {
    const at = Math.floor(Math.pow(Math.random(), 1.4) * len * 0.9), dec = sr * rnd(0.0015, 0.012), amp = rnd(0.3, 1);
    for (let i = 0; i < dec * 6 && at + i < len; i++) d[at + i] += (Math.random() * 2 - 1) * amp * Math.exp(-i / dec);
  }
  for (let i = 0; i < len; i++) d[i] += Math.sin(TAU * 100 * i / sr) * Math.exp(-i / (sr * 0.25)) * 0.25;
  return norm(d, 0.8);
}

// Fanfare fuer Geheimnisse
function fanfare(sr) {
  const len = Math.floor(sr * 1.6), d = new Float32Array(len);
  const seq = [[0, 0.16, 72], [0.16, 0.16, 76], [0.32, 0.16, 79], [0.48, 0.7, 84], [0.5, 0.7, 88]];
  for (const [at, dur, m] of seq) {
    const f = 440 * Math.pow(2, (m - 69) / 12), s0 = Math.floor(at * sr), n = Math.floor(dur * sr * 1.5);
    for (let i = 0; i < n && s0 + i < len; i++) d[s0 + i] += (Math.sin(TAU * f * i / sr) + 0.35 * Math.sin(TAU * f * 2 * i / sr)) * Math.min(1, i / (sr * 0.01)) * Math.exp(-i / (n * 0.45)) * 0.3;
  }
  return norm(d, 0.6);
}

// Blechdose: heller Metallschlag (mehrere gedaempfte Obertoene) plus kurzes Rasseln; die Dose scheppert beim Aufprall und Hopsen
function can(sr) {
  const len = Math.floor(sr * 0.42), d = new Float32Array(len);
  const base = rnd(1500, 2300);
  for (let m = 0; m < 5; m++) {
    const f = base * [1, 1.52, 2.13, 2.9, 3.74][m] * rnd(0.97, 1.03), amp = [0.7, 0.5, 0.38, 0.22, 0.14][m], dec = sr * rnd(0.03, 0.08) * (1 - m * 0.12);
    for (let i = 0; i < len; i++) d[i] += Math.sin(TAU * f * i / sr) * amp * Math.exp(-i / dec);
  }
  for (let c = 0; c < 9; c++) {                       // Rasseln: kleine Anschlaege nach dem ersten Schlag
    const at = Math.floor(rnd(0.004, 0.16) * sr), f = rnd(2600, 6200), amp = rnd(0.08, 0.28), dec = sr * rnd(0.002, 0.01);
    for (let i = 0; i < dec * 6 && at + i < len; i++) d[at + i] += Math.sin(TAU * f * i / sr) * amp * Math.exp(-i / dec);
  }
  for (let i = 0; i < sr * 0.006; i++) d[i] += (Math.random() * 2 - 1) * (1 - i / (sr * 0.006)) * 0.9;
  return norm(highpass(d, a2(700, sr)), 0.8);
}

// name -> [Abtastrate, Erzeuger, Varianten]
export const LIFE_SOUNDS = {
  coo: [22050, coo, 4], flap: [32000, flap, 3], glass: [44100, (sr) => glass(sr, true), 3], bottle: [32000, (sr) => glass(sr, false), 3],
  caw: [22050, caw, 3], thunder: [16000, thunder, 2], siren: [16000, siren, 1], heli: [16000, heli, 1], radio: [22050, radio, 1], alarm: [22050, carAlarm, 1],
  tv: [16000, tv, 1], drip: [22050, drip, 3], hiss: [32000, hiss, 1], splat: [22050, splat, 2], squeak: [22050, squeak, 3], duck: [22050, duck, 1],
  meow: [22050, meow, 2], zap: [22050, zap, 2], fanfare: [22050, fanfare, 1], can: [32000, can, 4],
};

export class LifeSounds {
  constructor(audio) { this.audio = audio; this.bufs = new Map(); this.queue = Object.keys(LIFE_SOUNDS); }
  get ready() { return !!(this.audio && this.audio.ctx); }
  make(name) {
    if (this.bufs.has(name) || !LIFE_SOUNDS[name] || !this.ready) return this.bufs.get(name);
    const [sr, gen, n] = LIFE_SOUNDS[name], list = [];
    for (let i = 0; i < n; i++) {
      const data = gen(sr);
      const b = this.audio.ctx.createBuffer(1, data.length, sr);
      b.copyToChannel(data, 0);
      list.push(b);
    }
    this.bufs.set(name, list);
    return list;
  }
  // im Leerlauf nach und nach vorrechnen (ein Klang je Aufruf)
  idle() { if (this.ready && this.queue.length) this.make(this.queue.shift()); }
  pick(name) { const l = this.make(name); return l && l.length ? l[Math.floor(Math.random() * l.length)] : null; }
  // opts wie AudioSystem.play (pos, volume, maxDist, loop ...). Gibt { src, gain } oder null.
  play(name, opts = {}) {
    const buffer = this.pick(name);
    if (!buffer || !this.audio.play) return null;
    return this.audio.play('life_' + name, { reverb: 0.15, ...opts, buffer });
  }
}
