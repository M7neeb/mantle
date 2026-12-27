import type { Strike } from '../city/visit';
import type { Outbreak } from './outbreak';
import { random, type V3 } from './vec';

export type Kind = 'rock' | 'gas' | 'star' | 'hole';
export type Biome = 'earth' | 'desert' | 'ice' | 'lava' | 'bare';

/** Many small things on circles around a body: rocks, satellites, or mirrors that catch the light of a star. */
export interface Belt { kind: 'rocks' | 'satellites' | 'mirrors'; r: number; wide: number; count: number; seed: number }

export interface Body {
  id: number;
  name: string;
  kind: Kind;
  biome: Biome;
  moon: boolean;
  seed: number;
  pos: V3;
  vel: V3;
  mass: number;
  radius: number;
  spin: number;
  tilt: number;
  angle: number;
  /** 1 is whole, 0 breaks apart. */
  integrity: number;
  water: number;
  air: number;
  /** Degrees added by hand. */
  warmth: number;
  /** Mean temperature of the ground in degrees Celsius. */
  temp: number;
  /** Dust thrown up by impacts, 0 to 1. It dims the sun. */
  dust: number;
  ring: number;
  tint: V3;
  lum: number;
  people: number;
  tech: number;
  /** Seconds spent too close to something heavier. */
  strain: number;
  /** Dark spots on a gas giant: place on the globe and when it happened. */
  scars: { at: V3; size: number; time: number }[];
  /** The world whose measured map this body wears, such as 'earth'. */
  real?: string;
  /** Colours chosen by hand. Without one the usual colour of the kind is used. */
  dye?: V3; sky?: V3; sea?: V3; clouds?: V3; ringTint?: V3;
  /** Times the usual amount of cloud. */
  cloudy: number;
  belts: Belt[];
  /** 1 is a fresh shield, 0 is none. */
  shield: number;
  /** Hurricanes: where they began and when. */
  storms: { at: V3; time: number }[];
  /** Tsunamis: where they began and when. */
  waves: { at: V3; time: number }[];
  /** Cities that were hit from close by, with the dead of each. */
  strikes: Strike[];
  /** A disease that goes round. It is replaced at every step, never changed. */
  outbreak?: Outbreak;
  /** Grows a tail near a star. */
  comet?: boolean;
}

/** What a body has when nothing else was said. Saves from before a property existed get it from here. */
export const plain = () => ({ cloudy: 1, belts: [] as Belt[], shield: 0, storms: [] as Body['storms'], waves: [] as Body['waves'], strikes: [] as Strike[] });

const NAMES = {
  rock: ['Tellara', 'Oshun', 'Brannoc', 'Veld', 'Kessa', 'Marrow', 'Isolde', 'Tamsin', 'Orrin', 'Halcyon', 'Dunmore', 'Pell', 'Sorrel', 'Ithaca', 'Quill', 'Rusk'],
  moon: ['Pip', 'Lune', 'Cinder', 'Bay', 'Wick', 'Moss', 'Tarn', 'Fen', 'Skerry', 'Loam', 'Ash', 'Nib'],
  gas: ['Goliath', 'Bellows', 'Ondine', 'Thule', 'Mammoth', 'Corvane'],
  star: ['Sol', 'Ember', 'Vesper', 'Hearth', 'Beacon'],
  hole: ['The Drain', 'Nadir', 'Hollow', 'The Well'],
};

let next = 1;
/** After loading a save, new bodies must not reuse its numbers. */
export const reserveIds = (highest: number) => { next = Math.max(next, highest + 1); };

export function nameFor(kind: Kind, moon: boolean, taken: string[]): string {
  const list = moon ? NAMES.moon : NAMES[kind];
  const free = list.find((n) => !taken.includes(n));
  if (free) return free;
  for (let i = 2; ; i++) {
    const name = `${list[i % list.length]} ${i}`;
    if (!taken.includes(name)) return name;
  }
}

const BIOME: Record<Biome, Partial<Body>> = {
  earth: { water: 0.55, air: 0.6, tint: [0.36, 0.52, 0.24] },
  desert: { water: 0, air: 0.3, warmth: 55, tint: [0.78, 0.42, 0.2] },
  ice: { water: 0.6, air: 0.25, warmth: -30, tint: [0.62, 0.72, 0.8] },
  lava: { water: 0, air: 0.45, warmth: 620, tint: [0.3, 0.2, 0.17] },
  bare: { water: 0, air: 0, tint: [0.52, 0.49, 0.45] },
};
const KIND: Record<Kind, Partial<Body>> = {
  rock: { mass: 3, radius: 2 },
  gas: { mass: 6, radius: 5, spin: 0.09, air: 1 },
  star: { mass: 500, radius: 14, spin: 0.01, lum: 1, tint: [1, 0.72, 0.36] },
  hole: { mass: 900, radius: 5, spin: 0 },
};

export function makeBody(kind: Kind, over: Partial<Body> = {}): Body {
  const id = over.id ?? next++, seed = over.seed ?? id * 7919, rnd = random(seed);
  const biome = over.biome ?? 'earth';
  const gasTints: V3[] = [[0.86, 0.62, 0.4], [0.5, 0.68, 0.86], [0.8, 0.74, 0.56], [0.55, 0.74, 0.62], [0.8, 0.46, 0.4]];
  return {
    id, seed, kind, biome, name: 'Unnamed', moon: false, pos: [0, 0, 0], vel: [0, 0, 0], mass: 1, radius: 1,
    spin: 0.05 + rnd() * 0.05, tilt: rnd() * 0.5, angle: rnd() * 6, integrity: 1, water: 0, air: 0, warmth: 0, temp: 12, dust: 0,
    ring: 0, tint: kind === 'gas' ? gasTints[Math.floor(rnd() * gasTints.length)] : [0.5, 0.5, 0.5], lum: 0, people: 0, tech: 0, strain: 0, scars: [], ...plain(),
    ...(kind === 'rock' ? BIOME[biome] : {}), ...KIND[kind], ...over,
  };
}
