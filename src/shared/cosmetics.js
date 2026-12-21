// Cosmetics: Katalog, Kodierung und Pruefung (laeuft auf Server UND Client, keine Abhaengigkeiten).
//
// Charakter: ein Outfit ist ein kurzes Zahlen-Array, ein Wert je Platz (Reihenfolge = SLOTS). Im Netz als String, ein Zeichen (Basis 36) je Platz.
//   0 heisst immer "Original" bzw. "wie vorher": ein Outfit aus lauter Nullen sieht aus wie die Figur ohne Cosmetics.
//   Die 3D-Teile dazu stehen in src/net/OutfitParts.js, das Anlegen an die Figur in src/net/Outfit.js.
// Waffen: rein optische Wahl je Waffe als Zahlen-Array (GUN_SLOTS) plus eingravierter Name. Die Wirkungen der Aufsaetze (Bits 1/2/4/8) bleiben unberuehrt.
// Freischaltung: Spielerstufe (Charakter) bzw. Waffenstufe (Waffen).

export const MAX_LEVEL = 60;
const clampI = (v, a, b) => Math.max(a, Math.min(b, v));

// ------------------------------------------------------------------ Kleidungsfarben und Tarnmuster (gemeinsame Liste fuer Oberteil, Hose, Weste, Helm, Haube, Zubehoer)
// k: 'orig' | 'solid' | 'camo'; c: bis zu vier Farben; f: Mustertyp im Shader (0 einfarbig, 1 Flecken, 2 Pixel, 3 Streifen, 4 Splitter, 5 Punkte); s: Mustergroesse
export const CLOTH = [
  { n: 'Original', k: 'orig', c: ['#3a3d40'] },
  { n: 'Schwarz', k: 'solid', c: ['#16181a'] },
  { n: 'Anthrazit', k: 'solid', c: ['#33373b'] },
  { n: 'Grau', k: 'solid', c: ['#6c7378'] },
  { n: 'Weiß', k: 'solid', c: ['#d9dcdc'] },
  { n: 'Marine', k: 'solid', c: ['#1b2a45'] },
  { n: 'Oliv', k: 'solid', c: ['#4b5232'] },
  { n: 'Dunkelgrün', k: 'solid', c: ['#23402c'] },
  { n: 'Coyote', k: 'solid', c: ['#8a7048'] },
  { n: 'Khaki', k: 'solid', c: ['#9c8f64'] },
  { n: 'Sand', k: 'solid', c: ['#bba783'] },
  { n: 'Braun', k: 'solid', c: ['#4f3a28'] },
  { n: 'Burgund', k: 'solid', c: ['#5c1f2a'] },
  { n: 'Rot', k: 'solid', c: ['#a5231c'] },
  { n: 'Orange', k: 'solid', c: ['#d4691a'] },
  { n: 'Gelb', k: 'solid', c: ['#d6b81c'] },
  { n: 'Blau', k: 'solid', c: ['#2a5fb0'] },
  { n: 'Türkis', k: 'solid', c: ['#1f8a8a'] },
  { n: 'Violett', k: 'solid', c: ['#563a8c'] },
  { n: 'Rosa', k: 'solid', c: ['#c4527f'] },
  { n: 'Wald', k: 'camo', f: 1, s: 1.0, c: ['#3f4a2a', '#5a4a2c', '#232b19', '#7a7048'] },
  { n: 'Wüste', k: 'camo', f: 1, s: 1.1, c: ['#b49a6a', '#8a6f45', '#5a4629', '#d2bf92'] },
  { n: 'Stadtgrau', k: 'camo', f: 2, s: 1.0, c: ['#8d9296', '#5c6266', '#2f3336', '#b9bdc0'] },
  { n: 'Nacht', k: 'camo', f: 1, s: 0.9, c: ['#1d2330', '#10141c', '#2b3446', '#3a4660'] },
  { n: 'Schnee', k: 'camo', f: 1, s: 1.2, c: ['#e8ecee', '#b9c2c8', '#8d99a3', '#d3dadf'] },
  { n: 'Tiger', k: 'camo', f: 3, s: 1.0, c: ['#69703a', '#2d3319', '#a39358', '#171b0e'] },
  { n: 'Pixel Wald', k: 'camo', f: 2, s: 0.9, c: ['#4d5a36', '#2f3a22', '#7d7a4f', '#1c2414'] },
  { n: 'Pixel Wüste', k: 'camo', f: 2, s: 0.9, c: ['#b8a272', '#8c7448', '#695533', '#d6c79c'] },
  { n: 'Fleck', k: 'camo', f: 5, s: 1.0, c: ['#6d7a44', '#3b4727', '#a1925a', '#1d2515'] },
  { n: 'Splitter', k: 'camo', f: 4, s: 1.0, c: ['#5d6a40', '#34402a', '#8c7c4f', '#1e2616'] },
  { n: 'Dschungel', k: 'camo', f: 3, s: 0.8, c: ['#2f4a24', '#16270f', '#5b7a35', '#0b1408'] },
  { n: 'Pixel Marine', k: 'camo', f: 2, s: 0.8, c: ['#27406a', '#142340', '#4d6fa3', '#0b1426'] },
  { n: 'Pixel Stadt', k: 'camo', f: 2, s: 0.7, c: ['#2f3338', '#14171a', '#565d63', '#7f878d'] },
  { n: 'Gold-Schwarz', k: 'camo', f: 4, s: 1.0, c: ['#101010', '#2a2a2a', '#b88a2a', '#0a0a0a'] },
];

