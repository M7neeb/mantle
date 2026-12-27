import type { Body } from './body';
import { moonOf, place, settle } from './system';
import { add, sub, toWorld } from './vec';
import { World } from './world';

/** Distances and sizes are squeezed so that everything can be seen. Order, tilt, colour and climate are the real ones. */
export function solarSystem(world = new World()): World {
  const at = (r: number, a: number): [number, number, number] => [Math.cos(a) * r, 0, Math.sin(a) * r];
  const rock = (r: number, a: number, over: Partial<Body>) => place(world, 'rock', at(r, a), over);
  const gas = (r: number, a: number, over: Partial<Body>) => place(world, 'gas', at(r, a), over);
  place(world, 'star', [0, 0, 0], { name: 'Sun', mass: 500, radius: 16, tint: [1, 0.76, 0.42], vel: [0, 0, 0], belts: [{ kind: 'rocks', r: 232, wide: 34, count: 2600, seed: 3 }, { kind: 'rocks', r: 960, wide: 110, count: 2200, seed: 8 }] });

  rock(38, 1.2, { name: 'Mercury', real: 'mercury', biome: 'bare', radius: 0.8, mass: 0.2, tilt: 0.01, spin: 0.012, warmth: -20 });
  rock(66, 4.3, { name: 'Venus', real: 'venus', biome: 'desert', radius: 1.85, mass: 1, air: 1, water: 0, warmth: 368, tilt: 0.05, spin: -0.01, sky: [0.8, 0.56, 0.28], clouds: [0.62, 0.45, 0.23], cloudy: 3 });
  const earth = rock(110, 0.35, { name: 'Earth', real: 'earth', biome: 'earth', radius: 2, mass: 3, water: 0.55, air: 0.6, warmth: -1, tilt: 0.409, spin: 0.05, people: 8, tech: 0.8, belts: [{ kind: 'satellites', r: 2.24, wide: 0.24, count: 150, seed: 5 }] });
  locked(moonOf(world, earth, 4.7, 1.1, { name: 'Moon', real: 'moon', radius: 0.545, mass: 0.03, }), earth, 1.1, 0.4);
  const mars = rock(180, 3.7, { name: 'Mars', real: 'mars', biome: 'desert', radius: 1.06, mass: 0.35, air: 0.12, water: 0, warmth: -10, tilt: 0.44, spin: 0.049, sky: [0.95, 0.62, 0.42], cloudy: 0.3 });
  locked(moonOf(world, mars, 2.5, 0.4, { name: 'Phobos', radius: 0.11, mass: 0.0002, dye: [0.42, 0.36, 0.32] }), mars, 0.4);
  locked(moonOf(world, mars, 3.6, 3, { name: 'Deimos', radius: 0.08, mass: 0.0001, dye: [0.55, 0.48, 0.42] }), mars, 3);

  const jupiter = gas(322, 5.4, { name: 'Jupiter', real: 'jupiter', radius: 6.4, mass: 6, tilt: 0.054, spin: 0.12, ring: 0.03, tint: [0.86, 0.66, 0.46] });
  const moons = (lord: Body, list: [string, number, number, Partial<Body>][]) => { for (const [name, r, a, over] of list) locked(moonOf(world, lord, r, a, { name, ...over }), lord, a, Math.max(0.3, lord.tilt)); };
  moons(jupiter, [
    ['Io', 10.6, 0.4, { radius: 0.57, mass: 0.00005, biome: 'desert', air: 0.03, warmth: 0, dye: [0.86, 0.72, 0.26] }],
    ['Europa', 12.6, 2.6, { radius: 0.49, mass: 0.00004, biome: 'ice', air: 0.02, water: 0.8, dye: [0.82, 0.76, 0.68] }],
    ['Ganymede', 15, 4.2, { radius: 0.82, mass: 0.00008, dye: [0.55, 0.49, 0.42] }],
    ['Callisto', 17.8, 5.7, { radius: 0.75, mass: 0.00007, dye: [0.36, 0.31, 0.27] }],
  ]);
  const saturn = gas(520, 2.3, { name: 'Saturn', real: 'saturn', radius: 5.5, mass: 1.8, tilt: 0.466, spin: 0.11, ring: 1, tint: [0.88, 0.76, 0.52], ringTint: [0.86, 0.77, 0.62] });
  moons(saturn, [
    ['Enceladus', 13.6, 1.4, { radius: 0.24, mass: 0.0004, biome: 'ice', air: 0, water: 0.9, dye: [0.92, 0.95, 0.98] }],
    ['Titan', 18, 3.6, { radius: 0.8, mass: 0.001, biome: 'desert', air: 0.9, water: 0.3, warmth: 0, sky: [1, 0.62, 0.2], clouds: [0.95, 0.6, 0.22], sea: [0.2, 0.12, 0.06], dye: [0.6, 0.42, 0.22], cloudy: 3 }],
  ]);
  const uranus = gas(690, 0.9, { name: 'Uranus', real: 'uranus', radius: 3.6, mass: 1, tilt: 1.706, spin: -0.08, ring: 0.14, tint: [0.62, 0.86, 0.9], ringTint: [0.6, 0.66, 0.7] });
  moons(uranus, [['Titania', 9.5, 2, { radius: 0.4, mass: 0.001, dye: [0.6, 0.55, 0.52] }]]);
  const neptune = gas(850, 4.6, { name: 'Neptune', real: 'neptune', radius: 3.5, mass: 1, tilt: 0.494, spin: 0.085, ring: 0.03, tint: [0.3, 0.46, 0.9] });
  moons(neptune, [['Triton', 9, 0.8, { radius: 0.45, mass: 0.001, biome: 'ice', air: 0.03, water: 0.4, dye: [0.86, 0.76, 0.72] }]]);
  // Triton is the one large moon that goes round backwards.
  const triton = world.bodies.at(-1)!;
  for (const k of [0, 1, 2]) triton.vel[k] = 2 * neptune.vel[k] - triton.vel[k];
  triton.spin *= -1;
  const pluto = rock(980, 1.9, { name: 'Pluto', biome: 'ice', radius: 0.42, mass: 0.02, air: 0.02, water: 0.3, tilt: 2.1, spin: -0.03, dye: [0.8, 0.66, 0.52] });
  locked(moonOf(world, pluto, 1.5, 2.2, { name: 'Charon', radius: 0.21, mass: 0.0004, dye: [0.5, 0.46, 0.44] }), pluto, 2.2);

  // Halley's comet runs the other way round, on a long path that is tipped out of the plane of the planets.
  const far = 560, near = 34, v = Math.sqrt((2 * 500 * near) / (far * (far + near)));
  rock(1, 0, { name: "Halley's Comet", moon: true, comet: true, biome: 'ice', radius: 0.12, mass: 0.0001, air: 0, water: 0.6, pos: undefined, dye: [0.35, 0.34, 0.34], vel: [0, v * 0.42, v * 0.9] }).pos = [far * Math.cos(2.9) * 0.97, 60, far * Math.sin(2.9) * 0.97];
  const halley = world.bodies.at(-1)!, out = Math.hypot(halley.pos[0], halley.pos[2]);
  halley.vel = [(-halley.pos[2] / out) * v * 0.9, v * 0.42, (halley.pos[0] / out) * v * 0.9];
  return settle(world);
}

