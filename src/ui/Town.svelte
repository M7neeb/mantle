<script lang="ts">
  import type { Game } from '../game/game';
  import { atlas } from '../render/atlas';
  import { far, reach, strength, WEAPONS } from '../city/blast';
  import { headcount } from '../sim/nations';
  import Icon from './Icon.svelte';

  let { game, tick }: { game: Game; tick: number } = $props();
  let group = $state<'bombs' | 'disasters'>('bombs');
  const t = $derived.by(() => { void tick; return game.town!; });
  const now = $derived.by(() => {
    void tick;
    const v = game.town; if (!v) return null;
    const c = atlas.earth?.countries[v.city.country - 1];
    return { loaded: v.loaded, ready: !!v.scene, alive: v.crowd.alive, dead: v.dead, hurt: v.crowd.hurt, tool: v.tool, last: v.last, hour: v.scene?.hour ?? 15, country: c?.name ?? '', state: v.city.state, paused: game.paused, real: v.land?.real ?? true };
  });
  const weapon = $derived(WEAPONS.find((w) => w.id === now?.tool));
  const list = $derived(WEAPONS.filter((w) => w.group === group));
  /** Names of places, where there is room for them. */
  const spots = $derived.by(() => {
    void tick;
    const s = game.town?.scene, land = game.town?.land; if (!s || !land || s.dist > 32) return [];
    const out: { name: string; x: number; y: number }[] = [];
    for (const p of land.spots) {
      const at = s.project(p.x, p.z, game.stage.screen, 0.01);
      if (!at || at.far > Math.max(6, s.dist * 2.2) || at.x < 10 || at.y < 70 || at.x > innerWidth - 10 || at.y > innerHeight - 170) continue;
      if (out.some((o) => Math.abs(o.x - at.x) < 80 && Math.abs(o.y - at.y) < 18)) continue;
      out.push({ name: p.name, x: at.x, y: at.y });
      if (out.length > 14) break;
    }
    return out;
  });
  const HOURS: [number, string][] = [[8.5, 'Morning'], [15, 'Afternoon'], [19.3, 'Evening'], [23, 'Night']];
  const hourName = (h: number) => HOURS.reduce((b, o) => (Math.abs(o[0] - h) < Math.abs(b[0] - h) ? o : b))[1];
  function nextHour() { const s = game.town?.scene; if (!s) return; const i = HOURS.findIndex((o) => o[1] === hourName(s.hour)); s.hour = HOURS[(i + 1) % HOURS.length][0]; }
</script>

