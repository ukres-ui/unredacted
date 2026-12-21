// Hilfen zum Einrichten der Karten (nur Daten, ohne three.js): Schutt, Papier, Kabel, Stapel und Reihen zerschiessbarer Dinge.
// Alles hier erzeugt Quader/Eintraege im Planmass der jeweiligen Karte (px nach Osten, py nach Norden) oder Weltkoordinaten (LIFE-Reihen).
import { rng } from './builder.js';

// Schutt: kleine, nicht begehbare Klumpen aus Beton/Ziegel (Art "deco": ohne Kollision, 12 Dreiecke je Stueck, im statischen Mesh verschmolzen)
export function debris(pbox, seed, x0, y0, x1, y1, n, y = 0, mats = ['rubble', 'concrete', 'rubble'], hmax = 0.16) {
  const r = rng(seed);
  for (let i = 0; i < n; i++) {
    const w = 0.12 + r() * 0.34, d = 0.1 + r() * 0.3, h = 0.04 + r() * hmax;
    const x = x0 + r() * (x1 - x0 - w), py = y0 + r() * (y1 - y0 - d);
    pbox(x, py, x + w, py + d, y, y + h, mats[Math.floor(r() * mats.length)], 'deco');
  }
}

// Papier und Karton auf dem Boden oder einer Flaeche: flache helle Plaettchen
export function paper(pbox, seed, x0, y0, x1, y1, n, y = 0) {
  const r = rng(seed);
  for (let i = 0; i < n; i++) {
    const w = 0.18 + r() * 0.12, d = 0.14 + r() * 0.12;
    const x = x0 + r() * (x1 - x0 - w), py = y0 + r() * (y1 - y0 - d);
    pbox(x, py, x + w, py + d, y, y + 0.008, 'ceiling', 'deco');
  }
}

// Kabel / Rohr als duenner Quader (nur Optik): von (ax, ay) nach (bx, by) auf Hoehe y, nur achsenparallel
export function cable(pbox, ax, ay, bx, by, y, t = 0.035, mat = 'iron') {
  if (Math.abs(bx - ax) >= Math.abs(by - ay)) pbox(Math.min(ax, bx), ay - t / 2, Math.max(ax, bx), ay + t / 2, y, y + t, mat, 'deco');
  else pbox(ax - t / 2, Math.min(ay, by), ax + t / 2, Math.max(ay, by), y, y + t, mat, 'deco');
}

// Reihe zerschiessbarer Dinge zwischen zwei Weltpunkten (x, z) auf Hoehe y. kinds wird reihum benutzt.
export function row(kinds, x0, z0, x1, z1, y, n) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const t = n === 1 ? 0.5 : i / (n - 1);
    out.push([kinds[i % kinds.length], x0 + (x1 - x0) * t, y, z0 + (z1 - z0) * t]);
  }
  return out;
}

// Reihe mittig auf einer Quader-Oberseite (entlang der langen Seite), mit Randabstand m. zOff verschiebt quer zur Reihe (Welt, Meter).
export function onTop(box, kinds, n, m = 0.12, off = 0) {
  const w = box.max[0] - box.min[0], d = box.max[2] - box.min[2], y = box.max[1];
  const cx = (box.min[0] + box.max[0]) / 2, cz = (box.min[2] + box.max[2]) / 2;
  if (w >= d) return row(kinds, box.min[0] + m, cz + off, box.max[0] - m, cz + off, y, n);
  return row(kinds, cx + off, box.min[2] + m, cx + off, box.max[2] - m, y, n);
}

// Flasche/Dose/Glas auf einem Fenstersims: Mitte der Wand, einseitig versetzt (Fensterrahmen sitzt in der Wandmitte, Sims innen/aussen darauf)
// wallPos = [x oder z der Wandmitte], axis 'x' = Wand laeuft entlang x. side +1/-1. Rueckgabe in Weltmetern.
export function sill(kind, axis, c, along, y, side, dist = 0.13) {
  return axis === 'x' ? [kind, along, y, c + side * dist] : [kind, c + side * dist, y, along];
}
