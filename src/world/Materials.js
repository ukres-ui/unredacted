import * as THREE from 'three';

// PBR-Materialien aus Poly-Haven-Texturen (CC0). tile = wie viele Meter eine Kachel abdeckt.
// UE: Material Instances eines Master-Materials (BaseColor/Normal/ARM).
// gemeinsame Werte fuer alle Oberflaechen (Hoehe der zweiten Etage fuer die Schmutzkante)
export const SURFACE = { uFloor2: { value: 3.4 } };
// wet: Pfuetzen auf nach oben zeigenden Flaechen, grime: Schmutzkante unten an Waenden
const LOOK = { asphalt: { wet: 1 }, gravel: { wet: 0.5, grime: 0 }, grass: { wet: 0, grime: 0 },
  floor: { wet: 0.45 }, garage: { wet: 0.55 }, slab: { wet: 0.6 }, rubble: { wet: 0.3, grime: 0 }, tilesw: { wet: 0.35, anti: 0 },
  // Muster mit klaren Fugen (Ziegel, Fliesen, Dielen, Pflaster): keine gedrehte Zweitabtastung, sonst sieht man Geister-Fugen quer ueber die Wand
  brick: { anti: 0 }, tiles: { anti: 0 }, planks: { anti: 0 }, wood: { anti: 0 }, cobble: { wet: 1, anti: 0 }, linoleum: { anti: 0.15 }, wallpaper: { anti: 0.2 }, pavement: { wet: 0.7, anti: 0 } };

// Albedo-Korrektur: einige Poly-Haven-Texturen sind sehr hell (Kies 0.37, Beton 0.47 linear). Echte, verwitterte Flaechen
// reflektieren 0.15-0.3; zu helle Texturen wirken im Licht ausgewaschen und kuenstlich.
// Neue Texturen (Dezember 2026, siehe tools/fetch_surfaces.py): lineare Albedo-Mittelwerte der Bilder (Ziel in Klammern);
// der Faktor bringt sie auf realistische Werte (Beton/Putz 0.2-0.28, Ziegel ~0.2, Asphalt ~0.08, Holz ~0.1, Kies ~0.17).
const ALBEDO = { ext: 0.92,
  brick: 1.05,       // brick_4 0.186 (0.195)
  plaster: 1.0,      // grey_plaster_02 0.228
  ceiling: 0.9,      // plaster_grey_04 0.280 (0.25)
  slab: 1.0,         // concrete_wall_007 0.230
  concrete: 1.1,     // concrete_floor_02 0.161 (0.18)
  gravel: 1.2,       // bicolour_gravel 0.141 (0.17)
  asphalt: 1.0,      // asphalt_01 0.081
  cobble: 0.8,       // cobblestone_floor_08 0.267 (0.21)
  pavement: 1.0,     // concrete_pavement 0.183
  planks: 1.4,       // weathered_brown_planks 0.076 (0.106)
  wood: 1.5,         // dark_wooden_planks 0.068 (0.102)
  tiles: 1.0,        // large_floor_tiles_02 0.183
  tilesw: 0.75,      // interior_tiles 0.332 (0.25)
  linoleum: 0.9,     // linoleum_brown 0.219 (0.2)
  metal: 0.5,        // rusty_metal_02: im Lampenlicht sonst fast weiss
  iron: 1.0,         // worn_corrugated_iron 0.186
  rubble: 0.85 };    // concrete_debris 0.249 (0.21)

const NOISE = /* glsl */ `
float rn_h(vec2 p) { p = fract(p * vec2(233.34, 851.73)); p += dot(p, p + 23.45); return fract(p.x * p.y); }
float rn_n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(rn_h(i), rn_h(i + vec2(1.0, 0.0)), f.x), mix(rn_h(i + vec2(0.0, 1.0)), rn_h(i + vec2(1.0, 1.0)), f.x), f.y); }
float rn_fbm(vec2 p) { return rn_n(p) * 0.55 + rn_n(p * 2.13 + 7.1) * 0.3 + rn_n(p * 4.7 + 3.3) * 0.15; }
float rnPud = 0.0;
float rnMacro = 0.5;
float rnDamp = 0.0;
`;

