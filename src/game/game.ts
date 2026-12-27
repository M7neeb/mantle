import * as THREE from 'three';
import { Stage, type Hit } from '../render/stage';
import type { Brush } from '../render/surface';
import type { Body } from '../sim/body';
import { History } from '../sim/history';
import { defence, launchRate, live } from '../sim/society';
import { homeSystem, place } from '../sim/system';
import { add, clamp, cross, dot, len, mix, mul, onSphere, sub, toLocal, toWorld, unit, type V3 } from '../sim/vec';
import { STEP, World, type SimEvent } from '../sim/world';
import { toolOf } from './tools';

export type SoundName = 'boom' | 'crack' | 'launch' | 'splash' | 'chime' | 'nova' | 'swallow' | 'zap' | 'whoosh';
export interface Ears { play(name: SoundName, strength?: number): void; hold(name: 'laser' | 'freeze' | 'paint' | null): void }
interface Later { at: number; born: number; run: () => void }
interface Ship { from: number; to: number; dir: V3; side: V3; born: number; life: number; last: number }

const SPEEDS = [0.15, 1, 4, 16];
const FIRE: V3 = [2.4, 1, 0.3], ICE: V3 = [0.6, 1.3, 2.2], DUST: V3 = [0.5, 0.34, 0.22], WHITE: V3 = [2.4, 2.1, 1.8];

export class Game {
  readonly stage: Stage;
  world: World;
  readonly history = new History();
  tool: string | null = null;
  sizes: Record<string, number> = {};
  speed = 1;
  paused = false;
  selected: number | null = null;
  /** Set while the user goes back in time. */
  past: number | null = null;
  ears: Ears = { play: () => {}, hold: () => {} };
  notice: (text: string) => void = () => {};
  changed: () => void = () => {};
  private later: Later[] = [];
  private ships: Ship[] = [];
  private owed = 0;
  private holding: { x: number; y: number; hit?: Hit } | null = null;
  private stroke = 0;
  private drawn: { body: number; at: V3 } | null = null;
  private grabbed: { body: Body; at: V3; vel: V3; time: number; height: number } | null = null;
  private aiming: { at: V3; pull: V3; x: number; y: number } | null = null;

  constructor(canvas: HTMLCanvasElement) {
    this.stage = new Stage(canvas);
    this.world = homeSystem();
    this.begin(this.world);
  }

  get speedIndex(): number { return SPEEDS.indexOf(this.speed); }
  setSpeed(i: number): void { this.speed = SPEEDS[clamp(i, 0, SPEEDS.length - 1)]; this.paused = false; this.changed(); }

  /** Shows another set of worlds. */
  begin(world: World, focus?: number): void {
    this.world = world;
    this.stage.clear(); this.history.clear();
    this.later = []; this.ships = []; this.past = null; this.selected = null; this.holding = null; this.grabbed = null; this.aiming = null;
    const b = world.get(focus ?? -1) ?? world.bodies.find((o) => o.kind === 'rock' && o.biome === 'earth') ?? world.bodies[0];
    if (b) {
      this.stage.focus = 0; this.stage.origin = [...b.pos]; this.stage.look(b); this.stage.dist = this.stage.wantDist * 2.2; this.selected = b.id;
      this.sunny(b); this.stage.yaw = this.stage.wantYaw - 0.7; this.stage.wantPitch = this.stage.pitch = 0.3;
    } else { this.stage.focus = 0; this.stage.origin = [0, 0, 0]; this.stage.wantDist = this.stage.dist = 160; this.stage.wantPitch = this.stage.pitch = 0.7; }
    this.changed();
  }

  pickTool(id: string | null): void { this.tool = this.tool === id ? null : id; this.release(); this.changed(); }
  amount(id: string): number { return this.sizes[id] ?? toolOf(id)?.size?.[1] ?? 0; }

  /** Turns the camera to the side of a body where the sun shines. */
  private sunny(b: Body): void {
    const sun = this.world.bodies.filter((o) => o.kind === 'star' && o !== b).sort((p, q) => len(sub(p.pos, b.pos)) - len(sub(q.pos, b.pos)))[0];
    if (!sun || b.kind === 'hole') return;
    const s = unit(sub(sun.pos, b.pos)), want = Math.atan2(s[0], s[2]) + 0.95, turn = Math.PI * 2;
    this.stage.wantYaw += ((((want - this.stage.wantYaw) % turn) + turn * 1.5) % turn) - turn / 2;
  }

  select(b: Body | undefined): void {
    this.selected = b?.id ?? null;
    if (b) { if (b.id !== this.stage.focus) this.sunny(b); this.stage.look(b); }
    this.changed();
  }

  // ---- time ---------------------------------------------------------------

