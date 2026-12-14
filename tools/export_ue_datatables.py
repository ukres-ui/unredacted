"""Exportiert src/data/weapons.json und movement.json als CSV fuer Unreal-DataTables (Werte in cm).
Aufruf: python tools/export_ue_datatables.py  -> docs/ue_datatables/*.csv
"""
import csv, json, os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'docs', 'ue_datatables')
os.makedirs(OUT, exist_ok=True)
CM = {'range', 'adsDistance', 'kickBack', 'radius', 'length', 'lethalRadius', 'damageRadius', 'throwSpeed', 'tossSpeed', 'muzzleVelocity'}

w = json.load(open(os.path.join(ROOT, 'src', 'data', 'weapons.json'), encoding='utf-8'))
rows = {k: v for k, v in w.items() if not k.startswith('_')}
keys = sorted({k for v in rows.values() for k, x in v.items() if not isinstance(x, (dict, list))})
with open(os.path.join(OUT, 'DT_Weapons.csv'), 'w', newline='', encoding='utf-8') as f:
    wr = csv.writer(f)
    wr.writerow(['Name'] + keys)
    for name, v in rows.items():
        wr.writerow([name] + [(round(v.get(k) * 100, 4) if k in CM and isinstance(v.get(k), (int, float)) else v.get(k, '')) for k in keys])

m = json.load(open(os.path.join(ROOT, 'src', 'data', 'movement.json'), encoding='utf-8'))
with open(os.path.join(OUT, 'DT_Movement.csv'), 'w', newline='', encoding='utf-8') as f:
    wr = csv.writer(f)
    wr.writerow(['Name', 'Value', 'UnitInUE'])
    for k, v in m.items():
        if k.startswith('_'):
            continue
        is_len = any(s in k.lower() for s in ['height', 'radius', 'speed', 'accel', 'decel', 'gravity', 'offset', 'boost', 'friction', 'length'])
        wr.writerow([k, round(v * 100, 4) if is_len else v, 'cm' if is_len else ''])
print('CSV geschrieben nach', OUT)