// Farben ohne "Original" (Zubehoer, Abzeichen)
const solids = () => CLOTH.map((c, i) => [c, i]).filter(([c]) => c.k === 'solid').map(([, i]) => i);
export const SOLID_CLOTH = solids();

export const SKIN = [
  { n: 'Original', c: '#dfb292' }, { n: 'Hell-Mittel', c: '#dba984' }, { n: 'Mittel', c: '#c08a5f' },
  { n: 'Gebräunt', c: '#9a6a44' }, { n: 'Dunkel', c: '#6e4528' }, { n: 'Sehr dunkel', c: '#43291a' },
];
export const HAIR = [
  { n: 'Kahl', c: null }, { n: 'Schwarz', c: '#15110f' }, { n: 'Dunkelbraun', c: '#2d1e14' }, { n: 'Braun', c: '#5a3a22' }, { n: 'Blond', c: '#b8914f' },
  { n: 'Rot', c: '#8a3a1c' }, { n: 'Grau', c: '#8a8d90' }, { n: 'Weiß', c: '#dcdad4' }, { n: 'Blau', c: '#2a5fb0' }, { n: 'Pink', c: '#d4609a' },
];
export const PATCH_COL = [
  { n: 'Weiß', c: '#e6e9ea' }, { n: 'Schwarz', c: '#141516' }, { n: 'Blau', c: '#5aa2ff' }, { n: 'Rot', c: '#c0392b' },
  { n: 'Gelb', c: '#e0b81c' }, { n: 'Grün', c: '#3f8f4f' }, { n: 'Orange', c: '#e07a1c' }, { n: 'Grau', c: '#8a9096' },
];
// Armbinde: 0 = Spielerfarbe vom Server, danach feste Farben
export const BAND_COL = [
  { n: 'Spielerfarbe', c: null }, { n: 'Rot', c: '#ff4d4d' }, { n: 'Orange', c: '#ff9f1a' }, { n: 'Gelb', c: '#ffe14d' }, { n: 'Limette', c: '#b6f23a' },
  { n: 'Grün', c: '#2ee66b' }, { n: 'Türkis', c: '#22d3c5' }, { n: 'Himmelblau', c: '#3fc1ff' }, { n: 'Blau', c: '#5b7cff' }, { n: 'Violett', c: '#a678ff' },
  { n: 'Pink', c: '#ff5ccf' }, { n: 'Weiß', c: '#f4f4f4' }, { n: 'Sand', c: '#d2b48c' }, { n: 'Schwarz', c: '#1a1a1a' }, { n: 'Silber', c: '#9aa4ad' },
];

