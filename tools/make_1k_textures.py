"""Erzeugt fuer jede Welt-Textur eine 1K-Fassung (public/assets/textures/<id>/1k/*.jpg).
Die Grafikstufen Niedrig/Mittel laden nur diese (etwa ein Viertel der Datenmenge -> viel schnelleres Laden).
Aufruf: python -I tools/make_1k_textures.py   (nach neuen Texturen erneut ausfuehren)
"""
import os, sys
from PIL import Image
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TEX = os.path.join(ROOT, 'public', 'assets', 'textures')
before = after = 0
for tid in sorted(os.listdir(TEX)):
    d = os.path.join(TEX, tid)
    if not os.path.isdir(d):
        continue
    for f in ('diff.jpg', 'nor.jpg', 'arm.jpg'):
        src = os.path.join(d, f)
        if not os.path.exists(src):
            continue
        out = os.path.join(d, '1k', f)
        os.makedirs(os.path.dirname(out), exist_ok=True)
        im = Image.open(src)
        im = im.convert('RGB')
        if max(im.size) > 1024:
            im.thumbnail((1024, 1024), Image.LANCZOS)
        im.save(out, quality=82 if f == 'diff.jpg' else 85, optimize=True, progressive=True)
        before += os.path.getsize(src); after += os.path.getsize(out)
print(f'fertig: {before/1e6:.0f} MB -> {after/1e6:.0f} MB')
