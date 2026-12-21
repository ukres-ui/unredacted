// Karte "Der Hinterhof": Berliner Altbau-Block bei Nacht. Strasse mit Kiosk, Hausdurchfahrt, Treppenhaus,
// Wohnungen in zwei Etagen, Hof mit Mauer, Auto und Schuppen, Werkstatt mit Buero-Empore, Waschkueche,
// Hintergasse. Viele kurze Sichtlinien: Gegner tauchen erst spaet auf.
//
// Planmass: px nach Osten 0..56, py nach Norden 0..50. Welt: x = px - 28, z = 25 - py.
import { makeBuilder } from './builder.js';
import { debris, paper, cable, row, onTop } from './dress.js';

export const ID = 'hof';
export const NAME = 'Der Hinterhof';
export const FLOOR2 = 3.3;
const CEIL = 3.1, TOP = 6.4, EXT = 0.4, INT = 0.14;
export const MAP_SIZE = { w: 56, d: 50 };
export const W = (px) => px - 28;
export const Z = (py) => 25 - py;
const { BOXES, PROPS, WALLS, pbox, wall, prop, stairs } = makeBuilder(W, Z);

const DOOR = 2.15;
const WIN = [0.9, 2.2], WIN2 = [FLOOR2 + 0.9, FLOOR2 + 2.2];
const win = (a, w = 1.3, [u, o] = WIN) => [a, a + w, u, o];
const door = (a, b, h = DOOR, y0 = 0) => [a, b, y0 - 0.01, y0 + h];

// ===================================================================== Gelaende + Grenzen
pbox(-20, -20, 76, 70, -1, 0, 'cobble', 'floor', { vis: false });
pbox(-1, -1, 0, 51, 0, 14, null, 'bound');
pbox(56, -1, 57, 51, 0, 14, null, 'bound');
pbox(-1, -1, 57, -0.3, 0, 14, null, 'bound');                              // endet an der Fassade der Haeuserzeile (kein Spalt von 30 cm)
pbox(-1, 50, 57, 51, 0, 14, null, 'bound');
// gegenueberliegende Haeuserzeile (Kulisse, massiv) und Brandwaende links/rechts
pbox(-4, -3, 60, -0.3, 0, 13, 'brick', 'wall');
pbox(-0.6, 7, 0, 31, 0, 12.5, 'brick', 'wall');
pbox(56, 7, 56.6, 31, 0, 12.5, 'brick', 'wall');
pbox(-0.6, 31, 0, 50, 0, 4.2, 'brick', 'wall');
pbox(56, 31, 56.6, 50, 0, 4.2, 'brick', 'wall');
pbox(-0.6, 50, 56.6, 50.6, 0, 3.2, 'brick', 'wall');                      // Mauer hinter der Gasse
pbox(0, 5, 56, 7, 0, 0.12, 'pavement', 'floor');                          // Gehweg (Bordstein)
// Strassenenden: Bauabsperrung aus Wellblech (statt unsichtbarer Wand am Kartenrand)
pbox(0, -0.3, 0.4, 7, 0, 2.4, 'iron', 'wall');
pbox(55.6, -0.3, 56, 7, 0, 2.4, 'iron', 'wall');

// ===================================================================== Vorderhaus (py 7..17, zwei Etagen + Fassade bis 9.8)
pbox(2, 7, 54, 17, -0.2, 0.03, 'linoleum', 'floor');
pbox(20, 7, 25, 17, 0.03, 0.05, 'cobble', 'deco');                        // Durchfahrt: Pflaster
pbox(31, 7, 54, 17, 0.03, 0.05, 'planks', 'deco');                        // Wohnung EG: Dielen
pbox(37, 13, 41, 17, 0.05, 0.06, 'tilesw', 'deco');                       // Bad
// Zwischendecke mit Treppenauge [26.8..31]x[11.2..14.2]
pbox(2, 7, 25, 17, CEIL, FLOOR2, 'ceiling', 'floor');
pbox(25, 7, 31, 11.2, CEIL, FLOOR2, 'ceiling', 'floor');
pbox(25, 11.2, 26.8, 14.2, CEIL, FLOOR2, 'ceiling', 'floor');
pbox(25, 14.2, 31, 17, CEIL, FLOOR2, 'ceiling', 'floor');
pbox(31, 7, 54, 17, CEIL, FLOOR2, 'ceiling', 'floor');
pbox(2, 7, 25, 17, FLOOR2, FLOOR2 + 0.02, 'planks', 'deco');
pbox(31, 7, 54, 17, FLOOR2, FLOOR2 + 0.02, 'planks', 'deco');
// Dach (Kulisse: Fassade laeuft weiter hoch)
pbox(2, 7, 54, 17, TOP, TOP + 0.25, 'ceiling', 'floor');

// Aussenwaende Vorderhaus
// Sued (Strasse): Kiosk-Schaufenster, Kiosk-Tuer, Durchfahrt, Haustuer, Wohnungsfenster
wall('x', 7, 2, 54, 0, 9.8, EXT, 'brick', { holes: [
  [3.2, 8.6, 0.55, 2.5], door(9.2, 10.6, 2.3), [11.2, 18.6, 0.55, 2.5],           // Kiosk: grosse Schaufenster (zerschlagen)
  [20, 25, -0.01, 3.0],                                                           // Durchfahrt
  door(26.2, 27.5, 2.4),                                                          // Haustuer
  win(33), win(37.5), win(43), win(48.5),
  win(4, 1.3, WIN2), win(8.5, 1.3, WIN2), win(14, 1.3, WIN2), win(18.5, 1.3, WIN2), win(27.3, 1.2, WIN2),
  win(33, 1.3, WIN2), win(37.5, 1.3, WIN2), win(43, 1.3, WIN2), win(48.5, 1.3, WIN2),
], seed: 101 });
// Nord (Hof)
wall('x', 17, 2, 54, 0, 9.8, EXT, 'brick', { holes: [
  door(5.5, 6.8), win(13),                                                        // Kiosk Hintertuer + Fenster
  [20, 25, -0.01, 3.0],                                                           // Durchfahrt
  door(28.6, 29.8), win(33.5), win(44), door(50, 51.2),                           // Treppenhaus-Tuer, Wohnung, Hintertuer Kinderzimmer
  win(4, 1.3, WIN2), win(10, 1.3, WIN2), win(16, 1.3, WIN2), win(27.6, 1.2, [FLOOR2 + 1.2, FLOOR2 + 2.4]),
  win(34, 1.3, WIN2), win(42, 1.3, WIN2), win(49, 1.3, WIN2),
], seed: 102 });
wall('y', 2, 7, 17, 0, 9.8, EXT, 'brick', { seed: 103 });
wall('y', 54, 7, 17, 0, 9.8, EXT, 'brick', { seed: 104 });

