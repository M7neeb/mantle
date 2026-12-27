import { headcount, type City, type Country } from '../sim/nations';

export interface Story { id: number; time: number; text: string; sort: 'war' | 'nature' | 'health' | 'space' | 'daily'; country?: number; city?: number; big: boolean }

/** One trip of the Earth around the Sun takes this long in the game, so that is a year. */
export const YEAR = 324;
export const DAYS = 365.25 / YEAR;
const START = Date.UTC(2027, 0, 1);
export const dateAt = (time: number) => new Date(START + time * DAYS * 864e5);
export const dateText = (time: number) => dateAt(time).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

const any = <T>(l: T[]): T => l[Math.floor(Math.random() * l.length)];
/** 'the Netherlands', but 'France'. */
export const the = (n: string) => (/^(United|Netherlands|Philippines|Bahamas|Maldives|Gambia|Central African|DR Congo|Dominican Rep|Czech Rep|Marshall|Solomon|Falkland|Cayman|British|Isle|Faroe|Cook|Turks|U\.S\.)/.test(n) ? `the ${n}` : n);
export const The = (n: string) => { const t = the(n); return t.charAt(0).toUpperCase() + t.slice(1); };

/** Watches the world and writes down what is worth telling. */
export class Newsroom {
  stories: Story[] = [];
  private next = 1;
  private said = new Set<string>();
  private quietAt = 6;
  private base?: number;
  constructor(private heard: (s: Story) => void) {}

  tell(time: number, text: string, sort: Story['sort'], more: Partial<Story> = {}): void {
    const s: Story = { id: this.next++, time, text, sort, big: false, ...more };
    this.stories = [s, ...this.stories].slice(0, 90);
    this.quietAt = time + 16;
    this.heard(s);
  }
  /** The same thing is news only once. */
  once(key: string, time: number, text: string, sort: Story['sort'], more: Partial<Story> = {}): void { if (this.said.has(key)) return; this.said.add(key); this.tell(time, text, sort, more); }
  cut(time: number): void { this.stories = this.stories.filter((s) => s.time <= time); this.quietAt = Math.min(this.quietAt, time + 10); this.said.clear(); }
  clear(): void { this.base = undefined; this.stories = []; this.said.clear(); this.quietAt = 6; }

  /** A city was hit from close by. */
  struck(time: number, city: City, index: number, country: Country | undefined, what: string, dead: number, share: number): void {
    const n = headcount(dead), at = { city: index, country: country?.id, big: dead > 10_000 };
    const nuclear = !['quake', 'twister', 'flood', 'meteor', 'ray'].includes(what);
    if (what === 'quake') this.tell(time, any([`Earthquake of magnitude 8 levels parts of ${city.name}. At least ${n} dead`, `The ground opens under ${city.name}: ${n} dead, and the aftershocks go on`]), 'nature', at);
    else if (what === 'twister') this.tell(time, `Tornado cuts a path through ${city.name}, ${n} dead`, 'nature', at);
    else if (what === 'flood') this.tell(time, `${city.name} is under water. Boats go down the main streets`, 'nature', at);
    else if (what === 'meteor') this.tell(time, `Meteor falls on ${city.name}. ${n} dead, and a hole you can see from orbit`, 'space', at);
    else if (what === 'ray') this.tell(time, `A ship as wide as a town hung over ${city.name} for a minute. Then the city was gone`, 'space', at);
    else this.tell(time, any([`${what} dropped on ${city.name}. First count: ${n} dead`, `${city.name} hit by a nuclear bomb, ${n} dead`, `Nobody answers in ${city.name}. ${n} feared dead after a nuclear strike`]), 'war', at);
    if (share > 0.9) this.once(`city${index}`, time, `${city.name} no longer exists`, nuclear ? 'war' : 'nature', at);
    if (nuclear && country) this.once(`war${country.id}`, time, any([`${The(country.name)} declares a state of emergency`, `Three days of mourning in ${the(country.name)}`, `${country.capital || country.name} demands to know who did this`]), 'war', { country: country.id });
  }

