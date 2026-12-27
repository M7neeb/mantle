import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { Crowd, fromPath, pressure, reach, strength, WEAPONS } from '../../src/city/blast';
import { dateText, Newsroom, the, type Story } from '../../src/game/news';
import { Census, GRID, readEarth } from '../../src/sim/nations';
import { begin, buy, canBuy, pass, tally, TRAITS, type Outbreak } from '../../src/sim/outbreak';
import { random } from '../../src/sim/vec';
import { solarSystem } from '../../src/sim/solar';
import { World } from '../../src/sim/world';

const file = (n: string) => readFileSync(new URL(`../../public/maps/${n}`, import.meta.url));
const earth = readEarth(JSON.parse(file('earth.json').toString()), JSON.parse(file('people.json').toString())), census = new Census(earth, new Uint8Array(gunzipSync(file('countries.bin'))), () => 0);
const bomb = (id: string) => WEAPONS.find((w) => w.id === id)!.kt;

describe('bombs', () => {
  it('reach as far as the real ones did', () => {
    const boy = reach(bomb('littleboy')), tsar = reach(bomb('tsar'));
    expect(boy.houses).toBeGreaterThan(1.4); expect(boy.houses).toBeLessThan(2);
    expect(boy.burns).toBeGreaterThan(1.6); expect(boy.burns).toBeLessThan(2.3);
    expect(tsar.fireball).toBeGreaterThan(3); expect(tsar.fireball).toBeLessThan(5.5); expect(tsar.cloud).toBeGreaterThan(45); expect(tsar.cloud).toBeLessThan(70);
    expect(pressure(boy.houses, 15)).toBeCloseTo(5, 5); expect(pressure(boy.glass, 15)).toBeCloseTo(1, 1);
    expect([strength(0.02), strength(21), strength(50000)]).toEqual(['20 tons', '21 kilotons', '50 megatons']);
  });
  it('Little Boy kills about as many in Hiroshima as it did', () => {
    const r = new Crowd(2_045_000).strike({ kind: 'blast', x: 0, z: 0, kt: 15 });
    expect(r.dead).toBeGreaterThan(70_000); expect(r.dead).toBeLessThan(166_000); expect(r.hurt).toBeGreaterThan(r.dead * 0.5);
  });
  it('nobody dies twice, and a larger bomb is never kinder', () => {
    const c = new Crowd(5e6); let dead = 0;
    for (let i = 0; i < 6; i++) { const r = c.strike({ kind: 'blast', x: 1, z: -1, kt: 800 }); dead += r.dead; expect(r.dead).toBeGreaterThanOrEqual(0); expect(r.hurt).toBeGreaterThanOrEqual(0); }
    expect(dead + c.alive).toBeCloseTo(5e6, 0); expect(c.hurt).toBeLessThanOrEqual(c.alive);
    let was = 0; for (const w of WEAPONS.filter((o) => o.kt).sort((a, b) => a.kt - b.kt)) { const n = new Crowd(5e6).strike({ kind: 'blast', x: 0, z: 0, kt: w.kt }).dead; expect(n, w.name).toBeGreaterThan(was); was = n; }
  });
  it('a tornado only harms its path, water only what is under it, and a village can be hit too', () => {
    const b = { kind: 'twister' as const, x: -4, z: 0, kt: 0, dx: 1, dz: 0 };
    expect(fromPath(b, 0, 0)).toBe(0); expect(fromPath(b, 0, 3)).toBe(3); expect(fromPath(b, -9, 0)).toBe(5);
    expect(new Crowd(1e6).strike(b).dead).toBeGreaterThan(100); expect(new Crowd(1e6).drown(() => -3).dead).toBe(0); expect(new Crowd(1e6).drown(() => 20).dead).toBeGreaterThan(1e5);
    expect(new Crowd(6000).strike({ kind: 'blast', x: 0, z: 0, kt: 15 }).dead).toBeGreaterThan(3000);
  });
});

describe('figures', () => {
  it('knows thousands of cities and how people live', () => {
    expect(earth.cities.length).toBeGreaterThan(6000);
    for (const [name, country] of [['Lahore', 'Pakistan'], ['Karachi', 'Pakistan'], ['Hiroshima', 'Japan'], ['Lagos', 'Nigeria'], ['Paris', 'France']]) { const c = earth.cities.find((o) => o.name === name)!; expect(earth.countries[c.country - 1].name).toBe(country); }
    const japan = earth.countries.find((c) => c.name === 'Japan')!; expect(japan.life).toBeGreaterThan(80); expect(japan.old).toBeGreaterThan(25);
    expect(earth.countries.filter((c) => c.births !== undefined).length).toBeGreaterThan(200);
    for (let i = 1; i < earth.cities.length; i++) expect(earth.cities[i].people).toBeLessThanOrEqual(earth.cities[i - 1].people);
  });
  it('takes the dead of a city and of a disease from the right country', () => {
    const all = new Uint8Array(GRID * (GRID / 2) * 4).fill(128), id = earth.countries.find((c) => c.name === 'Peru')!.id, sick = new Float32Array(earth.countries.length + 1), p = earth.countries[id - 1].people; sick[id] = 0.5;
    expect(census.count(all, undefined, new Map([[id, 1e6]]))[id]).toBe(p - 1e6);
    expect(census.count(all, sick, new Map([[id, 1e6]]))[id]).toBe(Math.round((p - 1e6) / 2)); expect(census.count(all, sick)[1]).toBe(earth.countries[0].people);
  });
  it('knows who lives next to whom', () => { const by = (n: string) => earth.countries.find((c) => c.name === n)!.id; expect(census.next[by('France')].has(by('Spain'))).toBe(true); expect(census.next[by('France')].has(by('Japan'))).toBe(false); });
});

