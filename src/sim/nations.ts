import type { V3 } from './vec';

/** Per 1,000 people and year: births and deaths. Shares in percent. Income in dollars a head. Missing where nobody counts. */
export interface Figures { births?: number; deaths?: number; life?: number; urban?: number; income?: number; young?: number; old?: number; growth?: number; doctors?: number }
export interface Country extends Figures { id: number; name: string; capital: string; at: V3; people: number; area: number; continent: string; rank: number }
export interface City { name: string; lon: number; lat: number; state: string; at: V3; people: number; capital: boolean; country: number }
export interface EarthData { countries: Country[]; /** Largest first. */ cities: City[]; borders: number[][]; /** Borders of provinces in the largest countries. */ inner: number[][] }

/** The way to a place on the globe. East runs along minus z, see `globe` in the shaders. */
export function placeAt(lon: number, lat: number): V3 {
  const a = (-lon * Math.PI) / 180, b = (lat * Math.PI) / 180;
  return [Math.cos(a) * Math.cos(b), Math.sin(b), Math.sin(a) * Math.cos(b)];
}
export function lonLat(v: V3): [number, number] { return [(-Math.atan2(v[2], v[0]) * 180) / Math.PI, (Math.asin(Math.max(-1, Math.min(1, v[1]))) * 180) / Math.PI]; }

type Raw = { countries: [string, string, number, number, number, number, string, number][]; borders: number[][] };
type RawPeople = { cities: [string, number, number, number, number, number, number][]; states: string[]; stats: (number | null)[][]; lines: number[][] };
const KEYS = ['births', 'deaths', 'life', 'urban', 'income', 'young', 'old', 'growth', 'doctors'] as const;
export function readEarth(raw: Raw, more: RawPeople): EarthData {
  return {
    countries: raw.countries.map(([name, capital, lon, lat, people, area, continent, rank], i) => ({ id: i + 1, name, capital, at: placeAt(lon, lat), people, area, continent, rank, ...Object.fromEntries(KEYS.map((k, j) => [k, more.stats[i]?.[j] ?? undefined])) })),
    cities: more.cities.map(([name, lon, lat, people, capital, country, state]) => ({ name, lon, lat, state: more.states[state], at: placeAt(lon, lat), people, capital: !!capital, country })),
    borders: raw.borders, inner: more.lines,
  };
}

export const GRID = 512;
/** Map width of the country numbers. */
export const WIDE = 2048;
/** Weight of open country against a town, so that places without lights still have people. */
export const RURAL = 0.012;

/** Which people live in which cell of a coarse map. Made once, shared by every Earth. */
export class Census {
  private country: Uint8Array;
  private cell: Uint32Array;
  private weight: Float32Array;
  readonly total: number;
  /** Numbers of the countries next to each one. */
  readonly next: Set<number>[];

  constructor(readonly data: EarthData, readonly ids: Uint8Array, town: (i: number) => number) {
    this.next = Array.from({ length: data.countries.length + 1 }, () => new Set<number>());
    const pairs = new Map<number, number>(), sums = new Float64Array(data.countries.length + 1), k = WIDE / GRID;
    for (let y = 0; y < WIDE / 2; y++) {
      const w = Math.sin(((y + 0.5) / (WIDE / 2)) * Math.PI);
      for (let x = 0; x < WIDE; x++) {
        const id = ids[y * WIDE + x];
        if (!id || id >= sums.length) continue;
        for (const o of [ids[y * WIDE + ((x + 1) % WIDE)], y + 1 < WIDE / 2 ? ids[(y + 1) * WIDE + x] : 0]) if (o && o !== id && o < sums.length) { this.next[id].add(o); this.next[o].add(id); }
        const v = (town(y * WIDE + x) + RURAL) * w, key = id * 1e6 + Math.floor(y / k) * GRID + Math.floor(x / k);
        pairs.set(key, (pairs.get(key) ?? 0) + v); sums[id] += v;
      }
    }
    this.country = new Uint8Array(pairs.size); this.cell = new Uint32Array(pairs.size); this.weight = new Float32Array(pairs.size);
    let i = 0;
    for (const [key, v] of pairs) { const id = Math.floor(key / 1e6); this.country[i] = id; this.cell[i] = key % 1e6; this.weight[i++] = v / sums[id]; }
    this.total = data.countries.reduce((s, c) => s + c.people, 0);
  }

  /** People per country, from the share that is left in every cell (128 is all of them), less those who died of a disease (a share) or in a city (a number). Index 0 is the whole world. */
  count(left: Uint8Array, sick?: ArrayLike<number>, struck?: Map<number, number>): Float64Array {
    const now = new Float64Array(this.data.countries.length + 1);
    for (let i = 0; i < this.cell.length; i++) now[this.country[i]] += this.weight[i] * left[this.cell[i] * 4];
    for (const c of this.data.countries) { const share = now[c.id] / 128; now[c.id] = Math.max(0, Math.round((c.people * (Math.abs(share - 1) < 0.03 ? 1 : share) - (struck?.get(c.id) ?? 0)) * (1 - (sick?.[c.id] ?? 0)))); now[0] += now[c.id]; }
    return now;
  }

  /** The country at a place, or undefined at sea. */
  at(v: V3): Country | undefined {
    const [lon, lat] = lonLat(v), x = Math.floor((0.5 - lon / 360) * WIDE) % WIDE, y = Math.min(WIDE / 2 - 1, Math.floor(((90 - lat) / 180) * (WIDE / 2)));
    return this.data.countries[this.ids[y * WIDE + ((x + WIDE) % WIDE)] - 1];
  }
}

/** The cell of the coarse map that a place falls in. */
export const cellOf = (lon: number, lat: number) => Math.min(GRID / 2 - 1, Math.floor(((90 - lat) / 180) * (GRID / 2))) * GRID + ((Math.floor((0.5 - lon / 360) * GRID) % GRID) + GRID) % GRID;

/** Water at which the sea stands where it does today. */
export const TODAY = 0.55;
const COAST = 0.012, TALL = 0.62, HIGH = 8800;
/** How far the sea has risen or fallen on the real Earth, in metres. */
export function seaMetres(water: number): number {
  const d = (water - TODAY) * 0.85, k = Math.abs(d);
  const m = k < COAST ? (k / COAST) * 2 : 2 + HIGH * ((k - COAST) / TALL) ** (4 / 3);
  return Math.sign(d) * m;
}
/** The amount of water that puts the sea at a height in metres. */
export function waterAt(metres: number): number {
  const m = Math.abs(metres), k = m < 2 ? (m / 2) * COAST : COAST + TALL * ((m - 2) / HIGH) ** 0.75;
  return TODAY + (Math.sign(metres) * k) / 0.85;
}

export function headcount(n: number): string {
  if (n < 1) return 'nobody';
  if (n < 1000) return String(Math.round(n));
  if (n < 1e6) return `${Math.round(n / 1000).toLocaleString('en')} thousand`;
  if (n < 1e9) return `${(n / 1e6).toFixed(n < 1e7 ? 1 : 0)} million`;
  return `${(n / 1e9).toFixed(2)} billion`;
}
