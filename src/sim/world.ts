import { makeBody, plain, reserveIds, type Body } from './body';
import { add, clamp, cross, dot, len, mix, mul, onSphere, random, sub, toLocal, unit, type V3 } from './vec';

export type RockKind = 'asteroid' | 'comet' | 'debris';
export interface Rock { pos: V3; vel: V3; size: number; kind: RockKind; born: number; seed: number; heat: number }

export type SimEvent =
  | { type: 'impact'; body: Body; at: V3; dir: V3; speed: number; size: number; kind: RockKind | 'body' }
  | { type: 'swallow'; by: Body; body: Body; dir: V3 }
  | { type: 'shatter'; body: Body; dir: V3; force: number; cut?: boolean }
  | { type: 'blocked'; body: Body; dir: V3; size: number }
  | { type: 'melt'; body: Body; dir: V3; force: number }
  | { type: 'ring'; body: Body };

/** The laws of a set of worlds, which the player may change. */
export interface Rules { gravity: number; collide: boolean; tides: boolean; debris: number }
export const RULES = (): Rules => ({ gravity: 1, collide: true, tides: true, debris: 150 });
export interface Frame { time: number; bodies: Body[]; rocks: Float32Array; rules?: Rules }

export const STEP = 1 / 60;
const MOST_ROCKS = 420, FAR = 4000, HOME = 110;
const copy = (b: Body): Body => ({ ...plain(), ...b, storms: [...(b.storms ?? [])], waves: [...(b.waves ?? [])], pos: [...b.pos], vel: [...b.vel], tint: [...b.tint], scars: b.scars.map((s) => ({ ...s, at: [...s.at] })) });
/** The share of a star's light that its mirrors keep for themselves. */
export const shaded = (s: Body) => Math.min(0.75, s.belts.filter((b) => b.kind === 'mirrors').length * 0.18);
/** How far a shield stands above the ground, in radii. */
export const SHIELD = 1.3;
const ROCK_KINDS: RockKind[] = ['asteroid', 'comet', 'debris'];

export class World {
  time = 0;
  bodies: Body[] = [];
  rocks: Rock[] = [];
  events: SimEvent[] = [];
  rules: Rules = RULES();
  private rnd = random(12345);

  add(body: Body): Body { this.bodies.push(body); body.temp = this.balance(body); return body; }
  get(id: number): Body | undefined { return this.bodies.find((b) => b.id === id); }
  remove(body: Body): void { this.bodies = this.bodies.filter((b) => b !== body); }

  pull(at: V3, skip?: Body): V3 {
    const sum: V3 = [0, 0, 0];
    for (const b of this.bodies) {
      if (b === skip) continue;
      const x = b.pos[0] - at[0], y = b.pos[1] - at[1], z = b.pos[2] - at[2], d2 = x * x + y * y + z * z + 0.05, k = (b.mass * this.rules.gravity) / (d2 * Math.sqrt(d2));
      sum[0] += x * k; sum[1] += y * k; sum[2] += z * k;
    }
    return sum;
  }

  /** The body whose pull rules at a place, measured against its own reach. */
  ruler(at: V3, skip?: Body): Body | undefined {
    const heavy = this.bodies.filter((b) => b !== skip).sort((a, b) => b.mass - a.mass);
    let best = heavy[0];
    for (const b of heavy.slice(1)) {
      const over = heavy.filter((o) => o.mass > b.mass * 3).sort((p, q) => q.mass / len(sub(q.pos, b.pos)) ** 2 - p.mass / len(sub(p.pos, b.pos)) ** 2)[0];
      const reach = over ? len(sub(over.pos, b.pos)) * (b.mass / (3 * over.mass)) ** (1 / 3) * 0.6 : Infinity;
      if (len(sub(b.pos, at)) < reach) best = b;
    }
    return best;
  }

  /** The speed that keeps a body on a circle around whatever rules there. */
  orbitVelocity(at: V3, skip?: Body): V3 {
    const c = this.ruler(at, skip);
    if (!c) return [0, 0, 0];
    const r = sub(at, c.pos), d = len(r);
    if (d < 1e-6) return [...c.vel];
    const side = unit(cross([0, 1, 0], r));
    return add(c.vel, mul(side, Math.sqrt((c.mass * this.rules.gravity) / d)));
  }

  /** Where the light and the greenhouse would settle the temperature. */
  balance(b: Body): number {
    let flux = 0;
    for (const s of this.bodies) if (s.kind === 'star' && s !== b) flux += (s.lum * (1 - shaded(s)) * HOME * HOME) / Math.max(1, dot(sub(s.pos, b.pos), sub(s.pos, b.pos)));
    return 278 * Math.min(40, flux * (1 - b.dust * 0.45)) ** 0.25 - 273 + b.air * 17 + b.warmth;
  }

