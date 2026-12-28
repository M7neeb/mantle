import * as THREE from 'three';
import { atlas } from '../render/atlas';
import { Stage, STORM, stormAt, WAVE, type Hit } from '../render/stage';
import type { Brush } from '../render/surface';
import { makeBody, type Biome, type Body } from '../sim/body';
import { History } from '../sim/history';
import { Visit } from '../city/visit';
import { weaponOf } from '../city/blast';
import { cellOf, headcount, seaMetres, type Country } from '../sim/nations';
import { begin as startOutbreak, buy, pass, tally as countIll } from '../sim/outbreak';
import { defence, launchRate, live } from '../sim/society';
import { homeSystem, moonOf, place } from '../sim/system';
import { add, clamp, cross, dot, len, mix, mul, onSphere, sub, toLocal, toWorld, unit, type V3 } from '../sim/vec';
import { SHIELD, STEP, World, type SimEvent } from '../sim/world';
import { Fleet } from './fleet';
import { DAYS, Newsroom, The, the, type Story } from './news';
import { Tasks } from './tasks';
import { toolOf } from './tools';

export type SoundName = 'boom' | 'hit' | 'nuke' | 'crack' | 'quake' | 'launch' | 'splash' | 'chime' | 'nova' | 'swallow' | 'zap' | 'whoosh' | 'shield' | 'saucer' | 'storm' | 'siren' | 'fall' | 'collapse' | 'news' | 'twister' | 'blast_near' | 'blast_far' | 'shockwave' | 'glass' | 'debris' | 'rumble' | 'sonic' | 'impact';
export type Held = 'laser' | 'freeze' | 'paint';
/** Loops that run under everything, each at its own level. */
export type Bed = 'city' | 'fire' | 'wind' | 'alarm' | 'hover' | 'beam' | 'space';
/** Where a sound comes from: -1 is far left, 1 far right; `far` is in kilometres. */
export interface Where { pan?: number; far?: number }
export interface Ears { play(name: SoundName, strength?: number, where?: Where): void; hold(name: Held | null): void; bed(name: Bed, level: number): void; duck(k: number): void }
interface Later { at: number; born: number; run: () => void }
interface Ship { from: number; to: number; dir: V3; side: V3; born: number; life: number; last: number }