/** Turns a moon so that it always shows its planet the same side. */
function locked(moon: Body, lord: Body, a: number, lean = 0): void {
  const r = Math.hypot(moon.pos[0] - lord.pos[0], moon.pos[2] - lord.pos[2]);
  moon.angle = Math.atan2(Math.sin(a), -Math.cos(a)); moon.spin = Math.sqrt(lord.mass / r ** 3);
  // The path leans with the planet. In one plane with the Sun, moons would spend a third of their time in its shadow.
  moon.tilt = lean;
  moon.pos = add(lord.pos, toWorld(sub(moon.pos, lord.pos), lean, 0)); moon.vel = add(lord.vel, toWorld(sub(moon.vel, lord.vel), lean, 0));
}

/** What the real one is like. */
export const FACTS: Record<string, [string, string][]> = {
  Sun: [['Across', '1,391,000 km'], ['Surface', '5,500 °C'], ['Age', '4.6 billion years'], ['Share of all mass here', '99.86%']],
  Mercury: [['Across', '4,879 km'], ['Year', '88 days'], ['Day to day', '176 days'], ['Moons', '0']],
  Venus: [['Across', '12,104 km'], ['Year', '225 days'], ['Surface', '464 °C'], ['Moons', '0']],
  Earth: [['Across', '12,742 km'], ['Year', '365.25 days'], ['Sea', '71% of the surface'], ['Moons', '1']],
  Moon: [['Across', '3,474 km'], ['From Earth', '384,400 km'], ['Goes round in', '27.3 days'], ['Gravity', '17% of Earth']],
  Mars: [['Across', '6,779 km'], ['Year', '687 days'], ['Day', '24 h 37 min'], ['Highest', 'Olympus Mons, 22 km']],
  Phobos: [['Across', '22 km'], ['Goes round in', '7 h 39 min']],
  Deimos: [['Across', '12 km'], ['Goes round in', '30 hours']],
  Jupiter: [['Across', '139,820 km'], ['Year', '11.9 years'], ['Day', '9 h 56 min'], ['Mass', '318 Earths']],
  Io: [['Across', '3,643 km'], ['Known for', 'over 400 volcanoes']],
  Europa: [['Across', '3,122 km'], ['Known for', 'an ocean under the ice']],
  Ganymede: [['Across', '5,268 km'], ['Known for', 'the largest moon of all']],
  Callisto: [['Across', '4,821 km'], ['Known for', 'more craters than any other moon']],
  Saturn: [['Across', '116,460 km'], ['Year', '29.4 years'], ['Day', '10 h 33 min'], ['Rings', 'often only 10 m thick']],
  Enceladus: [['Across', '504 km'], ['Known for', 'geysers of ice at the south pole']],
  Titan: [['Across', '5,150 km'], ['Known for', 'lakes of liquid methane']],
  Uranus: [['Across', '50,724 km'], ['Year', '84 years'], ['Tilt', '98°, it rolls on its side']],
  Titania: [['Across', '1,577 km'], ['Goes round in', '8.7 days']],
  Neptune: [['Across', '49,244 km'], ['Year', '165 years'], ['Wind', 'up to 2,000 km/h']],
  Triton: [['Across', '2,707 km'], ['Known for', 'going round the wrong way']],
  Pluto: [['Across', '2,377 km'], ['Year', '248 years'], ['Surface', '−230 °C']],
  Charon: [['Across', '1,212 km'], ['Known for', 'being half as wide as Pluto']],
  "Halley's Comet": [['Across', '11 km'], ['Comes back every', '76 years'], ['Next visit', '2061']],
};
