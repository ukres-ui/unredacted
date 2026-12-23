// Karte "Die Ruine" als reine Daten. Client (Grafik + Physik) und Server (Sichtlinien, Bots, Treffer-Pruefung)
// bauen daraus exakt dieselbe Geometrie. Kein three.js hier, damit es auch im Cloudflare-Worker laeuft.
//
// Planmass wie im Entwurf: px nach Osten 0..60, py nach Norden 0..48 (Meter).
// Welt (three.js): x = px - 30, z = 24 - py, y nach oben. Norden = -z.
//
// Jeder Quader: { min:[x,y,z], max:[x,y,z], mat, kind, col, solid, vis, see }
//   col   = Spieler stossen dagegen (Rapier)
//   solid = haelt Kugeln auf (Server-Pruefung). Holz/Glas/Zaun lassen durch.
//   see   = blockiert die Sicht der Bots (Wand, Busch, Moebel)
//   vis   = wird gezeichnet

import { stairsInto } from './builder.js';
import { debris, paper, cable, row, onTop, sill } from './dress.js';

export const FLOOR2 = 3.4;        // Oberkante Zwischendecke
const CEIL = 3.2;                 // Unterkante Zwischendecke
const TOP = 6.2;                  // Mauerkrone der intakten Teile
const EXT = 0.35, INT = 0.16;     // Wandstaerken
export const MAP_SIZE = { w: 60, d: 48 };

export const W = (px) => px - 30;
export const Z = (py) => 24 - py;