// Erdgeschoss innen
wall('y', 20, 7, 17, 0, CEIL, EXT, 'plaster', { seed: 111 });                                       // Kiosk | Durchfahrt
wall('y', 25, 7, 17, 0, CEIL, EXT, 'plaster', { holes: [door(15, 16.2)], seed: 112 });              // Durchfahrt | Treppenhaus
wall('y', 31, 7, 17, 0, CEIL, INT, 'plaster', { holes: [door(8, 9.2)], seed: 113 });                // Hausflur | Wohnzimmer
wall('x', 13, 31, 41, 0, CEIL, INT, 'wallpaper', { holes: [door(32.6, 33.8)], seed: 114 });         // Wohnzimmer | Kueche/Bad
wall('y', 37, 13, 17, 0, CEIL, INT, 'wallpaper', { holes: [door(14.8, 15.9)], seed: 115 });         // Kueche | Bad
wall('y', 41, 7, 17, 0, CEIL, INT, 'wallpaper', { holes: [door(9.5, 10.7), door(14.5, 15.7)], seed: 116 });
wall('x', 12, 41, 54, 0, CEIL, INT, 'wallpaper', { holes: [door(45.8, 47)], seed: 117 });           // Schlafzimmer | Kinderzimmer
wall('y', 11.5, 7, 17, 0, CEIL, INT, 'plaster', { holes: [door(13.8, 15)], seed: 118 });            // Kiosk: Lager hinten
wall('x', 12.5, 2, 11.5, 0, CEIL, INT, 'plaster', { holes: [door(4.2, 5.4)], seed: 119 });

// Obergeschoss innen
wall('y', 12, 7, 17, FLOOR2, TOP, INT, 'wallpaper', { holes: [door(11, 12.2, DOOR, FLOOR2), door(15, 16.2, DOOR, FLOOR2)], seed: 121 });
wall('y', 25, 7, 17, FLOOR2, TOP, EXT, 'plaster', { holes: [door(14.8, 16, DOOR, FLOOR2)], seed: 122 });
wall('y', 31, 7, 17, FLOOR2, TOP, INT, 'plaster', { holes: [door(15, 16.2, DOOR, FLOOR2)], seed: 123 });
wall('x', 14, 31, 54, FLOOR2, TOP, INT, 'wallpaper', { holes: [door(34, 35.2, DOOR, FLOOR2), door(42, 43.2, DOOR, FLOOR2), door(50, 51.2, DOOR, FLOOR2)], seed: 124 });
wall('y', 39, 7, 14, FLOOR2, TOP, INT, 'wallpaper', { seed: 125 });
wall('y', 47, 7, 14, FLOOR2, TOP, INT, 'wallpaper', { holes: [[9, 11, FLOOR2 - 0.01, FLOOR2 + 2.2]], seed: 126 }); // eingetretene Tuer/Durchbruch
wall('x', 11, 2, 8, FLOOR2, FLOOR2 + 1.1, INT, 'wallpaper', { seed: 127 });                        // halbhohe Trennwand (Deckung)
// Langer Flur OG (py 14..17) ueber die ganze Hauslaenge px 2..54: 52 m Sichtlinie fuer Feuergefechte.
// Westteil bekommt eine Flurwand mit drei Zimmertueren; Ostteil (ab px 31) hatte den Flur schon.
wall('x', 14, 2, 25, FLOOR2, TOP, INT, 'wallpaper', { holes: [door(4.5, 5.7, DOOR, FLOOR2), door(15, 16.2, DOOR, FLOOR2), door(21, 22.2, DOOR, FLOOR2)], seed: 128 });
// Deckung im Flur (an den Seiten, Mitte bleibt frei)
prop('cabinet', 8.6, 16.25, 9.8, 16.95, FLOOR2, 1.3);                      // alter Schrank an der Wand
prop('crate', 18.2, 14.05, 19.4, 15.0, FLOOR2, 1.0);                      // Umzugskisten
prop('crate', 37.0, 16.0, 38.2, 16.95, FLOOR2, 1.0);
prop('crate', 38.3, 16.1, 39.5, 16.95, FLOOR2, 0.8);
prop(null, 46.0, 14.05, 46.9, 14.9, FLOOR2, 1.05, 'ghostwood', 'plywood');  // umgekippte Kommode (Holz: Kugeln gehen durch)

// Gelaender am Treppenauge oben
pbox(26.8, 14.17, 31, 14.23, FLOOR2, FLOOR2 + 1.0, 'metal', 'rail');
pbox(26.77, 11.2, 26.83, 12.7, FLOOR2, FLOOR2 + 1.0, 'metal', 'rail');

// Treppenhaus (U-Treppe): beide Laeufe massiver Beton (Lauf 2 bis zum Boden gefuellt, keine Luft darunter), Gelaender an den offenen Seiten
const RISE = FLOOR2 / 2;
stairs(26.8, 11.2, 30.0, 12.7, 0, RISE, 8, 'x+', 'concrete', true);
pbox(30.0, 11.2, 31, 14.2, 0, RISE, 'concrete', 'floor');
stairs(26.8, 12.7, 30.0, 14.2, RISE, FLOOR2, 8, 'x-', 'concrete', true, { base: 0, rails: [true, true] });
pbox(30.0, 14.15, 31, 14.21, RISE + 0.05, RISE + 0.95, 'metal', 'rail');                   // Podest: Nordkante

// ===================================================================== Hof (py 17..31)
pbox(14, 23.8, 30, 24.3, 0, 1.15, 'brick', 'wall');                       // niedrige Hofmauer (Deckung)
pbox(30, 23.8, 30.5, 26.5, 0, 1.15, 'brick', 'wall');
// Fahrradschuppen / Holzverschlag (begehbar, Eingang West)
pbox(42, 24, 50, 24.12, 0, 2.5, 'planks', 'wood');
pbox(42, 29.38, 50, 29.5, 0, 2.5, 'planks', 'wood');
pbox(49.88, 24, 50, 29.5, 0, 2.5, 'planks', 'wood');
wall('y', 42.06, 24, 29.5, 0, 2.5, 0.12, 'planks', { holes: [door(25.6, 27.2, 2.1)], kind: 'wood', seed: 131 });
pbox(41.8, 23.8, 50.2, 29.7, 2.5, 2.6, 'iron', 'prop');
// Hof-Einrichtung
prop('car', 33.5, 18.6, 38, 20.6, 0, 1.45);
prop('bin', 0.4, 18.0, 1.6, 19.0, 0, 1.1);
prop('bin', 1.8, 18.0, 3.0, 19.0, 0, 1.1);
prop('bin', 3.2, 18.0, 4.4, 19.0, 0, 1.1);
const picnic = prop('picnic', 19.4, 27.4, 21.4, 29.0, 0, 0.78);
const crates1 = prop('crate', 32, 27.6, 33.2, 28.8, 0, 1.0);
prop('crate', 33.3, 27.7, 34.5, 28.9, 0, 1.0);
prop('crate', 32.6, 27.9, 33.8, 29.1, 1.0, 1.0);
prop('stove', 26.6, 27.6, 27.4, 28.4, 0, 1.0);
prop(null, 42.6, 24.6, 44.4, 25.2, 0, 0.9, 'ghostwood', 'plywood');
prop('tool', 47.5, 28.2, 49.6, 29.1, 0, 1.0);
// Waeschestangen
for (const [x, y] of [[8, 21], [8, 27], [16, 21]]) pbox(x - 0.04, y - 0.04, x + 0.04, y + 0.04, 0, 2.1, 'metal', 'rail');

