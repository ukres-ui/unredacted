"""Fotorealismus-Paket (alles CC0):
1) Poly-Haven-Texturen, die bisher nur in 1K lagen, in 2K neu holen.
2) ambientCG-Decals: Wasser-/Rostlaeufe (Leaking), Schachtdeckel, Asphaltschaden, Reifenspuren.
   Werden zu WebP mit Alpha (Farbe+Deckkraft) und WebP-Normalen in public/assets/decals/<id>/.
Aufruf: python -I tools/fetch_hq.py
"""
import json, os, subprocess, sys, zipfile, io
sys.stdout.reconfigure(encoding='utf-8', errors='replace')
from PIL import Image
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TEX = os.path.join(ROOT, 'public', 'assets', 'textures')
DEC = os.path.join(ROOT, 'public', 'assets', 'decals')
DL = os.path.join(ROOT, 'SourceArt', '_Downloads', 'ambientCG')
UA = 'unredacted-prototype-asset-fetch'
MAPS = {'Diffuse': 'diff', 'nor_gl': 'nor', 'arm': 'arm'}
UPGRADE = ['garage_floor', 'old_linoleum_flooring_01', 'worn_tile_floor', 'pavement_03', 'old_wood_floor', 'dirty_tiles',
           'rubble', 'gravel_floor_02', 'plywood', 'corrugated_iron', 'rusty_metal_02']
DECALS = ['Leaking013A', 'Leaking015A', 'Leaking017A', 'Leaking019A', 'Leaking012B', 'Leaking016C',
          'ManholeCover010', 'ManholeCover011', 'AsphaltDamage001', 'TireTracks001']


def curl(url, path=None):
    args = ['curl', '-s', '-L', '-A', UA, url]
    if path:
        os.makedirs(os.path.dirname(path), exist_ok=True)
        args += ['-o', path]
    r = subprocess.run(args, capture_output=True, timeout=900)
    return r.stdout


for tid in UPGRADE:
    try:
        files = json.loads(curl(f'https://api.polyhaven.com/files/{tid}'))
    except Exception as e:
        print('FEHLT', tid, e); continue
    for key, short in MAPS.items():
        path = os.path.join(TEX, tid, f'{short}.jpg')
        try:
            if Image.open(path).size[0] >= 2048: continue
        except Exception:
            pass
        tmp = path + '.neu'
        try:
            curl(files[key]['2k']['jpg']['url'], tmp)
            Image.open(tmp).verify()
            os.replace(tmp, path)
        except Exception as e:
            print('Karte fehlt', tid, key, e)
            if os.path.exists(tmp): os.remove(tmp)
    print('2K', tid, 'ok')

for did in DECALS:
    out = os.path.join(DEC, did)
    if os.path.exists(os.path.join(out, 'col.webp')):
        print('vorhanden', did); continue
    zp = os.path.join(DL, f'{did}_2K-JPG.zip')
    if not os.path.exists(zp) or os.path.getsize(zp) < 10000:
        curl(f'https://ambientcg.com/get?file={did}_2K-JPG.zip', zp)
    try:
        z = zipfile.ZipFile(zp)
    except Exception as e:
        print('ZIP kaputt', did, e); continue
    names = z.namelist()
    def pick(tag):
        for n in names:
            if n.endswith('.jpg') and f'_{tag}' in n: return Image.open(io.BytesIO(z.read(n)))
        return None
    col, op, nor = pick('Color'), pick('Opacity'), pick('NormalGL')
    if col is None:
        print('keine Farbe', did, names); continue
    os.makedirs(out, exist_ok=True)
    col = col.convert('RGB')
    rgba = col.copy()
    rgba.putalpha(op.convert('L').resize(col.size) if op is not None else Image.new('L', col.size, 255))
    rgba.thumbnail((1024, 1024))
    rgba.save(os.path.join(out, 'col.webp'), quality=88, method=6)
    if nor is not None:
        nor = nor.convert('RGB'); nor.thumbnail((1024, 1024))
        nor.save(os.path.join(out, 'nor.webp'), quality=90, method=6)
    w, h = rgba.size
    json.dump({'w': w, 'h': h, 'id': did}, open(os.path.join(out, 'info.json'), 'w'))
    print('Decal', did, 'ok', w, h)
# Wasserlaeufe: Streifen stecken in der Rauheitskarte -> daraus Deckkraft, Farbe = Schmutzwasser
import numpy as np
from PIL import ImageOps
for d in [x for x in DECALS if x.startswith('Leaking')]:
    z = zipfile.ZipFile(os.path.join(DL, f'{d}_2K-JPG.zip'))
    get = lambda tag: Image.open(io.BytesIO(z.read([x for x in z.namelist() if x.endswith(f'_{tag}.jpg')][0])))
    r = ImageOps.autocontrast(get('Roughness').convert('L'), cutoff=1).resize((1024, 1024), Image.LANCZOS)
    a = np.clip((1.0 - np.asarray(r, dtype=np.float32) / 255.0 - 0.12) / 0.88, 0, 1) ** 1.15
    y = np.linspace(0, 1, 1024)[:, None]; x = np.linspace(0, 1, 1024)[None, :]
    fade = np.clip(y / 0.04, 0, 1) * np.clip((1 - y) / 0.45, 0, 1) ** 1.3
    side = np.clip(x / 0.12, 0, 1) * np.clip((1 - x) / 0.12, 0, 1)
    alpha = (a * fade * side * (0.55 if d == 'Leaking013A' else 0.9) * 255).astype(np.uint8)
    col = np.asarray(get('Color').convert('RGB').resize((1024, 1024)), dtype=np.float32) / 255.0
    rgb = np.clip(np.array([0.16, 0.135, 0.11], dtype=np.float32) * (0.75 + 0.5 * col), 0, 1)
    Image.fromarray(np.dstack([(rgb * 255).astype(np.uint8), alpha]), 'RGBA').save(os.path.join(DEC, d, 'col.webp'), quality=88, method=6)
print('FERTIG')
