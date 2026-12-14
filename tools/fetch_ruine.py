"""Poly-Haven-Assets (alles CC0) fuer die Karte "Die Ruine": Texturen + Modelle.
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
    'rough_plaster_broken': '2k',     # Aussenwaende: Putz mit Ziegeln darunter
    'peeling_painted_wall': '2k',     # Innenwaende: abblaetternde Farbe
    'damaged_concrete_floor': '2k',   # Boden innen
    'dirty_tiles': '1k',              # Waschraum
    'sparse_grass': '2k',             # verwilderter Garten
    'rubble': '1k',                   # Schutt
    'gravel_floor_02': '1k',          # Wege, Ladehof
    'old_wood_floor': '1k',           # Obergeschoss
}
MAPS = {'Diffuse': 'diff', 'nor_gl': 'nor', 'arm': 'arm'}
MODELS = {
    'shrub_01': 1024, 'shrub_02': 1024, 'shrub_04': 1024, 'tree_small_02': 1024, 'dead_tree_trunk': 1024,
    'old_bed_frame': 1024, 'metal_office_desk': 1024, 'covered_car': 1024, 'trashbag': 512, 'drawer_cabinet': 1024,
    'spray_paint_bottles': 512, 'caged_hanging_light': 512, 'rollershutter_door': 1024,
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
