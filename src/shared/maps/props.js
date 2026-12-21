// Modell je Einrichtungs-Kennung (prop('<id>', ...) in den Kartendaten). Gemeinsam fuer Level.js und tools/check_float.mjs.
// Alle Modelle liegen in public/assets/models. Das Modell wird in den Quader der Karte eingepasst (Hoehe genau, Grundflaeche 0,5..1,6 x).
export const PROP_MODEL = {
  desk: 'ph_metal_office_desk', cabinet: 'ph_drawer_cabinet', crate: 'ph_wooden_crate_01', shelf: 'ph_steel_frame_shelves_01',
  bed: 'ph_old_bed_frame', car: 'ph_covered_car', container: 'container', log: 'ph_dead_tree_trunk', trash: 'ph_trashbag', bin: 'ph_metal_trash_can',
  picnic: 'ph_wooden_picnic_table', stove: 'ph_barrel_stove', tool: 'ph_tool_cart', bench: 'ph_metal_office_desk', toolchest: 'ph_metal_tool_chest',
  welder: 'ph_portable_welding_cart', tyres: 'ph_old_tyre', hydrant: 'ph_fire_hydrant', utility: 'ph_utility_box_01',
  // neu (Einrichtung, Dezember 2026): bewusst nur Modelle mit kleiner Dreieckszahl (Stufe Mittel nutzt die *_lod-Fassungen aus lodList.js)
  barrel: 'ph_barrel_01', drum: 'ph_barrel_03', mcrate: 'ph_old_military_crate', tank: 'ph_propane_tank', gen: 'ph_portable_generator',
  barrier: 'jersey_barrier', pcrate: 'ph_plastic_crate_02', table: 'ph_painted_wooden_table', stable: 'ph_small_wooden_table_01', rtable: 'ph_round_wooden_table_02',
  sofa: 'ph_sofa_02', armchair: 'ph_ArmChair_01', wardrobe: 'ph_painted_wooden_cabinet_02', nightstand: 'ph_ClassicNightstand_01', pbench: 'ph_painted_wooden_bench',
  pshelf: 'ph_painted_wooden_shelves', chair: 'ph_painted_wooden_chair_01', stool: 'ph_wooden_stool_01', cement: 'ph_cement_bag', sdesk: 'ph_SchoolDesk_01',
};
