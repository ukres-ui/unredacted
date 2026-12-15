import * as THREE from 'three';

// PBR-Materialien aus Poly-Haven-Texturen (CC0). tile = wie viele Meter eine Kachel abdeckt.
// UE: Material Instances eines Master-Materials (BaseColor/Normal/ARM).
// gemeinsame Werte fuer alle Oberflaechen (Hoehe der zweiten Etage fuer die Schmutzkante)
export const SURFACE = { uFloor2: { value: 3.4 } };
// wet: Pfuetzen auf nach oben zeigenden Flaechen, grime: Schmutzkante unten an Waenden
const LOOK = { cobble: { wet: 1 }, asphalt: { wet: 1 }, pavement: { wet: 0.7 }, gravel: { wet: 0.5, grime: 0 }, grass: { wet: 0, grime: 0 },
  floor: { wet: 0.45 }, garage: { wet: 0.55 }, slab: { wet: 0.6 }, rubble: { wet: 0.3, grime: 0 }, tilesw: { wet: 0.35 } };

const NOISE = /* glsl */ `
float rn_h(vec2 p) { p = fract(p * vec2(233.34, 851.73)); p += dot(p, p + 23.45); return fract(p.x * p.y); }
float rn_n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(rn_h(i), rn_h(i + vec2(1.0, 0.0)), f.x), mix(rn_h(i + vec2(0.0, 1.0)), rn_h(i + vec2(1.0, 1.0)), f.x), f.y); }
float rn_fbm(vec2 p) { return rn_n(p) * 0.55 + rn_n(p * 2.13 + 7.1) * 0.3 + rn_n(p * 4.7 + 3.3) * 0.15; }
float rnPud = 0.0;
`;