// ===================================================================== Werkstatt (Hinterhaus px 12..40, py 31..44, Halle 5 m hoch)
const WH = 5.0;
pbox(12, 31, 54, 44, -0.2, 0.03, 'garage', 'floor');
pbox(2, 31, 12, 44, -0.2, 0.03, 'tilesw', 'floor');
pbox(12, 31, 40, 44, WH, WH + 0.25, 'slab', 'floor');
pbox(2, 31, 12, 44, 3.2, 3.45, 'ceiling', 'floor');
pbox(40, 31, 54, 44, 3.2, 3.45, 'ceiling', 'floor');
// Aussenwaende
wall('x', 31, 12, 40, 0, WH, EXT, 'brick', { holes: [[21.5, 26.5, -0.01, 3.4], door(33, 34.2), win(15, 2.2, [1.4, 3.2]), win(28, 2.2, [1.4, 3.2])], seed: 141 });
wall('x', 44, 12, 40, 0, WH, EXT, 'brick', { holes: [win(16, 2.2, [2.2, 3.6]), win(24, 2.2, [2.2, 3.6])], seed: 142 });
wall('x', 31, 2, 12, 0, 3.2, EXT, 'brick', { holes: [door(5, 6.2), win(8.5, 1.4)], seed: 143 });
wall('x', 44, 2, 12, 0, 3.2, EXT, 'brick', { holes: [door(3, 4.2)], seed: 144 });
wall('x', 31, 40, 54, 0, 3.2, EXT, 'brick', { holes: [door(45, 46.2), win(49, 1.4)], seed: 145 });
wall('x', 44, 40, 54, 0, 3.2, EXT, 'brick', { holes: [door(50, 51.2)], seed: 146 });
wall('y', 2, 31, 44, 0, 3.2, EXT, 'brick', { seed: 147 });
wall('y', 54, 31, 44, 0, 3.2, EXT, 'brick', { seed: 148 });
wall('y', 12, 31, 44, 0, WH, EXT, 'plaster', { holes: [door(33, 34.2), win(40, 1.4)], seed: 149 });
wall('y', 40, 31, 44, 0, WH, EXT, 'plaster', { holes: [door(41, 42.2)], seed: 150 });
// Waschkueche | Abstellraum
wall('x', 37.5, 2, 12, 0, 3.2, INT, 'plaster', { holes: [door(7, 8.2)], seed: 151 });
// Lager: Trennwand mit Durchgang
wall('y', 47, 31, 44, 0, 3.2, INT, 'plaster', { holes: [door(36, 37.4)], seed: 152 });
// Buero-Empore in der Werkstatt (px 32..40, py 37..44, Boden 2.8)
const MZ = 2.8;
pbox(32, 37, 40, 44, MZ - 0.2, MZ, 'metal', 'floor');
for (const [x, y] of [[32.1, 37.1], [32.1, 43.8]]) pbox(x - 0.1, y - 0.1, x + 0.1, y + 0.1, 0, MZ - 0.2, 'metal', 'prop');
wall('x', 37, 32, 40, MZ, WH, 0.12, 'plaster', { holes: [door(38.5, 39.95, DOOR, MZ), [33, 37, MZ + 1.0, MZ + 2.0]], seed: 153 });
wall('y', 32, 37, 44, MZ, WH, 0.12, 'plaster', { holes: [[38.5, 42.5, MZ + 1.0, MZ + 2.0]], seed: 154 });
// Metalltreppe zur Empore (entlang der Ostwand, nach Norden steigend)
stairs(38.6, 32.0, 39.9, 37.0, 0, MZ, 12, 'y+', 'metal', false, { rails: [true, false] });
// Werkstatt-Einrichtung
prop('car', 15.5, 35.2, 20, 37.2, 0, 1.45);
prop('bench', 13, 42.6, 16.5, 43.6, 0, 0.95);
const bench2 = prop('bench', 22, 42.6, 25.5, 43.6, 0, 0.95);
const tchest = prop('toolchest', 17.2, 42.8, 18.4, 43.6, 0, 1.15);
prop('shelf', 27, 43.0, 31, 43.7, 0, 2.2);
prop('welder', 23.2, 37.4, 24.2, 38.2, 0, 1.0);
prop('crate', 29.5, 33.5, 30.7, 34.7, 0, 1.0);
prop('crate', 30.8, 33.6, 32.0, 34.8, 0, 1.0);
prop('tyres', 13, 40, 14.4, 41.4, 0, 0.9);
prop(null, 26, 36, 28, 36.6, 0, 1.3, 'prop', 'metal');                    // Hebebuehne (Saeulen)
prop(null, 26, 39.4, 28, 40, 0, 1.3, 'prop', 'metal');
const desk2 = prop('desk', 33, 41.8, 35.6, 43.2, MZ, 0.78);
prop('cabinet', 38.5, 43.0, 39.7, 43.7, MZ, 1.3);
// Waschkueche + Abstellraum
prop(null, 2.5, 36.5, 6.0, 37.25, 0, 0.95, 'prop', 'metal');              // Waschmaschinen-Reihe
const trockner = prop(null, 9.8, 35.0, 11.6, 36.2, 0, 1.0, 'prop', 'metal');               // Trockner
prop('shelf', 2.4, 40, 3.1, 43.4, 0, 2.2);
prop('crate', 8.5, 41.8, 9.7, 43.0, 0, 1.0);
prop('crate', 10, 41.9, 11.2, 43.1, 0, 1.0);
// Lager
prop('shelf', 41, 42.9, 45, 43.6, 0, 2.2);
prop('shelf', 48, 38, 48.7, 42, 0, 2.2);
prop('shelf', 52.6, 33, 53.3, 37, 0, 2.2);
const lcr = prop('crate', 43, 34, 44.2, 35.2, 0, 1.0);
const lcr2 = prop('crate', 43.1, 35.3, 44.3, 36.5, 0, 1.0);
prop('cabinet', 41, 31.5, 42.2, 32.2, 0, 1.3);

// ===================================================================== Strasse + Gasse
prop('car', 4, 2.2, 8.5, 4.2, 0, 1.45);
prop('car', 36, 2.0, 40.5, 4.0, 0, 1.45);
prop('car', 46.5, 2.3, 51, 4.3, 0, 1.45);
prop('hydrant', 30.6, 5.6, 31.0, 6.0, 0.12, 0.75);
prop('utility', 18.4, 5.4, 19.4, 6.0, 0.12, 1.3);
const cont1 = prop('container', 4, 46.2, 10, 48.6, 0, 2.6, 'prop', 'iron');
const cont2 = prop('container', 30, 47, 36, 49.5, 0, 2.6, 'prop', 'iron');
prop(null, 18, 45.2, 20.5, 47.0, 0, 1.0, 'ghostwood', 'plywood');      // Paletten
prop(null, 18.2, 45.4, 20.3, 46.8, 1.0, 0.5, 'ghostwood', 'plywood');
prop('trash', 43, 45, 44.2, 46, 0, 0.8, 'ghostwood');
prop('trash', 44.5, 45.1, 45.5, 45.9, 0, 0.7, 'ghostwood');
prop('stove', 52, 46.5, 52.8, 47.3, 0, 1.0);

