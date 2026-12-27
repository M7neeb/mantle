<script lang="ts">
  import type { Game } from '../game/game';
  import { SCENARIOS } from '../game/scenarios';
  import { atlas } from '../render/atlas';
  import { headcount, seaMetres } from '../sim/nations';
  import Outbreak from './Outbreak.svelte';
  import Sheet from './Sheet.svelte';

  let { game, tick, close }: { game: Game; tick: number; close: () => void } = $props();
  type Tab = 'countries' | 'cities' | 'outbreak' | 'what' | 'map';
  let tab = $state<Tab>('countries'), find = $state(''), sort = $state<'people' | 'lost' | 'name'>('people');
  // The list is long, so it follows the count once a second.
  const beat = $derived(Math.floor(tick / 6));
  const earth = $derived.by(() => { void tick; const f = game.world.get(game.stage.focus); return f?.real === 'earth' ? f : game.world.bodies.find((b) => b.real === 'earth'); });
  const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

  const all = $derived.by(() => {
    void beat;
    const now = earth && game.stage.surface(earth.id)?.people, list = atlas.earth?.countries ?? [];
    return list.filter((c) => c.people > 0).map((c) => { const n = now?.[c.id] ?? c.people; return { id: c.id, name: c.name, key: plain(`${c.name} ${c.capital} ${c.continent}`), people: n, lost: 1 - n / c.people, was: c.people }; });
  });
  const list = $derived(all.filter((c) => c.key.includes(plain(find.trim()))).sort((a, b) => (sort === 'name' ? a.name.localeCompare(b.name) : sort === 'lost' ? b.was - b.people - (a.was - a.people) || b.people - a.people : b.people - a.people)));
  const total = $derived(all.reduce((s, c) => s + c.people, 0)), was = $derived(all.reduce((s, c) => s + c.was, 0));
  const facts = $derived.by(() => { void tick; return earth && { temp: Math.round(earth.temp), sea: Math.round(seaMetres(earth.water)) }; });
  let town = $state('');
  const cities = $derived.by(() => {
    void beat;
    const all = atlas.earth?.cities ?? [], q = plain(town.trim()), out: { i: number; name: string; where: string; people: number; was: number }[] = [];
    for (let i = 0; i < all.length && out.length < 120; i++) {
      const c = all[i], where = `${c.state ? `${c.state}, ` : ''}${atlas.earth!.countries[c.country - 1]?.name ?? ''}`;
      if (q && !plain(`${c.name} ${where}`).includes(q)) continue;
      out.push({ i, name: c.name, where, people: game.living(i).people, was: c.people });
    }
    return out;
  });
  const small = () => matchMedia('(max-width: 700px)').matches;
</script>

