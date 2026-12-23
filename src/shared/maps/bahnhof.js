// Karte "Der Gueterbahnhof": groesste Karte (84 x 64 m). Gueterhalle im Westen, Gleise mit Waggons und Bahnsteig in der Mitte,
// Dienstgebaeude im Osten. Eine Fussgaengerbruecke verbindet Halle, Bahnsteig und Obergeschoss quer ueber die Gleise.
// Drei Wege von Sued nach Nord (Halle, Gleise, Gebaeude) plus der Weg oben: gut fuer 1 gegen 1 bis 3 gegen 3.
//
// Planmass: px nach Osten 0..84, py nach Norden 0..64. Welt: x = px - 42, z = 32 - py.
import { makeBuilder } from './builder.js';
import { debris, paper, cable, onTop } from './dress.js';

export const ID = 'bahnhof';
export const NAME = 'Der Güterbahnhof';
export const FLOOR2 = 3.6;
const CEIL = 3.4, TOP = 6.8, HALL = 7.4, EXT = 0.4, INT = 0.16, DECK = 0.9;
export const MAP_SIZE = { w: 84, d: 64 };
export const W = (px) => px - 42;
export const Z = (py) => 32 - py;
const { BOXES, PROPS, WALLS, pbox, wall, prop, stairs } = makeBuilder(W, Z);
const door = (a, b, h = 2.2, y0 = 0) => [a, b, y0 - 0.01, y0 + h];
const win = (a, w = 1.4, y0 = 0) => [a, a + w, y0 + 0.95, y0 + 2.25];

// ===================================================================== Gelaende + Grenzen
pbox(-20, -20, 104, 84, -1, 0, 'gravel', 'floor', { vis: false });
pbox(-1, -1, 0, 65, 0, 16, null, 'bound');
pbox(84, -1, 85, 65, 0, 16, null, 'bound');
pbox(-1, -1, 85, 0, 0, 16, null, 'bound');
pbox(-1, 64, 85, 65, 0, 16, null, 'bound');
for (const [a, b] of [[-0.4, 42], [42, 84.4]]) {
  pbox(a, -0.4, b, 0, 0, 3.4, 'slab', 'wall');
  pbox(a, 64, b, 64.4, 0, 3.4, 'slab', 'wall');
}
for (const [a, b] of [[0, 32], [32, 64]]) {
  pbox(-0.4, a, 0, b, 0, 3.4, 'slab', 'wall');
  pbox(84, a, 84.4, b, 0, 3.4, 'slab', 'wall');
}

// ===================================================================== Gueterhalle (px 6..30, py 18..46)
pbox(6, 18, 30, 46, -0.2, 0.03, 'garage', 'floor');
const HIGH = [[14, 17, 4.6, 6.2], [20, 23, 4.6, 6.2]];
wall('x', 18, 6, 30, 0, HALL, EXT, 'brick', { holes: [door(9, 12.6, 3.0), door(24, 25.4), win(15), win(19), ...HIGH], seed: 301 });
wall('x', 46, 6, 30, 0, HALL, EXT, 'brick', { holes: [door(9, 12.6, 3.0), door(24, 25.4), win(15), win(19), ...HIGH], seed: 302 });
wall('y', 6, 18, 46, 0, HALL, EXT, 'brick', { holes: [door(31, 33, 2.4), win(23), win(39.6), [22, 25, 4.6, 6.2], [39, 42, 4.6, 6.2]], seed: 303 });
wall('y', 30, 18, 46, 0, HALL, EXT, 'brick', { holes: [door(22, 25.6, 3.0), door(38.4, 42, 3.0), door(31.2, 32.8, 2.3, FLOOR2), win(27.6), win(35)], seed: 304 });
pbox(5.6, 17.6, 30.4, 46.4, HALL, HALL + 0.25, 'iron', 'floor');                       // Dach
// Laufsteg quer durch die Halle (Teil der Bruecke) mit zwei Treppen
pbox(6.2, 30, 30, 34, CEIL, FLOOR2, 'slab', 'floor');
stairs(12, 22, 14, 30, 0, FLOOR2, 12, 'y+', 'metal', true);
stairs(20, 34, 22, 42, 0, FLOOR2, 12, 'y-', 'metal', true);
for (const [a, b] of [[6.2, 11.95], [14.05, 30]]) pbox(a, 30, b, 30.06, FLOOR2, FLOOR2 + 1.0, 'metal', 'rail');
for (const [a, b] of [[6.2, 19.95], [22.05, 30]]) pbox(a, 33.94, b, 34, FLOOR2, FLOOR2 + 1.0, 'metal', 'rail');
for (const x of [9.6, 26]) for (const y of [30.2, 33.4]) pbox(x, y, x + 0.4, y + 0.4, 0, CEIL, 'concrete', 'wall');
// Lagerverschlag in der Nordwest-Ecke
wall('y', 13, 38, 46, 0, 2.8, INT, 'plaster', { holes: [door(40, 41.3)], seed: 305 });
wall('x', 38, 6, 13, 0, 2.8, INT, 'plaster', { holes: [door(8, 9.3)], seed: 306 });
pbox(6, 38, 13.1, 46, 2.8, 2.95, 'ceiling', 'floor');
// Meisterbuero in der Suedost-Ecke
wall('y', 23, 18, 21.4, 0, 2.8, INT, 'plaster', { holes: [door(19.4, 20.6)], seed: 307 });
wall('x', 21.4, 23, 30, 0, 2.8, INT, 'plaster', { holes: [door(27.4, 28.6), win(24.6, 1.8)], seed: 308 });
pbox(22.9, 18, 30, 21.5, 2.8, 2.95, 'ceiling', 'floor');
prop('desk', 25.6, 18.6, 27.4, 19.7, 0, 0.78);
prop('shelf', 10.0, 42.2, 10.7, 45.4, 0, 2.2);
prop('crate', 6.6, 39, 7.8, 40.2, 0, 1.1);
// Deckung in der Halle
prop('shelf', 16.6, 21, 17.3, 27, 0, 2.2);
prop('shelf', 26, 34.6, 26.7, 37.6, 0, 2.2);
for (const [x, y] of [[20, 23], [21.3, 23.1], [20.4, 26.6], [16, 38.6], [16.1, 39.9], [9, 26], [27.2, 27]]) prop('crate', x, y, x + 1.2, y + 1.2, 0, 1.1);
prop('crate', 20.6, 23, 21.8, 24.2, 1.1, 1.1);
prop('crate', 16, 39.2, 17.2, 40.4, 1.1, 1.1);
prop('car', 6.6, 21.5, 8.6, 26, 0, 1.45);
prop('tool', 28.4, 34.6, 29.3, 35.2, 0, 0.95);
prop(null, 9, 34.8, 11.4, 36.6, 0, 1.0, 'ghostwood', 'plywood');

