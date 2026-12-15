"""Poly-Haven-Assets (alles CC0) fuer die Karte "Der Hinterhof": Texturen + Modelle.
Texturen landen in public/assets/textures/<id>/ (diff, nor, arm als JPG),
Modelle werden zu GLB mit WebP-Texturen (gltf-transform) in public/assets/models/ph_<id>.glb.
Aufruf: python -I tools/fetch_ruine.py
"""
import json, os, subprocess, sys
sys.stdout.reconfigure(encoding='utf-8', errors='replace')
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TEX = os.path.join(ROOT, 'public', 'assets', 'textures')
SRC = os.path.join(ROOT, 'SourceArt', '_Downloads', 'PolyHaven')
OUT = os.path.join(ROOT, 'public', 'assets', 'models')
NPX = os.path.join(ROOT, 'node_modules', '.bin', 'gltf-transform.cmd')
UA = 'unredacted-prototype-asset-fetch'

TEXTURES = {
    'red_brick_03': '2k',             # Fassade Altbau (Klinker)
    'damaged_plaster': '2k',          # Innenwaende Treppenhaus/Flur (frueher worn_cracked_plaster: sah aus wie Pflaster)
    'decrepit_wallpaper': '2k',       # Wohnungen: alte Tapete
    'wood_floor_worn': '2k',          # Dielen in den Wohnungen
    'old_linoleum_flooring_01': '1k', # Flur, Kueche
    'worn_tile_floor': '1k',          # Bad, Waschkueche
    'cobblestone_02': '2k',           # Hof: Kopfsteinpflaster
    'worn_asphalt': '2k',             # Strasse
    'pavement_03': '1k',              # Gehweg
    'garage_floor': '1k',             # Werkstatt
    'plastered_wall_03': '2k',        # Zimmerdecken, Treppenhaus/Flur, Innenputz
}
MAPS = {'Diffuse': 'diff', 'nor_gl': 'nor', 'arm': 'arm'}
MODELS = {
    'sofa_02': 1024, 'dining_table': 1024, 'dining_chair_02': 512, 'painted_wooden_cabinet': 1024, 'wooden_bookshelf_worn': 1024,
    'metal_tool_chest': 1024, 'tool_cart': 1024, 'bench_vice_01': 512, 'portable_welding_cart': 1024, 'plastic_crate_01': 512,
    'wooden_picnic_table': 1024, 'fire_hydrant': 512, 'street_lamp_02': 1024, 'utility_box_01': 512, 'potted_plant_02': 512,
    'barrel_stove': 1024, 'industrial_wall_lamp': 512, 'hanging_industrial_lamp': 512, 'ladder_sectioned_01': 512,
    'plastic_monobloc_chair_01': 512, 'small_wooden_table_01': 512, 'vintage_cabinet_01': 1024,
    # Einrichtung + Kleinkram (Realismus-Paket 2): Wohnungen, Kueche, Kiosk, Flur, Werkstatt, Lager
    'ArmChair_01': 1024, 'ClassicNightstand_01': 512, 'CoffeeTable_01': 512, 'Television_01': 512, 'sofa_03': 1024,
    'painted_wooden_nightstand': 512, 'vintage_wooden_drawer_01': 512, 'painted_wooden_shelves': 1024, 'side_table_01': 512,
    'hanging_picture_frame_01': 512, 'hanging_picture_frame_02': 512, 'hanging_picture_frame_03': 512, 'wall_clock': 256,
    'throw_pillows_01': 512, 'vintage_suitcase': 512, 'book_encyclopedia_set_01': 512, 'decorative_book_set_01': 512,
    'desk_lamp_arm_01': 256, 'boombox': 512, 'electric_stove': 1024, 'vintage_microwave': 512, 'vintage_electric_kettle': 256,
    'pot_enamel_01': 256, 'jug_01': 256, 'wine_bottles_01': 512, 'plastic_bottle_gallon': 256, 'bleach_bottle': 256,
    'multi_cleaner_bottle': 256, 'russian_food_cans_01': 256, 'can_rusted': 256, 'dustpan': 256, 'plastic_broom': 256,
    'wooden_broom': 256, 'plunger': 256, 'cigarette_pack': 256, 'CashRegister_01': 512, 'office_notepads': 256,
    'binder_notebook': 256, 'pull_chain_light_socket': 256, 'fire_alarm': 256, 'korean_fire_extinguisher_01': 256,
    'rubber_boots': 512, 'metal_toolbox': 512, 'propane_tank': 512, 'hand_truck': 512, 'worn_metal_rack': 1024,
    'steel_frame_shelves_02': 1024, 'plastic_crate_02': 512, 'plastic_crate_03': 512, 'wooden_crate_02': 512, 'compost_bags': 512,
    'oil_tin': 256, 'small_oil_can_01': 256, 'sledgehammer_01': 256, 'crowbar_01': 256, 'old_gas_mask': 256, 'medical_box': 256,
    'industrial_pastic_container': 512, 'multi_cleaner_5_litre': 256, 'plastic_container': 512, 'wicker_basket_01': 512,
    'cardboard_box_01': 512, 'trashbag': 512, 'industrial_wall_sconce': 256, 'modern_ceiling_lamp_01': 256, 'wooden_stool_01': 512,
}


def curl(url, path=None):
    args = ['curl', '-s', '-L', '-A', UA, url]
    if path:
        os.makedirs(os.path.dirname(path), exist_ok=True)
        args += ['-o', path]
    r = subprocess.run(args, capture_output=True, timeout=600)
    return r.stdout


for tid, res in TEXTURES.items():
    try:
        files = json.loads(curl(f'https://api.polyhaven.com/files/{tid}'))
    except Exception as e:
        print('FEHLT', tid, e)
        continue
    for key, short in MAPS.items():
        path = os.path.join(TEX, tid, f'{short}.jpg')
        if os.path.exists(path) and os.path.getsize(path) > 1000:
            continue
        try:
            curl(files[key][res]['jpg']['url'], path)
        except KeyError:
            print('Karte fehlt', tid, key)
    print('Textur', tid, 'ok')

ITEMS = list(MODELS.items())
if os.environ.get('FETCH_REVERSE'): ITEMS.reverse()
if os.environ.get('FETCH_SHARD'):
    k, n = map(int, os.environ['FETCH_SHARD'].split('/'))
    ITEMS = [it for i, it in enumerate(ITEMS) if i % n == k]
for mid, tex in ITEMS:
    out = os.path.join(OUT, f'ph_{mid}.glb')
    if os.path.exists(out):
        print('vorhanden', mid)
        continue
    try:
        files = json.loads(curl(f'https://api.polyhaven.com/files/{mid}'))
        g = (files['gltf'].get('1k') or files['gltf'].get('2k'))['gltf']
    except Exception as e:
        print('FEHLT', mid, e)
        continue
    d = os.path.join(SRC, mid)
    main = os.path.join(d, os.path.basename(g['url']))
    curl(g['url'], main)
    for rel, info in g.get('include', {}).items():
        curl(info['url'], os.path.join(d, rel))
    r = subprocess.run([NPX, 'optimize', main, out, '--texture-compress', 'webp', '--texture-size', str(tex),
                        '--compress', 'false', '--simplify', 'false'], capture_output=True, timeout=900)
    print(mid, 'ok' if os.path.exists(out) else 'FEHLER ' + r.stderr.decode('utf-8', 'replace')[-300:], os.path.getsize(out) if os.path.exists(out) else 0)
print('FERTIG')
