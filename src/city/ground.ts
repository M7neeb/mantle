import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
import * as THREE from 'three';
import { quality } from '../render/glsl';
import { random } from '../sim/vec';
import { spread } from './blast';

/** Places in a city are kilometres east (x) and south (z) of its middle. */
export interface Level { texture: THREE.Texture; at: THREE.Vector4 }
export interface Spot { name: string; x: number; z: number; rank: number }
export interface Land {
  levels: Level[]; relief: THREE.DataTexture; reliefAt: THREE.Vector4; mask: THREE.Texture; maskAt: THREE.Vector4;
  houses: THREE.BufferGeometry; count: number; spots: Spot[]; /** Height over the sea in km. */ height: (x: number, z: number) => number; base: number; /** Makes deserts and dark forests about equally bright. */ gain: number; real: boolean;
}

const ROUND = 40075.017;
const PICTURES = 'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g';
const HEIGHTS = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium';
const STREETS = 'https://tiles.openfreemap.org/planet';
let streets: Promise<string> | null = null;

const merc = (lon: number, lat: number): [number, number] => [(lon + 180) / 360, (1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2];

/** A few at a time: map services turn away a visitor who asks for a hundred pictures at once. */
let busy = 0, missed = 0; const queue: (() => void)[] = [];
async function fetchUntil(url: string, stop: AbortSignal): Promise<Response> {
  if (busy >= 12) await new Promise<void>((go) => queue.push(go));
  busy++;
  try {
    for (let again = 0; ; again++) {
      try {
        // Not every browser can join two signals.
        const own = new AbortController(), end = () => own.abort(), timer = setTimeout(end, 9000);
        stop.throwIfAborted(); stop.addEventListener('abort', end);
        try { const r = await fetch(url, { signal: own.signal }); if (!r.ok) throw new Error(`${r.status}`); const b = await r.arrayBuffer(); missed = 0; return new Response(b, { headers: { 'Content-Type': r.headers.get('Content-Type') ?? '' } }); }
        finally { clearTimeout(timer); stop.removeEventListener('abort', end); }
      // Without a connection asking again only costs time.
      } catch (e) { missed++; if (stop.aborted || again >= 2 || missed > 14) throw e; await new Promise((r) => setTimeout(r, 250 * (again + 1))); }
    }
  } finally { busy--; queue.shift()?.(); }
}
const picture = async (url: string, stop: AbortSignal) => createImageBitmap(await (await fetchUntil(url, stop)).blob(), { colorSpaceConversion: 'none' });

/** Tiles of one zoom around a place, drawn into one picture. */
async function sheet(mx: number, my: number, km: number, z: number, n: number, url: (x: number, y: number) => string, stop: AbortSignal): Promise<{ canvas: HTMLCanvasElement; at: THREE.Vector4; got: number }> {
  const all = 2 ** z, x0 = Math.round(mx * all - n / 2), y0 = Math.max(0, Math.min(all - n, Math.round(my * all - n / 2))), canvas = document.createElement('canvas'), size = 256;
  canvas.width = canvas.height = n * size;
  const c = canvas.getContext('2d', { willReadFrequently: true })!; let got = 0;
  await Promise.all(Array.from({ length: n * n }, async (_, i) => {
    const x = i % n, y = Math.floor(i / n);
    try { const p = await picture(url((x0 + x + all) % all, y0 + y), stop); c.drawImage(p, x * size, y * size); p.close(); got++; } catch { /* a gap shows the coarser picture */ }
  }));
  return { canvas, at: new THREE.Vector4((x0 / all - mx) * km, (y0 / all - my) * km, (n / all) * km, got), got };
}

function flat(canvas: HTMLCanvasElement, colour: boolean): THREE.Texture {
  const t = new THREE.CanvasTexture(canvas);
  t.flipY = false; t.colorSpace = colour ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = 8;
  return t;
}

const signed = (r: { x: number; y: number }[]) => { let s = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) s += (r[j].x - r[i].x) * (r[j].y + r[i].y); return s / 2; };