// ===================================================================== Gleise mit Waggons
for (const t of [37, 41, 53]) {
  for (const s of [-0.75, 0.68]) for (const [a, b] of [[8, 32], [32, 56]]) pbox(t + s, a, t + s + 0.07, b, 0.05, 0.16, 'metal', 'deco');
  for (let y = 8.2; y < 55.8; y += 1.3) pbox(t - 1.25, y, t + 1.25, y + 0.24, 0, 0.07, 'wood', 'deco');
}
// Drehgestelle: zwei Bloecke je Fahrzeug (Boden bis Unterkante Fahrgestell), damit das Fahrgestell nicht in der Luft haengt
function bogies(t, y0, y1, hw = 1.0) {
  for (const k of [y0 + 0.55, y1 - 1.95]) pbox(t - hw, k, t + hw, k + 1.4, 0, 0.12, 'metal', 'prop');
}
// geschlossener Waggon: Fahrgestell + Kasten mit Rippen
function wagon(t, y0, y1, mat = 'iron') {
  bogies(t, y0, y1);
  pbox(t - 1.1, y0 + 0.3, t + 1.1, y1 - 0.3, 0.12, DECK, 'metal', 'prop');
  pbox(t - 1.4, y0, t + 1.4, y1, DECK, 3.5, mat, 'wall');
  pbox(t - 1.45, y0 - 0.05, t + 1.45, y1 + 0.05, 3.5, 3.62, 'metal', 'deco');
  for (let y = y0 + 1; y < y1; y += 2) for (const s of [-1.45, 1.4]) pbox(t + s, y, t + s + 0.05, y + 0.1, DECK, 3.5, 'metal', 'deco');
}
// offener Waggon: man kann hineinspringen (Tueren an beiden Seiten in der Mitte), Holzwaende sind durchschiessbar
function openWagon(t, y0, y1) {
  const m = (y0 + y1) / 2;
  bogies(t, y0, y1);
  pbox(t - 1.1, y0 + 0.3, t + 1.1, y1 - 0.3, 0.12, DECK - 0.1, 'metal', 'prop');
  pbox(t - 1.4, y0, t + 1.4, y1, DECK - 0.1, DECK, 'planks', 'floor');
  for (const s of [-1.4, 1.3]) {
    pbox(t + s, y0, t + s + 0.1, m - 1.3, DECK, 3.4, 'wood', 'wood');
    pbox(t + s, m + 1.3, t + s + 0.1, y1, DECK, 3.4, 'wood', 'wood');
  }
  pbox(t - 1.3, y0, t + 1.3, y0 + 0.1, DECK, 3.4, 'wood', 'wood');
  pbox(t - 1.3, y1 - 0.1, t + 1.3, y1, DECK, 3.4, 'wood', 'wood');
  pbox(t - 1.45, y0, t + 1.45, y1, 3.4, 3.5, 'iron', 'floor');
}
wagon(37, 11, 22);
wagon(37, 42, 53);
openWagon(41, 21.6, 30);
wagon(53, 15, 26);
wagon(53, 38, 49);
// Rangierlok (Norden) und Flachwagen mit Container (Sueden) auf dem mittleren Gleis
bogies(41, 44, 54, 0.95);
pbox(39.8, 44, 42.2, 54, 0.12, 1.1, 'metal', 'prop');
pbox(39.9, 44.2, 42.1, 50.4, 1.1, 2.5, 'iron', 'wall');
pbox(39.6, 50.4, 42.4, 53.6, 1.1, 3.7, 'iron', 'wall');
bogies(41, 10, 19, 0.95);
pbox(39.8, 10, 42.2, 19, 0.12, DECK, 'metal', 'prop');
prop('container', 39.8, 11.4, 42.2, 17.6, DECK, 2.6, 'prop', 'iron');
// Mauern: keine freie Sicht von Startbereich zu Startbereich
for (const [y0, y1] of [[7.4, 7.8], [56.2, 56.6]]) {
  pbox(34.6, y0, 43.2, y1, 0, 2.6, 'slab', 'wall');
  pbox(45.4, y0, 55.4, y1, 0, 2.6, 'slab', 'wall');
}

// ===================================================================== Bahnsteig (px 45..49, py 14..50)
pbox(45, 14, 49, 50, 0, DECK, 'pavement', 'floor');
stairs(45, 12.8, 49, 14, 0, DECK, 3, 'y+', 'concrete', true);
stairs(45, 50, 49, 51.2, 0, DECK, 3, 'y-', 'concrete', true);
stairs(46, 22, 48, 31, DECK, FLOOR2, 9, 'y+', 'metal', true);                          // Treppe zur Bruecke
pbox(45.2, 36, 48.8, 48, 3.7, 3.85, 'iron', 'floor');                                  // Bahnsteigdach Nord
pbox(45.2, 14.6, 48.8, 20.4, 3.7, 3.85, 'iron', 'floor');                              // Bahnsteigdach Sued
for (const y of [15.6, 20, 36.6, 42, 47.4]) pbox(46.9, y, 47.1, y + 0.2, DECK, 3.7, 'metal', 'wall');
prop(null, 46, 38.6, 48, 40.6, DECK, 2.3, 'prop', 'brick');                            // Kiosk (zu)
prop('crate', 45.3, 17, 46.5, 18.2, DECK, 1.1);
prop('crate', 47.6, 44.4, 48.8, 45.6, DECK, 1.1);
// Deckung zwischen den Gleisen
prop('crate', 43.0, 19.6, 44.2, 20.8, 0, 1.1);
prop('crate', 43.0, 41, 44.2, 42.2, 0, 1.1);
prop(null, 49.6, 31, 51.2, 32.8, 0, 1.0, 'ghostwood', 'plywood');
prop(null, 32.4, 27.6, 34.4, 28.4, 0, 1.05, 'prop', 'slab');
prop(null, 32.4, 36, 34.4, 36.8, 0, 1.05, 'prop', 'slab');
prop(null, 56, 29.4, 58, 30.2, 0, 1.05, 'prop', 'slab');
prop(null, 39.6, 35.6, 42.4, 36.4, 0, 1.05, 'prop', 'slab');

