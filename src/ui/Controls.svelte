<script lang="ts">
  import { onMount } from 'svelte';
  import type { Sound } from '../audio/sound';
  import type { Game } from '../game/game';
  import type { Saves } from '../game/save';
  import { TOOLS, toolOf, type Group } from '../game/tools';
  import type { Body } from '../sim/body';
  import { peopleText } from '../sim/society';
  import { add } from '../sim/vec';
  import Cutaway from './Cutaway.svelte';
  import Icon from './Icon.svelte';
  import Slider from './Slider.svelte';
  import Worlds from './Worlds.svelte';

  let { game, saves, sound }: { game: Game; saves: Saves; sound: Sound } = $props();
  const GROUPS: { id: Group; name: string }[] = [{ id: 'make', name: 'Make' }, { id: 'paint', name: 'Paint' }, { id: 'destroy', name: 'Destroy' }];
  const SPEEDS = ['Slow', '1×', '4×', '16×'];

  let group = $state<Group>('destroy');
  let tick = $state(0);
  let open = $state<'none' | 'body' | 'menu'>('none');
  let hidden = $state(false);
  let notes = $state<{ id: number; text: string }[]>([]);
  let labels = $state<{ id: number; name: string; x: number; y: number }[]>([]);
  let shelf = $state<HTMLElement>();
  let count = 0;

  const view = $derived.by(() => {
    void tick;
    const b = game.selected === null ? undefined : game.world.get(game.selected);
    return {
      tool: toolOf(game.tool), amount: game.tool ? game.amount(game.tool) : 0, paused: game.paused, speed: game.speedIndex, past: game.past, start: game.history.start, end: game.history.end,
      body: b && { id: b.id, name: b.name, kind: b.kind, moon: b.moon, integrity: b.integrity, people: b.people, temp: b.temp, water: b.water, air: b.air, warmth: b.warmth, spin: b.spin, mass: b.mass, radius: b.radius },
      empty: game.world.bodies.length === 0,
    };
  });
  const list = $derived(TOOLS.filter((t) => t.group === group));

  const kindText = (b: { kind: string; moon: boolean }) => (b.kind === 'rock' ? (b.moon ? 'Moon' : 'Planet') : b.kind === 'gas' ? 'Gas giant' : b.kind === 'star' ? 'Star' : 'Black hole');
  const usualMass = (b: { kind: string; radius: number }) => (b.kind === 'gas' ? 6 * (b.radius / 5) ** 3 : b.kind === 'star' ? 500 * (b.radius / 14) ** 2 : b.kind === 'hole' ? 300 * b.radius : 3 * (b.radius / 2) ** 3);

  function say(text: string) {
    const id = ++count;
    notes = [...notes.filter((n) => n.text !== text).slice(-2), { id, text }];
    setTimeout(() => { notes = notes.filter((n) => n.id !== id); }, 3800);
  }
  function edit(change: (b: Body) => void) {
    const b = game.selected === null ? undefined : game.world.get(game.selected);
    if (b && game.past === null) { change(b); tick++; }
  }
  function goBack() {
    if (game.past !== null) { game.resume(); say('Going on from here'); return; }
    if (game.history.end - game.history.start < 0.3) { say('There is nothing to go back to yet'); return; }
    open = 'none'; notes = [];
    game.rewind(game.history.end); tick++;
  }
  async function photo() {
    open = 'none';
    const blob = await game.stage.shot();
    if (!blob) { say('The picture could not be made'); return; }
    const file = new File([blob], `mantle-${Date.now()}.png`, { type: 'image/png' });
    if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file] }); } catch { /* closed without sharing */ } return; }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = file.name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    say('Picture saved');
  }

  function keys(e: KeyboardEvent) {
    if (e.target instanceof HTMLInputElement && e.target.type === 'text') return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key.toLowerCase(), s = game.stage;
    if (k === 'escape') { if (hidden) hidden = false; else if (open !== 'none') open = 'none'; else if (game.past !== null) game.resume(); else if (game.tool) game.pickTool(null); }
    else if (k === 'h') hidden = !hidden;
    else if (open === 'menu') return;
    else if (k === ' ' && !(e.target instanceof HTMLButtonElement)) { e.preventDefault(); if (game.past === null) game.paused = !game.paused; }
    else if (k === 'r') goBack();
    else if (k >= '1' && k <= '4') game.setSpeed(Number(k) - 1);
    else if (e.target instanceof HTMLInputElement) return;
    else if (k === 'arrowleft') s.wantYaw -= 0.15; else if (k === 'arrowright') s.wantYaw += 0.15;
    else if (k === 'arrowup') s.wantPitch += 0.12; else if (k === 'arrowdown') s.wantPitch -= 0.12;
    else if (k === '+' || k === '=') s.wantDist *= 0.85; else if (k === '-') s.wantDist *= 1.18;
    else return;
    tick++;
  }

  onMount(() => {
    game.changed = () => tick++;
    game.notice = say;
    const slow = setInterval(() => { if (!document.hidden) tick++; }, 160);
    let frame = 0;
    // Names help when the worlds are only dots.
    const name = () => {
      frame = requestAnimationFrame(name);
      const out: typeof labels = [];
      if (!hidden) for (const b of [...game.world.bodies].sort((p, q) => q.mass - p.mass)) {
        const at = game.stage.project(b.pos);
        if (!at || at.scale * b.radius > 26 || at.x < 8 || at.y < 8 || at.x > innerWidth - 40 || at.y > innerHeight - 8 || game.stage.covered(game.world, b)) continue;
        const under = game.stage.project(add(b.pos, [0, -b.radius, 0]));
        const y = Math.max(at.y + 9, (under?.y ?? at.y) + 7);
        if (out.some((o) => Math.abs(o.x - at.x) < 58 && Math.abs(o.y - y) < 16)) continue;
        out.push({ id: b.id, name: b.name, x: at.x, y });
      }
      if (out.length || labels.length) labels = out;
    };
    name();
    if (!localStorage.getItem('mantle.seen')) { localStorage.setItem('mantle.seen', '1'); setTimeout(() => say(matchMedia('(pointer: coarse)').matches ? 'Drag to look around, pinch to zoom, tap a world to visit it' : 'Drag to look around, scroll to zoom, click a world to visit it'), 1200); }
    return () => { clearInterval(slow); cancelAnimationFrame(frame); };
  });