// Fotorealismus im Shader: (1) Kachelmuster brechen (zweite, gedrehte Abtastung), (2) grossflaechige Verschmutzung,
// (3) dunkle Schmutzkante unten an Waenden, (4) spiegelnde Pfuetzen auf Boeden draussen (Lampen spiegeln sich).
export function enhanceSurface(m, { wet = 0, grime = 1 } = {}) {
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uFloor2 = SURFACE.uFloor2;
    sh.uniforms.uWet = { value: wet };
    sh.uniforms.uGrime = { value: grime };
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
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;\nvarying vec3 vWNor;\nuniform float uFloor2, uWet, uGrime;\n' + NOISE)
      .replace('#include <map_fragment>', `#include <map_fragment>
      #ifdef USE_MAP
      {
        vec2 uv2 = mat2(0.8, -0.6, 0.6, 0.8) * vMapUv * 0.37 + vec2(0.31, 0.17);
        vec3 c2 = texture2D(map, uv2).rgb;
        float bn = rn_fbm(vWPos.xz * 0.23 + vWPos.y * 0.17);
        diffuseColor.rgb = mix(diffuseColor.rgb, c2, smoothstep(0.35, 0.75, bn) * 0.45);
      }
      #endif
      {
        float macro = rn_fbm(vec2(vWPos.x + vWPos.y * 0.7, vWPos.z - vWPos.y * 0.4) * 0.35);
        diffuseColor.rgb *= mix(0.74, 1.1, macro);
        float lum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(lum), (1.0 - macro) * 0.16);
        float vert = 1.0 - abs(vWNor.y);
        float hh = vWPos.y < uFloor2 - 0.2 ? vWPos.y : vWPos.y - uFloor2;
        float edge = exp(-max(hh, 0.0) / 0.3) * vert * uGrime * (0.7 + 0.6 * rn_n(vWPos.xz * 3.0 + vWPos.y));
        diffuseColor.rgb *= 1.0 - 0.42 * clamp(edge, 0.0, 1.0);
        float up = smoothstep(0.85, 0.98, vWNor.y);
        rnPud = smoothstep(0.56, 0.68, rn_fbm(vWPos.xz * 0.17 + 11.0)) * up * uWet;
        diffuseColor.rgb *= 1.0 - 0.45 * rnPud;
      }`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      roughnessFactor = mix(roughnessFactor, 0.05, rnPud);`);
  };
  m.customProgramCacheKey = () => 'rn-surface-1';
}

const DEFS = {
  ext:      { id: 'rough_plaster_broken', tile: 3.0 },         // Aussenwaende (Putz, Ziegel darunter)
  int:      { id: 'peeling_painted_wall', tile: 2.6 },         // Innenwaende
  floor:    { id: 'damaged_concrete_floor', tile: 3.2 },       // Boden innen
  slab:     { id: 'concrete_wall_003', tile: 3.0 },            // Decken, Dach
  concrete: { id: 'concrete_wall_003', tile: 2.0 },            // Treppe, Brocken
  tiles:    { id: 'dirty_tiles', tile: 1.6 },                  // Waschraum
  wood:     { id: 'old_wood_floor', tile: 2.4 },               // Obergeschoss-Dielen
  grass:    { id: 'sparse_grass', tile: 4.0 },                 // verwilderter Garten
  gravel:   { id: 'gravel_floor_02', tile: 3.0 },              // Zufahrt, Ladehof
  rubble:   { id: 'rubble', tile: 2.0 },                       // Schutt
  plywood:  { id: 'plywood', tile: 2.44 },                     // Bretter, Tische (Kugeln gehen durch)
  iron:     { id: 'corrugated_iron', tile: 2.2 },              // Schuppen, Rolltor, Container
  metal:    { id: 'rusty_metal_02', tile: 1.5, metal: true },  // Feuertreppe, Spinde, Gelaender
  // Karte "Der Hinterhof"
  brick:    { id: 'red_brick_03', tile: 2.2 },                 // Klinkerfassade Altbau
  plaster:  { id: 'plastered_wall_03', tile: 2.2 },            // Treppenhaus, Flur, Innenseite Aussenwand
  ceiling:  { id: 'plastered_wall_03', tile: 3.0 },            // Zimmerdecken (Putz)
  wallpaper:{ id: 'decrepit_wallpaper', tile: 2.4 },           // alte Tapete in den Wohnungen
  planks:   { id: 'old_wood_floor', tile: 2.2 },              // Dielen
  linoleum: { id: 'old_linoleum_flooring_01', tile: 2.0 },     // Flur, Kiosk
  tilesw:   { id: 'worn_tile_floor', tile: 1.4 },              // Bad, Waschkueche
  cobble:   { id: 'cobblestone_02', tile: 2.6 },               // Hof: Kopfsteinpflaster
  asphalt:  { id: 'worn_asphalt', tile: 5.0 },                 // Strasse
  pavement: { id: 'pavement_03', tile: 2.4 },                  // Gehweg
  garage:   { id: 'garage_floor', tile: 3.0 },                 // Werkstattboden
};

// keys: nur diese Materialien laden (spart Grafikspeicher); fehlende Texturen fallen auf eine Grundfarbe zurueck
export async function createMaterials(assets, keys = null) {
  const out = {};
  const list = Object.entries(DEFS).filter(([k]) => !keys || keys.has(k));
  await Promise.all(list.map(async ([key, d]) => {
    const base = `assets/textures/${d.id}/`;
    const safe = (p) => p.catch(() => null);
    const [diff, nor, arm] = await Promise.all([
      safe(assets.texture(base + 'diff.jpg', { srgb: true })),
      safe(assets.texture(base + 'nor.jpg')),
      safe(assets.texture(base + 'arm.jpg')),
    ]);
    const m = new THREE.MeshStandardMaterial({
      map: diff, normalMap: nor, aoMap: arm, roughnessMap: arm,
      metalnessMap: d.metal ? arm : null, metalness: d.metal ? 1 : 0, roughness: 1,
      aoMapIntensity: 1.0, color: diff ? 0xffffff : 0x77726a,
    });
    // Normalen etwas kraeftiger: Fugen, Risse und Putzkanten fangen das Streiflicht der Taschenlampe
    if (nor) m.normalScale.set(1.35, 1.35);
    enhanceSurface(m, LOOK[key] || {});
    m.name = key;
    m.userData.tile = d.tile;
    out[key] = m;
  }));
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
