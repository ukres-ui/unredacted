"""Holt die Freesound-Sounds (CC0, HQ-Vorschau) und schneidet sie spielfertig zu.

- 'split': Datei mit mehreren Ereignissen (z. B. 3 Schuesse) wird an den Einsaetzen zerschnitten
- 'trim' : Stille vorn/hinten weg, Spitzenpegel angleichen
- 'loop' : Ausschnitt fuer Schleifen (Ambiente), weiche Blende
Ausgabe: public/assets/audio/<name>_<n>.ogg + public/assets/audio/manifest.json
Aufruf: python -I tools/build_audio.py
"""
import os, sys, json, subprocess
import numpy as np

sys.stdout.reconfigure(encoding='utf-8', errors='replace')
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'SourceArt', '_Downloads', 'Freesound')
OUT = os.path.join(ROOT, 'public', 'assets', 'audio')
FF = r'C:\Users\PhilippM\MoneyPrinterTurbo\.venv\Lib\site-packages\imageio_ffmpeg\binaries\ffmpeg-win-x86_64-v7.1.exe'
SR = 48000

# name: (freesound-id, user, modus, extras)
SOUNDS = [
    # --- Glock 17 ---
    ('g17_shot', 855652, 'split', dict(max=3, minlen=0.6)),
    ('g17_shot', 427592, 'trim', {}),
    ('g17_shot', 402789, 'trim', {}),
    ('g17_magout', 719243, 'trim', {}),
    ('g17_reload', 854460, 'split', dict(max=6, minlen=0.15)),
    ('g17_slide', 854459, 'split', dict(max=4, minlen=0.3)),
    ('g17_slide_release', 233320, 'trim', {}),
    ('g17_reload_full', 854499, 'trim', {}),
    # --- AK-74M ---
    ('ak_shot', 855841, 'trim', {}),
    ('ak_shot', 855842, 'trim', {}),
    ('ak_shot', 855843, 'split', dict(max=2, minlen=0.5)),
    ('ak_shot', 812211, 'trim', {}),
    ('ak_reload', 674742, 'trim', {}),
    ('ak_charge', 675008, 'split', dict(max=3, minlen=0.6)),
    # --- allgemein Waffe ---
    ('dryfire', 725402, 'trim', {}),
    ('casing', 210102, 'split', dict(max=10, minlen=0.12)),
    ('flyby', 855248, 'trim', {}),
    ('ricochet', 392975, 'trim', {}),
    ('ricochet', 523403, 'trim', {}),
    ('impact_concrete', 321477, 'trim', {}),
    ('impact_concrete', 789388, 'trim', {}),
    ('impact_flesh', 138481, 'trim', {}),
    ('impact_flesh', 423301, 'split', dict(max=4, minlen=0.1)),
    # --- Messer ---
    ('knife_swing', 389690, 'trim', {}),
    ('knife_swing', 475136, 'trim', {}),
    ('knife_swing', 471097, 'split', dict(max=3, minlen=0.2)),
    ('knife_stab', 385966, 'trim', {}),
    ('knife_stab', 635049, 'split', dict(max=8, minlen=0.15)),
    ('knife_draw', 466216, 'trim', {}),
    ('knife_metal', 259547, 'trim', {}),
    # --- Granate ---
    ('grenade_handle', 876008, 'split', dict(max=6, minlen=0.1)),
    ('grenade_bounce', 104373, 'split', dict(max=6, minlen=0.12)),
    ('grenade_bounce', 489767, 'trim', {}),
    ('explosion', 609587, 'trim', {}),
    ('explosion', 516914, 'trim', {}),
    ('debris', 550342, 'split', dict(max=4, minlen=1.0)),
    ('debris', 569745, 'trim', {}),
    ('tinnitus', 450620, 'trim', {}),
    # --- Taschenlampe ---
    ('flashlight', 187335, 'trim', {}),
    ('flashlight', 502506, 'trim', {}),
    # --- Spieler ---
    ('step_concrete', 459964, 'split', dict(max=14, minlen=0.15)),
    ('step_concrete', 465299, 'split', dict(max=14, minlen=0.15)),
    ('cloth', 128233, 'split', dict(max=5, minlen=0.3)),
    ('gear_loop', 788342, 'loop', dict(start=4, len=12)),
    ('breath_loop', 456037, 'loop', dict(start=5, len=14)),
    ('breath', 163383, 'trim', {}),
    ('land', 646663, 'trim', {}),
    ('land', 819656, 'trim', {}),
    ('land_gear', 556319, 'trim', {}),
    ('slide', 504383, 'trim', {}),
    ('slide', 630008, 'trim', {}),
    ('pain', 547209, 'trim', {}),
    ('pain', 464486, 'trim', {}),
    # --- Gegner ---
    ('enemy_hit', 211536, 'split', dict(max=6, minlen=0.2)),
    ('enemy_death', 577033, 'trim', {}),
    ('bodyfall', 417994, 'trim', {}),
    ('bodyfall', 181177, 'split', dict(max=2, minlen=0.5)),
    # --- Ambiente ---
    ('amb_city', 427841, 'loop', dict(start=10, len=60)),
    ('amb_wind', 423314, 'loop', dict(start=20, len=60)),
    ('amb_hum', 383657, 'loop', dict(start=2, len=15)),
    # --- Holz / Durchschuss ---
    ('impact_wood', 381617, 'trim', {}),
    ('impact_wood', 547414, 'trim', {}),
    ('impact_wood', 319226, 'trim', {}),
    ('impact_wood', 494476, 'trim', {}),
    ('wood_crack', 567053, 'trim', {}),
    ('wood_crack', 630400, 'trim', {}),
    # --- Medizin ---
    ('med_bandage', 800275, 'trim', {}),
    ('med_rip', 591195, 'trim', {}),
    ('med_velcro', 536231, 'trim', {}),
    ('med_pills', 760714, 'trim', {}),
    ('med_pills_grab', 536418, 'trim', {}),
    ('med_cap', 573120, 'trim', {}),
    ('med_gulp', 531755, 'trim', {}),
    ('med_syringe', 740045, 'trim', {}),
    ('med_zip', 611288, 'trim', {}),
    ('heartbeat', 784658, 'trim', {}),
    # --- Bodycam ---
    ('cam_beep', 740670, 'trim', {}),
]


