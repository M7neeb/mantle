<script lang="ts">
  import type { Game } from '../game/game';
  import { dateText } from '../game/news';
  import Sheet from './Sheet.svelte';
  let { game, tick, close }: { game: Game; tick: number; close: () => void } = $props();
  const stories = $derived.by(() => { void tick; return [...game.news.stories]; });
  const LABEL = { war: 'War', nature: 'Nature', health: 'Health', space: 'Space', daily: 'World' };
  function go(s: (typeof stories)[number]) { if (s.city !== undefined) game.spot(s.city); else if (s.country) game.visit(s.country); else return; if (matchMedia('(max-width: 700px)').matches) close(); }
</script>

<Sheet title="The Daily Mantle" {close}>
  {#if !stories.length}<p class="none">Nothing has happened yet. Give it a moment, or give it a reason.</p>{/if}
  <ul>
    {#each stories as s (s.id)}
      <li class={[s.big && 'big']}>
        <button disabled={s.city === undefined && !s.country} onclick={() => go(s)}>
          <span class="when num"><b class={s.sort}>{LABEL[s.sort]}</b> {dateText(s.time)}</span>
          <span class="text">{s.text}</span>
        </button>
      </li>
    {/each}
  </ul>
</Sheet>

<style>
  ul { list-style: none; padding: 0; }
  li button { display: grid; gap: 3px; width: 100%; padding: 11px 0; text-align: left; border-bottom: 1px solid var(--line); }
  li button:disabled { opacity: 1; cursor: default; }
  .when { font-size: 12px; color: var(--dim); }
  .when b { font-weight: 640; letter-spacing: 0.04em; text-transform: uppercase; font-size: 11px; margin-right: 6px; }
  .war { color: #ff8a5c; } .nature { color: #9fcf7a; } .health { color: #e6d36a; } .space { color: #8fb8ff; } .daily { color: var(--ink); }
  .text { font-size: 15px; line-height: 1.35; }
  .big .text { font-size: 18px; font-weight: 640; font-stretch: 110%; line-height: 1.25; }
  .none { color: var(--dim); padding: 10px 0; }
  @media (hover: hover) { li button:not(:disabled):hover .text { color: var(--hot); } }
</style>
