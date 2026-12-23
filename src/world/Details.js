import * as THREE from 'three';
import * as BufferGeometryUtils from 'three/addons/utils/BufferGeometryUtils.js';
import { boxGeometry } from './Materials.js';
import { rng } from '../shared/maps/builder.js';
import { G } from '../core/Physics.js';
import { graph } from '../shared/Room.js';

// Bau-Details, die aus glatten Quadern echte Raeume machen (nur Grafik, der Server kennt sie nicht):
// Innenputz auf den Aussenwaenden, Fussleisten, Tuerzargen + offene Tuerblaetter, Fensterrahmen + Fensterbaenke,
// Heizkoerper unter den Fenstern, Lichtschalter, Steckdosen, Aufputzkabel. Danach: Kleinkram in jedem Raum.

const LIVING = new Set(['wohnen', 'schlafen', 'kinder', 'kueche', 'bad', 'flur', 'treppe', 'kiosk', 'lager', 'wasch', 'buero']);
const WARM = new Set(['wohnen', 'schlafen', 'kinder', 'kueche', 'bad', 'kiosk', 'buero']);

// Einrichtung je Raumart: [Modell, Groesse, Achse, Ort, min, max, Kollision]
// Ort: wall = mit dem Ruecken an die Wand, floor = irgendwo am Boden (zufaellig gedreht), hang = an der Wand haengend, edge = am Wandrand liegend
export const CATALOG = {
  wohnen: [
    ['ph_ArmChair_01', 0.95, 'y', 'wall', 0, 1, true], ['ph_sofa_03', 2.0, 'maxXZ', 'wall', 0, 1, true], ['ph_CoffeeTable_01', 0.45, 'y', 'floor', 0, 1, true],
    ['ph_Television_01', 0.5, 'y', 'edge', 0, 1, false], ['ph_painted_wooden_shelves', 1.8, 'y', 'wall', 0, 1, true], ['ph_side_table_01', 0.6, 'y', 'wall', 0, 1, true],
    ['ph_hanging_picture_frame_01', 0.6, 'maxXZ', 'hang', 0, 1, false], ['ph_hanging_picture_frame_02', 0.5, 'maxXZ', 'hang', 0, 1, false], ['ph_wall_clock', 0.3, 'maxXZ', 'hang', 0, 1, false],
    ['ph_throw_pillows_01', 0.5, 'maxXZ', 'floor', 0, 2, false], ['ph_book_encyclopedia_set_01', 0.4, 'maxXZ', 'edge', 0, 2, false], ['ph_boombox', 0.45, 'maxXZ', 'edge', 0, 1, false],
    ['ph_cardboard_box_01', 0.5, 'y', 'edge', 1, 3, false], ['ph_wine_bottles_01', 0.3, 'y', 'floor', 0, 2, false], ['ph_cigarette_pack', 0.09, 'maxXZ', 'floor', 0, 2, false],
    ['ph_can_rusted', 0.12, 'y', 'floor', 1, 3, false], ['ph_trashbag', 0.6, 'y', 'edge', 0, 2, false], ['ph_vintage_suitcase', 0.6, 'maxXZ', 'edge', 0, 1, false],
  ],
  schlafen: [
    ['ph_ClassicNightstand_01', 0.6, 'y', 'wall', 1, 1, true], ['ph_vintage_wooden_drawer_01', 1.0, 'y', 'wall', 0, 1, true], ['ph_hanging_picture_frame_03', 0.55, 'maxXZ', 'hang', 0, 1, false],
    ['ph_vintage_suitcase', 0.6, 'maxXZ', 'floor', 0, 1, false], ['ph_throw_pillows_01', 0.5, 'maxXZ', 'floor', 1, 2, false], ['ph_rubber_boots', 0.4, 'y', 'edge', 0, 1, false],
    ['ph_cardboard_box_01', 0.5, 'y', 'edge', 1, 3, false], ['ph_trashbag', 0.6, 'y', 'edge', 0, 2, false], ['ph_wine_bottles_01', 0.3, 'y', 'floor', 0, 2, false],
    ['ph_desk_lamp_arm_01', 0.4, 'y', 'floor', 0, 1, false], ['ph_can_rusted', 0.12, 'y', 'floor', 1, 2, false], ['ph_wall_clock', 0.3, 'maxXZ', 'hang', 0, 1, false],
  ],
  kinder: [
    ['ph_painted_wooden_nightstand', 0.6, 'y', 'wall', 0, 1, true], ['ph_painted_wooden_shelves', 1.6, 'y', 'wall', 0, 1, true], ['ph_wooden_stool_01', 0.45, 'y', 'floor', 0, 1, false],
    ['ph_throw_pillows_01', 0.5, 'maxXZ', 'floor', 1, 2, false], ['ph_cardboard_box_01', 0.5, 'y', 'edge', 1, 3, false], ['ph_book_encyclopedia_set_01', 0.35, 'maxXZ', 'floor', 0, 2, false],
    ['ph_hanging_picture_frame_02', 0.5, 'maxXZ', 'hang', 0, 1, false], ['ph_trashbag', 0.6, 'y', 'edge', 0, 1, false],
  ],
  kueche: [
    ['ph_electric_stove', 0.9, 'y', 'wall', 1, 1, true], ['ph_vintage_microwave', 0.32, 'y', 'edge', 0, 1, false], ['ph_vintage_electric_kettle', 0.25, 'y', 'floor', 0, 1, false],
    ['ph_pot_enamel_01', 0.2, 'maxXZ', 'floor', 0, 2, false], ['ph_jug_01', 0.25, 'y', 'floor', 0, 1, false], ['ph_wine_bottles_01', 0.3, 'y', 'edge', 1, 2, false],
    ['ph_plastic_bottle_gallon', 0.3, 'y', 'edge', 0, 2, false], ['ph_russian_food_cans_01', 0.15, 'maxXZ', 'floor', 1, 2, false], ['ph_bleach_bottle', 0.3, 'y', 'edge', 0, 1, false],
    ['ph_trashbag', 0.6, 'y', 'edge', 1, 2, false], ['ph_dustpan', 0.35, 'maxXZ', 'floor', 0, 1, false], ['ph_wooden_broom', 1.3, 'y', 'wall', 0, 1, false], ['ph_wall_clock', 0.3, 'maxXZ', 'hang', 0, 1, false],
    ['ph_can_rusted', 0.12, 'y', 'floor', 1, 3, false], ['ph_mousetrap', 0.1, 'maxXZ', 'floor', 0, 1, false],
  ],
  bad: [
    ['ph_plunger', 0.45, 'y', 'edge', 1, 1, false], ['ph_bleach_bottle', 0.3, 'y', 'edge', 0, 1, false], ['ph_multi_cleaner_bottle', 0.28, 'y', 'edge', 1, 2, false],
    ['ph_plastic_container', 0.45, 'maxXZ', 'edge', 0, 1, false], ['ph_wicker_basket_01', 0.45, 'maxXZ', 'edge', 0, 1, false],
  ],
  flur: [
    ['ph_cardboard_box_01', 0.5, 'y', 'edge', 2, 4, false], ['ph_trashbag', 0.6, 'y', 'edge', 1, 3, false], ['ph_rubber_boots', 0.4, 'y', 'edge', 0, 1, false],
    ['ph_hanging_picture_frame_01', 0.55, 'maxXZ', 'hang', 0, 2, false], ['ph_fire_alarm', 0.12, 'maxXZ', 'hang', 0, 1, false], ['ph_can_rusted', 0.12, 'y', 'floor', 1, 3, false],
    ['ph_plastic_crate_02', 0.35, 'y', 'edge', 0, 2, false], ['ph_wooden_broom', 1.3, 'y', 'wall', 0, 1, false], ['ph_cigarette_pack', 0.09, 'maxXZ', 'floor', 0, 2, false],
    ['ph_vintage_suitcase', 0.6, 'maxXZ', 'edge', 0, 1, false], ['ph_wine_bottles_01', 0.3, 'y', 'floor', 0, 2, false],
  ],
  treppe: [
    ['ph_korean_fire_extinguisher_01', 0.55, 'y', 'edge', 0, 1, false], ['ph_power_box_01', 0.5, 'maxXZ', 'hang', 1, 1, false], ['ph_trashbag', 0.6, 'y', 'edge', 1, 2, false],
    ['ph_cardboard_box_01', 0.5, 'y', 'edge', 0, 2, false], ['ph_can_rusted', 0.12, 'y', 'floor', 1, 3, false], ['ph_cigarette_pack', 0.09, 'maxXZ', 'floor', 1, 2, false],
  ],
  kiosk: [
    ['ph_CashRegister_01', 0.35, 'y', 'edge', 0, 1, false], ['ph_cardboard_box_01', 0.5, 'y', 'edge', 2, 5, false], ['ph_plastic_crate_02', 0.35, 'y', 'edge', 1, 3, false],
    ['ph_plastic_crate_03', 0.35, 'y', 'edge', 1, 2, false], ['ph_wine_bottles_01', 0.3, 'y', 'floor', 1, 3, false], ['ph_plastic_bottle_gallon', 0.3, 'y', 'edge', 1, 3, false],
    ['ph_office_notepads', 0.25, 'maxXZ', 'floor', 0, 2, false], ['ph_cigarette_pack', 0.09, 'maxXZ', 'floor', 2, 5, false], ['ph_russian_food_cans_01', 0.15, 'maxXZ', 'floor', 1, 3, false],
    ['ph_steel_frame_shelves_02', 1.9, 'y', 'wall', 1, 2, true], ['ph_trashbag', 0.6, 'y', 'edge', 1, 2, false], ['ph_can_rusted', 0.12, 'y', 'floor', 2, 4, false],
  ],
  lager: [
    ['ph_worn_metal_rack', 1.9, 'y', 'wall', 0, 1, true], ['ph_cardboard_box_01', 0.5, 'y', 'edge', 2, 5, false], ['ph_plastic_crate_02', 0.35, 'y', 'edge', 1, 3, false],
    ['ph_wooden_crate_02', 0.6, 'y', 'edge', 1, 2, true], ['ph_compost_bags', 0.6, 'maxXZ', 'edge', 0, 1, false], ['ph_industrial_pastic_container', 0.7, 'y', 'edge', 0, 1, true],
    ['ph_propane_tank', 0.6, 'y', 'edge', 0, 1, false], ['ph_multi_cleaner_5_litre', 0.3, 'y', 'edge', 0, 2, false], ['ph_trashbag', 0.6, 'y', 'edge', 1, 2, false],
    ['ph_wooden_crate_02', 0.6, 'maxXZ', 'wall', 0, 1, false], ['ph_can_rusted', 0.12, 'y', 'floor', 1, 3, false],
  ],
  wasch: [
    ['ph_plastic_container', 0.45, 'maxXZ', 'edge', 1, 2, false], ['ph_wicker_basket_01', 0.45, 'maxXZ', 'edge', 1, 2, false], ['ph_bleach_bottle', 0.3, 'y', 'edge', 1, 2, false],
    ['ph_multi_cleaner_5_litre', 0.3, 'y', 'edge', 0, 2, false], ['ph_plastic_broom', 1.3, 'y', 'wall', 0, 1, false], ['ph_trashbag', 0.6, 'y', 'edge', 0, 2, false],
    ['ph_cardboard_box_01', 0.5, 'y', 'edge', 1, 2, false],
  ],
  werkstatt: [
    ['ph_metal_toolbox', 0.45, 'maxXZ', 'edge', 1, 2, false], ['ph_propane_tank', 0.6, 'y', 'edge', 1, 2, false], ['ph_oil_tin', 0.25, 'y', 'floor', 1, 3, false],
    ['ph_small_oil_can_01', 0.2, 'maxXZ', 'floor', 1, 2, false], ['ph_sledgehammer_01', 0.8, 'maxXZ', 'floor', 0, 1, false], ['ph_crowbar_01', 0.7, 'maxXZ', 'floor', 0, 1, false],
    ['ph_wooden_crate_02', 0.6, 'maxXZ', 'wall', 0, 1, false], ['ph_worn_metal_rack', 1.9, 'y', 'wall', 1, 2, true], ['ph_plastic_crate_03', 0.35, 'y', 'edge', 1, 3, false],
    ['ph_industrial_pastic_container', 0.7, 'y', 'edge', 1, 2, true], ['ph_compost_bags', 0.6, 'maxXZ', 'edge', 0, 2, false], ['ph_multi_cleaner_5_litre', 0.3, 'y', 'edge', 1, 2, false],
    ['ph_cardboard_box_01', 0.5, 'y', 'edge', 1, 3, false], ['ph_trashbag', 0.6, 'y', 'edge', 1, 2, false], ['ph_old_gas_mask', 0.25, 'maxXZ', 'floor', 0, 1, false],
  ],
  buero: [
    ['ph_binder_notebook', 0.3, 'maxXZ', 'floor', 1, 3, false], ['ph_office_notepads', 0.25, 'maxXZ', 'floor', 1, 2, false], ['ph_cardboard_box_01', 0.5, 'y', 'edge', 1, 2, false],
    ['ph_wall_clock', 0.3, 'maxXZ', 'hang', 0, 1, false], ['ph_medical_box', 0.35, 'maxXZ', 'hang', 0, 1, false],
  ],
  durchfahrt: [
    ['ph_trashbag', 0.6, 'y', 'edge', 2, 4, false], ['ph_cardboard_box_01', 0.5, 'y', 'edge', 1, 3, false], ['ph_can_rusted', 0.12, 'y', 'floor', 2, 4, false],
    ['ph_plastic_crate_02', 0.35, 'y', 'edge', 0, 2, false], ['ph_wine_bottles_01', 0.3, 'y', 'floor', 1, 2, false],
  ],
  hof: [
    ['ph_trashbag', 0.6, 'y', 'edge', 4, 7, false], ['ph_cardboard_box_01', 0.5, 'y', 'edge', 3, 6, false], ['ph_can_rusted', 0.12, 'y', 'floor', 4, 8, false],
    ['ph_plastic_crate_02', 0.35, 'y', 'edge', 1, 3, false], ['ph_wooden_crate_02', 0.6, 'y', 'edge', 1, 2, true], ['ph_propane_tank', 0.6, 'y', 'edge', 0, 1, false],
    ['ph_wine_bottles_01', 0.3, 'y', 'floor', 2, 4, false], ['ph_compost_bags', 0.6, 'maxXZ', 'edge', 1, 2, false], ['ph_plastic_bottle_gallon', 0.3, 'y', 'floor', 1, 3, false],
  ],
  gasse: [
    ['ph_trashbag', 0.6, 'y', 'edge', 4, 7, false], ['ph_cardboard_box_01', 0.5, 'y', 'edge', 2, 4, false], ['ph_can_rusted', 0.12, 'y', 'floor', 3, 6, false],
    ['ph_wooden_crate_02', 0.6, 'y', 'edge', 1, 2, true], ['ph_plastic_crate_03', 0.35, 'y', 'edge', 1, 2, false], ['ph_wine_bottles_01', 0.3, 'y', 'floor', 1, 3, false],
  ],
};