  throwRock(pos: V3, vel: V3, size: number, kind: RockKind, heat = 0): Rock {
    const rock: Rock = { pos: [...pos], vel: [...vel], size, kind, born: this.time, seed: this.rnd(), heat };
    this.rocks.push(rock);
    if (this.rocks.length > MOST_ROCKS) this.rocks.splice(Math.max(0, this.rocks.findIndex((r) => r.kind === 'debris')), 1);
    return rock;
  }

  step(dt = STEP): void {
    const pulls = this.bodies.map((b) => this.pull(b.pos, b));
    this.bodies.forEach((b, i) => { for (let k = 0; k < 3; k++) { b.vel[k] += pulls[i][k] * dt * 0.5; b.pos[k] += b.vel[k] * dt; } });
    this.bodies.forEach((b) => {
      const p = this.pull(b.pos, b);
      for (let k = 0; k < 3; k++) b.vel[k] += p[k] * dt * 0.5;
      b.angle = (b.angle + b.spin * dt) % (Math.PI * 2);
      b.dust = Math.max(0, b.dust - dt * 0.012);
      b.temp = mix(b.temp, this.balance(b), 1 - Math.exp(-dt / 9));
    });
    for (const r of this.rocks) {
      const p = this.pull(r.pos);
      for (let k = 0; k < 3; k++) { r.vel[k] += p[k] * dt; r.pos[k] += r.vel[k] * dt; }
      r.heat = Math.max(0, r.heat - dt * 0.12);
    }
    this.time += dt;
    this.touchRocks(dt);
    if (this.rules.collide) this.touchBodies();
    if (this.rules.tides) this.tides(dt);
  }

  private touchRocks(dt: number): void {
    this.rocks = this.rocks.filter((r) => {
      if (this.time - r.born > (r.kind === 'debris' ? this.rules.debris : 400)) return false;
      for (const b of this.bodies) {
        const rel = sub(r.pos, b.pos), v = sub(r.vel, b.vel);
        // Fast rocks would jump over a small world, so look back along the way they came.
        const back = clamp(dot(rel, v) / (dot(v, v) || 1), 0, dt), near = sub(rel, mul(v, back));
        const guarded = b.shield > 0 && r.kind !== 'debris' && dot(rel, v) < 0;
        if (len(near) > b.radius * (guarded ? SHIELD : 1) + r.size * 0.5) continue;
        // Fresh debris starts inside the wreck it came from.
        if (r.kind === 'debris' && this.time - r.born < 1.5) continue;
        const dir = unit(near);
        if (guarded) {
          b.shield = Math.max(0, b.shield - 0.04 - (r.size / b.radius) * 1.1);
          this.events.push({ type: 'blocked', body: b, dir, size: r.size });
          return false;
        }
        this.events.push({ type: 'impact', body: b, at: toLocal(dir, b.tilt, b.angle), dir, speed: len(v), size: r.size, kind: r.kind });
        if (b.kind === 'hole') b.mass += 0.01;
        return false;
      }
      return len(r.pos) < FAR;
    });
  }

  private touchBodies(): void {
    const gone = new Set<Body>();
    for (let i = 0; i < this.bodies.length; i++) for (let j = i + 1; j < this.bodies.length; j++) {
      const a = this.bodies[i], b = this.bodies[j];
      if (gone.has(a) || gone.has(b)) continue;
      const deep = (o: Body, by: Body) => (by.kind === 'hole' ? 0.2 : o.kind === 'rock' && by.kind === 'rock' ? 0.92 : 0.45) * o.radius;
      const [big, small] = a.mass >= b.mass ? [a, b] : [b, a];
      if (len(sub(a.pos, b.pos)) > big.radius * (big.kind === 'rock' ? 0.96 : 1) + deep(small, big)) continue;
      const winner = small.kind === 'hole' ? small : big, loser = winner === big ? small : big;
      const dir = unit(sub(loser.pos, winner.pos)), speed = len(sub(a.vel, b.vel)), ratio = small.mass / big.mass;
      gone.add(loser);
      const merge = () => {
        const m = winner.mass + loser.mass;
        winner.vel = mul(add(mul(winner.vel, winner.mass), mul(loser.vel, loser.mass)), 1 / m);
        winner.radius *= winner.kind === loser.kind || winner.kind === 'hole' ? (m / winner.mass) ** (1 / 3) : 1;
        winner.lum += winner.kind === 'star' ? loser.lum : 0;
        winner.mass = m;
      };
      if (winner.kind !== 'rock') { merge(); this.events.push({ type: 'swallow', by: winner, body: loser, dir }); continue; }
      const force = clamp(speed / 6 + ratio, 0.4, 3);
      if (ratio >= 0.35) {
        gone.add(winner);
        this.breakUp(loser, dir, force, false);
        this.breakUp(winner, mul(dir, -1), force, false);
      } else {
        merge();
        this.breakUp(loser, dir, force, false);
        winner.integrity -= ratio * 1.6 + 0.12;
        this.events.push({ type: ratio > 0.06 ? 'melt' : 'impact', body: winner, dir, force, at: toLocal(dir, winner.tilt, winner.angle), speed, size: loser.radius, kind: 'body' } as SimEvent);
        if (winner.integrity <= 0) { gone.add(winner); this.breakUp(winner, mul(dir, -1), force, false); }
      }
    }
    if (gone.size) this.bodies = this.bodies.filter((b) => !gone.has(b));
  }

