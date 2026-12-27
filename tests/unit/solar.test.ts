import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { Fleet } from '../../src/game/fleet';
import { SCENARIOS } from '../../src/game/scenarios';
import { TASKS } from '../../src/game/tasks';
import { TOOLS } from '../../src/game/tools';
import { unpack } from '../../src/render/atlas';
import { makeBody } from '../../src/sim/body';
import { Census, GRID, headcount, lonLat, placeAt, readEarth, seaMetres, waterAt, WIDE } from '../../src/sim/nations';
import { FACTS, solarSystem } from '../../src/sim/solar';
import { len, sub } from '../../src/sim/vec';
import { World } from '../../src/sim/world';
import { ICONS } from '../../src/ui/icons';

const file = (n: string) => readFileSync(new URL(`../../public/maps/${n}`, import.meta.url));

describe('the solar system', () => {
  it('holds together for half an hour, moons included', () => {
    const w = solarSystem(), names = w.bodies.map((b) => b.name), moons = w.bodies.filter((b) => b.moon && !b.comet).map((b) => ({ b, lord: w.ruler(b.pos, b)! }));
    expect(moons.map((m) => `${m.b.name} ${m.lord.name}`)).toContain('Moon Earth');
    for (let i = 0; i < 1800 * 60; i++) w.step();
    expect(w.events).toEqual([]);
    expect(w.bodies.map((b) => b.name)).toEqual(names);
    for (const m of moons) expect(w.ruler(m.b.pos, m.b)?.name, m.b.name).toBe(m.lord.name);
  }, 60_000);
  it('has the climate of the real one', () => {
    const t = Object.fromEntries(solarSystem().bodies.map((b) => [b.name, b.temp]));
    expect(t.Earth).toBeGreaterThan(12); expect(t.Earth).toBeLessThan(17);
    expect(Math.abs(t.Venus - 464)).toBeLessThan(15); expect(Math.abs(t.Mars + 63)).toBeLessThan(12); expect(t.Pluto).toBeLessThan(-190);
  });
  it('knows something about every world in it', () => { for (const b of solarSystem().bodies) expect(FACTS[b.name]?.length, b.name).toBeGreaterThan(1); });
});

describe('the Earth', () => {
  const map = unpack(gunzipSync(file('earth.bin'))), data = readEarth(JSON.parse(file('earth.json').toString()), JSON.parse(file('people.json').toString())), ids = new Uint8Array(gunzipSync(file('countries.bin'))), census = new Census(data, ids, (i) => map.masks[1][i] / 248);
  const all = new Uint8Array(GRID * (GRID / 2) * 4).fill(128), by = (n: string) => data.countries.find((c) => c.name === n)!;
  it('has eight billion people, all of whom are counted', () => {
    const now = census.count(all);
    expect(now[0]).toBeGreaterThan(8.0e9); expect(now[0]).toBeLessThan(8.4e9);
    for (const c of data.countries) expect(now[c.id], c.name).toBe(c.people);
  });
  it('finds the country at a place, and none at sea', () => {
    for (const [n, lon, lat] of [['France', 2.3, 46.5], ['Brazil', -50, -10], ['Pakistan', 72, 31], ['Australia', 134, -25], ['Japan', 138.5, 36]] as [string, number, number][]) expect(census.at(placeAt(lon, lat))?.name).toBe(n);
    expect(census.at(placeAt(-40, 30))).toBeUndefined(); expect(census.at(placeAt(180, 0))).toBeUndefined();
    expect(lonLat(placeAt(-73, 41)).map(Math.round)).toEqual([-73, 41]);
  });
  it('only takes people from the country that is hit', () => {
    const left = all.slice(), c = by('Japan');
    for (let i = 0; i < left.length / 4; i++) { const x = (i % GRID) * 4 + 1, y = Math.floor(i / GRID) * 4 + 1; if ([0, 1, 2].some((k) => ids[(y + k) * WIDE + x + k] === c.id)) left[i * 4] = 0; }
    const now = census.count(left);
    expect(now[c.id]).toBeLessThan(c.people * 0.3); expect(now[by('Brazil').id]).toBe(by('Brazil').people);
  });
  it('reads every city on dry land, in a country', () => {
    expect(data.cities.length).toBeGreaterThan(150);
    for (const c of data.cities) expect(c.country, c.name).toBeGreaterThan(0);
  });
  it('turns water into metres of sea and back', () => {
    expect(seaMetres(0.55)).toBe(0);
    for (const m of [-120, -5, 1, 70, 900]) expect(seaMetres(waterAt(m))).toBeCloseTo(m, 3);
    expect(headcount(0)).toBe('nobody'); expect(headcount(1.42e9)).toBe('1.42 billion');
  });
  it('refuses a map that is cut short', () => { expect(() => unpack(new Uint8Array(777))).toThrow(); });
});

describe('shields and visitors', () => {
  it('a shield stops a rock, wears down, and lets one through when it is gone', () => {
    const w = new World(), b = w.add(makeBody('rock', { shield: 0.5 }));
    let blocked = 0, hits = 0;
    for (let i = 0; i < 6; i++) { w.throwRock([20, 0, 0], [-30, 0, 0], 0.3, 'asteroid'); for (let k = 0; k < 90; k++) w.step(); for (const e of w.events.splice(0)) { if (e.type === 'blocked') blocked++; if (e.type === 'impact') hits++; } }
    expect(blocked).toBeGreaterThan(1); expect(hits).toBe(6 - blocked); expect(hits).toBeGreaterThan(0); expect(b.shield).toBe(0);
  });
  it('mirrors make the planets colder', () => {
    const w = solarSystem(), earth = w.bodies.find((b) => b.name === 'Earth')!, before = w.balance(earth);
    w.bodies[0].belts = [...w.bodies[0].belts, { kind: 'mirrors', r: 24, wide: 1, count: 1, seed: 1 }];
    expect(w.balance(earth)).toBeLessThan(before - 5);
  });
  it('visitors come, move without jumps, leave, and fly again after going back', () => {
    const f = new Fleet(1, 10, 3, [placeAt(0, 50), placeAt(120, 30), placeAt(-60, -20)]);
    for (let i = 0; i < 3; i++) {
      let was = f.place(i, 10.001);
      for (let t = 10; t < 10 + f.length + 3; t += 0.02) { const p = f.place(i, t); if (p && was) expect(len(sub(p.at, was.at)) + Math.abs(p.high - was.high)).toBeLessThan(0.2); was = p; }
      expect(was).toBeNull();
    }
    f.ships[0].fell = 20; f.forget(15); expect(f.ships[0].fell).toBeNull();
    f.ships[0].fell = 14; f.forget(15); expect(f.ships[0].fell).toBe(14);
  });
  it('what a save from before does not have is filled in', () => {
    const w = new World(), old = makeBody('rock') as unknown as Record<string, unknown>;
    for (const k of ['belts', 'storms', 'waves', 'shield', 'cloudy']) delete old[k];
    w.restore({ time: 1, bodies: [old as never], rocks: new Float32Array(0) });
    expect(w.bodies[0]).toMatchObject({ belts: [], storms: [], waves: [], shield: 0, cloudy: 1 });
  });
});

it('every tool has a picture, and names are used once', () => {
  for (const t of TOOLS) expect(ICONS[t.id], t.id).toBeTruthy();
  for (const l of [TOOLS, TASKS, SCENARIOS]) expect(new Set(l.map((o) => o.id)).size).toBe(l.length);
});