// ===================================================================== Bruecke (py 31..33)
pbox(30.2, 31, 60, 33, CEIL, FLOOR2, 'metal', 'floor');
for (const [a, b] of [[30.2, 45.95], [48.05, 59.8]]) pbox(a, 31, b, 31.06, FLOOR2, FLOOR2 + 1.05, 'metal', 'rail');
pbox(30.2, 32.94, 59.8, 33, FLOOR2, FLOOR2 + 1.05, 'metal', 'rail');
for (const x of [33.6, 43.6, 57.4]) pbox(x, 31.8, x + 0.4, 32.2, 0, CEIL, 'concrete', 'wall');
pbox(36.4, 32.86, 39, 32.94, FLOOR2, FLOOR2 + 1.1, 'iron', 'prop');                    // Blechtafeln am Gelaender (Deckung)
pbox(52, 31.06, 54.6, 31.14, FLOOR2, FLOOR2 + 1.1, 'iron', 'prop');

// ===================================================================== Dienstgebaeude (px 60..78, py 20..44, zwei Etagen)
pbox(60, 20, 78, 44, -0.2, 0.03, 'linoleum', 'floor');
// Zwischendecke mit Treppenauge [60..62.4] x [22..30]
pbox(62.4, 20, 78, 44, CEIL, FLOOR2, 'ceiling', 'floor');
pbox(60, 20, 62.4, 22, CEIL, FLOOR2, 'ceiling', 'floor');
pbox(60, 30, 62.4, 44, CEIL, FLOOR2, 'ceiling', 'floor');
pbox(59.8, 19.8, 78.2, 44.2, TOP, TOP + 0.25, 'ceiling', 'floor');
const FRONT = [door(64, 65.6, 2.4), win(69.6), win(74), win(62.6, 1.4, FLOOR2), win(69.6, 1.4, FLOOR2), win(74, 1.4, FLOOR2)];
wall('x', 20, 60, 78, 0, TOP, EXT, 'brick', { holes: FRONT, seed: 311 });
wall('x', 44, 60, 78, 0, TOP, EXT, 'brick', { holes: FRONT, seed: 312 });
wall('y', 60, 20, 44, 0, TOP, EXT, 'brick', { holes: [door(33.4, 35.2, 2.4), win(38), win(41), door(31.2, 32.8, 2.25, FLOOR2), win(36.4, 1.4, FLOOR2), win(40.4, 1.4, FLOOR2)], seed: 313 });
wall('y', 78, 20, 44, 0, TOP, EXT, 'brick', { holes: [door(30.4, 32), win(23), win(39), win(24, 1.4, FLOOR2), door(36.2, 37.6, 2.25, FLOOR2)], seed: 314 });
stairs(60.6, 22, 62.2, 30, 0, FLOOR2, 12, 'y+', 'concrete', true, { rails: [false, true] });
pbox(62.34, 22, 62.4, 30, FLOOR2, FLOOR2 + 1.0, 'metal', 'rail');
pbox(60.2, 21.94, 62.4, 22, FLOOR2, FLOOR2 + 1.0, 'metal', 'rail');
// Erdgeschoss: Wartesaal West, drei Raeume Ost
wall('y', 68, 20, 44, 0, CEIL, INT, 'plaster', { holes: [door(24.4, 25.8), door(31, 33), door(38.6, 40)], seed: 315 });
wall('x', 29, 68, 78, 0, CEIL, INT, 'plaster', { holes: [door(71, 72.3)], seed: 316 });
wall('x', 35, 68, 78, 0, CEIL, INT, 'plaster', { holes: [door(74, 75.3)], seed: 317 });
prop(null, 63.6, 36.2, 66.4, 37.2, 0, 1.05, 'ghostwood', 'plywood');                   // Schalter
prop(null, 64.2, 27.4, 66.0, 28.2, 0, 0.5, 'ghostwood', 'wood');
prop(null, 62.2, 40.6, 64.0, 41.4, 0, 0.5, 'ghostwood', 'wood');
prop('desk', 74.6, 24.6, 77.2, 26, 0, 0.78);
prop('cabinet', 69, 20.6, 70.2, 21.3, 0, 1.3);
prop('shelf', 77, 38.4, 77.7, 43, 0, 2.2);
prop('crate', 70.6, 41, 71.8, 42.2, 0, 1.1);
prop('crate', 71.9, 41.1, 73.1, 42.3, 0, 1.1);
// Obergeschoss
wall('y', 68, 20, 44, FLOOR2, TOP, INT, 'plaster', { holes: [door(23, 24.4, 2.2, FLOOR2), door(31, 32.6, 2.2, FLOOR2), door(40, 41.4, 2.2, FLOOR2)], seed: 318 });
wall('x', 28, 68, 78, FLOOR2, TOP, INT, 'wallpaper', { holes: [door(74.4, 75.7, 2.2, FLOOR2)], seed: 319 });
wall('x', 35, 68, 78, FLOOR2, TOP, INT, 'wallpaper', { holes: [door(70, 71.3, 2.2, FLOOR2)], seed: 320 });
prop('desk', 71, 20.6, 73.8, 22, FLOOR2, 0.78);
prop('cabinet', 63.2, 43.0, 64.4, 43.7, FLOOR2, 1.3);
prop('desk', 73, 41.6, 75.8, 43, FLOOR2, 0.78);
prop('crate', 65.6, 27, 66.8, 28.2, FLOOR2, 1.1);
prop('shelf', 73.4, 33.9, 77, 34.6, FLOOR2, 2.2);
prop(null, 64, 37, 66.2, 37.6, FLOOR2, 1.05, 'ghostwood', 'plywood');
// Feuertreppe Ost
stairs(78.2, 26, 79.7, 35.6, 0, FLOOR2, 12, 'y+', 'metal', false, { rails: [false, true] });
pbox(78.2, 35.6, 79.7, 38.2, CEIL, FLOOR2, 'metal', 'floor');
pbox(79.64, 35.6, 79.7, 38.2, FLOOR2, FLOOR2 + 1.0, 'metal', 'rail');
pbox(78.2, 38.14, 79.7, 38.2, FLOOR2, FLOOR2 + 1.0, 'metal', 'rail');

