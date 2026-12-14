"""Laedt Texturen, HDRI und Requisiten von Poly Haven (alles CC0) nach public/assets.
Aufruf: python -I tools/fetch_polyhaven.py
"""
import json, os, sys, urllib.request
from concurrent.futures import ThreadPoolExecutor

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TEX = os.path.join(ROOT, 'public', 'assets', 'textures')
HDR = os.path.join(ROOT, 'public', 'assets', 'hdri')
MOD = os.path.join(ROOT, 'SourceArt', '_Downloads', 'PolyHaven')
UA = {'User-Agent': 'unredacted-prototype-asset-fetch'}

# id -> Aufloesung ; Boden in 4K, der Rest in 2K
TEXTURES = {
    'concrete_floor_worn_001': '4k',   # Hauptboden innen
    'concrete_floor_02': '2k',         # Hof draussen
    'concrete_wall_003': '2k',         # Waende
    'plywood': '2k',                   # Parcours-Waende
    'corrugated_iron': '2k',           # Hallenwand
    'rusty_metal_02': '2k',            # Metallteile
    'metal_plate': '2k',               # Rampen, Bleche
    'asphalt_02': '2k',                # Strasse
}
MAPS = {'Diffuse': ('diff', 'jpg'), 'nor_gl': ('nor', 'jpg'), 'Rough': ('rough', 'jpg'), 'AO': ('ao', 'jpg'), 'Displacement': ('disp', 'jpg'), 'arm': ('arm', 'jpg')}
HDRIS = {'kloppenheim_07': '4k'}
MODELS = ['Barrel_01', 'barrel_03', 'wooden_crate_01', 'cardboard_box_01', 'street_lamp_01', 'lightbulb_01',
          'metal_trash_can', 'old_tyre', 'utility_box_02', 'WetFloorSign_01', 'steel_frame_shelves_01', 'exterior_aircon_unit']


def get(url):
    return urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60).read()


def dl(url, path):
    if os.path.exists(path) and os.path.getsize(path) > 0:
        return
    os.makedirs(os.path.dirname(path), exist_ok=True)
    data = get(url)
    with open(path, 'wb') as f:
        f.write(data)


jobs = []
for tid, res in TEXTURES.items():
    try:
        files = json.loads(get(f'https://api.polyhaven.com/files/{tid}'))
    except Exception as e:
        print('FEHLT', tid, e)
        continue
    for key, (short, fmt) in MAPS.items():
        if key in files and res in files[key] and fmt in files[key][res]:
            jobs.append((files[key][res][fmt]['url'], os.path.join(TEX, tid, f'{short}.{fmt}')))
for hid, res in HDRIS.items():
    files = json.loads(get(f'https://api.polyhaven.com/files/{hid}'))
    jobs.append((files['hdri'][res]['hdr']['url'], os.path.join(HDR, f'{hid}_{res}.hdr')))
    jobs.append((files['hdri']['1k']['hdr']['url'], os.path.join(HDR, f'{hid}_1k.hdr')))
for mid in MODELS:
    try:
        files = json.loads(get(f'https://api.polyhaven.com/files/{mid}'))
        g = files['gltf']['2k']['gltf']
    except Exception as e:
        print('FEHLT', mid, e)
        continue
    jobs.append((g['url'], os.path.join(MOD, mid, os.path.basename(g['url']))))
    for rel, inc in g.get('include', {}).items():
        jobs.append((inc['url'], os.path.join(MOD, mid, rel)))

with ThreadPoolExecutor(8) as ex:
    list(ex.map(lambda j: dl(*j), jobs))
print('OK', len(jobs), 'Dateien')