// Dritte Poly-Haven-Runde (tools/fetch_polyhaven_models3.py): zusaetzliche Moebel und Kleinkram je Raumart
const EXTRA = {
  wohnen: [
    ['ph_painted_wooden_sofa', 2.0, 'maxXZ', 'wall', 0, 1, true], ['ph_GreenChair_01', 1.0, 'y', 'floor', 0, 1, true], ['ph_painted_wooden_chair_01', 0.95, 'y', 'floor', 0, 2, true],
    ['ph_painted_wooden_chair_02', 1.1, 'y', 'floor', 0, 1, true], ['ph_WoodenTable_01', 0.62, 'y', 'floor', 0, 1, true], ['ph_round_wooden_table_02', 0.72, 'y', 'floor', 0, 1, true],
    ['ph_modern_coffee_table_01', 0.4, 'y', 'floor', 0, 1, true], ['ph_side_table_tall_01', 0.7, 'y', 'wall', 0, 1, true], ['ph_wooden_display_shelves_01', 1.6, 'y', 'wall', 0, 1, true],
    ['ph_vintage_grandfather_clock_01', 2.1, 'y', 'wall', 0, 1, true], ['ph_television_02', 0.4, 'y', 'edge', 0, 1, false], ['ph_cassette_player', 0.24, 'maxXZ', 'edge', 0, 1, false],
    ['ph_standing_picture_frame_01', 0.22, 'y', 'edge', 0, 2, false], ['ph_potted_plant_04', 0.3, 'y', 'edge', 0, 2, false], ['ph_alarm_clock_01', 0.15, 'y', 'edge', 0, 1, false],
  ],
  schlafen: [
    ['ph_vintage_day_bed', 1.95, 'maxXZ', 'wall', 0, 1, true], ['ph_painted_wooden_cabinet_02', 2.3, 'y', 'wall', 0, 1, true], ['ph_painted_wooden_stool', 0.5, 'y', 'floor', 0, 1, false],
    ['ph_side_table_tall_01', 0.65, 'y', 'wall', 0, 1, true], ['ph_alarm_clock_01', 0.15, 'y', 'edge', 0, 1, false], ['ph_standing_picture_frame_01', 0.22, 'y', 'edge', 0, 1, false],
    ['ph_vintage_crutches_01', 1.5, 'y', 'wall', 0, 1, false], ['ph_potted_plant_04', 0.3, 'y', 'edge', 0, 1, false],
  ],
  kinder: [
    ['ph_SchoolDesk_01', 0.8, 'y', 'floor', 0, 2, true], ['ph_SchoolChair_01', 0.9, 'y', 'floor', 0, 2, true], ['ph_painted_wooden_stool', 0.45, 'y', 'floor', 0, 1, false],
    ['ph_painted_wooden_bench', 1.1, 'maxXZ', 'wall', 0, 1, true], ['ph_cassette_player', 0.24, 'maxXZ', 'edge', 0, 1, false], ['ph_standing_picture_frame_01', 0.22, 'y', 'edge', 0, 1, false],
  ],
  kueche: [
    ['ph_painted_wooden_table', 1.6, 'maxXZ', 'floor', 0, 1, true], ['ph_painted_wooden_chair_01', 0.9, 'y', 'floor', 1, 3, true], ['ph_painted_wooden_stool', 0.5, 'y', 'floor', 0, 1, false],
    ['ph_painted_wooden_cabinet_02', 2.1, 'y', 'wall', 0, 1, true], ['ph_wooden_bucket_02', 0.3, 'y', 'floor', 0, 1, false], ['ph_watering_can_metal_01', 0.35, 'maxXZ', 'floor', 0, 1, false],
    ['ph_alarm_clock_01', 0.15, 'y', 'edge', 0, 1, false], ['ph_plastic_jerrycan', 0.33, 'y', 'edge', 0, 1, false],
  ],
  bad: [
    ['ph_wooden_bucket_02', 0.3, 'y', 'edge', 0, 1, false], ['ph_painted_wooden_stool', 0.45, 'y', 'floor', 0, 1, false], ['ph_watering_can_metal_01', 0.35, 'maxXZ', 'edge', 0, 1, false],
  ],
  flur: [
    ['ph_painted_wooden_bench', 1.1, 'maxXZ', 'wall', 0, 1, true], ['ph_painted_wooden_chair_01', 0.9, 'y', 'edge', 0, 1, false], ['ph_wooden_bucket_02', 0.3, 'y', 'edge', 0, 1, false],
    ['ph_vintage_crutches_01', 1.5, 'y', 'wall', 0, 1, false], ['ph_potted_plant_04', 0.3, 'y', 'edge', 0, 1, false], ['ph_side_table_tall_01', 0.7, 'y', 'wall', 0, 1, true],
  ],
  treppe: [
    ['ph_wooden_bucket_02', 0.3, 'y', 'edge', 0, 1, false], ['ph_rusted_spade_01', 1.1, 'y', 'wall', 0, 1, false], ['ph_plastic_jerrycan', 0.33, 'y', 'edge', 0, 1, false],
  ],
  kiosk: [
    ['ph_steel_frame_shelves_03', 2.1, 'y', 'wall', 0, 1, true], ['ph_painted_wooden_table', 1.7, 'maxXZ', 'wall', 0, 1, true], ['ph_painted_wooden_stool', 0.5, 'y', 'floor', 0, 1, false],
    ['ph_television_02', 0.4, 'y', 'edge', 0, 1, false], ['ph_cassette_player', 0.24, 'maxXZ', 'edge', 0, 1, false], ['ph_alarm_clock_01', 0.15, 'y', 'edge', 0, 1, false],
  ],
  lager: [
    ['ph_steel_frame_shelves_03', 2.1, 'y', 'wall', 0, 1, true], ['ph_wine_barrel_01', 0.85, 'y', 'edge', 0, 1, true], ['ph_Barrel_02', 0.85, 'y', 'edge', 0, 1, true],
    ['ph_wooden_ladder', 1.7, 'y', 'wall', 0, 1, false], ['ph_wooden_bucket_02', 0.3, 'y', 'edge', 0, 2, false], ['ph_plastic_jerrycan', 0.33, 'y', 'edge', 0, 2, false],
    ['ph_small_lpg_tank', 0.6, 'y', 'edge', 0, 1, false], ['ph_rusted_wheel_rim_01', 0.4, 'maxXZ', 'floor', 0, 1, false], ['ph_tire_pump', 0.55, 'y', 'floor', 0, 1, false],
    ['ph_painted_wooden_chair_01', 0.9, 'y', 'edge', 0, 1, false], ['ph_wooden_display_shelves_01', 1.6, 'y', 'wall', 0, 1, true],
  ],
  wasch: [
    ['ph_wooden_bucket_02', 0.3, 'y', 'floor', 1, 2, false], ['ph_watering_can_metal_01', 0.35, 'maxXZ', 'floor', 0, 1, false], ['ph_plastic_jerrycan', 0.33, 'y', 'edge', 0, 1, false],
    ['ph_painted_wooden_bench', 1.1, 'maxXZ', 'wall', 0, 1, true], ['ph_painted_wooden_stool', 0.45, 'y', 'floor', 0, 1, false], ['ph_steel_frame_shelves_03', 2.0, 'y', 'wall', 0, 1, true],
  ],
  werkstatt: [
    ['ph_painted_wooden_table', 1.7, 'maxXZ', 'wall', 1, 1, true], ['ph_WoodenTable_01', 0.62, 'y', 'floor', 0, 1, true], ['ph_painted_wooden_stool', 0.55, 'y', 'floor', 1, 2, false],
    ['ph_metal_stool_02', 0.46, 'y', 'floor', 1, 2, false], ['ph_steel_frame_shelves_03', 2.1, 'y', 'wall', 1, 2, true], ['ph_wooden_ladder', 1.7, 'y', 'wall', 0, 1, false],
    ['ph_rusted_spade_01', 1.1, 'y', 'wall', 0, 1, false], ['ph_tire_pump', 0.55, 'y', 'floor', 0, 1, false], ['ph_rusted_wheel_rim_01', 0.4, 'maxXZ', 'floor', 1, 2, false],
    ['ph_small_lpg_tank', 0.6, 'y', 'edge', 0, 1, false], ['ph_plastic_jerrycan', 0.33, 'y', 'edge', 1, 2, false], ['ph_wooden_bucket_02', 0.3, 'y', 'edge', 1, 2, false],
    ['ph_Barrel_02', 0.85, 'y', 'edge', 1, 1, true], ['ph_security_light', 0.4, 'maxXZ', 'floor', 0, 1, false], ['ph_cassette_player', 0.24, 'maxXZ', 'edge', 0, 1, false],
  ],
  buero: [
    ['ph_painted_wooden_table', 1.6, 'maxXZ', 'wall', 0, 1, true], ['ph_painted_wooden_chair_02', 1.1, 'y', 'floor', 1, 2, true], ['ph_television_02', 0.4, 'y', 'edge', 0, 1, false],
    ['ph_alarm_clock_01', 0.15, 'y', 'edge', 0, 1, false], ['ph_steel_frame_shelves_03', 2.0, 'y', 'wall', 0, 1, true], ['ph_standing_picture_frame_01', 0.22, 'y', 'edge', 0, 1, false],
  ],
  durchfahrt: [
    ['ph_wooden_bucket_02', 0.3, 'y', 'edge', 0, 1, false], ['ph_rusted_wheel_rim_01', 0.4, 'maxXZ', 'floor', 0, 1, false], ['ph_Barrel_02', 0.85, 'y', 'edge', 0, 1, true],
    ['ph_plastic_jerrycan', 0.33, 'y', 'edge', 0, 1, false],
  ],
  hof: [
    ['ph_wine_barrel_01', 0.85, 'y', 'edge', 1, 2, true], ['ph_Barrel_02', 0.85, 'y', 'edge', 1, 2, true], ['ph_planter_box_01', 0.4, 'y', 'edge', 1, 2, false],
    ['ph_planter_pot_clay', 0.22, 'y', 'edge', 1, 3, false], ['ph_wooden_bucket_02', 0.3, 'y', 'floor', 1, 2, false], ['ph_wooden_ladder', 1.7, 'y', 'wall', 1, 1, false],
    ['ph_painted_wooden_bench', 1.1, 'maxXZ', 'wall', 1, 1, true], ['ph_painted_wooden_chair_01', 0.9, 'y', 'floor', 1, 2, false], ['ph_round_wooden_table_02', 0.72, 'y', 'floor', 0, 1, true],
    ['ph_rusted_wheel_rim_01', 0.4, 'maxXZ', 'floor', 1, 2, false], ['ph_rusted_spade_01', 1.1, 'y', 'edge', 0, 1, false], ['ph_watering_can_metal_01', 0.35, 'maxXZ', 'floor', 0, 2, false],
    ['ph_garden_hose_wall_mounted_01', 0.5, 'maxXZ', 'hang', 0, 1, false], ['ph_security_light', 0.4, 'maxXZ', 'hang', 0, 1, false], ['ph_small_lpg_tank', 0.6, 'y', 'edge', 0, 1, false],
    ['ph_plastic_jerrycan', 0.33, 'y', 'edge', 1, 2, false], ['ph_tire_pump', 0.55, 'y', 'floor', 0, 1, false],
  ],
  gasse: [
    ['ph_wine_barrel_01', 0.85, 'y', 'edge', 0, 1, true], ['ph_Barrel_02', 0.85, 'y', 'edge', 1, 1, true], ['ph_rusted_wheel_rim_01', 0.4, 'maxXZ', 'floor', 1, 2, false],
    ['ph_wooden_bucket_02', 0.3, 'y', 'floor', 0, 2, false], ['ph_planter_pot_clay', 0.22, 'y', 'edge', 0, 2, false], ['ph_security_light', 0.4, 'maxXZ', 'hang', 0, 1, false],
    ['ph_painted_wooden_chair_02', 1.1, 'y', 'floor', 0, 1, false], ['ph_plastic_jerrycan', 0.33, 'y', 'edge', 0, 2, false],
  ],
};
for (const k in EXTRA) (CATALOG[k] ||= []).push(...EXTRA[k]);