// ===================================================================== Containerplaetze und Vorplaetze
const CONT = [];
const box = (x, y, rot = 0, y0 = 0) => { const b = rot ? prop('container', x, y, x + 2.4, y + 6, y0, 2.6, 'prop', 'iron') : prop('container', x, y, x + 6, y + 2.4, y0, 2.6, 'prop', 'iron'); CONT.push(b); return b; };
box(3, 9); box(3, 9, 0, 2.6); box(13.6, 11.2); box(22.4, 8.4, 1); box(27.2, 13.2);          // Suedwest
box(3, 52.6); box(3, 52.6, 0, 2.6); box(13.6, 50.4); box(22.2, 49.6, 1); box(27.2, 48.6);   // Nordwest
box(60, 50.6); box(68.6, 48.2, 1); box(73.6, 52.2); box(73.6, 52.2, 0, 2.6);                // Nordost
box(59.4, 11); box(74, 9.4, 1); box(74, 9.4, 1, 2.6);                                       // Suedost
prop('car', 67, 9.6, 71.5, 11.6, 0, 1.45);
prop('car', 67, 13.4, 71.5, 15.4, 0, 1.45);
prop('car', 79.6, 44, 81.6, 48.5, 0, 1.45);
prop('car', 1.8, 25, 3.8, 29.5, 0, 1.45);
for (const [x, y] of [[33, 10.4], [32.6, 51.6], [57, 13.6], [56.4, 52.4], [18.6, 56.4], [64.4, 57.4], [18.4, 5.6], [63.6, 5.2]]) prop('crate', x, y, x + 1.2, y + 1.2, 0, 1.1);
for (const [x0, y0, x1, y1] of [[24, 4.4, 27, 5], [57, 4.4, 60, 5], [24, 59, 27, 59.6], [57, 59, 60, 59.6], [1.4, 38, 4.4, 38.6], [80, 21, 83, 21.6]]) prop(null, x0, y0, x1, y1, 0, 1.05, 'prop', 'slab');
const TREES = [[3, 14], [2.6, 48], [81.4, 14], [81.6, 56]];
for (const [x, y] of TREES) pbox(x - 0.25, y - 0.25, x + 0.25, y + 0.25, 0, 4, null, 'ghost');
const BUSHES = [[2.5, 6, 1.8], [2.4, 20, 1.7], [2.6, 43, 1.8], [2.5, 59, 1.8], [81.6, 6, 1.8], [82, 28, 1.5], [82, 40, 1.4], [77, 61.6, 1.7], [32.6, 45, 1.2], [57.6, 18.4, 1.3], [32.8, 19.6, 1.2], [57.6, 45, 1.3]];
for (const [x, y, r] of BUSHES) pbox(x - r * 0.75, y - r * 0.75, x + r * 0.75, y + r * 0.75, 0, 1.6, null, 'bush');

const X0 = BOXES.length, P0 = PROPS.length;                      // ab hier: neue Einrichtung (auf Detail 0 nur als einfache Quader, ohne Kleinkram)
// ===================================================================== Einrichtung 2 (Dezember 2026): Vorplaetze, Halle, Bahnsteig, Gleise
// Gruppen statt Einzelstuecke; Zerschiessbares (LX) steht nur auf Quadern der Karte (tools/check_float.mjs prueft Auflage, Wege, Schweben).
const XD = [], LX = [];
const dec = (model, px, py, y, size, axis = 'y', rot, tilt) => XD.push([model, px, py, y, size, axis, false, rot, tilt, true]);   // 10. Eintrag: neu (Detail 0 laesst es weg)
const PI2 = Math.PI / 2;
const sacks = (x, y, z0 = 0) => { for (const [dx, dy, dz, r] of [[0.0, 0.0, 0, 0.3], [0.4, 0.15, 0, 1.7], [0.15, 0.1, 0.17, 2.9]]) dec('ph_cement_bag', x + dx, y + dy, z0 + dz, 0.7, 'maxXZ', r); };
const pallet = (x, y, y0 = 0) => prop(null, x, y, x + 1.2, y + 0.9, y0, 0.15, 'ghostwood', 'plywood');
const tyres = (x, y, y0 = 0, r = 0.5) => { dec('ph_old_tyre', x, y, y0, 0.7, 'maxXZ', r, PI2); dec('ph_old_tyre', x + 0.02, y + 0.02, y0 + 0.19, 0.7, 'maxXZ', r + 1.2, PI2); };

// ---- Vorplaetze (vier Ecken, gespiegelt aber nicht gleich): Paletten mit Saecken, Fasser, Kistenstapel, Muell, Reifen, Schutt
// Suedwest
pallet(9.6, 4.0); sacks(10.2, 4.4, 0.15); prop('barrel', 15.0, 2.6, 15.6, 3.2, 0, 0.9); prop('barrel', 15.7, 2.9, 16.3, 3.5, 0, 0.9);
prop('crate', 20.0, 2.4, 21.2, 3.6, 0, 1.1); prop('crate', 21.3, 2.5, 22.5, 3.7, 0, 1.1); prop('crate', 20.6, 2.5, 21.8, 3.7, 1.1, 1.1);
tyres(7.0, 6.0); dec('ph_trashbag', 12.6, 10.4, 0, 0.5, 'y', 0.5); dec('ph_cardboard_box_01', 13.0, 9.9, 0, 0.45, 'y', 1.0); dec('ph_cardboard_box_01', 12.4, 9.5, 0, 0.45, 'y', 0.2);
debris(pbox, 401, 5.0, 1.0, 12.0, 3.4, 6, 0); debris(pbox, 402, 24.0, 8.0, 31.0, 12.0, 8, 0); paper(pbox, 403, 14.0, 5.0, 18.0, 8.0, 5, 0);
// Nordwest
pallet(9.6, 59.2); sacks(10.2, 59.6, 0.15); prop('barrel', 15.0, 60.8, 15.6, 61.4, 0, 0.9); prop('barrel', 15.7, 60.5, 16.3, 61.1, 0, 0.9);
prop('crate', 20.0, 60.4, 21.2, 61.6, 0, 1.1); prop('crate', 21.3, 60.3, 22.5, 61.5, 0, 1.1); prop('crate', 20.6, 60.4, 21.8, 61.6, 1.1, 1.1);
tyres(7.0, 57.4); dec('ph_trashbag', 12.6, 54.2, 0, 0.5, 'y', 0.9); dec('ph_cardboard_box_01', 13.0, 55.0, 0, 0.45, 'y', 1.6);
debris(pbox, 404, 5.0, 60.4, 12.0, 62.6, 6, 0); debris(pbox, 405, 24.0, 52.5, 31.0, 57.0, 8, 0); paper(pbox, 406, 14.0, 56.5, 18.0, 59.0, 5, 0);
// Nordost
pallet(70.0, 60.0); sacks(70.6, 60.4, 0.15); prop('barrel', 66.0, 61.0, 66.6, 61.6, 0, 0.9); prop('barrel', 66.7, 60.7, 67.3, 61.3, 0, 0.9);
prop('crate', 60.4, 60.4, 61.6, 61.6, 0, 1.1); prop('crate', 61.7, 60.3, 62.9, 61.5, 0, 1.1); dec('ph_wooden_crate_02', 62.6, 56.4, 0, 0.7, 'maxXZ', 0.2); dec('ph_wooden_crate_02', 63.5, 56.6, 0, 0.7, 'maxXZ', 1.1);
tyres(78.8, 58.6); dec('ph_trashbag', 73.2, 57.4, 0, 0.5, 'y', 0.4); dec('ph_cardboard_box_01', 74.9, 58.0, 0, 0.45, 'y', 1.5);
debris(pbox, 407, 58.0, 53.0, 64.0, 56.0, 7, 0); debris(pbox, 408, 76.0, 60.0, 82.0, 63.0, 6, 0); paper(pbox, 409, 66.0, 57.0, 71.0, 59.0, 5, 0);
// Suedost
pallet(70.0, 4.0); sacks(70.6, 4.4, 0.15); prop('barrel', 66.0, 2.6, 66.6, 3.2, 0, 0.9); prop('barrel', 66.7, 2.9, 67.3, 3.5, 0, 0.9);
prop('crate', 77.2, 2.4, 78.4, 3.6, 0, 1.1); prop('crate', 78.5, 2.5, 79.7, 3.7, 0, 1.1); prop('crate', 77.8, 2.5, 79.0, 3.7, 1.1, 1.1);
tyres(60.6, 7.0); dec('ph_trashbag', 72.0, 16.4, 0, 0.5, 'y', 0.7); dec('ph_cardboard_box_01', 72.5, 16.0, 0, 0.45, 'y', 0.3);
debris(pbox, 410, 58.0, 1.0, 66.0, 4.0, 7, 0); debris(pbox, 411, 74.0, 17.0, 80.0, 21.0, 6, 0); paper(pbox, 412, 60.0, 14.0, 64.0, 16.0, 5, 0);
// Sitzecke vor dem Dienstgebaeude (Ost) und Rampe der Halle (West)
dec('ph_painted_wooden_bench', 82.7, 35.2, 0, 1.5, 'maxXZ', PI2); dec('ph_metal_trash_can', 82.7, 33.8, 0, 0.75, 'y', 0.4);
dec('ph_painted_wooden_bench', 1.2, 33.4, 0, 1.5, 'maxXZ', PI2); dec('ph_metal_trash_can', 1.2, 35.6, 0, 0.75, 'y', 1.4);