  frame(real: number): void {
    const before = this.world.time;
    this.stage.effects.now = before;
    if (this.past === null && !this.paused) {
      // After the tab was away, carry on from where it stopped.
      this.owed = Math.min(this.owed + Math.min(real, 0.1) * this.speed, 40 * STEP);
      while (this.owed >= STEP) { this.world.step(); this.owed -= STEP; this.history.record(this.world.time, () => this.world.snapshot()); }
      this.stage.effects.now = this.world.time;
      this.hold(real);
      this.runLater();
      const passed = this.world.time - before;
      this.react(this.world.events.splice(0));
      this.people(passed);
      this.fly();
      this.trails(passed);
    } else if (this.past === null) this.hold(real);
    this.stage.frame(this.world, real, this.past === null ? this.world.time - before : 0);
    if (this.selected !== null && !this.world.get(this.selected)) { this.selected = null; this.changed(); }
  }

  /** Goes back to a moment of the last minute and waits there. */
  rewind(time: number): void {
    const f = this.history.at(clamp(time, this.history.start, this.history.end));
    if (!f) return;
    this.release();
    this.past = f.time;
    this.world.restore(f);
    this.world.time = f.time;
    this.recallAt = f.time;
    if (this.selected === null && this.world.get(this.stage.focus)) this.selected = this.stage.focus;
  }
  private recallAt: number | null = null;

  /** Carries on from the moment gone back to. */
  resume(): void {
    if (this.past === null) return;
    const t = this.past;
    this.stage.frame(this.world, 0, 0);
    if (this.recallAt !== null) this.stage.recall(t);
    this.stage.forget(t); this.history.cut(t);
    this.later = this.later.filter((l) => l.born <= t && l.at > t); this.ships = this.ships.filter((s) => s.born <= t);
    this.past = null; this.recallAt = null; this.owed = 0;
    this.changed();
  }
  /** While looking back the ground is shown as it was too. */
  showPast(): void { if (this.past !== null) this.stage.recall(this.past); }

  private after(seconds: number, run: () => void): void { this.later.push({ at: this.world.time + seconds, born: this.world.time, run }); }
  private runLater(): void {
    const due = this.later.filter((l) => l.at <= this.world.time);
    if (!due.length) return;
    this.later = this.later.filter((l) => l.at > this.world.time);
    for (const l of due) l.run();
  }

  // ---- marks on the ground --------------------------------------------------

  private paint(b: Body, brush: Brush, keep = true): void {
    const s = this.stage.surface(b.id);
    if (!s) return;
    if (keep) this.stage.remember(b.id, this.world.time);
    this.stage.painter.paint(s, b, brush);
  }

  private spot(b: Body, at: V3, up = 1): V3 { return mul(toWorld(at, b.tilt, b.angle), b.radius * up); }

  /** A hole of `size` radians, with everything that comes with it. */
  private crater(b: Body, at: V3, size: number, hot = 1.1, hurts = true): void {
    const s = clamp(size, 0.008, 1.15), t = this.world.time, up = toWorld(at, b.tilt, b.angle), spot = this.spot(b, at), r = b.radius;
    this.paint(b, { at, size: s, shape: 'crater', dig: Math.min(3.4, 0.1 + s * 3.3), heat: hot * clamp(0.35 + s * 4, 0, 1.3), scorch: 0.9, crack: 0 });
    if (s > 0.16) this.paint(b, { at, size: Math.min(2.6, s * 2.7), shape: 'cracks', crack: clamp(s * 1.6), heat: 0.15 }, false);
    this.stage.effects.blast(b.id, spot, r * s * 1.5, 0.9 + s * 3.2, [1, 1, 1], t, up);
    this.stage.effects.spray({ body: b.id, at: spot, vel: mul(up, r * (0.35 + s * 1.5)), spread: 0.75, around: r * s * 0.35, count: 60 + s * 900, life: 1.4 + s * 5, size: r * (0.006 + s * 0.028), tone: FIRE, drag: 0.5 });
    this.stage.effects.spray({ body: b.id, at: spot, vel: mul(up, r * (0.12 + s * 0.4)), spread: 1.1, around: r * s * 0.6, count: 40 + s * 300, life: 3 + s * 7, size: r * (0.02 + s * 0.08), tone: mul(DUST, 0.35), drag: 0.9 });
    b.dust = clamp(b.dust + s * s * 1.1);
    if (s > 0.3) { b.water = Math.max(0, b.water - s * 0.05); b.temp += s * 60; }
    if (this.near(b)) this.stage.shake = Math.min(1.6, this.stage.shake + s * 2.2);
    this.ears.play('boom', clamp(s * 2.2, 0.12, 1));
    if (hurts) this.world.hurt(b, s * s * 0.95, up, 0.8 + s);
  }

  private near(b: Body): boolean { return b.id === this.stage.focus && this.stage.dist < b.radius * 40; }

  // ---- what the world reports -----------------------------------------------