def search_preview(fid):
    """HQ-Vorschau-URL ueber die Sound-Seite herausfinden."""
    html = subprocess.run(['curl', '-s', '-L', '-A', 'Mozilla/5.0', f'https://freesound.org/s/{fid}/'], capture_output=True, timeout=60).stdout.decode('utf-8', 'replace')
    import re
    m = re.search(r'https://cdn\.freesound\.org/previews/\d+/' + str(fid) + r'_\d+-lq\.mp3', html)
    user = re.search(r'/people/([^/"]+)/sounds/' + str(fid), html)
    title = re.search(r'<title>(.*?)</title>', html, re.S)
    if not m:
        return None, None, None
    return m.group(0).replace('-lq.mp3', '-hq.mp3'), user.group(1) if user else '?', (title.group(1).strip() if title else '')


def decode(path):
    raw = subprocess.run([FF, '-v', 'error', '-i', path, '-ac', '1', '-ar', str(SR), '-f', 'f32le', '-'], capture_output=True).stdout
    return np.frombuffer(raw, dtype=np.float32).copy()


def encode(x, path, q=6):
    x = np.clip(x, -1, 1).astype(np.float32)
    p = subprocess.run([FF, '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', '1', '-i', '-', '-c:a', 'libvorbis', '-q:a', str(q), path], input=x.tobytes())
    return p.returncode == 0


def env_db(x, win=256):
    n = len(x) // win
    e = np.sqrt(np.mean(x[:n * win].reshape(n, win) ** 2, axis=1) + 1e-12)
    return 20 * np.log10(e), win


def normalize(x, peak_db=-1.0):
    p = np.max(np.abs(x)) + 1e-9
    return x * (10 ** (peak_db / 20) / p)


