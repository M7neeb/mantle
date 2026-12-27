import type { Game } from '../game/game';

/** One finger or the left button uses the tool; without a tool it turns the view. Two fingers or the right button always turn it. */
export function listen(canvas: HTMLElement, game: Game, touched: () => void): void {
  const down = new Map<number, { x: number; y: number }>();
  let mode: 'none' | 'turn' | 'tool' | 'two' = 'none', start = { x: 0, y: 0, time: 0 }, moved = false, wide = 0, middle = { x: 0, y: 0 };
  const turn = (dx: number, dy: number) => { game.stage.above = null; const k = 0.0052 * Math.min(1, 0.35 + 0.65 * Math.min(1, game.stage.dist / 9)); game.stage.wantYaw -= dx * k; game.stage.wantPitch += dy * k; };
  const pair = () => { const [a, b] = [...down.values()]; return { wide: Math.hypot(a.x - b.x, a.y - b.y), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; };

  canvas.addEventListener('pointerdown', (e) => {
    touched();
    canvas.setPointerCapture(e.pointerId);
    down.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (down.size === 1) {
      start = { x: e.clientX, y: e.clientY, time: performance.now() }; moved = false;
      mode = e.button === 0 && game.press(e.clientX, e.clientY) ? 'tool' : 'turn';
    } else if (down.size === 2) {
      if (mode === 'tool') game.release(false);
      mode = 'two'; moved = true;
      const p = pair(); wide = p.wide; middle = p;
    }
  });
  canvas.addEventListener('pointermove', (e) => {
    const was = down.get(e.pointerId);
    if (!was) return;
    const dx = e.clientX - was.x, dy = e.clientY - was.y;
    down.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > 9) moved = true;
    if (mode === 'tool') { if (moved || game.tool === 'throw') game.move(e.clientX, e.clientY); }
    else if (mode === 'turn' && moved) turn(dx, dy);
    else if (mode === 'two' && down.size === 2) {
      const p = pair();
      if (wide > 0 && p.wide > 0) game.stage.wantDist = zoomed(game, wide / p.wide);
      turn(p.x - middle.x, p.y - middle.y);
      wide = p.wide; middle = p;
    }
  });
  const up = (e: PointerEvent, broken: boolean) => {
    if (!down.delete(e.pointerId)) return;
    if (mode === 'tool') { game.release(!broken); if (!broken && !moved) game.tap(e.clientX, e.clientY); }
    else if (mode === 'turn' && !broken && !moved && e.button === 0 && performance.now() - start.time < 600) game.tap(e.clientX, e.clientY);
    // The finger that stays after a pinch must not start drawing.
    mode = down.size ? 'turn' : 'none';
    if (down.size) { const p = [...down.values()][0]; start = { ...p, time: 0 }; moved = true; }
  };
  canvas.addEventListener('pointerup', (e) => up(e, false));
  canvas.addEventListener('pointercancel', (e) => up(e, true));
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); game.stage.wantDist = zoomed(game, Math.exp(Math.max(-120, Math.min(120, e.deltaY * (e.deltaMode ? 30 : 1))) * 0.0016)); }, { passive: false });
  // Safari zooms the page on a pinch unless told not to.
  document.addEventListener('gesturestart', (e) => e.preventDefault());
}

/** Zooms the height above the ground, so the last stretch down to a world is not a jump. */
export function zoomed(game: Game, by: number): number {
  const b = game.world.get(game.stage.focus), floor = b ? b.radius * (b.kind === 'hole' ? 2 : 1.05) : 0;
  return floor + Math.max(0.01, game.stage.wantDist - floor) * by;
}
