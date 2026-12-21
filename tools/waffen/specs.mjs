// Pro Waffe: Quelle, Ausrichtung, Maßstab, Teile-Rollen und Anschlusspunkte.
// Alle Zahlen in "kanonischen" Metern VOR dem Verschieben des Ursprungs: l = nach vorn (Mündung), u = oben, r = rechts.
// Das Werkzeug prep.mjs verschiebt den Ursprung in die Mitte des Pistolengriffs (grip) und schreibt alle Punkte relativ dazu ins Modell.
// sights: rear/front = ungefähre Stelle (l); die Höhe wird aus dem Modell geholt (höchster Punkt in der Mitte).
//   buis = Modell hat keine Kimme: selbst gebaute Kimme auf der Schiene bei l, Höhe bis 'top' (absolut).
// Quellen: Sketchfab, alle CC-BY (siehe CREDITS.md).
export const SPECS = {
  pp19: {
    simplify: 0.4, src: 'SourceArt/_tmp/waffen/pp19.s.glb', fwd: [0, 0, 1], up: [0, 1, 0], scale: 1.0, kind: 'long',
    grip: [-0.462, -0.092, 0],
    roles: [[/^pp19mag/, 'mag'], [/^pp19dc/, 'drop']],
    sights: { rear: null, front: -0.075 },
    buis: { type: 'notch', l: -0.44, base: 0.043, top: 0.051 },
    rails: { rail: -0.40, under: -0.14 },
    sockets: { fore: [-0.16, -0.03, 0], eject: [-0.37, 0.02, 0.02] },
  },
  saiga: {
    src: 'SourceArt/_tmp/waffen/saiga.s.glb', fwd: [1, 0, 0], up: [0, 1, 0], scale: 0.0503, kind: 'long',
    grip: [0.015, -0.036, 0],
    roles: [[/^Mag/, 'mag']],
    sights: { rear: 0.215, front: 0.46 },
    rails: { rail: 0.12, under: 0.34 },
    sockets: { fore: [0.33, 0.036, 0], eject: [0.17, 0.06, 0.03] },
  },
  rpk16: {
    src: 'SourceArt/_tmp/waffen/rpk16.s.glb', fwd: [1, 0, 0], up: [0, 1, 0], scale: 0.0547, kind: 'long',
    grip: [0.012, -0.034, 0.003],
    roles: [[/^Mag/, 'mag'], [/^Bipod/, 'drop'], [/^Holo/, 'drop']],
    sights: { rear: 0.057, front: 0.522 },
    rails: { rail: 0.14, under: 0.40 },
    sockets: { fore: [0.33, 0.033, 0], eject: [0.18, 0.06, 0.03] },
  },
  ar15: {
    src: 'SourceArt/_tmp/waffen/ar15.s.glb', fwd: [0, 0, -1], up: [0, 1, 0], scale: 0.1239, kind: 'long',
    grip: [-0.055, -0.098, 0],
    roles: [[/^magazine/, 'mag'], [/^bullets/, 'mag'], [/^acog/, 'drop'], [/^belt/, 'drop'], [/^bolt carrier/, 'bolt'], [/^trigger/, 'trigger']],
    sights: { rear: null, front: 0.395 },
    buis: { type: 'aperture', l: -0.03, base: 0.036, top: 0.069 },
    rails: { rail: 0.03, under: 0.32 },
    sockets: { fore: [0.25, -0.026, 0], eject: [0.06, 0.0, 0.03] },
  },
  deagle: {
    src: 'SourceArt/_tmp/waffen/deagle.s.glb', fwd: [0, 0, 1], up: [0, 1, 0], scale: 0.01, kind: 'pistol',
    grip: [-0.105, 0.165, 0],
    roles: [[/^(Bullet|BulletCase)_low/, 'drop'], [/^(Magazine|MagazineBase|BaseInside)_low/, 'mag'],
      [/^(Slide|Safety|BoltMain|BoltAdd|RearSight|SlidePart|BoltButton|BoltBack)_low/, 'slide']],
    sights: { rear: -0.111, front: 0.097 },
    rails: { rail: 0.0 },
    sockets: { anchor: [-0.139, 0.26, 0], eject: [-0.01, 0.245, 0.015] },
  },
  sv98: {
    // Zielfernrohr bleibt am Modell; Kimme/Korn-Punkte liegen auf der Achse des Rohrs (Mitte, Hoehe der Rohrachse)
    src: 'SourceArt/_tmp/waffen/sv98.s.glb', fwd: [0, 0, 1], up: [0, 1, 0], scale: 0.45, kind: 'long',
    grip: [-0.09, -0.06, -0.368],
    roles: [[/^Magazine/, 'mag'], [/^Bolt/, 'bolt'], [/^Triger/, 'trigger']],
    rails: { rail: 0.0, under: 0.35 },
    sockets: { fore: [0.22, -0.02, -0.368], eject: [0.0, 0.05, -0.338], rear: [-0.0626, 0.0977, -0.368], front: [0.127, 0.0977, -0.368] },
  },
};
