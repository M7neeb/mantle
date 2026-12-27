import type { Saucer } from '../render/craft';
import { add, clamp, dot, mul, onSphere, toWorld, unit, type V3 } from '../sim/vec';
import type { World } from '../sim/world';

const LEG = 4.2, FLIGHT = 1.7, STOPS = 11, HIGH = 1.16, FAR = 4.5;

function between(a: V3, b: V3, k: number): V3 {
  const w = Math.acos(clamp(dot(a, b), -1, 1));
  if (w < 1e-3) return b;
  if (w > 3.1) return unit(add(add(mul(a, 1 - k), mul(b, k)), [0, 0.2 * Math.sin(k * Math.PI), 0]));
  return unit(add(mul(a, Math.sin((1 - k) * w) / Math.sin(w)), mul(b, Math.sin(k * w) / Math.sin(w))));
}
const smooth = (t: number) => t * t * (3 - 2 * t);

/** Visitors that go from town to town. Where a ship is follows from the clock alone, so they rewind with everything else. */
export class Fleet {
  readonly length = STOPS * LEG + 3;
  readonly ships: { stops: V3[]; wait: number; fell: number | null; last: number }[];
  beaten = false;

  constructor(readonly body: number, readonly born: number, count: number, towns: V3[]) {
    this.ships = Array.from({ length: count }, () => ({ stops: Array.from({ length: STOPS }, () => (towns.length ? towns[Math.floor(Math.random() * towns.length)] : onSphere(Math.random))), wait: Math.random() * 1.6, fell: null, last: 0 }));
  }

  /** On the globe: the point below the ship, how high it is, and whether it hangs over a town. */
  place(i: number, now: number): { at: V3; high: number; over: boolean } | null {
    const s = this.ships[i], t = now - this.born - s.wait;
    if (t < 0) return null;
    const leg = Math.floor(t / LEG), on = t - leg * LEG, go = smooth(clamp(on / FLIGHT));
    if (leg >= STOPS) { const up = t - STOPS * LEG; return up > 3 ? null : { at: s.stops[STOPS - 1], high: HIGH + (up / 3) ** 2 * (FAR - HIGH), over: false }; }
    if (leg === 0) return { at: s.stops[0], high: FAR + (HIGH - FAR) * go, over: on > FLIGHT };
    return { at: between(s.stops[leg - 1], s.stops[leg], go), high: HIGH + 0.05 * Math.sin(go * Math.PI), over: on > FLIGHT };
  }

  seen(world: World, now: number): Saucer[] {
    const b = world.get(this.body);
    if (!b) return [];
    return this.ships.flatMap((s, i) => {
      if (s.fell !== null && s.fell <= now) return [];
      const p = this.place(i, now);
      if (!p) return [];
      const up = toWorld(p.at, b.tilt, b.angle), sway = Math.sin(now * 2 + i * 2) * 0.08;
      return [{ at: add(b.pos, mul(up, b.radius * p.high)), up: [up[0] + sway, up[1], up[2] - sway] as V3, size: b.radius * 0.062, seed: i }];
    });
  }

  /** After going back, a ship that was shot down later flies again. */
  forget(after: number): void { for (const s of this.ships) { if (s.fell !== null && s.fell > after) s.fell = null; s.last = Math.min(s.last, after); } this.beaten = this.ships.every((s) => s.fell !== null); }
}