  /** Looks at the state of the Earth. Called about once a second. */
  watch(time: number, o: { countries: Country[]; cities: City[]; now: ArrayLike<number>; sea: number; temp: number; dust: number }): void {
    let was = 0; for (const c of o.countries) was += c.people;
    this.base ??= was - o.now[0];
    // Small shifts in the count are no news, and neither is what had happened before this paper began.
    const lost = was - o.now[0], share = lost / was, fresh = lost - this.base, steps: [number, string][] = [[1e6, 'A million people have died'], [1e7, 'Ten million dead. There are no words left for it'], [1e8, 'A hundred million dead'], [1e9, 'One in eight people on Earth is dead']], top = steps.filter(([n]) => fresh > n * 1.05).at(-1);
    if (top) { this.once(`lost${top[0]}`, time, top[1], 'daily', { big: true }); for (const [n] of steps) if (n <= top[0]) this.said.add(`lost${n}`); }
    if (share > 0.5) this.once('half', time, 'Half of all people are gone', 'daily', { big: true });
    if (share > 0.9) this.once('ninety', time, 'Fewer than one in ten are left. This paper will come out as long as it can', 'daily', { big: true });
    let told = 0;
    for (const c of o.countries) {
      if (c.people < 200_000 || told > 1) continue;
      const left = o.now[c.id] / c.people, k = `c${c.id}`;
      if (left < 0.01 && !this.said.has(`${k}gone`)) { this.said.add(`${k}half`); told++; this.once(`${k}gone`, time, any([`Nobody is left in ${the(c.name)}`, `${The(c.name)} has fallen silent`]), 'daily', { country: c.id, big: true }); }
      else if (left < 0.5 && !this.said.has(`${k}half`)) { told++; this.once(`${k}half`, time, any([`${The(c.name)} has lost half its people`, `Every second person in ${the(c.name)} is dead`]), 'daily', { country: c.id, big: c.people > 2e7 }); }
    }
    for (const [m, t] of [[3, 'The sea has risen three metres. Beaches are gone from Bali to Brighton'], [15, 'Sea up fifteen metres: harbours move inland'], [50, 'Sea up fifty metres. Maps are being redrawn'], [300, 'The sea keeps climbing. People take to the mountains']] as [number, string][]) if (o.sea > m) this.once(`sea${m}`, time, t, 'nature', { big: m > 10 });
    if (o.sea < -30) this.once('low', time, 'The sea draws back. You can walk from France to England', 'nature');
    if (o.temp > 19) this.once('warm', time, 'Hottest year since anyone began to measure', 'nature'); if (o.temp > 28) this.once('hot', time, 'Harvests fail around the equator', 'nature', { big: true }); if (o.temp > 60) this.once('boil', time, 'Rivers run dry and forests burn on every continent', 'nature', { big: true });
    if (o.temp < 8) this.once('cool', time, 'Snow in Cairo for the third week', 'nature'); if (o.temp < -4) this.once('frozen', time, 'Ice grows down from both poles', 'nature', { big: true });
    if (o.dust > 0.45) this.once('dust', time, 'Ash hides the sun. Noon looks like evening', 'nature', { big: true });
    if (time > this.quietAt) this.quiet(time, o.countries, o.cities, share);
  }

  /** On slow days there is still a paper to fill. */
  private quiet(time: number, countries: Country[], cities: City[], share: number): void {
    const i = Math.floor(Math.random() * 260), city = cities[i], c = countries[Math.floor(Math.random() * 90)], month = dateAt(time).getUTCMonth(), born = countries.reduce((s, o) => s + (o.people * (o.births ?? 18)) / 1000 / 365, 0) * (1 - share);
    if (share > 0.6) { this.tell(time, any(['Wolves are seen in empty suburbs', `A radio station near ${city.name} still plays music at night`, 'A ship without a crew drifts into harbour', 'Survivors plant wheat on a football field']), 'daily'); return; }
    const l: [string, Partial<Story>][] = [
      [`About ${headcount(born)} children were born today`, {}],
      [`${city.name} opens a new metro line, two years late`, { city: i }],
      [`Power cut in ${city.name} ends after four hours`, { city: i }],
      [`Farmers in ${the(c.name)} expect a good ${month > 2 && month < 9 ? 'summer' : 'winter'}`, { country: c.id }],
      [`Stray goat stops traffic in ${city.name} for an hour`, { city: i }],
      [`${city.name} plants ten thousand trees`, { city: i }],
      [`${The(c.name)} wins at home and the streets fill up`, { country: c.id }],
      ['Astronomers find another planet that is too hot to live on', {}],
      [`Rents in ${city.name} go up again`, { city: i }],
      [`Old bridge in ${city.name} gets a new coat of paint`, { city: i }],
    ];
    if (c.life) l.push([`People in ${the(c.name)} live ${c.life.toFixed(0)} years on average, says a new count`, { country: c.id }]);
    const [text, more] = any(l);
    this.tell(time, text, 'daily', more);
  }
}