// ---- Halle: Paletten, Saecke, Fasser, Reifen, Kartons an den Waenden; Schutt; Kabel
pallet(8.2, 29.2); sacks(8.8, 29.6, 0.15); dec('ph_cardboard_box_01', 11.6, 29.4, 0.03, 0.45, 'y', 2.0);
prop('barrel', 8.0, 31.6, 8.6, 32.2, 0, 0.9); prop('barrel', 8.7, 31.8, 9.3, 32.4, 0, 0.9); prop('barrel', 8.35, 32.5, 8.95, 33.1, 0, 0.9);
tyres(24.6, 24.6, 0.03); dec('ph_cardboard_box_01', 26.0, 23.9, 0.03, 0.45, 'y', 0.3); dec('ph_cardboard_box_01', 26.6, 24.2, 0.03, 0.45, 'y', 1.5);
prop('crate', 28.2, 30.6, 29.4, 31.8, 0, 1.1); dec('ph_plastic_crate_02', 28.6, 29.6, 0.03, 0.4, 'y', 0.5); dec('ph_trashbag', 28.0, 32.4, 0.03, 0.5, 'y', 1.0);
dec('ph_wooden_crate_02', 13.5, 31.0, 0.03, 0.7, 'maxXZ', 0.3); dec('ph_wooden_crate_02', 14.4, 31.3, 0.03, 0.7, 'maxXZ', 1.0);
debris(pbox, 413, 8.0, 19.0, 16.0, 21.0, 7, 0.03); debris(pbox, 414, 20.0, 29.6, 28.0, 33.6, 9, 0.03); debris(pbox, 415, 8.0, 35.0, 14.0, 38.0, 6, 0.03);
paper(pbox, 416, 16.0, 29.0, 22.0, 31.0, 6, 0.03); paper(pbox, 417, 24.0, 18.2, 27.0, 21.0, 5, 0.78);
cable(pbox, 7.0, 33.0, 27.0, 33.0, 0.03, 0.05, 'iron'); cable(pbox, 20.0, 33.0, 20.0, 29.6, 0.03, 0.05, 'iron');

// ---- Bahnsteig: Baenke, Kisten, Zeitungen, Fass, Schutt
dec('ph_painted_wooden_bench', 45.8, 34.4, DECK, 1.5, 'maxXZ', PI2); dec('ph_painted_wooden_bench', 45.8, 46.0, DECK, 1.5, 'maxXZ', PI2); dec('ph_painted_wooden_bench', 48.2, 17.6, DECK, 1.5, 'maxXZ', PI2);
dec('ph_potted_plant_04', 48.5, 35.2, DECK, 0.7, 'y'); dec('ph_wetfloorsign_01', 47.5, 36.4, DECK, 0.6, 'y', 0.3);
dec('ph_trashbag', 48.4, 46.5, DECK, 0.5, 'y', 0.2); dec('ph_cardboard_box_01', 48.0, 47.2, DECK, 0.45, 'y', 1.1);
dec('ph_wooden_stool_01', 48.3, 38.0, DECK, 0.45, 'y', 0.5);
paper(pbox, 418, 45.2, 15.0, 48.8, 21.0, 7, DECK); paper(pbox, 419, 45.2, 40.8, 48.8, 47.0, 7, DECK); debris(pbox, 420, 45.4, 24.0, 46.0, 30.8, 3, DECK, ['concrete'], 0.08);

// ---- Gleise: Schwellenstapel, Kisten, Fass, Kabeltrommel-Ersatz, Schotterhaufen zwischen den Gleisen
dec('ph_wooden_crate_02', 38.9, 46.4, 0, 0.7, 'maxXZ', 0.3); dec('ph_wooden_crate_02', 39.8, 46.6, 0, 0.7, 'maxXZ', 1.2);
dec('ph_wooden_crate_02', 58.2, 24.0, 0, 0.7, 'maxXZ', 0.6); dec('ph_plastic_crate_02', 58.6, 24.9, 0, 0.4, 'y', 0.3);
prop('barrel', 58.2, 19.0, 58.8, 19.6, 0, 0.9); dec('ph_cardboard_box_01', 58.4, 20.1, 0, 0.45, 'y', 0.6); tyres(58.4, 26.4);
dec('ph_metal_jerrycan', 36.0, 22.8, 0, 0.47, 'y', 0.3); dec('ph_oil_tin', 36.7, 22.6, 0, 0.25, 'y');
debris(pbox, 421, 34.0, 38.0, 38.4, 42.0, 8, 0, ['concrete', 'rubble', 'rubble']); debris(pbox, 422, 50.0, 40.0, 56.0, 46.0, 8, 0, ['concrete', 'rubble', 'rubble']);
debris(pbox, 423, 34.0, 18.0, 38.0, 24.0, 7, 0, ['concrete', 'rubble', 'rubble']); debris(pbox, 424, 52.0, 10.0, 56.0, 14.0, 6, 0, ['concrete', 'rubble', 'rubble']);
// Dienstgebaeude Wartesaal und Buero: Baenke, Papier
dec('ph_painted_wooden_bench', 62.8, 29.8, 0, 1.5, 'maxXZ', PI2); dec('ph_wooden_stool_01', 64.8, 31.0, 0, 0.45, 'y', 0.5);
paper(pbox, 425, 63.0, 22.0, 67.5, 27.0, 8, 0.03); paper(pbox, 426, 69.0, 22.0, 77.0, 28.0, 8, 0.03); paper(pbox, 427, 69.0, 36.0, 77.0, 43.0, 6, 0.03);

