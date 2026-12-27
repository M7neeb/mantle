/** What bombs and disasters do to a city. Lengths are in kilometres, yields in kilotons of TNT. */

export interface Weapon { id: string; name: string; group: 'bombs' | 'disasters'; kt: number; about: string; year?: string }

export const WEAPONS: Weapon[] = [
  { id: 'crockett', name: 'Davy Crockett', group: 'bombs', kt: 0.02, year: '1961', about: 'The smallest nuclear warhead ever fielded. Three soldiers fired it from a tripod.' },
  { id: 'littleboy', name: 'Little Boy', group: 'bombs', kt: 15, year: '1945', about: 'Dropped on Hiroshima on 6 August 1945.' },
  { id: 'fatman', name: 'Fat Man', group: 'bombs', kt: 21, year: '1945', about: 'Dropped on Nagasaki on 9 August 1945.' },
  { id: 'w76', name: 'W76', group: 'bombs', kt: 100, year: '1978', about: 'The warhead most common on American submarines.' },
  { id: 'topol', name: 'Topol', group: 'bombs', kt: 800, year: '1985', about: 'Carried by a Russian missile on a truck.' },
  { id: 'b83', name: 'B83', group: 'bombs', kt: 1200, year: '1983', about: 'The strongest bomb the United States still keeps.' },
  { id: 'bravo', name: 'Castle Bravo', group: 'bombs', kt: 15000, year: '1954', about: 'Tested at Bikini. It came out two and a half times stronger than planned.' },
  { id: 'tsar', name: 'Tsar Bomba', group: 'bombs', kt: 50000, year: '1961', about: 'The largest bomb ever set off. Windows broke 900 km away.' },
  { id: 'tsar100', name: 'Tsar, full power', group: 'bombs', kt: 100000, about: 'What it was built for. They halved it so the plane could get away.' },
  { id: 'meteor', name: 'Meteor', group: 'disasters', kt: 12000, about: 'As strong as the one that flattened the forest at Tunguska in 1908, but it reaches the ground.' },
  { id: 'quake', name: 'Earthquake', group: 'disasters', kt: 0, about: 'Magnitude 8, right under the city.' },
  { id: 'twister', name: 'Tornado', group: 'disasters', kt: 0, about: 'The strongest kind, F5. It crosses the city from where you tap.' },
  { id: 'flood', name: 'Flood', group: 'disasters', kt: 0, about: 'The water climbs 12 metres with every tap.' },
  { id: 'ray', name: 'Mothership', group: 'disasters', kt: 3000, about: 'They stop over the city and open the hatch.' },
];
export const weaponOf = (id: string) => WEAPONS.find((w) => w.id === id);

export interface Reach { fireball: number; heavy: number; houses: number; glass: number; burns: number; cloud: number }
const third = (kt: number) => Math.cbrt(kt);

/** Overpressure in psi at a distance, for a burst at the height that does most harm. */
export const pressure = (km: number, kt: number) => 5 * (Math.max(km, 1e-4) / third(kt) / 0.68) ** -1.66;
/** How far each effect reaches. */
export const reach = (kt: number): Reach => ({ fireball: 0.06 * kt ** 0.4, heavy: 0.295 * third(kt), houses: 0.68 * third(kt), glass: 1.79 * third(kt), burns: 0.63 * kt ** 0.41, cloud: 5.2 * kt ** 0.22 });

export interface Blow { kind: 'blast' | 'quake' | 'twister'; x: number; z: number; kt: number; /** Way of a tornado. */ dx?: number; dz?: number }
export const TWISTER = { long: 9, wide: 0.42 };

/** How far a place is from the path of a tornado. */
export function fromPath(b: Blow, x: number, z: number): number {
  const dx = b.dx ?? 1, dz = b.dz ?? 0, t = Math.max(0, Math.min(TWISTER.long, (x - b.x) * dx + (z - b.z) * dz));
  return Math.hypot(x - b.x - dx * t, z - b.z - dz * t);
}

