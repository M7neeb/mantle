<script lang="ts">
  import type { Game } from '../game/game';
  import { seaMetres } from '../sim/nations';
  import { FACTS } from '../sim/solar';
  import type { Body } from '../sim/body';
  import type { V3 } from '../sim/vec';
  import Slider from './Slider.svelte';

  let { game, tick, touched }: { game: Game; tick: number; touched: () => void } = $props();
  type Tab = 'climate' | 'look' | 'facts';
  let tab = $state<Tab>('climate');
  const usual = (b: { kind: string; radius: number }) => (b.kind === 'gas' ? 6 * (b.radius / 5) ** 3 : b.kind === 'star' ? 500 * (b.radius / 14) ** 2 : b.kind === 'hole' ? 300 * b.radius : 3 * (b.radius / 2) ** 3);
  const RANGE: Record<string, [number, number]> = { rock: [0.1, 6], gas: [1.5, 14], star: [3, 40], hole: [0.4, 26] };
  const b = $derived.by(() => { void tick; const o = game.selected === null ? undefined : game.world.get(game.selected); return o && { ...o }; });
  const facts = $derived(b ? FACTS[b.name] : undefined);
  const showing = $derived<Tab>(tab === 'facts' && !facts ? 'climate' : tab);

  function edit(change: (o: Body) => void) { const o = b && game.world.get(b.id); if (o && game.past === null) { change(o); touched(); } }
  const hex = (c: V3) => `#${c.map((v) => Math.round(Math.max(0, Math.min(1, v)) ** (1 / 2.2) * 255).toString(16).padStart(2, '0')).join('')}`;
  const rgb = (h: string): V3 => [1, 3, 5].map((i) => (parseInt(h.slice(i, i + 2), 16) / 255) ** 2.2) as V3;
  const colours = $derived<[string, V3, (o: Body, c: V3) => void][]>(!b ? [] : b.kind === 'rock' ? [
    ['Ground', b.dye ?? b.tint, (o, c) => (o.dye = c)], ['Sea', b.sea ?? [0.01, 0.12, 0.28], (o, c) => (o.sea = c)], ['Sky', b.sky ?? [0.24, 0.54, 1], (o, c) => (o.sky = c)], ['Clouds', b.clouds ?? [1, 1, 1], (o, c) => (o.clouds = c)], ['Rings', b.ringTint ?? [0.8, 0.7, 0.6], (o, c) => { o.ringTint = c; if (o.ring < 0.05) o.ring = 0.85; }],
  ] : b.kind === 'gas' ? [['Clouds', b.tint, (o, c) => { o.tint = c; o.real = undefined; }], ['Rings', b.ringTint ?? [0.8, 0.7, 0.6], (o, c) => { o.ringTint = c; if (o.ring < 0.05) o.ring = 0.85; }]] : b.kind === 'star' ? [['Light', b.tint, (o, c) => (o.tint = c)]] : []);
  const dyed = $derived(!!b && b.kind === 'rock' && !!(b.dye || b.sea || b.sky || b.clouds || b.ringTint));
  const sea = $derived(b?.real === 'earth' ? Math.round(seaMetres(b.water)) : 0);
</script>