  private react(events: SimEvent[]): void {
    let room = 10;
    const t = this.world.time;
    for (const e of events) {
      if (e.type === 'impact') {
        const b = e.body, ratio = e.size / b.radius;
        if (b.kind === 'rock' && this.world.get(b.id)) {
          if (e.kind === 'debris' && (room-- <= 0 || ratio < 0.004)) continue;
          const size = e.kind === 'body' ? clamp(ratio * 1.5, 0.3, 1.1) : clamp(ratio * 2.3 * clamp(e.speed / (b.radius * 4), 0.5, 2) ** 0.4, 0.008, 1.1);
          this.crater(b, e.at, size, e.kind === 'comet' ? 0.6 : 1.1, e.kind !== 'body');
          if (e.kind === 'comet') {
            b.water = clamp(b.water + ratio * 0.9); b.air = clamp(b.air + ratio * 0.3);
            this.stage.effects.spray({ body: b.id, at: this.spot(b, e.at), vel: mul(e.dir, b.radius * 0.7), spread: 1, count: 500, life: 4, size: b.radius * 0.03, tone: ICE, drag: 0.8 });
            this.ears.play('splash', 0.7);
          }
        } else if (b.kind === 'gas') { b.scars.push({ at: e.at, size: clamp(ratio * 9, 0.15, 1.2), time: t }); this.gasHit(b, e.dir, clamp(ratio * 5, 0.05, 0.5)); }
        else if (b.kind === 'star' && ratio > 0.004) b.scars.push({ at: e.at, size: clamp(ratio * 3, 0, 0.3), time: t });
        else if (b.kind === 'hole') b.scars.push({ at: e.at, size: 0.15, time: t });
      } else if (e.type === 'melt') {
        const at = unit(toLocalOf(e.body, e.dir));
        this.crater(e.body, at, 1.05, 1.5, false);
        this.paint(e.body, { at, size: 3.2, shape: 'cracks', crack: 0.9, heat: 0.7, dig: 0.05 }, false);
        e.body.temp += 700; e.body.dust = 1;
      } else if (e.type === 'shatter') this.burst(e.body, e.dir, e.force);
      else if (e.type === 'swallow') this.swallowed(e.by, e.body, e.dir);
      else if (e.type === 'ring') { this.notice(`${e.body.name} has a new ring`); this.ears.play('crack', 0.8); }
    }
    for (const b of this.world.bodies) if (b.scars.length > 16) b.scars.splice(0, b.scars.length - 16);
  }

  private gasHit(b: Body, dir: V3, k: number): void {
    const t = this.world.time, at = mul(dir, b.radius);
    this.stage.effects.blast(b.id, at, b.radius * k, 1.8, [1, 0.8, 0.6], t, dir);
    this.stage.effects.spray({ body: b.id, at, vel: mul(dir, b.radius * 0.35), spread: 0.8, around: b.radius * k * 0.3, count: 500, life: 3, size: b.radius * 0.02, tone: FIRE, drag: 0.7 });
    this.ears.play('boom', clamp(k * 2));
  }

  private burst(b: Body, dir: V3, force: number): void {
    const t = this.world.time, r = b.radius, seen = this.near(b);
    this.stage.shatter(b, dir, force, t);
    // The body is gone, so its fire hangs in open space and drifts with the wreck.
    const at = [...b.pos] as V3;
    this.stage.effects.blast(0, at, r * 1.9, 3.4, [1, 1, 1], t, onSphere(Math.random));
    this.stage.effects.blast(0, add(at, mul(dir, r * 0.6)), r * 1.3, 2.4, [1.2, 1, 0.9], t, dir);
    for (const [speed, tone, count] of [[1.5, WHITE, 500], [0.8, mul(FIRE, 0.55), 1700], [0.35, mul(DUST, 0.4), 700]] as [number, V3, number][]) this.stage.effects.spray({ body: 0, at, vel: [0, 0, 0], spread: r * speed, around: r * 0.7, count, life: 7, size: r * 0.035, tone, drag: 0.18 });
    if (seen) { this.stage.shake = 1.7; this.stage.flash = Math.max(this.stage.flash, 0.25); }
    this.ears.play('crack', 1); this.ears.play('boom', 1);
    this.notice(`${b.name} is gone`);
  }

  private swallowed(by: Body, b: Body, dir: V3): void {
    const t = this.world.time, at = mul(dir, by.radius), local = toLocalOf(by, dir);
    if (by.kind === 'hole') {
      by.radius = Math.min(26, by.radius);
      by.scars.push({ at: local, size: 1, time: t });
      const side = unit(cross([0, 1, 0], dir));
      for (let i = 0; i < 5; i++) this.stage.effects.spray({ body: by.id, at: mul(add(mul(dir, Math.cos(i * 0.4)), mul(side, Math.sin(i * 0.4))), by.radius * (3 - i * 0.3)), vel: mul(add(mul(side, 1), mul(dir, -0.5)), by.radius * 1.4), spread: 0.3, around: b.radius * 0.7, count: 500, life: 2.6, size: by.radius * 0.03, tone: FIRE });
      this.ears.play('swallow', 1);
    } else if (by.kind === 'star') {
      by.scars.push({ at: local, size: 0.8, time: t });
      this.stage.effects.blast(by.id, at, Math.max(b.radius * 2.4, by.radius * 0.25), 3, by.tint, t, dir);
      this.stage.effects.spray({ body: by.id, at, vel: mul(dir, by.radius * 0.6), spread: 0.6, around: b.radius, count: 1600, life: 5, size: by.radius * 0.025, tone: FIRE, drag: 0.5 });
      this.ears.play('boom', 0.8);
    } else { by.scars.push({ at: local, size: 1.6, time: t }); this.gasHit(by, dir, 0.5); }
    this.notice(by.kind === b.kind && by.kind === 'star' ? `${by.name} and ${b.name} have become one star` : `${by.name} swallowed ${b.name}`);
  }