/** Collects houses as walls and roofs in shared arrays. */
class Builder {
  pos: number[] = []; own: number[] = []; index: number[] = []; count = 0; points = 0;
  add(ring: [number, number][], high: number, seed: number): void {
    const from = this.pos.length / 3, n = ring.length;
    let cx = 0, cz = 0;
    for (const [x, z] of ring) { cx += x; cz += z; }
    cx /= n; cz /= n;
    for (const [x, z] of ring) for (const top of [0, 1]) { this.pos.push(x, top, z); this.own.push(cx, cz, high, seed); }
    for (let i = 0; i < n; i++) { const a = from + i * 2, b = from + ((i + 1) % n) * 2; this.index.push(a, a + 1, b, b, a + 1, b + 1); }
    if (n === 4) this.index.push(from + 1, from + 3, from + 5, from + 1, from + 5, from + 7);
    else for (const f of THREE.ShapeUtils.triangulateShape(ring.map(([x, z]) => new THREE.Vector2(x, z)), [])) for (const i of f) this.index.push(from + i * 2 + 1);
    this.count++; this.points += n;
  }
  box(x: number, z: number, w: number, d: number, turn: number, high: number, seed: number): void {
    const c = Math.cos(turn), s = Math.sin(turn);
    this.add(([[-w, -d], [w, -d], [w, d], [-w, d]] as [number, number][]).map(([a, b]) => [x + a * c - b * s, z + a * s + b * c]), high, seed);
  }
  done(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.pos), 3));
    g.setAttribute('own', new THREE.BufferAttribute(new Float32Array(this.own), 4));
    g.setIndex(new THREE.BufferAttribute(new Uint32Array(this.index), 1));
    return g;
  }
}

const WIDTH: Record<string, number> = { motorway: 0.022, trunk: 0.018, primary: 0.015, secondary: 0.012, tertiary: 0.009, minor: 0.006, service: 0.003, rail: 0.004 };
const english = (p: Record<string, unknown>) => String(p.name_en ?? p['name:latin'] ?? p.name ?? '');

