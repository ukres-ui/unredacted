// Eckige Flaechensymbole der Zusatz-Gegenstaende (gleicher Stil wie STREAK_SVG in icons.js: gefuellte Schablonen, 32x32, currentColor)
const S = (d) => `<svg viewBox="0 0 32 32" fill="currentColor" aria-hidden="true"><path fill-rule="evenodd" d="${d}"/></svg>`;

export const GEAR_SVG = {
  // Splittergranate: Koerper mit Rillen, Hebel, Zuender
  m67: S('M12 1h7l2 3v3.2l4 4V24l-4 7H11l-4-7V11.2l4-4V4zM10.4 14.5h11.2v2H10.4zM10.4 19h11.2v2H10.4z'),
  // Rauchgranate: Dose mit Zuender und Rauchbaendern
  smoke: S('M11 10h10v21H11zM13 5h6v4h-6zM1 6l4-3 4 3-4 3zM23 6l4-3 4 3-4 3zM12.5 17h7v2h-7zM12.5 22h7v2h-7z'),
  // Blendgranate: Dose mit Strahlen
  flash: S('M12 12h8v18h-8zM13.5 8h5v3h-5zM15 0h2v6h-2zM6 3l1.5-1.5L11 5 9.5 6.5zM26 3l-1.5-1.5L21 5l1.5 1.5zM1 12h6v2H1zM25 12h6v2h-6z'),
  // Schockgranate: Dose mit Blitz
  stun: S('M9 1h14v30H9zM17.6 5.5L11.5 17h4l-1.6 9.5L20.5 14.6h-4.2z'),
  // Koeder: Kasten mit Lautsprecher und Schallwellen
  decoy: S('M2 9h14v14H2zM16 11l6-4v18l-6-4zM25 9l2 1.6v10.8L25 23zM28.5 5.5L31 7.5v17l-2.5 2z'),
  // Wurfmesser
  tknife: S('M30 1L12 17l3 3L31 4zM11 18l3 3-9 10-4-4zM3.6 20.6l7.8 7.8-3 1.6-6.4-6.4z'),
  // Farbkugel: Kugel mit Spritzern
  paint: S('M16 4l5 3 6-1-2 5 4 4-5 2 1 6-5-2-4 4-2-5-6-1 3-5-4-4 6-1 1-6zM14 15h4v4h-4z'),
  // Adrenalinspritze: Stift mit Nadel
  adrenaline: S('M25 1l6 6-3 3-1-1-12 12-3-3L24 5zM11 17l4 4-7 7H3v-5zM1 29l4-4 2 2-4 4z'),
  // Verbandtasche: Tasche mit Kreuz
  medbag: S('M10 3h12v5h-2V5h-8v3h-2zM2 8h28v22H2zM13 12h6v4.5h4.5v5H19V26h-6v-4.5H8.5v-5H13z'),
  // Leuchtstab: Stab mit Glanzlinien
  glow: S('M24 1l7 7-17 22H10l-8-8v-4zM21 5l6 6-2 2-6-6z'),
  // Munitionstasche: Tasche mit Patronen
  ammo: S('M2 9h28v21H2zM9 3h14v4H9zM8 14h3v10H8zM13 12h3v12h-3zM18 14h3v10h-3zM23 12h3v12h-3z'),
  // Bewegungsmelder: Kasten mit Kuppel und Wellen
  sensor: S('M6 20h20v9H6zM9 14a7 7 0 0114 0v4H9zM1 11a15 15 0 013-6.5L6 6a12 12 0 00-2.5 5zM31 11a15 15 0 00-3-6.5L26 6a12 12 0 012.5 5z'),
  // Stellschild: Platte mit Sichtschlitz und Standfuessen
  shield: S('M3 3h26v20H3zM9 9h14v3H9zM5 23h4l-2 8H4zM23 23h4l1 8h-3z'),
};