// Neue Deckung (Welt-Update): lange Geraden aufbrechen
prop('crate', 44.5, 19.6, 45.7, 20.8, 0, 1.0);                         // Hof Ost: Kisten statt freier Flaeche
prop('crate', 45.8, 19.7, 47.0, 20.9, 0, 1.0);
// Baeume + Buesche (Sichtschutz)
const TREES = [[10, 28.5], [49, 21], [25, 47.5]];
for (const [x, y] of TREES) pbox(x - 0.25, y - 0.25, x + 0.25, y + 0.25, 0, 4, null, 'ghost');
const BUSHES = [[3.6, 23, 1.6], [3.4, 28.5, 1.8], [12.5, 19.4, 1.3], [23.5, 20.5, 1.4], [27.5, 21.5, 1.2], [38.5, 27.5, 1.6],
  [52.5, 19.5, 1.5], [52.8, 24.5, 1.6], [16, 29.6, 1.5], [36, 23.8, 1.3], [13.5, 46.8, 1.4], [40, 47.8, 1.5], [26.5, 29.8, 1.1]];
for (const [x, y, r] of BUSHES) pbox(x - r * 0.75, y - r * 0.75, x + r * 0.75, y + r * 0.75, 0, 1.6, null, 'bush');

const X0 = BOXES.length, P0 = PROPS.length;                      // ab hier: neue Einrichtung (auf Detail 0 nur als einfache Quader, ohne Kleinkram)
// ===================================================================== Einrichtung 2 (Dezember 2026): Hof, Strasse, Gasse, Werkstatt
// Gruppen statt Einzelstuecke; Zerschiessbares (LX) steht nur auf Quadern der Karte (tools/check_float.mjs prueft Auflage, Wege, Schweben).
const XD = [], LX = [];
const dec = (model, px, py, y, size, axis = 'y', rot, tilt) => XD.push([model, px, py, y, size, axis, false, rot, tilt, true]);   // 10. Eintrag: neu (Detail 0 laesst es weg)
const lifeOn = (box, kinds, n, m, off) => LX.push(...onTop(box, kinds, n, m, off));
const PI2 = Math.PI / 2;

// ---- Hof West: Kistenlager an der Wand, Fass und Reifen, Schutt
const cr1 = prop('crate', 0.6, 25.2, 1.8, 26.4, 0, 1.0), cr2 = prop('crate', 1.9, 25.3, 3.1, 26.5, 0, 1.0);
prop('crate', 1.2, 25.3, 2.4, 26.5, 1.0, 0.8);
prop('barrel', 0.6, 26.7, 1.2, 27.3, 0, 0.9); dec('ph_old_tyre', 2.4, 27.4, 0, 0.7, 'maxXZ', 0.5, PI2); dec('ph_old_tyre', 2.5, 27.5, 0.19, 0.7, 'maxXZ', 1.2, PI2);
dec('ph_cardboard_box_01', 3.5, 25.5, 0, 0.45, 'y', 0.4); dec('ph_trashbag', 3.8, 26.3, 0, 0.5, 'y', 1.2);
debris(pbox, 301, 0.4, 22.0, 3.0, 24.8, 8, 0); debris(pbox, 302, 5.0, 28.6, 9.0, 30.0, 6, 0);
lifeOn(cr1, ['can', 'bottle'], 2, 0.3);

// ---- Hof Mitte: Sitzecke ums Feuerfass, Bank, Kisten
dec('ph_painted_wooden_bench', 29.6, 26.9, 0, 1.5, 'maxXZ', PI2); dec('ph_wooden_stool_01', 28.9, 29.0, 0, 0.45, 'y'); dec('ph_wooden_stool_01', 27.0, 29.1, 0, 0.45, 'y', 1.0);
dec('ph_wooden_bucket_02', 25.6, 28.9, 0, 0.3, 'y');
debris(pbox, 303, 16.0, 25.0, 21.0, 26.8, 7, 0);
paper(pbox, 304, 22.0, 20.5, 27.0, 23.0, 7, 0);
dec('ph_painted_wooden_chair_01', 18.1, 22.6, 0, 0.9, 'y', 1.1, PI2);                         // umgekippter Stuhl

// ---- Hof Ost: Paletten mit Saecken, Tonnen, Wanne
prop('barrel', 40.2, 18.2, 40.8, 18.8, 0, 0.9); prop('barrel', 40.9, 18.4, 41.5, 19.0, 0, 0.9); dec('ph_cardboard_box_01', 41.9, 18.6, 0, 0.45, 'y', 0.5);
const pal2 = prop(null, 49.0, 22.0, 50.2, 23.1, 0, 0.15, 'ghostwood', 'plywood');
for (const [x, y, z, r] of [[49.4, 22.4, 0.15, 0.3], [49.8, 22.7, 0.15, 1.7], [49.6, 22.5, 0.33, 2.9]]) dec('ph_cement_bag', x, y, z, 0.7, 'maxXZ', r);
dec('ph_plastic_crate_02', 51.0, 26.0, 0, 0.4, 'y', 0.5); dec('ph_plastic_crate_02', 51.0, 26.5, 0.0, 0.4, 'y', 0.1); dec('ph_metal_jerrycan', 51.6, 26.9, 0, 0.47, 'y', 0.8);
debris(pbox, 305, 50.0, 18.4, 54.0, 21.0, 7, 0); debris(pbox, 306, 40.0, 29.0, 46.0, 30.0, 5, 0);
lifeOn(pal2, ['can'], 1, 0.4);

// ---- Strasse (Gehweg py 5..7): Muelltonnen, Kartons an der Fassade, Absperrungen, Reifen am Auto
for (const [x, k] of [[5.4, 0.2], [15.4, 1.4], [29.0, 2.0], [41.0, 0.9], [52.0, 1.9]]) dec('ph_metal_trash_can', x, 6.0, 0.12, 0.75, 'y', k);
dec('ph_painted_wooden_bench', 36.2, 6.3, 0.12, 1.5, 'maxXZ', 0.0);
prop('barrier', 23.4, 4.6, 25.4, 5.2, 0, 0.95); prop('barrier', 11.0, 4.0, 13.0, 4.6, 0, 0.95);
dec('ph_cardboard_box_01', 7.0, 6.1, 0.12, 0.45, 'y', 0.3); dec('ph_cardboard_box_01', 7.5, 6.3, 0.12, 0.45, 'y', 1.3); dec('ph_trashbag', 8.0, 6.2, 0.12, 0.5, 'y', 0.2);
dec('ph_old_tyre', 6.0, 5.2, 0, 0.7, 'maxXZ', 0.7, PI2); dec('ph_old_tyre', 6.1, 5.25, 0.19, 0.7, 'maxXZ', 2.0, PI2);
dec('ph_wetfloorsign_01', 17.2, 5.9, 0.12, 0.6, 'y', 0.4);
debris(pbox, 307, 12.0, 0.6, 18.0, 2.0, 5, 0); debris(pbox, 308, 41.0, 4.6, 46.0, 5.6, 5, 0);