/** Fetches what there is to know about a city. Whatever does not arrive is made up. */
export async function explore(lon: number, lat: number, people: number, seed: number, stop: AbortSignal, tell: (share: number) => void): Promise<Land> {
  const [mx, my] = merc(lon, lat), km = ROUND * Math.cos((lat * Math.PI) / 180), phone = quality.phone;
  let steps = 0; const step = () => tell(Math.min(1, ++steps / 6));
  const near = phone ? 4 : 6;
  const pictures = Promise.all(([[14, near], [12, 4], [10, 4], [8, 4]] as const).map(async ([z, n]) => { const s = await sheet(mx, my, km, z, n, (x, y) => `${PICTURES}/${z}/${y}/${x}.jpg`, stop); step(); return s; }));

  const relief = sheet(mx, my, km, 11, 4, (x, y) => `${HEIGHTS}/11/${x}/${y}.png`, stop).then((s) => { step(); return s; });
  const tiles = (async () => {
    streets ??= fetchUntil(STREETS, stop).then((r) => r.json()).then((j: { tiles: string[] }) => j.tiles[0]).catch((e) => { streets = null; throw e; });
    const url = await streets, all = 2 ** 14, tx = Math.floor(mx * all), ty = Math.floor(my * all), r = phone ? 1 : 2, list: { x: number; y: number; d: number }[] = [];
    for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) list.push({ x: tx + x, y: ty + y, d: Math.hypot(tx + x + 0.5 - mx * all, ty + y + 0.5 - my * all) });
    list.sort((a, b) => a.d - b.d);
    return Promise.all(list.map(async (t) => { try { return { ...t, tile: new VectorTile(new PbfReader(await (await fetchUntil(url.replace('{z}', '14').replace('{x}', String((t.x + all) % all)).replace('{y}', String(t.y)), stop)).arrayBuffer())) }; } catch { return null; } }));
  })().catch(() => []);

  // Heights, relative to the middle of the city.
  const h = await relief, R = 512, high = new Float32Array(R * R);
  if (h.got) {
    const px = h.canvas.getContext('2d')!.getImageData(0, 0, 1024, 1024).data;
    for (let y = 0; y < R; y++) for (let x = 0; x < R; x++) { let s = 0; for (const [i, j] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { const k = ((y * 2 + j) * 1024 + x * 2 + i) * 4; s += px[k + 3] ? Math.max(0, px[k] * 256 + px[k + 1] + px[k + 2] / 256 - 32768) : 0; } high[y * R + x] = s / 4000; }
  }
  const sample = (x: number, z: number) => { const u = ((x - h.at.x) / h.at.z) * R - 0.5, v = ((z - h.at.y) / h.at.z) * R - 0.5, i = Math.max(0, Math.min(R - 2, Math.floor(u))), j = Math.max(0, Math.min(R - 2, Math.floor(v))), f = Math.max(0, Math.min(1, u - i)), g = Math.max(0, Math.min(1, v - j)); return (high[j * R + i] * (1 - f) + high[j * R + i + 1] * f) * (1 - g) + (high[(j + 1) * R + i] * (1 - f) + high[(j + 1) * R + i + 1] * f) * g; };
  const base = sample(0, 0), half = new Uint16Array(R * R).map((_, i) => THREE.DataUtils.toHalfFloat(high[i] - base)), reliefMap = new THREE.DataTexture(half, R, R, THREE.RedFormat, THREE.HalfFloatType);
  reliefMap.minFilter = reliefMap.magFilter = THREE.LinearFilter; reliefMap.needsUpdate = true;

  // Streets, water, parks and houses.
  const M = phone ? 1536 : 3072, wide = (5 / 2 ** 14) * km * (phone ? 0.6 : 1), mask = document.createElement('canvas'), c = mask.getContext('2d', { willReadFrequently: true })!;
  mask.width = mask.height = M; c.fillStyle = '#000'; c.fillRect(0, 0, M, M); c.lineCap = c.lineJoin = 'round'; c.globalCompositeOperation = 'lighten';
  const toPx = (v: number) => (v / wide + 0.5) * M, build = new Builder(), spots: Spot[] = [], rnd = random(seed), most = phone ? 190_000 : 620_000;
  for (const t of await tiles) {
    if (!t) continue;
    // Give the picture a chance between two tiles.
    await new Promise((r) => setTimeout(r));
    if (stop.aborted) break;
    const all = 2 ** 14, place = (p: { x: number; y: number }, e: number): [number, number] => [((t.x + p.x / e) / all - mx) * km, ((t.y + p.y / e) / all - my) * km], l = t.tile.layers;
    const each = (name: string, use: (f: ReturnType<typeof l.building.feature>, e: number) => void) => { const a = l[name]; if (a) for (let i = 0; i < a.length; i++) use(a.feature(i), a.extent); };
    const trace = (rings: { x: number; y: number }[][], e: number, close: boolean) => { c.beginPath(); for (const r of rings) { r.forEach((p, i) => { const [x, z] = place(p, e); if (i) c.lineTo(toPx(x), toPx(z)); else c.moveTo(toPx(x), toPx(z)); }); if (close) c.closePath(); } };
    each('water', (f, e) => { trace(f.loadGeometry(), e, true); c.fillStyle = '#00ff00'; c.fill('evenodd'); });
    each('park', (f, e) => { if (f.type !== 3) return; trace(f.loadGeometry(), e, true); c.fillStyle = '#000060'; c.fill('evenodd'); });
    each('transportation', (f, e) => {
      const w = WIDTH[String(f.properties.class)];
      if (!w || f.type !== 2 || f.properties.brunnel === 'tunnel') return;
      trace(f.loadGeometry(), e, false); c.strokeStyle = w > 0.01 ? '#ff0000' : w > 0.005 ? '#b00000' : '#600000'; c.lineWidth = Math.max(1, (w / wide) * M); c.stroke();
    });
    each('building', (f, e) => {
      if (f.type !== 3 || build.points > most) return;
      const tall = Math.max(3, Number(f.properties.render_height) || 6) / 1000;
      const rings = f.loadGeometry(), way = Math.sign(signed(rings[0]));
      for (const raw of rings) {
        // Outer rings only: the few courtyards are not worth their triangles.
        const area = signed(raw) * way; if (area <= 0 || raw.length < 4) continue;
        const ring = raw.slice(0, -1).map((p) => place(p, e)), size = Math.abs(area) * ((km / all / e) ** 2) * 1e6;
        if (size < (t.d < 1 ? 25 : t.d < 1.8 ? 60 : 140) || build.points > most) continue;
        build.add(ring, tall, rnd());
      }
    });
    each('place', (f, e) => { const name = english(f.properties); if (name && ['suburb', 'neighbourhood', 'quarter', 'city', 'town', 'village', 'island'].includes(String(f.properties.class))) { const [x, z] = place(f.loadGeometry()[0][0], e); spots.push({ name, x, z, rank: Number(f.properties.rank) || 20 }); } });
    each('poi', (f, e) => { const k = String(f.properties.class), name = english(f.properties); if (name && name.length < 30 && ['attraction', 'stadium', 'museum', 'castle', 'monument', 'railway', 'college', 'zoo', 'theatre'].includes(k) && Number(f.properties.rank) < 6) { const [x, z] = place(f.loadGeometry()[0][0], e); spots.push({ name, x, z, rank: 30 + Number(f.properties.rank) }); } });
  }
  step();

  // Where the map knows few houses, or none at all, the rest is filled in.
  const real = build.count > 200, mark = c.getImageData(0, 0, M, M).data, taken = new Set<number>(), cell = 0.035, s = Math.max(0.9, spread(people) * 0.42), want = Math.round((phone ? 15000 : 46000) * Math.min(1, 0.2 + people / 3e6));
  for (let i = 0; i < build.own.length; i += 8) taken.add(Math.round(build.own[i] / cell) * 100003 + Math.round(build.own[i + 1] / cell) + 0.5);
  // Whole blocks of small houses, with a tower here and there. The photograph says where it is green.
  const photo = (await pictures)[0], view = photo.got ? photo.canvas.getContext('2d')!.getImageData(0, 0, photo.canvas.width, photo.canvas.height) : null;
  const green = (x: number, z: number) => { if (!view) return false; const i = Math.floor(((x - photo.at.x) / photo.at.z) * view.width), j = Math.floor(((z - photo.at.y) / photo.at.z) * view.width); if (i < 0 || j < 0 || i >= view.width || j >= view.width) return false; const k = (j * view.width + i) * 4, r = view.data[k], g = view.data[k + 1]; return g > r * 1.13 || r + g + view.data[k + 2] < 80; };
  // Full in the middle, thinner further out.
  const blocks: [number, number, number][] = [], edge = Math.ceil((s * 2.6) / 0.15);
  for (let v = -edge; v <= edge; v++) for (let u = -edge; u <= edge; u++) { const x = u * 0.15 + (rnd() - 0.5) * 0.012, z = v * 0.118 + (rnd() - 0.5) * 0.01; blocks.push([x, z, Math.hypot(x, z) * (0.55 + 0.9 * rnd())]); }
  blocks.sort((p, q) => p[2] - q[2]);
  let made = build.count;
  for (const [bx, bz] of blocks) {
    if (made >= want) break;
    const r = Math.hypot(bx, bz), turn = Math.floor(noiseAt(bx, bz, seed) * 3) * 0.05, cs = Math.cos(turn), sn = Math.sin(turn), mid = Math.exp(-r / s), floors = 0.0045 + 0.006 * mid + rnd() * 0.004;
    if (green(bx, bz) || (h.got && sample(bx, bz) <= 0.0004)) continue;
    for (let v = -2; v < 3; v++) for (let u = -4; u < 5; u++) {
      const ox = u * 0.0155 + (rnd() - 0.5) * 0.002, oz = v * 0.019 + (v > 0 ? 0.006 : 0), x = bx + ox * cs - oz * sn, z = bz + ox * sn + oz * cs, key = Math.round(x / 0.017) * 100003 + Math.round(z / 0.017);
      if (rnd() < 0.12 || taken.has(key) || taken.has(Math.round(x / cell) * 100003 + Math.round(z / cell) + 0.5)) continue;
      const px = Math.floor(toPx(x)), pz = Math.floor(toPx(z)), k = (pz * M + px) * 4;
      if (px >= 0 && pz >= 0 && px < M && pz < M && (mark[k] > 40 || mark[k + 1] > 40 || mark[k + 2] > 40)) continue;
      taken.add(key); made++;
      const tower = rnd() < 0.012 * mid * Math.min(1, people / 2e6);
      build.box(x, z, 0.0058 + rnd() * 0.0016, 0.0062 + rnd() * 0.002, turn, tower ? 0.03 + rnd() ** 2 * 0.09 : floors * (0.7 + rnd() * 0.7), rnd());
    }
  }
  const levels = (await pictures).map((p) => ({ texture: flat(p.canvas, true), at: p.at }));
  const maskMap = flat(mask, false), tiny = document.createElement('canvas'), pen = tiny.getContext('2d', { willReadFrequently: true })!; tiny.width = tiny.height = 24;
  pen.drawImage((await pictures)[1].canvas, 0, 0, 24, 24);
  const px = pen.getImageData(0, 0, 24, 24).data; let light = 0, seen = 0;
  for (let i = 0; i < px.length; i += 4) if (px[i + 3] > 200 && px[i] > px[i + 2] * 0.8) { light += ((px[i] + px[i + 1] + px[i + 2]) / 765) ** 2.2; seen++; }
  const gain = seen > 20 ? Math.max(0.42, Math.min(1.7, 0.17 / (light / seen))) : 1.2;
  return { levels, relief: reliefMap, reliefAt: h.at, mask: maskMap, maskAt: new THREE.Vector4(-wide / 2, -wide / 2, wide, 1), houses: build.done(), count: build.count, spots: dedupe(spots), height: h.got ? sample : () => 0.02, base: h.got ? base : 0.02, gain, real };
}

/** The same value over a few streets, so that neighbouring blocks line up. */
const noiseAt = (x: number, z: number, seed: number) => { const v = Math.sin(Math.floor(x / 0.7) * 127.1 + Math.floor(z / 0.7) * 311.7 + seed) * 43758.5453; return v - Math.floor(v); };

function dedupe(l: Spot[]): Spot[] { const seen = new Set<string>(); return l.sort((a, b) => a.rank - b.rank).filter((s) => !seen.has(s.name) && seen.add(s.name)).slice(0, 90); }

export function forget(l: Land): void { for (const v of l.levels) v.texture.dispose(); l.relief.dispose(); l.mask.dispose(); l.houses.dispose(); }
