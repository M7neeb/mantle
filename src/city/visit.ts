import type { Ears } from '../game/game';
import type { City } from '../sim/nations';
import { Crowd, reach, spread, TWISTER, weaponOf, type Blow } from './blast';
import { explore, type Land } from './ground';
import { CityScene, shockSpeed, type Deed } from './scene';

/** What is kept of a city that was hit. Everything else follows from it. */
export interface Strike { city: number; dead: number; hurt: number; deeds: Deed[]; flood: number }
export interface Told { text: string; dead: number; hurt: number }

const FALL = 2.1, SHIP = 5.2;

/** One stay in a city: its clock, its people and what is done to it. */
export class Visit {
  scene?: CityScene; land?: Land;
  crowd: Crowd;
  deeds: Deed[] = [];
  flood = 0;
  clock = 1000;
  /** How far the city has been fetched, 0 to 1. */
  loaded = 0;
  tool: string | null = 'fatman';
  last?: { weapon: string; dead: number; hurt: number; x: number; z: number; time: number };
  rings = true;
  private drops: { weapon: string; x: number; z: number; born: number; life: number }[] = [];
  private later: { at: number; run: () => void }[] = [];
  private stop = new AbortController();
  private screen: [number, number] = [1, 1];
  onDone: (told: Told) => void = () => {};

  constructor(readonly index: number, readonly city: City, readonly people: number, readonly ruin: number, private ears: Ears, before?: Strike) {
    this.crowd = new Crowd(Math.max(1000, city.people), people / Math.max(1000, city.people));
    if (before) { this.deeds = before.deeds.map((d) => ({ ...d, time: this.clock - 200 })); this.flood = before.flood; for (const d of this.deeds) this.crowd.strike(d); }
  }

  get dead(): number { return this.people - this.crowd.alive; }

  async open(): Promise<void> {
    const [lon, lat] = [this.city.lon, this.city.lat], land = await explore(lon, lat, this.city.people, this.index * 31 + 7, this.stop.signal, (s) => { this.loaded = s; });
    if (this.stop.signal.aborted) return;
    this.land = land;
    this.scene = new CityScene(land, Math.max(1.6, spread(this.city.people)), this.ruin);
    this.scene.resize(...this.screen);
    this.scene.dist = 60; this.scene.wantDist = Math.min(9, 3.5 + spread(this.city.people) * 0.6); this.scene.pitch = 1.3; this.scene.wantPitch = 0.42;
    this.scene.floodLevel = this.flood > 0 ? this.level() : -1;
    // With water over it, the crowd is counted once more, now that the heights are known.
    if (this.flood > 0) this.crowd.drown((x, z) => (this.level() - this.scene!.heightAt(x, z)) * 1000);
    this.loaded = 1;
    this.ears.hold('city');
  }

  private level(): number { return Math.max(0, -this.land!.base) + this.low() + this.flood / 1000; }
  /** The lowest ground near the middle: water gathers there first. */
  private low(): number { let m = 1e9; for (let i = 0; i < 160; i++) { const a = i * 2.4, r = Math.sqrt(i / 160) * 6; m = Math.min(m, this.scene!.heightAt(Math.cos(a) * r, Math.sin(a) * r)); } return m; }

  resize(w: number, h: number): void { this.screen = [w, h]; this.scene?.resize(w, h); }

