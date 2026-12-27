import { expect, it } from 'vitest';
import { check, press, unpress, VERSION } from '../../src/game/save';
import { homeSystem } from '../../src/sim/system';

const maps = (): [Uint16Array, Uint16Array] => [0, 1].map((k) => Uint16Array.from({ length: 32 * 16 * 4 }, (_, i) => (i * 7 + k * 991) % 65536)) as [Uint16Array, Uint16Array];
const save = () => ({ version: VERSION, id: 'a', name: 'A', saved: 1, focus: 1, frame: homeSystem().snapshot(), ground: {} });

it('packs the ground and gets the same back', async () => {
  const m = maps(), g = await press(m, 32);
  expect(await unpress(g)).toEqual(m);
});
it('turns away ground that is broken or cut short', async () => {
  const g = await press(maps(), 32);
  expect(await unpress({ width: 32, data: g.data.slice(0, 60) })).toBeNull();
  expect(await unpress({ width: 64, data: g.data })).toBeNull();
  expect(await unpress({ width: 32, data: new Uint8Array([1, 2, 3]) })).toBeNull();
});
it('accepts a good save and turns away broken ones and other versions', () => {
  expect(check(save())?.name).toBe('A');
  expect(check(undefined)).toBeNull();
  expect(check({})).toBeNull();
  expect(check({ ...save(), version: 0 })).toBeNull();
  expect(check({ ...save(), frame: null })).toBeNull();
  const bad = save(); bad.frame.bodies[1].pos = [NaN, 0, 0];
  expect(check(bad)).toBeNull();
  expect(check({ ...save(), frame: { ...save().frame, rocks: new Float32Array(5) } })).toBeNull();
});
