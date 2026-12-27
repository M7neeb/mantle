import { mount } from 'svelte';
import { Sound } from './audio/sound';
import { Game } from './game/game';
import { LAST, Saves } from './game/save';
import Controls from './ui/Controls.svelte';
import { STARTS } from './sim/system';
import { listen } from './ui/input';
import './ui/style.css';

const canvas = document.querySelector<HTMLCanvasElement>('#space')!, holder = document.querySelector<HTMLElement>('#controls')!;

function start(): void {
  const game = new Game(canvas), sound = new Sound(), saves = new Saves(game);
  const kept = localStorage.getItem('mantle.volume'), loud = kept === null ? NaN : Number(kept);
  if (Number.isFinite(loud)) sound.volume = Math.max(0, Math.min(1, loud));
  const song = localStorage.getItem('mantle.music'), tune = song === null ? NaN : Number(song);
  if (Number.isFinite(tune)) sound.music = Math.max(0, Math.min(1, tune));
  const round = Number(localStorage.getItem('mantle.ambient') ?? NaN);
  if (Number.isFinite(round)) sound.ambient = Math.max(0, Math.min(1, round));
  game.ears = sound;
  mount(Controls, { target: holder, props: { game, saves, sound } });
  listen(canvas, game, () => sound.wake());
  // Safari only counts the end of a touch as permission for sound.
  for (const e of ['pointerup', 'touchend', 'keydown']) addEventListener(e, () => sound.wake(), { passive: true });
  addEventListener('resize', () => { game.stage.resize(); game.town?.resize(...game.stage.screen); });

  let last = performance.now(), ready = false, dead = false;
  const loop = (now: number) => {
    if (dead) return;
    game.frame(Math.max(0, now - last) / 1000);
    last = now;
    requestAnimationFrame(loop);
  };
  const go = () => { ready = true; last = performance.now(); requestAnimationFrame(loop); };
  // Pick up where the last visit ended. A save that cannot be read must never keep the game from starting.
  const late = new Promise<false>((done) => setTimeout(() => done(false), 20000));
  const fresh = new URLSearchParams(location.search).get('fresh');
  // A first visit opens on the Earth. When its maps do not arrive in time the made-up system is there at once.
  const first = async () => { const world = (STARTS.find((s) => s.id === fresh) ?? STARTS[0]).make(); await Promise.race([game.open(world), new Promise((done) => setTimeout(done, 15000))]); };
  try { Object.assign(game.stage.layers, JSON.parse(localStorage.getItem('mantle.layers') ?? '{}')); } catch { /* keep the usual ones */ }
  const found = fresh === null ? Promise.race([saves.load(LAST).catch(() => false), late]) : Promise.resolve(false);
  void found.then((ok) => (ok || fresh === '' ? undefined : first())).then(() => { game.stage.warm(); document.querySelector('#wait')?.remove(); go(); });

  const keep = (quick: boolean) => { if (ready && !dead) void saves.keep(quick).catch(() => {}); };
  setInterval(() => { if (!document.hidden && !game.paused) keep(false); }, 20000);
  document.addEventListener('visibilitychange', () => { if (document.hidden) { keep(true); sound.sleep(); } });
  addEventListener('pagehide', () => keep(true));
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault(); dead = true;
    tell('The graphics were reset by the device.', 'Load the game again');
  });
  if (import.meta.env.DEV || location.search.includes('fresh')) Object.assign(window, { mantle: game, saves, sound });
}

function tell(text: string, button: string): void {
  const box = document.createElement('div'), p = document.createElement('p'), b = document.createElement('button');
  box.className = 'trouble'; p.textContent = text; b.textContent = button; b.onclick = () => location.reload();
  box.append(p, b); document.body.append(box);
}

try { start(); } catch (e) {
  console.error(e);
  tell('Mantle needs WebGL 2, and this browser did not provide it. Updating the browser usually helps.', 'Try again');
}
