<script lang="ts">
  import type { Game } from '../game/game';
  import { TASKS } from '../game/tasks';
  import Sheet from './Sheet.svelte';
  let { game, tick, close }: { game: Game; tick: number; close: () => void } = $props();
  const got = $derived.by(() => { void tick; return new Set(game.tasks.got); });
</script>

<Sheet title="Things to try" {close}>
  <p class="num">{got.size} of {TASKS.length} done</p>
  <ul>{#each TASKS as t (t.id)}<li class={[got.has(t.id) && 'got']}><i aria-hidden="true"></i><div><span>{t.name}</span>{#if got.has(t.id)}<em>Done</em>{:else}<em>{t.hint}</em>{/if}</div></li>{/each}</ul>
</Sheet>

<style>
  p, em { color: var(--dim); }
  ul { list-style: none; padding: 6px 0 0; }
  li { display: grid; grid-template-columns: 14px 1fr; gap: 12px; padding: 11px 0; border-bottom: 1px solid var(--line); }
  i { width: 14px; height: 14px; border-radius: 50%; border: 2px solid var(--dim); margin-top: 3px; }
  .got i { background: var(--hot); border-color: var(--hot); }
  span { display: block; font-weight: 600; }
  .got span { color: var(--dim); }
  em { font-style: normal; font-size: 13px; }
</style>