{#if now}
  <div class="spots" aria-hidden="true">{#each spots as p (p.name)}<span class="narrow" style:transform="translate({p.x}px, {p.y}px) translateX(-50%)">{p.name}</span>{/each}</div>

  <header>
    <div class="card">
      <p class="wide name">{t.city.name}</p>
      <p class="dim">{now.state ? `${now.state}, ` : ''}{now.country}</p>
      <p class="num count">{headcount(now.alive)} living here</p>
      {#if now.dead > 1}<p class="num lost"><b>{headcount(now.dead)}</b> dead{#if now.hurt > 1}, {headcount(now.hurt)} hurt{/if}</p>{/if}
    </div>
    <div class="bar">
      <button class="round" onclick={() => game.surface()} aria-label="Back to the globe"><Icon name="up" /></button>
      <button class="round" disabled={!now.ready} onclick={() => { game.paused = !game.paused; game.changed(); }} aria-label={now.paused ? 'Carry on' : 'Pause'}><Icon name={now.paused ? 'play' : 'pause'} /></button>
      <button class="round" disabled={!now.ready} onclick={nextHour} aria-label="Time of day: {hourName(now.hour)}"><Icon name={now.hour > 18.5 || now.hour < 6 ? 'night' : 'sun'} /></button>
      <button class="round" disabled={!now.ready || now.dead < 1} onclick={() => { t.rebuild(); game.changed(); }} aria-label="Rebuild the city"><Icon name="mend" /></button>
    </div>
  </header>

  <p class="credit">Map <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap</a>, <a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a>, <a href="https://www.openmaptiles.org/" target="_blank" rel="noopener">© OpenMapTiles</a>. Pictures <a href="https://s2maps.eu" target="_blank" rel="noopener">Sentinel-2 cloudless</a> by <a href="https://eox.at" target="_blank" rel="noopener">EOX</a>, with Copernicus data 2016 and 2017</p>
  {#if !now.ready}
    <div class="wait" role="status"><p class="wide">Flying down to {t.city.name}</p><div class="track"><i style:width="{Math.round(now.loaded * 100)}%"></i></div></div>
  {:else if now.last && t.clock - now.last.time < 9}
    {let w = $derived(WEAPONS.find((o) => o.id === now.last?.weapon))}
    <div class="news" role="status"><p class="wide">{w?.name}</p><p class="num">{now.last.dead >= 1 ? `${headcount(now.last.dead)} dead` : 'Nobody died'}{#if now.last.hurt >= 1}, {headcount(now.last.hurt)} hurt{/if}</p></div>
  {/if}

  <footer>
    {#if now.ready && weapon}
      <div class="about">
        <p><b class="wide">{weapon.name}</b>{#if weapon.kt}{' '}<span class="num dim">{strength(weapon.kt)}{#if weapon.year}, {weapon.year}{/if}</span>{/if}</p>
        <p class="dim">{weapon.about}</p>
        {#if weapon.kt}{let r = $derived(reach(weapon.kt))}<p class="reach num"><span><i class="fire"></i>Fireball {far(r.fireball * 2)} wide</span><span><i class="heavy"></i>Houses fall {far(r.houses)}</span><span><i class="glass"></i>Windows break {far(r.glass)}</span></p>{/if}
        <p class="hint">{weapon.id === 'twister' ? 'Tap where it should touch down. It heads for the middle.' : weapon.id === 'quake' ? 'Tap where the ground should break.' : weapon.id === 'flood' ? 'Tap anywhere to let the water rise. Tap again for more.' : 'Tap the city where it should hit.'}{#if !now.real} Few houses here are on the map, so most are drawn from the number of people.{/if}</p>
      </div>
    {/if}
    <div class="dock">
      <div class="groups" role="tablist">{#each [['bombs', 'Bombs'], ['disasters', 'Disasters']] as [id, name] (id)}<button role="tab" class="wide" aria-selected={group === id} onclick={() => (group = id as 'bombs')}>{name}</button>{/each}</div>
      <div class="tools">
        {#each list as w (w.id)}<button class="tool" aria-pressed={now.tool === w.id} onclick={() => { t.tool = w.id; game.changed(); }}><span class="wide">{w.name}</span><span class="num dim">{w.kt ? strength(w.kt) : '\u00a0'}</span></button>{/each}
      </div>
    </div>
  </footer>
{/if}

<style>
  .spots { position: fixed; inset: 0; pointer-events: none; overflow: hidden; }
  .spots span { position: absolute; left: 0; top: 0; font-size: 12px; color: var(--ink); text-shadow: 0 1px 3px #000, 0 0 6px #000; white-space: nowrap; }
  header { position: fixed; top: calc(env(safe-area-inset-top) + 10px); left: calc(env(safe-area-inset-left) + 10px); right: calc(env(safe-area-inset-right) + 10px); display: flex; justify-content: space-between; align-items: flex-start; gap: 10px; pointer-events: none; }
  header > * { pointer-events: auto; }
  .card { background: var(--ground); border-radius: 6px; padding: 9px 14px 10px; min-width: 0; max-width: 300px; }
  .name { font-size: 18px; line-height: 1.2; }
  .dim { color: var(--dim); font-size: 13px; }
  .count { padding-top: 4px; }
  .lost { color: var(--dim); } .lost b { color: var(--hot); font-weight: 640; }
  .bar { display: flex; background: var(--ground); border-radius: 6px; flex: none; }
  .credit { position: fixed; right: calc(env(safe-area-inset-right) + 12px); top: calc(env(safe-area-inset-top) + 60px); max-width: 178px; font-size: 10px; line-height: 1.3; text-align: right; color: var(--ink); opacity: 0.75; text-shadow: 0 0 3px #000, 0 0 3px #000; }
  .credit a { color: inherit; }
  .round { width: 46px; height: 46px; display: grid; place-items: center; border-radius: 6px; }
  .wait, .news { position: fixed; top: calc(env(safe-area-inset-top) + 40%); left: 50%; transform: translateX(-50%); text-align: center; text-shadow: 0 1px 4px #000, 0 0 14px #000; }
  .news { width: calc(100% - 24px); top: calc(env(safe-area-inset-top) + 124px); animation: come 0.5s var(--ease); }
  .news .wide { font-size: 20px; } .news .num { font-size: 16px; font-weight: 600; }
  .wait .wide { font-size: 17px; margin-bottom: 10px; }
  .track { width: 220px; height: 3px; background: #54483f; margin: 0 auto; } .track i { display: block; height: 100%; background: var(--ink); transition: width 0.3s var(--ease); }
  @keyframes come { from { transform: translate(-50%, -8px); filter: blur(4px); } }
  footer { position: fixed; bottom: 0; left: 0; right: 0; display: grid; grid-template-columns: minmax(0, 1fr); justify-items: center; pointer-events: none; }
  footer > * { pointer-events: auto; }
  .about { width: min(100% - 20px, 480px); margin-bottom: 8px; background: var(--ground); border-radius: 6px; padding: 10px 14px; display: grid; gap: 3px; }
  .about b { font-size: 15px; }
  .reach { display: flex; flex-wrap: wrap; gap: 4px 14px; font-size: 13px; padding-top: 3px; }
  .reach i { display: inline-block; width: 9px; height: 9px; border-radius: 50%; margin-right: 6px; }
  .fire { background: #ffd08a; } .heavy { background: var(--hot); } .glass { background: #7d6a5c; }
  .hint { font-size: 13px; color: var(--ink); padding-top: 2px; }
  .dock { background: var(--ground); padding: 0 calc(env(safe-area-inset-right) + 8px) calc(env(safe-area-inset-bottom) * 0.7 + 8px) calc(env(safe-area-inset-left) + 8px); max-width: 100%; border-radius: 8px 8px 0 0; }
  .groups { display: flex; gap: 4px; }
  .groups button { padding: 12px 12px 9px; color: var(--dim); font-size: 14px; min-height: 44px; }
  .groups button[aria-selected='true'] { color: var(--ink); box-shadow: inset 0 -2px 0 var(--hot); }
  .tools { display: flex; gap: 4px; overflow-x: auto; padding-top: 6px; scrollbar-width: none; min-width: min(100vw - 16px, 560px); overscroll-behavior-x: contain; }
  .tools::-webkit-scrollbar { display: none; }
  .tool { flex: none; min-width: 96px; height: 56px; padding: 0 12px; display: grid; align-content: center; justify-items: start; gap: 3px; border-radius: 6px; background: var(--raised); text-align: left; touch-action: pan-x; }
  .tool .wide { font-size: 13px; }
  .tool[aria-pressed='true'] { background: var(--hot); color: var(--on-hot); } .tool[aria-pressed='true'] .dim { color: var(--on-hot); opacity: 0.75; }
  @media (hover: hover) { .round:not(:disabled):hover, .tool[aria-pressed='false']:hover { background: #2e2520; } }
  @media (max-width: 560px) { .news { top: calc(env(safe-area-inset-top) + 156px); } .card { max-width: calc(100vw - 20px - 184px - 8px); } .dock { width: 100%; border-radius: 0; } .about { font-size: 13px; } }
  @media (max-height: 480px) { .about { display: none; } }
</style>
