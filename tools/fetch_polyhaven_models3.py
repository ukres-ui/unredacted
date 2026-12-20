"""Dritte Runde Poly-Haven-Modelle (CC0) fuer UNREDACTED: Moebel, Gartenkram, Werkstatt-Kram, Kleinzeug.
Laedt die glTF-Dateien (2K) per curl und baut daraus GLB mit WebP-Texturen (max. 1024 bzw. 2048 px).
Aufruf: python -I tools/fetch_polyhaven_models3.py
"""
import json, os, subprocess, sys
sys.stdout.reconfigure(encoding='utf-8', errors='replace')
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'SourceArt', '_Downloads', 'PolyHaven')
OUT = os.path.join(ROOT, 'public', 'assets', 'models')
NPX = r'C:\Program Files\nodejs\npx.cmd'
# id -> maximale Texturgroesse
MODELS = {
    'WoodenTable_01': 1024, 'painted_wooden_table': 1024, 'painted_wooden_chair_01': 1024, 'painted_wooden_chair_02': 1024,
    'painted_wooden_stool': 1024, 'painted_wooden_bench': 1024, 'painted_wooden_sofa': 1024, 'painted_wooden_cabinet_02': 1024,
    'SchoolChair_01': 1024, 'SchoolDesk_01': 1024, 'GreenChair_01': 1024, 'vintage_day_bed': 1024, 'wooden_display_shelves_01': 1024,
    'steel_frame_shelves_03': 1024, 'round_wooden_table_02': 1024, 'side_table_tall_01': 1024, 'modern_coffee_table_01': 1024,
    'vintage_grandfather_clock_01': 1024, 'television_02': 1024, 'cassette_player': 512, 'alarm_clock_01': 512,
    'standing_picture_frame_01': 512, 'wooden_bucket_02': 1024, 'wooden_ladder': 1024, 'rusted_wheel_rim_01': 1024,
    'planter_box_01': 1024, 'planter_pot_clay': 1024, 'wine_barrel_01': 1024, 'Barrel_02': 1024, 'plastic_jerrycan': 1024,
    'small_lpg_tank': 1024, 'watering_can_metal_01': 1024, 'rusted_spade_01': 512, 'tire_pump': 512, 'security_light': 512,
    'vintage_crutches_01': 512, 'metal_stool_02': 1024, 'garden_hose_wall_mounted_01': 1024, 'potted_plant_04': 1024,
}


def curl(url, path=None):
    args = ['curl', '-s', '-L', '-A', 'unredacted-prototype-asset-fetch', url]
    if path:
        os.makedirs(os.path.dirname(path), exist_ok=True)
        args += ['-o', path]
    r = subprocess.run(args, capture_output=True, timeout=300)
    return r.stdout


for mid, tex in MODELS.items():
    out = os.path.join(OUT, f'ph_{mid}.glb')
    if os.path.exists(out):
        print('vorhanden', mid)
        continue
    files = json.loads(curl(f'https://api.polyhaven.com/files/{mid}'))
    g = (files['gltf'].get('1k') if tex <= 1024 else files['gltf'].get('2k')) or files['gltf'].get('2k') or files['gltf'].get('1k')
    g = g['gltf']
    d = os.path.join(SRC, mid)
    main = os.path.join(d, os.path.basename(g['url']))
    curl(g['url'], main)
    for rel, info in g.get('include', {}).items():
        curl(info['url'], os.path.join(d, rel))
    r = subprocess.run([NPX, 'gltf-transform', 'optimize', main, out, '--texture-compress', 'webp', '--texture-size', str(tex),
                        '--compress', 'false', '--simplify', 'false'], capture_output=True, timeout=600)
    print(mid, 'ok' if os.path.exists(out) else 'FEHLER ' + r.stderr.decode('utf-8', 'replace')[-300:], os.path.getsize(out) if os.path.exists(out) else 0)
