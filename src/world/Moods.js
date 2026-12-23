// Stimmung je Karte (ENV.mood): Himmel, Sonne oder Mond, Himmelslicht, Dunst. Alle Grafikstufen lesen hier.
//   dir   Richtung ZUR Sonne (Welt), der Himmel wird passend gedreht
//   sun, sky, base, haze   Werte der leichten Stufen (linear, siehe Turbo.js)
//   key, env, bg   Werte der vollen Stufen (Staerke der Sonne, Umgebungslicht, Himmelsbild)
//   lamps   Faktor fuer die Lampen der Karte: am Tag leuchten sie nur noch schwach
export const MOODS = {
  nacht: { hdr: 'kloppenheim_07', dir: [-25, 50, 18], sun: [0.17, 0.22, 0.34], sky: [0.075, 0.095, 0.15], base: [0.046, 0.053, 0.07], haze: [0.052, 0.062, 0.086], hazeK: 1,
    color: 0x9fb2d6, key: null, env: 0.42, bg: 0.32, bgLow: 0.32, fog: 0x0b0d12, hemi: [0x222b3a, 0x0b0a08, 0.3], lamps: 1, bounce: 0 },
  abend: { hdr: 'kloppenheim_06_puresky', dir: [46, 17, 26], sun: [3.5, 1.95, 0.92], sky: [0.42, 0.5, 0.72], base: [0.075, 0.07, 0.075], haze: [0.36, 0.27, 0.2], hazeK: 0.55,
    color: 0xffb070, key: 5.2, env: 0.75, bg: 0.7, bgLow: 0.62, fog: 0x8a6a52, hemi: [0x6a7690, 0x4a3a2c, 0.35], lamps: 0.5, bounce: 0.13 },
  tag: { hdr: 'sunflowers_puresky', dir: [30, 40, 34], sun: [2.9, 2.55, 2.1], sky: [0.66, 0.76, 0.9], base: [0.08, 0.082, 0.085], haze: [0.44, 0.48, 0.52], hazeK: 0.5,
    color: 0xfff0dc, key: 4.6, env: 0.95, bg: 0.8, bgLow: 0.62, fog: 0x9aa6b0, hemi: [0x8fa0b4, 0x5a5044, 0.35], lamps: 0.35, bounce: 0.13 },
};
export const moodOf = (M) => MOODS[M.ENV.mood] || MOODS.nacht;

// Himmelsrichtung der Sonne im HDR-Bild (hellste Spalte), als Winkel atan2(z, x)
export function sunAzimuth(tex) {
  const { data, width: w, height: h } = tex.image, ch = data.length / (w * h), half = data instanceof Uint16Array;
  let best = -1, at = 0;
  for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) { const i = (y * w + x) * ch, v = data[i] + data[i + 1] + data[i + 2]; if (v > best && (half ? data[i] < 0x7c00 : true)) { best = v; at = x; } }
  return ((at + 0.5) / w - 0.5) * Math.PI * 2;
}
