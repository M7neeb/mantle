<script lang="ts">
  import { onMount } from 'svelte';
  import type { Sound } from '../audio/sound';
  import type { Game } from '../game/game';
  import type { Saves } from '../game/save';
  import { TOOLS, toolOf, type Group } from '../game/tools';
  import { peopleText } from '../sim/society';
  import { headcount } from '../sim/nations';
  import { atlas } from '../render/atlas';
  import About from './About.svelte';
  import Cutaway from './Cutaway.svelte';
  import Icon from './Icon.svelte';
  import Earth from './Earth.svelte';
  import News from './News.svelte';
  import Town from './Town.svelte';
  import Rules from './Rules.svelte';
  import { dateText, type Story } from '../game/news';
  import Goals from './Goals.svelte';
  import { labels as labelsOf, type Label } from './labels';
  import Places from './Places.svelte';
  import Slider from './Slider.svelte';
  import Worlds from './Worlds.svelte';

  let { game, saves, sound }: { game: Game; saves: Saves; sound: Sound } = $props();
  const GROUPS: { id: Group; name: string }[] = [{ id: 'make', name: 'Make' }, { id: 'paint', name: 'Paint' }, { id: 'nature', name: 'Nature' }, { id: 'weapons', name: 'Weapons' }];
  /** Tools whose size is easier to grasp as a width on the Earth. */
  const ROCKS = ['asteroid', 'comet', 'meteors'];
  const SPEEDS = ['1/20', '1/7', '½×', '1×', '2×', '4×', '8×', '16×', '32×', '64×'];
  let picking = $state(false);

  let group = $state<Group>('weapons');
  let tick = $state(0);
  let open = $state<'none' | 'body' | 'menu' | 'places' | 'earth' | 'goals' | 'news' | 'rules'>('none');
  let hidden = $state(false);
  let notes = $state<{ id: number; text: string }[]>([]);
  let labels = $state<Label[]>([]);
  let shelf = $state<HTMLElement>();
  let count = 0;
  let story = $state.raw<Story | null>(null), more = $state(false);

  const view = $derived.by(() => {
    void tick;
    const b = game.selected === null ? undefined : game.world.get(game.selected);
    return {
      tool: toolOf(game.tool), amount: game.tool ? game.amount(game.tool) : 0, paused: game.paused, speed: game.speedIndex, past: game.past, start: game.history.start, end: game.history.end,
      body: b && { id: b.id, name: b.name, kind: b.kind, moon: b.moon, comet: b.comet, integrity: b.integrity, people: b.people, temp: b.temp },
      earth: game.world.bodies.some((o) => o.real === 'earth') && !!atlas.earth, sort: game.tool ? game.sorts[game.tool] ?? 'any' : 'any', here: nation(), town: place(), inTown: !!game.town, stories: game.news.stories.length,
      empty: game.world.bodies.length === 0,
    };
  });
  /** The country that was tapped, and how it is doing. */
  function nation() {
    const c = game.country ? atlas.earth?.countries[game.country - 1] : undefined, now = c && game.stage.surface(game.stage.focus)?.people?.[c.id];
    if (!c || game.world.get(game.stage.focus)?.real !== 'earth') return undefined;
    const n = now ?? c.people, area = c.area < 100 ? 'under 100 km²' : `${Number(c.area.toPrecision(3)).toLocaleString('en')} km²`;
    return { name: c.name, capital: c.capital, people: headcount(n), was: headcount(c.people), lost: c.people ? 1 - n / c.people : 0, area, dense: c.area >= 1 ? Math.round(n / c.area) : 0 };
  }
  /** The city that was tapped. */
  function place() {
    const c = game.city >= 0 ? atlas.earth?.cities[game.city] : undefined;
    if (!c || game.world.get(game.stage.focus)?.real !== 'earth') return undefined;
    const now = game.living(game.city).people, country = atlas.earth!.countries[c.country - 1];
    return { name: c.name, where: `${c.state ? `${c.state}, ` : ''}${country?.name ?? ''}`, capital: c.capital, people: headcount(now), was: headcount(c.people), lost: 1 - now / c.people };
  }
  /** Figures of the country that was tapped. */
  const figures = $derived.by(() => {
    void tick;
    const c = game.country ? atlas.earth?.countries[game.country - 1] : undefined; if (!c) return null;
    const f = (v: number | undefined, d = 1, after = '') => (v === undefined ? null : `${v.toFixed(d)}${after}`);
    return { rows: ([['Born each year', f(c.births, 1, ' per 1,000')], ['Die each year', f(c.deaths, 1, ' per 1,000')], ['Lives', f(c.life, 0, ' years on average')], ['In towns', f(c.urban, 0, '%')], ['Under 15', f(c.young, 0, '%')], ['Over 65', f(c.old, 0, '%')], ['Income', c.income === undefined ? null : `$${Math.round(c.income).toLocaleString('en')} a head`], ['Doctors', f(c.doctors, 1, ' per 1,000')], ['Grows', f(c.growth, 1, '% a year')]] as [string, string | null][]).filter((x) => x[1]),
      cities: (atlas.earth?.cities ?? []).map((o, i) => ({ o, i })).filter(({ o }) => o.country === c.id).slice(0, 6).map(({ o, i }) => ({ i, name: o.name, people: headcount(game.living(i).people) })) };
  });
  const km = (v: number) => { const d = v * 12742; return `${Number(d.toPrecision(2)).toLocaleString('en')} km`; };
  const list = $derived(TOOLS.filter((t) => t.group === group));

  const kindText = (b: { kind: string; moon: boolean; comet?: boolean }) => (b.kind === 'rock' ? (b.comet ? 'Comet' : b.moon ? 'Moon' : 'Planet') : b.kind === 'gas' ? 'Gas giant' : b.kind === 'star' ? 'Star' : 'Black hole');

  function say(text: string) {
    const id = ++count;
    notes = [...notes.filter((n) => n.text !== text).slice(-2), { id, text }];
    setTimeout(() => { notes = notes.filter((n) => n.id !== id); }, 3800);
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
    if (game.town) { if (e.key === 'Escape') game.surface(); else if (e.key === ' ' && !(e.target instanceof HTMLButtonElement)) { e.preventDefault(); game.paused = !game.paused; tick++; } return; }
    if (e.target instanceof HTMLInputElement && e.target.type === 'text') return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key.toLowerCase(), s = game.stage;
    if (k === 'escape') { if (hidden) hidden = false; else if (open !== 'none') open = 'none'; else if (game.past !== null) game.resume(); else if (game.tool) game.pickTool(null); }
    else if (k === 'h') hidden = !hidden;
    else if (open === 'menu') return;
    else if (k === ' ' && !(e.target instanceof HTMLButtonElement)) { e.preventDefault(); if (game.past === null) game.paused = !game.paused; }
    else if (k === 'r') goBack();
    else if (k >= '1' && k <= '5') game.setSpeed([1, 3, 5, 7, 9][Number(k) - 1]);
    else if (k === '0') game.setSpeed(0);
    else if (k === ',' || k === '<') game.setSpeed(game.speedIndex - 1); else if (k === '.' || k === '>') game.setSpeed(game.speedIndex + 1);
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
    game.headline = (s) => { story = s; if (s.big) sound.play('news', 0.8); setTimeout(() => { if (story === s) story = null; }, 9000); };
    const slow = setInterval(() => { if (!document.hidden) tick++; }, 160);
    let frame = 0;
    // Names help when the worlds are only dots.
    const name = () => {
      frame = requestAnimationFrame(name);
      const out = hidden || game.town ? [] : labelsOf(game, game.stage.layers.names);
      if (out.length || labels.length) labels = out;
    };
    name();
    if (!localStorage.getItem('mantle.seen')) { localStorage.setItem('mantle.seen', '1'); setTimeout(() => say(matchMedia('(pointer: coarse)').matches ? 'Drag to look around, pinch to zoom, tap a world to visit it' : 'Drag to look around, scroll to zoom, click a world to visit it'), 1200); }
    return () => { clearInterval(slow); cancelAnimationFrame(frame); };
  });