// ------------------------------------------------------------------ Plaetze
// opts: Namen; ab Eintrag 2 per Stufe freizuschalten (Eintrag 0 und 1 sind sofort frei).
export const SLOTS = [
  { id: 'helm', name: 'Helm', group: 'Kopf', opts: ['Einsatzhelm', 'Kopf frei', 'Strickmütze', 'Basecap', 'Buschhut', 'Kopftuch', 'Kampfhelm', 'Hochschnitt-Helm', 'Springerhelm', 'Visierhelm', 'Bauhelm', 'Gefechtshelm mit Ohrenschutz', 'Barett'] },
  { id: 'aufsatz', name: 'Kopfaufsatz', group: 'Kopf', opts: ['Nachtsicht (Original)', 'Ohne', 'Nachtsicht-Monokular', 'Nachtsicht hochgeklappt', 'Helmlampe', 'Helmkamera', 'Lampe und Kamera', 'Stirnlampe', 'Funkantenne', 'IR-Blinker', 'Doppellampe'] },
  { id: 'gesicht', name: 'Gesicht', group: 'Kopf', opts: ['Sturmhaube', 'Offenes Gesicht', 'Halstuch', 'Schutzbrille', 'Schießbrille', 'Sonnenbrille', 'Visierbrille', 'Gasmaske', 'Halbmaske', 'Zahnmaske', 'Schweißerbrille', 'Haube und Brille', 'Vollvisier'] },
  { id: 'headset', name: 'Headset', group: 'Kopf', opts: ['Ohne', 'Funk-Kopfhörer', 'Bügelmikrofon', 'Ohrstöpsel', 'Gehörschutz', 'Nackenbügel-Headset', 'Kehlkopfmikro', 'Doppel-Headset', 'Großer Kopfhörer'] },
  { id: 'weste', name: 'Weste', group: 'Körper', opts: ['Plattenträger (Original)', 'Jacke ohne Weste', 'Plattenträger schlank', 'Plattenträger voll', 'Chest-Rig', 'Warnweste', 'Schwere Weste', 'Fischerweste', 'Sani-Weste', 'Softshell-Weste', 'Zweilagen-Weste'] },
  { id: 'taschen', name: 'Westentaschen', group: 'Körper', opts: ['Magazintaschen (Original)', 'Keine', 'Magazintaschen 3', 'Magazintaschen 6', 'Granatentaschen', 'Funktasche', 'Medi-Tasche', 'Admin-Feld', 'Kombitaschen', 'Dump-Pouch', 'Brust-Holster', 'Kummerbund-Taschen'] },
  { id: 'rucksack', name: 'Rucksack', group: 'Körper', opts: ['Ohne', 'Rückentasche', 'Kampfrucksack', 'Tagesrucksack', 'Großer Packrucksack', 'Funkgerät mit Antenne', 'Sanitätsrucksack', 'Packrolle', 'Trinkblase', 'Seesack', 'Kistenrucksack'] },
  { id: 'abzeichen', name: 'Schulter und Arm', group: 'Körper', opts: ['Ohne', 'Streifen-Patch', 'Winkel-Patch', 'Ring-Patch', 'Stern-Patch', 'Pfeil-Patch', 'Blitz-Patch', 'Rauten-Patch', 'Doppelwinkel', 'Epauletten', 'Schulterpolster', 'Schachbrett-Patch'] },
  { id: 'guertel', name: 'Gürtel', group: 'Körper', opts: ['Ohne', 'Gürtel', 'Einsatzgürtel', 'Holstergürtel', 'Funkgürtel', 'Mehrfachtaschen', 'Hosenträger', 'Karabinergürtel', 'Sanigürtel'] },
  { id: 'handschuhe', name: 'Handschuhe', group: 'Körper', opts: ['Original', 'Schwarz', 'Sand', 'Oliv', 'Grau', 'Blanke Hände', 'Verstärkt', 'Stulpen', 'Arbeitshandschuhe'] },
  { id: 'knie', name: 'Knieschoner', group: 'Körper', opts: ['Ohne', 'Standard', 'Groß', 'Hartschale', 'Gel', 'Schienbeinschutz', 'Knie und Ellbogen', 'Skater', 'Panzer'] },
  { id: 'stiefel', name: 'Stiefel', group: 'Körper', opts: ['Original', 'Schwarz', 'Braun', 'Sand', 'Oliv', 'Grau', 'Weiß', 'Rot'] },
  { id: 'haut', name: 'Hautton', group: 'Kopf', opts: SKIN.map((s) => s.n), free: true },
  { id: 'haar', name: 'Haare', group: 'Kopf', opts: HAIR.map((s) => s.n), free: true },
  { id: 'oberteil', name: 'Oberteil', group: 'Farben', opts: CLOTH.map((c) => c.n), cloth: true },
  { id: 'hose', name: 'Hose', group: 'Farben', opts: CLOTH.map((c) => c.n), cloth: true },
  { id: 'westeF', name: 'Weste (Farbe)', group: 'Farben', opts: CLOTH.map((c) => c.n), cloth: true },
  { id: 'helmF', name: 'Helm (Farbe)', group: 'Farben', opts: CLOTH.map((c) => c.n), cloth: true },
  { id: 'haubeF', name: 'Haube und Tuch', group: 'Farben', opts: CLOTH.map((c) => c.n), cloth: true },
  { id: 'zubehoerF', name: 'Zubehör (Farbe)', group: 'Farben', opts: ['Wie Weste', ...SOLID_CLOTH.map((i) => CLOTH[i].n)] },
  { id: 'abzF', name: 'Patch-Farbe', group: 'Farben', opts: PATCH_COL.map((p) => p.n), free: true },
  { id: 'binde', name: 'Armbinde', group: 'Farben', opts: BAND_COL.map((p) => p.n), free: true },
];
export const OUTFIT_LEN = SLOTS.length;
export const SLOT_INDEX = Object.fromEntries(SLOTS.map((s, i) => [s.id, i]));
export const GROUPS = ['Kopf', 'Körper', 'Farben'];

