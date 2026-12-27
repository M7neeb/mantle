"""Turns public map data into the small files in public/maps.

python tools/maps.py <folder with the downloads>

Needs Pillow, numpy and scipy. Where the downloads come from is listed in public/maps/SOURCES.md.
East runs to the left in every file, because that is how the globe in the game is wound.
"""
import gzip, json, math, sys
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy import ndimage

Image.MAX_IMAGE_PIXELS = None
src, out = Path(sys.argv[1]), Path(__file__).parent.parent / 'public' / 'maps'
out.mkdir(parents=True, exist_ok=True)
W, H = 2048, 1024
SEA = -0.5 + 0.55 * 0.85

def step(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)

def rgb(name, size=None):
    im = Image.open(src / name).convert('RGB')
    if size: im = im.resize(size, Image.LANCZOS)
    return np.asarray(im).astype(np.float32) / 255

def pack(name, height, *masks):
    """Height as 12 bits over -1..1, then each mask as a byte. Differences along a row pack best."""
    q = np.round((np.clip(height, -1, 0.999) + 1) * 2048).astype(np.int32)[:, ::-1]
    d = np.diff(q, axis=1, prepend=0).astype(np.uint16)
    raw = (d >> 8).astype(np.uint8).tobytes() + (d & 255).astype(np.uint8).tobytes()
    for m in masks:
        b = (np.round(np.clip(m, 0, 1) * 31) * 8).astype(np.uint8)[:, ::-1]
        raw += np.diff(b.astype(np.int16), axis=1, prepend=0).astype(np.uint8).tobytes()
    (out / f'{name}.bin').write_bytes(gzip.compress(raw, 9, mtime=0))