// ---- Gasse (py 44..50): Muell, Reifen, Fass, Kisten an der Mauer, Hinterhof der Container
for (const [x, k] of [[12.5, 0.3], [13.3, 1.2], [33.4, 2.1], [36.4, 0.6], [41.5, 1.7]]) dec('ph_trashbag', x, 44.9, 0, 0.5, 'y', k);
prop('crate', 40.0, 45.0, 41.2, 46.2, 0, 1.0); prop('crate', 41.3, 45.1, 42.5, 46.3, 0, 1.0); dec('ph_cardboard_box_01', 42.9, 45.4, 0, 0.45, 'y', 0.9);
dec('ph_old_tyre', 11.6, 46.4, 0, 0.7, 'maxXZ', 0.4, PI2); dec('ph_old_tyre', 11.62, 46.42, 0.19, 0.7, 'maxXZ', 1.4, PI2); dec('ph_old_tyre', 12.9, 47.5, 0, 0.7, 'maxXZ', 2.6, PI2);
prop('barrel', 28.5, 48.0, 29.1, 48.6, 0, 0.9); prop('barrel', 29.1, 48.4, 29.7, 49.0, 0, 0.9); dec('ph_plastic_crate_02', 27.6, 49.1, 0, 0.4, 'y', 0.3);
dec('ph_wooden_crate_02', 46.4, 46.8, 0, 0.7, 'maxXZ', 0.2); dec('ph_wooden_crate_02', 47.3, 46.6, 0, 0.7, 'maxXZ', 1.0); dec('ph_cardboard_box_01', 46.9, 47.4, 0, 0.45, 'y', 0.5);
debris(pbox, 309, 14.0, 46.0, 22.0, 48.5, 8, 0); debris(pbox, 310, 38.0, 47.0, 44.0, 49.0, 7, 0); debris(pbox, 311, 53.0, 44.5, 55.5, 47.0, 4, 0);
paper(pbox, 312, 26.0, 45.0, 30.0, 47.0, 6, 0);

// ---- Werkstatt: Werkbank-Kleinkram, Oelflecken-Schutt, Kabel
dec('ph_metal_jerrycan', 21.2, 43.1, 0, 0.47, 'y', 0.9); dec('ph_oil_tin', 20.6, 43.0, 0, 0.25, 'y'); dec('ph_wooden_bucket_02', 33.0, 38.6, 0, 0.3, 'y');
dec('ph_plastic_crate_02', 36.2, 34.0, 0, 0.4, 'y', 0.4); dec('ph_plastic_crate_02', 36.8, 34.3, 0, 0.4, 'y', 1.6); dec('ph_cardboard_box_01', 37.4, 33.4, 0, 0.45, 'y', 0.2);
dec('ph_old_tyre', 31.0, 37.2, 0, 0.7, 'maxXZ', 0.9, PI2); dec('ph_old_tyre', 31.02, 37.22, 0.19, 0.7, 'maxXZ', 0.1, PI2);
debris(pbox, 313, 14.0, 32.0, 24.0, 34.6, 8, 0.03); debris(pbox, 314, 32.0, 38.0, 39.0, 41.6, 8, 0.03);
paper(pbox, 315, 14.0, 38.0, 22.0, 41.0, 6, 0.03); paper(pbox, 316, 33.0, 41.9, 35.5, 43.1, 4, WH + 0.78);
cable(pbox, 14.2, 31.4, 38.6, 31.4, 2.9, 0.08, 'metal');
LX.push(...row(['can', 'bottle', 'can', 'bottle2'], W(13.3), Z(43.1), W(16.2), Z(43.1), 0.95, 4));            // Werkbank West (ohne Radio, Schraubstock)
lifeOn(bench2, ['can', 'bottle3', 'glass', 'can'], 4, 0.25);
lifeOn(tchest, ['jar'], 1, 0.3);
lifeOn(desk2, ['mug', 'can'], 2, 0.4);

// ---- Zerschiessbares: Hofmauer, Hofmauer Ost, Picnic, Kisten, Container, Waschkueche, Lager, Hausmauern (niedrige Fensterbrett-Mauern)
for (let i = 0; i < 6; i++) LX.push([['can', 'bottle', 'glass', 'bottle2', 'can', 'jar'][i], W(14.8 + i * 2.4), 1.15, Z(24.05)]);          // Hofmauer: gesamte Laenge
for (let i = 0; i < 3; i++) LX.push([['can', 'bottle3', 'bottle'][i], W(30.25), 1.15, Z(24.6 + i * 0.8)]);                                  // Mauerknick
lifeOn(picnic, ['can', 'can'], 2, 0.2);
lifeOn(crates1, ['can', 'bottle'], 2, 0.3);
for (const [a, b] of [[33.0, 34.3], [37.5, 38.8], [43.0, 44.3], [48.5, 49.8]]) LX.push(...row(['bottle', 'can'], W(a + 0.2), Z(7.0), W(b - 0.2), Z(7.0), 0.9, 2));        // Fensterbrett-Mauerstuecke zur Strasse
for (const [a, b] of [[13.0, 14.3], [34.0, 34.8], [44.0, 45.3]]) LX.push(...row(['glass', 'can'], W(a + 0.2), Z(17.0), W(b - 0.2), Z(17.0), 0.9, 2));
for (const bx of [cont1, cont2]) lifeOn(bx, ['bottle3', 'can', 'bottle', 'can'], 4, 0.6, 0);
LX.push(...row(['can', 'jar', 'can'], W(2.55), Z(36.9), W(5.9), Z(36.9), 0.95, 3));                        // Waschmaschinen-Reihe
lifeOn(trockner, ['bottle', 'can'], 2, 0.3);
lifeOn(lcr, ['can', 'bottle2'], 2, 0.2); lifeOn(lcr2, ['glass', 'can'], 2, 0.2);

for (let i = X0; i < BOXES.length; i++) BOXES[i].x = true;
for (let i = P0; i < PROPS.length; i++) PROPS[i].x = true;

export const BOX_LIST = BOXES;
export const WALL_LIST = WALLS;
// Raeume fuer Einrichtung/Kleinkram (Client): [px0, py0, px1, py1, Boden-Hoehe, Art]
export const ROOMS = [
  [2, 7, 11.5, 12.5, 0, 'kiosk'], [11.5, 7, 20, 17, 0, 'kiosk'], [2, 12.5, 11.5, 17, 0, 'lager'],
  [20, 7, 25, 17, 0, 'durchfahrt'], [25, 7, 31, 11.2, 0, 'treppe'], [25, 14.2, 31, 17, 0, 'treppe'],
  [31, 7, 41, 13, 0, 'wohnen'], [31, 13, 37, 17, 0, 'kueche'], [37, 13, 41, 17, 0, 'bad'], [41, 7, 54, 12, 0, 'schlafen'], [41, 12, 54, 17, 0, 'kinder'],
  [2, 7, 12, 14, FLOOR2, 'wohnen'], [12, 7, 25, 14, FLOOR2, 'wohnen'], [2, 14, 25, 17, FLOOR2, 'flur'], [25, 14.2, 31, 17, FLOOR2, 'treppe'],
  [31, 7, 39, 14, FLOOR2, 'schlafen'], [39, 7, 47, 14, FLOOR2, 'wohnen'], [47, 7, 54, 14, FLOOR2, 'kinder'], [31, 14, 54, 17, FLOOR2, 'flur'],
  [12, 31, 40, 44, 0, 'werkstatt'], [2, 31, 12, 37.5, 0, 'wasch'], [2, 37.5, 12, 44, 0, 'lager'], [40, 31, 47, 44, 0, 'lager'], [47, 31, 54, 44, 0, 'lager'],
  [32, 37, 40, 44, MZ, 'buero'],
  [0, 17, 56, 31, 0, 'hof'], [0, 44, 56, 50, 0, 'gasse'],
];
export const PROP_LIST = PROPS;
export const TREE_LIST = TREES.map(([x, y]) => [W(x), Z(y)]);
export const BUSH_LIST = BUSHES.map(([x, y, r]) => [W(x), Z(y), r]);

