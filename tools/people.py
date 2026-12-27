"""Cities, provinces and figures about people, for public/maps/people.json.

python tools/people.py <folder with the downloads>     (run tools/maps.py first)
"""
import gzip, json, math, sys
from pathlib import Path
import numpy as np

src, out = Path(sys.argv[1]), Path(__file__).parent.parent / 'public' / 'maps'
load = lambda n: json.load(open(src / n, encoding='utf8'))['features']
countries = sorted(load('c50.json'), key=lambda f: -f['properties']['POP_EST'])
code = {f['properties']['ADM0_A3']: i + 1 for i, f in enumerate(countries)}
ids = np.frombuffer(gzip.decompress((out / 'countries.bin').read_bytes()), np.uint8).reshape(1024, 2048)[:, ::-1]

def country(p):
    if p['adm0_a3'] in code: return code[p['adm0_a3']]
    return int(ids[min(1023, int((90 - p['latitude']) / 180 * 1024)), int((p['longitude'] + 180) / 360 * 2048) % 2048])

states, cities, seen = [''], [], set()
for p in sorted((f['properties'] for f in load('places10.json')), key=lambda p: -p['pop_max']):
    c, key = country(p), (p['name'], round(p['longitude']), round(p['latitude']))
    if p['pop_max'] < 5000 or not c or key in seen: continue
    seen.add(key)
    s = p['adm1name'] or ''
    if s == p['name']: s = ''
    if s not in states: states.append(s)
    cities.append([p['name'], round(p['longitude'], 3), round(p['latitude'], 3), int(p['pop_max']), 1 if p['featurecla'] == 'Admin-0 capital' else 0, c, states.index(s)])

FIGURES = ['SP.DYN.CBRT.IN', 'SP.DYN.CDRT.IN', 'SP.DYN.LE00.IN', 'SP.URB.TOTL.IN.ZS', 'NY.GDP.PCAP.CD', 'SP.POP.0014.TO.ZS', 'SP.POP.65UP.TO.ZS', 'SP.POP.GROW', 'SH.MED.PHYS.ZS']
bank = [{r['countryiso3code']: r['value'] for r in json.load(open(src / 'wb' / f'{i}.json', encoding='utf8'))[1]} for i in FIGURES]
stats = []
for f in countries:
    p = f['properties']; a = 'XKX' if p['ADM0_A3'] == 'KOS' else p['ISO_A3_EH']
    stats.append([None if b.get(a) is None else float(f'{b[a]:.3g}') for b in bank])

def thin(line):
    keep = [line[0]]
    for q in line[1:-1]:
        if math.dist(q[:2], keep[-1][:2]) > 0.2: keep.append(q)
    return [round(v * 100) for q in keep + [line[-1]] for v in q[:2]]
lines = [thin(l) for f in load('states.json') if f['geometry'] for l in ([f['geometry']['coordinates']] if f['geometry']['type'] == 'LineString' else f['geometry']['coordinates'])]
json.dump({'cities': cities, 'states': states, 'stats': stats, 'lines': lines}, open(out / 'people.json', 'w', encoding='utf8'), ensure_ascii=False, separators=(',', ':'))
print(len(cities), 'cities', len(states), 'states', len(lines), 'lines', sum(s[0] is not None for s in stats), 'with figures', (out / 'people.json').stat().st_size)
