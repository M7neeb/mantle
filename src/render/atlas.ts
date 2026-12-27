import * as THREE from 'three';
import { Census, readEarth, TODAY, WIDE, type EarthData } from '../sim/nations';
import { quality } from './glsl';

/** `cap` holds what the real world looks like untouched: height, forest, city, ice. */
export interface Chart { cap?: THREE.DataTexture; photo?: THREE.Texture; wide: number }
export const SOLID = ['earth', 'moon', 'mars', 'mercury', 'venus'];
const GAS = ['jupiter', 'saturn', 'uranus', 'neptune'];

const get = async (file: string) => { const r = await fetch(new URL(`maps/${file}`, document.baseURI)); if (!r.ok) throw new Error(`${file}: ${r.status}`); return r; };
const unzip = async (file: string) => new Uint8Array(await new Response((await get(file)).body!.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());

/** Undoes `pack` in tools/maps.py. */
export function unpack(raw: Uint8Array): { width: number; height: Float32Array; masks: Uint8Array[] } {
  const n = raw.length / 5, width = Math.sqrt(n * 2), height = new Float32Array(n), masks = [0, 1, 2].map(() => new Uint8Array(n));
  if (!Number.isInteger(width)) throw new Error('This map is cut short');
  for (let y = 0; y < width / 2; y++) {
    let q = 0; const m = [0, 0, 0];
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      q = (q + raw[i] * 256 + raw[n + i]) & 65535;
      height[i] = q / 2048 - 1;
      for (let k = 0; k < 3; k++) masks[k][i] = m[k] = (m[k] + raw[(2 + k) * n + i]) & 255;
    }
  }
  return { width, height, masks };
}

const TODAYS_SEA = -0.5 + TODAY * 0.85;
const half = THREE.DataUtils.toHalfFloat;

/** Measured maps of real worlds. They are only fetched when a world needs them. */
class Atlas {
  private ready = new Map<string, Chart>();
  private going = new Map<string, Promise<void>>();
  census?: Census;
  ids?: THREE.DataTexture;
  get earth(): EarthData | undefined { return this.census?.data; }

  get(name: string | undefined): Chart | undefined { return name ? this.ready.get(name) : undefined; }

  /** Resolves when all are there. One that cannot be fetched is left out, and that world is drawn from its kind. */
  async load(names: Iterable<string>): Promise<void> {
    await Promise.all([...new Set(names)].filter((n) => !this.ready.has(n)).map((n) => {
      const on = this.going.get(n) ?? this.fetch(n).catch((e) => { console.warn(`No map for ${n}`, e); }).finally(() => this.going.delete(n));
      this.going.set(n, on);
      return on;
    }));
  }

  private async fetch(name: string): Promise<void> {
    if (!SOLID.includes(name) && !GAS.includes(name)) return;
    const [photo, raw, ids, json, more] = await Promise.all([this.photo(name), SOLID.includes(name) ? unzip(`${name}.bin`) : null, name === 'earth' ? unzip('countries.bin') : null, name === 'earth' ? get('earth.json').then((r) => r.json()) : null, name === 'earth' ? get('people.json').then((r) => r.json()) : null]);
    const chart: Chart = { photo, wide: (photo.image as ImageBitmap).width };
    if (raw) {
      const { width, height, masks } = unpack(raw), small = quality.phone && width > 1024 ? 2 : 1, w = width / small, h = w / 2, px = new Uint16Array(w * h * 4);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let k = 0; k < 4; k++) {
        let s = 0, dry = 0, n = 0;
        const each = (use: (at: number) => void) => { for (let j = 0; j < small; j++) for (let i = 0; i < small; i++) use((y * small + j) * width + x * small + i); };
        // Half land and half sea is a coast, not shallow water, and where people live there is land.
        if (!k) each((at) => { if (height[at] > TODAYS_SEA) dry += masks[1][at] > 0 ? small ** 2 : 1; });
        each((at) => { if (k) { s += masks[k - 1][at] / 248; n++; } else if (height[at] > TODAYS_SEA === dry * 2 >= small ** 2) { s += height[at]; n++; } });
        px[(y * w + x) * 4 + k] = half(s / n);
      }
      const t = chart.cap = new THREE.DataTexture(px, w, h, THREE.RGBAFormat, THREE.HalfFloatType);
      t.wrapS = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
      if (ids && json && more) {
        this.census = new Census(readEarth(json, more), ids, (i) => masks[1][i] / 248);
        const c = this.ids = new THREE.DataTexture(ids as Uint8Array<ArrayBuffer>, WIDE, WIDE / 2, THREE.RedFormat, THREE.UnsignedByteType);
        c.wrapS = THREE.RepeatWrapping; c.needsUpdate = true;
      }
    }
    this.ready.set(name, chart);
  }

  private async photo(name: string): Promise<THREE.Texture> {
    const blob = await (await get(`${name}.webp`)).blob();
    const pic = await createImageBitmap(blob, quality.phone && name === 'earth' ? { resizeWidth: 2048, resizeHeight: 1024, resizeQuality: 'high', colorSpaceConversion: 'none' } : { colorSpaceConversion: 'none' });
    const t = new THREE.Texture(pic);
    t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
    return t;
  }
}
export const atlas = new Atlas();
