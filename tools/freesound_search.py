"""Sucht CC0-Sounds auf freesound.org (Webseite, ohne Konto) und listet Kandidaten.
Aufruf: python -I tools/freesound_search.py "<suche>" [anzahl]
Ausgabe je Zeile: id | titel | dauer | downloads | bewertung | user | hq-vorschau
"""
import re, sys, json, subprocess, urllib.parse
sys.stdout.reconfigure(encoding='utf-8', errors='replace')
UA = {'User-Agent': 'Mozilla/5.0 (unredacted asset search)'}


def search(q, n=12, page=1):
    url = 'https://freesound.org/search/?' + urllib.parse.urlencode({'q': q, 'f': 'license:"Creative Commons 0"', 'page': page})
    html = subprocess.run(['curl', '-s', '-A', UA['User-Agent'], url], capture_output=True, timeout=60).stdout.decode('utf-8', 'replace')
    out = []
    for blk in html.split('class="bw-search__result"')[1:]:
        g = lambda k: (re.search(k + r'="([^"]*)"', blk) or [None, ''])[1]
        rating = re.search(r'Average rating of ([0-9.]+)', blk)
        out.append(dict(id=g('data-sound-id'), title=g('data-title'), dur=float(g('data-duration') or 0),
                        dl=int(g('data-num-downloads') or 0), rating=float(rating.group(1)) if rating else 0,
                        user=g('data-username'), mp3=g('data-mp3').replace('-lq.mp3', '-hq.mp3')))
    return out[:n]


if __name__ == '__main__':
    q = sys.argv[1]
    n = int(sys.argv[2]) if len(sys.argv) > 2 else 12
    for r in search(q, n):
        print(f"{r['id']} | {r['title'][:48]} | {r['dur']:.2f}s | dl {r['dl']} | r {r['rating']} | {r['user']}")
