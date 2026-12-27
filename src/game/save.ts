import type { Body } from '../sim/body';
import { World, type Frame } from '../sim/world';
import { atlas } from '../render/atlas';
import type { Game } from './game';

export const VERSION = 1;
export interface Ground { width: number; data: Uint8Array }
export interface Save { version: number; id: string; name: string; saved: number; focus: number; frame: Frame; ground: Record<number, Ground>; picture?: Blob }

const through = async (data: Uint8Array, by: CompressionStream | DecompressionStream) => new Uint8Array(await new Response(new Blob([data as Uint8Array<ArrayBuffer>]).stream().pipeThrough(by as unknown as ReadableWritablePair<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>)).arrayBuffer());

export async function press(maps: [Uint16Array, Uint16Array], width: number): Promise<Ground> {
  const all = new Uint16Array(maps[0].length * 2);
  all.set(maps[0]); all.set(maps[1], maps[0].length);
  // High and low bytes apart: they pack far better.
  const b = new Uint8Array(all.buffer), split = new Uint8Array(b.length), half = b.length / 2;
  for (let i = 0; i < half; i++) { split[i] = b[i * 2]; split[half + i] = b[i * 2 + 1]; }
  return { width, data: await through(split, new CompressionStream('gzip')) };
}

export async function unpress(g: Ground): Promise<[Uint16Array, Uint16Array] | null> {
  try {
    const split = await through(g.data, new DecompressionStream('gzip')), half = split.length / 2, n = g.width * (g.width / 2) * 4;
    if (split.length !== n * 4) return null;
    const b = new Uint8Array(split.length);
    for (let i = 0; i < half; i++) { b[i * 2] = split[i]; b[i * 2 + 1] = split[half + i]; }
    const all = new Uint16Array(b.buffer);
    return [all.slice(0, n), all.slice(n)];
  } catch { return null; }
}

const numbers = (v: unknown, n: number) => Array.isArray(v) && v.length === n && v.every((x) => Number.isFinite(x));
const good = (b: Body) => b && Number.isInteger(b.id) && typeof b.name === 'string' && ['rock', 'gas', 'star', 'hole'].includes(b.kind) && numbers(b.pos, 3) && numbers(b.vel, 3) && numbers(b.tint, 3) && b.mass > 0 && b.radius > 0 && Array.isArray(b.scars);

/** Checks what was stored. Anything that could break the game is turned away as a whole. */
export function check(x: unknown): Save | null {
  const s = x as Save;
  if (!s || typeof s !== 'object' || s.version !== VERSION || typeof s.name !== 'string' || !s.frame || !Number.isFinite(s.frame.time)) return null;
  if (!Array.isArray(s.frame.bodies) || !s.frame.bodies.every(good) || !(s.frame.rocks instanceof Float32Array) || s.frame.rocks.length % 11) return null;
  return { ...s, ground: s.ground && typeof s.ground === 'object' ? s.ground : {} };
}

const open = () => new Promise<IDBDatabase>((done, fail) => {
  const r = indexedDB.open('mantle', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('worlds', { keyPath: 'id' });
  r.onsuccess = () => done(r.result); r.onerror = () => fail(r.error);
});
async function store<T>(mode: IDBTransactionMode, act: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((done, fail) => {
      const t = db.transaction('worlds', mode), r = act(t.objectStore('worlds'));
      t.oncomplete = () => done(r.result); t.onerror = t.onabort = () => fail(t.error);
    });
  } finally { db.close(); }
}

export interface Entry { id: string; name: string; saved: number; picture?: Blob }
export const LAST = 'last';

export class Saves {
  private ground = new Map<number, Ground>();
  private running: Promise<void> | null = null;
  private again: Promise<void> | null = null;
  constructor(private game: Game) {}

  private async take(id: string, name: string, picture?: Blob, quick = false): Promise<Save> {
    const g = this.game, world = g.world, frame = world.snapshot(), ground: Record<number, Ground> = {};
    for (const b of frame.bodies) {
      const s = g.stage.surface(b.id);
      if (!s) continue;
      const old = this.ground.get(b.id), width = b.id === g.stage.focus ? 1024 : b.moon ? 256 : 512;
      if (old && (quick || (!s.changed && id === LAST && old.width >= width))) { ground[b.id] = old; continue; }
      s.changed = false;
      ground[b.id] = await press(await g.stage.painter.read(s, width), width);
      if (g.world === world) this.ground.set(b.id, ground[b.id]);
    }
    return { version: VERSION, id, name, saved: Date.now(), focus: g.stage.focus, frame, ground, picture };
  }

  /** Keeps the place, so the next visit starts where this one ended. */
  keep(quick = false): Promise<void> {
    if (this.game.past !== null) return this.running ?? Promise.resolve();
    // The one that runs has already looked at the world, so what happened since needs another.
    if (this.running) return this.again ??= this.running.catch(() => {}).then(() => { this.again = null; return this.keep(quick); });
    const world = this.game.world;
    this.running = this.take(LAST, 'Last time', undefined, quick).then(async (s) => { if (this.game.world === world) await store('readwrite', (o) => o.put(s)); }).finally(() => { this.running = null; });
    return this.running;
  }

  async save(name: string): Promise<void> {
    await this.running?.catch(() => {});
    const picture = await this.game.stage.shot(480);
    const s = await this.take(crypto.randomUUID?.() ?? String(Date.now()), name, picture ?? undefined);
    await store('readwrite', (o) => o.put(s));
  }

  async list(): Promise<Entry[]> {
    const all = await store<Save[]>('readonly', (o) => o.getAll());
    return all.filter((s) => s.id !== LAST && check(s)).sort((a, b) => b.saved - a.saved).map(({ id, name, saved, picture }) => ({ id, name, saved, picture }));
  }

  remove(id: string): Promise<unknown> { return store('readwrite', (o) => o.delete(id)); }

  /** False when there is nothing there, or it cannot be read. */
  async load(id: string): Promise<boolean> {
    const s = check(await store('readonly', (o) => o.get(id)));
    if (!s) return false;
    const world = new World();
    world.restore(s.frame);
    await atlas.load(world.bodies.flatMap((b) => b.real ?? []));
    const ground = await Promise.all(Object.entries(s.ground).map(async ([k, g]) => [Number(k), g, await unpress(g)] as const));
    this.game.begin(world, s.focus);
    this.ground.clear();
    for (const [k, g, data] of ground) if (data) { this.game.stage.waiting.set(k, { data, width: g.width }); this.ground.set(k, g); }
    return true;
  }

  forget(): void { this.ground.clear(); }
}
