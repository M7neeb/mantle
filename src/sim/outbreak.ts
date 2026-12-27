import { clamp } from './vec';
import type { Country } from './nations';

export interface Trait { id: string; name: string; group: 'spread' | 'signs' | 'defence'; cost: number; about: string; after?: string; catch?: number; travel?: number; seen?: number; kill?: number }
export const TRAITS: Trait[] = [
  { id: 'cough', name: 'Coughing', group: 'spread', cost: 4, about: 'Spreads faster everywhere.', catch: 0.05, seen: 0.05 },
  { id: 'water', name: 'Water', group: 'spread', cost: 6, about: 'Spreads fast where clean water is short.', catch: 0.02 },
  { id: 'insects', name: 'Mosquitoes', group: 'spread', cost: 8, about: 'Spreads fast in warm countries.', catch: 0.02 },
  { id: 'planes', name: 'Travellers', group: 'spread', cost: 8, about: 'Reaches new countries four times as often.', travel: 4 },
  { id: 'fever', name: 'Fever', group: 'signs', cost: 5, about: 'More catching, and a little deadly.', catch: 0.03, seen: 0.12, kill: 0.0008 },
  { id: 'lungs', name: 'Lung damage', group: 'signs', cost: 11, about: 'Deadly, and spreads by breath.', after: 'fever', catch: 0.04, seen: 0.3, kill: 0.005 },
  { id: 'bleeding', name: 'Bleeding', group: 'signs', cost: 15, about: 'Very deadly. Nobody will overlook it.', after: 'fever', catch: 0.03, seen: 0.6, kill: 0.013 },
  { id: 'failure', name: 'Organ failure', group: 'signs', cost: 22, about: 'Kills most of those who have it.', after: 'lungs', seen: 1, kill: 0.04 },
  { id: 'cold', name: 'Stands the cold', group: 'defence', cost: 7, about: 'Spreads in the far north as it does elsewhere.' },
  { id: 'drugs', name: 'Stands medicine', group: 'defence', cost: 12, about: 'Rich countries lose their advantage.' },
  { id: 'quiet', name: 'Slow to show', group: 'defence', cost: 9, about: 'Doctors notice it much later.' },
  { id: 'change', name: 'Keeps changing', group: 'defence', cost: 16, about: 'The search for a cure takes twice as long.' },
];

/** Shares are of the people of a country, 0 to 1, by the number of the country. */
export interface Outbreak {
  name: string; from: number; day: number; points: number; got: string[];
  ill: Float32Array; dead: Float32Array; shut: Uint8Array;
  /** 0 to 1. */
  cure: number;
  /** Set once doctors know about it. */
  known: boolean;
  over: '' | 'cured' | 'won';
}

export function begin(name: string, from: number, countries: number): Outbreak {
  const n = countries + 1, ill = new Float32Array(n);
  ill[from] = 1e-6;
  return { name, from, day: 0, points: 8, got: [], ill, dead: new Float32Array(n), shut: new Uint8Array(n), cure: 0, known: false, over: '' };
}

export const canBuy = (o: Outbreak, t: Trait) => !o.got.includes(t.id) && o.points >= t.cost && (!t.after || o.got.includes(t.after)) && !o.over;
export const buy = (o: Outbreak, id: string): Outbreak => { const t = TRAITS.find((x) => x.id === id); return t && canBuy(o, t) ? { ...o, points: o.points - t.cost, got: [...o.got, id] } : o; };

const sum = (o: Outbreak, key: 'catch' | 'travel' | 'seen' | 'kill') => TRAITS.reduce((s, t) => s + (o.got.includes(t.id) ? t[key] ?? 0 : 0), 0);

export interface Tally { ill: number; dead: number; countries: number }
export function tally(o: Outbreak, countries: Country[], now?: ArrayLike<number>): Tally {
  let ill = 0, dead = 0, reached = 0;
  for (const c of countries) { const left = (now?.[c.id] ?? c.people * (1 - o.dead[c.id])); ill += left * (o.ill[c.id] / Math.max(1e-9, 1 - o.dead[c.id])); dead += c.people * o.dead[c.id]; if (o.ill[c.id] > 0 || o.dead[c.id] > 0) reached++; }
  return { ill, dead, countries: reached };
}