// ---- Zerschiessbares: alles, was die Karte an passenden Flaechen hat (Quader-Oberseiten, geprueft mit tools/check_float.mjs)
for (const b of BOXES) {
  if (b.mat === 'slab' && b.kind === 'prop') LX.push(...onTop(b, ['bottle', 'can', 'bottle2', 'can', 'glass'], Math.min(5, Math.max(2, Math.floor((Math.max(b.max[0] - b.min[0], b.max[2] - b.min[2]) - 0.3) / 0.7))), 0.18, 0));
}
for (const b of CONT) if (b.max[1] < 2.7 && b.min[1] < 0.1) LX.push(...onTop(b, ['bottle3', 'can', 'bottle', 'can'], 3, 0.8, 0));
let ci = 0;
for (const p of PROPS) {
  if (p.id === 'shelf' && p.box.max[1] < 2.3) LX.push(...onTop(p.box, ['jar', 'bottle3', 'can'], 3, 0.25));
  if (p.id === 'crate' && p.box.max[1] < 1.2 && (ci++ % 2 === 0)) LX.push(...onTop(p.box, ['can', 'bottle'], 1, 0.4, 0));
}
for (const b of BOXES) if (b.kind === 'wall' && b.mat === 'brick' && Math.abs(b.max[1] - 0.95) < 0.01 && Math.max(b.max[0] - b.min[0], b.max[2] - b.min[2]) > 0.9) LX.push(...onTop(b, ['bottle', 'can'], 2, 0.2, 0));

for (let i = X0; i < BOXES.length; i++) BOXES[i].x = true;
for (let i = P0; i < PROPS.length; i++) PROPS[i].x = true;

export const BOX_LIST = BOXES;
export const WALL_LIST = WALLS;
// Raeume fuer den Kleinkram: [px0, py0, px1, py1, y, Art]
export const ROOMS = [
  [6, 38, 13, 46, 0, 'lager'], [23, 18, 30, 21.4, 0, 'buero'], [14, 18, 23, 30, 0, 'werkstatt'], [13, 34, 30, 46, 0, 'lager'],
  [62.4, 20, 68, 44, 0, 'flur'], [68, 20, 78, 29, 0, 'buero'], [68, 35, 78, 44, 0, 'lager'],
  [68, 20, 78, 28, FLOOR2, 'buero'], [68, 35, 78, 44, FLOOR2, 'buero'], [62.4, 34, 68, 44, FLOOR2, 'flur'],
];
export const PROP_LIST = PROPS;
export const TREE_LIST = TREES.map(([x, y]) => [W(x), Z(y)]);
export const BUSH_LIST = BUSHES.map(([x, y, r]) => [W(x), Z(y), r]);

// ===================================================================== Optik
export const ENV = { ground: 'gravel', backdrop: true, fog: 0.018, moon: 0.8, mood: 'abend' };
export const GROUND_PATCHES = [
  { mat: 'asphalt', min: [W(0), Z(7)], max: [W(42), Z(0)] },
  { mat: 'asphalt', min: [W(42), Z(7)], max: [W(84), Z(0)] },
  { mat: 'asphalt', min: [W(0), Z(64)], max: [W(42), Z(57)] },
  { mat: 'asphalt', min: [W(42), Z(64)], max: [W(84), Z(57)] },
  { mat: 'asphalt', min: [W(58), Z(20)], max: [W(84), Z(7)] },
  { mat: 'asphalt', min: [W(0), Z(18)], max: [W(31), Z(7)] },
  { mat: 'grass', min: [W(0), Z(57)], max: [W(5), Z(18)] },
  { mat: 'grass', min: [W(80), Z(57)], max: [W(84), Z(20)] },
];
const GLASS = [];
const glassAt = (px, py, w, d, y = 0.03) => GLASS.push({ min: [W(px - w / 2), y, Z(py + d / 2)], max: [W(px + w / 2), y, Z(py - d / 2)] });
glassAt(15.7, 18.9, 2, 1.2); glassAt(19.7, 45.1, 2, 1.2); glassAt(70.3, 20.9, 2, 1.2); glassAt(74.7, 43.1, 2, 1.2);
glassAt(60.9, 38.7, 1.2, 2); glassAt(70.3, 20.9, 2, 1.2, FLOOR2 + 0.02);
export const GLASS_LIST = GLASS;
export const GRAFFITI = [
  { img: 0, p: [W(38.4), 2.0, Z(16)], side: '+x', w: 4.2 },
  { img: 4, p: [W(35.6), 2.1, Z(47)], side: '-x', w: 4.4 },
  { img: 1, p: [W(51.6), 2.0, Z(20)], side: '-x', w: 4.2 },
  { img: 2, p: [W(54.4), 2.1, Z(43)], side: '+x', w: 4.4 },
  { img: 3, p: [W(5.8), 1.6, Z(27)], side: '-x', w: 1.6 },
  { img: 5, p: [W(38), 1.5, Z(7.4)], side: '+z', w: 2.0 },
  { img: 0, p: [W(50), 1.4, Z(56.6)], side: '-z', w: 2.8 },
  { img: 4, p: [W(77.8), 1.6, Z(27)], side: '-x', w: 2.8 },
  { img: 1, p: [W(29.8), 1.6, Z(44)], side: '-x', w: 2.6 },
  { img: 2, p: [W(67.4), 1.6, Z(20)], side: '+z', w: 2.0 },
];
export const LIGHTS = [
  { type: 'lamp', p: [W(32.2), 0, Z(8.6)], color: 0xffb36b, power: 700 },
  { type: 'lamp', p: [W(57.4), 0, Z(55)], color: 0xffb36b, power: 700 },
  { type: 'lamp', p: [W(32.2), 0, Z(55)], color: 0xffb36b, power: 600 },
  { type: 'lamp', p: [W(57.4), 0, Z(9)], color: 0xffb36b, power: 600 },
  { type: 'security', p: [W(30.4), 5.6, Z(28.8)], color: 0xdfe9ff, power: 420, dir: [1, -0.8, 0] },
  { type: 'security', p: [W(59.6), 5.4, Z(35.4)], color: 0xdfe9ff, power: 420, dir: [-1, -0.8, 0] },
  { type: 'bulb', p: [W(17), 6.6, Z(24)], color: 0xfff0d8, power: 240 },
  { type: 'bulb', p: [W(17), 6.6, Z(40)], color: 0xfff0d8, power: 220, flicker: true },
  { type: 'bulb', p: [W(26.5), 2.6, Z(19.8)], color: 0xffcf9a, power: 60 },
  { type: 'bulb', p: [W(47), 3.55, Z(18)], color: 0xffd9a0, power: 90 },
  { type: 'bulb', p: [W(47), 3.55, Z(44)], color: 0xffd9a0, power: 90, flicker: true },
  { type: 'bulb', p: [W(65), 3.2, Z(32)], color: 0xdcefff, power: 130 },
  { type: 'bulb', p: [W(73), 3.2, Z(40)], color: 0xffbf80, power: 80, flicker: true },
  { type: 'bulb', p: [W(73), FLOOR2 + 2.9, Z(24)], color: 0xffcf9a, power: 90 },
  { type: 'bulb', p: [W(65), FLOOR2 + 2.9, Z(38)], color: 0xffc890, power: 80 },
  { type: 'fire', p: [W(20), 0.2, Z(60.6)], color: 0xff8a3c, power: 110, flicker: true },
  { type: 'fire', p: [W(72), 0.2, Z(5)], color: 0xff8a3c, power: 110, flicker: true },
];
// kleine Dinge ohne Spielwirkung: [Modell, px, py, y, Groesse, Achse, beweglich]
export const DECOR = [
  ['ph_barrel_01', 31.6, 20.8, 0, 0.9, 'y'], ['ph_barrel_01', 58.8, 23.4, 0, 0.9, 'y'], ['ph_barrel_03', 31.4, 43.4, 0, 0.9, 'y'],
  ['ph_old_tyre', 12, 7.8, 0, 0.7, 'maxXZ', true], ['ph_old_tyre', 70, 56.4, 0, 0.7, 'maxXZ', true],
  ['ph_cardboard_box_01', 18, 28.6, 0.03, 0.45, 'y', true], ['ph_cardboard_box_01', 27, 44.6, 0.03, 0.45, 'y', true],
  ['ph_wooden_crate_02', 28.8, 44.4, 0.03, 0.7, 'maxXZ'], ['ph_metal_trash_can', 45.4, 22.6, DECK, 0.75, 'y'], ['ph_metal_trash_can', 48.6, 37, DECK, 0.75, 'y'],
  ['ph_plastic_monobloc_chair_01', 66.6, 34.8, 0.03, 0.85, 'y', true], ['ph_metal_jerrycan', 15.2, 20, 0.03, 0.47, 'y', true],
  ['ph_portable_generator', 31.4, 27.4, 0, 0.62, 'maxXZ'],
];
DECOR.push(...XD);
export const FENCES = [];
export function isIndoor(x, y, z) {
  const px = x + 42, py = 32 - z;
  return (px > 6 && px < 30 && py > 18 && py < 46 && y < HALL) || (px > 60 && px < 78 && py > 20 && py < 44 && y < TOP);
}

