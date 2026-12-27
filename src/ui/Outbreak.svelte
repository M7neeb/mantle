<script lang="ts">
  import type { Game } from '../game/game';
  import { atlas } from '../render/atlas';
  import { headcount } from '../sim/nations';
  import { canBuy, tally, TRAITS } from '../sim/outbreak';

  let { game, tick }: { game: Game; tick: number } = $props();
  let name = $state(''), from = $state(0);
  const countries = $derived([...(atlas.earth?.countries ?? [])].filter((c) => c.people > 50_000).sort((a, b) => a.name.localeCompare(b.name)));
  const o = $derived.by(() => { void tick; return game.home?.outbreak; });
  const sum = $derived.by(() => { void tick; const b = game.home, e = atlas.earth; return o && e && b ? tally(o, e.countries, game.stage.surface(b.id)?.people) : null; });
  const GROUPS = [['spread', 'How it spreads'], ['signs', 'What it does'], ['defence', 'How it hides']] as const;
  const start = () => { const pick = from || (game.country || atlas.earth?.countries.find((c) => c.name === 'China')?.id || 1); game.infect(name, pick); };
</script>

{#if !o}
  <p class="note">Make a disease and let it loose. It spreads from country to country, over borders and by plane. Every country it reaches earns you points to make it stronger. Doctors start working on a cure once they notice it.</p>
  <label class="field"><span>Name</span><input type="text" bind:value={name} maxlength="24" placeholder="Grey fever" /></label>
  <label class="field"><span>Starts in</span><select bind:value={from}><option value={0}>{game.country ? atlas.earth?.countries[game.country - 1]?.name : 'China'}</option>{#each countries as c (c.id)}<option value={c.id}>{c.name}</option>{/each}</select></label>
  <button class="solid" onclick={start}>Let it loose</button>
{:else if sum}
  <div class="stats num">
    <p><span>Day</span><b>{Math.floor(o.day)}</b></p>
    <p><span>Ill</span><b class="ill">{headcount(sum.ill)}</b></p>
    <p><span>Dead</span><b class="dead">{headcount(sum.dead)}</b></p>
    <p><span>Countries</span><b>{sum.countries}</b></p>
  </div>
  <div class="cure"><span>{o.known ? 'Cure' : 'Nobody has noticed it yet'}</span>{#if o.known}<div class="track"><i style:width="{Math.round(o.cure * 100)}%"></i></div><b class="num">{Math.round(o.cure * 100)}%</b>{/if}</div>
  {#if o.over}<p class="over wide">{o.over === 'won' ? `${o.name} has reached almost everyone.` : `${o.name} is cured.`}</p>{/if}
  <p class="points num"><b>{Math.floor(o.points)}</b> points to spend</p>
  {#each GROUPS as [g, title] (g)}
    <h3 class="wide">{title}</h3>
    <ul>
      {#each TRAITS.filter((t) => t.group === g) as t (t.id)}
        {let got = $derived(o.got.includes(t.id))}
        <li><button class={[got && 'got']} disabled={got || !canBuy(o, t)} onclick={() => game.evolve(t.id)}>
          <span><b>{t.name}</b><em>{t.after && !o.got.includes(t.after) ? `Needs ${TRAITS.find((x) => x.id === t.after)?.name}. ` : ''}{t.about}</em></span>
          <i class="num">{got ? 'Has it' : t.cost}</i>
        </button></li>
      {/each}
    </ul>
  {/each}
  <button class="plain" onclick={() => game.endOutbreak()}>End it</button>
{/if}

<style>
  .note { color: var(--dim); padding: 12px 0 8px; }
  .field { display: grid; grid-template-columns: 76px 1fr; gap: 10px; align-items: center; padding: 5px 0; color: var(--dim); }
  select { font: inherit; font-size: 16px; color: var(--ink); background: var(--raised); border: 0; border-radius: 4px; padding: 0 8px; min-height: 44px; }
  .solid { background: var(--ink); color: var(--ground); border-radius: 4px; padding: 0 16px; font-weight: 640; min-height: 46px; width: 100%; margin-top: 10px; }
  .stats { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; padding: 12px 0 8px; }
  .stats p { display: grid; } .stats span { font-size: 12px; color: var(--dim); } .stats b { font-size: 16px; font-weight: 640; }
  .ill { color: #e6d36a; } .dead { color: var(--hot); }
  .cure { display: grid; grid-template-columns: auto 1fr auto; gap: 10px; align-items: center; color: var(--dim); font-size: 13px; padding: 4px 0 8px; }
  .track { height: 3px; background: #54483f; } .track i { display: block; height: 100%; background: #8fb8ff; }
  .over { font-size: 16px; padding: 4px 0 8px; }
  .points { padding: 4px 0; } .points b { color: var(--hot); font-size: 18px; }
  h3 { font-size: 14px; margin: 14px 0 4px; }
  ul { list-style: none; padding: 0; }
  li button { display: grid; grid-template-columns: 1fr auto; gap: 12px; align-items: center; width: 100%; padding: 9px 0; text-align: left; border-bottom: 1px solid var(--line); }
  li button:disabled { opacity: 0.45; } li button.got { opacity: 1; }
  li b { display: block; font-weight: 640; } li em { font-style: normal; font-size: 13px; color: var(--dim); }
  li i { font-style: normal; min-width: 52px; text-align: center; padding: 6px 8px; border-radius: 4px; background: var(--raised); font-weight: 640; }
  .got i { background: none; color: var(--dim); font-weight: 500; }
  .plain { margin-top: 16px; color: var(--dim); min-height: 44px; }
  @media (hover: hover) { li button:not(:disabled):hover b { color: var(--hot); } }
</style>