  // ---- people ----------------------------------------------------------------

  private people(dt: number): void {
    if (dt <= 0) return;
    for (const b of this.world.bodies) {
      const s = this.stage.surface(b.id);
      if (!s) continue;
      const had = b.people;
      live(b, s.cover, dt);
      if (had > 0.01 && b.people <= 0) { this.notice(`Nobody is left on ${b.name}`); b.tech = 0; }
      if (s.towns.length && Math.random() < launchRate(b) * dt) this.launch(b, s.towns[Math.floor(Math.random() * s.towns.length)]);
      const guard = defence(b);
      if (guard <= 0) continue;
      for (const r of this.world.rocks) {
        if (r.kind === 'debris' || r.size > b.radius * 0.3) continue;
        const off = sub(r.pos, b.pos), d = len(off);
        if (d > b.radius * 5 || Math.random() > guard * dt * 0.9) continue;
        r.born = -1e9;
        const at = sub(r.pos, b.pos), town = s.towns.map((v) => this.spot(b, v)).sort((p, q) => len(sub(p, at)) - len(sub(q, at)))[0] ?? mul(unit(off), b.radius);
        for (let i = 0; i < 14; i++) this.stage.effects.spray({ body: b.id, at: add(town, mul(sub(at, town), i / 14)), vel: [0, 0, 0], spread: b.radius * 0.01, count: 8, life: 0.7, size: b.radius * 0.02, tone: [0.7, 1.6, 2.6] });
        this.stage.effects.blast(b.id, at, Math.max(r.size * 3, b.radius * 0.12), 1.1, [0.9, 1, 1.2], this.world.time, unit(off));
        this.stage.effects.spray({ body: b.id, at, vel: mul(unit(off), b.radius * 0.3), spread: 1.2, count: 260, life: 1.8, size: b.radius * 0.014, tone: FIRE });
        this.ears.play('zap', 0.5);
        break;
      }
    }
  }

  private launch(b: Body, town: V3): void {
    const free = this.world.bodies.filter((o) => o !== b && o.kind === 'rock' && o.people < 0.01 && o.air > 0.15 && o.temp > -20 && o.temp < 45);
    const to = b.tech > 0.7 && free.length && Math.random() < 0.3 ? free[Math.floor(Math.random() * free.length)] : undefined;
    this.ships.push({ from: b.id, to: to?.id ?? 0, dir: town, side: unit(cross(town, onSphere(Math.random))), born: this.world.time, life: to ? 9 : 5.5, last: 0 });
    if (this.near(b)) this.ears.play('launch', 0.3);
  }

  private fly(): void {
    this.ships = this.ships.filter((s) => {
      const b = this.world.get(s.from), to = this.world.get(s.to), t = (this.world.time - s.born) / s.life;
      if (!b) return false;
      if (t >= 1) {
        if (to && to.kind === 'rock') { this.paint(to, { at: onSphere(Math.random), size: 0.22, shape: 'soft', city: 0.5 }); this.notice(`Settlers from ${b.name} land on ${to.name}`); }
        return false;
      }
      if (this.world.time - s.last < 0.03) return true;
      s.last = this.world.time;
      const up = 1.01 + 0.42 * (1 - (1 - t) ** 2), a = t * t * 1.5, at = mul(add(mul(s.dir, Math.cos(a)), mul(s.side, Math.sin(a))), up);
      this.stage.effects.spray({ body: b.id, at: this.spot(b, at), vel: [0, 0, 0], spread: b.radius * 0.004, count: 5, life: 1.3, size: b.radius * 0.007, tone: [2.6, 1.7, 0.9] });
      return true;
    });
  }

  private trails(dt: number): void {
    if (dt <= 0) return;
    for (const r of this.world.rocks) {
      if (r.kind === 'debris' && (r.heat < 0.4 || Math.random() > 0.12)) continue;
      const cold = r.kind === 'comet';
      this.stage.effects.spray({ body: 0, at: [...r.pos], vel: mul(r.vel, cold ? 0.5 : 0.72), spread: 0.05, around: r.size * 0.7, count: r.kind === 'debris' ? 2 : 9, life: cold ? 1.5 : 0.8, size: r.size * (cold ? 1.5 : 1), tone: cold ? mul(ICE, 0.6) : mul(FIRE, 0.7) });
    }
  }

  // ---- the hand -----------------------------------------------------------------