// ===================================================================== Optik
export const ENV = { ground: 'cobble', backdrop: false, fog: 0.028, moon: 0.55 };
export const GROUND_PATCHES = [
  { mat: 'asphalt', min: [W(0), Z(5)], max: [W(56), Z(0)] },
  { mat: 'pavement', min: [W(0), Z(7)], max: [W(56), Z(5)] },
  { mat: 'asphalt', min: [W(0), Z(50)], max: [W(56), Z(44.2)] },
  { mat: 'grass', min: [W(2.2), Z(31)], max: [W(9), Z(25)] },
  { mat: 'grass', min: [W(14), Z(30.8)], max: [W(19), Z(27)] },
];
const GLASS = [];
const glassAt = (px, py, w, d, y = 0.12) => GLASS.push({ min: [W(px - w / 2), y, Z(py + d / 2)], max: [W(px + w / 2), y, Z(py - d / 2)] });
glassAt(6, 6.2, 5, 1.4); glassAt(15, 6.2, 6.5, 1.4); glassAt(6, 7.9, 4.5, 1.2, 0.03); glassAt(15, 7.9, 6, 1.2, 0.03);
glassAt(13.6, 17.8, 1.6, 1.2, 0); glassAt(34.2, 17.9, 1.6, 1.2, 0); glassAt(16.1, 30.3, 2.4, 1.2, 0); glassAt(29.1, 30.3, 2.4, 1.2, 0);
glassAt(16.1, 31.8, 2.4, 1.0, 0.03); glassAt(29.1, 31.8, 2.4, 1.0, 0.03); glassAt(49.6, 30.3, 1.6, 1.0, 0);
glassAt(27.9, 15.2, 1.4, 1.0, FLOOR2 + 0.02); glassAt(10.6, 16.2, 1.6, 1.0, FLOOR2 + 0.02);
export const GLASS_LIST = GLASS;
export const GRAFFITI = [
  { img: 0, p: [W(20.2), 1.5, Z(11)], side: '+x', w: 2.6 },
  { img: 1, p: [W(24.8), 1.6, Z(9.5)], side: '-x', w: 2.2 },
  { img: 3, p: [W(24.8), 1.5, Z(13.2)], side: '-x', w: 1.2 },
  { img: 4, p: [W(19), 1.7, Z(31.2)], side: '+z', w: 3.0 },
  { img: 2, p: [W(8), 1.5, Z(44.2)], side: '-z', w: 2.4 },
  { img: 5, p: [W(38), 1.4, Z(44.2)], side: '-z', w: 1.4 },
  { img: 1, p: [W(28), 1.7, Z(-0.3)], side: '-z', w: 3.4 },
  { img: 0, p: [W(48), 1.6, Z(-0.3)], side: '-z', w: 2.4 },
  { img: 2, p: [W(28), FLOOR2 + 1.5, Z(16.8)], side: '-z', w: 1.6 },
  { img: 4, p: [W(46.8), FLOOR2 + 1.5, Z(8.5)], side: '-x', w: 1.8 },
  { img: 3, p: [W(0), 1.6, Z(38)], side: '+x', w: 1.4 },
];
export const LIGHTS = [
  { type: 'lamp', p: [W(14), 0, Z(5.8)], color: 0xffb36b, power: 700 },
  { type: 'lamp', p: [W(44), 0, Z(5.8)], color: 0xffb36b, power: 700 },
  { type: 'bulb', p: [W(10), 2.8, Z(12)], color: 0xdcefff, power: 120, flicker: true },          // Kiosk (Neonroehre)
  { type: 'bulb', p: [W(28), 2.85, Z(9)], color: 0xffc58a, power: 90, flicker: true },           // Hausflur
  { type: 'bulb', p: [W(28), FLOOR2 + 2.7, Z(15.5)], color: 0xffc58a, power: 70, flicker: false },
  { type: 'bulb', p: [W(36), 2.8, Z(10)], color: 0xffcf9a, power: 60, flicker: false },          // Wohnzimmer, Stehlampe
  { type: 'bulb', p: [W(7), FLOOR2 + 2.6, Z(12)], color: 0xffbf80, power: 55, flicker: true },
  { type: 'bulb', p: [W(8), FLOOR2 + 2.75, Z(15.5)], color: 0xffc890, power: 45, flicker: false },  // langer Flur OG
  { type: 'bulb', p: [W(19.5), FLOOR2 + 2.75, Z(15.5)], color: 0xffc890, power: 40, flicker: true },
  { type: 'bulb', p: [W(44), FLOOR2 + 2.75, Z(15.5)], color: 0xffd2a0, power: 45, flicker: false },
  { type: 'security', p: [W(25), 4.6, Z(30.6)], color: 0xdfe9ff, power: 300, dir: [0, -0.8, -1] },
  { type: 'bulb', p: [W(19), 4.5, Z(38)], color: 0xfff0d8, power: 150, flicker: false },         // Werkstatt Hallenlampen
  { type: 'bulb', p: [W(30), 4.5, Z(38)], color: 0xfff0d8, power: 110, flicker: true },
  { type: 'bulb', p: [W(36), MZ + 1.9, Z(40.5)], color: 0xffd9a0, power: 50, flicker: false },   // Buero
  { type: 'work', p: [W(7), 0.05, Z(34)], color: 0xfff1d0, power: 120, flicker: true },          // Waschkueche
  { type: 'bulb', p: [W(50), 2.8, Z(37)], color: 0xffbf80, power: 70, flicker: true },           // Lager
  { type: 'fire', p: [W(27), 0.2, Z(28)], color: 0xff8a3c, power: 110, flicker: true },
  { type: 'fire', p: [W(52.4), 0.2, Z(46.9)], color: 0xff8a3c, power: 110, flicker: true },
];
// kleine Dinge ohne Spielwirkung: [Modell, px, py, y, Groesse, Achse, beweglich]
export const DECOR = [
  ['ph_spray_paint_bottles', 21, 16.5, 0, 0.3, 'y'], ['ph_cardboard_box_01', 5.5, 15.8, 0, 0.45, 'y', true], ['ph_cardboard_box_01', 6.1, 15.9, 0, 0.45, 'y', true],
  ['ph_plastic_crate_02', 8.5, 16.2, 0, 0.35, 'y', true], ['ph_plastic_crate_02', 30.2, 16.3, 0, 0.35, 'y', true],
  ['ph_potted_plant_02', 31.6, 7.6, 0, 0.9, 'y'], ['ph_sofa_02', 35.5, 11.8, 0, 2.0, 'maxXZ'], ['ph_dining_table', 34.5, 15.2, 0, 1.4, 'maxXZ'],
  ['ph_dining_chair_02', 33.4, 15.4, 0, 0.9, 'y', true], ['ph_dining_chair_02', 35.6, 15.0, 0, 0.9, 'y', true],
  ['ph_painted_wooden_cabinet', 53.2, 9.5, 0, 1.8, 'y'], ['ph_old_bed_frame', 51, 14.5, 0, 2.0, 'maxXZ'], ['ph_wooden_bookshelf_worn', 41.8, 8.2, 0, 1.9, 'y'],
  ['ph_vintage_cabinet_01', 3.0, 12, FLOOR2, 1.6, 'y'], ['ph_sofa_02', 16, 9, FLOOR2, 2.0, 'maxXZ'], ['ph_small_wooden_table_01', 18, 12, FLOOR2, 0.8, 'maxXZ', true],
  ['ph_old_bed_frame', 33.5, 9, FLOOR2, 2.0, 'maxXZ'], ['ph_wooden_bookshelf_worn', 45.5, 8, FLOOR2, 1.9, 'y'], ['ph_plastic_monobloc_chair_01', 52, 10, FLOOR2, 0.85, 'y', true],
  ['ph_plastic_monobloc_chair_01', 21, 26.5, 0, 0.85, 'y', true], ['ph_plastic_monobloc_chair_01', 18.6, 28.6, 0, 0.85, 'y', true],
  ['ph_old_tyre', 13.6, 34.5, 0, 0.7, 'maxXZ', true], ['ph_ladder_sectioned_01', 31.5, 43.3, 0, 2.4, 'y'], ['ph_metal_jerrycan', 25, 42.2, 0, 0.47, 'y', true],
  ['ph_bench_vice_01', 14.5, 43.1, 0.95, 0.25, 'y'], ['ph_plastic_crate_02', 45.5, 43, 0, 0.35, 'y', true], ['ph_barrel_01', 53, 43, 0, 0.9, 'y'],
  ['ph_utility_box_01', 1.1, 20, 0, 1.0, 'y'], ['ph_industrial_wall_lamp', 24.5, 30.8, 3.6, 0.35, 'y'],
  ['ph_metal_trash_can', 22, 6.2, 0.12, 0.75, 'y'], ['ph_cardboard_box_01', 54.5, 45.2, 0, 0.45, 'y', true], ['ph_old_tyre', 49, 47.5, 0, 0.7, 'maxXZ', true],
];
DECOR.push(...XD);
export const FENCES = [];
export function isIndoor(x, y, z) {
  const px = x + 28, py = 25 - z;
  if (px > 2 && px < 54 && py > 7 && py < 17) return !(px > 20 && px < 25 && y < CEIL);      // Durchfahrt zaehlt als draussen
  if (px > 2 && px < 54 && py > 31 && py < 44) return true;
  return false;
}

