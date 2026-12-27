<script lang="ts">
  import type { Sound } from '../audio/sound';
  import type { Game } from '../game/game';
  import { onMount } from 'svelte';
  import { RULES } from '../sim/world';
  import Sheet from './Sheet.svelte';
  import Slider from './Slider.svelte';

  let { game, sound, tick, close }: { game: Game; sound: Sound; tick: number; close: () => void } = $props();
  const r = $derived.by(() => { void tick; return { ...game.world.rules }; });
  const l = $derived.by(() => { void tick; return { ...game.stage.layers }; });
  let volume = $state(0), music = $state(0), ambient = $state(0);
  onMount(() => { volume = sound.volume; music = sound.music; ambient = sound.ambient; });
  const keep = () => localStorage.setItem('mantle.layers', JSON.stringify(game.stage.layers));
  const rule = (change: () => void) => { change(); game.changed(); };
  const times = (v: number) => (v < 1 ? `${v.toFixed(v < 0.2 ? 2 : 1)}×` : `${v.toFixed(v < 10 ? 1 : 0)}×`);
  const minutes = (s: number) => (s < 90 ? `${Math.round(s)} s` : `${Math.round(s / 60)} min`);
</script>

<Sheet title="Settings" {close}>
  <h2 class="wide">Laws of nature</h2>
  <Slider label="Gravity" value={Math.log2(r.gravity)} min={-3} max={2.5} show={times(r.gravity)} change={(v) => rule(() => { game.world.rules.gravity = Math.abs(v) < 0.08 ? 1 : 2 ** v; })} />
  <p class="note">For everything at once. Orbits stretch or shrink as soon as it changes. The button below makes them round again.</p>
  <label class="switch"><span>Worlds can collide</span><input type="checkbox" checked={r.collide} onchange={(e) => rule(() => { game.world.rules.collide = e.currentTarget.checked; })} /></label>
  <label class="switch"><span>Tides tear apart worlds that come too close</span><input type="checkbox" checked={r.tides} onchange={(e) => rule(() => { game.world.rules.tides = e.currentTarget.checked; })} /></label>
  <Slider label="Debris" value={Math.log(r.debris)} min={Math.log(20)} max={Math.log(1200)} show={minutes(r.debris)} change={(v) => rule(() => { game.world.rules.debris = Math.exp(v); })} />
  <div class="acts">
    <button onclick={() => rule(() => { game.world.roundAll(); game.notice('Every orbit is round again'); })}>Round every orbit</button>
    <button onclick={() => rule(() => { for (const b of game.world.bodies) b.vel = [0, 0, 0]; game.notice('Everything stopped. Gravity will pull it together.'); })}>Stop everything</button>
    <button onclick={() => rule(() => { game.world.rocks = []; })}>Clear debris</button>
    <button onclick={() => rule(() => { Object.assign(game.world.rules, RULES()); })}>Usual laws</button>
  </div>

  <h2 class="wide">View</h2>
  <label class="switch"><span>Paths of the orbits</span><input type="checkbox" checked={l.orbits} onchange={(e) => { game.stage.layers.orbits = e.currentTarget.checked; keep(); game.changed(); }} /></label>
  <label class="switch"><span>Names of worlds</span><input type="checkbox" checked={l.labels} onchange={(e) => { game.stage.layers.labels = e.currentTarget.checked; keep(); game.changed(); }} /></label>
  <label class="switch"><span>Camera turns slowly by itself</span><input type="checkbox" checked={l.spinCamera} onchange={(e) => { game.stage.layers.spinCamera = e.currentTarget.checked; keep(); game.changed(); }} /></label>

  <h2 class="wide">Sound</h2>
  <Slider label="Effects" value={volume} min={0} max={1} show={volume < 0.01 ? 'Off' : `${Math.round(volume * 100)}%`} change={(v) => { volume = v; sound.setVolume(v); localStorage.setItem('mantle.volume', String(v)); }} />
  <Slider label="Music" value={music} min={0} max={1} show={music < 0.01 ? 'Off' : `${Math.round(music * 100)}%`} change={(v) => { music = v; sound.setMusic(v); localStorage.setItem('mantle.music', String(v)); }} />
  <Slider label="Around" value={ambient} min={0} max={1} show={ambient < 0.01 ? 'Off' : `${Math.round(ambient * 100)}%`} change={(v) => { ambient = v; sound.setAmbient(v); localStorage.setItem('mantle.ambient', String(v)); }} />
  <p class="note">Around is fire, wind, traffic and the hum of space.</p>
</Sheet>

<style>
  h2 { font-size: 15px; margin: 18px 0 6px; }
  h2:first-child { margin-top: 8px; }
  .note { color: var(--dim); font-size: 13px; padding: 2px 0 6px; }
  .switch { display: flex; justify-content: space-between; align-items: center; gap: 12px; min-height: 48px; border-bottom: 1px solid var(--line); }
  .switch input { flex: none; appearance: none; -webkit-appearance: none; width: 44px; height: 24px; background: #54483f; border-radius: 3px; position: relative; margin: 0; cursor: pointer; transition: background 0.2s var(--ease); }
  .switch input::after { content: ''; position: absolute; left: 3px; top: 3px; width: 18px; height: 18px; border-radius: 2px; background: var(--ink); transition: transform 0.25s var(--ease); }
  .switch input:checked { background: var(--hot); }
  .switch input:checked::after { transform: translateX(20px); }
  .acts { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; padding-top: 10px; }
  .acts button { background: var(--raised); border-radius: 4px; padding: 0 12px; min-height: 44px; text-align: left; }
  @media (hover: hover) { .acts button:hover { background: #2e2520; } }
</style>