// ===================================================================== Spielinhalte
const sp = (px, py, yaw, y = 0) => ({ p: [W(px), y, Z(py)], yaw });
const N = 0, S = Math.PI, E = -Math.PI / 2, WEST = Math.PI / 2;
const F0 = 0.03;
export const SPAWNS = {
  A: [sp(34, 2.6, N), sp(37.5, 4.2, N), sp(41, 2.6, N), sp(44.5, 4.2, N), sp(48, 2.6, N), sp(51.5, 4.2, N), sp(30.5, 3.6, N), sp(55, 3, N)],
  B: [sp(34, 61.4, S), sp(37.5, 59.8, S), sp(41, 61.4, S), sp(44.5, 59.8, S), sp(48, 61.4, S), sp(51.5, 59.8, S), sp(30.5, 60.4, S), sp(55, 61, S)],
  FREE: [sp(10, 3, N), sp(75, 3, N), sp(10, 61, S), sp(75, 58, S), sp(3, 35, E), sp(81, 33, WEST), sp(8.6, 43, E, F0), sp(19, 20, N, F0), sp(28, 40, WEST, F0),
    sp(76, 22.6, WEST, F0), sp(75, 37, WEST, F0), sp(75.4, 24.5, WEST, FLOOR2), sp(70.6, 38, WEST, FLOOR2), sp(8, 32, E, FLOOR2), sp(47, 49, S, DECK), sp(32, 32, E), sp(57, 36, WEST)],
};
export const OBJECTIVES = [
  { id: 'A', name: 'GÜTERHALLE', min: [W(22.6), -0.5, Z(44)], max: [W(28), 2.5, Z(38.4)] },
  { id: 'B', name: 'WARTESAAL', min: [W(63), -0.5, Z(35.4)], max: [W(67.6), 2.5, Z(29)] },
];
export const SECURE_TIME = 6;

