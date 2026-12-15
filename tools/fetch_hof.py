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
NPX = r'C:\Program Files\nodejs\npx.cmd'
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
}
MAPS = {'Diffuse': 'diff', 'nor_gl': 'nor', 'arm': 'arm'}
MODELS = {
    'sofa_02': 1024, 'dining_table': 1024, 'dining_chair_02': 512, 'painted_wooden_cabinet': 1024, 'wooden_bookshelf_worn': 1024,
    'metal_tool_chest': 1024, 'tool_cart': 1024, 'bench_vice_01': 512, 'portable_welding_cart': 1024, 'plastic_crate_01': 512,
    'wooden_picnic_table': 1024, 'fire_hydrant': 512, 'street_lamp_02': 1024, 'utility_box_01': 512, 'potted_plant_02': 512,
    'barrel_stove': 1024, 'industrial_wall_lamp': 512, 'hanging_industrial_lamp': 512, 'ladder_sectioned_01': 512,
    'plastic_monobloc_chair_01': 512, 'small_wooden_table_01': 512, 'vintage_cabinet_01': 1024,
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

for mid, tex in MODELS.items():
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
    r = subprocess.run([NPX, 'gltf-transform', 'optimize', main, out, '--texture-compress', 'webp', '--texture-size', str(tex),
                        '--compress', 'false', '--simplify', 'false'], capture_output=True, timeout=900)
    print(mid, 'ok' if os.path.exists(out) else 'FEHLER ' + r.stderr.decode('utf-8', 'replace')[-300:], os.path.getsize(out) if os.path.exists(out) else 0)
print('FERTIG')