</script>

<svelte:window onkeydown={keys} />

<div class="names" aria-hidden="true">{#each labels as l (l.id)}<span class={['narrow', l.sort]} style:transform="translate({l.x}px, {l.y}px) translateX(-50%)">{l.name}</span>{/each}</div>

{#if view.inTown}
  <Town {game} {tick} />
  <div class="notes low" role="status">{#each notes as n (n.id)}<p>{n.text}</p>{/each}</div>
{:else if hidden}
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
          <About {game} {tick} touched={() => tick++} />
        {/if}
      </div>
    {:else}<span></span>{/if}
    <div class="time">
      <button class={['round', view.past !== null && 'on']} onclick={goBack} aria-label="Go back in time"><Icon name="rewind" /></button>
      <button class="round" onclick={() => { if (game.past !== null) game.resume(); else game.paused = !game.paused; tick++; }} aria-label={view.paused || view.past !== null ? 'Carry on' : 'Pause'}><Icon name={view.paused || view.past !== null ? 'play' : 'pause'} /></button>
      <button class="round speed num" disabled={view.past !== null} onclick={() => (picking = !picking)} aria-expanded={picking} aria-label="Speed: {SPEEDS[view.speed]}">{SPEEDS[view.speed]}</button>
      <button class="round" onclick={() => { if (game.past !== null) game.resume(); open = 'menu'; }} aria-label="Menu"><Icon name="menu" /></button>
      {#if picking}<div class="speeds" role="group" aria-label="Speed of time">{#each SPEEDS as name, i (name)}<button class="num" aria-pressed={view.speed === i} onclick={() => { game.setSpeed(i); picking = false; }}>{name}</button>{/each}</div>{/if}
      <div class="side">
        <button class="round" onclick={() => (open = 'places')} aria-label="Go to a world"><Icon name="places" /></button>
        {#if view.earth}<button class="round" onclick={() => (open = 'earth')} aria-label="Countries of the Earth"><Icon name="globe" /></button>{/if}
        {#if view.earth}<button class="round" onclick={() => (open = 'news')} aria-label="News"><Icon name="news" /></button>{/if}
        <button class="round" onclick={() => (open = 'goals')} aria-label="Things to try"><Icon name="flag" /></button>
        <button class="round" onclick={() => (open = 'rules')} aria-label="Settings"><Icon name="gear" /></button>
      </div>
    </div>
  </header>

  <div class="notes" role="status">{#each notes as n (n.id)}<p>{n.text}</p>{/each}</div>
  {#if story && open !== 'news'}<button class="paper" onclick={() => { open = 'news'; story = null; }}><span class="num">{dateText(story.time)}</span>{story.text}</button>{/if}

  <footer>
    {#if view.past !== null}
      <div class="past">
        <input type="range" min={view.start} max={view.end} step="any" value={view.past} style:--at="{((view.past - view.start) / Math.max(0.01, view.end - view.start)) * 100}%" aria-label="Moment" oninput={(e) => { game.rewind(Number(e.currentTarget.value)); game.showPast(); tick++; }} />
        <div class="line"><span class="num">{Math.round(view.end - view.past)} seconds back</span><button class="solid" onclick={goBack}>Go on from here</button></div>
      </div>
    {:else}
      {#if view.town}
        <div class="land">
          <p class="wide">{view.town.name}</p>
          <button class="shut" onclick={() => { game.city = -1; tick++; }} aria-label="Close {view.town.name}"><Icon name="close" size={18} /></button>
          <p class="num">{view.town.people} {view.town.lost > 0.005 ? `of ${view.town.was}` : 'people'}{#if view.town.lost > 0.005}{' '}<b>−{(view.town.lost * 100).toFixed(view.town.lost < 0.1 ? 1 : 0)}%</b>{/if}</p>
          <p class="num dim">{view.town.capital ? 'Capital, ' : ''}{view.town.where}</p>
          <button class="solid down" onclick={() => game.enter(game.city)}><Icon name="down" size={18} /> Go down into {view.town.name}</button>
        </div>
      {:else if view.here}
        <div class="land">
          <p class="wide">{view.here.name}</p>
          <button class="shut" onclick={() => { game.leave(); tick++; }} aria-label="Close {view.here.name}"><Icon name="close" size={18} /></button>
          <p class="num">{view.here.people} {view.here.lost > 0.005 ? `of ${view.here.was}` : 'people'}{#if view.here.lost > 0.005}{' '}<b>−{(view.here.lost * 100).toFixed(view.here.lost < 0.1 ? 1 : 0)}%</b>{/if}</p>
          <p class="num dim">{#if view.here.capital && view.here.capital !== view.here.name}{`${view.here.capital}, `}{/if}{view.here.area}{#if view.here.dense}, {view.here.dense.toLocaleString('en')} per km²{/if}</p>
          {#if figures}
            <button class="more" onclick={() => (more = !more)} aria-expanded={more}>{more ? 'Fewer figures' : 'More figures and cities'}</button>
            {#if more}
              <dl class="num">{#each figures.rows as [k, v] (k)}<dt>{k}</dt><dd>{v}</dd>{/each}</dl>
              <div class="towns">{#each figures.cities as c (c.i)}<button onclick={() => game.spot(c.i)}>{c.name}<em class="num">{c.people}</em></button>{/each}</div>
            {/if}
          {/if}
        </div>
      {/if}
      {#if view.tool}
        <div class="using">
          <p>{view.tool.hint}</p>
          {#if view.tool.sorts}<div class="sorts">{#each view.tool.sorts as [id, name] (id)}<button aria-pressed={view.sort === id} onclick={() => { game.sorts[view.tool!.id] = id; tick++; }}>{name}</button>{/each}</div>{/if}
          {#if view.tool.size}
            {let s = $derived(view.tool.size)}
            <Slider label="Size" value={Math.log(view.amount)} min={Math.log(s[0])} max={Math.log(s[2])} show={ROCKS.includes(view.tool.id) ? km(view.amount) : undefined} change={(v) => { game.sizes[view.tool!.id] = Math.exp(v); tick++; }} />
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

{#if open === 'news'}<News {game} {tick} close={() => (open = 'none')} />{:else if open === 'rules'}<Rules {game} {sound} {tick} close={() => (open = 'none')} />{/if}
{#if open === 'places'}<Places {game} {tick} close={() => (open = 'none')} />{:else if open === 'earth'}<Earth {game} {tick} close={() => (open = 'none')} />{:else if open === 'goals'}<Goals {game} {tick} close={() => (open = 'none')} />{/if}
{#if open === 'menu'}<Worlds {game} {saves} {say} close={() => { open = 'none'; }} {photo} hide={() => { open = 'none'; hidden = true; }} />{/if}

<style>
  .names { position: fixed; inset: 0; pointer-events: none; overflow: hidden; }
  .names span { position: absolute; left: 0; top: 0; font-size: 13px; color: var(--ink); text-shadow: 0 1px 3px #000, 0 0 6px #000; white-space: nowrap; }
  .names .country { font-size: 12px; font-weight: 640; letter-spacing: 0.06em; font-stretch: 88%; opacity: 0.88; }
  .names .city, .names .capital { font-size: 12px; padding-top: 7px; }
  .names .city::before, .names .capital::before { content: ''; position: absolute; left: 50%; top: 0; width: 5px; height: 5px; margin-left: -2.500px; background: var(--ink); border-radius: 50%; box-shadow: 0 0 3px #000; }
  .names .capital::before { border-radius: 0; background: var(--hot); }
  .names .chosen { color: var(--hot); font-weight: 640; }
  .names .chosen::before { background: var(--hot); width: 7px; height: 7px; margin-left: -3.500px; }
  .paper { position: fixed; top: calc(env(safe-area-inset-top) + 66px); left: 50%; transform: translateX(-50%); width: min(100% - 220px, 440px); background: var(--ground); border-radius: 6px; padding: 8px 12px; text-align: left; font-size: 14px; line-height: 1.3; animation: drop 0.5s var(--ease); }
  .paper span { display: block; font-size: 11px; color: var(--dim); text-transform: uppercase; letter-spacing: 0.04em; }
  @keyframes drop { from { transform: translate(-50%, -10px); opacity: 0; } }
  .down { display: flex; align-items: center; justify-content: center; gap: 8px; width: calc(100% + 34px); margin-top: 9px; }
  .more { color: var(--hot); font-size: 13px; font-weight: 600; min-height: 34px; }
  dl { display: grid; grid-template-columns: auto 1fr; gap: 4px 12px; font-size: 13px; padding: 2px 0 6px; }
  dt { color: var(--dim); } dd { margin: 0; text-align: right; }
  .towns { display: flex; flex-wrap: wrap; gap: 4px; }
  .towns button { background: var(--raised); border-radius: 4px; padding: 6px 9px; font-size: 13px; }
  .towns em { font-style: normal; color: var(--dim); margin-left: 6px; }
  header { position: fixed; top: calc(env(safe-area-inset-top) + 10px); left: calc(env(safe-area-inset-left) + 10px); right: calc(env(safe-area-inset-right) + 10px); display: flex; justify-content: space-between; align-items: flex-start; gap: 10px; pointer-events: none; }
  header > * { pointer-events: auto; }
  .body { background: var(--ground); border-radius: 6px; min-width: 0; max-width: 320px; }
  .body.open { width: 320px; }
  .who { display: flex; align-items: center; gap: 10px; padding: 9px 12px; text-align: left; width: 100%; min-height: 56px; }
  .who .text { min-width: 0; flex: 1; }
  .name { display: block; font-size: 17px; line-height: 1.2; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .facts { color: var(--dim); font-size: 13px; }
  .more { color: var(--dim); }
  .time { display: flex; background: var(--ground); border-radius: 6px; flex: none; position: relative; }
  .speeds { position: absolute; z-index: 2; right: 52px; top: 52px; display: grid; grid-template-columns: repeat(5, 46px); background: var(--ground); border-radius: 6px; padding: 3px; }
  .speeds button { height: 40px; border-radius: 4px; font-size: 13px; font-weight: 600; }
  .speeds button[aria-pressed='true'] { background: var(--hot); color: var(--on-hot); }
  .side { position: absolute; right: 0; top: 52px; background: var(--ground); border-radius: 6px; }
  .land { position: relative; width: min(100% - 20px, 420px); margin-bottom: 8px; background: var(--ground); border-radius: 6px; padding: 9px 48px 10px 14px; }
  .land .wide { font-size: 17px; line-height: 1.25; }
  .land b { color: var(--hot); font-weight: 640; }
  .dim { color: var(--dim); font-size: 13px; }
  .shut { position: absolute; right: 2px; top: 2px; width: 44px; height: 44px; display: grid; place-items: center; color: var(--dim); }
  .sorts { display: flex; flex-wrap: wrap; gap: 4px; margin: 2px 0 4px; }
  .sorts button { flex: none; padding: 0 11px; min-height: 38px; background: var(--raised); border-radius: 4px; }
  .sorts button[aria-pressed='true'] { background: var(--ink); color: var(--ground); }
  .round { width: 46px; height: 46px; display: grid; place-items: center; border-radius: 6px; transition: background 0.2s var(--ease); }
  .round.on { background: var(--hot); color: var(--on-hot); }
  .speed { font-weight: 640; font-stretch: 86%; }
  .back { position: fixed; right: calc(env(safe-area-inset-right) + 10px); top: calc(env(safe-area-inset-top) + 10px); background: var(--ground); opacity: 0.55; }
  .notes { z-index: 1; position: fixed; top: calc(env(safe-area-inset-top) + 96px); left: 16px; right: 16px; display: grid; justify-items: center; gap: 4px; pointer-events: none; text-align: center; }
  .notes.low { top: calc(env(safe-area-inset-top) + 186px); }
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
    .paper { top: calc(env(safe-area-inset-top) + 96px); left: 10px; transform: none; width: calc(100% - 76px); animation: none; }
    .notes { top: calc(env(safe-area-inset-top) + 164px); right: 66px; }
    .notes.low { top: calc(env(safe-area-inset-top) + 218px); right: 16px; }
    .body { max-width: calc(100vw - 20px - 184px - 8px); }
    .body.open { position: absolute; width: 100%; max-width: none; z-index: 3; }
    .body:not(.open) :global(svg[width='40']), .body:not(.open) .more { display: none; }
    .round { width: 45px; }
    .dock { width: 100%; border-radius: 0; }
  }
  @media (max-height: 480px) { .using { display: grid; grid-template-columns: 1fr 1fr; align-items: center; gap: 16px; width: min(100% - 20px, 620px); padding: 2px 14px; } .using p { padding: 0; } .notes { top: 64px; } .tool { height: 54px; } .groups button { padding-top: 8px; min-height: 36px; } }
</style>
