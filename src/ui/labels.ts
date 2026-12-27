import type { Game } from '../game/game';
import { atlas } from '../render/atlas';
import { GRID, lonLat } from '../sim/nations';
import { add, dot, len, mul, sub, toWorld, unit } from '../sim/vec';

export interface Label { id: string; name: string; x: number; y: number; sort: 'world' | 'country' | 'city' | 'capital' | 'chosen' }

const width = (s: string, k: number) => s.length * k + 10;

/** Names for what is on the screen. The most important ones come first, and a later one gives way. */
export function labels(game: Game, names: boolean): Label[] {
  game.dots = [];
  const s = game.stage, out: Label[] = [], boxes: [number, number, number, number][] = [];
  const free = (x: number, y: number, w: number, h: number) => {
    if (x - w / 2 < 4 || y < 4 || x + w / 2 > innerWidth - 4 || y + h > innerHeight - 4) return false;
    if (boxes.some(([a, b, c, d]) => x - w / 2 < a + c && x + w / 2 > a && y < b + d && y + h > b)) return false;
    boxes.push([x - w / 2, y, w, h]);
    return true;
  };
  for (const b of game.stage.layers.labels ? [...game.world.bodies].sort((p, q) => q.mass - p.mass) : []) {
    const at = s.project(b.pos);
    if (!at || at.scale * b.radius > 26 || s.covered(game.world, b)) continue;
    const under = s.project(add(b.pos, [0, -b.radius, 0]));
    // Moons of a planet that is only a dot would hide its name.
    if (b.moon && !b.comet && at.scale * 5 < 34) continue;
    if (free(at.x, Math.max(at.y + 9, (under?.y ?? at.y) + 7), width(b.name, 6.4), 16)) out.push({ id: `w${b.id}`, name: b.name, x: at.x, y: Math.max(at.y + 9, (under?.y ?? at.y) + 7), sort: 'world' });
  }
  const b = game.world.get(s.focus), e = atlas.earth, look = b && s.surface(b.id);
  if (!names || !b || !e || b.real !== 'earth' || !look) return out;
  const eye = sub(add(s.origin, s.camera.position.toArray() as [number, number, number]), b.pos), far = len(eye), toEye = unit(eye), edge = b.radius / far, tall = b.radius / ((far - b.radius) * s.pixel());
  if (tall < 150) return out;
  const spot = (v: [number, number, number]) => { const d = toWorld(v, b.tilt, b.angle); return dot(d, toEye) < edge + 0.12 ? undefined : s.project(add(b.pos, mul(d, b.radius * 1.004))); };
  for (const c of e.countries) {
    const big = (Math.sqrt(c.area) / 6371) * tall, name = c.name.toUpperCase();
    if (c.id !== game.country && (big < width(name, 6.6) * (tall < 420 ? 1.15 : 0.8) || c.people < 3000)) continue;
    if ((look.people?.[c.id] ?? 1) < c.people * 0.01 && c.id !== game.country) continue;
    const at = spot(c.at);
    if (at && free(at.x, at.y - 7, width(name, 6.9), 14)) out.push({ id: `c${c.id}`, name, x: at.x, y: at.y - 7, sort: 'country' });
  }
  const least = 9e6 * (420 / tall) ** 2.2, chosen = e.cities[game.city], at0 = chosen && spot(chosen.at);
  if (at0 && free(at0.x, at0.y - 3, width(chosen.name, 6.4), 24)) { out.push({ id: `t${game.city}`, name: chosen.name, x: at0.x, y: at0.y - 3, sort: 'chosen' }); game.dots.push({ city: game.city, x: at0.x, y: at0.y }); }
  for (const [i, c] of e.cities.entries()) {
    if (c.people * (c.capital ? 4 : 1) < least) break;
    if (tall < 520 || i === game.city) continue;
    const at = spot(c.at);
    if (!at) continue;
    const [lon, lat] = lonLat(c.at), cell = Math.floor(((90 - lat) / 180) * (GRID / 2)) * GRID + (Math.floor((0.5 - lon / 360) * GRID) % GRID);
    if (look.left && look.left[cell * 4] < 24) continue;
    if (free(at.x, at.y - 3, width(c.name, 6), 24)) { out.push({ id: `t${i}`, name: c.name, x: at.x, y: at.y - 3, sort: c.capital ? 'capital' : 'city' }); game.dots.push({ city: i, x: at.x, y: at.y }); }
  }
  return out;
}
