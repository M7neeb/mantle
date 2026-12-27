<script lang="ts">
  import { onMount } from 'svelte';
  import type { Sound } from '../audio/sound';
  import type { Game } from '../game/game';
  import type { Entry, Saves } from '../game/save';
  import { STARTS } from '../sim/system';
  import Icon from './Icon.svelte';
  import Slider from './Slider.svelte';

  let { game, saves, sound, say, close, photo, hide }: { game: Game; saves: Saves; sound: Sound; say: (t: string) => void; close: () => void; photo: () => void; hide: () => void } = $props();
  let entries = $state<(Entry & { url?: string })[]>([]);
  let name = $state('');
  let busy = $state(false);
  let asking = $state<string | null>(null);
  let volume = $state(0), music = $state(0);
  let sheet = $state<HTMLElement>();
  const touch = matchMedia('(pointer: coarse)').matches;

  async function refresh() {
    const old = entries;
    try { entries = (await saves.list()).map((e) => ({ ...e, url: e.picture && URL.createObjectURL(e.picture) })); } catch { say('Saved worlds cannot be read in this browser'); }
    for (const e of old) if (e.url) URL.revokeObjectURL(e.url);
  }
  async function save() {
    busy = true;
    try { await saves.save(name.trim() || `Worlds ${entries.length + 1}`); name = ''; await refresh(); }
    catch { say('This could not be saved. The device may be out of space.'); }
    busy = false;
  }
  async function load(id: string) {
    busy = true;
    try { if (await saves.load(id)) close(); else say('This save is damaged and cannot be opened'); } catch { say('This save cannot be opened'); }
    busy = false;
  }
  async function remove(id: string) {
    if (asking !== id) { asking = id; return; }
    asking = null;
    await saves.remove(id); await refresh();
  }
  async function start(make: () => ReturnType<(typeof STARTS)[number]['make']>) { busy = true; saves.forget(); await game.open(make()); busy = false; close(); }

  onMount(() => { volume = sound.volume; music = sound.music; void refresh(); sheet?.focus(); return () => { for (const e of entries) if (e.url) URL.revokeObjectURL(e.url); }; });
</script>

<div class="sheet" role="dialog" aria-label="Menu" tabindex="-1" bind:this={sheet}>
  <div class="top"><h1 class="wide">Mantle</h1><button class="x" onclick={close} aria-label="Close"><Icon name="close" /></button></div>

  <div class="row two">
    <button class="act" onclick={photo}><Icon name="camera" /> Take a picture</button>
    <button class="act" onclick={hide}><Icon name="eye" /> Hide controls</button>
  </div>
  <Slider label="Sound" value={volume} min={0} max={1} show={volume < 0.01 ? 'Off' : `${Math.round(volume * 100)}%`} change={(v) => { volume = v; sound.setVolume(v); localStorage.setItem('mantle.volume', String(v)); }} />
  <Slider label="Music" value={music} min={0} max={1} show={music < 0.01 ? 'Off' : `${Math.round(music * 100)}%`} change={(v) => { music = v; sound.setMusic(v); localStorage.setItem('mantle.music', String(v)); }} />

  <h2 class="wide">Start somewhere new</h2>
  <div class="row starts">{#each STARTS as s (s.id)}<button class="act" disabled={busy} onclick={() => start(s.make)}>{s.name}</button>{/each}</div>

  <h2 class="wide">Your worlds</h2>
  <form class="keep" onsubmit={(e) => { e.preventDefault(); void save(); }}>
    <input type="text" bind:value={name} maxlength="40" placeholder="Name" aria-label="Name for this save" />
    <button class="solid" disabled={busy}>Save this</button>
  </form>
  {#if entries.length}
    <ul>
      {#each entries as e (e.id)}
        <li>
          <button class="open" disabled={busy} onclick={() => load(e.id)}>
            {#if e.url}<img src={e.url} alt="" />{:else}<span class="blank"></span>{/if}
            <span><b>{e.name}</b><br /><span class="when">{new Date(e.saved).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}</span></span>
          </button>
          <button class={['del', asking === e.id && 'sure']} onclick={() => remove(e.id)} aria-label={asking === e.id ? `Delete ${e.name} for good` : `Delete ${e.name}`}>{#if asking === e.id}Delete{:else}<Icon name="trash" size={20} />{/if}</button>
        </li>
      {/each}
    </ul>
  {:else}<p class="none">Nothing saved yet. The game also remembers where you stopped.</p>{/if}

  <h2 class="wide">About</h2>
  <p class="keys">Mantle is fiction, made for fun and to learn from. Countries, cities, populations and the strength of the bombs are real. What happens to them is an estimate, and only happens here. The maps come from NASA, Natural Earth, the World Bank, OpenStreetMap and others.</p>

  {#if !touch}
    <h2 class="wide">Keys</h2>
    <p class="keys">Space pauses. R goes back in time. 1 to 4 set the speed. H hides the controls. Escape puts the tool away. The right mouse button turns the view while a tool is out.</p>
  {/if}
</div>

<style>
  .sheet { position: fixed; top: 0; right: 0; bottom: 0; width: min(100%, 400px); background: var(--ground); overflow-y: auto; padding: calc(env(safe-area-inset-top) + 14px) calc(env(safe-area-inset-right) + 18px) calc(env(safe-area-inset-bottom) + 24px) 18px; outline: none; animation: in 0.45s var(--ease); scrollbar-color: var(--line) transparent; overscroll-behavior: contain; }
  @keyframes in { from { transform: translateX(40px); clip-path: inset(0 0 0 60%); } }
  .top { display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; }
  h1 { font-size: 26px; font-stretch: 125%; font-weight: 720; }
  .x { width: 44px; height: 44px; display: grid; place-items: center; margin-right: -10px; }
  h2 { font-size: 15px; margin: 26px 0 10px; }
  .row { display: grid; gap: 6px; }
  .two, .starts { grid-template-columns: 1fr 1fr; }
  .two { margin-bottom: 10px; }
  .act { display: flex; align-items: center; gap: 9px; min-height: 48px; padding: 0 13px; background: var(--raised); border-radius: 4px; text-align: left; }
  .keep { display: grid; grid-template-columns: 1fr auto; gap: 6px; }
  .solid { background: var(--ink); color: var(--ground); border-radius: 4px; padding: 0 16px; font-weight: 640; min-height: 44px; }
  ul { list-style: none; padding: 0; margin-top: 8px; }
  li { display: flex; align-items: center; border-bottom: 1px solid var(--line); }
  .open { flex: 1; min-width: 0; display: flex; gap: 12px; align-items: center; padding: 9px 0; text-align: left; }
  .open b { font-weight: 640; overflow-wrap: anywhere; }
  img, .blank { width: 84px; height: 52px; object-fit: cover; border-radius: 3px; background: #000; flex: none; }
  .when, .none, .keys { color: var(--dim); font-size: 13px; }
  .none { padding-top: 12px; }
  .del { min-width: 48px; height: 48px; display: grid; place-items: center; color: var(--dim); }
  .del.sure { color: var(--on-hot); background: var(--hot); border-radius: 4px; padding: 0 12px; font-weight: 640; height: 40px; }
  @media (hover: hover) { .act:hover { background: #2e2520; } .del:not(.sure):hover, .x:hover { color: var(--hot); } }
</style>