  /** Lets go of a bomb, or sets something off, at a place. */
  use(id: string, x: number, z: number): void {
    const w = weaponOf(id), s = this.scene;
    if (!w || !s || this.drops.length > 3) return;
    if (id === 'flood') {
      this.flood = Math.min(240, this.flood + 12); s.floodLevel = this.level();
      const under = this.level(), r = this.crowd.drown((a, b) => (under - s.heightAt(a, b)) * 1000); this.ears.play('splash', 0.9);
      this.tell('flood', r, x, z); return;
    }
    if (id === 'quake' || id === 'twister') {
      // A tornado takes the way through the middle.
      const d = Math.hypot(x, z) || 1, b: Blow = { kind: id, x, z, kt: 0, dx: d < 0.3 ? 0.8 : -x / d, dz: d < 0.3 ? 0.6 : -z / d };
      this.add(b, id, false);
      if (id === 'quake') { s.shake = 1.6; this.ears.play('quake', 1); this.after(2.5, () => this.ears.play('collapse', 0.8)); for (let i = 1; i < 9; i++) this.after(i, () => { s.shake = Math.max(s.shake, 1.2 - i * 0.1); }); }
      else { this.ears.play('twister', 1); this.after(TWISTER.long / 0.42 * 0.5, () => this.ears.play('twister', 0.8)); }
      return;
    }
    const ship = id === 'ray';
    this.drops.push({ weapon: id, x, z, born: this.clock, life: ship ? SHIP : FALL });
    if (ship) this.ears.play('saucer', 1); else { this.ears.play('fall', 0.8); if (w.kt > 1) this.ears.play('siren', 0.5); }
    s.want.set(x, 0, z);
    const see = Math.max(reach(w.kt).cloud * 1.55, 3);
    s.wantDist = ship ? 13 : Math.max(s.wantDist * 0.9, see); s.wantPitch = Math.min(s.wantPitch, 0.36);
  }

  private add(b: Blow, id: string, hole: boolean): void {
    this.deeds = [...this.deeds, { ...b, id, hole, time: this.clock }].slice(-10);
    this.tell(id, this.crowd.strike(b), b.x, b.z);
  }
  private tell(id: string, r: { dead: number; hurt: number }, x: number, z: number): void {
    this.last = { weapon: id, ...r, x, z, time: this.clock };
    this.onDone({ text: id, ...r });
  }
  private after(s: number, run: () => void): void { this.later.push({ at: this.clock + s, run }); }

  private burst(d: { weapon: string; x: number; z: number }): void {
    const w = weaponOf(d.weapon)!, s = this.scene!;
    this.add({ kind: 'blast', x: d.x, z: d.z, kt: w.kt }, d.weapon, d.weapon === 'meteor' || d.weapon === 'ray' || w.kt < 1);
    s.glare = w.kt < 1 ? 0.35 : 1.25;
    s.wantDist = Math.max(s.wantDist, reach(w.kt).cloud * 1.55);
    // Sound and shock come after the light.
    const wait = Math.min(6, s.dist / shockSpeed(w.kt));
    this.after(wait, () => { s.shake = Math.min(1.7, 0.7 + Math.cbrt(w.kt) * 0.05); this.ears.play('nuke', w.kt < 1 ? 0.5 : 1); if (w.kt > 1) this.ears.play('boom', 0.9); });
    this.after(wait + 1.2, () => this.ears.play('collapse', 0.7));
  }

  frame(real: number, paused: boolean): number {
    const dt = paused ? 0 : Math.min(real, 0.1);
    this.clock += dt;
    if (!this.scene) return 1;
    for (const l of this.later.filter((o) => o.at <= this.clock)) l.run();
    this.later = this.later.filter((o) => o.at > this.clock);
    for (const d of this.drops.filter((o) => this.clock >= o.born + o.life)) this.burst(d);
    this.drops = this.drops.filter((o) => this.clock < o.born + o.life);
    const d = this.drops.at(-1), w = d && weaponOf(d.weapon);
    this.scene.frame(this.clock, this.deeds, d ? { x: d.x, z: d.z, share: (this.clock - d.born) / d.life, size: Math.max(1.6, reach(w!.kt).fireball * 1.6), ship: d.weapon === 'ray' } : null, real);
    return 1.05 + this.scene.glare ** 2 * 7;
  }

  /** Puts everything back as it was on arrival. */
  rebuild(): void {
    this.deeds = []; this.drops = []; this.later = []; this.flood = 0; this.last = undefined; this.ears.play('chime', 0.6);
    if (this.scene) this.scene.floodLevel = -1;
    this.crowd = new Crowd(Math.max(1000, this.city.people), this.people / Math.max(1000, this.city.people));
  }

  get result(): Strike | null { return this.deeds.length || this.flood ? { city: this.index, dead: this.dead, hurt: this.crowd.hurt, flood: this.flood, deeds: this.deeds } : null; }
  close(): void { this.stop.abort(); this.ears.hold(null); this.scene?.dispose(); this.scene = undefined; }
}
