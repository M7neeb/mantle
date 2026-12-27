import { expect, it } from 'vitest';
import { makeBody } from '../../src/sim/body';
import { World } from '../../src/sim/world';

it('a planet survives one moon and breaks on the third', () => {
  const w = new World(), big = w.add(makeBody('rock', { name: 'Big' }));
  let hits = 0;
  while (w.bodies.includes(big) && hits < 9) { w.add(makeBody('rock', { mass: 0.5, radius: 1, pos: [big.pos[0] + 5, big.pos[1], big.pos[2]], vel: [-6, 0, 0] })); for (let i = 0; i < 120; i++) w.step(); hits++; }
  expect(hits).toBe(3);
});