// Sketchfab-Modelle (CC-BY, siehe CREDITS.md)
const SK = {
  wohnen: [['sk_armchair', 0.95, 'y', 'wall', 0, 1, true]],
  hof: [['sk_trashcan', 0.9, 'y', 'edge', 1, 2, false]],
  gasse: [['sk_trashcan', 0.9, 'y', 'edge', 1, 2, false]],
  flur: [['sk_trashcan', 0.9, 'y', 'edge', 0, 1, false], ['sk_old_radiator', 0.6, 'y', 'wall', 0, 1, false]],
  kueche: [['sk_trashcan', 0.9, 'y', 'edge', 0, 1, false]],
  lager: [['sk_old_radiator', 0.6, 'y', 'wall', 0, 1, false]],
  werkstatt: [['sk_old_radiator', 0.6, 'y', 'wall', 0, 1, false]],
};
for (const k in SK) (CATALOG[k] ||= []).push(...SK[k]);

// Detailstufe 0 (niedrig): nur Moebel und grosse Teile (weniger Downloads, weniger Zeichenaufrufe)
const keepItem = (it, detail) => detail >= 1 || it[1] >= 0.8;
export function clutterModels(M, detail = 2) {
  const s = new Set();
  if (!M.ROOMS) return s;
  for (const r of M.ROOMS) for (const it of CATALOG[r[5]] || []) if (keepItem(it, detail)) s.add(it[0]);
  return s;
}