// kleiner, fester Zufall (gleich auf Client und Server)
function rng(seed) {
  let a = seed >>> 0;
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

const BOXES = [];
const KIND = {
  wall: { col: true, solid: true, see: true, vis: true },
  floor: { col: true, solid: true, see: true, vis: true },
  prop: { col: true, solid: true, see: true, vis: true },
  wood: { col: true, solid: false, see: true, vis: true },    // Holz: Kugeln gehen durch
  bush: { col: false, solid: false, see: true, vis: false },  // Busch: nur Sichtschutz (Modell kommt extra)
  fence: { col: true, solid: false, see: false, vis: false }, // Zaun: Modell extra, man sieht/schiesst durch
  rail: { col: true, solid: false, see: false, vis: true },
  bound: { col: true, solid: false, see: false, vis: false }, // unsichtbare Kartengrenze
  ghost: { col: true, solid: true, see: true, vis: false },   // Kollision fuer ein Modell (Modell kommt extra)
  ghostwood: { col: true, solid: false, see: true, vis: false },
  deco: { col: false, solid: false, see: false, vis: true },
};

// Quader im Planmass: px0..px1, py0..py1, Hoehe y0..y1
function pbox(px0, py0, px1, py1, y0, y1, mat, kind = 'wall', extra = null) {
  const k = KIND[kind];
  const b = {
    min: [Math.min(W(px0), W(px1)), y0, Math.min(Z(py0), Z(py1))],
    max: [Math.max(W(px0), W(px1)), y1, Math.max(Z(py0), Z(py1))],
    mat, kind, ...k,
  };
  if (extra) Object.assign(b, extra);
  BOXES.push(b);
  return b;
}

// Wand entlang einer Achse. axis 'x': laeuft bei py=c von a nach b. axis 'y': bei px=c von a nach b.
// holes: [[von, bis, unten, oben]] (Tueren, Fenster), crown: [min, max] = zackige Mauerkrone (Ruine).
function wall(axis, c, a, b, y0, top, t, mat, { holes = [], crown = null, seed = 1, kind = 'wall' } = {}) {
  const r = rng(seed);
  const cuts = new Set([a, b]);
  for (const [h0, h1] of holes) { cuts.add(Math.max(a, h0)); cuts.add(Math.min(b, h1)); }
  if (crown) for (let s = a + 0.6 + r() * 0.8; s < b - 0.3; s += 0.7 + r() * 1.1) cuts.add(s);
  const xs = [...cuts].filter((v) => v >= a && v <= b).sort((p, q) => p - q);
  for (let i = 0; i < xs.length - 1; i++) {
    const s0 = xs[i], s1 = xs[i + 1];
    if (s1 - s0 < 0.01) continue;
    const mid = (s0 + s1) / 2;
    let colTop = top;
    if (crown) colTop = crown[0] + r() * (crown[1] - crown[0]);
    // senkrechte Stuecke ohne Oeffnungen
    const opens = holes.filter(([h0, h1]) => mid > h0 && mid < h1).map(([, , u, o]) => [u, o]).sort((p, q) => p[0] - q[0]);
    let y = y0;
    const segs = [];
    for (const [u, o] of opens) { if (u > y) segs.push([y, Math.min(u, colTop)]); y = Math.max(y, o); }
    if (colTop > y) segs.push([y, colTop]);
    for (const [u, o] of segs) {
      if (o - u < 0.02) continue;
      const ex = crown && o === colTop ? { crown: true } : null;      // oberstes Stueck einer abgebrochenen Mauer (Brocken in Dress.js)
      if (axis === 'x') pbox(s0, c - t / 2, s1, c + t / 2, u, o, mat, kind, ex);
      else pbox(c - t / 2, s0, c + t / 2, s1, u, o, mat, kind, ex);
    }
  }
}

const DOOR = 2.15, DOOR2 = FLOOR2 + 2.15;
const WIN = [0.95, 2.15], WIN2 = [FLOOR2 + 0.95, FLOOR2 + 2.15];
const win = (a, w = 1.6, [u, o] = WIN) => [a, a + w, u, o];
const door = (a, b, h = DOOR, y0 = 0) => [a, b, y0 - 0.01, y0 + h];

// ===================================================================== Gelaende
pbox(-20, -20, 80, 68, -1, 0, 'grass', 'floor', { vis: false });
// Kartengrenze (unsichtbar)
pbox(-1, -1, 0, 49, 0, 12, null, 'bound');
pbox(60, -1, 61, 49, 0, 12, null, 'bound');
pbox(-1, -1, 61, 0, 0, 12, null, 'bound');
pbox(-1, 48, 61, 49, 0, 12, null, 'bound');

// ===================================================================== Gebaeude: Boden + Zwischendecken
pbox(12, 12, 48, 36, -0.2, 0.03, 'floor', 'floor');
pbox(12, 28, 24, 36, 0.03, 0.04, 'tiles', 'deco');                     // Waschraum Fliesen
// Zwischendecke West (Schlafsaal) + Ecken am Loch
pbox(12, 12, 22, 36, CEIL, FLOOR2, 'slab', 'floor');
pbox(22, 12, 24, 20, CEIL, FLOOR2, 'slab', 'floor');
pbox(22, 28, 24, 36, CEIL, FLOOR2, 'slab', 'floor');
pbox(12, 12, 22, 36, FLOOR2, FLOOR2 + 0.02, 'wood', 'deco');
pbox(22, 12, 24, 20, FLOOR2, FLOOR2 + 0.02, 'wood', 'deco');
pbox(22, 28, 24, 36, FLOOR2, FLOOR2 + 0.02, 'wood', 'deco');
// Zwischendecke Nordfluegel: Treppenauge [25..32]x[28..31.4], Bodenloch [41..44]x[30..33]
pbox(24, 28, 25, 31.4, CEIL, FLOOR2, 'slab', 'floor');
pbox(24, 31.4, 41, 36, CEIL, FLOOR2, 'slab', 'floor');
pbox(41, 33, 44, 36, CEIL, FLOOR2, 'slab', 'floor');
pbox(44, 31.4, 48, 36, CEIL, FLOOR2, 'slab', 'floor');
pbox(32, 28, 41, 31.4, CEIL, FLOOR2, 'slab', 'floor');
pbox(41, 28, 44, 30, CEIL, FLOOR2, 'slab', 'floor');
pbox(44, 28, 48, 31.4, CEIL, FLOOR2, 'slab', 'floor');
// Dach ueber dem Obergeschoss (mit eingestuerztem Stueck ueber dem Suedraum)
pbox(12, 12, 24, 13, TOP, TOP + 0.22, 'slab', 'floor');
pbox(12, 13, 14, 17, TOP, TOP + 0.22, 'slab', 'floor');
pbox(19, 13, 24, 17, TOP, TOP + 0.22, 'slab', 'floor');
pbox(12, 17, 24, 36, TOP, TOP + 0.22, 'slab', 'floor');
pbox(24, 28, 48, 36, TOP, TOP + 0.22, 'slab', 'floor');

// ===================================================================== Aussenwaende
// Sued (py=12): Haupteingang 28..32, Fenster; ueber dem Ostteil nur Ruine
wall('x', 12, 12, 24, 0, TOP, EXT, 'ext', { holes: [win(14), win(20), win(16, 1.6, WIN2), win(20.2, 1.4, WIN2)] });
wall('x', 12, 24, 48, 0, 3.0, EXT, 'ext', { holes: [door(28, 32, 2.6), win(36), win(42)], seed: 11 });
wall('x', 12, 24, 48, 3.0, 5.2, EXT, 'ext', { crown: [3.1, 5.3], seed: 12, holes: [[28, 32, 0, 3.4]] });
// West (px=12): Seitentuer 22.5..24, Durchstieg-Fenster 31..32.6 (niedrige Bruestung)
wall('y', 12, 12, 36, 0, TOP, EXT, 'ext', { holes: [win(14), door(22.5, 24, 2.2), [31, 32.6, 0.55, 2.15],
  win(14, 1.6, WIN2), win(21, 1.6, WIN2), win(26, 1.6, WIN2), win(33, 1.6, WIN2)], seed: 13 });
// Nord (py=36): Hintertuer 27.8..29.2
wall('x', 36, 12, 48, 0, TOP, EXT, 'ext', { holes: [win(14), door(27.8, 29.2, 2.2), win(40), win(44),
  win(15, 1.6, WIN2), win(36, 1.6, WIN2), win(42, 1.6, WIN2)], seed: 14 });
// Ost (px=48): Laderampe 21..25 mit halb offenem Rolltor (nur geduckt durch), Fenster, Tuer zur Feuertreppe oben
wall('y', 48, 12, 28, 0, 3.0, EXT, 'ext', { holes: [win(14), [21, 25, -0.01, 1.25]], seed: 15 });
wall('y', 48, 12, 28, 3.0, 5.0, EXT, 'ext', { crown: [3.05, 5.1], seed: 16 });
wall('y', 48, 28, 36, 0, TOP, EXT, 'ext', { holes: [win(32), [28.4, 29.6, FLOOR2 - 0.01, FLOOR2 + 2.15], win(33, 1.6, WIN2)], seed: 17 });
// Rolltor (halb hochgezogen): Lamellen von 1.25 bis 3.0 als duennes Blech
pbox(48.18, 21, 48.3, 25, 1.25, 2.95, 'iron', 'prop');

// ===================================================================== Innenwaende Erdgeschoss
const RUIN = [2.1, 3.2];
wall('y', 26, 12, 17, 0, CEIL, INT, 'int', { crown: RUIN, seed: 21 });              // Buero | Foyer (offen 17..20)
wall('y', 34, 12, 17, 0, CEIL, INT, 'int', { crown: RUIN, seed: 22 });              // Foyer | Kantine
wall('x', 20, 12, 24, 0, CEIL, INT, 'int', { holes: [door(19.2, 20.8)], seed: 23 });
wall('x', 20, 36, 48, 0, CEIL, INT, 'int', { holes: [door(40.5, 42)], crown: RUIN, seed: 24 });
wall('y', 22, 20, 28, 0, CEIL, INT, 'int', { holes: [door(23.5, 25)], seed: 25 });  // Flur West | Halle
wall('y', 38, 20, 28, 0, CEIL, INT, 'int', { holes: [door(22.8, 24.3)], crown: RUIN, seed: 26 });
wall('x', 28, 12, 24, 0, CEIL, INT, 'int', { holes: [door(15.5, 17)], seed: 27 });  // Waschraum
wall('x', 28, 25, 48, 0, CEIL, INT, 'int', { holes: [door(34.5, 36)], seed: 28 });  // Treppe/Heizung | Halle/Lager
wall('y', 24, 28, 36, 0, CEIL, INT, 'int', { holes: [door(31.4, 32.8)], seed: 29 });
wall('y', 32, 28, 36, 0, CEIL, INT, 'int', { holes: [door(33.3, 34.8)], seed: 30 });
// Waschraum: Kabinen-Trennwaende
for (const x of [18.6, 20.4, 22.2]) pbox(x - 0.04, 34.2, x + 0.04, 36, 0, 2.0, 'int', 'wall');

// ===================================================================== Obergeschoss
// Schlafsaal: Querwaende mit Tueren
wall('x', 20, 12, 22, FLOOR2, TOP, INT, 'int', { holes: [door(18.6, 20, 2.15, FLOOR2)], seed: 31 });
wall('x', 28, 12, 24, FLOOR2, TOP, INT, 'int', { holes: [door(17.5, 18.9, 2.15, FLOOR2)], seed: 32 });
// Ostkante West-Fluegel: Wand mit Mauerdurchbruch (zur Ruinenkante), niedrige Bruchkante am Loch
wall('y', 24, 12, 20, FLOOR2, TOP, INT, 'int', { holes: [[17, 19.5, FLOOR2 - 0.01, FLOOR2 + 2.3]], seed: 33 });
wall('y', 22, 20, 22.5, FLOOR2, FLOOR2 + 1.0, INT, 'int', { seed: 34 });
wall('y', 22, 24, 25, FLOOR2, FLOOR2 + 0.9, INT, 'int', { seed: 35 });
wall('y', 22, 26.5, 28, FLOOR2, FLOOR2 + 1.1, INT, 'int', { seed: 36 });
wall('x', 20, 22, 24, FLOOR2, FLOOR2 + 1.0, INT, 'int', { seed: 37 });
// Nordfluegel oben
wall('y', 24, 28, 36, FLOOR2, TOP, INT, 'int', { holes: [door(31.6, 33.4, 2.15, FLOOR2)], seed: 38 });
wall('y', 32, 28, 36, FLOOR2, TOP, INT, 'int', { holes: [door(31.6, 33.4, 2.15, FLOOR2)], seed: 39 });
wall('x', 28, 24, 32, FLOOR2, FLOOR2 + 0.95, INT, 'int', { holes: [[24.05, 25.0, FLOOR2 - 0.01, FLOOR2 + 1]], seed: 40 });
pbox(25.0, 31.38, 32, 31.44, FLOOR2, FLOOR2 + 1.0, 'metal', 'rail');                    // Gelaender am Treppenauge
wall('x', 28, 32, 38, FLOOR2, FLOOR2 + 1.0, INT, 'int', { holes: [[34, 35.5, FLOOR2 - 0.01, FLOOR2 + 1.1]], seed: 41 });
wall('x', 28, 38, 48, FLOOR2, FLOOR2 + 2.6, INT, 'int', { crown: [FLOOR2 + 0.8, FLOOR2 + 2.6], seed: 42 });

// ===================================================================== Treppe (U-Form)
// Lauf 1: py 28.12..29.75, px 25.0 -> 30.4 (0 -> 1.7), massiver Beton. Lauf 2 liegt direkt daneben und ist ebenfalls bis zum Boden gefuellt
// (keine Luft unter den Stufen); an seinen offenen Seiten steht ein Gelaender.
const N1 = 9, RISE = FLOOR2 / 2;
stairsInto(pbox, 25.0, 28.12, 30.4, 29.75, 0, RISE, N1, 'x+', 'concrete', true);
pbox(30.4, 28.12, 31.84, 31.25, 0, RISE, 'concrete', 'floor');                          // Podest
// Lauf 2: py 29.75..31.25, px 30.4 -> 25.0 (1.7 -> 3.4)
stairsInto(pbox, 25.0, 29.75, 30.4, 31.25, RISE, FLOOR2, N1, 'x-', 'concrete', true, { base: 0, rails: [true, true] });
// Podest: Geländer an den offenen Kanten (Nord- und Ostseite)
pbox(30.4, 31.2, 31.84, 31.26, RISE + 0.05, RISE + 0.95, 'metal', 'rail');
pbox(31.78, 28.12, 31.84, 31.25, RISE + 0.05, RISE + 0.95, 'metal', 'rail');

// ===================================================================== Feuertreppe aussen (Ost)
// Z-Treppe aus Stufenbloecken mit Riffelblech, geschlossenen Setzstufen, Wangen und Gelaender (Ostseite); Westseite grenzt an die Hauswand
stairsInto(pbox, 48.36, 29.6, 49.84, 35.4, 0, FLOOR2, 12, 'y-', 'metal', false, { rails: [false, true] });
pbox(48.36, 27.9, 49.84, 29.6, FLOOR2 - 0.12, FLOOR2, 'metal', 'floor');
pbox(48.36, 27.9, 49.84, 29.6, FLOOR2 - 0.04, FLOOR2, 'iron', 'floor');
pbox(49.79, 27.9, 49.85, 29.6, FLOOR2, FLOOR2 + 0.95, 'metal', 'rail');                 // Gelaender Podest Ost
pbox(48.36, 27.84, 49.9, 27.9, FLOOR2, FLOOR2 + 0.95, 'metal', 'rail');                 // Gelaender Podest Nord
for (const y of [28, 31.5, 35.2]) pbox(49.75, y, 49.85, y + 0.1, 0, FLOOR2, 'metal', 'prop');

// ===================================================================== Halle: Schuttberg (begehbar in Stufen)
const tiers = [[26.5, 21.5, 33.5, 26.5], [27.3, 22.2, 32.6, 25.8], [28.2, 22.9, 31.6, 25.1], [29.0, 23.4, 30.8, 24.6]];
tiers.forEach(([a, b, c, d], i) => pbox(a, b, c, d, 0, 0.3 * (i + 1), 'rubble', 'floor'));
pbox(23.2, 21.0, 25.8, 21.6, 0, 0.35, 'concrete', 'prop');                              // Betonbrocken
pbox(34.6, 25.4, 36.2, 26.6, 0, 0.55, 'rubble', 'floor');

// ===================================================================== Einrichtung (Kollision; Modelle/Optik im Client)
const PROPS = [];
function prop(id, px0, py0, px1, py1, y0, h, kind = 'ghost', mat = null, rot = 0) {
  const b = pbox(px0, py0, px1, py1, y0, y0 + h, mat, mat ? (kind === 'ghost' ? 'prop' : kind === 'ghostwood' ? 'wood' : kind) : kind);
  PROPS.push({ id, box: b, rot });
  return b;
}
// Buero
const desk1 = prop('desk', 14.5, 16.0, 17.3, 17.4, 0, 0.78);
prop('cabinet', 24.5, 12.45, 25.65, 13.1, 0, 1.3);
prop(null, 12.4, 18.6, 14.2, 19.6, 0, 0.9, 'ghostwood', 'plywood');                      // umgekippter Schrank
// Foyer: Theke
const counter = prop(null, 28, 14, 31, 15, 0, 1.05, 'ghostwood', 'plywood');
// Kantine: Tische, umgekippter Tisch als Deckung
const tableA = prop(null, 36.4, 13.4, 39.2, 14.6, 0, 0.76, 'ghostwood', 'plywood');
const tableB = prop(null, 44, 15.5, 46.8, 16.7, 0, 0.76, 'ghostwood', 'plywood');
prop(null, 42, 17.1, 42.12, 19.5, 0, 1.0, 'ghostwood', 'plywood');
// Flur West: Spinde (Metall, halten Kugeln auf)
prop(null, 12.25, 21.0, 12.9, 23.0, 0, 1.9, 'prop', 'metal');
prop(null, 12.25, 25.7, 12.9, 27.5, 0, 1.9, 'prop', 'metal');
prop(null, 17.0, 21.5, 18.2, 23.4, 0, 1.95, 'prop', 'metal');
// Lager: Kisten, Regal
prop('crate', 40, 22, 41.2, 23.2, 0, 1.1);
prop('crate', 41.2, 22.0, 42.4, 23.2, 0, 1.1);
prop('crate', 40.6, 22.0, 41.8, 23.2, 1.1, 1.1);                                  // obere Kiste liegt auf beiden unteren
prop('crate', 45, 26.2, 46.2, 27.4, 0, 1.1);
prop('shelf', 46.8, 21, 47.6, 24.4, 0, 2.2);
// Waschraum: Waschbecken-Zeile
prop(null, 12.25, 29.0, 12.9, 33.6, 0, 0.9, 'prop', 'tiles');
// Heizungskeller: Kessel, Kisten, Tank
prop('boiler', 35, 30, 37.5, 32.5, 0, 2.3);
prop('crate', 42, 31, 43.2, 32.2, 0, 1.1);
prop('crate', 43.3, 31.1, 44.5, 32.3, 0, 1.1);
prop(null, 45.2, 33.8, 47.6, 35.5, 0, 1.4, 'prop', 'metal');
// Obergeschoss: Betten im Schlafsaal, Matratzen, Archiv-Regale
for (const [x, y, r] of [[13, 13.2, 0], [13, 15.8, 0], [19.6, 13.4, 0], [13, 21.2, 0], [13, 23.8, 0], [19.2, 26.0, 1], [13, 30, 0], [13, 33.5, 0]]) {
  if (r) prop('bed', x, y, x + 1.0, y + 2.0, FLOOR2, 0.65); else prop('bed', x, y, x + 2.0, y + 1.0, FLOOR2, 0.65);
}
prop(null, 16.4, 24.4, 18.2, 26.2, FLOOR2, 0.22, 'ghostwood', 'mattress');
prop(null, 20.2, 21.0, 21.8, 22.9, FLOOR2, 0.95, 'ghostwood', 'mattress');            // aufgestellte Matratze
prop('shelf', 34, 33.9, 38, 34.6, FLOOR2, 2.2);
prop('shelf', 42, 34.9, 46, 35.6, FLOOR2, 2.2);
prop('cabinet', 46.6, 30, 47.7, 30.7, FLOOR2, 1.3);
prop('desk', 37.5, 30.0, 40.3, 31.4, FLOOR2, 0.78);
prop('crate', 33.0, 28.6, 34.2, 29.8, FLOOR2, 1.1);
// Aussen
prop('car', 34.5, 4, 39, 6, 0, 1.45);
prop('container', 50, 14, 56, 16.5, 0, 2.6, 'prop', 'iron');
prop(null, 51, 21, 53.5, 23, 0, 1.0, 'ghostwood', 'plywood');                          // Paletten
prop(null, 51.2, 21.2, 53.3, 22.8, 1.0, 0.5, 'ghostwood', 'plywood');
prop('log', 8, 8.4, 12.2, 9.2, 0, 0.6, 'ghostwood');
prop('trash', 31.2, 37.0, 32.4, 37.8, 0, 0.8, 'ghostwood');
prop('trash', 25.6, 36.9, 26.6, 37.6, 0, 0.7, 'ghostwood');
// Mauerrest + Schutthaufen aussen
wall('x', 40.5, 20, 29, 0, 1.25, 0.4, 'ext', { crown: [0.7, 1.4], seed: 51 });
[[40, 39, 43.5, 42], [40.6, 39.5, 43, 41.5], [41.3, 40, 42.3, 41]].forEach(([a, b, c, d], i) => pbox(a, b, c, d, 0, 0.3 * (i + 1), 'rubble', 'floor'));
// Schuppen (begehbar, Tuer nach Osten)
pbox(2, 24, 7, 24.1, 0, 2.4, 'iron', 'wall');
pbox(2, 27.9, 7, 28, 0, 2.4, 'iron', 'wall');
pbox(2, 24, 2.1, 28, 0, 2.4, 'iron', 'wall');
wall('y', 6.95, 24, 28, 0, 2.4, 0.1, 'iron', { holes: [door(25.3, 26.7, 2.0)], seed: 52 });
pbox(1.8, 23.8, 7.2, 28.2, 2.4, 2.5, 'iron', 'prop');
prop('crate', 2.3, 26.6, 3.5, 27.8, 0, 1.1);
// Zaun Sued mit Einfahrt
// Zaun rundherum (statt unsichtbarer Kartengrenze); die Einfahrt Sued ist mit einem geschlossenen Tor zu
pbox(0, 0.25, 60, 0.35, 0, 2.0, null, 'fence');
pbox(0.25, 0, 0.35, 48, 0, 2.0, null, 'fence');
pbox(59.65, 0, 59.75, 48, 0, 2.0, null, 'fence');
pbox(0, 47.65, 60, 47.75, 0, 2.0, null, 'fence');
// Neue Deckung (Welt-Update): Baumstamm-Stapel und Kisten auf den langen Geraden
prop('log', 14.0, 5.2, 17.8, 6.0, 0, 0.6, 'ghostwood');                // Zufahrt West
prop('log', 41.0, 6.6, 45.0, 7.4, 0, 0.6, 'ghostwood');                // Zufahrt Ost
prop('crate', 44, 43.8, 45.2, 45.0, 0, 1.1);                           // Nordseite: Kisten
prop('crate', 45.3, 43.9, 46.5, 45.1, 0, 1.1);
prop('crate', 44.6, 44.1, 45.8, 45.3, 1.1, 1.1);
// Baeume (Stamm)
const TREES = [[5, 44], [46, 44.5], [57, 45], [2.2, 38], [55.5, 3.5]];
for (const [x, y] of TREES) pbox(x - 0.25, y - 0.25, x + 0.25, y + 0.25, 0, 4, null, 'ghost');
// Buesche (Sichtschutz, man kann sich hineinstellen)
const BUSHES = [[4, 6, 2.2], [8, 3, 1.6], [3, 16, 1.8], [6, 21.5, 2.0], [3, 31, 2.3], [8, 40, 2.0], [16, 44, 1.8], [24, 42.6, 1.5],
  [52, 40, 2.2], [57, 33, 1.8], [55, 5.5, 1.6], [44, 5, 1.8], [18, 6, 1.6], [36, 41.5, 1.4], [10, 11, 1.4], [58, 24, 1.6], [9.5, 30, 1.3]];
for (const [x, y, r] of BUSHES) pbox(x - r * 0.75, y - r * 0.75, x + r * 0.75, y + r * 0.75, 0, 1.6, null, 'bush');

const X0 = BOXES.length, P0 = PROPS.length;                      // ab hier: neue Einrichtung (auf Detail 0 nur als einfache Quader, ohne Kleinkram)
// ===================================================================== Einrichtung 2 (Dezember 2026): Gruppen statt Einzelstuecke
// Alles aus Quadern (Kollision, Server kennt sie) plus Kleinkram-Modelle (nur Optik, zufaellige oder angegebene Drehung) und Schutt/Papier/Rohre.
// Wege (WAYPOINTS, LINKS), Startpunkte und die Ziele A/B/C bleiben frei (tools/check_float.mjs meldet zu nahe Hindernisse).
const XD = [], LX = [];                                                       // zusaetzliches DECOR / zusaetzliche zerschiessbare Dinge
const dec = (model, px, py, y, size, axis = 'y', rot, tilt) => XD.push([model, px, py, y, size, axis, false, rot, tilt, true]);   // 10. Eintrag: neu (Detail 0 laesst es weg)
const FY = 0.03, UY = FLOOR2 + 0.02;                                          // Bodenhoehe im Erdgeschoss / Obergeschoss
const lifeOn = (box, kinds, n, m, off) => LX.push(...onTop(box, kinds, n, m, off));
const lifeSill = (axis, c, along, y, kind, side = 0) => LX.push(sill(kind, axis, c, along, y, side, 0));

// ---- Buero: zweite Schreibtischgruppe am Fenster, Regal, Schrank, Schutt, Papier
const desk2 = prop('desk', 20.8, 12.4, 23.6, 13.5, 0, 0.78);
dec('ph_painted_wooden_chair_01', 22.2, 14.3, FY, 0.9, 'y', 3.0);
dec('ph_painted_wooden_chair_01', 18.0, 12.9, FY, 0.9, 'y', 0.5, Math.PI / 2);   // umgekippter Stuhl
dec('ph_desk_lamp_arm_01', 21.3, 12.95, 0.78, 0.38, 'y', 1.0);
dec('ph_binder_notebook', 22.6, 13.0, 0.78, 0.3, 'maxXZ', 0.4);
const shelfB = prop('shelf', 12.25, 12.4, 12.9, 15.8, 0, 2.2);
prop('wardrobe', 22.4, 19.3, 23.5, 19.9, 0, 2.0);
dec('ph_cardboard_box_01', 13.2, 17.4, FY, 0.45, 'y', 0.2); dec('ph_cardboard_box_01', 13.9, 17.5, FY, 0.45, 'y', 1.1);
dec('ph_trashbag', 25.3, 18.0, FY, 0.5, 'y', 0.7);
debris(pbox, 101, 23.6, 17.2, 25.8, 19.8, 9, FY);
paper(pbox, 102, 13.6, 14.8, 18.6, 18.2, 9, FY);
paper(pbox, 103, 14.6, 16.1, 17.2, 17.3, 6, 0.78);
paper(pbox, 104, 20.9, 12.5, 23.5, 13.4, 5, 0.78);
lifeOn(desk2, ['mug', 'can'], 2, 0.5, 0.25); lifeOn(shelfB, ['can', 'jar', 'bottle3', 'can'], 4, 0.2); lifeOn(desk1, ['can', 'mug'], 2, 0.3, -0.3);

// ---- Foyer: Sitzbank, Sofa, Pflanzentoepfe, Warnschild, Schutt; Flaschen auf der Theke
prop(null, 33.1, 12.8, 33.8, 16.4, 0, 0.45, 'ghostwood', 'plywood');
dec('ph_sofa_02', 27.0, 16.9, FY, 1.8, 'maxXZ', 0.2, 1.45);                       // umgestuerztes Sofa
dec('ph_wetfloorsign_01', 28.9, 16.1, FY, 0.6, 'y', 0.4);
dec('ph_planter_pot_clay', 26.6, 19.4, FY, 0.3, 'y'); dec('ph_planter_pot_clay', 33.3, 19.4, FY, 0.3, 'y');
debris(pbox, 111, 31.4, 17.0, 33.7, 19.8, 8, FY);
paper(pbox, 112, 27.5, 15.4, 32.5, 17.0, 7, FY);
lifeOn(counter, ['bottle', 'can', 'bottle2', 'glass', 'can', 'bottle3'], 6, 0.2, 0.15);

// ---- Kantine: Ausgabetheke, Regal, Baenke, Stuehle, Schutt
const kcounter = prop(null, 40.0, 12.4, 44.0, 13.2, 0, 0.95, 'ghostwood', 'plywood');
const kshelf = prop('shelf', 47.2, 13.2, 47.75, 17.2, 0, 2.2);
prop(null, 36.4, 14.9, 39.2, 15.3, 0, 0.45, 'ghostwood', 'plywood');
prop(null, 44.0, 14.9, 46.8, 15.3, 0, 0.45, 'ghostwood', 'plywood');
dec('ph_painted_wooden_chair_01', 35.7, 13.9, FY, 0.9, 'y', -1.6); dec('ph_painted_wooden_chair_01', 39.9, 13.5, FY, 0.9, 'y', 1.6, Math.PI / 2);
dec('ph_painted_wooden_chair_01', 43.0, 16.6, FY, 0.9, 'y', 2.6); dec('ph_wooden_stool_01', 47.2, 18.3, FY, 0.45, 'y');
dec('ph_cardboard_box_01', 47.0, 19.0, FY, 0.45, 'y', 0.3); dec('ph_trashbag', 46.2, 19.2, FY, 0.5, 'y', 1.4);
debris(pbox, 113, 34.4, 18.4, 41.2, 19.8, 9, FY); debris(pbox, 114, 43.0, 18.4, 47.6, 19.8, 6, FY);
paper(pbox, 115, 36.0, 16.2, 41.0, 18.2, 6, FY);
lifeOn(tableA, ['can', 'mug', 'bottle', 'can'], 4, 0.3); lifeOn(tableB, ['bottle2', 'glass', 'can'], 3, 0.3); lifeOn(kcounter, ['jar', 'mug', 'bottle3', 'mug', 'can'], 5, 0.25); lifeOn(kshelf, ['bottle', 'bottle2', 'jar', 'can'], 4, 0.2);

// ---- Flur West: Wartebank mit Stuehlen, Tisch, Eimer, Schutt
for (let k = 0; k < 4; k++) dec('ph_plastic_monobloc_chair_01', 13.4 + k * 0.95, 20.75, FY, 0.85, 'y', Math.PI + (k === 2 ? 0.5 : 0));
const flurTable = prop('table', 16.6, 24.1, 18.8, 25.0, 0, 0.76, 'ghostwood');
dec('ph_painted_wooden_chair_01', 17.7, 25.7, FY, 0.9, 'y', 0.1); dec('ph_painted_wooden_chair_01', 16.0, 24.5, FY, 0.9, 'y', 1.4, Math.PI / 2);
dec('ph_wooden_bucket_02', 13.4, 27.2, FY, 0.3, 'y'); dec('ph_wooden_bucket_02', 21.3, 27.3, FY, 0.3, 'y');
dec('ph_cardboard_box_01', 20.4, 20.6, FY, 0.45, 'y', 1.0);
debris(pbox, 121, 13.2, 27.0, 21.6, 27.9, 8, FY); paper(pbox, 122, 13.2, 22.6, 19.6, 26.2, 8, FY);
lifeOn(flurTable, ['mug', 'can', 'bottle3', 'can'], 4, 0.25);

// ---- Halle: Fasstrio, Paletten mit Zementsaecken, Schutt um den Berg
prop('barrel', 37.2, 20.4, 37.8, 21.0, 0, 0.9); prop('barrel', 37.2, 21.1, 37.8, 21.7, 0, 0.9); const barrelTop = prop('barrel', 36.55, 20.4, 37.1, 21.0, 0, 0.9);
const palletH = prop(null, 22.3, 26.0, 23.5, 26.8, 0, 0.15, 'ghostwood', 'plywood');
for (const [x, y, z, r] of [[22.9, 26.4, 0.15, 0.3], [22.9, 26.4, 0.33, 1.7], [23.2, 26.3, 0.15, 2.1]]) dec('ph_cement_bag', x, y, z, 0.7, 'maxXZ', r);
dec('ph_old_tyre', 36.8, 25.1, FY, 0.7, 'maxXZ', 0.4, Math.PI / 2); dec('ph_old_tyre', 36.9, 25.2, FY + 0.2, 0.7, 'maxXZ', 1.2, Math.PI / 2); dec('ph_cardboard_box_01', 34.0, 27.4, FY, 0.45, 'y', 0.9);
debris(pbox, 131, 23.6, 22.2, 26.2, 27.6, 11, FY); debris(pbox, 132, 33.6, 21.0, 37.6, 25.0, 11, FY); debris(pbox, 133, 26.4, 26.8, 33.6, 27.9, 8, FY);
cable(pbox, 24.0, 27.7, 37.8, 27.7, FY, 0.04); cable(pbox, 37.8, 27.7, 37.8, 25.6, FY, 0.04);
LX.push(['can', (palletH.min[0] + palletH.max[0]) / 2 - 0.1, 0.15 + 0.36, (palletH.min[2] + palletH.max[2]) / 2], ['can', (barrelTop.min[0] + barrelTop.max[0]) / 2, barrelTop.max[1], (barrelTop.min[2] + barrelTop.max[2]) / 2]);

// ---- Lager: Paletten, Fasser, Reifen, Karton
const pal1 = prop(null, 38.6, 25.2, 39.8, 26.0, 0, 0.15, 'ghostwood', 'plywood');
prop('crate', 38.7, 25.2, 39.7, 26.0, 0.15, 0.9);
for (const [x, y, z] of [[41.4, 25.9, 0.03], [41.8, 25.7, 0.03], [41.6, 25.8, 0.21]]) dec('ph_cement_bag', x, y, z + (z > 0.1 ? 0.0 : 0), 0.7, 'maxXZ', x * 3);
prop('barrel', 47.2, 26.4, 47.8, 27.0, 0, 0.9); prop('barrel', 47.2, 27.15, 47.8, 27.75, 0, 0.9); const barrel3 = prop('barrel', 46.55, 27.0, 47.1, 27.6, 0, 0.9);
dec('ph_old_tyre', 44.9, 21.4, FY, 0.7, 'maxXZ', 0.5, Math.PI / 2); dec('ph_old_tyre', 45.0, 21.5, FY + 0.2, 0.7, 'maxXZ', 2.0, Math.PI / 2); dec('ph_cardboard_box_01', 42.6, 24.4, FY, 0.45, 'y', 1.8); dec('ph_cardboard_box_01', 43.2, 24.7, FY, 0.45, 'y', 0.4);
dec('ph_plastic_crate_02', 39.0, 21.0, FY, 0.4, 'y', 0.2);
debris(pbox, 141, 38.4, 20.4, 40.0, 22.0, 5, FY); debris(pbox, 142, 43.0, 26.8, 45.0, 27.9, 5, FY);
lifeOn(pal1, ['can'], 1, 0.5); LX.push(['bottle', barrel3.min[0] + 0.27, barrel3.max[1], (barrel3.min[2] + barrel3.max[2]) / 2]);

// ---- Waschraum: Baenke, Eimer, Besen, kaputte Fliesen
prop(null, 13.4, 35.0, 15.6, 35.45, 0, 0.45, 'ghostwood', 'plywood');
dec('ph_wooden_bucket_02', 13.6, 33.9, FY, 0.3, 'y'); dec('ph_wooden_bucket_02', 14.3, 34.3, FY, 0.3, 'y', 1.0, 0.0);
dec('ph_plastic_broom', 15.9, 34.6, FY, 1.2, 'y', 0.5, 0.3);
debris(pbox, 151, 13.0, 28.4, 23.4, 35.7, 14, FY, ['tiles', 'concrete', 'tiles']);
paper(pbox, 152, 17.0, 29.0, 22.0, 33.0, 5, FY);

// ---- Gang hinter der Treppe und Heizungskeller: Rohre, Kisten, Werkbank, Tank
cable(pbox, 24.3, 35.7, 47.6, 35.7, 2.4, 0.12, 'metal'); cable(pbox, 24.3, 31.55, 31.8, 31.55, 2.55, 0.1, 'metal');
for (const x of [26.5, 32.6, 39.0, 44.6]) pbox(x, 35.6, x + 0.12, 35.72, FY, 2.45, 'metal', 'deco');
prop('crate', 24.5, 33.7, 25.5, 34.8, 0, 1.0); dec('ph_cardboard_box_01', 26.0, 34.8, FY, 0.45, 'y', 0.6);
const bench = prop(null, 45.0, 31.4, 47.4, 32.1, 0, 0.9, 'ghostwood', 'plywood');
prop('tank', 47.0, 29.0, 47.6, 29.6, 0, 0.6);
dec('ph_metal_jerrycan', 45.5, 33.1, FY, 0.47, 'y', 0.7); dec('ph_wooden_bucket_02', 47.2, 30.4, FY, 0.3, 'y');
debris(pbox, 161, 40.4, 33.2, 45.0, 35.4, 8, FY); paper(pbox, 162, 41.0, 28.6, 47.0, 30.6, 4, FY);
lifeOn(bench, ['can', 'jar', 'bottle2', 'can'], 4, 0.25);

// ---- Obergeschoss West (Schlafsaal): Nachttische, Schraenke, Stiefel, Papier, Schutt
for (const [x, y] of [[15.35, 13.5], [15.35, 16.1], [15.35, 21.5], [15.35, 24.1], [15.35, 30.3], [15.35, 33.8]]) dec('ph_ClassicNightstand_01', x, y, UY, 0.65, 'y', Math.PI / 2);
prop('wardrobe', 12.3, 26.4, 13.4, 27.6, FLOOR2, 2.0); prop('wardrobe', 12.3, 18.2, 13.4, 19.4, FLOOR2, 2.0);
dec('ph_desk_lamp_arm_01', 15.35, 13.5, UY + 0.65, 0.35, 'y', 2.0); dec('ph_alarm_clock_01', 15.35, 21.5, UY + 0.65, 0.15, 'y', 0.2);
dec('ph_cardboard_box_01', 21.4, 12.8, UY, 0.45, 'y', 0.3); dec('ph_cardboard_box_01', 21.9, 13.5, UY, 0.45, 'y', 1.3); dec('ph_trashbag', 21.6, 34.5, UY, 0.5, 'y', 0.5);
dec('ph_wooden_stool_01', 17.0, 20.6, UY, 0.45, 'y', 0.4, Math.PI / 2); dec('ph_painted_wooden_chair_01', 14.6, 28.4, UY, 0.9, 'y', 2.2);
debris(pbox, 171, 12.5, 18.6, 17.5, 20.0, 6, UY); debris(pbox, 172, 19.6, 29.6, 21.8, 31.8, 5, UY);
paper(pbox, 173, 16.0, 27.8, 21.5, 32.0, 9, UY); paper(pbox, 174, 14.2, 18.2, 18.8, 21.4, 6, UY);
LX.push(['can', W(15.35), UY + 0.65, Z(24.1)], ['mug', W(15.35), UY + 0.65, Z(30.3)], ['jar', W(15.35), UY + 0.65, Z(33.8)]);

// ---- Obergeschoss Nord (Archiv): Regale, Kartons, Schreibtisch, Papier
const archShelf = prop('shelf', 26.0, 35.2, 29.6, 35.8, FLOOR2, 2.2); prop('shelf', 24.4, 33.6, 25.0, 35.6, FLOOR2, 2.2);
for (const [x, y] of [[30.2, 34.6], [30.9, 34.9], [35.6, 29.3], [46.2, 28.8]]) dec('ph_cardboard_box_01', x, y, UY, 0.45, 'y', x);
dec('ph_painted_wooden_chair_01', 38.9, 29.3, UY, 0.9, 'y', 0.2); dec('ph_desk_lamp_arm_01', 38.6, 30.7, FLOOR2 + 0.78, 0.35, 'y', 0.4);
dec('ph_wooden_stool_01', 41.6, 33.7, UY, 0.45, 'y', 1.1, Math.PI / 2);
paper(pbox, 181, 33.0, 28.6, 37.2, 31.2, 7, FLOOR2); paper(pbox, 182, 37.6, 30.1, 40.2, 31.3, 6, FLOOR2 + 0.78); paper(pbox, 183, 34.0, 32.0, 40.8, 34.0, 8, FLOOR2);
debris(pbox, 184, 41.0, 28.6, 47.6, 29.8, 7, FLOOR2);
lifeOn(archShelf, ['can', 'bottle', 'jar', 'can', 'bottle2'], 5, 0.2);

// ---- Aussen: Zufahrt, Ladehof, Nordhof, Garten
prop('barrier', 18.4, 9.0, 20.5, 9.6, 0, 0.95); prop('barrier', 39.6, 9.4, 41.7, 10.0, 0, 0.95);
dec('ph_old_tyre', 45.8, 8.2, 0, 0.7, 'maxXZ', 0.4, Math.PI / 2); dec('ph_old_tyre', 45.82, 8.22, 0.2, 0.7, 'maxXZ', 0.4, Math.PI / 2); dec('ph_old_tyre', 46.9, 8.6, 0, 0.7, 'maxXZ', 2.4, Math.PI / 2);
prop('barrel', 1.2, 9.2, 1.8, 9.8, 0, 0.9); prop('barrel', 1.9, 9.4, 2.5, 10.0, 0, 0.9); dec('ph_cardboard_box_01', 1.8, 8.4, 0, 0.45, 'y', 0.7);
prop('crate', 13.4, 2.0, 14.6, 3.2, 0, 1.1); dec('ph_cardboard_box_01', 15.2, 3.0, 0, 0.45, 'y', 1.0); dec('ph_trashbag', 13.6, 4.0, 0, 0.5, 'y', 0.2);
debris(pbox, 191, 17.0, 6.0, 22.0, 9.0, 7, 0); debris(pbox, 192, 44.0, 3.0, 49.0, 6.0, 7, 0);
// Ladehof (Ost)
const cont2 = prop('container', 56.2, 29.6, 58.6, 35.6, 0, 2.6, 'prop', 'iron');
prop(null, 52.2, 26.0, 54.4, 27.2, 0, 0.15, 'ghostwood', 'plywood'); prop('crate', 52.3, 26.1, 53.3, 27.1, 0.15, 0.9); prop('crate', 53.4, 26.2, 54.3, 27.1, 0.15, 0.9);
prop('drum', 57.6, 11.0, 58.2, 11.6, 0, 0.93); prop('drum', 58.3, 11.2, 58.9, 11.8, 0, 0.93); dec('ph_old_tyre', 56.4, 12.4, 0, 0.7, 'maxXZ', 0.8, Math.PI / 2);
dec('ph_plastic_crate_02', 57.6, 23.4, 0, 0.4, 'y', 0.5); dec('ph_plastic_crate_02', 58.2, 23.6, 0, 0.4, 'y', 1.5); dec('ph_trashbag', 57.0, 24.0, 0, 0.5, 'y', 0.2);
debris(pbox, 193, 50.2, 24.2, 55.0, 25.8, 6, 0); debris(pbox, 194, 49.2, 12.0, 54.0, 13.2, 6, 0);
// Nordhof und Garten
prop('car', 12.2, 42.6, 14.2, 47.2, 0, 1.45);
prop(null, 36.0, 43.4, 38.4, 45.2, 0, 0.15, 'ghostwood', 'plywood'); prop('crate', 36.2, 43.5, 37.3, 44.6, 0.15, 1.0); prop('crate', 37.2, 43.6, 38.3, 44.7, 0.15, 1.0);
prop('barrel', 24.5, 44.0, 25.1, 44.6, 0, 0.9); prop('barrel', 25.2, 44.2, 25.8, 44.8, 0, 0.9); dec('ph_old_tyre', 23.2, 43.6, 0, 0.7, 'maxXZ', 1.4, Math.PI / 2);
prop('crate', 52.6, 41.6, 53.8, 42.8, 0, 1.1); dec('ph_cardboard_box_01', 54.2, 42.3, 0, 0.45, 'y', 0.5);
const gTable = prop('table', 8.0, 14.4, 10.2, 15.3, 0, 0.76, 'ghostwood'); prop(null, 8.0, 15.7, 10.2, 16.1, 0, 0.45, 'ghostwood', 'plywood');
dec('ph_painted_wooden_chair_01', 9.2, 13.6, 0, 0.9, 'y', 3.2); dec('ph_old_tyre', 3.6, 17.4, 0, 0.7, 'maxXZ', 0.3, Math.PI / 2);
prop('crate', 3.0, 40.2, 4.2, 41.4, 0, 1.1); prop('crate', 4.3, 40.4, 5.5, 41.6, 0, 1.1); dec('ph_trashbag', 3.2, 42.2, 0, 0.5, 'y', 0.6);
debris(pbox, 195, 13.0, 36.8, 19.0, 39.0, 6, 0); debris(pbox, 196, 44.0, 38.0, 51.0, 41.0, 8, 0); debris(pbox, 197, 1.0, 30.0, 4.0, 35.0, 6, 0);
lifeOn(gTable, ['bottle', 'bottle2', 'can', 'glass', 'can'], 5, 0.2); lifeOn(cont2, ['bottle3', 'can', 'bottle3'], 3, 1.0, 0);
// Schuppendach und Mauerrest: Reihen zum Draufschiessen
LX.push(...row(['bottle', 'can', 'bottle2', 'can', 'bottle3'], W(2.6), Z(26), W(6.6), Z(26), 2.5, 5));
for (const b of BOXES) if (b.mat === 'ext' && b.kind === 'wall' && b.min[2] > Z(41) && b.max[2] < Z(39.9) && b.max[0] - b.min[0] > 0.5 && b.max[1] < 1.6) LX.push([['bottle', 'can', 'bottle2', 'glass'][LX.length % 4], (b.min[0] + b.max[0]) / 2, b.max[1], (b.min[2] + b.max[2]) / 2]);
// Fensterbaenke (Fenster ohne Rahmen: Mitte der Wand)
for (const [x, k] of [[14.6, 'bottle'], [15.3, 'can'], [20.5, 'bottle2'], [21.1, 'can']]) lifeSill('x', Z(12), W(x), 0.95, k);
for (const [x, k] of [[14.6, 'bottle3'], [15.3, 'jar'], [40.6, 'can'], [44.5, 'bottle']]) lifeSill('x', Z(36), W(x), 0.95, k);
for (const [y, k, h] of [[14.6, 'can', 0.95], [15.2, 'bottle2', 0.95], [31.6, 'can', 0.55], [32.2, 'bottle', 0.55]]) lifeSill('y', W(12), Z(y), h, k);

for (let i = X0; i < BOXES.length; i++) BOXES[i].x = true;
for (let i = P0; i < PROPS.length; i++) PROPS[i].x = true;

export const BOX_LIST = BOXES;
export const PROP_LIST = PROPS;
export const TREE_LIST = TREES.map(([x, y]) => [W(x), Z(y)]);
export const BUSH_LIST = BUSHES.map(([x, y, r]) => [W(x), Z(y), r]);

// ===================================================================== Bodenflaechen (nur Optik)
export const GROUND_PATCHES = [
  { mat: 'gravel', min: [W(26), Z(12)], max: [W(34), Z(-2)] },      // Zufahrt
  { mat: 'gravel', min: [W(48), Z(28)], max: [W(60), Z(10)] },      // Ladehof
  { mat: 'gravel', min: [W(26), Z(42)], max: [W(31), Z(36)] },      // Weg zur Hintertuer
];

// ===================================================================== Glasscherben (Optik + Knirschen)
const GLASS = [];
const glassAt = (px, py, w, d, y = 0) => GLASS.push({ min: [W(px - w / 2), y, Z(py + d / 2)], max: [W(px + w / 2), y, Z(py - d / 2)] });
for (const x of [14.8, 20.8, 36.8, 42.8]) { glassAt(x, 12.9, 2.2, 1.3); glassAt(x, 11.1, 2.0, 1.1); }
for (const x of [14.8, 40.8, 44.8]) { glassAt(x, 35.1, 2.2, 1.3); glassAt(x, 36.9, 2.0, 1.1); }
glassAt(12.9, 14.8, 1.3, 2.2); glassAt(11.1, 14.8, 1.1, 2.0); glassAt(47.1, 14.8, 1.3, 2.2); glassAt(48.9, 32.8, 1.1, 2.0);
glassAt(12.9, 31.8, 1.4, 2.4); glassAt(11.0, 31.8, 1.2, 2.2);
glassAt(13.0, 14.8, 1.3, 2.2, FLOOR2 + 0.02); glassAt(15.8, 35.1, 2.0, 1.2, FLOOR2 + 0.02); glassAt(36.8, 35.1, 2.0, 1.2, FLOOR2 + 0.02);
glassAt(30, 18.5, 3.0, 2.0); glassAt(41.2, 19.0, 2.4, 1.6);   // zersplitterte Glastueren
export const GLASS_LIST = GLASS;

// ===================================================================== Graffiti (Wand, Position, Groesse, Bild)
// side: Richtung der Wandflaeche (Normale) in Welt: '+x','-x','+z','-z'
export const GRAFFITI = [
  { img: 0, p: [W(26.1), 1.6, Z(14.5)], side: '+x', w: 2.6 },
  { img: 2, p: [W(21.9), 1.5, Z(26.8)], side: '-x', w: 1.8 },
  { img: 4, p: [W(47.8), 1.7, Z(31.5)], side: '-x', w: 3.0 },
  { img: 1, p: [W(15.5), 1.5, Z(20.1)], side: '-z', w: 2.8 },
  { img: 3, p: [W(31.5), 1.6, Z(35.8)], side: '-z', w: 1.4 },
  { img: 5, p: [W(23.85), FLOOR2 + 1.5, Z(24.0)], side: '-x', w: 1.2 },
  { img: 0, p: [W(36.5), 1.7, Z(11.82)], side: '+z', w: 2.4 },
  { img: 2, p: [W(11.82), 1.6, Z(18.5)], side: '-x', w: 2.0 },
  { img: 1, p: [W(43), 1.5, Z(36.18)], side: '-z', w: 2.6 },
  { img: 4, p: [W(30), FLOOR2 + 1.6, Z(35.8)], side: '-z', w: 2.4 },
  { img: 3, p: [W(12.2), FLOOR2 + 1.6, Z(24.5)], side: '+x', w: 1.3 },
  { img: 5, p: [W(48.18), 1.6, Z(17.5)], side: '+x', w: 1.4 },
];

// ===================================================================== Licht
export const LIGHTS = [
  { type: 'lamp', p: [W(28), 0, Z(9)], color: 0xffb36b, power: 700, flicker: false },        // Laterne Zufahrt
  { type: 'security', p: [W(48.6), 3.0, Z(18)], color: 0xdfe9ff, power: 380, flicker: false, dir: [1, -0.7, 0] },
  { type: 'bulb', p: [W(18), 3.0, Z(24)], color: 0xffbf80, power: 140, flicker: true },       // Flur West
  { type: 'work', p: [W(38.5), 0.05, Z(33.2)], color: 0xfff1d0, power: 160, flicker: true },  // Baulampe im Heizungskeller
  { type: 'bulb', p: [W(17.5), FLOOR2 + 2.4, Z(32)], color: 0xffbf80, power: 110, flicker: false },
  { type: 'bulb', p: [W(40), FLOOR2 + 2.4, Z(32.5)], color: 0xffbf80, power: 90, flicker: true },
  { type: 'fire', p: [W(9.5), 0.2, Z(36)], color: 0xff8a3c, power: 120, flicker: true },      // Feuertonne hinten
];

// ===================================================================== Spielinhalte
const sp = (px, py, yaw, y = 0) => ({ p: [W(px), y, Z(py)], yaw });
const N = 0, S = Math.PI, E = -Math.PI / 2, WEST = Math.PI / 2;     // yaw: 0 = nach Norden (-z)
export const SPAWNS = {
  A: [sp(24, 2.2, N), sp(27, 3.4, N), sp(30, 2.0, N), sp(33, 3.4, N), sp(36, 2.2, N), sp(25.5, 5.6, N), sp(29, 6, N), sp(35.5, 7.2, N)],
  B: [sp(22, 45.5, S), sp(25, 46.5, S), sp(28, 45, S), sp(31, 46.5, S), sp(34, 45.5, S), sp(37, 46.2, S), sp(26.5, 43.8, S), sp(32.5, 43.8, S)],
  FREE: [sp(5, 4, N), sp(57.2, 5.6, WEST), sp(3, 19, E), sp(57, 41, WEST), sp(11, 46, S), sp(50, 46, S), sp(30, 46.5, S), sp(30, 2.5, N),
    sp(17, 15, N), sp(44, 33, WEST), sp(16, 31, E, FLOOR2), sp(40, 33, WEST, FLOOR2), sp(4, 26, E), sp(54, 25, WEST)],
};
export const OBJECTIVES = [
  { id: 'A', name: 'HEIZUNGSKELLER', min: [W(34), -0.5, Z(34.5)], max: [W(40), 2.5, Z(30)] },
  { id: 'B', name: 'SCHLAFSAAL', min: [W(14), FLOOR2 - 0.5, Z(26)], max: [W(19), FLOOR2 + 2.5, Z(22)] },
];
export const SECURE_TIME = 6;

// Wegpunkte fuer Bots: [px, py, Ebene(y)]. Kanten werden automatisch per Sichtlinie verbunden,
// Treppen und Sprungstellen ueber LINKS (gerichtet, falls 'oneway').
const G0 = 0, G1 = FLOOR2;
export const WAYPOINTS = [
  // aussen Sued
  [4, 4], [12, 3], [20, 4], [30, 3], [30, 8], [40, 3], [48, 4], [56, 7], [24, 9], [36, 9], [44, 9], [16, 8],
  // aussen West
  [5, 12], [8, 17], [4, 23], [9, 26], [7, 31], [5, 36], [9, 42], [9.5, 23.2],
  // aussen Nord
  [14, 40], [22, 39], [28.5, 38.5], [34, 39], [40, 45], [46, 40], [52, 44], [57, 38], [20, 46], [30, 44],
  // aussen Ost / Ladehof
  [52, 11], [57, 14], [54, 19], [51, 24], [57, 28], [52, 31], [55, 36], [50.6, 23],
  // Gebaeude EG
  [30, 10.5], [30, 13.6], [30, 17.5], [27.5, 18.5], [32.5, 18.5],                          // Foyer
  [19, 14], [15, 18], [22.5, 15], [20, 19.2],                                                // Buero
  [40, 16.8], [45, 13.5], [36.5, 17.5], [41.2, 19.2],                                       // Kantine
  [20, 21.2], [15, 22], [15, 26.5], [20, 26.5], [16.2, 27.2], [10.5, 23.2], [13.3, 23.25],   // Flur West
  [24, 22], [24, 27.3], [36.5, 22], [36.5, 27.2], [30, 20.6], [23, 24.25], [37, 23.5],       // Halle (um den Schutt)
  [41.2, 21], [44, 25], [40, 27], [46.5, 22.7], [39.2, 23.5],                    // Lager
  [16.2, 29.5], [16, 33], [20, 31], [22.6, 32], [24.5, 32.1], [11.2, 31.8],                  // Waschraum
  [24.5, 28.6], [24.4, 27.4],                                                                // Treppenfuss / Eingang Treppe
  [27, 33.5], [30, 34], [31.4, 34.05], [33, 34.05],                                          // Gang hinter der Treppe
  [35.25, 28.6], [35.25, 27.4], [34, 33.5], [39, 32], [41, 34.5], [46, 29.5], [44, 29], [39.5, 29.2], // Heizungskeller
  [28.5, 36.6], [28.5, 35.2],                                                                 // Hintertuer
  [48.9, 36.2], [48.9, 35.8],                                                                 // Fuss Feuertreppe
  // Obergeschoss
  [24.4, 30, G1], [24.6, 32.5, G1], [28, 33.5, G1], [30, 33.8, G1], [32.4, 32.5, G1], [35, 31.5, G1], [40, 33, G1], [45.5, 32.5, G1],
  [46.8, 29, G1], [49.1, 28.8, G1], [36, 29.2, G1], [44.8, 29.6, G1],
  [22.5, 32.5, G1], [18, 32.5, G1], [16, 33.5, G1], [18.2, 29, G1], [18.2, 26.9, G1], [16, 24, G1], [20, 24, G1], [19.3, 20.9, G1],
  [19.3, 20.9, G1], [19.3, 19.1, G1], [16, 16, G1], [21, 15, G1], [23, 18.2, G1],
];
// zusaetzliche Kanten (Treppen, Feuertreppe, Spruenge). Indizes werden im Server per Koordinate gesucht.
export const LINKS = [
  // Treppe: Fuss -> Lauf 1 -> Podest -> Lauf 2 -> oben
  { path: [[24.5, 28.6, 0], [25.4, 29, 0.1], [30, 29, 1.6], [31.1, 29.7, 1.7], [31.1, 30.5, 1.7], [30, 30.5, 1.85], [25.5, 30.5, 3.35], [24.4, 30, 3.4]] },
  // Feuertreppe: Fuss -> oben -> Tuer Archiv
  { path: [[48.9, 35.8, 0], [49.1, 34.8, 0.3], [49.1, 30.2, 3.2], [49.1, 28.8, 3.4]] },
  // Sprung vom Mauerdurchbruch ins Foyer (nur abwaerts)
  { path: [[23, 18.2, 3.4], [24.8, 18.2, 3.4], [26.5, 18.6, 0]], oneway: true },
  // Sprung durch das Bodenloch in den Heizungskeller (nur abwaerts)
  { path: [[44.8, 29.6, 3.4], [42.5, 31.5, 3.4], [41.5, 32.6, 0], [41, 34.5, 0]], oneway: true },
];

// ===================================================================== Angaben fuer die Grafik (Mehr-Karten-System)
export const ID = 'ruine';
export const NAME = 'Die Ruine';
export const ENV = { ground: 'grass', backdrop: true, fog: 0.022, moon: 0.75, mood: 'tag' };
export const DECOR = [
  ['ph_spray_paint_bottles', 26.5, 13.2, 0, 0.3, 'y'], ['ph_spray_paint_bottles', 46.8, 32, 0, 0.3, 'y'],
  ['ph_cardboard_box_01', 44.5, 24, 0, 0.45, 'y', true], ['ph_cardboard_box_01', 20, 13.5, 0, 0.45, 'y', true], ['ph_old_tyre', 55, 26, 0, 0.7, 'maxXZ', true],
  ['ph_metal_trash_can', 9.5, 36, 0, 0.75, 'y'], ['ph_metal_jerrycan', 45, 29.2, 0, 0.47, 'y', true], ['ph_barrel_01', 57, 19, 0, 0.9, 'y'],
  ['ph_portable_generator', 39.2, 34.8, 0, 0.62, 'maxXZ'], ['ph_barrel_01', 53.6, 12.5, 0, 0.9, 'y'],
];
DECOR.push(...XD);
// Zaunfelder (Modell): [von px, bis px, py]
// Zaunfelder (Modell): [von px, bis px, py] waagerecht, [von py, bis py, px, 'v'] senkrecht
export const FENCES = [[0, 60, 0.3], [0, 60, 47.7], [0, 48, 0.3, 'v'], [0, 48, 59.7, 'v']];
const OPEN_ROOF = [[22, 38, 20, 28], [24, 48, 12, 20], [38, 48, 20, 28]];
export function isIndoor(x, y, z) {
  const px = x + 30, py = 24 - z;
  if (px < 12 || px > 48 || py < 12 || py > 36) return false;
  if (y < FLOOR2 - 0.3) for (const [a, b, c, d] of OPEN_ROOF) if (px > a && px < b && py > c && py < d) return false;
  return true;
}

// ===================================================================== Lebendige Welt (src/world/Life.js)
export const LIFE = {
  fly: { alt: 15 },
  doves: [
    [W(29), 0, Z(8), 2.2], [W(18), 6.42, Z(24), 3, 5], [W(4.5), 2.5, Z(26), 2.2, 1.6], [W(30), 0, Z(44.5), 2],
    [W(53), 2.6, Z(15.2), 2.5, 1], [W(36), 6.42, Z(32), 6, 2.5], [W(24.5), 1.2, Z(40.5), 1.5, 0.12], [W(54), 0, Z(18), 1.6],
  ],
  rats: [
    [[W(14), Z(11.4)], [W(26), Z(11.4)]],
    [[W(11.4), Z(20)], [W(11.4), Z(33)]],
    [[W(15), Z(37.2)], [W(24), Z(37.2)]],
  ],
  cat: [[W(28.5), 1.0, Z(40.5)], [W(21), 1.0, Z(40.5)], [W(18), 0, Z(40.5)]],
  gullies: [[W(28.8), Z(8)], [W(52), Z(26.5)]],
  drips: [[W(15), 3.1, Z(30.5)], [W(21), 3.1, Z(33)], [W(37), 3.1, Z(29.5)]],
  radio: { p: [W(15.5), 0.78, Z(16.7)], yaw: 0.6 },
  extinguishers: [[W(26.6), Z(12.55), 0, 0], [W(44), Z(28.6), 0, Math.PI]],
  barrels: [[W(55.2), Z(19.8), 0], [W(56.3), Z(20.6), 0]],
  items: [
    ['bottle', W(9), 0.6, Z(8.8)], ['bottle2', W(10.2), 0.6, Z(8.8)], ['glass', W(11.4), 0.6, Z(8.8)], ['bottle', W(15), 0.78, Z(16.3)],
    ['pumpkin', W(37.2), 0.76, Z(14)], ['melon', W(38.4), 0.76, Z(14)],
    ...LX,
  ],
  // Geheimnisse: goldener Kuerbis im Schuppen, Quietscheente auf dem Waschbecken
  eggs: [['golden', W(6.2), 0, Z(24.8)], ['duck', W(12.6), 0.9, Z(31)]],
  panes: [],
};
