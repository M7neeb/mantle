export interface Task { id: string; name: string; hint: string }
export const TASKS: Task[] = [
  { id: 'moon', name: 'Leave your mark on the Moon', hint: 'Any crater will do.' },
  { id: 'break', name: 'Break a world', hint: 'The core bomb is the quick way.' },
  { id: 'undo', name: 'Bring a dead world back', hint: 'Go back in time after it is gone, and go on from there.' },
  { id: 'dutch', name: 'Drown the Netherlands', hint: 'Give the Earth a little more water.' },
  { id: 'shield', name: 'Stop a rock with a shield', hint: 'Put a shield around a world with people, then throw something at it.' },
  { id: 'invaders', name: 'Beat the invaders', hint: 'Tap the saucers before they burn every city.' },
  { id: 'mars', name: 'Make Mars green', hint: 'Life does it in one tap. By hand it takes water, air, warmth and forest.' },
  { id: 'settle', name: 'Settle a second world', hint: 'People with rockets look for mild, empty worlds with air.' },
  { id: 'ring', name: 'Give the Earth rings', hint: 'Under Make.' },
  { id: 'moonfall', name: 'Drop the Moon on the Earth', hint: 'Moonfall, or throw it by hand.' },
  { id: 'halve', name: 'Cut a world in two', hint: 'Under Weapons.' },
  { id: 'swarm', name: 'Put mirrors around a star', hint: 'Watch what it does to the climate of the planets.' },
  { id: 'hole', name: 'Feed a black hole', hint: 'Make one, or collapse a planet into one.' },
  { id: 'stars', name: 'Merge two stars', hint: 'Throw one at the other.' },
  { id: 'city', name: 'Go down into a city', hint: 'Tap a city on the globe or find it in the list, go down, and drop something.' },
  { id: 'tsar', name: 'Drop the Tsar Bomba', hint: 'The largest bomb ever made. Any city will do.' },
  { id: 'outbreak', name: 'Start an outbreak', hint: 'Under the globe button.' },
  { id: 'pandemic', name: 'Leave no one uninfected', hint: 'Spread quietly first. Turn deadly when it is everywhere.' },
  { id: 'cure', name: 'Let the doctors win', hint: 'A disease that shows itself early gets cured.' },
  { id: 'war', name: 'Start a war', hint: 'Tap one country, then another.' },
  { id: 'nova', name: 'Blow up a star', hint: 'Move back first.' },
  { id: 'empty', name: 'Leave nobody on Earth', hint: 'There are many ways.' },
];
const KEY = 'mantle.tasks';

/** What the player has pulled off so far. It stays when the worlds change. */
export class Tasks {
  readonly got: Set<string>;
  constructor(private tell: (text: string) => void) {
    let kept: unknown;
    try { kept = JSON.parse(localStorage.getItem(KEY) ?? '[]'); } catch { kept = []; }
    this.got = new Set(Array.isArray(kept) ? kept.filter((id) => TASKS.some((t) => t.id === id)) : []);
  }
  done(id: string): void {
    const t = TASKS.find((o) => o.id === id);
    if (!t || this.got.has(id)) return;
    this.got.add(id);
    try { localStorage.setItem(KEY, JSON.stringify([...this.got])); } catch { /* private window */ }
    this.tell(`Done: ${t.name.charAt(0).toLowerCase()}${t.name.slice(1)}`);
  }
}
