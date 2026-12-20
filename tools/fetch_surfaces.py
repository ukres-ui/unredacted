"""Poly-Haven-Oberflaechen (CC0) fuer Boden/Wand der Karten: laedt 2K diff/nor_gl/arm, kodiert sie als JPG neu
(Qualitaet so gewaehlt, dass jede Karte ca. 1 MB bleibt) und legt sie in public/assets/textures/<id>/ ab.
Bestehende Ordner/Dateien werden NIE ueberschrieben. Aufruf: python -I tools/fetch_surfaces.py
"""
import json, os, subprocess, sys, io
from PIL import Image, ImageStat
sys.stdout.reconfigure(encoding='utf-8', errors='replace')
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TEX = os.path.join(ROOT, 'public', 'assets', 'textures')
UA = 'unredacted-prototype-asset-fetch'
RES = '2k'
IDS = ['brick_4', 'grey_plaster_02', 'plaster_grey_04', 'concrete_wall_007', 'concrete_floor_02', 'bicolour_gravel',
       'asphalt_01', 'cobblestone_floor_08', 'concrete_pavement', 'weathered_brown_planks', 'dark_wooden_planks',
       'large_floor_tiles_02', 'interior_tiles', 'linoleum_brown', 'worn_corrugated_iron', 'concrete_debris']
MAPS = {'Diffuse': 'diff', 'nor_gl': 'nor', 'arm': 'arm'}
MAXKB = 1100  # pro Karte


def curl(url):
    return subprocess.run(['curl', '-s', '-L', '-A', UA, url], capture_output=True, timeout=600).stdout


def encode(im, short):
    for q in (86, 82, 78, 74, 70, 64):
        b = io.BytesIO()
        im.save(b, 'JPEG', quality=q, optimize=True, progressive=True, subsampling=0 if short == 'nor' else 2)
        if len(b.getvalue()) <= MAXKB * 1024:
            break
    return b.getvalue()


for tid in IDS:
    d = os.path.join(TEX, tid)
    if os.path.exists(os.path.join(d, 'diff.jpg')):
        print('vorhanden', tid)
        continue
    files = json.loads(curl(f'https://api.polyhaven.com/files/{tid}'))
    os.makedirs(d, exist_ok=True)
    for key, short in MAPS.items():
        raw = curl(files[key][RES]['jpg']['url'])
        im = Image.open(io.BytesIO(raw)).convert('RGB')
        if max(im.size) > 2048:
            im = im.resize((2048, 2048), Image.LANCZOS)
        data = encode(im, short)
        open(os.path.join(d, short + '.jpg'), 'wb').write(data)
        if short == 'diff':
            m = ImageStat.Stat(im).mean
            lin = [((v / 255) ** 2.2) for v in m]
            print(tid, 'Albedo linear mittel %.3f' % (0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2]), end=' ')
        print(short, len(data) // 1024, 'KB', end=' ')
    print()
print('FERTIG')