  /** A tool is put down at a point of the screen. Returns false when the camera should have the drag. */
  press(x: number, y: number): boolean {
    const tool = toolOf(this.tool);
    if (!tool || this.past !== null) return false;
    const hit = this.stage.pick(this.world, x, y, tool.how === 'hold' ? 0 : 22);
    if (tool.how === 'hold') { if (!hit) return false; this.holding = { x, y, hit }; this.stroke = 1; this.drawn = null; this.ears.hold(tool.id === 'laser' ? 'laser' : tool.id === 'freeze' ? 'freeze' : tool.group === 'paint' ? 'paint' : null); return true; }
    if (tool.how === 'throw') {
      if (!hit) return false;
      this.grabbed = { body: hit.body, at: [...hit.body.pos], vel: [...hit.body.vel], time: performance.now(), height: hit.body.pos[1] };
      if (this.stage.focus === hit.body.id) this.stage.focus = 0;
      return true;
    }
    if (tool.how === 'place') {
      const at = this.stage.plane(x, y);
      if (!at) { this.notice('Tilt the view to see the plane of the orbits'); return true; }
      this.aiming = { at, pull: [0, 0, 0], x, y };
      this.preview();
      return true;
    }
    return !!hit;
  }

  move(x: number, y: number): void {
    if (this.holding) { this.holding.x = x; this.holding.y = y; }
    if (this.grabbed) {
      const at = this.stage.plane(x, y, this.grabbed.height), g = this.grabbed, now = performance.now(), dt = Math.max(0.008, (now - g.time) / 1000);
      if (!at || !this.world.get(g.body.id)) return;
      const v = mul(sub(at, g.at), 1 / dt);
      g.vel = [mix(g.vel[0], v[0], 0.35), mix(g.vel[1], v[1], 0.35), mix(g.vel[2], v[2], 0.35)];
      g.at = at; g.time = now;
    }
    if (this.aiming) {
      const at = this.stage.plane(x, y);
      this.aiming.pull = at && Math.hypot(x - this.aiming.x, y - this.aiming.y) > 12 ? mul(sub(at, this.aiming.at), 0.35) : [0, 0, 0];
      this.preview();
    }
  }

  /** Lifted without having been dragged: a tap. */
  tap(x: number, y: number): void {
    const tool = toolOf(this.tool);
    if (tool && tool.how === 'tap' && this.past === null) { const hit = this.stage.pick(this.world, x, y, 22); if (hit) { this.strike(tool.id, hit); return; } }
    if (tool) return;
    const hit = this.stage.pick(this.world, x, y, 26);
    if (hit) this.select(hit.body);
  }

  /** The finger is lifted, or the browser took it away. */
  release(done = false): void {
    this.holding = null; this.ears.hold(null); this.stage.effects.beam.visible = false; this.stage.path.visible = false;
    if (this.grabbed) {
      const { body, vel, time } = this.grabbed, most = 26, fast = len(vel), still = performance.now() - time > 120;
      if (this.world.get(body.id)) body.vel = still ? this.world.orbitVelocity(body.pos, body) : mul(vel, fast > most ? most / fast : 1);
      this.grabbed = null;
      if (!still && fast > 2) this.ears.play('whoosh', 0.6);
    }
    if (this.aiming) {
      const { at, pull } = this.aiming;
      this.aiming = null;
      if (done) this.create(at, pull);
    }
  }

  private newBody(): Partial<Body> {
    const id = this.tool!, r = this.amount(id);
    if (id === 'planet') return { radius: r, mass: 3 * (r / 2) ** 3, ...PLANETS[Math.floor(Math.random() * PLANETS.length)] };
    if (id === 'moon') return { moon: true, radius: r, mass: 0.06 * (r / 0.5) ** 3, biome: r > 0.8 ? 'ice' : 'bare' };
    if (id === 'gas') return { radius: r, mass: 6 * (r / 5) ** 3, ring: Math.random() < 0.4 ? 0.8 : 0 };
    if (id === 'star') return { radius: r, mass: 500 * (r / 14) ** 2, lum: (r / 14) ** 2, tint: r < 10 ? [1, 0.46, 0.2] : r < 18 ? [1, 0.72, 0.36] : [0.6, 0.76, 1] };
    return { radius: r, mass: 300 * r };
  }

  private create(at: V3, pull: V3): void {
    const id = this.tool, kind = id === 'planet' || id === 'moon' ? 'rock' : (id as 'gas' | 'star' | 'hole'), over = this.newBody();
    if (this.world.bodies.length >= 40) { this.notice('Forty worlds is the limit. Destroy one first.'); return; }
    const near = this.world.bodies.find((b) => len(sub(b.pos, at)) < b.radius + over.radius! * 1.1);
    if (near) { this.notice(`Too close to ${near.name}`); return; }
    const b = place(this.world, kind, at, { ...over, vel: len(pull) ? add(this.world.orbitVelocity(at), pull) : this.world.orbitVelocity(at) });
    this.stage.effects.spray({ body: b.id, at: [0, 0, 0], vel: [0, 0, 0], spread: b.radius * 1.3, around: b.radius, count: 500, life: 1.5, size: b.radius * 0.03, tone: [1.6, 1.3, 1] });
    this.ears.play('chime', 0.6);
    if (!this.stage.focus || !this.world.get(this.stage.focus)) this.select(b); else this.selected = b.id;
    this.notice(`${b.name} is born`);
    this.changed();
  }

