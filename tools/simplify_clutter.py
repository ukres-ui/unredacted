"""Kleinkram-Modelle (Poly-Haven-Scans) fuer den Browser verschlanken: Dreiecke auf ein Budget reduzieren.
Budget: kleine Dinge 2500, Moebel 6000 Dreiecke. Aufruf: python -I tools/simplify_clutter.py"""
import json, os, re, struct, subprocess, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MOD = os.path.join(ROOT, 'public', 'assets', 'models')
GT = os.path.join(ROOT, 'node_modules', '.bin', 'gltf-transform.cmd')
src = open(os.path.join(ROOT, 'src', 'world', 'Details.js'), encoding='utf8').read()
items = {}
for name, size in re.findall(r"\['(ph_[A-Za-z0-9_]+)', ([0-9.]+),", src):
    items[name] = max(items.get(name, 0), float(size))
def tris(path):
    d = open(path, 'rb').read()
    ln = struct.unpack_from('<I', d, 12)[0]
    j = json.loads(d[20:20 + ln])
    t = 0
    for m in j.get('meshes', []):
        for p in m['primitives']:
            acc = j['accessors'][p['indices']] if 'indices' in p else j['accessors'][p['attributes']['POSITION']]
            t += acc['count'] // 3
    return t
# alle anderen Poly-Haven-Modelle: Moebel/Requisiten 8000, Pflanzen 20000 Dreiecke
for fn in os.listdir(MOD):
    n = fn[:-4]
    if fn.startswith('ph_') and fn.endswith('.glb') and n not in items:
        items[n] = 'plant' if any(k in n for k in ('shrub', 'tree', 'plant')) else 'prop'
def budget_of(size):
    if size == 'plant': return 20000
    if size == 'prop': return 8000
    return 6000 if size >= 0.9 else 2500
for name, size in sorted(items.items()):
    f = os.path.join(MOD, name + '.glb')
    if not os.path.exists(f):
        continue
    t = tris(f)
    budget = budget_of(size)
    if t <= budget * 1.2:
        continue
    ratio = max(0.02, budget / t)
    tmp = f + '.tmp.glb'
    r = subprocess.run([GT, 'simplify', f, tmp, '--ratio', f'{ratio:.4f}', '--error', '0.004'], capture_output=True, timeout=600)
    if os.path.exists(tmp):
        os.replace(tmp, f)
        print(name, t, '->', tris(f), flush=True)
    else:
        print('FEHLER', name, r.stderr.decode('utf-8', 'replace')[-200:], flush=True)
print('FERTIG')