/** Lets some days pass. `next` holds the neighbours of each country. */
export function pass(o: Outbreak, countries: Country[], next: Set<number>[], days: number, rnd: () => number): Outbreak {
  const ill = o.ill.slice(), dead = o.dead.slice(), shut = o.shut.slice(), has = (t: string) => o.got.includes(t);
  const base = 0.1 + sum(o, 'catch'), kill = sum(o, 'kill'), seen = sum(o, 'seen') * (has('quiet') ? 0.35 : 1), travel = Math.max(1, sum(o, 'travel'));
  const cured = o.cure >= 1;
  let sick = 0, gone = 0, all = 0, wealthy = 0, healthy = 0;
  for (const c of countries) { const w = c.people * Math.min(1, 0.08 + (c.income ?? 4000) / 45000); all += c.people; sick += ill[c.id] * c.people; gone += dead[c.id] * c.people; wealthy += w; healthy += w * Math.max(0, 1 - dead[c.id] - ill[c.id] * Math.min(1, seen)); }
  const known = o.known || gone > 2000 || sick * seen > 400_000;
  for (const c of countries) {
    const i = c.id, rich = clamp((c.income ?? 4000) / 50000), up = Math.abs(c.at[1]);
    let k = base * (1 - rich * (has('drugs') ? 0.1 : 0.5));
    if (up > 0.77 && !has('cold')) k *= 0.55;
    if (has('water')) k += 0.07 * (1 - rich) ; if (has('insects') && up < 0.5) k += 0.08;
    if (known && o.cure > 0.1) k *= 1 - 0.25 * rich;
    // With the cure in every pharmacy hardly anyone catches it any more.
    if (cured) k *= 0.12;
    const well = Math.max(0, 1 - ill[i] - dead[i]);
    if (ill[i] > 0) {
      const fresh = Math.min(well, k * ill[i] * well * days), lost = Math.min(ill[i], ill[i] * kill * (1 + (1 - rich) * 0.5) * days), better = cured ? ill[i] * Math.min(1, 0.09 * days) : 0;
      ill[i] += fresh - lost - better; dead[i] = Math.min(1, dead[i] + lost);
      if (ill[i] * c.people < 0.5) ill[i] = 0;
    } else if (well > 0.01 && !cured) {
      // It comes over the border, or by plane and ship unless those have stopped.
      let near = 0; for (const j of next[i]) near += ill[j];
      const chance = near * 0.35 + (shut[i] ? 0.02 : 1) * (sick / all) ** 0.6 * 0.5 * travel * (0.3 + rich) * Math.min(1, 0.15 + (c.people / 2e7) ** 0.4);
      if (rnd() < 1 - Math.exp(-chance * days)) ill[i] = Math.min(1e-4, 20 / Math.max(20, c.people));
    }
    if (known && !shut[i] && (gone / all > 0.002 || ill[i] > 0.05) && rnd() < 0.03 * days * (0.4 + rich)) shut[i] = 1;
  }
  const care = known ? Math.min(1, 0.25 + (gone / all) * 25 + (sick * seen / all) * 1.5) : 0;
  const cure = Math.min(1, o.cure + days * 0.0052 * care * (healthy / Math.max(1, wealthy)) * (has('change') ? 0.5 : 1));
  const reached = countries.reduce((n, c) => n + (ill[c.id] > 0 && o.ill[c.id] <= 0 ? 1 : 0), 0);
  let left = 0, stillIll = 0; for (const c of countries) { left += c.people * (1 - dead[c.id]); stillIll += c.people * ill[c.id]; }
  return { ...o, ill, dead, shut, known, cure, day: o.day + days, points: o.points + reached * 0.35 + days * (sick > 1000 ? 0.012 * Math.log10(sick) : 0) + ((gone / all) > 0 ? days * 0.02 : 0), over: o.over || (left / all < 0.01 ? 'won' : cured && stillIll < 1 ? 'cured' : '') };
}