/** From very slow to very fast. Keys 1 to 4 keep the four first choices of earlier versions. */
export const SPEEDS = [0.05, 0.15, 0.5, 1, 2, 4, 8, 16, 32, 64];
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
  ears: Ears = { play: () => {}, hold: () => {}, bed: () => {}, duck: () => {} };
  notice: (text: string) => void = () => {};
  changed: () => void = () => {};
  readonly tasks = new Tasks((text) => { this.notice(text); this.ears.play('chime', 0.7); });
  /** Number of the country that was tapped. */
  country = 0;
  /** The city that was tapped, as its place in the list, or -1. */
  city = -1;
  /** Set while the player is down in a city. */
  town: Visit | null = null;
  headline: (s: Story) => void = () => {};
  readonly news = new Newsroom((s) => this.headline(s));
  private watched = 0; private sick = 0;
  /** Which sort a tool makes, where there is a choice. */
  sorts: Record<string, string> = {};
  fleets: Fleet[] = [];
  private war: { body: number; at: V3; name: string; country: number } | null = null;
  private tally: { id: number; before: number; people?: Float64Array } | null = null;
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

  /** Fetches the maps that a set of worlds needs, then shows it. */
  async open(world: World, focus?: number): Promise<void> {
    await atlas.load(world.bodies.flatMap((b) => b.real ?? []));
    this.begin(world, focus);
  }

  /** Shows another set of worlds. */
  begin(world: World, focus?: number): void {
    this.world = world;
    this.stage.clear(); this.history.clear();
    this.later = []; this.ships = []; this.past = null; this.selected = null; this.holding = null; this.grabbed = null; this.aiming = null;
    this.fleets = []; this.war = null; this.tally = null; this.country = 0; this.city = -1; this.news.clear(); this.watched = 0;
    this.town?.close(); this.town = null;
    const b = world.get(focus ?? -1) ?? world.bodies.find((o) => o.kind === 'rock' && o.biome === 'earth') ?? world.bodies[0];
    if (b) {
      this.stage.focus = 0; this.stage.origin = [...b.pos]; this.stage.look(b); this.stage.dist = this.stage.wantDist * 2.2; this.selected = b.id;
      this.sunny(b); this.stage.yaw = this.stage.wantYaw - 0.7; this.stage.wantPitch = this.stage.pitch = 0.3;
    } else { this.stage.focus = 0; this.stage.origin = [0, 0, 0]; this.stage.wantDist = this.stage.dist = 160; this.stage.wantPitch = this.stage.pitch = 0.7; }
    this.changed();
  }

  pickTool(id: string | null): void { this.tool = this.tool === id ? null : id; this.release(); this.war = null; this.changed(); }
  amount(id: string): number { return this.sizes[id] ?? toolOf(id)?.size?.[1] ?? 0; }

  /** Turns the camera to the side of a body where the sun shines. */
  private sunny(b: Body): void {
    const sun = this.world.bodies.filter((o) => o.kind === 'star' && o !== b).sort((p, q) => len(sub(p.pos, b.pos)) - len(sub(q.pos, b.pos)))[0];
    if (!sun || b.kind === 'hole') return;
    const s = unit(sub(sun.pos, b.pos)), want = Math.atan2(s[0], s[2]) + 0.95, turn = Math.PI * 2;
    this.stage.wantYaw += ((((want - this.stage.wantYaw) % turn) + turn * 1.5) % turn) - turn / 2;
  }

  select(b: Body | undefined): void {
    if (b?.id !== this.stage.focus) { this.country = 0; this.city = -1; }
    this.selected = b?.id ?? null;
    if (b) { if (b.id !== this.stage.focus) this.sunny(b); this.stage.look(b); }
    this.changed();
  }

  /** The country at a place of a body, if it has countries. */
  nation(b: Body, at: V3): Country | undefined { return b.real === 'earth' ? atlas.census?.at(at) : undefined; }

  /** Lights up a country, and flies there when asked. */
  visit(id: number, fly = true): void {
    const c = atlas.earth?.countries[id - 1], b = this.world.get(this.stage.focus)?.real === 'earth' ? this.world.get(this.stage.focus) : this.world.bodies.find((o) => o.real === 'earth');
    if (!c || !b) return;
    if (b.id !== this.stage.focus) this.select(b);
    this.selected = b.id; this.country = this.stage.chosen = id; this.city = -1;
    if (fly) { this.stage.look(b, b.radius * (1.32 + Math.min(1.7, Math.sqrt(c.area) / 1900) * (this.stage.camera.aspect < 0.8 ? 1.5 : 1))); this.stage.above = c.at; }
    this.changed();
  }

  // ---- cities ------------------------------------------------------------

  get home(): Body | undefined { const b = this.world.get(this.stage.focus); return b?.real === 'earth' ? b : this.world.bodies.find((o) => o.real === 'earth'); }

  /** How many of a city are alive, seen from up here. */
  living(i: number): { people: number; share: number } {
    const c = atlas.earth?.cities[i], b = this.home;
    if (!c || !b) return { people: 0, share: 0 };
    const left = this.stage.surface(b.id)?.left, map = left ? Math.min(1, left[cellOf(c.lon, c.lat) * 4] / 128) : 1, hit = b.strikes.find((s) => s.city === i);
    return { people: Math.max(0, (c.people * (map > 0.97 ? 1 : map) - (hit?.dead ?? 0)) * (1 - (b.outbreak?.dead[c.country] ?? 0))), share: map > 0.97 ? 1 : map };
  }

  /** Flies to a city and marks it. */
  spot(i: number, fly = true): void {
    const c = atlas.earth?.cities[i]; if (!c) return;
    this.visit(c.country, false); this.city = i;
    const b = this.world.get(this.stage.focus);
    if (fly && b) { this.stage.look(b, b.radius * 1.58); this.stage.above = c.at; }
    this.changed();
  }

  /** Goes down into a city. The rest of the world holds its breath meanwhile. */
  async enter(i: number): Promise<void> {
    const c = atlas.earth?.cities[i], b = this.home;
    if (!c || !b || this.town) return;
    if (this.past !== null) this.resume();
    this.release(); this.spot(i);
    const { share } = this.living(i), hit = b.strikes.find((s) => s.city === i), alive = c.people * share * (1 - (b.outbreak?.dead[c.country] ?? 0));
    const t = this.town = new Visit(i, c, alive, 1 - share, this.ears, hit);
    t.resize(...this.stage.screen);
    t.onDone = (o) => {
      const w = weaponOf(o.text)!;
      this.news.struck(this.world.time, c, i, atlas.earth?.countries[c.country - 1], o.text === 'flood' || !w.kt || o.text === 'meteor' || o.text === 'ray' ? o.text : w.name, o.dead, t.dead / Math.max(1, t.people));
      this.tasks.done('city'); if (o.text === 'tsar' || o.text === 'tsar100') this.tasks.done('tsar');
      this.changed();
    };
    this.changed();
    try { await t.open(); if (t.scene) this.stage.warmScene(t.scene.scene, t.scene.camera); } catch (e) { console.warn(e); if (this.town === t) { this.town = null; t.close(); this.notice('This city could not be opened'); } }
    this.changed();
  }

  /** Uses the chosen bomb or disaster at a point of the screen. */
  drop(x: number, y: number): void {
    const t = this.town, s = t?.scene; if (!t || !s || !t.tool) return;
    if (this.paused) { this.paused = false; this.changed(); }
    const p = s.pick(x, y, this.stage.screen); if (p) t.use(t.tool, p.x, p.z);
  }

  /** Back up, with what happened down there. */
  surface(): void {
    const t = this.town, b = this.home; if (!t) return;
    const r = t.result, before = b?.strikes.find((s) => s.city === t.index);
    this.town = null; t.close();
    if (b && (r || before)) {
      b.strikes = [...b.strikes.filter((s) => s.city !== t.index), ...(r ? [r] : [])];
      const strongest = r ? Math.max(0, ...r.deeds.map((d) => d.kt)) : 0;
      if (strongest > 1) { this.paint(b, { at: t.city.at, size: clamp(0.006 + Math.cbrt(strongest) * 0.0012, 0.008, 0.06), shape: 'soft', scorch: 0.14 }); this.stage.effects.blast(b.id, this.spotOf(b, t.city.at), b.radius * 0.03, 5, [0.8, 0.6, 0.5], this.world.time, toWorld(t.city.at, b.tilt, b.angle)); }
    }
    this.stage.resize(); this.changed();
  }

  // ---- disease -------------------------------------------------------------

  infect(name: string, from: number): void {
    const b = this.home, e = atlas.earth; if (!b || !e) return;
    b.outbreak = startOutbreak(name.trim() || 'Grey fever', from, e.countries.length); this.sick = 0;
    this.news.tell(this.world.time, `Doctors in ${the(e.countries[from - 1].name)} puzzle over a few odd cases`, 'health', { country: from });
    this.tasks.done('outbreak'); this.changed();
  }
  evolve(id: string): void { const b = this.home; if (b?.outbreak) { const was = b.outbreak; b.outbreak = buy(was, id); if (b.outbreak !== was) this.ears.play('chime', 0.4); this.changed(); } }
  endOutbreak(): void { const b = this.home; if (b) { b.outbreak = undefined; this.changed(); } }

  private spread(b: Body, dt: number): void {
    const o = b.outbreak, census = atlas.census; if (!o || !census || o.over === 'won') return;
    this.sick += dt * DAYS; if (this.sick < 0.5) return;
    const list = census.data.countries, t = this.world.time, days = Math.min(3, this.sick); this.sick = 0;
    const n = b.outbreak = pass(o, list, census.next, days, Math.random), say = (key: string, text: string, big = false, country?: number) => this.news.once(`ob${key}`, t, text, 'health', { big, country });
    if (n.known && !o.known) say('known', `A new disease has a name: ${n.name}. Health ministers meet tonight`, true);
    for (const c of list) {
      if (n.shut[c.id] && !o.shut[c.id] && c.people > 8e6) say(`shut${c.id}`, `${The(c.name)} closes its borders because of ${n.name}`, false, c.id);
      if (n.known && n.ill[c.id] > 0 && o.ill[c.id] <= 0 && c.people > 3e7) say(`in${c.id}`, `First case of ${n.name} in ${the(c.name)}`, false, c.id);
    }
    const all = countIll(n, list);
    for (const m of [1e6, 1e7, 1e8, 1e9]) if (n.known && all.ill > m) say(`ill${m}`, `${n.name}: more than ${headcount(m)} people are ill`, m > 1e7);
    for (const m of [1e4, 1e6, 1e8]) if (all.dead > m) say(`dead${m}`, `${n.name} has killed ${headcount(all.dead)}`, true);
    for (const [k, text] of [[0.25, 'Laboratories share a first lead on a cure'], [0.5, `A drug against ${n.name} works in mice`], [0.75, 'Trials of the cure begin on volunteers']] as [number, string][]) if (n.cure > k) say(`cure${k}`, text);
    if (n.cure >= 1) say('cured', `There is a cure for ${n.name}. Planes full of it take off tonight`, true);
    if (n.over && !o.over) { this.news.tell(t, n.over === 'cured' ? `The last patient with ${n.name} goes home` : `${n.name} has taken nearly everyone`, 'health', { big: true }); this.tasks.done(n.over === 'won' ? 'pandemic' : 'cure'); this.changed(); }
  }

  private report(b: Body): void {
    const s = this.stage.surface(b.id), e = atlas.earth, t = this.world.time;
    if (!s?.people || !e || t - this.watched < 1) return;
    this.watched = t;
    this.news.watch(t, { countries: e.countries, cities: e.cities, now: s.people, sea: seaMetres(b.water), temp: b.temp, dust: b.dust });
  }

  leave(): void { this.city = -1; this.country = this.stage.chosen = 0; this.stage.above = null; this.changed(); }

  // ---- time ---------------------------------------------------------------

  frame(real: number): void {
    if (this.town?.scene) {
      const t = this.town, glare = t.frame(real, this.paused);
      this.stage.show(t.scene!.scene, t.scene!.camera, real, glare);
      this.ears.bed('space', 0);
      return;
    }
    this.ears.bed('space', this.town ? 0 : 0.6);
    const before = this.world.time;
    this.stage.effects.now = before;
    if (this.past === null && !this.paused && !this.town) {
      // After the tab was away, carry on from where it stopped.
      this.owed = Math.min(this.owed + Math.min(real, 0.1) * this.speed, Math.max(40, this.speed * 1.3) * STEP);
      while (this.owed >= STEP) { this.world.step(); this.owed -= STEP; this.history.record(this.world.time, () => this.world.snapshot()); }
      this.stage.effects.now = this.world.time;
      this.hold(real);
      this.runLater();
      const passed = this.world.time - before;
      this.react(this.world.events.splice(0));
      this.people(passed);
      this.fly();
      this.raid(passed);
      this.trails(passed);
    } else if (this.past === null && !this.town) this.hold(real);
    this.stage.fly(this.fleets.flatMap((f) => f.seen(this.world, this.world.time)), this.world);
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
    const t = this.past, names = new Set(this.world.bodies.map((b) => b.id));
    if (this.gone.some((g) => g.time > t && names.has(g.id))) this.tasks.done('undo');
    this.gone = this.gone.filter((g) => g.time <= t);
    this.fleets = this.fleets.filter((f) => f.born <= t); for (const f of this.fleets) f.forget(t);
    this.tally = null; this.war = null; this.news.cut(t);
    this.stage.frame(this.world, 0, 0);
    if (this.recallAt !== null) this.stage.recall(t);
    this.stage.forget(t); this.history.cut(t);
    this.later = this.later.filter((l) => l.born <= t && l.at > t); this.ships = this.ships.filter((s) => s.born <= t);
    this.past = null; this.recallAt = null; this.owed = 0;
    this.changed();
  }
  /** While looking back the ground is shown as it was too. */
  showPast(): void { if (this.past !== null) this.stage.recall(this.past); }

  private gone: { id: number; time: number }[] = [];

  after(seconds: number, run: () => void): void { this.later.push({ at: this.world.time + seconds, born: this.world.time, run }); }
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

  private spotOf(b: Body, at: V3, up = 1): V3 { return mul(toWorld(at, b.tilt, b.angle), b.radius * up); }

  /** A hole of `size` radians, with everything that comes with it. */
  private crater(b: Body, at: V3, size: number, hot = 1.1, hurts = true): void {
    const s = clamp(size, 0.008, 1.15), t = this.world.time, up = toWorld(at, b.tilt, b.angle), spot = this.spotOf(b, at), r = b.radius;
    this.paint(b, { at, size: s, shape: 'crater', dig: Math.min(3.4, 0.1 + s * 3.3), heat: hot * clamp(0.35 + s * 4, 0, 1.3), scorch: 0.9, crack: 0 });
    if (s > 0.16) this.paint(b, { at, size: Math.min(2.6, s * 2.7), shape: 'cracks', crack: clamp(s * 1.6), heat: 0.15 }, false);
    this.stage.effects.blast(b.id, spot, r * s * 1.5, 0.9 + s * 3.2, [1, 1, 1], t, up);
    this.stage.effects.spray({ body: b.id, at: spot, vel: mul(up, r * (0.35 + s * 1.5)), spread: 0.75, around: r * s * 0.35, count: 60 + s * 900, life: 1.4 + s * 5, size: r * (0.006 + s * 0.028), tone: FIRE, drag: 0.5 });
    this.stage.effects.spray({ body: b.id, at: spot, vel: mul(up, r * (0.12 + s * 0.4)), spread: 1.1, around: r * s * 0.6, count: 40 + s * 300, life: 3 + s * 7, size: r * (0.02 + s * 0.08), tone: mul(DUST, 0.35), drag: 0.9 });
    b.dust = clamp(b.dust + s * s * 1.1);
    if (b.name === 'Moon') this.tasks.done('moon');
    this.mourn(b);
    if (s > 0.3) { b.water = Math.max(0, b.water - s * 0.05); b.temp += s * 60; }
    if (this.near(b)) this.stage.shake = Math.min(1.6, this.stage.shake + s * 2.2);
    this.ears.play(s < 0.16 ? 'hit' : 'boom', clamp(s * 2.6, 0.15, 1));
    if (hurts) this.world.hurt(b, s * s * 0.95, up, 0.8 + s);
  }

  /** True when a shield took the blow instead. */
  private guarded(b: Body, dir: V3, cost: number): boolean {
    if (b.shield <= 0) return false;
    b.shield = Math.max(0, b.shield - cost);
    this.absorb(b, dir, 0.1);
    return true;
  }
  private absorb(b: Body, dir: V3, size: number): void {
    const t = this.world.time;
    this.stage.blocked.push({ body: b.id, at: toLocalOf(b, dir), time: t });
    if (this.stage.blocked.length > 60) this.stage.blocked.shift();
    this.stage.effects.spray({ body: b.id, at: mul(dir, b.radius * SHIELD), vel: mul(dir, b.radius * 0.3), spread: 0.9, count: 120 + size * 900, life: 1.4, size: b.radius * 0.014, tone: [0.7, 1.7, 2.6], drag: 0.8 });
    this.ears.play('shield', 0.8);
    if (b.shield <= 0) this.notice(`The shield of ${b.name} is down`);
  }

  /** Counts the people now and again a little later, and says what the difference is. */
  private mourn(b: Body): void {
    if (this.tally || b.people < 0.002) return;
    const s = this.stage.surface(b.id), id = b.id;
    this.tally = { id, before: b.people, people: s?.people?.slice() };
    const say = () => {
      const o = this.world.get(id), was = this.tally;
      this.tally = null;
      if (!o || !was) return;
      const lost = (was.before - o.people) * 1e9, now = this.stage.surface(id)?.people;
      if (lost < 2e5 || o.people <= 0) return;
      let worst = 0;
      if (now && was.people) for (let i = 1; i < now.length; i++) if (was.people[i] - now[i] > (worst ? was.people[worst] - now[worst] : 0)) worst = i;
      const place = worst && atlas.earth ? `, most of them in ${atlas.earth.countries[worst - 1].name}` : '';
      this.notice(`${headcount(lost)} people lost${place}`);
      if (o === this.home) this.news.tell(this.world.time, `${headcount(lost)} dead in a few days${place}`, 'daily', { country: worst || undefined, big: lost > 1e7 });
    };
    this.after(5, say);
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
            this.stage.effects.spray({ body: b.id, at: this.spotOf(b, e.at), vel: mul(e.dir, b.radius * 0.7), spread: 1, count: 500, life: 4, size: b.radius * 0.03, tone: ICE, drag: 0.8 });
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
      } else if (e.type === 'blocked') { this.absorb(e.body, e.dir, clamp(e.size / e.body.radius)); if (e.body.people > 0.01) this.tasks.done('shield'); }
      else if (e.type === 'shatter') { this.gone.push({ id: e.body.id, time: t }); this.tasks.done(e.cut ? 'halve' : 'break'); if (e.body.name === 'Moon' && this.world.bodies.some((b) => b.name === 'Earth' && len(sub(b.pos, e.body.pos)) < b.radius * 2)) this.tasks.done('moonfall'); this.burst(e.body, e.dir, e.force, e.cut); }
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

  private burst(b: Body, dir: V3, force: number, cut = false): void {
    const t = this.world.time, r = b.radius, seen = this.near(b);
    this.stage.shatter(b, dir, force, t, cut);
    // The body is gone, so its fire hangs in open space and drifts with the wreck.
    const at = [...b.pos] as V3;
    if (cut) {
      this.stage.effects.spray({ body: 0, at, vel: [0, 0, 0], spread: r * 0.7, around: r * 0.7, count: 1500, life: 5, size: r * 0.03, tone: mul(FIRE, 0.7), drag: 0.25 });
      this.stage.shake = 1; this.stage.flash = Math.max(this.stage.flash, 0.2); this.ears.play('crack', 1); this.notice(`${b.name} is cut in two`);
      return;
    }
    this.stage.effects.blast(0, at, r * 1.9, 3.4, [1, 1, 1], t, onSphere(Math.random));
    this.stage.effects.blast(0, add(at, mul(dir, r * 0.6)), r * 1.3, 2.4, [1.2, 1, 0.9], t, dir);
    for (const [speed, tone, count] of [[1.5, WHITE, 500], [0.8, mul(FIRE, 0.55), 1700], [0.35, mul(DUST, 0.4), 700]] as [number, V3, number][]) this.stage.effects.spray({ body: 0, at, vel: [0, 0, 0], spread: r * speed, around: r * 0.7, count, life: 7, size: r * 0.035, tone, drag: 0.18 });
    if (seen) { this.stage.shake = 1.7; this.stage.flash = Math.max(this.stage.flash, 0.25); }
    this.ears.play('crack', 1); this.ears.play('boom', 1);
    this.notice(`${b.name} is gone`);
  }

  private swallowed(by: Body, b: Body, dir: V3): void {
    const t = this.world.time, at = mul(dir, by.radius), local = toLocalOf(by, dir);
    this.gone.push({ id: b.id, time: t });
    if (by.kind === 'star' && b.kind === 'star') this.tasks.done('stars');
    if (by.kind === 'hole') {
      this.tasks.done('hole');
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
      if (b.real === 'earth' && atlas.census && !s.people) continue;
      if (b === this.home) { this.spread(b, dt); this.report(b); }
      live(b, s.cover, dt, s.people && s.people[0] / 1e9);
      if (had > 0 && b.people <= 0) { this.notice(`Nobody is left on ${b.name}`); b.tech = 0; if (b.name === 'Earth') this.tasks.done('empty'); }
      if (b.name === 'Mars' && s.cover.forest > 0.05 && b.temp > 0 && b.temp < 35) this.tasks.done('mars');
      if (s.people && b.water > 0.56 && this.drowned(s.people)) this.tasks.done('dutch');
      if (s.towns.length && Math.random() < launchRate(b) * dt) this.launch(b, s.towns[Math.floor(Math.random() * s.towns.length)]);
      const guard = defence(b);
      if (guard <= 0) continue;
      for (const r of this.world.rocks) {
        if (r.kind === 'debris' || r.size > b.radius * 0.05) continue;
        const off = sub(r.pos, b.pos), d = len(off);
        if (d > b.radius * 5 || Math.random() > guard * dt * 0.9) continue;
        r.born = -1e9;
        const at = sub(r.pos, b.pos), town = s.towns.map((v) => this.spotOf(b, v)).sort((p, q) => len(sub(p, at)) - len(sub(q, at)))[0] ?? mul(unit(off), b.radius);
        for (let i = 0; i < 14; i++) this.stage.effects.spray({ body: b.id, at: add(town, mul(sub(at, town), i / 14)), vel: [0, 0, 0], spread: b.radius * 0.01, count: 8, life: 0.7, size: b.radius * 0.02, tone: [0.7, 1.6, 2.6] });
        this.stage.effects.blast(b.id, at, Math.max(r.size * 3, b.radius * 0.12), 1.1, [0.9, 1, 1.2], this.world.time, unit(off));
        this.stage.effects.spray({ body: b.id, at, vel: mul(unit(off), b.radius * 0.3), spread: 1.2, count: 260, life: 1.8, size: b.radius * 0.014, tone: FIRE });
        this.ears.play('zap', 0.5);
        break;
      }
    }
  }

  private drowned(people: Float64Array): boolean { const c = atlas.earth?.countries.find((o) => o.name === 'Netherlands'); return !!c && people[c.id] < c.people * 0.1; }

  private raid(dt: number): void {
    if (!this.fleets.length || dt <= 0) return;
    const t = this.world.time;
    this.fleets = this.fleets.filter((f) => {
      const b = this.world.get(f.body);
      if (!b || t - f.born > f.length + 2) return false;
      const guard = defence(b);
      f.ships.forEach((s, i) => {
        if (s.fell !== null) return;
        const p = f.place(i, t);
        if (!p) return;
        if (guard > 0 && Math.random() < guard * dt * 0.05) { this.shoot(f, i); return; }
        if (!p.over || t - s.last < 0.12) return;
        s.last = t;
        const up = this.spotOf(b, p.at, p.high), down = this.spotOf(b, p.at), dir = unit(down);
        if (this.guarded(b, dir, 0.004)) return;
        for (let k = 0; k < 9; k++) this.stage.effects.spray({ body: b.id, at: add(down, mul(sub(up, down), k / 9)), vel: [0, 0, 0], spread: b.radius * 0.006, count: 4, life: 0.35, size: b.radius * 0.02, tone: [0.5, 2.2, 1.1] });
        this.stage.effects.spray({ body: b.id, at: down, vel: mul(dir, b.radius * 0.2), spread: 0.9, count: 9, life: 0.8, size: b.radius * 0.008, tone: FIRE });
        this.paint(b, { at: p.at, size: 0.055, shape: 'soft', city: -0.3, forest: -0.2, heat: 0.1, scorch: 0.12 });
        this.mourn(b);
      });
      if (f.ships.every((s) => s.fell !== null)) {
        if (!f.beaten) { f.beaten = true; this.notice('The invaders are beaten'); this.news.tell(this.world.time, 'The last saucer is down. People dance on the wreck', 'space', { big: true }); this.tasks.done('invaders'); }
        return t - Math.max(...f.ships.map((s) => s.fell!)) < 60;
      }
      return true;
    });
  }

  /** Brings down one of the visitors. */
  private shoot(f: Fleet, i: number): void {
    const b = this.world.get(f.body), p = f.place(i, this.world.time);
    if (!b || !p || f.ships[i].fell !== null) return;
    f.ships[i].fell = this.world.time;
    const at = this.spotOf(b, p.at, p.high);
    this.stage.effects.blast(b.id, at, b.radius * 0.13, 1.2, [0.7, 1.3, 1], this.world.time, unit(at));
    this.stage.effects.spray({ body: b.id, at, vel: mul(unit(at), -b.radius * 0.15), spread: 1.6, count: 260, life: 2, size: b.radius * 0.014, tone: [1, 1.8, 0.9] });
    this.ears.play('zap', 0.6); this.ears.play('boom', 0.3);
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
        if (to && to.kind === 'rock') { this.paint(to, { at: onSphere(Math.random), size: 0.22, shape: 'soft', city: 0.5 }); this.notice(`Settlers from ${b.name} land on ${to.name}`); this.tasks.done('settle'); }
        return false;
      }
      if (this.world.time - s.last < 0.03) return true;
      s.last = this.world.time;
      const up = 1.01 + 0.42 * (1 - (1 - t) ** 2), a = t * t * 1.5, at = mul(add(mul(s.dir, Math.cos(a)), mul(s.side, Math.sin(a))), up);
      this.stage.effects.spray({ body: b.id, at: this.spotOf(b, at), vel: [0, 0, 0], spread: b.radius * 0.004, count: 5, life: 1.3, size: b.radius * 0.007, tone: [2.6, 1.7, 0.9] });
      return true;
    });
  }

  private trails(dt: number): void {
    if (dt <= 0) return;
    for (const c of this.world.bodies) if (c.comet) {
      const sun = this.world.bodies.find((b) => b.kind === 'star'), off = sun && sub(c.pos, sun.pos), d = off ? len(off) : 1e9, warm = clamp(1.25 - d / 260);
      if (!off || warm <= 0) continue;
      this.stage.effects.spray({ body: 0, at: [...c.pos], vel: add(mul(c.vel, 0.6), mul(unit(off), 5 + 7 * warm)), spread: 0.045, around: c.radius * 1.4, count: Math.ceil(5 * warm), life: 6, size: 0.3 + 0.5 * warm, tone: [0.28, 0.4, 0.6] });
    }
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
    if (this.past === null && this.shootAt(x, y)) return;
    if (tool && tool.how === 'tap' && this.past === null) { const hit = this.stage.pick(this.world, x, y, 22); if (hit) { this.strike(tool.id, hit); return; } }
    if (tool) return;
    const hit = this.stage.pick(this.world, x, y, 26);
    if (!hit) return;
    const c = hit.body.id === this.stage.focus && hit.away < 1e5 ? this.nation(hit.body, hit.local) : undefined, was = this.country;
    if (hit.body.id !== this.stage.focus) this.select(hit.body);
    else if (hit.body.real === 'earth' && atlas.earth && this.cityAt(x, y, hit.body)) this.selected = hit.body.id;
    else if (hit.body.real === 'earth' && atlas.earth) { if (c && c.id !== was) this.visit(c.id, false); else this.leave(); this.selected = hit.body.id; }
    else this.select(hit.body);
  }

  /** The city whose dot is under the finger. */
  cityAt(x: number, y: number, b: Body): boolean {
    let best = -1, near = 20;
    for (const n of this.dots) { const d = Math.hypot(n.x - x, n.y + 3 - y); if (d < near) { near = d; best = n.city; } }
    if (best < 0 || b.id !== this.stage.focus) return false;
    this.spot(best, false); return true;
  }
  /** Cities whose names are on the screen now. */
  dots: { city: number; x: number; y: number }[] = [];

  private shootAt(x: number, y: number): boolean {
    for (const f of this.fleets) for (let i = 0; i < f.ships.length; i++) {
      const b = this.world.get(f.body), p = b && f.place(i, this.world.time);
      if (!b || !p || f.ships[i].fell !== null) continue;
      const at = add(b.pos, this.spotOf(b, p.at, p.high)), s = this.stage.project(at);
      if (s && Math.hypot(s.x - x, s.y - y) < Math.max(24, s.scale * b.radius * 0.1) && this.stage.inSight(at, b)) { this.shoot(f, i); return true; }
    }
    return false;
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
    if (id === 'planet') { const sort = this.sorts.planet ?? 'any'; return { radius: r, mass: 3 * (r / 2) ** 3, ...(sort === 'any' ? PLANETS[Math.floor(Math.random() * PLANETS.length)] : SORTS[sort] ?? { biome: sort as Biome }) }; }
    if (id === 'moon') return { moon: true, radius: r, mass: 0.06 * (r / 0.5) ** 3, biome: r > 0.8 ? 'ice' : 'bare' };
    if (id === 'gas') return { ...(this.sorts.gas && this.sorts.gas !== 'any' ? { real: this.sorts.gas, tint: [0.86, 0.72, 0.52] as V3 } : {}), radius: r, mass: 6 * (r / 5) ** 3, ring: Math.random() < 0.4 ? 0.8 : 0 };
    if (id === 'star') return { radius: r, mass: 500 * (r / 14) ** 2, lum: (r / 14) ** 2, tint: r < 10 ? [1, 0.46, 0.2] : r < 18 ? [1, 0.72, 0.36] : [0.6, 0.76, 1] };
    return { radius: r, mass: 300 * r };
  }

  private create(at: V3, pull: V3): void {
    const real = this.newBody().real;
    // The map of a real world may still have to be fetched.
    if (real && !atlas.get(real)) { const tool = this.tool, world = this.world; void atlas.load([real]).then(() => { if (this.world === world && this.tool === tool) { if (atlas.get(real)) this.create(at, pull); else this.notice('That map could not be fetched. Check the connection.'); } }); return; }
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
    const g = this.world.rules.gravity, r0 = Math.max(1, len(sub(at, base))), dt = m ? (0.035 * r0) / Math.max(0.2, Math.sqrt((m * g) / r0)) : 0.4;
    for (let i = 0; i < 240; i++) {
      p.setXYZ(i, at[0] - rest[0], at[1] - rest[1], at[2] - rest[2]);
      const off = sub(base, at), d = Math.max(0.5, len(off));
      if (lord && d < lord.radius) continue;
      v = add(v, mul(off, ((m * g) / d ** 3) * dt)); at = add(at, mul(v, dt));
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
    if (id === 'grow' || id === 'shrink') {
      const [low, high] = b.kind === 'rock' ? [0.1, 6] : b.kind === 'gas' ? [1.5, 14] : b.kind === 'star' ? [3, 40] : [0.4, 26];
      const r = clamp(b.radius * Math.exp((id === 'grow' ? 0.55 : -0.55) * real), low, high), f = r / b.radius;
      b.radius = r; b.mass *= f ** (b.kind === 'star' ? 2 : b.kind === 'hole' ? 1 : 3);
      if (b.kind === 'star') b.lum *= f * f;
      return;
    }
    this.stroke += real * 14;
    if (this.stroke < 1) return;
    const k = Math.min(3, this.stroke); this.stroke = 0;
    if (id === 'laser' && this.guarded(b, h.hit.world, 0.012 * k)) return;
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
    if (id === 'freeze') { soft({ ice: 0.09 * k, heat: -0.15 * k }); b.warmth = Math.max(-240, b.warmth - size * 1.1 * k); this.stage.effects.spray({ body: b.id, at: this.spotOf(b, at, 1.02), vel: mul(h.hit.world, b.radius * 0.12), spread: 1.4, around: b.radius * size * 0.7, count: 26, life: 1.4, size: b.radius * 0.012, tone: ICE, drag: 1 }); }
    if (id === 'laser') {
      soft({ dig: 0.09 * k, heat: 0.5 * k, scorch: 0.3 * k });
      for (const p of along) this.paint(b, { at: p, size: size * 1.7, shape: 'soft', forest: -0.5, city: -0.5, ice: -0.5, scorch: 0.1 }, false);
      this.stage.effects.spray({ body: b.id, at: this.spotOf(b, at), vel: mul(h.hit.world, b.radius * 0.45), spread: 0.8, count: 26, life: 0.9, size: b.radius * 0.008, tone: FIRE });
      this.stage.shake = Math.max(this.stage.shake, 0.25);
      this.world.hurt(b, size * 0.05 * k, h.hit.world, 0.7); this.mourn(b);
    }
    if (id === 'meteors') for (let i = 0; i < k; i++) this.fling(b, unit(add(h.hit.world, mul(onSphere(Math.random), 0.55))), b.radius * size * (0.5 + Math.random()), 'asteroid', 0.35);
  }

  /** Sends a rock on its way to a place on a body. */
  fling(b: Body, up: V3, size: number, kind: 'asteroid' | 'comet', slant = 0.75): void {
    const side = unit(cross(up, onSphere(Math.random))), way = unit(add(up, mul(side, slant))), far = b.radius * 5.5, speed = Math.max(b.radius * 4.6, 1.4 * Math.sqrt((2 * b.mass) / b.radius));
    this.world.throwRock(add(b.pos, add(mul(up, b.radius), mul(way, far))), add(b.vel, mul(way, -speed)), size, kind, 0.5);
  }

  /** Tools that need one tap. */
  strike(id: string, hit: Pick<Hit, 'body' | 'local' | 'world'>, size = this.amount(id)): void {
    const b = hit.body, at = hit.local, t = this.world.time, rock = b.kind === 'rock';
    if (id === 'belt') {
      if (b.kind === 'hole') { this.notice('A black hole would eat it'); return; }
      if (b.belts.length >= 5) { this.notice(`${b.name} has all the belts it can hold`); return; }
      b.belts = [...b.belts, { kind: 'rocks', r: b.radius * size, wide: b.radius * size * 0.11, count: 1500, seed: Math.ceil(Math.random() * 1e6) }];
      this.ears.play('chime', 0.5); return;
    }
    if (id === 'swarm') {
      if (b.kind !== 'star') { this.notice('Mirrors need a star to catch light from'); return; }
      const n = b.belts.filter((o) => o.kind === 'mirrors').length;
      if (n >= 4) { b.belts = b.belts.filter((o) => o.kind !== 'mirrors'); this.notice(`${b.name} shines freely again`); return; }
      b.belts = [...b.belts, { kind: 'mirrors', r: b.radius * (1.5 + n * 0.32), wide: b.radius * 0.06, count: 700, seed: Math.ceil(Math.random() * 1e6) }];
      this.tasks.done('swarm'); this.notice(`Mirrors take ${(n + 1) * 18}% of the light`); this.ears.play('chime', 0.6); return;
    }
    if (id === 'shield') {
      if (b.kind !== 'rock' && b.kind !== 'gas') { this.notice('Shields only fit planets and moons'); return; }
      b.shield = b.shield > 0 ? 0 : 1; if (b.shield) this.stage.blocked.push({ body: b.id, at, time: t });
      this.ears.play('chime', 0.6); return;
    }
    if (id === 'implode') { this.implode(b); return; }
    if (id === 'moonfall') { this.moonfall(b); return; }
    if (id === 'flare') { if (b.kind !== 'star') { this.notice('Tap a star. The flare finds the nearest living world.'); return; } this.flare(b); return; }
    if (id === 'ring') {
      if (b.kind !== 'rock' && b.kind !== 'gas') { this.notice('Rings only hold around planets'); return; }
      b.ring = b.ring > 0.05 ? 0 : 0.85; if (b.ring && b.name === 'Earth') this.tasks.done('ring'); this.ears.play('chime', 0.5); return;
    }
    if (id === 'nova') {
      if (b.kind !== 'star') { this.notice('Only a star can go supernova'); return; }
      this.explode(b); return;
    }
    if (id === 'asteroid' || id === 'comet') { this.fling(b, hit.world, b.radius * size, id); this.ears.play('whoosh', 0.5); return; }
    if (id === 'nuke' && b.kind === 'gas') { b.scars.push({ at, size: 0.8, time: t }); this.gasHit(b, hit.world, 0.3); return; }
    if (!rock) { this.notice(`That does nothing to ${b.kind === 'gas' ? 'a gas giant' : b.kind === 'star' ? 'a star' : 'a black hole'}`); return; }
    if (id === 'life') { this.seed(b); return; }
    if (id === 'halve') { if (!this.guarded(b, hit.world, 0.6)) this.world.breakUp(b, hit.world, 1, true, true); this.changed(); return; }
    if (id === 'invaders') { this.invade(b, at); return; }
    if (id === 'war') { this.battle(b, at); return; }
    if (id === 'storm') {
      if (b.air < 0.1) { this.notice(`${b.name} has too little air for a storm`); return; }
      this.storm(b, at); return;
    }
    if (id === 'tsunami') {
      if (b.water < 0.12) { this.notice(`${b.name} has no sea`); return; }
      this.wave(b, at, size); return;
    }
    if (id === 'core' && this.guarded(b, hit.world, 0.5)) return;
    if (id === 'nuke') {
      this.ears.play('launch', 0.5);
      const id_ = b.id, start = 2.2;
      for (let i = 0; i < 24; i++) this.after(i * 0.03, () => { const o = this.world.get(id_); if (o) this.stage.effects.spray({ body: id_, at: this.spotOf(o, at, 1 + start * (1 - i / 24)), vel: [0, 0, 0], spread: o.radius * 0.01, count: 14, life: 0.5, size: o.radius * 0.022, tone: WHITE }); });
      this.after(0.74, () => {
        const o = this.world.get(id_); if (o) this.detonate(o, at, size);
      });
    }
    if (id === 'volcano') {
      const id_ = b.id;
      for (let i = 0; i < 70; i++) this.after(i * 0.16, () => {
        const o = this.world.get(id_); if (!o) return;
        const up = toWorld(at, o.tilt, o.angle), r = o.radius;
        if (i % 3 === 0) this.paint(o, { at, size, shape: 'cone', raise: i < 40 ? 0.022 : 0, heat: 0.22, scorch: 0.06 });
        this.stage.effects.spray({ body: id_, at: mul(this.spotOf(o, at), 1 + Math.min(i, 40) * 0.0011), vel: mul(up, r * 0.42), spread: 0.42, around: r * size * 0.06, count: 34, life: 1.8, size: r * 0.011, tone: FIRE, drag: 0.4 });
        this.stage.effects.spray({ body: id_, at: this.spotOf(o, at, 1.04), vel: mul(up, r * 0.16), spread: 0.8, around: r * size * 0.1, count: 8, life: 4, size: r * 0.045, tone: mul(DUST, 0.35), drag: 0.7 });
        o.dust = clamp(o.dust + size * 0.004);
        if (i % 12 === 0) { this.ears.play('boom', 0.22); if (this.near(o)) this.stage.shake = Math.max(this.stage.shake, 0.35); }
      });
    }
    if (id === 'quake') {
      const id_ = b.id;
      for (let i = 0; i < 9; i++) this.after(i * 0.3, () => { const o = this.world.get(id_); if (!o) return; this.paint(o, { at, size: size * (0.35 + i * 0.09), shape: 'cracks', crack: 0.3, heat: 0.07, dig: 0.018, raise: 0.02 }); if (this.near(o)) this.stage.shake = Math.max(this.stage.shake, 0.9 - i * 0.05); });
      this.ears.play('quake', 0.9); this.world.hurt(b, size * 0.08, hit.world, 0.7); this.mourn(b);
    }
    if (id === 'plague') {
      const s = this.stage.surface(b.id);
      if (!s || s.cover.city < 0.0005) { this.notice(`${b.name} has no cities to infect`); return; }
      this.mourn(b); this.paint(b, { at, size: Math.max(size, 0.05), shape: 'soft', plague: 0.9 }); this.ears.play('splash', 0.3);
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

  /** A nuclear blast on the ground, or on the shield above it. */
  private detonate(o: Body, at: V3, size: number): void {
    if (this.guarded(o, toWorld(at, o.tilt, o.angle), 0.05 + size * 0.5)) return;
    const up = toWorld(at, o.tilt, o.angle), spot = this.spotOf(o, at), r = o.radius;
    this.paint(o, { at, size: size * 0.75, shape: 'crater', dig: 0.06 + size * 0.5, heat: 1.3, scorch: 1 });
    this.paint(o, { at, size: size * 2.4, shape: 'soft', forest: -1, city: -1, ice: -1, scorch: 0.8, plague: 0.6 }, false);
    this.stage.effects.blast(o.id, spot, r * size * 1.7, 2.2, [1.3, 1.2, 1.1], this.world.time, up);
    this.stage.effects.blast(o.id, mul(spot, 1 + size * 0.9), r * size * 1.1, 4.2, [0.8, 0.7, 0.7], this.world.time, up);
    this.stage.effects.spray({ body: o.id, at: spot, vel: mul(up, r * size * 1.8), spread: 0.35, around: r * size * 0.2, count: 900, life: 4.5, size: r * size * 0.2, tone: mul(FIRE, 0.45), drag: 1.1 });
    o.dust = clamp(o.dust + size * 0.6); this.mourn(o); if (this.near(o)) { this.stage.shake = Math.min(1.5, 0.5 + size * 3); if (size > 0.08) this.stage.flash = 0.35; }
    this.ears.play('nuke', size > 0.08 ? 1 : 0.5); this.world.hurt(o, size * size * 0.5, up, 0.8);
  }

  /** Two places on a world trade missiles. On the Earth the first tap picks who starts and the second whom they strike. */
  private battle(b: Body, at: V3): void {
    const s = this.stage.surface(b.id), c = this.nation(b, at);
    if (b.real === 'earth' && atlas.earth) {
      if (!c) { this.notice('Tap a country'); return; }
      if (!this.war || this.war.body !== b.id || this.war.country === c.id) { this.war = { body: b.id, at, name: c.name, country: c.id }; this.stage.chosen = this.country = c.id; this.notice(`${c.name} takes aim. Now tap its target.`); this.changed(); return; }
      this.notice(`${this.war.name} and ${c.name} are at war`); this.news.tell(this.world.time, `${The(this.war.name)} and ${the(c.name)} are at war. The first missiles are in the air`, 'war', { country: c.id, big: true });
      this.exchange(b, this.targets(this.war.country), this.targets(c.id), 9);
      this.war = null; this.tasks.done('war'); return;
    }
    const towns = [...(s?.towns ?? [])].sort((p, q) => dot(q, at) - dot(p, at));
    if (towns.length < 2) { this.notice(`${b.name} has nobody to fight`); return; }
    this.notice(`War on ${b.name}`);
    const half = Math.ceil(towns.length / 2);
    this.exchange(b, towns.slice(0, half), towns.slice(half), 9); this.tasks.done('war');
  }

  /** Places in a country worth aiming at. */
  targets(id: number): V3[] {
    const e = atlas.earth!, c = e.countries[id - 1], wide = Math.min(0.35, Math.sqrt(c.area) / 6371 / 2.6), own = e.cities.filter((o) => o.country === id).slice(0, 14).map((o) => o.at);
    for (let i = 0; own.length < 6 && i < 60; i++) { const p = unit(add(c.at, mul(onSphere(Math.random), wide))); if (atlas.census!.at(p)?.id === id) own.push(p); }
    return own.length ? own : [c.at];
  }

  exchange(b: Body, one: V3[], two: V3[], each: number): void {
    const any = (l: V3[]) => l[Math.floor(Math.random() * l.length)];
    for (let i = 0; i < each; i++) {
      this.after(i * 0.75 + Math.random() * 0.4, () => this.missile(b.id, any(one), any(two), 0.05));
      // The answer comes a little later.
      this.after(2 + i * 0.75 + Math.random() * 0.4, () => this.missile(b.id, any(two), any(one), 0.05));
    }
  }

  private missile(id: number, from: V3, to: V3, size: number): void {
    const far = Math.acos(clamp(dot(from, to), -1, 1)), life = 1.2 + far * 1.1, steps = Math.round(life / 0.04), top = 0.06 + far * 0.16;
    if (!this.world.get(id)) return;
    this.ears.play('launch', 0.25);
    for (let i = 0; i <= steps; i++) this.after(i * 0.04, () => {
      const o = this.world.get(id); if (!o) return;
      const k = i / steps, at = unit(far > 3.1 ? add(mul(from, 1 - k), add(mul(to, k), [0, 0.3 * Math.sin(k * Math.PI), 0])) : add(mul(from, Math.sin((1 - k) * far) / Math.max(1e-4, Math.sin(far))), mul(to, Math.sin(k * far) / Math.max(1e-4, Math.sin(far)))));
      this.stage.effects.spray({ body: id, at: this.spotOf(o, far < 1e-3 ? to : at, 1.005 + top * Math.sin(k * Math.PI)), vel: [0, 0, 0], spread: o.radius * 0.002, count: 5, life: 1.5, size: o.radius * 0.007, tone: [2.6, 1.5, 0.8] });
      if (i === steps) this.detonate(o, to, size);
    });
  }

  storm(b: Body, at: V3): void {
    const s = { at, time: this.world.time }, id = b.id;
    b.storms = [...b.storms.slice(-2), s];
    this.ears.play('storm', 0.9); this.mourn(b);
    for (let i = 3; i < STORM; i++) this.after(i, () => {
      const o = this.world.get(id);
      if (!o || !o.storms.some((x) => x.time === s.time)) return;
      this.paint(o, { at: stormAt(s, this.world.time), size: 0.13, shape: 'soft', city: -0.16, forest: -0.06 });
      if (i % 9 === 0) { this.ears.play('storm', 0.5); this.mourn(o); }
    });
  }

  wave(b: Body, at: V3, size: number): void {
    const id = b.id, s = { at, time: this.world.time };
    b.waves = [...b.waves.slice(-2), s];
    this.ears.play('splash', 1); this.ears.play('boom', 0.5); this.mourn(b);
    if (this.near(b)) this.stage.shake = Math.max(this.stage.shake, 0.7);
    for (let i = 1; i < 28; i++) this.after(i * 0.3, () => {
      const o = this.world.get(id), r = i * 0.3 * WAVE;
      if (o && r < size) this.paint(o, { at, size: r, shape: 'wave', dig: 0.95 * (1 - (r / size) ** 2) });
      if (i % 8 === 0) this.ears.play('splash', 0.4);
    });
  }

  private invade(b: Body, at: V3): void {
    if (this.fleets.length >= 3) { this.notice('Three fleets at once is all there is'); return; }
    const s = this.stage.surface(b.id), towns = b.real === 'earth' && atlas.earth ? atlas.earth.cities.slice(0, 700).map((c) => c.at) : s?.towns ?? [], near = towns.filter((v) => dot(v, at) > 0.45);
    this.fleets.push(new Fleet(b.id, this.world.time, 9, near.length > 4 ? near : towns));
    this.notice('They have come for the cities. Tap a saucer to shoot it down.'); if (b.real === 'earth') this.news.tell(this.world.time, 'Objects above the cities. They are not ours', 'space', { big: true });
    this.ears.play('saucer', 0.9);
  }

  /** Turns a dead world into a living one, bit by bit. */
  private seed(b: Body): void {
    const id = b.id, blue: V3 = [0.24, 0.54, 1], sky = b.sky ?? (b.biome === 'earth' ? blue : [0.9, 0.6, 0.4]), clouds = b.clouds ?? [1, 1, 1], cloudy = b.cloudy;
    this.notice(`Life takes hold on ${b.name}`); this.ears.play('chime', 0.8);
    for (let i = 1; i <= 60; i++) this.after(i * 0.25, () => {
      const o = this.world.get(id); if (!o) return;
      const k = i / 60, soft = (p: V3, q: V3): V3 => [mix(p[0], q[0], k), mix(p[1], q[1], k), mix(p[2], q[2], k)];
      o.water = mix(o.water, 0.48, 0.06); o.air = mix(o.air, 0.6, 0.06); o.cloudy = mix(cloudy, 1, k);
      o.warmth += (15 - this.world.balance(o)) * 0.15; o.temp = mix(o.temp, 15, 0.05); o.dust *= 0.9;
      o.sky = soft(sky, blue); o.clouds = soft(clouds, [1, 1, 1]); o.integrity = clamp(o.integrity + 0.01);
      if (i > 14) for (let j = 0; j < 2; j++) this.paint(o, { at: onSphere(Math.random), size: 0.3, shape: 'soft', forest: 0.7, ice: -0.6, heat: -0.6, scorch: -0.6 }, j === 0);
      if (i > 45 && i % 3 === 0) this.paint(o, { at: onSphere(Math.random), size: 0.16, shape: 'soft', city: 0.5 }, false);
      this.stage.effects.spray({ body: id, at: this.spotOf(o, onSphere(Math.random), 1.02), vel: [0, 0, 0], spread: o.radius * 0.05, count: 14, life: 1.8, size: o.radius * 0.012, tone: [0.5, 1.5, 0.6] });
    });
  }

  private flare(s: Body): void {
    const near = this.world.bodies.filter((b) => b.kind === 'rock' && !b.comet).sort((p, q) => Number(q.people > 0.01) - Number(p.people > 0.01) || len(sub(p.pos, s.pos)) - len(sub(q.pos, s.pos)))[0];
    s.scars.push({ at: toLocalOf(s, near ? unit(sub(near.pos, s.pos)) : [1, 0, 0]), size: 1.6, time: this.world.time });
    this.ears.play('nova', 0.8);
    if (!near) return;
    const id = near.id, sun = s.id, way = unit(sub(near.pos, s.pos)), far = len(sub(near.pos, s.pos)), time = 2.6;
    this.notice(`A flare is on its way to ${near.name}`);
    for (let i = 0; i < 12; i++) this.after(i * 0.05, () => { const o = this.world.get(sun); if (o) this.stage.effects.spray({ body: 0, at: add(o.pos, mul(way, o.radius)), vel: mul(way, far / time), spread: 0.07, around: o.radius * 0.35, count: 260, life: time * 1.15, size: o.radius * 0.07, tone: [1.2, 0.5, 0.16] }); });
    this.after(time, () => {
      const o = this.world.get(id), from = this.world.get(sun); if (!o || !from) return;
      const dir = unit(sub(from.pos, o.pos)), at = toLocalOf(o, dir);
      if (this.guarded(o, dir, 0.35)) return;
      this.mourn(o);
      this.paint(o, { at, size: 1.45, shape: 'soft', heat: 0.22, scorch: 0.5, forest: -0.7, city: -0.6, ice: -0.8 });
      o.air = Math.max(0, o.air - 0.12); o.temp += 90; this.stage.flash = Math.max(this.stage.flash, 0.5);
      this.stage.effects.spray({ body: id, at: mul(dir, o.radius), vel: mul(dir, -o.radius * 0.6), spread: 1.4, around: o.radius * 0.8, count: 900, life: 2.6, size: o.radius * 0.02, tone: [0.5, 1.6, 1.1] });
      this.ears.play('boom', 0.6);
    });
  }

  private implode(b: Body): void {
    if (b.kind === 'hole') { this.notice('It already is a black hole'); return; }
    const id = b.id, r = b.radius;
    this.notice(`${b.name} is falling in on itself`); this.ears.play('nova', 0.9);
    for (let i = 0; i < 44; i++) this.after(i * 0.07, () => {
      const o = this.world.get(id); if (!o) return;
      o.radius *= 0.94;
      if (i % 6 === 0) this.paint(o, { at: onSphere(Math.random), size: 1.6, shape: 'cracks', crack: 0.5, heat: 0.25 });
      const from = onSphere(Math.random);
      this.stage.effects.spray({ body: id, at: mul(from, r * 1.5), vel: mul(from, -r * 1.3), spread: 0.15, around: r * 0.4, count: 60, life: 1, size: r * 0.02, tone: [1, 0.7, 1.6] });
      if (this.near(o)) this.stage.shake = Math.max(this.stage.shake, 0.2 + i * 0.02);
    });
    this.after(3.2, () => {
      const o = this.world.get(id); if (!o) return;
      this.world.remove(o); this.gone.push({ id, time: this.world.time });
      const hole = this.world.add(makeBody('hole', { name: `${o.name} (collapsed)`, mass: o.mass, radius: clamp(r * 0.16, 0.3, 4), pos: [...o.pos], vel: [...o.vel] }));
      hole.scars.push({ at: [1, 0, 0], size: 1.4, time: this.world.time });
      this.stage.effects.blast(0, [...o.pos], r * 1.6, 2.2, [0.9, 0.7, 1.4], this.world.time, [0.2, 1, 0]);
      this.stage.flash = Math.max(this.stage.flash, 0.4); this.ears.play('swallow', 1);
      if (this.stage.focus === id) { this.stage.look(hole, this.stage.wantDist); this.selected = hole.id; }
      this.changed();
    });
  }

  moonfall(b: Body): void {
    if (b.kind !== 'rock' && b.kind !== 'gas') { this.notice('Tap a planet'); return; }
    let moon = this.world.bodies.filter((o) => o !== b && o.kind === 'rock' && o.mass < b.mass * 0.3 && this.world.ruler(o.pos, o) === b).sort((p, q) => len(sub(p.pos, b.pos)) - len(sub(q.pos, b.pos)))[0];
    if (!moon) moon = moonOf(this.world, b, b.radius * 2.6, Math.random() * 6);
    const off = sub(moon.pos, b.pos), d = len(off);
    // Fast enough to arrive in one piece.
    moon.vel = add(b.vel, mul(unit(off), -Math.max(Math.sqrt((2 * b.mass) / d), d / 3.2)));
    this.notice(`${moon.name} is falling`); this.ears.play('whoosh', 0.8); this.changed();
  }

  private explode(star: Body): void {
    const id = star.id;
    this.tasks.done('nova');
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
/** Copies of real worlds, as they are before anything happens to them. */
const SORTS: Record<string, Partial<Body>> = {
  'real-earth': { real: 'earth', biome: 'earth', tech: 0.8 }, 'real-mars': { real: 'mars', biome: 'desert', air: 0.12, warmth: -10, sky: [0.95, 0.62, 0.42], cloudy: 0.3 }, 'real-moon': { real: 'moon', biome: 'bare' },
};
const toLocalOf = (b: Body, dir: V3): V3 => toLocal(dir, b.tilt, b.angle);
