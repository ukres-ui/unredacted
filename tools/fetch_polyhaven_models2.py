"""Zweite Runde Poly-Haven-Modelle (CC0) fuer UNREDACTED: Flutlicht, Hallenlampen, Holzkisten, Kleinkram.
Laedt die glTF-Dateien (2K) per curl und baut daraus GLB mit WebP-Texturen (max. 1024 bzw. 2048 px).
Aufruf: python -I tools/fetch_polyhaven_models2.py
"""
import json, os, subprocess, sys
sys.stdout.reconfigure(encoding='utf-8', errors='replace')
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'SourceArt', '_Downloads', 'PolyHaven')
OUT = os.path.join(ROOT, 'public', 'assets', 'models')
NPX = r'C:\Program Files\nodejs\npx.cmd'
# id -> maximale Texturgroesse
MODELS = {
    'flood_lights': 1024, 'portable_generator': 1024, 'hanging_industrial_lamp': 1024, 'mounted_fluorescent_lights': 512,
    'old_military_crate': 1024, 'wooden_military_crate': 1024, 'metal_jerrycan': 1024, 'cement_bag': 1024,
    'plastic_crate_01': 1024, 'power_box_01': 1024, 'security_camera_01': 512, 'modular_chainlink_fence': 1024,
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
    g = files['gltf'].get('2k') or files['gltf'].get('1k')
    g = g['gltf']
    d = os.path.join(SRC, mid)
    main = os.path.join(d, os.path.basename(g['url']))
    curl(g['url'], main)
    for rel, info in g.get('include', {}).items():
        curl(info['url'], os.path.join(d, rel))
    r = subprocess.run([NPX, 'gltf-transform', 'optimize', main, out, '--texture-compress', 'webp', '--texture-size', str(tex),
                        '--compress', 'false', '--simplify', 'false'], capture_output=True, timeout=600)
    print(mid, 'ok' if os.path.exists(out) else 'FEHLER ' + r.stderr.decode('utf-8', 'replace')[-300:], os.path.getsize(out) if os.path.exists(out) else 0)
