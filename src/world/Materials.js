import * as THREE from 'three';

// PBR-Materialien aus Poly-Haven-Texturen (CC0). tile = wie viele Meter eine Kachel abdeckt.
// UE: Material Instances eines Master-Materials (BaseColor/Normal/ARM).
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
  plaster:  { id: 'worn_cracked_plaster', tile: 2.6 },         // Treppenhaus, Flur
  wallpaper:{ id: 'decrepit_wallpaper', tile: 2.4 },           // alte Tapete in den Wohnungen
  planks:   { id: 'wood_floor_worn', tile: 2.2 },              // Dielen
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