// Wegpunkte: ein Raster ueber den freien Boden (automatisch) plus Punkte an Tueren und oben (von Hand).
const COL = BOXES.filter((b) => b.col && b.kind !== 'bound');
const free = (px, py, y, r = 0.45) => {
  const x = W(px), z = Z(py);
  return !COL.some((b) => x > b.min[0] - r && x < b.max[0] + r && z > b.min[2] - r && z < b.max[2] + r && b.max[1] > y + 0.32 && b.min[1] < y + 1.75);
};
const G1 = FLOOR2, WP = [];
const SHIFT = [[0, 0], [1.4, 0], [-1.4, 0], [0, 1.4], [0, -1.4], [1.4, 1.4], [-1.4, -1.4]];
for (let px = 2; px <= 82; px += 5) for (let py = 2.5; py <= 62; py += 4.9) {
  // steckt der Rasterpunkt in einem Hindernis, ein Stueck daneben versuchen
  for (const [dx, dy] of SHIFT) {
    const x = px + dx, y = py + dy;
    if (x < 0.8 || x > 83.2 || y < 0.8 || y > 63.2 || !free(x, y, 0.03)) continue;
    WP.push([+x.toFixed(2), +y.toFixed(2)]);
    break;
  }
}
WP.push(
  // Tore und Tueren der Halle
  [10.8, 16.6], [10.8, 19.4], [24.7, 16.6], [24.7, 19.4], [22, 20], [28, 20.4], [28, 22.6], [10.8, 47.4], [24.7, 44.6], [24.7, 47.4],
  [31.4, 23.8], [28.6, 23.8], [31.4, 40.2], [28.6, 40.2], [4.6, 32], [7.4, 32], [8.6, 37], [8.6, 39], [11.8, 40.6], [14.2, 40.6], [13, 21], [21, 43], [18.6, 32], [23.6, 32],
  // Dienstgebaeude unten
  [64.8, 18.6], [64.8, 21.4], [64.8, 42.6], [64.8, 45.4], [58.6, 34.3], [61.4, 34.3], [66.9, 25.1], [69.2, 25.1], [66.8, 32], [69.2, 32], [66.9, 39.3], [69.2, 39.3],
  [71.6, 27.8], [71.6, 30.2], [74.6, 33.8], [74.6, 36.2], [76.6, 31.2], [80.6, 31.2], [61.4, 21.2], [63.4, 24], [81, 26], [79, 24.8],
  // zwischen den Gleisen
  [44.3, 10.4], [44.3, 13], [44.3, 18], [44.5, 25], [44.5, 30], [44.5, 35], [44.5, 39.6], [44.5, 46], [44.3, 53], [50.2, 13], [50.2, 18], [50.2, 24], [50.2, 29], [50.2, 36], [50.2, 42], [50.2, 48], [50.2, 53],
  [34.6, 12], [34.4, 17], [34.6, 24], [35, 30], [35, 34], [34.6, 40], [34.6, 47], [34.6, 53], [55.6, 14], [55.6, 20], [55.4, 27], [55.6, 36], [55.6, 42], [55.6, 50], [38, 23.8], [38.4, 27], [38.4, 32], [38.4, 37], [38, 40.4], [41, 32], [41, 41.2],
  // Bahnsteig
  [47, 11.8], [47, 52.2], [45.7, 15.5, DECK], [48.2, 16, DECK], [48.4, 20, DECK], [45.6, 21, DECK], [47, 21.2, DECK], [48.5, 26, DECK], [48.5, 31, DECK], [47, 34.4, DECK], [45.5, 37.6, DECK], [48.5, 41.6, DECK], [45.6, 44, DECK], [47, 49, DECK],
  // oben: Laufsteg, Bruecke, Obergeschoss
  [8, 32, G1], [13, 31, G1], [17, 32, G1], [21, 33, G1], [27, 32, G1], [29.4, 32, G1], [31, 32, G1], [36, 32, G1], [42, 32, G1], [47, 32, G1], [52, 32, G1], [58, 32, G1], [59.4, 32, G1], [60.8, 32, G1],
  [61.4, 31, G1], [64, 31.8, G1], [64, 26, G1], [66, 22, G1], [66.9, 23.7, G1], [69.1, 23.7, G1], [66.9, 31.8, G1], [69.1, 31.8, G1], [63, 35.5, G1], [66.9, 40.7, G1], [69.1, 40.7, G1], [63, 41, G1],
  [75, 26.8, G1], [75, 29.2, G1], [72, 25, G1], [70.6, 33.8, G1], [70.6, 36.2, G1], [72, 31.4, G1], [76.8, 36.9, G1], [79, 36.9, G1], [74, 38.6, G1],
);
export const WAYPOINTS = WP;
export const LINKS = [
  { path: [[13, 21, 0], [13, 22.6, 0.3], [13, 29.6, 3.5], [13, 31, G1]] },
  { path: [[21, 43, 0], [21, 41.4, 0.3], [21, 34.4, 3.5], [21, 33, G1]] },
  { path: [[61.4, 21.2, 0], [61.4, 22.4, 0.3], [61.4, 29.6, 3.5], [61.4, 31, G1]] },
  { path: [[79, 24.8, 0], [79, 26.4, 0.3], [79, 35.2, 3.5], [79, 36.9, G1]] },
  { path: [[47, 21.2, DECK], [47, 22.4, 1.2], [47, 30.6, 3.5], [47, 32, G1]] },
  { path: [[47, 11.8, 0], [47, 13.4, 0.5], [47, 14.8, DECK], [45.7, 15.5, DECK]] },
  { path: [[47, 52.2, 0], [47, 50.6, 0.5], [47, 49, DECK]] },
];

// ===================================================================== Leben und Zerstoerbares (src/world/Life.js)
export const LIFE = {
  fly: { alt: 15 },
  doves: [
    [W(33), 0, Z(33.8), 2.4], [W(18), HALL + 0.25, Z(30), 8, 4], [W(47), 3.85, Z(42), 1.4, 4], [W(37), 3.62, Z(16.5), 1, 4],
    [W(53), 3.62, Z(43.5), 1, 4], [W(69), TOP + 0.25, Z(33), 6, 6], [W(58), 0, Z(24), 2], [W(16.6), 2.6, Z(12.4), 2.4, 0.8],
  ],
  rats: [
    [[W(8), Z(17.4)], [W(23), Z(17.4)]], [[W(8), Z(46.7)], [W(23), Z(46.7)]],
    [[W(62), Z(19.5)], [W(76), Z(19.5)]], [[W(62), Z(44.6)], [W(76), Z(44.6)]],
  ],
  gullies: [[W(20), Z(5)], [W(66), Z(5)], [W(20), Z(60)], [W(66), Z(60)]],
  drips: [[W(28), 3.3, Z(32)], [W(40), 3.3, Z(32)], [W(47), 3.6, Z(38)], [W(66), 3.3, Z(40)]],
  radio: { p: [W(26.4), 0.78, Z(19.2)], yaw: 0 },
  extinguishers: [[W(29.4), Z(36.4), 0, -Math.PI / 2], [W(67.7), Z(36), 0, -Math.PI / 2]],
  barrels: [[W(31), Z(18.6), 0], [W(58.8), Z(42.6), 0], [W(29), Z(45), 0], [W(80.6), Z(24), 0]],
  items: [
    ['bottle', W(64.2), 1.05, Z(36.7)], ['bottle2', W(64.7), 1.05, Z(36.6)], ['glass', W(65.4), 1.05, Z(36.8)], ['bottle', W(66), 1.05, Z(36.6)],
    ['bottle2', W(10), 1.0, Z(35.6)], ['bottle', W(10.5), 1.0, Z(35.8)], ['glass', W(33.2), 1.05, Z(28)], ['bottle', W(33.8), 1.05, Z(36.4)],
    ['pumpkin', W(45.9), DECK + 1.1, Z(17.6)], ['melon', W(48.2), DECK + 1.1, Z(45)],
    ...LX,
  ],
  // Geheimnisse: goldener Kuerbis im offenen Waggon (Ecke), Quietscheente auf dem Schreibtisch im Obergeschoss
  eggs: [['golden', W(40.1), DECK, Z(29.4)], ['duck', W(73.4), FLOOR2 + 0.78, Z(21.2)]],
};