<Sheet title="Earth" {close}>
  {#snippet head()}
    <div class="sum num">
      <p class="wide">{headcount(total)}</p>
      <p>{was - total > was * 0.0005 ? `${headcount(was - total)} lost` : 'people'}{#if facts}, {facts.temp} °C, {facts.sea === 0 ? 'sea as today' : `sea ${facts.sea > 0 ? '+' : '−'}${Math.abs(facts.sea).toLocaleString('en')} m`}{/if}</p>
    </div>
    <div class="tabs" role="tablist">
      {#each [['countries', 'Countries'], ['cities', 'Cities'], ['outbreak', 'Outbreak'], ['what', 'What if'], ['map', 'Map']] as [id, name] (id)}<button role="tab" aria-selected={tab === id} onclick={() => (tab = id as Tab)}>{name}</button>{/each}
    </div>
  {/snippet}

  {#if tab === 'countries'}
    <div class="tools"><input type="text" bind:value={find} placeholder="Country, capital or continent" aria-label="Find a country" />
      <select bind:value={sort} aria-label="Order"><option value="people">Most people</option><option value="lost">Most lost</option><option value="name">A to Z</option></select></div>
    <ul>
      {#each list as c (c.id)}
        <li><button class={[game.country === c.id && 'here']} onclick={() => { game.visit(c.id); if (small()) close(); }}>
          <span>{c.name}</span><em class="num">{headcount(c.people)}</em>
          {#if c.lost > 0.005}<b class="num" style:--left="{Math.max(0, 100 - c.lost * 100)}%">{c.lost >= 0.9995 ? 'gone' : `−${(c.lost * 100).toFixed(c.lost < 0.1 ? 1 : 0)}%`}</b>{/if}
        </button></li>
      {:else}<li class="none">No country by that name.</li>{/each}
    </ul>
  {:else if tab === 'cities'}
    <div class="tools one"><input type="text" bind:value={town} placeholder="City, province or country" aria-label="Find a city" /></div>
    <ul>
      {#each cities as c (c.i)}
        <li><button class={[game.city === c.i && 'here']} onclick={() => { game.spot(c.i); if (small()) close(); }}>
          <span>{c.name}<small>{c.where}</small></span><em class="num">{c.people < c.was * 0.995 ? `${headcount(c.people)} of ${headcount(c.was)}` : headcount(c.was)}</em>
        </button></li>
      {:else}<li class="none">No city by that name.</li>{/each}
    </ul>
    <p class="note">6,486 cities and towns, with the people of their whole area. Tap one, then go down into it.</p>
  {:else if tab === 'outbreak'}
    <Outbreak {game} {tick} />
  {:else if tab === 'what'}
    <p class="note">Did it go too far? The clock at the top takes you back.</p>
    <ul class="what">{#each SCENARIOS as s (s.id)}<li><button onclick={() => { if (!earth) return; if (game.past !== null) game.resume(); game.paused = false; s.run(game, earth); if (small()) close(); }}><span class="wide">{s.name}</span><em>{s.text}</em></button></li>{/each}</ul>
  {:else}
    {#each [['borders', 'Borders'], ['names', 'Names of countries and cities'], ['noon', 'Daylight on both sides']] as [k, name] (k)}
      <label class="switch"><span>{name}</span><input type="checkbox" checked={game.stage.layers[k as 'borders']} onchange={(e) => { game.stage.layers[k as 'borders'] = e.currentTarget.checked; localStorage.setItem('mantle.layers', JSON.stringify(game.stage.layers)); }} /></label>
    {/each}
    <label class="switch"><span>Colour countries by</span><select bind:value={game.stage.layers.tint} onchange={() => localStorage.setItem('mantle.layers', JSON.stringify(game.stage.layers))}><option value="auto">Disease, when there is one</option><option value="none">Nothing</option><option value="density">People per km²</option><option value="lost">Share of people lost</option><option value="income">Income a head</option></select></label>
    <p class="note">People are counted from what is left of the towns and the land in each country, starting from the figures for 2024. Tap a country on the globe to see its own count.</p>
  {/if}
</Sheet>

<style>
  .sum { padding: 0 16px 8px; }
  .sum p:first-child { font-size: 26px; line-height: 1.15; }
  .sum p:last-child { color: var(--dim); }
  .tabs { display: flex; gap: 4px; padding: 0 10px; border-bottom: 1px solid var(--line); flex: none; }
  .tabs { overflow-x: auto; scrollbar-width: none; }
  .tabs button { flex: none; padding: 0 9px; min-height: 42px; color: var(--dim); font-weight: 600; }
  .tabs button[aria-selected='true'] { color: var(--ink); box-shadow: inset 0 -2px 0 var(--hot); }
  .tools.one { grid-template-columns: 1fr; }
  li small { display: block; font-size: 12px; color: var(--dim); }
  .switch select { max-width: 190px; }
  .tools { display: grid; grid-template-columns: 1fr auto; gap: 6px; padding: 12px 0 6px; }
  select { font: inherit; font-size: 16px; color: var(--ink); background: var(--raised); border: 0; border-radius: 4px; padding: 0 8px; min-height: 44px; }
  ul { list-style: none; padding: 0; }
  li button { display: grid; grid-template-columns: 1fr auto; gap: 1px 12px; align-items: center; width: 100%; min-height: 46px; padding: 6px 0; text-align: left; border-bottom: 1px solid var(--line); }
  li span { overflow: hidden; text-overflow: ellipsis; }
  em { font-style: normal; color: var(--dim); font-size: 13px; }
  b { grid-column: 1 / -1; font-size: 12px; font-weight: 600; color: var(--hot); display: grid; grid-template-columns: 1fr auto; align-items: center; gap: 10px; }
  b::before { content: ''; height: 3px; background: linear-gradient(to right, var(--ink) var(--left), var(--hot) var(--left)); }
  .here span { color: var(--hot); }
  .what button { grid-template-columns: 1fr; padding: 11px 0; }
  .what em { font-size: 14px; }
  .note, .none { color: var(--dim); padding: 12px 0 6px; }
  .switch { display: flex; justify-content: space-between; align-items: center; min-height: 48px; border-bottom: 1px solid var(--line); }
  .switch input { appearance: none; -webkit-appearance: none; width: 44px; height: 24px; background: #54483f; border-radius: 3px; position: relative; margin: 0; cursor: pointer; transition: background 0.2s var(--ease); }
  .switch input::after { content: ''; position: absolute; left: 3px; top: 3px; width: 18px; height: 18px; border-radius: 2px; background: var(--ink); transition: transform 0.25s var(--ease); }
  .switch input:checked { background: var(--hot); }
  .switch input:checked::after { transform: translateX(20px); }
  @media (hover: hover) { li button:hover span { color: var(--hot); } }
</style>