// Strecken zwischen verbundenen Wegpunkten: [x0, z0, x1, z1, Hoehe]
export function botLanes(M) {
  const N = graph(M).nodes, out = [];
  N.forEach((n, i) => n.e.forEach((e) => { const q = N[e.to]; if (q && (i < e.to || !q.e.some((k) => k.to === i))) out.push([n.p[0], n.p[2], q.p[0], q.p[2], Math.min(n.p[1], q.p[1])]); }));
  return out;
}
// Schneidet die Strecke l das Rechteck?
export function crosses(l, x0, z0, x1, z1) {
  let t0 = 0, t1 = 1;
  for (const [o, d, lo, hi] of [[l[0], l[2] - l[0], x0, x1], [l[1], l[3] - l[1], z0, z1]]) {
    if (Math.abs(d) < 1e-9) { if (o < lo || o > hi) return false; continue; }
    let a = (lo - o) / d, b = (hi - o) / d; if (a > b) [a, b] = [b, a];
    if (a > t0) t0 = a; if (b < t1) t1 = b;
    if (t0 > t1) return false;
  }
  return true;
}

export class Details {
  constructor(level) {
    this.L = level;
    this.M = level.M;
    this.geos = new Map();     // Material -> Geometrien
    this.keepOut = [];         // [x0, z0, x1, z1, y0, y1] Tuer-Durchgaenge
    this.roots = [];           // platzierter Kleinkram (fuer Sichtweiten-Abschaltung)
    this.cullT = 0;
  }

