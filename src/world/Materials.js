import * as THREE from 'three';

// PBR-Materialien aus Poly-Haven-Texturen (CC0). tile = wie viele Meter eine Kachel abdeckt.
// UE: Material Instances eines Master-Materials (BaseColor/Normal/ARM).
const DEFS = {
  floor_in:   { id: 'concrete_floor_worn_001', tile: 3.2 },          // 4K, Hauptboden
  ground:     { id: 'concrete_floor_02', tile: 4.0 },
  asphalt:    { id: 'asphalt_02', tile: 5.0 },
  wall:       { id: 'concrete_wall_003', tile: 3.0 },
  plywood:    { id: 'plywood', tile: 2.44 },
  iron:       { id: 'corrugated_iron', tile: 2.2 },
  rust:       { id: 'rusty_metal_02', tile: 1.5, metal: true },
  plate:      { id: 'metal_plate', tile: 2.0, metal: true },
};

export async function createMaterials(assets) {
  const out = {};
  await Promise.all(Object.entries(DEFS).map(async ([key, d]) => {
    const base = `assets/textures/${d.id}/`;
    const [diff, nor, arm] = await Promise.all([
      assets.texture(base + 'diff.jpg', { srgb: true }),
      assets.texture(base + 'nor.jpg'),
      assets.texture(base + 'arm.jpg'),
    ]);
    const m = new THREE.MeshStandardMaterial({
      map: diff, normalMap: nor, aoMap: arm, roughnessMap: arm,
      metalnessMap: d.metal ? arm : null, metalness: d.metal ? 1 : 0, roughness: 1,
      aoMapIntensity: 1.0,
    });
    m.name = key;
    m.userData.tile = d.tile;
    out[key] = m;
  }));
  // einfache Zusatzmaterialien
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
