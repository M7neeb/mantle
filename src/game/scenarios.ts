import type { Body } from '../sim/body';
import { placeAt, waterAt } from '../sim/nations';
import { place } from '../sim/system';
import { add, len, mix, mul, sub, toWorld, unit, type V3 } from '../sim/vec';
import type { Game } from './game';

export interface Scenario { id: string; name: string; text: string; run: (g: Game, b: Body) => void }

/** Changes something bit by bit, on the clock of the world, so it can be rewound. */
function slowly(g: Game, b: Body, seconds: number, change: (o: Body, k: number) => void): void {
  const n = Math.round(seconds * 5);
  for (let i = 1; i <= n; i++) g.after((i / n) * seconds, () => { const o = g.world.get(b.id); if (o) change(o, i / n); });
}
const sunOf = (g: Game, b: Body) => g.world.bodies.filter((o) => o.kind === 'star').sort((p, q) => len(sub(p.pos, b.pos)) - len(sub(q.pos, b.pos)))[0];
const hitAt = (b: Body, local: V3) => ({ body: b, local, world: toWorld(local, b.tilt, b.angle) });
function watch(g: Game, b: Body, at: V3): void { g.select(b); g.stage.wantDist = b.radius * 3.4 * (g.stage.camera.aspect < 0.8 ? 1.4 : 1); g.stage.above = at; }

export const SCENARIOS: Scenario[] = [
  { id: 'dinosaurs', name: 'The end of the dinosaurs', text: 'A rock comes down on Mexico again, a good deal larger this time.', run: (g, b) => {
    const at = placeAt(-89.5, 21.3); watch(g, b, at);
    g.fling(b, toWorld(at, b.tilt, b.angle), b.radius * 0.075, 'asteroid');
  } },
  { id: 'yellowstone', name: 'Yellowstone erupts', text: 'Lava over the west of America, and ash that dims the sun everywhere.', run: (g, b) => {
    const at = placeAt(-110.6, 44.4); watch(g, b, at);
    g.strike('quake', hitAt(b, at), 0.4); g.strike('volcano', hitAt(b, at), 0.26);
    slowly(g, b, 16, (o) => { o.dust = Math.min(1, o.dust + 0.016); });
  } },
  { id: 'melt', name: 'All the ice melts', text: 'The sea climbs 70 metres. See which countries go under.', run: (g, b) => {
    const from = b.water, to = Math.max(from, waterAt(70)), warm = b.warmth;
    slowly(g, b, 14, (o, k) => { o.water = mix(from, to, k); o.warmth = mix(warm, warm + 14, k); });
  } },
  { id: 'iceage', name: 'A new ice age', text: 'It gets 20 degrees colder and the sea falls by 120 metres.', run: (g, b) => {
    const from = b.water, to = Math.min(from, waterAt(-120)), warm = b.warmth;
    slowly(g, b, 14, (o, k) => { o.water = mix(from, to, k); o.warmth = mix(warm, warm - 24, k); });
  } },
  { id: 'nuclear', name: 'Everyone presses the button', text: 'The ten largest countries fire at each other.', run: (g, b) => {
    const big = Array.from({ length: 10 }, (_, i) => i + 1);
    for (let i = 0; i < 5; i++) g.after(i * 0.6, () => { const o = g.world.get(b.id); if (o) g.exchange(o, g.targets(big[i]), g.targets(big[9 - i]), 7); });
    slowly(g, b, 20, (o) => { o.dust = Math.min(0.9, o.dust + 0.008); });
  } },
  { id: 'invasion', name: 'They are here', text: 'Three fleets at once. Tap the saucers to shoot them down.', run: (g, b) => {
    g.select(b);
    for (let i = 0; i < 3; i++) g.after(i * 5, () => { const o = g.world.get(b.id); if (o) g.strike('invaders', hitAt(o, placeAt([10, 100, -85][i], 35))); });
  } },
  { id: 'moon', name: 'The Moon comes down', text: 'It stops in its path and falls.', run: (g, b) => { g.select(b); g.stage.wantDist = b.radius * 7; g.moonfall(b); } },
  { id: 'jupiter', name: 'Jupiter next door', text: 'The largest planet moves in where the Moon used to be.', run: (g, b) => {
    const sun = sunOf(g, b), out: V3 = sun ? unit(sub(b.pos, sun.pos)) : [1, 0, 0], at = add(b.pos, mul(out, 19));
    if (g.world.bodies.some((o) => o !== b && len(sub(o.pos, at)) < 8)) { g.notice('Something is already there'); return; }
    const giant = place(g.world, 'gas', at, { name: 'Jupiter, too close', real: 'jupiter', radius: 6.4, mass: 14, tilt: 0.05, spin: 0.12, tint: [0.86, 0.66, 0.46], vel: [...b.vel] });
    const side = unit([out[2], 0, -out[0]]), v = Math.sqrt((giant.mass + b.mass) / 19);
    b.vel = add(b.vel, mul(side, -v * (giant.mass / (giant.mass + b.mass)))); giant.vel = add(giant.vel, mul(side, v * (b.mass / (giant.mass + b.mass))));
    g.select(b); g.stage.wantDist = b.radius * 9;
  } },
  { id: 'star', name: 'A star passes by', text: 'A red dwarf cuts through the planets and drags them along.', run: (g, b) => {
    const sun = sunOf(g, b), out: V3 = sun ? unit(sub(b.pos, sun.pos)) : [1, 0, 0], side = unit([out[2], 0, -out[0]]), at = add(b.pos, add(mul(out, 45), mul(side, 190)));
    const s = place(g.world, 'star', at, { name: 'The visitor', radius: 8, mass: 260, lum: 0.35, tint: [1, 0.42, 0.18], vel: mul(side, -9) });
    g.select(s); g.stage.wantDist = 330; g.stage.wantPitch = 0.9;
  } },
  { id: 'giant', name: 'The Sun grows old', text: 'In five billion years it swells and eats Mercury and Venus. Here it takes 20 seconds.', run: (g, b) => {
    const sun = sunOf(g, b);
    if (!sun) { g.notice('There is no sun to grow'); return; }
    const from = sun.radius, light = sun.lum, tint = [...sun.tint] as V3, to = Math.max(from, 74);
    g.select(sun); g.stage.wantDist = 420; g.stage.wantPitch = 0.6;
    slowly(g, sun, 20, (o, k) => { o.radius = mix(from, to, k * k); o.lum = mix(light, light * 9, k); o.tint = [mix(tint[0], 1, k), mix(tint[1], 0.44, k), mix(tint[2], 0.18, k)]; });
  } },
  { id: 'dark', name: 'The Sun is gone', text: 'No light and nothing to go round. The Earth drifts off and freezes.', run: (g, b) => {
    const suns = g.world.bodies.filter((o) => o.kind === 'star');
    if (!suns.length) { g.notice('It is dark already'); return; }
    for (const s of suns) g.world.remove(s);
    g.select(b); g.notice('The Sun is gone');
  } },
];