</script>

<svelte:window onkeydown={keys} />

<div class="names" aria-hidden="true">{#each labels as l (l.id)}<span class="narrow" style:transform="translate({l.x}px, {l.y}px) translateX(-50%)">{l.name}</span>{/each}</div>

{#if hidden}
  <button class="round back" onclick={() => (hidden = false)} aria-label="Show the controls"><Icon name="eye" /></button>
{:else}
  <header>
    {#if view.body}
      {let b = $derived(view.body)}
      <div class={['body', open === 'body' && 'open']}>
        <button class="who" onclick={() => (open = open === 'body' ? 'none' : 'body')} aria-expanded={open === 'body'}>
          {#if b.kind === 'rock'}<Cutaway integrity={Math.max(0, b.integrity)} />{/if}
          <span class="text">
            <span class="wide name">{b.name}</span>
            <span class="facts num">{kindText(b)}{#if b.kind === 'rock'}, {Math.round(b.temp)} °C{#if !b.moon || b.people > 0}<br />{peopleText(b.people)}{/if}{/if}</span>
          </span>
          <span class="more"><Icon name={open === 'body' ? 'close' : 'sliders'} size={20} /></span>
        </button>
        {#if open === 'body'}
          <div class="sliders">
            {#if b.kind === 'rock'}
              <p class="crust num">Crust {Math.max(0, Math.round(b.integrity * 100))}%</p>
              <Slider label="Water" value={b.water} min={0} max={1} show="{Math.round(b.water * 100)}%" change={(v) => edit((o) => (o.water = v))} />
              <Slider label="Air" value={b.air} min={0} max={1} show="{Math.round(b.air * 100)}%" change={(v) => edit((o) => (o.air = v))} />
              <Slider label="Heat" value={b.warmth} min={-240} max={1500} show="{b.warmth > 0 ? '+' : ''}{Math.round(b.warmth)}°" change={(v) => edit((o) => (o.warmth = v))} />
            {/if}
            {#if b.kind !== 'hole'}<Slider label="Spin" value={b.spin} min={-1.2} max={1.2} show="{(b.spin / 0.07).toFixed(1)}×" change={(v) => edit((o) => (o.spin = v))} />{/if}
            <Slider label="Gravity" value={Math.log2(b.mass / usualMass(b))} min={-4} max={4} show="{(b.mass / usualMass(b)).toFixed(b.mass < usualMass(b) ? 2 : 1)}×" change={(v) => edit((o) => (o.mass = usualMass(o) * 2 ** v))} />
          </div>
        {/if}
      </div>
    {:else}<span></span>{/if}
    <div class="time">
      <button class={['round', view.past !== null && 'on']} onclick={goBack} aria-label="Go back in time"><Icon name="rewind" /></button>
      <button class="round" onclick={() => { if (game.past !== null) game.resume(); else game.paused = !game.paused; tick++; }} aria-label={view.paused || view.past !== null ? 'Carry on' : 'Pause'}><Icon name={view.paused || view.past !== null ? 'play' : 'pause'} /></button>
      <button class="round speed num" disabled={view.past !== null} onclick={() => game.setSpeed((view.speed + 1) % 4)} aria-label="Speed: {SPEEDS[view.speed]}">{SPEEDS[view.speed]}</button>
      <button class="round" onclick={() => { if (game.past !== null) game.resume(); open = 'menu'; }} aria-label="Menu"><Icon name="menu" /></button>
    </div>
  </header>

  <div class="notes" role="status">{#each notes as n (n.id)}<p>{n.text}</p>{/each}</div>

  <footer>
    {#if view.past !== null}
      <div class="past">
        <input type="range" min={view.start} max={view.end} step="any" value={view.past} style:--at="{((view.past - view.start) / Math.max(0.01, view.end - view.start)) * 100}%" aria-label="Moment" oninput={(e) => { game.rewind(Number(e.currentTarget.value)); game.showPast(); tick++; }} />
        <div class="line"><span class="num">{Math.round(view.end - view.past)} seconds back</span><button class="solid" onclick={goBack}>Go on from here</button></div>
      </div>
    {:else}
      {#if view.tool}
        <div class="using">
          <p>{view.tool.hint}</p>
          {#if view.tool.size}
            {let s = $derived(view.tool.size)}
            <Slider label="Size" value={Math.log(view.amount)} min={Math.log(s[0])} max={Math.log(s[2])} change={(v) => { game.sizes[view.tool!.id] = Math.exp(v); tick++; }} />
          {/if}
        </div>
      {:else if view.empty}<div class="using"><p>Nothing here yet. Pick something under Make.</p></div>{/if}
      <div class="dock">
        <div class="groups" role="tablist">{#each GROUPS as g (g.id)}<button role="tab" class="wide" aria-selected={group === g.id} onclick={() => { group = g.id; if (shelf) shelf.scrollLeft = 0; }}>{g.name}</button>{/each}</div>
        <div class="tools" bind:this={shelf}>
          {#each list as t (t.id)}
            <button class="tool" aria-pressed={view.tool?.id === t.id} onclick={() => game.pickTool(t.id)}><Icon name={t.id} size={26} /><span class="narrow">{t.name}</span></button>
          {/each}
        </div>
      </div>
    {/if}
  </footer>
{/if}

{#if open === 'menu'}<Worlds {game} {saves} {sound} {say} close={() => { open = 'none'; }} {photo} hide={() => { open = 'none'; hidden = true; }} />{/if}

<style>
  .names { position: fixed; inset: 0; pointer-events: none; overflow: hidden; }
  .names span { position: absolute; left: 0; top: 0; font-size: 13px; color: var(--ink); text-shadow: 0 1px 3px #000, 0 0 6px #000; white-space: nowrap; }
  header { position: fixed; top: calc(env(safe-area-inset-top) + 10px); left: calc(env(safe-area-inset-left) + 10px); right: calc(env(safe-area-inset-right) + 10px); display: flex; justify-content: space-between; align-items: flex-start; gap: 10px; pointer-events: none; }
  header > * { pointer-events: auto; }
  .body { background: var(--ground); border-radius: 6px; min-width: 0; max-width: 320px; }
  .body.open { width: 320px; }
  .who { display: flex; align-items: center; gap: 10px; padding: 9px 12px; text-align: left; width: 100%; min-height: 56px; }
  .who .text { min-width: 0; flex: 1; }
  .name { display: block; font-size: 17px; line-height: 1.2; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .facts { color: var(--dim); font-size: 13px; }
  .more { color: var(--dim); }
  .sliders { padding: 4px 14px 12px; border-top: 1px solid var(--line); }
  .crust { padding: 8px 0 2px; color: var(--dim); }
  .time { display: flex; background: var(--ground); border-radius: 6px; flex: none; }
  .round { width: 46px; height: 46px; display: grid; place-items: center; border-radius: 6px; transition: background 0.2s var(--ease); }
  .round.on { background: var(--hot); color: var(--on-hot); }
  .speed { font-weight: 640; font-stretch: 86%; }
  .back { position: fixed; right: calc(env(safe-area-inset-right) + 10px); top: calc(env(safe-area-inset-top) + 10px); background: var(--ground); opacity: 0.55; }
  .notes { position: fixed; top: calc(env(safe-area-inset-top) + 96px); left: 16px; right: 16px; display: grid; justify-items: center; gap: 4px; pointer-events: none; text-align: center; }
  .notes p { font-size: 15px; font-weight: 600; text-shadow: 0 1px 4px #000, 0 0 12px #000; animation: come 0.5s var(--ease); max-width: 34ch; }
  @keyframes come { from { transform: translateY(-8px); filter: blur(4px); } }
  footer { position: fixed; bottom: 0; left: 0; right: 0; display: grid; grid-template-columns: minmax(0, 1fr); justify-items: center; pointer-events: none; }
  footer > * { pointer-events: auto; }
  .dock { background: var(--ground); padding: 0 calc(env(safe-area-inset-right) + 8px) calc(env(safe-area-inset-bottom) * 0.7 + 8px) calc(env(safe-area-inset-left) + 8px); max-width: 100%; border-radius: 8px 8px 0 0; }
  .groups { display: flex; gap: 4px; }
  .groups button { padding: 12px 12px 9px; color: var(--dim); font-size: 14px; min-height: 44px; transition: color 0.2s var(--ease); }
  .groups button[aria-selected='true'] { color: var(--ink); box-shadow: inset 0 -2px 0 var(--hot); }
  .tools { display: flex; gap: 2px; overflow-x: auto; padding-top: 6px; scrollbar-width: none; min-width: min(100vw - 16px, 520px); overscroll-behavior-x: contain; }
  .tools::-webkit-scrollbar { display: none; }
  .tool { flex: none; width: 68px; height: 62px; display: grid; justify-items: center; align-content: center; gap: 5px; border-radius: 6px; font-size: 13px; line-height: 1; touch-action: pan-x; transition: background 0.2s var(--ease), color 0.2s var(--ease); }
  .tool[aria-pressed='true'] { background: var(--hot); color: var(--on-hot); }
  .using { width: min(100% - 20px, 420px); margin-bottom: 8px; background: var(--ground); border-radius: 6px; padding: 9px 14px 6px; }
  .using p { padding-bottom: 4px; }
  .past { width: min(100%, 620px); background: var(--ground); border-radius: 8px 8px 0 0; padding: 12px 18px calc(env(safe-area-inset-bottom) + 14px); }
  .line { display: flex; justify-content: space-between; align-items: center; padding-top: 6px; }
  .solid { background: var(--ink); color: var(--ground); border-radius: 4px; padding: 11px 16px; font-weight: 640; min-height: 44px; }
  @media (hover: hover) {
    .round:not(.on):not(:disabled):hover, .tool[aria-pressed='false']:hover, .who:hover { background: var(--raised); border-radius: 6px; }
    .groups button:hover { color: var(--ink); }
  }
  @media (max-width: 560px) {
    .body { max-width: calc(100vw - 20px - 184px - 8px); }
    .body.open { position: absolute; width: 100%; max-width: none; z-index: 2; }
    .body:not(.open) :global(svg[width='40']), .body:not(.open) .more { display: none; }
    .round { width: 45px; }
    .dock { width: 100%; border-radius: 0; }
  }
  @media (max-height: 480px) { .using { display: grid; grid-template-columns: 1fr 1fr; align-items: center; gap: 16px; width: min(100% - 20px, 620px); padding: 2px 14px; } .using p { padding: 0; } .notes { top: 64px; } .tool { height: 54px; } .groups button { padding-top: 8px; min-height: 36px; } }
</style>
