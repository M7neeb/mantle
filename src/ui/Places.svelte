<script lang="ts">
  import type { Game } from '../game/game';
  import type { Body } from '../sim/body';
  import { peopleText } from '../sim/society';
  import { len, sub } from '../sim/vec';
  import Sheet from './Sheet.svelte';

  let { game, tick, close }: { game: Game; tick: number; close: () => void } = $props();
  const colour = (b: Body) => { const c = b.kind === 'hole' ? [0.02, 0.02, 0.02] : b.real === 'earth' ? [0.08, 0.2, 0.42] : b.real === 'mars' ? [0.55, 0.16, 0.06] : b.real === 'venus' ? [0.7, 0.42, 0.14] : b.dye ?? b.tint; return `rgb(${c.map((v) => Math.round(Math.min(1, v) ** 0.4545 * 255)).join()})`; };

  /** Stars and holes first, then planets from the inside out, each with its moons. */
  const rows = $derived.by(() => {
    void tick;
    const w = game.world, big = w.bodies.filter((b) => b.kind === 'star' || b.kind === 'hole').sort((a, b) => b.mass - a.mass), middle = big[0]?.pos ?? [0, 0, 0];
    const lord = new Map(w.bodies.filter((b) => b.moon).map((b) => [b, w.ruler(b.pos, b)]));
    const own = (b: Body) => { const o = lord.get(b); return o && (o.kind === 'rock' || o.kind === 'gas') ? o : undefined; };
    const out: { b: Body; deep: boolean }[] = big.map((b) => ({ b, deep: false }));
    const free = w.bodies.filter((b) => !big.includes(b) && !own(b)).sort((a, b) => len(sub(a.pos, middle)) - len(sub(b.pos, middle)));
    for (const b of free) { out.push({ b, deep: false }); for (const m of w.bodies.filter((o) => own(o) === b).sort((p, q) => len(sub(p.pos, b.pos)) - len(sub(q.pos, b.pos)))) out.push({ b: m, deep: true }); }
    // A moon of a moon still has to be somewhere.
    for (const b of w.bodies) if (!out.some((o) => o.b === b)) out.push({ b, deep: true });
    return out.map(({ b, deep }) => ({ id: b.id, name: b.name, deep, tone: colour(b), here: b.id === game.stage.focus, about: b.people > 0 ? peopleText(b.people) : b.kind === 'rock' ? `${Math.round(b.temp)} °C` : b.kind === 'gas' ? 'Gas giant' : b.kind === 'star' ? 'Star' : 'Black hole' }));
  });
  function go(id: number) { const b = game.world.get(id); if (b) game.select(b); if (matchMedia('(max-width: 700px)').matches) close(); }
</script>

<Sheet title="Go to" {close}>
  {#if !rows.length}<p class="none">There is nothing here yet.</p>{/if}
  <ul>{#each rows as r (r.id)}<li><button class={[r.deep && 'deep', r.here && 'here']} aria-current={r.here} onclick={() => go(r.id)}><i style:background={r.tone}></i><span>{r.name}</span><em class="num">{r.about}</em></button></li>{/each}</ul>
</Sheet>

<style>
  ul { list-style: none; padding: 0; }
  button { display: grid; grid-template-columns: 16px 1fr auto; gap: 12px; align-items: center; width: 100%; min-height: 44px; text-align: left; border-bottom: 1px solid var(--line); }
  .deep { padding-left: 28px; grid-template-columns: 10px 1fr auto; min-height: 40px; }
  i { width: 16px; height: 16px; border-radius: 50%; box-shadow: 0 0 0 1px #6b5d50; }
  .deep i { width: 10px; height: 10px; }
  span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  em { font-style: normal; color: var(--dim); font-size: 13px; }
  .here span { color: var(--hot); }
  .none { color: var(--dim); padding: 10px 0; }
  @media (hover: hover) { button:hover span { color: var(--hot); } }
</style>