// Stufe, ab der ein Eintrag frei ist (fest berechnet: Eintraege 0 und 1 und "free"-Plaetze sofort, der Rest verteilt auf 2 bis 58)
export function unlockLevel(slot, opt) {
  const S = SLOTS[slot];
  if (!S || opt < 0 || opt >= S.opts.length) return MAX_LEVEL + 1;
  if (S.free || opt <= 1) return 1;
  const n = S.opts.length;
  const base = 2 + Math.round((opt - 1) * 52 / Math.max(1, n - 2));
  return clampI(base + ((slot * 7 + opt * 3) % 4), 2, 58);
}
export const isUnlocked = (outfit, slot, opt, level) => unlockLevel(slot, opt) <= level;

// Ein Hinweis, wenn eine Wahl durch eine andere verdeckt wird (z. B. Headset im Original-Helm)
export function slotNote(outfit, slotId) {
  const o = outfit || defaultOutfit();
  if (slotId === 'headset' && o[SLOT_INDEX.helm] === 0) return 'Im Einsatzhelm ist schon ein Headset eingebaut. Zeigt sich bei jedem anderen Helm.';
  if (slotId === 'aufsatz' && o[SLOT_INDEX.helm] !== 0 && o[SLOT_INDEX.aufsatz] === 0) return 'Die Original-Nachtsicht sitzt nur am Einsatzhelm.';
  if (slotId === 'helmF' && o[SLOT_INDEX.helm] === 1) return 'Ohne Helm gibt es nichts zu färben.';
  if (slotId === 'haar' && o[SLOT_INDEX.gesicht] === 0 && o[SLOT_INDEX.helm] === 0) return 'Unter Haube und Helm sieht man keine Haare.';
  if (slotId === 'haut' && o[SLOT_INDEX.gesicht] === 0) return 'Mit Sturmhaube sieht man nur die Augenpartie.';
  return '';
}

