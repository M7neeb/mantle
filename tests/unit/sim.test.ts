import { describe, expect, it } from 'vitest';
import { makeBody } from '../../src/sim/body';
import { History } from '../../src/sim/history';
import { launchRate, live, peopleText } from '../../src/sim/society';
import { homeSystem, lastLight, place, STARTS, twinStars } from '../../src/sim/system';
import { add, len, mul, onSphere, random, sub, toLocal, toWorld, type V3 } from '../../src/sim/vec';
import { World } from '../../src/sim/world';

const run = (w: World, seconds: number, dt = 1 / 60) => { for (let i = 0; i < seconds / dt; i++) w.step(dt); };
const none = { city: 0, forest: 0, ice: 0, plague: 0, molten: 0 };

describe('gravity', () => {
  it.each([['home', homeSystem], ['twins', twinStars], ['hole', lastLight]])('the %s system holds together for half an hour', (_n, make) => {
    const w = make(), n = w.bodies.length;
    run(w, 1800);
    expect(w.events).toEqual([]);
    expect(w.bodies.length).toBe(n);
    for (const b of w.bodies) expect(len(b.pos)).toBeLessThan(700);
  });
  it('keeps the moon with its planet', () => {
    const w = homeSystem(), moon = w.bodies.find((b) => b.name === 'Pip')!, home = w.bodies.find((b) => b.name === 'Tellara')!;
    for (let i = 0; i < 30; i++) { run(w, 30); expect(len(sub(moon.pos, home.pos))).toBeGreaterThan(4); expect(len(sub(moon.pos, home.pos))).toBeLessThan(8); }
  });
  it('keeps the total momentum', () => {
    const w = homeSystem(), sum = () => w.bodies.reduce<V3>((s, b) => add(s, mul(b.vel, b.mass)), [0, 0, 0]), before = sum();
    run(w, 60);
    expect(len(sub(sum(), before))).toBeLessThan(1e-3);
  });
  it('does nothing in empty space and copes with forty bodies', () => {
    const w = new World();
    run(w, 1);
    expect(w.bodies).toEqual([]);
    expect(w.orbitVelocity([1, 0, 0])).toEqual([0, 0, 0]);
    place(w, 'star', [0, 0, 0]);
    for (let i = 0; i < 40; i++) place(w, 'rock', [60 + i * 12, 0, 0]);
    const t = performance.now();
    run(w, 5);
    expect((performance.now() - t) / 300).toBeLessThan(4);
    expect(new Set(w.bodies.map((b) => b.name)).size).toBe(w.bodies.length);
    for (const b of w.bodies) expect(b.pos.every(Number.isFinite)).toBe(true);
  });
  it('gives a new body near a planet an orbit around that planet, not the star', () => {
    const w = homeSystem(), home = w.bodies.find((b) => b.name === 'Tellara')!;
    expect(w.ruler(add(home.pos, [4.5, 0, 0]))?.name).toBe('Tellara');
    expect(w.ruler([80, 0, 0])?.name).toBe('Sol');
  });
});

describe('hits', () => {
  const pair = (m: number, r: number) => {
    const w = new World(), big = w.add(makeBody('rock', { name: 'Big' })), small = w.add(makeBody('rock', { name: 'Small', mass: m, radius: r, pos: [9, 0, 0], vel: [-4, 0, 0] }));
    run(w, 4);
    return { w, big, small };
  };
  it('two equal worlds both break, each once', () => {
    const { w } = pair(2, 2);
    expect(w.bodies).toEqual([]);
    expect(w.events.filter((e) => e.type === 'shatter').map((e) => e.body.name).sort()).toEqual(['Big', 'Small']);
  });
  it('a middling one melts the larger', () => {
    const { w, big } = pair(0.4, 1);
    expect(w.bodies).toEqual([big]);
    expect(w.events.filter((e) => e.type === 'melt').length).toBe(1);
    expect(big.integrity).toBeLessThan(0.8);
  });
  it('a small one leaves a hole', () => {
    const { w, big } = pair(0.04, 0.5);
    expect(w.bodies).toEqual([big]);
    expect(w.events.filter((e) => e.type === 'impact' && e.kind === 'body').length).toBe(1);
  });
  it('a fast rock cannot jump over a small moon', () => {
    const w = new World();
    w.add(makeBody('rock', { radius: 0.3, mass: 0.01 }));
    w.throwRock([20, 0, 0], [-90, 0, 0], 0.05, 'asteroid');
    run(w, 1);
    expect(w.events.length).toBe(1);
    expect(w.rocks.length).toBe(0);
  });
  it('a hole and a star swallow what falls in, and a small hole swallows a heavier star', () => {
    const w = new World(), hole = w.add(makeBody('hole', { mass: 100, radius: 2 })), mass = hole.mass;
    w.add(makeBody('star', { mass: 900, radius: 8, pos: [6, 0, 0] }));
    w.step();
    expect(w.bodies).toEqual([hole]);
    expect(hole.mass).toBe(mass + 900);
  });
  it('a moon left too close becomes a ring', () => {
    const w = new World(), lord = w.add(makeBody('gas', { pos: [0, 0, 0] }));
    place(w, 'rock', [7.2, 0, 0], { moon: true, radius: 0.6, mass: 0.05 });
    run(w, 6);
    expect(w.bodies).toEqual([lord]);
    expect(lord.ring).toBeGreaterThan(0.4);
  });
  it('a supernova burns the near, spares the far, and leaves something', () => {
    const w = homeSystem(), rest = w.supernova(w.bodies[0]);
    expect(w.bodies).toContain(rest);
    expect(w.bodies.some((b) => b.name === 'Brannoc')).toBe(false);
    expect(w.bodies.some((b) => b.name === 'Veld')).toBe(true);
  });
  it('damage to a body that is already gone does nothing', () => {
    const w = new World(), b = w.add(makeBody('rock'));
    w.hurt(b, 2, [1, 0, 0]);
    w.hurt(b, 2, [1, 0, 0]);
    expect(w.events.filter((e) => e.type === 'shatter').length).toBe(1);
  });
});