describe('outbreak', () => {
  const run = (order: string[], days = 1100) => { const r = random(7), q = [...order]; let o = begin('Test', 2, earth.countries.length); for (let d = 0; d < days && !o.over; d++) { while (q[0] && canBuy(o, TRAITS.find((t) => t.id === q[0])!)) o = buy(o, q.shift()!); o = pass(o, earth.countries, census.next, 1, r); } return o; };
  const sane = (o: Outbreak) => { for (let i = 0; i < o.ill.length; i++) { expect(o.ill[i]).toBeGreaterThanOrEqual(0); expect(o.dead[i]).toBeGreaterThanOrEqual(0); expect(o.ill[i] + o.dead[i]).toBeLessThanOrEqual(1.0001); } };
  it('a harmless one spreads and kills nobody', () => { const o = run([], 500), t = tally(o, earth.countries); sane(o); expect(t.dead).toBe(0); expect(t.countries).toBeGreaterThan(150); expect(o.known).toBe(false); });
  it('one that shows itself early is cured', () => { const o = run(['fever'], 1500); sane(o); expect(o.over).toBe('cured'); expect(tally(o, earth.countries).ill).toBeLessThan(1); });
  it('a patient player wins', () => { const o = run(['cough', 'planes', 'water', 'insects', 'cold', 'fever', 'lungs', 'drugs', 'change', 'failure', 'bleeding']); sane(o); expect(o.over).toBe('won'); });
  it('traits cost points, need the one before, and are bought once', () => {
    const o = { ...begin('x', 1, 5), points: 30 }; expect(buy(o, 'lungs')).toBe(o); const p = buy(o, 'fever'); expect(p.points).toBe(25); expect(buy(p, 'fever')).toBe(p); expect(buy(p, 'lungs').got).toEqual(['fever', 'lungs']); expect(buy({ ...p, points: 1 }, 'lungs').got).toEqual(['fever']);
  });
  it('is kept with the world and comes back when time is turned back', () => {
    const w = solarSystem(), e = w.bodies.find((b) => b.name === 'Earth')!; e.outbreak = begin('Test', 1, earth.countries.length); const then = w.snapshot();
    e.outbreak = pass(e.outbreak, earth.countries, census.next, 40, random(1)); e.strikes = [{ city: 3, dead: 5, hurt: 1, flood: 0, deeds: [] }];
    const v = new World(); v.restore(then); const b = v.bodies.find((o) => o.name === 'Earth')!; expect(b.outbreak!.day).toBe(0); expect(b.strikes).toEqual([]);
  });
});

describe('news', () => {
  const state = (lost: number) => ({ countries: earth.countries, cities: earth.cities, now: census.count(new Uint8Array(GRID * (GRID / 2) * 4).fill(Math.round(128 * (1 - lost)))), sea: 0, temp: 14, dust: 0 });
  it('stays calm on a calm day and still has something to say', () => {
    const got: Story[] = [], n = new Newsroom((s) => got.push(s)); for (let t = 0; t < 200; t++) n.watch(t, state(0));
    expect(got.length).toBeGreaterThan(6); expect(got.every((s) => s.sort === 'daily' && !s.big)).toBe(true); for (const s of got) expect(s.text).not.toMatch(/undefined|NaN/);
  });
  it('tells of a catastrophe once, with the largest number only', () => {
    const got: Story[] = [], n = new Newsroom((s) => got.push(s)); n.watch(1, state(0)); for (let t = 2; t < 12; t++) n.watch(t, state(0.3));
    expect(got.filter((s) => /people (have died|on Earth)|million dead/.test(s.text)).map((s) => s.text)).toEqual(['One in eight people on Earth is dead']);
  });
  it('forgets what had not happened yet', () => { const n = new Newsroom(() => {}); n.once('a', 5, 'A', 'war'); n.once('a', 6, 'A', 'war'); expect(n.stories.length).toBe(1); n.cut(2); expect(n.stories).toEqual([]); n.once('a', 7, 'A', 'war'); expect(n.stories.length).toBe(1); });
  it('writes dates and names as people do', () => { expect(dateText(0)).toBe('1 Jan 2027'); expect(dateText(324)).toBe('1 Jan 2028'); expect([the('Netherlands'), the('France'), the('United Kingdom')]).toEqual(['the Netherlands', 'France', 'the United Kingdom']); });
});