def fade(x, ms_in=2, ms_out=30):
    a, b = int(SR * ms_in / 1000), int(SR * ms_out / 1000)
    if a > 0 and len(x) > a:
        x[:a] *= np.linspace(0, 1, a)
    if b > 0 and len(x) > b:
        x[-b:] *= np.linspace(1, 0, b)
    return x


def trim(x, floor=-50):
    db, w = env_db(x)
    top = db.max()
    idx = np.where(db > max(top - 45, floor))[0]
    if len(idx) == 0:
        return x
    s, e = max(0, idx[0] * w - int(0.004 * SR)), min(len(x), (idx[-1] + 1) * w + int(0.05 * SR))
    return fade(x[s:e].copy())


def split(x, maxn=8, minlen=0.15):
    db, w = env_db(x)
    top = db.max()
    thr_on = top - 22
    thr_off = top - 48
    on = []
    i, n = 0, len(db)
    gap = int(minlen * SR / w)
    while i < n:
        if db[i] > thr_on and (i == 0 or db[max(0, i - 3):i].max() < db[i] - 12 or not on):
            on.append(i)
            i += gap
            continue
        i += 1
    segs = []
    for k, s in enumerate(on):
        end = on[k + 1] if k + 1 < len(on) else n
        tail = s + 1
        while tail < end and db[tail] > thr_off:
            tail += 1
        a = max(0, s * w - int(0.004 * SR))
        b = min(len(x), tail * w + int(0.03 * SR))
        if (b - a) / SR >= 0.04:
            segs.append(fade(x[a:b].copy()))
    # die lautesten zuerst
    segs.sort(key=lambda s: -np.max(np.abs(s)))
    return segs[:maxn]


def loop(x, start, length):
    a, b = int(start * SR), int((start + length) * SR)
    seg = x[a:b].copy()
    xf = int(0.8 * SR)
    if len(seg) <= 3 * xf:
        return seg
    head = seg[:xf].copy()
    body = seg[xf:].copy()
    # Ende weich in den (abgeschnittenen) Anfang ueberblenden -> nahtlose Schleife
    body[-xf:] = body[-xf:] * np.linspace(1, 0, xf) + head * np.linspace(0, 1, xf)
    return body


def main():
    os.makedirs(SRC, exist_ok=True)
    os.makedirs(OUT, exist_ok=True)
    manifest, credits = {}, []
    for name, fid, mode, ex in SOUNDS:
        mp3 = os.path.join(SRC, f'{fid}.mp3')
        meta = os.path.join(SRC, f'{fid}.json')
        if not os.path.exists(mp3):
            url, user, title = search_preview(fid)
            if not url:
                print('KEINE VORSCHAU', fid)
                continue
            subprocess.run(['curl', '-s', '-L', '-A', 'Mozilla/5.0', '-o', mp3, url], timeout=120)
            json.dump(dict(id=fid, user=user, title=title, url=f'https://freesound.org/s/{fid}/', license='CC0'), open(meta, 'w', encoding='utf-8'))
        info = json.load(open(meta, encoding='utf-8')) if os.path.exists(meta) else dict(id=fid)
        credits.append(info)
        x = decode(mp3)
        if len(x) == 0:
            print('LEER', fid)
            continue
        if mode == 'split':
            parts = split(x, ex.get('max', 8), ex.get('minlen', 0.15))
        elif mode == 'loop':
            parts = [loop(x, ex['start'], ex['len'])]
        else:
            parts = [trim(x)]
        lst = manifest.setdefault(name, [])
        for p in parts:
            p = normalize(p, -1.0 if not name.startswith('amb') else -6.0)
            fn = f'{name}_{len(lst) + 1}.ogg'
            if encode(p, os.path.join(OUT, fn)):
                lst.append(fn)
        print(name, fid, mode, '->', len(parts))
    json.dump(manifest, open(os.path.join(OUT, 'manifest.json'), 'w'), indent=1)
    json.dump(credits, open(os.path.join(ROOT, 'SourceArt', 'freesound_credits.json'), 'w', encoding='utf-8'), indent=1, ensure_ascii=False)
    print('FERTIG', sum(len(v) for v in manifest.values()), 'Dateien')


main()