// ------------------------------------------------------------------ Kodierung
export const defaultOutfit = () => new Array(OUTFIT_LEN).fill(0);
export const CODE_RE = /^[0-9a-z]+$/;

// Alles, was kein gueltiges Outfit ist, wird zum Standard (kein Teilvertrauen): falsche Laenge, Nicht-Zahlen, ausserhalb des Bereichs
export function sanitizeOutfit(input) {
  let a = input;
  if (typeof a === 'string') {
    if (a.length !== OUTFIT_LEN || !CODE_RE.test(a)) return defaultOutfit();
    a = [...a].map((ch) => parseInt(ch, 36));
  }
  if (!Array.isArray(a) || a.length !== OUTFIT_LEN) return defaultOutfit();
  const out = new Array(OUTFIT_LEN);
  for (let i = 0; i < OUTFIT_LEN; i++) {
    const v = a[i];
    out[i] = Number.isInteger(v) && v >= 0 && v < SLOTS[i].opts.length ? v : 0;
  }
  return out;
}
export const encodeOutfit = (arr) => sanitizeOutfit(arr).map((v) => v.toString(36)).join('');
export const decodeOutfit = (str) => sanitizeOutfit(str);
export const isDefaultCode = (code) => /^0+$/.test(code || '');

// Zufall: rnd() liefert 0..1; level (optional) beschraenkt auf freie Teile
export function randomOutfit(rnd = Math.random, level = MAX_LEVEL, wild = 0.7) {
  const o = defaultOutfit();
  for (let i = 0; i < OUTFIT_LEN; i++) {
    const S = SLOTS[i];
    if (rnd() > wild) continue;
    const ok = [];
    for (let k = 0; k < S.opts.length; k++) if (unlockLevel(i, k) <= level) ok.push(k);
    o[i] = ok[Math.floor(rnd() * ok.length)] || 0;
  }
  return o;
}
// Bots: oft recht stimmige Kleidung (Oberteil und Hose gleiches Muster), manchmal bunt
export function botOutfit(rnd = Math.random) {
  const o = randomOutfit(rnd, MAX_LEVEL, 0.6);
  if (rnd() < 0.7) { const c = Math.floor(rnd() * CLOTH.length); o[SLOT_INDEX.oberteil] = c; o[SLOT_INDEX.hose] = rnd() < 0.8 ? c : o[SLOT_INDEX.hose]; if (rnd() < 0.5) o[SLOT_INDEX.helmF] = c; }
  o[SLOT_INDEX.binde] = 0;                        // Spielerfarbe bleibt Bots erhalten (Erkennbarkeit)
  return o;
}
// Spielerstufe: nur freie Teile behalten, der Rest wird zum Original
export function clampToLevel(outfit, level) {
  const o = sanitizeOutfit(outfit);
  for (let i = 0; i < OUTFIT_LEN; i++) if (unlockLevel(i, o[i]) > level) o[i] = 0;
  return o;
}
export function unlockedCount(level) {
  let n = 0, all = 0;
  for (let i = 0; i < OUTFIT_LEN; i++) for (let k = 0; k < SLOTS[i].opts.length; k++) { all++; if (unlockLevel(i, k) <= level) n++; }
  return [n, all];
}