// ===================================================================== Spielinhalte
const MZY = MZ;
const sp = (px, py, yaw, y = 0) => ({ p: [W(px), y, Z(py)], yaw });
const N = 0, S = Math.PI, E = -Math.PI / 2, WEST = Math.PI / 2;
export const SPAWNS = {
  A: [sp(10, 2.6, N), sp(14, 4.2, N), sp(18, 2.8, N), sp(24, 4.0, N), sp(29, 2.6, N), sp(33, 4.2, N), sp(42, 3, N), sp(53, 2.5, N)],
  B: [sp(12, 47.5, S), sp(16, 48.5, S), sp(23, 48.6, S), sp(27, 46.4, S), sp(38, 46, S), sp(42, 48.6, S), sp(47, 47, S), sp(54, 48.5, S)],
  FREE: [sp(3, 3, N), sp(54, 6, WEST), sp(22, 12, N), sp(5, 10, E), sp(45, 15, WEST), sp(10, 13, E, FLOOR2), sp(50, 10, WEST, FLOOR2),
    sp(6, 21, E), sp(46, 22, WEST), sp(20, 39, E), sp(6, 40, E), sp(50, 41, WEST), sp(3, 48, E), sp(54, 48, WEST), sp(36, 40, S, MZY)],
};
export const OBJECTIVES = [
  { id: 'A', name: 'WERKSTATT', min: [W(13.5), -0.5, Z(42)], max: [W(25), 2.5, Z(34)] },
  { id: 'B', name: 'WASCHKUECHE', min: [W(2.5), -0.5, Z(37)], max: [W(11.5), 2.5, Z(31.5)] },
];
export const SECURE_TIME = 6;