/** Shares of the people at a place who die and who are hurt. */
export function harm(b: Blow, x: number, z: number): { dead: number; hurt: number } {
  if (b.kind === 'twister') { const d = fromPath(b, x, z) / TWISTER.wide; return d > 1 ? { dead: 0, hurt: 0 } : { dead: 0.03 * (1 - d), hurt: 0.22 * (1 - d) }; }
  const d = Math.hypot(x - b.x, z - b.z);
  if (b.kind === 'quake') { const k = Math.exp(-((d / 16) ** 2)); return { dead: 0.022 * k, hurt: 0.09 * k }; }
  const p = pressure(d, b.kt), burn = d < reach(b.kt).burns ? 1 - (d / reach(b.kt).burns) ** 2 : 0;
  const crushed = p > 20 ? 0.98 : p > 5 ? 0.5 + 0.48 * ((p - 5) / 15) : p > 2 ? 0.05 + 0.45 * ((p - 2) / 3) : p > 1 ? 0.05 * (p - 1) : 0;
  // A good half of the people are indoors or in a shadow when the flash comes.
  const dead = 1 - (1 - crushed) * (1 - burn * 0.35);
  return { dead, hurt: Math.min(1 - dead, (p > 1 ? 0.3 : p > 0.5 ? 0.06 : 0) + burn * 0.3) };
}

/** Where the people of a city are: most in the middle, thinning out. A bigger city is wider and denser. */
export const spread = (people: number) => 3.8 * (people / 1e6) ** 0.42;

const N = 72;
/** People of one city on a grid, so that a second bomb only finds who is left. */
export class Crowd {
  readonly half: number;
  private here: Float64Array;
  private hurtNow: Float64Array;
  readonly start: number;
  constructor(readonly people: number, share = 1) {
    const s = spread(people); this.half = s * 3.6;
    this.here = new Float64Array(N * N); this.hurtNow = new Float64Array(N * N);
    let sum = 0;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const [x, z] = this.at(i, j), d2 = (x * x + z * z) / (2 * s * s); sum += this.here[j * N + i] = Math.exp(-d2) + 0.12 * Math.exp(-d2 / 3); }
    this.start = people * share;
    for (let i = 0; i < this.here.length; i++) this.here[i] *= this.start / sum;
  }
  private at(i: number, j: number): [number, number] { return [((i + 0.5) / N * 2 - 1) * this.half, ((j + 0.5) / N * 2 - 1) * this.half]; }
  get alive(): number { return this.here.reduce((s, v) => s + v, 0); }
  get hurt(): number { return this.hurtNow.reduce((s, v) => s + v, 0); }

  /** Lets something happen and says how many it killed and hurt. */
  strike(b: Blow): { dead: number; hurt: number } {
    let dead = 0, hurt = 0;
    const cell = (this.half * 2) / N, fine = 4;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const k = j * N + i, n = this.here[k];
      if (n < 1e-6) continue;
      const [x, z] = this.at(i, j); let d = 0, h = 0;
      // Small bombs are smaller than a cell, so look at several places in it.
      for (let q = 0; q < fine; q++) for (let p = 0; p < fine; p++) { const o = harm(b, x + ((p + 0.5) / fine - 0.5) * cell, z + ((q + 0.5) / fine - 0.5) * cell); d += o.dead; h += o.hurt; }
      d /= fine * fine; h /= fine * fine;
      this.here[k] = n * (1 - d); dead += n * d;
      const was = this.hurtNow[k] * (1 - d), more = Math.max(0, Math.min(this.here[k] - was, n * h)); this.hurtNow[k] = was + more; hurt += more;
    }
    return { dead, hurt };
  }
  /** Water over a place: `under` says how deep it stands there, in metres. */
  drown(under: (x: number, z: number) => number): { dead: number; hurt: number } {
    let dead = 0;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const k = j * N + i, [x, z] = this.at(i, j), m = under(x, z), d = m > 1 ? Math.min(0.35, m * 0.012) : 0; dead += this.here[k] * d; this.here[k] *= 1 - d; }
    return { dead, hurt: 0 };
  }
}

export const strength = (kt: number) => (kt < 1 ? `${Math.round(kt * 1000)} tons` : kt < 1000 ? `${Math.round(kt)} kilotons` : `${Number((kt / 1000).toPrecision(3))} megatons`);
export const far = (km: number) => (km < 1 ? `${Math.round(km * 100) * 10} m` : `${km < 10 ? km.toFixed(1) : Math.round(km)} km`);