  /** Draws where a new body would go. */
  private preview(): void {
    if (!this.aiming) return;
    const line = this.stage.path, p = line.geometry.getAttribute('position'), rest = this.stage.origin;
    let at = [...this.aiming.at] as V3, v = add(this.world.orbitVelocity(at), this.aiming.pull);
    const lord = this.world.ruler(at), base = lord ? [...lord.pos] as V3 : [0, 0, 0] as V3, m = lord?.mass ?? 0;
    v = sub(v, lord?.vel ?? [0, 0, 0]);
    const r0 = Math.max(1, len(sub(at, base))), dt = m ? (0.035 * r0) / Math.max(0.2, Math.sqrt(m / r0)) : 0.4;
    for (let i = 0; i < 240; i++) {
      p.setXYZ(i, at[0] - rest[0], at[1] - rest[1], at[2] - rest[2]);
      const off = sub(base, at), d = Math.max(0.5, len(off));
      if (lord && d < lord.radius) continue;
      v = add(v, mul(off, (m / d ** 3) * dt)); at = add(at, mul(v, dt));
    }
    p.needsUpdate = true;
    line.visible = true;
  }

  /** Tools that work as long as they are held. */
  private hold(real: number): void {
    if (this.grabbed) { const g = this.grabbed; if (this.world.get(g.body.id)) { g.body.pos = [...g.at]; g.body.vel = [0, 0, 0]; g.body.strain = 0; } return; }
    const h = this.holding, beam = this.stage.effects.beam;
    beam.visible = false;
    if (!h || !this.tool) return;
    h.hit = this.stage.pick(this.world, h.x, h.y);
    if (!h.hit) return;
    const b = h.hit.body, at = h.hit.local, size = this.amount(this.tool), id = this.tool, t = this.world.time;
    if (id === 'laser') {
      const eye = this.stage.camera, side = new THREE.Vector3(0.35, 0.55, 0).applyQuaternion(eye.quaternion).multiplyScalar(this.stage.dist * 0.5), from = eye.position.clone().add(side), to = new THREE.Vector3(...add(sub(b.pos, this.stage.origin), mul(h.hit.world, b.radius * 0.97)));
      beam.position.copy(to); beam.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), from.clone().sub(to).normalize());
      const w = b.radius * Math.min(size, 0.09) * 0.45; beam.scale.set(w, from.distanceTo(to), w); beam.visible = true;
    }
    this.stroke += real * 14;
    if (this.stroke < 1) return;
    const k = Math.min(3, this.stroke); this.stroke = 0;
    if (b.kind !== 'rock') {
      if (id === 'laser' && b.kind === 'gas' && Math.random() < 0.3) b.scars.push({ at, size: 0.2 + size * 4, time: t });
      if (id === 'meteors') this.fling(b, h.hit.world, b.radius * size, 'asteroid', 0.35);
      return;
    }
    // A quick stroke must be a line, not a row of dots.
    const from = this.drawn?.body === b.id ? this.drawn.at : at, gap = Math.acos(clamp(dot(from, at), -1, 1)), marks = clamp(Math.ceil(gap / (size * 0.55)), 1, 14), along: V3[] = [];
    for (let i = 1; i <= marks; i++) along.push(unit(add(mul(from, 1 - i / marks), mul(at, i / marks))));
    this.drawn = { body: b.id, at };
    const soft = (more: Partial<Brush>) => { for (const p of along) this.paint(b, { at: p, size, shape: 'soft', ...more }); };
    if (id === 'raise') soft({ raise: 0.035 * k });
    if (id === 'lower') soft({ dig: 0.035 * k });
    if (id === 'forest') soft({ forest: 0.16 * k, scorch: -0.12 * k });
    if (id === 'city') soft({ city: 0.16 * k, scorch: -0.12 * k });
    if (id === 'ice') soft({ ice: 0.14 * k });
    if (id === 'mend') { soft({ mend: 0.13 * k, heat: -0.2 * k, scorch: -0.2 * k }); b.integrity = clamp(b.integrity + size * 0.012 * k); b.dust *= 0.98; }
    if (id === 'freeze') { soft({ ice: 0.09 * k, heat: -0.15 * k }); b.warmth = Math.max(-240, b.warmth - size * 1.1 * k); this.stage.effects.spray({ body: b.id, at: this.spot(b, at, 1.02), vel: mul(h.hit.world, b.radius * 0.12), spread: 1.4, around: b.radius * size * 0.7, count: 26, life: 1.4, size: b.radius * 0.012, tone: ICE, drag: 1 }); }
    if (id === 'laser') {
      soft({ dig: 0.09 * k, heat: 0.5 * k, scorch: 0.3 * k });
      for (const p of along) this.paint(b, { at: p, size: size * 1.7, shape: 'soft', forest: -0.5, city: -0.5, ice: -0.5, scorch: 0.1 }, false);
      this.stage.effects.spray({ body: b.id, at: this.spot(b, at), vel: mul(h.hit.world, b.radius * 0.45), spread: 0.8, count: 26, life: 0.9, size: b.radius * 0.008, tone: FIRE });
      this.stage.shake = Math.max(this.stage.shake, 0.25);
      this.world.hurt(b, size * 0.05 * k, h.hit.world, 0.7);
    }
    if (id === 'meteors') for (let i = 0; i < k; i++) this.fling(b, unit(add(h.hit.world, mul(onSphere(Math.random), 0.55))), b.radius * size * (0.5 + Math.random()), 'asteroid', 0.35);
  }

  /** Sends a rock on its way to a place on a body. */
  private fling(b: Body, up: V3, size: number, kind: 'asteroid' | 'comet', slant = 0.75): void {
    const side = unit(cross(up, onSphere(Math.random))), way = unit(add(up, mul(side, slant))), far = b.radius * 5.5, speed = Math.max(b.radius * 4.6, 1.4 * Math.sqrt((2 * b.mass) / b.radius));
    this.world.throwRock(add(b.pos, add(mul(up, b.radius), mul(way, far))), add(b.vel, mul(way, -speed)), size, kind, 0.5);
  }

  /** Tools that need one tap. */
  private strike(id: string, hit: Hit): void {
    const b = hit.body, at = hit.local, size = this.amount(id), t = this.world.time, rock = b.kind === 'rock';
    if (id === 'ring') {
      if (b.kind !== 'rock' && b.kind !== 'gas') { this.notice('Rings only hold around planets'); return; }
      b.ring = b.ring > 0.05 ? 0 : 0.85; this.ears.play('chime', 0.5); return;
    }
    if (id === 'nova') {
      if (b.kind !== 'star') { this.notice('Only a star can go supernova'); return; }
      this.explode(b); return;
    }
    if (id === 'asteroid' || id === 'comet') { this.fling(b, hit.world, b.radius * size, id); this.ears.play('whoosh', 0.5); return; }
    if (id === 'nuke' && b.kind === 'gas') { b.scars.push({ at, size: 0.8, time: t }); this.gasHit(b, hit.world, 0.3); return; }
    if (!rock) { this.notice(`That does nothing to ${b.kind === 'gas' ? 'a gas giant' : b.kind === 'star' ? 'a star' : 'a black hole'}`); return; }
    if (id === 'nuke') {
      this.ears.play('launch', 0.5);
      const id_ = b.id, start = 2.2;
      for (let i = 0; i < 24; i++) this.after(i * 0.03, () => { const o = this.world.get(id_); if (o) this.stage.effects.spray({ body: id_, at: this.spot(o, at, 1 + start * (1 - i / 24)), vel: [0, 0, 0], spread: o.radius * 0.01, count: 14, life: 0.5, size: o.radius * 0.022, tone: WHITE }); });
      this.after(0.74, () => {
        const o = this.world.get(id_); if (!o) return;
        const up = toWorld(at, o.tilt, o.angle), spot = this.spot(o, at), r = o.radius;
        this.paint(o, { at, size: size * 0.75, shape: 'crater', dig: 0.06 + size * 0.5, heat: 1.3, scorch: 1 });
        this.paint(o, { at, size: size * 2.4, shape: 'soft', forest: -1, city: -1, ice: -1, scorch: 0.8, plague: 0.6 }, false);
        this.stage.effects.blast(o.id, spot, r * size * 1.7, 2.2, [1.3, 1.2, 1.1], this.world.time, up);
        this.stage.effects.blast(o.id, mul(spot, 1 + size * 0.9), r * size * 1.1, 4.2, [0.8, 0.7, 0.7], this.world.time, up);
        this.stage.effects.spray({ body: o.id, at: spot, vel: mul(up, r * size * 1.8), spread: 0.35, around: r * size * 0.2, count: 900, life: 4.5, size: r * size * 0.2, tone: mul(FIRE, 0.45), drag: 1.1 });
        o.dust = clamp(o.dust + size * 0.6); if (this.near(o)) { this.stage.shake = Math.min(1.5, 0.5 + size * 3); this.stage.flash = 0.35; }
        this.ears.play('boom', 0.9); this.world.hurt(o, size * size * 0.5, up, 0.8);
      });
    }
    if (id === 'volcano') {
      const id_ = b.id;
      for (let i = 0; i < 70; i++) this.after(i * 0.16, () => {
        const o = this.world.get(id_); if (!o) return;
        const up = toWorld(at, o.tilt, o.angle), r = o.radius;
        if (i % 3 === 0) this.paint(o, { at, size, shape: 'cone', raise: i < 40 ? 0.022 : 0, heat: 0.22, scorch: 0.06 });
        this.stage.effects.spray({ body: id_, at: mul(this.spot(o, at), 1 + Math.min(i, 40) * 0.0011), vel: mul(up, r * 0.42), spread: 0.42, around: r * size * 0.06, count: 34, life: 1.8, size: r * 0.011, tone: FIRE, drag: 0.4 });
        this.stage.effects.spray({ body: id_, at: this.spot(o, at, 1.04), vel: mul(up, r * 0.16), spread: 0.8, around: r * size * 0.1, count: 8, life: 4, size: r * 0.045, tone: mul(DUST, 0.35), drag: 0.7 });
        o.dust = clamp(o.dust + size * 0.004);
        if (i % 12 === 0) { this.ears.play('boom', 0.22); if (this.near(o)) this.stage.shake = Math.max(this.stage.shake, 0.35); }
      });
    }
    if (id === 'quake') {
      const id_ = b.id;
      for (let i = 0; i < 9; i++) this.after(i * 0.3, () => { const o = this.world.get(id_); if (!o) return; this.paint(o, { at, size: size * (0.35 + i * 0.09), shape: 'cracks', crack: 0.3, heat: 0.07, dig: 0.018, raise: 0.02 }); if (this.near(o)) this.stage.shake = Math.max(this.stage.shake, 0.9 - i * 0.05); });
      this.ears.play('crack', 0.7); this.world.hurt(b, size * 0.08, hit.world, 0.7);
    }
    if (id === 'plague') {
      const s = this.stage.surface(b.id);
      if (!s || s.cover.city < 0.0005) { this.notice(`${b.name} has no cities to infect`); return; }
      this.paint(b, { at, size: Math.max(size, 0.05), shape: 'soft', plague: 0.9 }); this.ears.play('splash', 0.3);
    }
    if (id === 'core') {
      const id_ = b.id;
      this.paint(b, { at, size: 0.06, shape: 'soft', dig: 1.4, heat: 2 });
      for (let i = 0; i < 12; i++) this.after(i * 0.24, () => { const o = this.world.get(id_); if (!o) return; this.paint(o, { at: i % 2 ? onSphere(Math.random) : at, size: 0.7 + i * 0.22, shape: 'cracks', crack: 0.3, heat: 0.12 + i * 0.02, dig: 0.02 }); if (this.near(o)) this.stage.shake = Math.max(this.stage.shake, 0.3 + i * 0.09); if (i % 3 === 0) this.ears.play('crack', 0.35 + i * 0.05); });
      this.after(3, () => { const o = this.world.get(id_); if (o) this.world.hurt(o, 9, onSphere(Math.random), 1.7); });
      this.notice(`${b.name} has three seconds left`);
    }
    this.changed();
  }

  private explode(star: Body): void {
    const id = star.id;
    this.notice(`${star.name} is about to go`);
    this.ears.play('nova', 1);
    for (let i = 0; i < 8; i++) this.after(i * 0.28, () => { const s = this.world.get(id); if (s) { s.scars.push({ at: onSphere(Math.random), size: 0.3 + i * 0.12, time: this.world.time }); s.radius *= i < 6 ? 0.965 : 1.06; } });
    this.after(2.4, () => {
      const s = this.world.get(id); if (!s) return;
      const r = s.radius, t = this.world.time, at = [...s.pos] as V3, home = this.stage.focus === id;
      for (const b of this.world.bodies) if (b.kind === 'rock') {
        const d = len(sub(b.pos, at)), k = clamp((r * 9) / d - 0.3);
        if (k > 0) this.paint(b, { at: toLocalOf(b, unit(sub(at, b.pos))), size: 1.7, shape: 'soft', heat: k * 1.4, scorch: k * 2, forest: -k * 2, city: -k * 2, ice: -k * 2 });
        b.air = Math.max(0, b.air - k * 0.6); b.water = Math.max(0, b.water - k * 0.5);
      }
      const rest = this.world.supernova(s);
      for (const [size, life, tone] of [[6, 5, mul(s.tint, 0.8)], [4.5, 9, [0.75, 0.4, 0.9]], [9, 11, [0.3, 0.55, 1]]] as [number, number, V3][]) this.stage.effects.blast(0, at, r * size, life, tone, t, [0.2, 1, 0.1]);
      for (const [speed, tone] of [[7, mul(WHITE, 0.4)], [4, mul(FIRE, 0.35)], [2.5, [0.4, 0.16, 0.55]]] as [number, V3][]) this.stage.effects.spray({ body: 0, at, vel: [0, 0, 0], spread: r * speed * 0.55, around: r * 0.5, count: 2400, life: 12, size: r * 0.07, tone, drag: 0.12 });
      this.stage.flash = 1.4; this.stage.shake = 1.6; this.ears.play('boom', 1);
      if (home) { this.stage.look(rest, this.stage.wantDist * 1.6); this.selected = rest.id; }
      this.notice(rest.kind === 'hole' ? 'It left a black hole' : 'It left a small white star');
      this.changed();
    });
  }
}

const PLANETS: Partial<Body>[] = [{ biome: 'earth' }, { biome: 'earth', water: 0.35 }, { biome: 'desert' }, { biome: 'ice' }, { biome: 'lava' }, { biome: 'bare', air: 0.05 }];
const toLocalOf = (b: Body, dir: V3): V3 => toLocal(dir, b.tilt, b.angle);