describe('climate and people', () => {
  it('is mild at home, and freezes far out', () => {
    const w = homeSystem(), home = w.bodies.find((b) => b.name === 'Tellara')!;
    expect(home.temp).toBeGreaterThan(5); expect(home.temp).toBeLessThan(25);
    home.pos = [900, 0, 0]; home.vel = [0, 0, 0];
    run(w, 60);
    expect(home.temp).toBeLessThan(-100);
  });
  it('people come with cities, launch when they know how, and go when the cities go', () => {
    const b = makeBody('rock');
    for (let i = 0; i < 400; i++) live(b, { ...none, city: 0.06 }, 1);
    expect(b.people).toBeGreaterThan(4);
    expect(launchRate(b)).toBeGreaterThan(0);
    for (let i = 0; i < 60; i++) live(b, none, 1);
    expect(b.people).toBe(0);
    expect(launchRate(b)).toBe(0);
    expect(peopleText(b.people)).toBe('Nobody');
  });
});

describe('time', () => {
  it('goes back to exactly what was, past a birth and a death', () => {
    const w = homeSystem(), h = new History();
    const go = (s: number) => { for (let i = 0; i < s * 60; i++) { w.step(); h.record(w.time, () => w.snapshot()); } };
    go(5);
    const then = structuredClone(w.snapshot()), n = w.bodies.length, t = w.time;
    h.frames.push(w.snapshot());
    const extra = place(w, 'rock', [70, 0, 0]);
    w.breakUp(w.bodies.find((b) => b.name === 'Oshun')!, [1, 0, 0], 1);
    go(5);
    expect(w.bodies).toContain(extra);
    w.restore(h.at(t)!);
    expect(w.bodies.length).toBe(n);
    expect(w.bodies.map((b) => b.pos)).toEqual(then.bodies.map((b) => b.pos));
    expect(w.rocks.length).toBe(0);
    h.cut(w.time);
    expect(h.end).toBeLessThanOrEqual(t);
  });
  it('keeps a minute, no more', () => {
    const w = new World(), h = new History();
    for (let i = 0; i < 90 * 60; i++) { w.step(); h.record(w.time, () => w.snapshot()); }
    expect(h.end - h.start).toBeLessThanOrEqual(60);
    expect(h.end - h.start).toBeGreaterThan(59);
    expect(new History().at(3)).toBeUndefined();
  });
  it('rocks come back whole', () => {
    const w = new World();
    w.throwRock([1, 2, 3], [4, 5, 6], 0.25, 'comet', 0.5);
    const f = w.snapshot(), v = new World();
    v.restore(f);
    expect(v.rocks[0]).toMatchObject({ pos: [1, 2, 3], vel: [4, 5, 6], size: 0.25, kind: 'comet', heat: 0.5 });
  });
});

it('turns places on the globe there and back', () => {
  const rnd = random(5);
  for (let i = 0; i < 20; i++) { const v = onSphere(rnd), b = toLocal(toWorld(v, 0.4, 2.1), 0.4, 2.1); expect(len(sub(v, b))).toBeLessThan(1e-9); }
});
it('every start can be made', () => { for (const s of STARTS) expect(s.make().bodies.length).toBeGreaterThanOrEqual(0); });

describe('laws that can be changed', () => {
  it('twice the gravity pulls twice as hard, and round orbits stay round', () => {
    const w = homeSystem(), at: V3 = [80, 0, 0], once = len(w.pull(at)); w.rules.gravity = 2; expect(len(w.pull(at))).toBeCloseTo(once * 2, 9);
    w.roundAll(); const n = w.bodies.length; run(w, 600); expect(w.bodies.length).toBe(n); expect(w.events).toEqual([]);
  });
  it('without collisions two worlds pass through each other, without tides a moon stays whole', () => {
    const w = new World(); w.rules.collide = false; w.add(makeBody('rock', { name: 'Big' })); w.add(makeBody('rock', { name: 'Small', mass: 2, radius: 2, pos: [9, 0, 0], vel: [-4, 0, 0] }));
    run(w, 4); expect(w.bodies.length).toBe(2);
    const v = new World(); v.rules.tides = false; const lord = v.add(makeBody('gas', { pos: [0, 0, 0] })); place(v, 'rock', [7.2, 0, 0], { moon: true, radius: 0.6, mass: 0.05 }); run(v, 6); expect(v.bodies.length).toBe(2); expect(lord.ring).toBe(0);
  });
  it('debris lasts as long as asked, and the laws come back after going back in time', () => {
    const w = new World(); w.rules.debris = 5; w.throwRock([100, 0, 0], [0, 0, 0], 0.1, 'debris'); run(w, 6); expect(w.rocks.length).toBe(0);
    w.rules.gravity = 3; const f = w.snapshot(); w.rules.gravity = 1; w.restore(f); expect(w.rules.gravity).toBe(3);
    w.restore({ time: 0, bodies: [], rocks: new Float32Array(0) }); expect(w.rules).toEqual({ gravity: 1, collide: true, tides: true, debris: 150 });
  });
});