  // Planmass <-> Welt
  px(x) { return x - this.M.W(0); }
  py(z) { return this.M.Z(0) - z; }

  room(x, y, z) {
    const px = this.px(x), py = this.py(z);
    let best = null;
    for (const r of this.M.ROOMS || []) {
      if (px < r[0] || px > r[2] || py < r[1] || py > r[3]) continue;
      if (y < r[4] - 0.2 || y > r[4] + 3.3) continue;
      if (!best || r[4] > best[4]) best = r;
    }
    return best;
  }

  add(key, geo) {
    if (!this.geos.has(key)) this.geos.set(key, []);
    this.geos.get(key).push(geo);
  }

  // achsenparalleler Quader in Weltkoordinaten
  box(key, x0, y0, z0, x1, y1, z1, tile = 0) {
    const w = Math.abs(x1 - x0), h = Math.abs(y1 - y0), d = Math.abs(z1 - z0);
    if (w < 1e-3 || h < 1e-3 || d < 1e-3) return;
    const g = tile ? boxGeometry(w, h, d, tile) : new THREE.BoxGeometry(w, h, d);
    g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    this.add(key, g);
  }

  build() {
    if (!this.M.ROOMS || !this.M.WALL_LIST) return;
    const L = this.L;
    const tint = (base, color, rough) => { const m = (base || new THREE.MeshStandardMaterial()).clone(); m.onBeforeCompile = base?.onBeforeCompile; m.customProgramCacheKey = base?.customProgramCacheKey; m.color = new THREE.Color(color); if (rough != null) m.roughness = rough; return m; };
    this.mats = {
      plaster: L.mats.plaster || L.mats.ceiling,
      wallpaper: L.mats.wallpaper || L.mats.plaster,
      trim: tint(L.mats.plywood, 0xcfc6b0, 1),
      skirting: tint(L.mats.plywood, 0x5b4632, 1),
      door: tint(L.mats.plywood, 0xbdb49e, 1),
      sill: tint(L.mats.concrete, 0xb9b2a4, 1),
      radiator: new THREE.MeshStandardMaterial({ color: 0xd8d0be, roughness: 0.42, metalness: 0.25 }),
      plastic: new THREE.MeshStandardMaterial({ color: 0xe6e0d2, roughness: 0.55 }),
      cable: new THREE.MeshStandardMaterial({ color: 0xd4cfc4, roughness: 0.6 }),
      pipe: L.mats.pipe,
    };
    this._linings();
    this._walls();
    this._finish();
  }