  /** A small world that stays too close to a heavier one is pulled to pieces and becomes its ring. */
  private tides(dt: number): void {
    for (const b of [...this.bodies]) {
      if (b.kind !== 'rock') continue;
      const lord = this.bodies.find((o) => o !== b && o.mass > b.mass * 4 && len(sub(o.pos, b.pos)) < o.radius * (o.kind === 'hole' ? 3.2 : o.kind === 'rock' ? 1.75 : 1.5) + b.radius * 0.5);
      b.strain = lord ? b.strain + dt : Math.max(0, b.strain - dt * 2);
      if (!lord || b.strain < 4) continue;
      if (lord.kind === 'rock' || lord.kind === 'gas') { lord.ring = clamp(lord.ring + 0.45 + b.radius / lord.radius); this.events.push({ type: 'ring', body: lord }); }
      this.breakUp(b, unit(sub(lord.pos, b.pos)), 0.25);
    }
  }

  /** Gives every body the speed of a round orbit around what rules where it is. */
  roundAll(): void {
    const order = [...this.bodies].sort((a, b) => b.mass - a.mass);
    for (const b of order) { const lord = this.ruler(b.pos, b); if (lord && lord.mass > b.mass) b.vel = this.orbitVelocity(b.pos, b); }
  }

  hurt(body: Body, amount: number, dir: V3, force = 1): void {
    if (body.kind !== 'rock' || !this.bodies.includes(body)) return;
    body.integrity -= amount;
    if (body.integrity <= 0) this.breakUp(body, dir, force);
  }

  breakUp(body: Body, dir: V3, force: number, takeOut = true, cut = false): void {
    if (takeOut) this.remove(body);
    this.events.push({ type: 'shatter', body, dir, force, cut });
    const n = Math.round(30 + body.radius * 22), away = Math.sqrt((2 * body.mass) / body.radius);
    for (let i = 0; i < (cut ? n / 3 : n); i++) {
      const d = onSphere(this.rnd), fast = away * (0.45 + this.rnd() * 0.9) * (0.6 + force * 0.4);
      this.throwRock(add(body.pos, mul(d, body.radius * (0.4 + this.rnd() * 0.6))), add(body.vel, mul(d, fast)), body.radius * (0.012 + 0.05 * this.rnd() ** 3), 'debris', 1);
    }
  }

  /** A star burns out: everything near is thrown off or burnt, a hole or a small white star stays. */
  supernova(star: Body): Body {
    this.remove(star);
    for (const b of [...this.bodies]) {
      const off = sub(b.pos, star.pos), d = len(off), hit = star.radius * 9 / Math.max(d, 1);
      if (b.kind === 'star' || b.kind === 'hole') continue;
      b.vel = add(b.vel, mul(unit(off), Math.min(6, hit * 2.2)));
      b.temp += Math.min(2500, hit * 900);
      if (b.kind === 'rock') this.hurt(b, hit * 0.75, mul(unit(off), -1), 1.4);
    }
    const heavy = star.mass > 900;
    const rest = heavy ? makeBody('hole', { mass: star.mass * 0.5, radius: 3.4, name: `${star.name} remnant` })
      : makeBody('star', { mass: star.mass * 0.45, radius: star.radius * 0.17, lum: 0.18, tint: [0.62, 0.78, 1], name: `${star.name} remnant` });
    rest.pos = [...star.pos]; rest.vel = [...star.vel];
    return this.add(rest);
  }

  snapshot(): Frame {
    const rocks = new Float32Array(this.rocks.length * 11);
    this.rocks.forEach((r, i) => rocks.set([...r.pos, ...r.vel, r.size, ROCK_KINDS.indexOf(r.kind), r.born, r.seed, r.heat], i * 11));
    return { time: this.time, bodies: this.bodies.map(copy), rocks, rules: { ...this.rules } };
  }

  restore(f: Frame): void {
    this.time = f.time;
    this.bodies = f.bodies.map(copy);
    this.rules = { ...RULES(), ...f.rules };
    this.events = [];
    this.rocks = [];
    reserveIds(Math.max(0, ...this.bodies.map((b) => b.id)));
    for (let i = 0; i < f.rocks.length; i += 11) {
      const r = f.rocks.subarray(i, i + 11);
      this.rocks.push({ pos: [r[0], r[1], r[2]], vel: [r[3], r[4], r[5]], size: r[6], kind: ROCK_KINDS[r[7]] ?? 'debris', born: r[8], seed: r[9], heat: r[10] });
    }
  }
}
