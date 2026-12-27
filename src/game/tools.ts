export type Group = 'make' | 'paint' | 'destroy';
export type How = 'place' | 'tap' | 'hold' | 'throw';
export interface Tool { id: string; name: string; group: Group; how: How; hint: string; size?: [number, number, number] }

/** `size` is smallest, usual, largest. */
export const TOOLS: Tool[] = [
  { id: 'planet', name: 'Planet', group: 'make', how: 'place', hint: 'Tap empty space. Drag to give it a push.', size: [0.6, 2, 3.6] },
  { id: 'moon', name: 'Moon', group: 'make', how: 'place', hint: 'Tap close to a planet.', size: [0.25, 0.5, 1.2] },
  { id: 'gas', name: 'Gas giant', group: 'make', how: 'place', hint: 'Tap empty space, far from the rest.', size: [3, 5, 8] },
  { id: 'star', name: 'Star', group: 'make', how: 'place', hint: 'Tap empty space. Stars pull on everything.', size: [6, 14, 26] },
  { id: 'hole', name: 'Black hole', group: 'make', how: 'place', hint: 'Tap empty space. It swallows what comes close.', size: [1, 3, 8] },
  { id: 'ring', name: 'Rings', group: 'make', how: 'tap', hint: 'Tap a planet to add rings, tap again to remove them.' },
  { id: 'raise', name: 'Raise', group: 'paint', how: 'hold', hint: 'Draw on a world to pull up land.', size: [0.04, 0.14, 0.5] },
  { id: 'lower', name: 'Lower', group: 'paint', how: 'hold', hint: 'Draw on a world to dig valleys and seas.', size: [0.04, 0.14, 0.5] },
  { id: 'forest', name: 'Forest', group: 'paint', how: 'hold', hint: 'Forest stays where it is mild and wet.', size: [0.04, 0.16, 0.5] },
  { id: 'city', name: 'City', group: 'paint', how: 'hold', hint: 'Cities need air and mild weather to grow.', size: [0.03, 0.09, 0.3] },
  { id: 'ice', name: 'Ice', group: 'paint', how: 'hold', hint: 'Ice melts again where it is warm.', size: [0.04, 0.16, 0.6] },
  { id: 'mend', name: 'Mend', group: 'paint', how: 'hold', hint: 'Draw over damage to heal it.', size: [0.06, 0.3, 0.9] },
  { id: 'throw', name: 'Throw', group: 'destroy', how: 'throw', hint: 'Grab a world and fling it.' },
  { id: 'asteroid', name: 'Asteroid', group: 'destroy', how: 'tap', hint: 'Tap where it should hit.', size: [0.03, 0.12, 0.42] },
  { id: 'meteors', name: 'Meteors', group: 'destroy', how: 'hold', hint: 'Hold to keep them coming.', size: [0.01, 0.03, 0.08] },
  { id: 'comet', name: 'Comet', group: 'destroy', how: 'tap', hint: 'Hits hard, and brings water with it.', size: [0.04, 0.13, 0.35] },
  { id: 'laser', name: 'Laser', group: 'destroy', how: 'hold', hint: 'Hold and draw to cut into the crust.', size: [0.012, 0.03, 0.12] },
  { id: 'nuke', name: 'Nuke', group: 'destroy', how: 'tap', hint: 'Tap a target. Leaves poisoned land.', size: [0.05, 0.13, 0.35] },
  { id: 'volcano', name: 'Volcano', group: 'destroy', how: 'tap', hint: 'Tap to open one. Lava runs downhill.', size: [0.08, 0.2, 0.45] },
  { id: 'quake', name: 'Quake', group: 'destroy', how: 'tap', hint: 'Tap to crack the ground open.', size: [0.25, 0.7, 1.6] },
  { id: 'freeze', name: 'Freeze', group: 'destroy', how: 'hold', hint: 'Hold to bring on an ice age.', size: [0.15, 0.4, 1.2] },
  { id: 'plague', name: 'Plague', group: 'destroy', how: 'tap', hint: 'Tap a city. It spreads from town to town.', size: [0.03, 0.08, 0.3] },
  { id: 'core', name: 'Core bomb', group: 'destroy', how: 'tap', hint: 'Tap a world, then move back.' },
  { id: 'nova', name: 'Supernova', group: 'destroy', how: 'tap', hint: 'Tap a star.' },
];
export const toolOf = (id: string | null): Tool | undefined => TOOLS.find((t) => t.id === id);