const G1 = FLOOR2;
export const WAYPOINTS = [
  // Strasse + Gehweg
  [3, 2.5], [10, 1.5], [16, 2.5], [22.5, 2.5], [28, 2], [34, 1.3], [42, 1.4], [48, 1.2], [54, 3], [12, 6], [22.5, 6], [26.8, 6], [44, 6], [54, 6], [2, 6],
  // Kiosk
  [9.9, 6.2], [9.9, 8.2], [6, 9.5], [9, 10.8], [10.8, 14.4], [12.2, 14.4], [15, 14.4], [15, 9.5], [15, 11], [7, 14.5], [4.8, 12.0], [4.8, 13.0], [6.1, 16], [6.1, 17.8],
  // Durchfahrt
  [22.5, 8], [22.5, 12], [22.5, 16], [24.2, 15.6], [22.5, 18],
  // Hausflur + Treppenhaus EG
  [26.8, 6.2], [26.8, 8.5], [28, 9.5], [30.4, 8.6], [31.6, 8.6], [25.9, 10.5], [25.9, 12], [25.9, 14.5], [25.8, 15.6], [27.5, 15.6], [29.2, 15.6], [29.2, 17.8],
  // Wohnung EG
  [34, 9.5], [38, 10], [33.2, 12.2], [33.2, 14], [34.5, 15.5], [36.3, 15.3], [38.5, 15.4], [40.5, 10.1], [41.8, 10.1], [44, 9.5], [49, 9.5],
  [46.4, 11.4], [46.4, 12.8], [44, 14.8], [50.6, 14.8], [50.6, 16.3], [50.6, 17.8], [40.4, 15.1], [41.6, 15.1],
  // Hof
  [4, 20.5], [9, 19], [14, 21], [19, 21.5], [26, 19.2], [31, 21.5], [40, 21.8], [44.5, 19], [52, 22], [5, 26], [11, 25.5], [18, 26],
  [24, 26.5], [28.5, 25.5], [34.5, 25.5], [40.5, 24.8], [40.5, 26.4], [43, 26.4], [46, 27], [46, 25.2], [5, 29.8], [12.5, 30], [22, 29.8], [28, 29.9],
  [36, 30], [45.6, 30], [52, 28], [33.6, 29.8],
  // Werkstatt
  [24, 30], [24, 32.5], [17, 33.2], [22, 34], [14, 38.5], [21.5, 38.5], [25, 35], [29, 38], [25, 41.5], [19.5, 41.5], [33.6, 30.1], [33.6, 32.2],
  [36, 33], [12.8, 33.6], [11.2, 33.6], [37.8, 31.7], [39.2, 31.6], [39.2, 41.6], [40.8, 41.6], [29, 41.8], [35.5, 35.5],
  // Waschkueche + Abstellraum
  [5.6, 30], [5.6, 32.4], [7.5, 34], [4, 34.5], [7.6, 36.8], [7.6, 38.3], [5, 40], [8, 40.5], [3.6, 43.2], [3.6, 44.8],
  // Lager
  [45.6, 30.2], [45.6, 32.4], [42.5, 33], [45.5, 37.5], [43.5, 40.5], [42.5, 41.6], [50, 34], [50.5, 40], [47.8, 36.7], [46.2, 36.7], [50.6, 43.2], [50.6, 44.8],
  // Gasse
  [3, 45.6], [8, 45.3], [14, 45.5], [20, 44.8], [24, 45.3], [28, 46], [33, 45.8], [38, 45.6], [44, 47.5], [49, 46], [54, 45.5], [12, 48.8], [26, 48.6], [46, 49],
  // Obergeschoss Vorderhaus
  [26.6, 15.6, G1], [28, 15.6, G1], [30.2, 15.6, G1], [31.8, 15.6, G1], [24.4, 15.4, G1], [25.6, 15.4, G1], [20, 12.5, G1], [18, 9, G1], [14, 12.5, G1],
  [12.6, 11.6, G1], [11.4, 11.6, G1], [7, 12.5, G1], [5, 9, G1], [34.6, 15.5, G1], [42.6, 15.5, G1], [50.6, 15.5, G1], [34.6, 13.2, G1], [35, 10, G1],
  [42.6, 13.2, G1], [43, 10, G1], [50.6, 13.2, G1], [51, 9.5, G1], [47, 10, G1], [38, 15.6, G1], [46, 15.6, G1], [10, 11, G1], [26.0, 13.4, G1], [26.0, 15.4, G1],
  // langer Flur OG (West) mit Zimmertueren
  [3.5, 15.5, G1], [7, 15.5, G1], [10.8, 15.5, G1], [13.2, 15.5, G1], [17, 15.5, G1], [20, 15.5, G1], [23, 15.5, G1],
  [5.1, 13.3, G1], [5.1, 14.8, G1], [15.6, 13.3, G1], [15.6, 14.8, G1], [21.6, 13.3, G1], [21.6, 14.8, G1], [11.4, 15.6, G1], [12.6, 15.6, G1],
  // Empore
  [35, 38.5, MZ], [38.9, 38.5, MZ], [34, 40.5, MZ], [37, 42, MZ],
];
export const LINKS = [
  { path: [[25.9, 12, 0], [27.0, 11.95, 0.2], [29.8, 11.95, 1.6], [30.5, 12.4, RISE], [30.5, 13.5, RISE], [29.8, 13.45, 1.75], [27.0, 13.45, 3.2], [26.0, 13.4, FLOOR2]] },
  { path: [[39.2, 31.6, 0], [39.25, 32.3, 0.15], [39.25, 36.7, MZ], [38.9, 38.5, MZ]] },
];

// ===================================================================== Lebendige Welt (src/world/Life.js)
// Alle Angaben in Weltmetern. doves: [x, y(ungefaehr), z, Radius] oder [x, y, z, halbX, halbZ]; Hoehe wird auf den Boden eingerastet.
export const LIFE = {
  fly: { alt: 14 },
  doves: [
    [W(22), 0, Z(21), 2.4], [W(30), 6.65, Z(12), 6, 2.5], [W(29), 0.12, Z(6), 2.2], [W(21), 1.15, Z(24.05), 5, 0.12],
    [W(46), 2.6, Z(26.8), 3, 2], [W(24), 0, Z(47.4), 2.4], [W(7), 2.6, Z(47.4), 1.5, 0.8], [W(26), 5.25, Z(37.5), 6, 3],
  ],
  rats: [
    [[W(14), Z(44.6)], [W(30), Z(44.6)]],
    [[W(5), Z(17.45)], [W(19), Z(17.45)]],
    [[W(15), Z(23.55)], [W(29), Z(23.55)]],
    [[W(10), Z(4.8)], [W(26), Z(4.8)]],
  ],
  cat: [[W(29), 1.15, Z(24.05)], [W(14.5), 1.15, Z(24.05)], [W(12), 0, Z(24.05)]],
  gullies: [[W(16), Z(4.5)], [W(44), Z(4.5)], [W(25), Z(48.2)]],
  drips: [[W(10), 3.0, Z(17.8)], [W(40), 3.0, Z(17.8)], [W(22), 3.0, Z(44.8)], [W(5), 3.0, Z(34)]],
  tv: { p: [W(31.65), 0.05, Z(11)], yaw: Math.PI / 2 },
  radio: { p: [W(14.7), 0.95, Z(43.1)], yaw: Math.PI },
  extinguishers: [[W(30.6), Z(9.8), 0, -Math.PI / 2], [W(12.55), Z(37.5), 0, Math.PI / 2]],
  barrels: [[W(48), Z(48.2), 0], [W(48.9), Z(47.5), 0], [W(23.5), Z(18.6), 0], [W(36), Z(33), 0]],
  items: [
    ['bottle', W(20), 0.78, Z(28.2)], ['bottle2', W(20.8), 0.78, Z(27.9)], ['glass', W(20.4), 0.78, Z(28.6)],
    ['bottle', W(18), 1.15, Z(24.05)], ['bottle2', W(19.5), 1.15, Z(24.05)], ['bottle', W(21), 1.15, Z(24.05)], ['glass', W(22.5), 1.15, Z(24.05)],
    ['pumpkin', W(33.2), 2.0, Z(28.5)], ['melon', W(34.2), 1.0, Z(28.3)],
    ['glass', W(19.2), 1.5, Z(46.1)], ['bottle2', W(19.8), 1.5, Z(46.3)],
    ...LX,
  ],
  // Geheimnisse: goldener Kuerbis (hinter dem Container in der Gasse), Quietscheente im Bad
  eggs: [['golden', W(33), 0, Z(49.75)], ['duck', W(40.2), 0.06, Z(16.4)]],
  panes: [
    { p: [W(33.65), 1.55, Z(7)], w: 1.3, h: 1.3, axis: 'x' }, { p: [W(38.15), 1.55, Z(7)], w: 1.3, h: 1.3, axis: 'x' },
    { p: [W(43.65), 1.55, Z(7)], w: 1.3, h: 1.3, axis: 'x' }, { p: [W(49.15), 1.55, Z(7)], w: 1.3, h: 1.3, axis: 'x' },
    { p: [W(17.1), 2.9, Z(44)], w: 2.2, h: 1.4, axis: 'x' }, { p: [W(25.1), 2.9, Z(44)], w: 2.2, h: 1.4, axis: 'x' },
  ],
};