  // ------------------------------------------------ Innenputz + Fussleisten an jedem Wandquader
  _linings() {
    const F = this.M.FLOOR2;
    for (const b of this.M.BOX_LIST) {
      if (b.kind !== 'wall' || !b.vis || !['brick', 'plaster', 'wallpaper'].includes(b.mat)) continue;
      const dx = b.max[0] - b.min[0], dz = b.max[2] - b.min[2], h = b.max[1] - b.min[1];
      if (Math.min(dx, dz) > 0.5 || h < 0.05) continue;
      const alongX = dx >= dz;                          // Wand laeuft entlang x, Flaechen zeigen nach +-z
      const ty = Math.min(b.max[1] - 0.05, b.min[1] + 1.0);
      for (const s of [-1, 1]) {
        const fx = alongX ? (b.min[0] + b.max[0]) / 2 : (s > 0 ? b.max[0] : b.min[0]);
        const fz = alongX ? (s > 0 ? b.max[2] : b.min[2]) : (b.min[2] + b.max[2]) / 2;
        const r = this.room(fx + (alongX ? 0 : s * 0.3), ty, fz + (alongX ? s * 0.3 : 0));
        if (!r || !LIVING.has(r[5])) continue;
        let off = 0;
        if (b.mat === 'brick') {                       // Innenseite einer Aussenwand: verputzt statt Klinker
          off = 0.015;
          const lk = ['wohnen', 'schlafen', 'kinder'].includes(r[5]) ? 'wallpaper' : 'plaster';
          if (alongX) this.box(lk, b.min[0], b.min[1], fz, b.max[0], b.max[1], fz + s * off, 2.6);
          else this.box(lk, fx, b.min[1], b.min[2], fx + s * off, b.max[1], b.max[2], 2.6);
        }
        // Fussleiste: nur wenn der Quader am Boden des Raums beginnt
        const fl = r[4];
        if (b.min[1] > fl + 0.12 || b.max[1] < fl + 0.2) continue;
        const y0 = Math.max(b.min[1], fl + 0.03), y1 = y0 + 0.085;
        const o0 = off, o1 = off + 0.016;
        if (alongX) this.box('skirting', b.min[0], y0, fz + s * o0, b.max[0], y1, fz + s * o1);
        else this.box('skirting', fx + s * o0, y0, b.min[2], fx + s * o1, y1, b.max[2]);
        void F;
      }
    }
  }

  // ------------------------------------------------ Tueren, Fenster, Heizkoerper, Schalter, Kabel
  _walls() {
    const M = this.M;
    let seed = 7;
    for (const w of M.WALL_LIST) {
      if (w.crown || !['brick', 'plaster', 'wallpaper'].includes(w.mat)) continue;
      const r = rng(seed += 13);
      // Hilfen: Wandkoordinate (entlang a..b) + Hoehe -> Welt; Normale je Seite
      const P = (along, y, side, off) => {
        const pc = w.c + side * (w.t / 2 + off);
        return w.axis === 'x' ? [M.W(along), y, M.Z(pc)] : [M.W(pc), y, M.Z(along)];
      };
      // Quader in Wandkoordinaten: along a0..a1, Hoehe y0..y1, quer (von der Wandmitte) q0..q1 (Planrichtung +)
      const WB = (key, a0, a1, y0, y1, q0, q1, tile = 0) => {
        if (w.axis === 'x') this.box(key, M.W(a0), y0, M.Z(w.c + q0), M.W(a1), y1, M.Z(w.c + q1), tile);
        else this.box(key, M.W(w.c + q0), y0, M.Z(a0), M.W(w.c + q1), y1, M.Z(a1), tile);
      };
      const sideRoom = (along, y, side) => { const p = P(along, y, side, 0.3); return this.room(p[0], p[1], p[2]); };
      const ht = w.t / 2;
      for (const [h0, h1, u, o] of w.holes) {
        const hw = h1 - h0, mid = (h0 + h1) / 2;
        const isDoor = u <= w.y0 + 0.05;
        const rA = sideRoom(mid, w.y0 + 1, 1), rB = sideRoom(mid, w.y0 + 1, -1);
        const inA = rA && LIVING.has(rA[5]), inB = rB && LIVING.has(rB[5]);
        if (!inA && !inB) continue;
        if (isDoor) {
          if (o - u > 2.7 || hw > 2.2) continue;         // Durchfahrt, Tor: keine Zarge
          // Durchgang freihalten (keine Kisten davor)
          const pA = P(mid, w.y0, 1, 0), pB = P(mid, w.y0, -1, 0);
          const ext = 1.0;
          const q = w.axis === 'x' ? [Math.min(M.W(h0), M.W(h1)), Math.min(pA[2], pB[2]) - ext, Math.max(M.W(h0), M.W(h1)), Math.max(pA[2], pB[2]) + ext]
            : [Math.min(pA[0], pB[0]) - ext, Math.min(M.Z(h0), M.Z(h1)), Math.max(pA[0], pB[0]) + ext, Math.max(M.Z(h0), M.Z(h1))];
          this.keepOut.push([...q, w.y0, w.y0 + 2.5]);
          // Zarge: zwei Pfosten + Sturz, etwas breiter als die Wand
          const fw = 0.065, fd = ht + 0.02, top = Math.min(o, w.top) + 0.0;
          WB('trim', h0 - fw, h0, u, top + fw, -fd, fd);
          WB('trim', h1, h1 + fw, u, top + fw, -fd, fd);
          WB('trim', h0 - fw, h1 + fw, top, top + fw, -fd, fd);
          // Tuerblatt: meist offen an die Wand geklappt, manchmal ausgehaengt
          if (r() < 0.72 && w.mat !== 'brick') {
            const side = inA && (!inB || r() < 0.5) ? 1 : -1;
            const leafW = hw - 0.02, leafH = Math.min(o, w.top) - u - 0.02;
            // Platz an der Wand pruefen (keine andere Oeffnung im Weg)
            const free = (s0, s1) => s0 >= w.a && s1 <= w.b && !w.holes.some(([g0, g1]) => g1 > s0 && g0 < s1 && !(g0 === h0 && g1 === h1));
            let s0 = h0 - leafW - fw, s1 = h0 - fw;
            if (!free(s0, s1)) { s0 = h1 + fw; s1 = h1 + fw + leafW; }
            if (free(s0, s1)) {
              const q0 = side * (ht + 0.025), q1 = side * (ht + 0.065);
              WB('door', s0, s1, u + 0.01, u + 0.01 + leafH, Math.min(q0, q1), Math.max(q0, q1));
              // Klinke
              const kx = s0 < h0 ? s0 + 0.08 : s1 - 0.08;
              WB('pipe', kx - 0.06, kx + 0.06, u + 1.02, u + 1.05, side > 0 ? side * (ht + 0.065) : side * (ht + 0.115), side > 0 ? side * (ht + 0.115) : side * (ht + 0.065));
            }
          }
          // Lichtschalter neben der Tuer (Raumseite)
          for (const side of [1, -1]) {
            const rr = side > 0 ? rA : rB;
            if (!rr || !LIVING.has(rr[5])) continue;
            const sx = h1 + fw + 0.12;
            if (sx + 0.08 > w.b || w.holes.some(([g0, g1]) => sx + 0.08 > g0 && sx < g1)) continue;
            const off = w.mat === 'brick' ? 0.015 : 0;
            const qa = side * (ht + off), qb = side * (ht + off + 0.012);
            WB('plastic', sx, sx + 0.08, u + 1.02, u + 1.1, Math.min(qa, qb), Math.max(qa, qb));
          }
        } else {
          // Fenster: Rahmen in der Laibung (Kastenfenster mit Kreuz), innen Fensterbank, aussen Blech
          const fw = 0.07, fq = 0.05;
          const y0 = u, y1 = Math.min(o, w.top);
          WB('trim', h0, h0 + fw, y0, y1, -fq, fq);
          WB('trim', h1 - fw, h1, y0, y1, -fq, fq);
          WB('trim', h0, h1, y0, y0 + fw, -fq, fq);
          WB('trim', h0, h1, y1 - fw, y1, -fq, fq);
          if (hw > 0.9) WB('trim', mid - 0.03, mid + 0.03, y0, y1, -fq * 0.8, fq * 0.8);
          const ty = y0 + (y1 - y0) * 0.68;
          WB('trim', h0, h1, ty - 0.03, ty + 0.03, -fq * 0.8, fq * 0.8);
          for (const side of [1, -1]) {
            const rr = side > 0 ? rA : rB;
            const off = w.mat === 'brick' ? 0.015 : 0;
            if (rr && LIVING.has(rr[5])) {
              const qa = side * (ht + off - 0.02), qb = side * (ht + off + 0.2);
              WB('sill', h0 - 0.05, h1 + 0.05, y0 - 0.035, y0, Math.min(qa, qb), Math.max(qa, qb));
              // Heizkoerper unter dem Fenster
              const fl = rr[4];
              if (WARM.has(rr[5]) && y0 - fl > 0.75) {
                const rw = Math.min(1.3, hw * 0.85), rh = Math.min(0.62, y0 - fl - 0.3), ry = fl + 0.13;
                const n = Math.max(4, Math.floor(rw / 0.065));
                const q0 = side * (ht + off + 0.045), q1 = side * (ht + off + 0.14);
                for (let i = 0; i < n; i++) {
                  const s0 = mid - rw / 2 + (i / n) * rw;
                  WB('radiator', s0 + 0.006, s0 + rw / n - 0.006, ry, ry + rh, Math.min(q0, q1), Math.max(q0, q1));
                }
                WB('radiator', mid - rw / 2, mid + rw / 2, ry + 0.03, ry + 0.07, Math.min(q0, q1), Math.max(q0, q1));
                WB('radiator', mid - rw / 2, mid + rw / 2, ry + rh - 0.07, ry + rh - 0.03, Math.min(q0, q1), Math.max(q0, q1));
                // Zuleitung zum Boden
                const pq0 = side * (ht + off + 0.03), pq1 = side * (ht + off + 0.06);
                WB('pipe', mid + rw / 2 + 0.04, mid + rw / 2 + 0.07, fl + 0.02, ry + rh - 0.1, Math.min(pq0, pq1), Math.max(pq0, pq1));
              }
            } else if (w.mat === 'brick') {
              const qa = side * (ht - 0.02), qb = side * (ht + 0.07);
              WB('pipe', h0 - 0.04, h1 + 0.04, y0 - 0.06, y0 - 0.03, Math.min(qa, qb), Math.max(qa, qb));
            }
          }
        }
      }
      // Steckdosen + Aufputzkabel auf langen Innenwandflaechen
      if (w.b - w.a > 2.2) {
        for (const side of [1, -1]) {
          const along = w.a + 0.5 + r() * (w.b - w.a - 1.0);
          const rr = sideRoom(along, w.y0 + 0.5, side);
          if (!rr || !LIVING.has(rr[5]) || w.holes.some(([g0, g1]) => along > g0 - 0.3 && along < g1 + 0.3)) continue;
          const off = w.mat === 'brick' ? 0.015 : 0;
          const qa = side * (ht + off), qb = side * (ht + off + 0.014);
          if (r() < 0.75) WB('plastic', along, along + 0.08, rr[4] + 0.28, rr[4] + 0.36, Math.min(qa, qb), Math.max(qa, qb));
          if ((rr[5] === 'flur' || rr[5] === 'treppe' || rr[5] === 'kiosk' || rr[5] === 'lager') && r() < 0.8) {
            // Kabel knapp unter der Decke, laeuft ueber die ganze Wand (unterbrochen an Oeffnungen)
            const cy = Math.min(w.top, rr[4] + 3.0) - 0.22;
            const cuts = [w.a, ...w.holes.filter(([, , hu, ho]) => ho > cy && hu < cy).flatMap(([g0, g1]) => [g0, g1]), w.b].sort((p, q) => p - q);
            for (let i = 0; i + 1 < cuts.length; i += 2) {
              if (cuts[i + 1] - cuts[i] < 0.3) continue;
              const ca = side * (ht + off), cb = side * (ht + off + 0.016);
              WB('cable', cuts[i], cuts[i + 1], cy, cy + 0.016, Math.min(ca, cb), Math.max(ca, cb));
            }
          }
        }
      }
    }
  }