{#if b}
  <div class="about">
    <div class="tabs" role="tablist">
      {#each [['climate', b.kind === 'rock' ? 'Climate' : 'Forces'], ['look', 'Look'], ...(facts ? [['facts', 'Facts']] : [])] as [id, name] (id)}<button role="tab" aria-selected={showing === id} onclick={() => (tab = id as Tab)}>{name}</button>{/each}
    </div>
    <div class="in">
      {#if showing === 'climate'}
        {#if b.kind === 'rock'}
          <p class="crust num">Crust {Math.max(0, Math.round(b.integrity * 100))}%{#if b.shield > 0}, shield {Math.round(b.shield * 100)}%{/if}</p>
          <Slider label="Water" value={b.water} min={0} max={1} show={b.real === 'earth' ? `${sea > 0 ? '+' : sea < 0 ? '−' : ''}${Math.abs(sea).toLocaleString('en')} m` : `${Math.round(b.water * 100)}%`} change={(v) => edit((o) => (o.water = v))} />
          <Slider label="Air" value={b.air} min={0} max={1} show="{Math.round(b.air * 100)}%" change={(v) => edit((o) => (o.air = v))} />
          <Slider label="Heat" value={b.warmth} min={-240} max={1500} show="{b.warmth > 0 ? '+' : ''}{Math.round(b.warmth)}°" change={(v) => edit((o) => (o.warmth = v))} />
          <Slider label="Weather" value={b.cloudy} min={0} max={3} show="{Math.round(b.cloudy * 100)}%" change={(v) => edit((o) => (o.cloudy = v))} />
        {/if}
        {#if b.kind === 'star'}<Slider label="Light" value={Math.log2(Math.max(0.02, b.lum))} min={-5} max={5} show="{b.lum.toFixed(b.lum < 1 ? 2 : 1)}×" change={(v) => edit((o) => (o.lum = 2 ** v))} />{/if}
        {#if b.kind !== 'hole'}<Slider label="Spin" value={b.spin} min={-1.2} max={1.2} show="{(b.spin / 0.05).toFixed(1)}×" change={(v) => edit((o) => (o.spin = v))} />{/if}
        <Slider label="Gravity" value={Math.log2(b.mass / usual(b))} min={-4} max={4} show="{(b.mass / usual(b)).toFixed(b.mass < usual(b) ? 2 : 1)}×" change={(v) => edit((o) => (o.mass = usual(o) * 2 ** v))} />
      {:else if showing === 'look'}
        <label class="field"><span>Name</span><input type="text" value={b.name} maxlength="24" onchange={(e) => { const n = e.currentTarget.value.trim(); if (n) edit((o) => (o.name = n)); else e.currentTarget.value = b.name; }} /></label>
        <Slider label="Size" value={Math.log(b.radius)} min={Math.log(RANGE[b.kind][0])} max={Math.log(RANGE[b.kind][1])} show={b.kind === 'rock' ? `${(b.radius / 2).toFixed(2)} Earths` : b.radius.toFixed(1)} change={(v) => edit((o) => { const f = Math.exp(v) / o.radius; o.mass *= f ** (o.kind === 'star' ? 2 : o.kind === 'hole' ? 1 : 3); o.radius = Math.exp(v); })} />
        {#if b.kind !== 'star' && b.kind !== 'hole'}
          <Slider label="Tilt" value={b.tilt} min={-3.14} max={3.14} show="{Math.round((b.tilt * 180) / Math.PI)}°" change={(v) => edit((o) => (o.tilt = v))} />
          <Slider label="Rings" value={b.ring} min={0} max={1} show={b.ring < 0.01 ? 'None' : `${Math.round(b.ring * 100)}%`} change={(v) => edit((o) => (o.ring = v))} />
        {/if}
        {#if colours.length}<div class="colours">{#each colours as [name, now, set] (name)}<label><input type="color" value={hex(now)} oninput={(e) => { const c = rgb(e.currentTarget.value); edit((o) => set(o, c)); }} /><span>{name}</span></label>{/each}</div>{/if}
        <div class="acts">
          {#if dyed}<button onclick={() => edit((o) => { o.dye = o.sea = o.sky = o.clouds = o.ringTint = undefined; })}>Usual colours</button>{/if}
          {#if b.belts.length}<button onclick={() => edit((o) => (o.belts = []))}>Clear belts</button>{/if}
          <button onclick={() => edit((o) => { o.vel = game.world.orbitVelocity(o.pos, o); })}>Round orbit</button>
          <button onclick={() => edit((o) => { const lord = game.world.ruler(o.pos, o); const v = lord?.vel ?? [0, 0, 0]; o.vel = [2 * v[0] - o.vel[0], 2 * v[1] - o.vel[1], 2 * v[2] - o.vel[2]]; })}>Turn back</button>
          <button onclick={() => edit((o) => { const lord = game.world.ruler(o.pos, o); o.vel = [...(lord?.vel ?? [0, 0, 0])]; })}>Stop dead</button>
          <button onclick={() => { const o = game.world.get(b.id); if (o && game.past === null) { game.world.remove(o); game.notice(`${o.name} is removed`); touched(); } }}>Remove</button>
        </div>
      {:else if facts}
        <p class="crust">The real {b.name.replace(/^The /, '')}</p>
        <dl>{#each facts as [k, v] (k)}<dt>{k}</dt><dd class="num">{v}</dd>{/each}</dl>
      {/if}
    </div>
  </div>
{/if}

<style>
  .about { border-top: 1px solid var(--line); }
  .tabs { display: flex; gap: 2px; padding: 0 6px; border-bottom: 1px solid var(--line); }
  .tabs button { padding: 0 9px; min-height: 40px; color: var(--dim); font-weight: 600; }
  .tabs button[aria-selected='true'] { color: var(--ink); box-shadow: inset 0 -2px 0 var(--hot); }
  .in { padding: 4px 14px 12px; max-height: min(58vh, 430px); overflow-y: auto; overscroll-behavior: contain; }
  .crust { padding: 8px 0 2px; color: var(--dim); }
  .field { display: grid; grid-template-columns: 62px 1fr; gap: 10px; align-items: center; padding: 8px 0 4px; color: var(--dim); }
  .field input { padding: 7px 10px; }
  .colours { display: flex; flex-wrap: wrap; gap: 6px 14px; padding: 8px 0 4px; }
  .colours label { display: grid; justify-items: center; gap: 4px; font-size: 13px; color: var(--dim); cursor: pointer; }
  input[type='color'] { appearance: none; -webkit-appearance: none; width: 44px; height: 34px; padding: 0; border: 1px solid #6b5d50; border-radius: 4px; background: none; cursor: pointer; overflow: hidden; }
  input[type='color']::-webkit-color-swatch-wrapper { padding: 0; }
  input[type='color']::-webkit-color-swatch { border: 0; border-radius: 0; }
  .acts { display: flex; flex-wrap: wrap; gap: 6px; padding-top: 10px; }
  .acts button { background: var(--raised); border-radius: 4px; padding: 0 13px; min-height: 42px; }
  dl { display: grid; grid-template-columns: auto 1fr; gap: 7px 14px; padding: 6px 0 4px; }
  dt { color: var(--dim); } dd { margin: 0; text-align: right; }
  @media (hover: hover) { .acts button:hover { background: #2e2520; } }
  @media (max-height: 480px) { .in { max-height: calc(100vh - 130px); } }
</style>