// ------------------------------------------------------------------ Waffen: rein optische Wahl
// Wert je Platz (Index in opts); freigeschaltet ueber die Waffenstufe 1..10. Visier/Dämpfer/Griff wirken nur, wenn der passende Aufsatz (Bits 1/2/4) an ist.
export const GUN_SLOTS = [
  { id: 'sight', name: 'Visier-Stil', note: 'Gilt mit Rotpunktvisier', opts: ['Standard', 'Holo', 'Mini-Reflex', 'Rohr', 'Kompakt', 'Retro', 'Weitwinkel'], long: false },
  { id: 'muzzle', name: 'Mündung', note: 'Gilt ohne Schalldämpfer', opts: ['Ohne', 'Feuerdämpfer', 'Kompensator', 'Bremse', 'Gewindekappe', 'Kronenkappe', 'Doppelbremse'] },
  { id: 'supp', name: 'Dämpfer-Stil', note: 'Gilt mit Schalldämpfer', opts: ['Standard', 'Kurz', 'Lang', 'Gerillt', 'Konisch', 'Dick'] },
  { id: 'grip', name: 'Griff-Stil', note: 'Gilt mit Vordergriff', opts: ['Senkrecht', 'Winkel', 'Stummel', 'Haltegriff', 'Handstopp', 'Lochgriff'], pistol: false },
  { id: 'stock', name: 'Schaft', opts: ['Serie', 'Gummikappe', 'Backenauflage', 'Kappe mit Öse', 'Polster'], pistol: false },
  { id: 'mag', name: 'Magazin-Optik', opts: ['Serie', 'Bodenplatte', 'Gummibänder', 'Zugschlaufe', 'Leuchtstreifen', 'Klammer'] },
  { id: 'light', name: 'Laser und Lampe', opts: ['Ohne', 'Lampe klein', 'Laser rot', 'Laser mit Lampe', 'Lampe groß', 'IR-Modul', 'Laser grün'] },
  { id: 'charm', name: 'Anhänger', opts: ['Ohne', 'Marke', 'Würfel', 'Ring', 'Hülse', 'Stern', 'Schlüssel', 'Fähnchen', 'Mutter'] },
  { id: 'partsF', name: 'Lack der Anbauteile', opts: [] },       // Eintraege = FINISHES (siehe unten), 0 = Standard
];
export const GUN_VIS_LEN = GUN_SLOTS.length;
export const GUN_SLOT_INDEX = Object.fromEntries(GUN_SLOTS.map((s, i) => [s.id, i]));
export const gunUnlockLevel = (slot, opt) => {
  const S = GUN_SLOTS[slot];
  if (!S) return 99;
  if (S.id === 'partsF') return opt === 0 ? 1 : FINISHES[opt] ? FINISHES[opt].lvl : 99;
  if (opt <= 0) return 1;
  const n = S.opts.length;
  return clampI(Math.round(1 + opt * 9 / Math.max(1, n - 1)) + (slot % 2 ? 0 : 0), 2, 10);
};
export const ENGRAVE_MAX = 14;
export const sanitizeEngrave = (s) => (typeof s === 'string' ? s.toUpperCase().replace(/[^A-Z0-9 ._\-+!#*]/g, '').replace(/\s+/g, ' ').trim().slice(0, ENGRAVE_MAX) : '');

// Waffen-Lack und Tarnung: die ersten sechs gab es schon (Reihenfolge und Stufe bleiben), danach neue.
// mode 1..5: alte Shader-Tarnungen (Attachments.js); mode 0 + f: allgemeines Muster; paint: einfarbiger Lack (rough/metal)
export const FINISHES = [
  { id: 'none', name: 'Keine', lvl: 1, col: '#2a2c29' },
  { id: 'sand', name: 'Sand', lvl: 6, col: '#b09a6a', mode: 1, colors: ['#a08455', '#745a33', '#4d3c22'] },
  { id: 'wald', name: 'Wald', lvl: 7, col: '#4d5a3a', mode: 2, colors: ['#3f4a2a', '#5a4a2c', '#232b19', '#7a7048'] },
  { id: 'nacht', name: 'Nacht', lvl: 8, col: '#23303f', mode: 3, colors: ['#1d2330', '#10141c', '#2b3446'] },
  { id: 'rost', name: 'Rost', lvl: 9, col: '#8a4a2b', mode: 4, colors: ['#7a3d1c', '#9a5a2a', '#3a2418'] },
  { id: 'gold', name: 'Gold', lvl: 10, col: '#c6a23a', mode: 5, colors: ['#d9a93a', '#f2cf6a', '#a57a1e'] },
  { id: 'stadt', name: 'Stadt', lvl: 2, col: '#7d8387', f: 2, s: 1.0, colors: ['#8d9296', '#5c6266', '#2f3336', '#b9bdc0'] },
  { id: 'schnee', name: 'Schnee', lvl: 3, col: '#d8dde0', f: 1, s: 1.2, colors: ['#e8ecee', '#b9c2c8', '#8d99a3', '#d3dadf'] },
  { id: 'tiger', name: 'Tiger', lvl: 4, col: '#69703a', f: 3, s: 1.0, colors: ['#69703a', '#2d3319', '#a39358', '#171b0e'] },
  { id: 'pixel', name: 'Pixel', lvl: 5, col: '#5d6a40', f: 2, s: 1.0, colors: ['#4d5a36', '#2f3a22', '#7d7a4f', '#1c2414'] },
  { id: 'fleck', name: 'Fleck', lvl: 6, col: '#6d7a44', f: 5, s: 1.0, colors: ['#6d7a44', '#3b4727', '#a1925a', '#1d2515'] },
  { id: 'splitter', name: 'Splitter', lvl: 7, col: '#7a6a43', f: 4, s: 1.0, colors: ['#5d6a40', '#34402a', '#8c7c4f', '#1e2616'] },
  { id: 'dschungel', name: 'Dschungel', lvl: 8, col: '#2f4a24', f: 3, s: 0.8, colors: ['#2f4a24', '#16270f', '#5b7a35', '#0b1408'] },
  { id: 'marine', name: 'Marine', lvl: 9, col: '#27406a', f: 2, s: 0.8, colors: ['#27406a', '#142340', '#4d6fa3', '#0b1426'] },
  { id: 'l_schwarz', name: 'Lack Schwarz', lvl: 2, col: '#141516', paint: ['#141516', 0.55, 0.15] },
  { id: 'l_oliv', name: 'Lack Oliv', lvl: 2, col: '#4b5232', paint: ['#4b5232', 0.6, 0.1] },
  { id: 'l_fde', name: 'Lack Sand', lvl: 3, col: '#a2896a', paint: ['#a2896a', 0.6, 0.1] },
  { id: 'l_grau', name: 'Lack Grau', lvl: 3, col: '#6c7378', paint: ['#6c7378', 0.5, 0.2] },
  { id: 'l_blau', name: 'Lack Blau', lvl: 4, col: '#2a5fb0', paint: ['#2a5fb0', 0.4, 0.15] },
  { id: 'l_rot', name: 'Lack Rot', lvl: 5, col: '#a5231c', paint: ['#a5231c', 0.4, 0.15] },
  { id: 'l_weiss', name: 'Lack Weiß', lvl: 6, col: '#dcdfe0', paint: ['#dcdfe0', 0.45, 0.1] },
  { id: 'l_orange', name: 'Lack Orange', lvl: 7, col: '#d4691a', paint: ['#d4691a', 0.4, 0.15] },
  { id: 'l_lila', name: 'Lack Lila', lvl: 8, col: '#563a8c', paint: ['#563a8c', 0.35, 0.2] },
  { id: 'l_tuerkis', name: 'Lack Türkis', lvl: 9, col: '#1f8a8a', paint: ['#1f8a8a', 0.35, 0.2] },
  { id: 'chrom', name: 'Chrom', lvl: 9, col: '#c9ced1', paint: ['#d6dadc', 0.12, 1.0] },
  { id: 'l_rosa', name: 'Lack Rosa', lvl: 10, col: '#c4527f', paint: ['#c4527f', 0.35, 0.15] },
];
export const FINISH_INDEX = Object.fromEntries(FINISHES.map((f, i) => [f.id, i]));
GUN_SLOTS[GUN_SLOT_INDEX.partsF].opts = FINISHES.map((f) => f.name);

export const defaultVis = () => new Array(GUN_VIS_LEN).fill(0);
export function sanitizeVis(input) {
  const a = Array.isArray(input) ? input : [];
  const out = new Array(GUN_VIS_LEN);
  for (let i = 0; i < GUN_VIS_LEN; i++) { const v = a[i]; out[i] = Number.isInteger(v) && v >= 0 && v < GUN_SLOTS[i].opts.length ? v : 0; }
  return out;
}