def photo(name, img, quality, wide=None):
    im = Image.fromarray((np.clip(img, 0, 1)[:, ::-1] * 255).astype(np.uint8))
    if wide: im = im.resize((wide, wide // 2), Image.LANCZOS)
    im.save(out / f'{name}.webp', quality=quality, method=6)

# ---- countries ------------------------------------------------------------
load = lambda n: json.load(open(src / n, encoding='utf8'))['features']
countries = sorted(load('c50.json'), key=lambda f: -f['properties']['POP_EST'])
bank = {r['countryiso3code']: r['value'] for r in json.load(open(src / 'wb.json', encoding='utf8'))[1] if r['value']}
places = [f['properties'] for f in load('places.json')]
xy = lambda ring, w, h: [((x + 180) / 360 * w, (90 - y) / 180 * h) for x, y, *_ in ring]
polys = lambda g: [g['coordinates']] if g['type'] == 'Polygon' else g['coordinates']

def drawn(geometry, w=W, h=H):
    im = Image.new('L', (w, h)); d = ImageDraw.Draw(im)
    for p in polys(geometry):
        d.polygon(xy(p[0], w, h), fill=1)
        for hole in p[1:]: d.polygon(xy(hole, w, h), fill=0)
    return np.asarray(im).astype(bool)

ids = np.zeros((H, W), np.uint8)
order = sorted(range(len(countries)), key=lambda i: -drawn(countries[i]['geometry'], 512, 256).sum())
for i in order: ids[drawn(countries[i]['geometry'])] = i + 1
land = ids > 0
for i, f in enumerate(countries):
    if not (ids == i + 1).any():
        p = f['properties']; ids[int((90 - p['LABEL_Y']) / 180 * H), int((p['LABEL_X'] + 180) / 360 * W) % W] = i + 1
far, near = ndimage.distance_transform_edt(ids == 0, return_indices=True)
ids = np.where(far <= 3, ids[near[0], near[1]], 0).astype(np.uint8)
(out / 'countries.bin').write_bytes(gzip.compress(ids[:, ::-1].tobytes(), 9, mtime=0))

lat = (90 - (np.arange(H) + .5) / H * 180)[:, None]
area = np.cos(np.radians(lat)) * (40075 / W) * (20004 / H)
# The short names people use. The source shortens some of them with dots.
COMMON = {'Dem. Rep. Congo': 'DR Congo', 'Bosnia and Herz.': 'Bosnia and Herzegovina', 'Central African Rep.': 'Central African Republic', 'St-Martin': 'Saint-Martin'}
def common(p):
    n = COMMON.get(p['NAME'], p['NAME'])
    return p['NAME_LONG'] if '.' in n else n
CAPITAL = {'Admin-0 capital': 3, 'Admin-0 capital alt': 2, 'Admin-0 region capital': 1}
people = {}
for f in countries:
    p = f['properties']; people[p['ADM0_A3']] = int(bank.get('XKX' if p['ADM0_A3'] == 'KOS' else p['ISO_A3_EH'], p['POP_EST']))
people['SOM'] -= people.get('SOL', 0); people['CYP'] -= people.get('CYN', 0)
rows = []
for i, f in enumerate(countries):
    p = f['properties']
    caps = sorted((c for c in places if c['adm0_a3'] == p['ADM0_A3'] and c['featurecla'] in CAPITAL), key=lambda c: (-CAPITAL[c['featurecla']], -c['pop_max']))
    size = float((drawn(f['geometry']) * area).sum())
    rows.append([common(p), caps[0]['name'] if caps else '', round(p['LABEL_X'], 2), round(p['LABEL_Y'], 2), people[p['ADM0_A3']], round(size), p['CONTINENT'], p['LABELRANK']])
code = {f['properties']['ADM0_A3']: i for i, f in enumerate(countries)}
cities = [[c['name'], round(c['longitude'], 2), round(c['latitude'], 2), int(c['pop_max']), 1 if c['featurecla'] == 'Admin-0 capital' else 0, code.get(c['adm0_a3'], -1)]
          for c in sorted(places, key=lambda c: -c['pop_max']) if c['pop_max'] > 2_500_000 or (c['featurecla'] == 'Admin-0 capital' and c['pop_max'] > 150_000)]
def thin(line):
    keep = [line[0]]
    for q in line[1:-1]:
        if math.dist(q[:2], keep[-1][:2]) > 0.22: keep.append(q)
    return [round(v * 100) for q in keep + [line[-1]] for v in q[:2]]
borders = [thin(l) for f in load('lines.json') if f['geometry'] for l in ([f['geometry']['coordinates']] if f['geometry']['type'] == 'LineString' else f['geometry']['coordinates'])]
json.dump({'countries': rows, 'cities': cities, 'borders': borders}, open(out / 'earth.json', 'w', encoding='utf8'), ensure_ascii=False, separators=(',', ':'))
print('people', sum(r[4] for r in rows) / 1e9, 'cities', len(cities))

# ---- the ground of the Earth ------------------------------------------------
merc = Image.new('RGB', (4096, 4096))
for x in range(16):
    for y in range(16): merc.paste(Image.open(src / 't' / f'{x}-{y}.png').convert('RGB'), (x * 256, y * 256))
m = np.asarray(merc).astype(np.float32); metres = m[..., 0] * 256 + m[..., 1] + m[..., 2] / 256 - 32768
phi = np.radians(np.clip(lat[:, 0], -85.05, 85.05))
rowsOf = (1 - np.log(np.tan(phi) + 1 / np.cos(phi)) / math.pi) / 2 * 4096 - .5
metres = ndimage.gaussian_filter(metres, .8, mode=('nearest', 'wrap'))
metres = ndimage.map_coordinates(metres, np.meshgrid(rowsOf, (np.arange(W) + .5) * 2 - .5, indexing='ij'), order=1, mode='nearest')
wet = ~land
for f in load('lakes.json'):
    if f['geometry'] is None: continue
    l = drawn(f['geometry'])
    if l.sum() > 12 and np.median(metres[l]) < 300: wet |= l
over = np.where(wet, -.012 - .5 * (np.clip(-metres, 0, 9000) / 9000) ** .6, .012 + .62 * (np.clip(metres, 0, 8800) / 8800) ** .75)
over = ndimage.gaussian_filter(over, .45, mode=('nearest', 'wrap'))
over = np.where(wet, np.minimum(over, -.008), np.maximum(over, .011))

day = rgb('day.png')
sea4 = np.asarray(Image.fromarray(wet).resize((4096, 2048)))
bad = ndimage.binary_dilation(sea4, iterations=2) & (day.sum(2) < .5) | sea4
_, near = ndimage.distance_transform_edt(bad, return_indices=True)
clean = day[near[0], near[1]]
blur = np.stack([ndimage.gaussian_filter(clean[..., k], 5) for k in range(3)], 2)
photo('earth', np.where(sea4[..., None], blur, clean) ** .92, 74)
small = np.asarray(Image.fromarray((clean * 255).astype(np.uint8)).resize((W, H), Image.LANCZOS)).astype(np.float32) / 255
r, g, b = small[..., 0], small[..., 1], small[..., 2]
light = small.mean(2)
ice = step(.5, .75, light) * step(.2, .1, small.max(2) - small.min(2)) * np.maximum(step(50, 62, abs(lat)), step(1800, 3200, metres)) * ~wet
ragged = ndimage.gaussian_filter(np.random.default_rng(3).normal(size=(H, W)), 7, mode=('nearest', 'wrap')) * 60
ice = np.maximum(ice, wet * np.maximum(step(76, 82, lat + ragged), step(-66, -72, lat + ragged)))
wood = step(.0, .09, g - r * .75 - b * .3) * step(.42, .2, light) * ~wet * (1 - ice)
night = rgb('night.png', (W, H))
town = np.clip((night[..., 0] - night[..., 2] * .72 - .02) * 2.1, 0, 1) ** .7
spots = np.zeros((H, W), np.float32)
for c in places:
    if c['pop_max'] > 60_000: spots[int((90 - c['latitude']) / 180 * H), int((c['longitude'] + 180) / 360 * W)] += (c['pop_max'] / 1e6) ** .55
town = np.clip(town + ndimage.gaussian_filter(spots, 1.3) * 2.2, 0, 1) * ~wet
pack('earth', SEA + over, wood, town, ice)

# ---- the others ----------------------------------------------------------------
def solid(name, height, img, ice=None, quality=72):
    h = np.asarray(Image.fromarray(height.astype(np.float32)).resize((1024, 512), Image.BICUBIC))
    i = np.zeros_like(h) if ice is None else np.asarray(Image.fromarray(ice.astype(np.float32)).resize((1024, 512)))
    pack(name, h, np.zeros_like(h), np.zeros_like(h), i)
    photo(name, img, quality)

even = lambda h: (h - h.mean()) / h.std()
grey = lambda i, s: ndimage.gaussian_filter(i.mean(2), s, mode=('nearest', 'wrap'))
muted = lambda i, k: i * (1 - k) + i.mean(2, keepdims=True) * k
moon = rgb('moon.jpg'); solid('moon', even(rgb('moon_h.tif').mean(2)) * .13, muted(moon, .3) * .8)
mola = np.roll(np.fromfile(src / 'mars_h.img', '>i2').reshape(720, 1440).astype(np.float32), 720, 1)
mars = rgb('mars.jpg'); lum = mars.mean(2); cap = step(.62, .8, lum) * step(.35, .15, mars.max(2) - mars.min(2)) * step(60, 68, abs(lat))
solid('mars', np.clip(mola / 21000, -.38, .85), muted(mars, .28) * np.array([.82, .86, .9]), cap)
merc_ = rgb('mercury.jpg'); solid('mercury', even(grey(merc_, 2)) * .05 + even(grey(merc_, .7) - grey(merc_, 6)) * .035, merc_ * np.array([.9, .84, .77]))
venus = rgb('venus_surface.jpg'); solid('venus', even(grey(venus, 3)) * .09, muted(venus, .35) * .7)
for n in ('jupiter', 'saturn', 'uranus', 'neptune'): photo(n, rgb(n + '.jpg'), 74, 1024 if n in ('uranus', 'saturn') else None)

Image.fromarray((np.dstack([wood, town, ice]) * 255).astype(np.uint8)).save(src / 'check_masks.png')
Image.fromarray(((np.clip(over, -.6, .6) / 1.2 + .5) * 255).astype(np.uint8)).save(src / 'check_height.png')
