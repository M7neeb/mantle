import type { Frame } from './world';

export const EVERY = 0.1;

/** The last minute, ten pictures a second. */
export class History {
  frames: Frame[] = [];
  constructor(readonly keep = 60) {}

  get start(): number { return this.frames[0]?.time ?? 0; }
  get end(): number { return this.frames.at(-1)?.time ?? 0; }

  record(time: number, take: () => Frame): void {
    if (this.frames.length && time - this.end < EVERY - 1e-6) return;
    this.frames.push(take());
    while (this.frames.length && time - this.start > this.keep) this.frames.shift();
  }

  /** The moment at `time`. Bodies glide between two pictures; ones that were not there in the first do not appear early. */
  at(time: number): Frame | undefined {
    const f = this.frames;
    if (!f.length) return undefined;
    let i = f.findIndex((x) => x.time > time);
    i = i < 0 ? f.length - 1 : Math.max(0, i - 1);
    const a = f[i], b = f[i + 1];
    if (!b || time <= a.time) return a;
    const t = (time - a.time) / (b.time - a.time), later = new Map(b.bodies.map((o) => [o.id, o]));
    return {
      time, rocks: a.rocks,
      bodies: a.bodies.map((o) => {
        const n = later.get(o.id);
        return n ? { ...o, pos: [o.pos[0] + (n.pos[0] - o.pos[0]) * t, o.pos[1] + (n.pos[1] - o.pos[1]) * t, o.pos[2] + (n.pos[2] - o.pos[2]) * t] } : o;
      }),
    };
  }

  /** Forget what came after, because it will now go differently. */
  cut(time: number): void { this.frames = this.frames.filter((f) => f.time <= time); }
  clear(): void { this.frames = []; }
}