  _finish() {
    const scene = this.L.scene;
    for (const [key, list] of this.geos) {
      const mat = this.mats[key];
      if (!mat || !list.length) continue;
      const geo = BufferGeometryUtils.mergeGeometries(list.map((g) => (g.index ? g.toNonIndexed() : g)), false);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = key !== 'cable' && key !== 'plastic';
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      mesh.name = 'detail_' + key;
      scene.add(mesh);
    }
    for (const k of ['trim', 'skirting', 'door', 'sill', 'radiator', 'plastic', 'cable']) {
      const m = this.mats[k];
      if (m) { m.envMap = this.L.hdr; m.envMapIntensity = 0.1; }
    }
  }

  // Kleinkram weit weg oder auf einem anderen Stockwerk ausblenden (spart tausende Zeichenaufrufe)
  update(dt, cam) {
    this.cullT -= dt;
    if (this.cullT > 0 || !this.roots.length) return;
    this.cullT = 0.2;
    const cx = cam.x, cy = cam.y, cz = cam.z;
    for (const r of this.roots) {
      const p = r.position, dx = p.x - cx, dz = p.z - cz, dy = p.y - cy;
      const d2 = dx * dx + dz * dz;
      r.visible = d2 < 26 * 26 && !(Math.abs(dy + 1.5) > 2.6 && d2 > 7 * 7);
    }
  }

