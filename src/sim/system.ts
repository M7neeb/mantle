import { makeBody, nameFor, type Body, type Biome, type Kind } from './body';
import { add, mul, type V3 } from './vec';
import { solarSystem } from './solar';
import { World } from './world';

/** Puts a body on a circle around what rules at that place. */
export function place(world: World, kind: Kind, at: V3, over: Partial<Body> = {}): Body {
  const moon = over.moon ?? false;
  const body = makeBody(kind, { name: nameFor(kind, moon, world.bodies.map((b) => b.name)), ...over });
  body.pos = [...at];
  if (!over.vel) body.vel = world.orbitVelocity(at);
  return world.add(body);
}

/** Lets the whole system rest, so it does not wander off as one. */
export function settle(world: World): World {
  const mass = world.bodies.reduce((s, b) => s + b.mass, 0) || 1;
  const drift = world.bodies.reduce<V3>((s, b) => add(s, mul(b.vel, b.mass / mass)), [0, 0, 0]);
  for (const b of world.bodies) b.vel = add(b.vel, mul(drift, -1));
  return world;
}

const round = (r: number, a: number): V3 => [Math.cos(a) * r, 0, Math.sin(a) * r];

function planet(world: World, r: number, a: number, biome: Biome, over: Partial<Body> = {}): Body {
  return place(world, 'rock', round(r, a), { biome, ...over });
}

export function moonOf(world: World, lord: Body, r: number, a: number, over: Partial<Body> = {}): Body {
  const vel = add(lord.vel, mul([Math.sin(a), 0, -Math.cos(a)], Math.sqrt(lord.mass / r)));
  return place(world, 'rock', add(lord.pos, round(r, a)), { biome: 'bare', moon: true, mass: lord.mass * 0.02, radius: lord.radius * 0.26, vel, ...over });
}

export function homeSystem(world = new World()): World {
  place(world, 'star', [0, 0, 0], { name: 'Sol', vel: [0, 0, 0] });
  planet(world, 52, 2.2, 'lava', { name: 'Brannoc', radius: 1.3, mass: 0.7 });
  const home = planet(world, 110, 0.35, 'earth', { name: 'Tellara', seed: 4, tilt: 0.38 });
  moonOf(world, home, 5, 1.1, { name: 'Pip' });
  planet(world, 175, 3.9, 'desert', { name: 'Oshun', radius: 1.6, mass: 0.8 });
  const giant = place(world, 'gas', round(320, 5.4), { name: 'Goliath', ring: 0.85, tilt: 0.42, tint: [0.86, 0.62, 0.4] });
  moonOf(world, giant, 10, 0.4, { name: 'Lune', biome: 'ice', radius: 0.9, mass: 0.004, water: 0.7, warmth: -20 });
  moonOf(world, giant, 16, 3.2, { name: 'Cinder', radius: 0.7, mass: 0.002 });
  planet(world, 520, 1.4, 'ice', { name: 'Veld', radius: 1.7, mass: 1.2 });
  return settle(world);
}

export function twinStars(world = new World()): World {
  const m = 380, gap = 24, v = Math.sqrt(m / (4 * gap));
  place(world, 'star', [gap, 0, 0], { name: 'Ember', mass: m, radius: 11, lum: 0.6, tint: [1, 0.5, 0.22], vel: [0, 0, -v] });
  place(world, 'star', [-gap, 0, 0], { name: 'Vesper', mass: m, radius: 9, lum: 0.75, tint: [0.62, 0.78, 1], vel: [0, 0, v] });
  const around = (r: number, a: number): V3 => mul([Math.sin(a), 0, -Math.cos(a)], Math.sqrt((2 * m) / r));
  planet(world, 140, 0.5, 'earth', { name: 'Isolde', seed: 11, vel: around(140, 0.5) });
  planet(world, 215, 3.4, 'desert', { name: 'Marrow', vel: around(215, 3.4) });
  place(world, 'gas', round(380, 2.2), { name: 'Ondine', tint: [0.5, 0.68, 0.86], vel: around(380, 2.2) });
  return settle(world);
}

export function lastLight(world = new World()): World {
  place(world, 'hole', [0, 0, 0], { name: 'Nadir', vel: [0, 0, 0] });
  place(world, 'star', round(230, 0.6), { name: 'Hearth', mass: 22, radius: 8, lum: 0.55, tint: [1, 0.55, 0.28] });
  planet(world, 120, 3.3, 'ice', { name: 'Tamsin' });
  planet(world, 390, 4.6, 'bare', { name: 'Rusk' });
  return settle(world);
}

export const emptySpace = (world = new World()): World => world;

export const STARTS = [
  { id: 'sol', name: 'Solar system', make: () => solarSystem() },
  { id: 'home', name: 'Home system', make: homeSystem },
  { id: 'twins', name: 'Twin suns', make: twinStars },
  { id: 'hole', name: 'Last light', make: lastLight },
  { id: 'empty', name: 'Empty space', make: emptySpace },
];