// Fotorealismus im Shader: (1) Kachelmuster brechen (zweite, gedrehte Abtastung), (2) grossflaechige Verschmutzung,
// (3) dunkle Schmutzkante unten an Waenden, (4) spiegelnde Pfuetzen auf Boeden draussen (Lampen spiegeln sich).
export function enhanceSurface(m, { wet = 0, grime = 1, anti = 0.45 } = {}) {
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uFloor2 = SURFACE.uFloor2;
    sh.uniforms.uWet = { value: wet };
    sh.uniforms.uGrime = { value: grime };
    sh.uniforms.uAnti = { value: anti };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;\nvarying vec3 vWNor;')
      .replace('#include <project_vertex>', `#include <project_vertex>
      {
        vec4 rwp = vec4(transformed, 1.0); vec3 rwn = objectNormal;
        #ifdef USE_INSTANCING
          rwp = instanceMatrix * rwp; rwn = mat3(instanceMatrix) * rwn;
        #endif
        vWPos = (modelMatrix * rwp).xyz; vWNor = normalize(mat3(modelMatrix) * rwn);
      }`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;\nvarying vec3 vWNor;\nuniform float uFloor2, uWet, uGrime, uAnti;\n' + NOISE)
      .replace('#include <map_fragment>', `#include <map_fragment>
      #ifdef USE_MAP
      if (uAnti > 0.001) {
        vec2 uv2 = mat2(0.8, -0.6, 0.6, 0.8) * vMapUv * 0.37 + vec2(0.31, 0.17);
        vec3 c2 = texture2D(map, uv2).rgb;
        float bn = rn_fbm(vWPos.xz * 0.23 + vWPos.y * 0.17);
        diffuseColor.rgb = mix(diffuseColor.rgb, c2, smoothstep(0.35, 0.75, bn) * uAnti);
      }
      #endif
      {
        float macro = rn_fbm(vec2(vWPos.x + vWPos.y * 0.7, vWPos.z - vWPos.y * 0.4) * 0.35);
        rnMacro = macro;
        diffuseColor.rgb *= mix(0.74, 1.1, macro);
        float lum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(lum), (1.0 - macro) * 0.16);
        float vert = 1.0 - abs(vWNor.y);
        float hh = vWPos.y < uFloor2 - 0.2 ? vWPos.y : vWPos.y - uFloor2;
        float edge = exp(-max(hh, 0.0) / 0.3) * vert * uGrime * (0.7 + 0.6 * rn_n(vWPos.xz * 3.0 + vWPos.y));
        diffuseColor.rgb *= 1.0 - 0.42 * clamp(edge, 0.0, 1.0);
        float up = smoothstep(0.85, 0.98, vWNor.y);
        float pf = rn_fbm(vWPos.xz * 0.17 + 11.0);
        rnPud = smoothstep(0.56, 0.68, pf) * up * uWet;
        // feuchter Saum um jede Pfuetze: dunkler und glatter, geht weich ins Trockene ueber
        rnDamp = smoothstep(0.47, 0.6, pf) * up * uWet * (1.0 - rnPud);
        diffuseColor.rgb *= (1.0 - 0.45 * rnPud) * (1.0 - 0.22 * rnDamp);
      }`)
      // Pfuetzen sind spiegelglatt und ohne Putz-/Kiesrelief (sonst zerreisst die Normalenkarte die Spiegelung)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      normal = normalize(mix(normal, nonPerturbedNormal, clamp(rnPud * 0.92 + rnDamp * 0.35, 0.0, 1.0)));`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      // Rauheit nie gleichmaessig: grosse Schmutz-/Abriebflecken streuen sie leicht (Echt-Oberflaechen glaenzen fleckig)
      roughnessFactor = clamp(roughnessFactor * mix(1.12, 0.84, rnMacro), 0.04, 1.0);
      roughnessFactor = mix(roughnessFactor, roughnessFactor * 0.55, rnDamp);
      roughnessFactor = mix(roughnessFactor, 0.04, rnPud);`);
  };
  m.customProgramCacheKey = () => 'rn-surface-3';
}

const DEFS = {
  ext:      { id: 'rough_plaster_broken', tile: 3.0 },         // Aussenwaende (Putz, Ziegel darunter)
  int:      { id: 'peeling_painted_wall', tile: 2.6 },         // Innenwaende
  floor:    { id: 'damaged_concrete_floor', tile: 3.2 },       // Boden innen
  slab:     { id: 'concrete_wall_007', tile: 3.0 },            // Decken, Dach (Schalungsbeton)
  concrete: { id: 'concrete_floor_02', tile: 2.0 },             // Treppe, Brocken
  tiles:    { id: 'large_floor_tiles_02', tile: 1.8 },         // Waschraum (graue Platten)
  wood:     { id: 'dark_wooden_planks', tile: 2.0 },           // Obergeschoss-Dielen
  grass:    { id: 'sparse_grass', tile: 4.0 },                 // verwilderter Garten
  gravel:   { id: 'bicolour_gravel', tile: 1.2 },              // Zufahrt, Ladehof
  rubble:   { id: 'concrete_debris', tile: 1.6 },                // Schutt
  plywood:  { id: 'plywood', tile: 2.44 },                     // Bretter, Tische (Kugeln gehen durch)
  iron:     { id: 'worn_corrugated_iron', tile: 1.2 },         // Schuppen, Rolltor, Container
  metal:    { id: 'rusty_metal_02', tile: 1.5, metal: true },  // Feuertreppe, Spinde, Gelaender
  // Karte "Der Hinterhof"
  brick:    { id: 'brick_4', tile: 1.15 },                     // Klinkerfassade Altbau
  plaster:  { id: 'grey_plaster_02', tile: 2.2 },               // Treppenhaus, Flur, Innenseite Aussenwand
  ceiling:  { id: 'plaster_grey_04', tile: 3.0 },              // Zimmerdecken (Putz)
  wallpaper:{ id: 'decrepit_wallpaper', tile: 2.4 },           // alte Tapete in den Wohnungen
  planks:   { id: 'weathered_brown_planks', tile: 2.4 },       // Dielen
  linoleum: { id: 'linoleum_brown', tile: 2.0 },                // Flur, Kiosk
  tilesw:   { id: 'interior_tiles', tile: 1.4 },               // Bad, Waschkueche
  cobble:   { id: 'cobblestone_floor_08', tile: 2.6 },        // Hof: Kopfsteinpflaster
  asphalt:  { id: 'asphalt_01', tile: 3.0 },                    // Strasse
  pavement: { id: 'concrete_pavement', tile: 1.8 },             // Gehweg (Betonplatten)
  garage:   { id: 'garage_floor', tile: 3.0 },                 // Werkstattboden
};

// keys: nur diese Materialien laden (spart Grafikspeicher); fehlende Texturen fallen auf eine Grundfarbe zurueck
export async function createMaterials(assets, keys = null) {
  const out = {};
  const list = Object.entries(DEFS).filter(([k]) => !keys || keys.has(k));
  await Promise.all(list.map(async ([key, d]) => {
    const base = `assets/textures/${d.id}/`;
    // Grafikstufe 1K: eigene kleine Dateien (ein Viertel so gross) statt 2K laden und dann verkleinern
    const sub = assets.maxTex <= 1024 ? '1k/' : '';
    const safe = (p) => p.catch(() => null);
    const load = (f, o) => assets.texture(base + sub + f, o).catch(() => (sub ? assets.texture(base + f, o) : Promise.reject()));
    const [diff, nor, arm] = await Promise.all([
      safe(load('diff.jpg', { srgb: true })),
      safe(load('nor.jpg')),
      safe(load('arm.jpg')),
    ]);
    const m = new THREE.MeshStandardMaterial({
      map: diff, normalMap: nor, aoMap: arm, roughnessMap: arm,
      metalnessMap: d.metal ? arm : null, metalness: d.metal ? 1 : 0, roughness: 1,
      aoMapIntensity: 1.0, color: diff ? 0xffffff : 0x77726a,
    });
    if (diff && ALBEDO[key]) m.color.setScalar(ALBEDO[key]);
    // Normalen etwas kraeftiger: Fugen, Risse und Putzkanten fangen das Streiflicht der Taschenlampe
    if (nor) m.normalScale.set(1.35, 1.35);
    enhanceSurface(m, LOOK[key] || {});
    m.name = key;
    m.userData.wet = (LOOK[key] || {}).wet || 0;
    m.userData.tile = d.tile;
    out[key] = m;
  }));
  // Farbvarianten derselben Textur: Container in Farbe, dunkler Stahl fuer Rahmen, dunkles Holz fuer Leisten
  const tint = (name, from, hex) => { const b = out[from]; if (!b) return; const m = b.clone(); enhanceSurface(m, LOOK[from] || {}); m.color.setHex(hex); m.name = name; out[name] = m; };
  tint('ironR', 'iron', 0xb0523c); tint('ironB', 'iron', 0x4f7894); tint('ironG', 'iron', 0x6d8a62); tint('ironY', 'iron', 0xc09a4c);
  tint('steelD', 'metal', 0x4a4d50); tint('steelG', 'metal', 0x6f7a68); tint('crateF', 'plywood', 0x7d6a52);
  if (out.grass) out.grass.color.setHex(0xc3dc9c);       // die Bodentextur ist fast braun, etwas ins Gruene ziehen
  if (out.metal && out.metal.map) out.metal.color.setHex(0x7e8084);      // Rost ja, aber nicht leuchtend gelb
  // einfache Zusatzmaterialien
  out.mattress = new THREE.MeshStandardMaterial({ color: 0x7d7566, roughness: 1 });
  out.mattress.userData.tile = 1;
  out.pipe = new THREE.MeshStandardMaterial({ color: 0x3a3632, metalness: 0.85, roughness: 0.55 });
  out.pipe.userData.tile = 1;
  out.paint = new THREE.MeshStandardMaterial({ color: 0xd8d2c2, roughness: 0.9 });
  out.paint.userData.tile = 1;
  out.tube = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xe8f0ff, emissiveIntensity: 6, roughness: 0.4 });
  out.black = new THREE.MeshStandardMaterial({ color: 0x0b0b0b, roughness: 0.8 });
  out.steel = new THREE.MeshStandardMaterial({ color: 0x5b5f63, metalness: 0.9, roughness: 0.38 });
  return out;
}

// Quader mit Texturkoordinaten in Metern (Kacheln passen auf jeder Groesse)
export function boxGeometry(w, h, d, tile = 2) {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv;
  // Reihenfolge der Seiten: +x, -x, +y, -y, +z, -z (je 4 Punkte)
  const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) {
    for (let i = 0; i < 4; i++) {
      const k = f * 4 + i;
      uv.setXY(k, uv.getX(k) * dims[f][0] / tile, uv.getY(k) * dims[f][1] / tile);
    }
  }
  uv.needsUpdate = true;
  return g;
}