  // ------------------------------------------------ Kleinkram in jedem Raum
  clutter(kit) {
    const M = this.M, L = this.L;
    if (!M.ROOMS) return;
    const occ = [];      // belegte Flaechen [x0, z0, x1, z1, y0, y1]
    // belegte Flaechen: alles Feste ausser dem flachen Boden selbst. Stufen, Podeste und Empore (Quader der Art 'floor', die ueber den Boden ragen)
    // zaehlen mit, sonst standen Kisten mitten in Treppen.
    for (const b of M.BOX_LIST) if (b.col && b.kind !== 'bound' && (b.kind !== 'floor' || b.max[1] > 0.12)) occ.push([b.min[0], b.min[2], b.max[0], b.max[2], b.min[1], b.max[1]]);
    for (const b of L.decorBB || []) occ.push(b);                // feste Kleinkram-Modelle aus den Kartendaten (DECOR): Sofa, Tisch, Schrank ...
    const wps = M.WAYPOINTS.map((w) => [M.W(w[0]), w[2] || 0, M.Z(w[1])]);
    // Laufwege der Bots: nicht nur die Wegpunkte, auch die Strecken dazwischen bleiben frei (sonst laufen sie durch Sofas und stehen in Regalen)
    const lanes = botLanes(M);
    const onLane = (bb, fl) => {
      const m = 0.34, x0 = bb.min.x - m, z0 = bb.min.z - m, x1 = bb.max.x + m, z1 = bb.max.z + m;
      return lanes.some((l) => Math.abs(l[4] - fl) < 1 && crosses(l, x0, z0, x1, z1));
    };
    const hitsOcc = (x0, z0, x1, z1, y0, y1, list) => list.some((o) => x1 > o[0] && x0 < o[2] && z1 > o[1] && z0 < o[3] && y1 > o[4] && y0 < o[5]);
    const v = new THREE.Vector3(), dir = new THREE.Vector3();
    // Rapier kennt neue Kollisionskoerper erst nach einem Schritt: einen winzigen Schritt rechnen, damit die Strahlen Waende finden
    const W = L.physics.world, ts = W.timestep;
    W.timestep = 1e-5; W.step(); W.timestep = ts;
    let placed = 0;
    M.ROOMS.forEach((room, ri) => {
      const [p0, q0, p1, q1, fl, type] = room;
      const items = CATALOG[type];
      if (!items) return;
      const r = rng(9001 + ri * 31);
      const area = (p1 - p0) * (q1 - q0);
      const outdoor = type === 'hof' || type === 'gasse';
      const scale = outdoor ? 1 : Math.min(2.2, Math.max(0.7, area / 30));
      const detail = L.game.settings.get('detail') ?? 2;
      const dens = detail >= 2 ? 1 : detail === 1 ? 0.65 : 0.5;
      for (const [name, size, axis, where, mn, mx, collide] of items) {
        const g = kit[name];
        if (!g) continue;
        const n = Math.round((mn + r() * (mx - mn + 0.999)) * (where === 'hang' || where === 'wall' ? 1 : scale) * dens);
        for (let k = 0; k < n; k++) {
          for (let attempt = 0; attempt < 26; attempt++) {
            const px = p0 + 0.35 + r() * (p1 - p0 - 0.7), py = q0 + 0.35 + r() * (q1 - q0 - 0.7);
            let x = M.W(px), z = M.Z(py), y = fl + (fl > 0 ? 0.02 : outdoor ? 0 : 0.03);   // Hof und Gasse: Boden liegt genau auf 0, drinnen auf 0.03
            let rotY = r() * Math.PI * 2;
            let hangY = 0;
            if (where !== 'floor') {
              // zur naechsten Wand schieben (Strahl in eine zufaellige Hauptrichtung)
              const ang = Math.floor(r() * 4) * Math.PI / 2;
              dir.set(Math.sin(ang), 0, Math.cos(ang));
              v.set(x, y + (where === 'hang' ? 1.5 : 0.35), z);
              const hit = L.physics.ray(v, dir, 4.5, { filter: G.WORLD });
              if (!hit || Math.abs(hit.normal.y) > 0.3) continue;
              const r2 = this.room(hit.point.x - dir.x * 0.2, y + 0.5, hit.point.z - dir.z * 0.2);
              if (!r2 || r2 !== room) continue;
              x = hit.point.x; z = hit.point.z;
              rotY = Math.atan2(hit.normal.x, hit.normal.z) + (where === 'edge' ? (r() - 0.5) * 0.9 : 0);
              if (where === 'hang') hangY = 1.35 + r() * 0.4;
            }
            const root = L.place(g, { pos: [x, y + hangY, z], rotY, fit: { axis, size: size * (0.85 + r() * 0.3) }, collider: 'none', shadow: size >= 0.6 });
            root.updateMatrixWorld(true);
            const bb = new THREE.Box3().setFromObject(root);
            if (where !== 'floor') {
              // an die Wandflaeche anlegen
              const nx = Math.sin(rotY), nz = Math.cos(rotY);
              const depth = Math.abs(nx) > Math.abs(nz) ? (bb.max.x - bb.min.x) : (bb.max.z - bb.min.z);
              const gap = where === 'hang' ? 0.005 : 0.03;
              root.position.x += nx * (depth / 2 + gap) - (bb.getCenter(v).x - x);
              root.position.z += nz * (depth / 2 + gap) - (bb.getCenter(v).z - z);
              if (where === 'hang') root.position.y += 0;
              root.updateMatrixWorld(true);
              bb.setFromObject(root);
            }
            const e = 0.02;
            const bad = hitsOcc(bb.min.x + e, bb.min.z + e, bb.max.x - e, bb.max.z - e, bb.min.y + 0.03, bb.max.y, occ)
              || hitsOcc(bb.min.x, bb.min.z, bb.max.x, bb.max.z, bb.min.y, bb.max.y, this.keepOut)
              || ((collide || bb.max.y - bb.min.y > 0.45) && where !== 'hang' && onLane(bb, fl))
              || (collide && wps.some((w) => Math.abs(w[1] - fl) < 1 && Math.hypot(w[0] - (bb.min.x + bb.max.x) / 2, w[2] - (bb.min.z + bb.max.z) / 2) < 0.6 + Math.max(bb.max.x - bb.min.x, bb.max.z - bb.min.z) / 2));
            if (bad) { L.scene.remove(root); continue; }
            occ.push([bb.min.x, bb.min.z, bb.max.x, bb.max.z, bb.min.y, bb.max.y]);
            if (collide) {
              const c = bb.getCenter(new THREE.Vector3()), s = bb.getSize(new THREE.Vector3()).multiplyScalar(0.5);
              const col = L.physics.addStaticBox(c, s, null, { surface: name.includes('metal') || name.includes('rack') || name.includes('shelves') || name.includes('stove') ? 'metal' : 'wood' });
              const ci = L.physics.colliderInfo.get(col.handle); if (ci) { ci.src = 'clutter'; ci.model = name; }
            }
            root.traverse((o) => { if (o.isMesh) o.matrixAutoUpdate = false; });
            this.roots.push(root);
            placed++;
            break;
          }
        }
      }
    });
    this.placed = placed;
  }
}
