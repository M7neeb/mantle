import { expect, test, type Page } from '@playwright/test';
import type { Game } from '../../src/game/game';
import type { Saves } from '../../src/game/save';

declare global { interface Window { mantle: Game; saves: Saves } }

const trouble = new WeakMap<Page, string[]>();
async function open(page: Page, at = './?fresh'): Promise<void> {
  if (!trouble.has(page)) {
    const list: string[] = []; trouble.set(page, list);
    page.on('pageerror', (e) => list.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error') list.push(m.text()); });
  }
  await page.goto(at);
  await page.waitForFunction(() => window.mantle?.world.time > 0.4, undefined, { timeout: 60_000 });
  // Straight to the usual distance, so tests do not wait for the camera.
  await page.evaluate(() => { const s = window.mantle.stage; s.dist = s.wantDist; s.yaw = s.wantYaw; });
}
test.afterEach(({ page }) => { expect(trouble.get(page) ?? []).toEqual([]); });

/** Mean of the maps of a body: height, heat, scorch, cracks, forest, city, ice, plague. */
const ground = (page: Page, name: string) => page.evaluate(async (n) => {
  const g = window.mantle, b = g.world.bodies.find((o) => o.name === n)!, maps = await g.stage.painter.read(g.stage.surface(b.id)!, 128), sum = new Array(8).fill(0);
  const real = (h: number) => { const s = h & 0x8000 ? -1 : 1, e = (h >> 10) & 31, f = h & 1023; return s * (e ? 2 ** (e - 15) * (1 + f / 1024) : 2 ** -14 * (f / 1024)); };
  maps.forEach((m, k) => m.forEach((v, i) => { sum[k * 4 + (i % 4)] += real(v); }));
  return sum.map((v) => v / (128 * 64)) as number[];
}, name);
const wait = (page: Page, seconds: number) => page.evaluate((s) => new Promise<void>((done) => { const until = window.mantle.world.time + s; const look = () => (window.mantle.world.time >= until ? done() : requestAnimationFrame(look)); look(); }), seconds);
/** Where the body in view is on the screen. */
const middle = (page: Page) => page.evaluate(() => { const s = window.mantle.stage; return s.project(s.origin)!; });
async function use(page: Page, group: string, tool: string): Promise<void> { await page.getByRole('tab', { name: group }).click(); await page.getByRole('button', { name: tool, exact: true }).click(); }
async function hold(page: Page, ms: number): Promise<void> { const c = await middle(page); await page.mouse.move(c.x, c.y); await page.mouse.down(); await page.mouse.move(c.x + 30, c.y + 14, { steps: 5 }); await page.waitForTimeout(ms); await page.mouse.up(); }

test('painting changes the ground @phone', async ({ page }) => {
  await open(page);
  for (const [tool, slot, up] of [['Raise', 0, true], ['Lower', 0, false], ['Ice', 6, true]] as [string, number, boolean][]) {
    const before = await ground(page, 'Tellara');
    await use(page, 'Paint', tool); await hold(page, 500);
    const after = await ground(page, 'Tellara');
    expect(up ? after[slot] - before[slot] : before[slot] - after[slot], tool).toBeGreaterThan(0.0001);
  }
});

test('forest and cities grow where they are painted, and nowhere else', async ({ page }) => {
  await open(page);
  await page.evaluate(() => { const g = window.mantle, b = g.world.get(g.stage.focus)!; g.stage.painter.paint(g.stage.surface(b.id)!, b, { at: [1, 0, 0], size: 3.2, shape: 'soft', forest: -9, city: -9 }); g.paused = true; });
  const bare = await ground(page, 'Tellara');
  await use(page, 'Paint', 'Forest'); await hold(page, 400);
  await use(page, 'Paint', 'City'); await hold(page, 500);
  const after = await ground(page, 'Tellara');
  expect(after[4]).toBeGreaterThan(bare[4] + 0.0005); expect(after[5]).toBeGreaterThan(bare[5] + 0.0001);
});

test('an asteroid leaves a hot hole that cools down', async ({ page }) => {
  await open(page);
  const before = await ground(page, 'Tellara');
  await use(page, 'Weapons', 'Asteroid');
  const c = await middle(page); await page.mouse.click(c.x, c.y);
  await wait(page, 2.5);
  const hit = await ground(page, 'Tellara');
  expect(hit[0]).toBeLessThan(before[0] - 0.005); expect(hit[1]).toBeGreaterThan(0.004);
  expect(await page.evaluate(() => window.mantle.world.bodies.find((b) => b.name === 'Tellara')!.integrity)).toBeLessThan(1);
  await page.keyboard.press('4'); await wait(page, 70);
  const cold = await ground(page, 'Tellara');
  expect(cold[1]).toBeLessThan(hit[1] * 0.75);
  expect(cold[0]).toBeLessThan(before[0] - 0.005);
});

test('every other weapon does what it says', async ({ page }) => {
  await open(page);
  const c = await middle(page), read = () => ground(page, 'Tellara'), tap = () => page.mouse.click(c.x, c.y);
  let was = await read();
  await use(page, 'Nature', 'Plague'); await page.evaluate(() => { const g = window.mantle, b = g.world.get(g.stage.focus)!; for (const at of g.stage.surface(b.id)!.towns) g.stage.painter.paint(g.stage.surface(b.id)!, b, { at, size: 0.1, shape: 'soft', plague: 1 }); });
  await wait(page, 1); let now = await read(); expect(now[7], 'plague').toBeGreaterThan(0.0005);
  was = now; await use(page, 'Nature', 'Quake'); await tap(); await wait(page, 3); now = await read(); expect(now[3], 'quake').toBeGreaterThan(was[3] + 0.003);
  was = now; await use(page, 'Weapons', 'Laser'); await hold(page, 700); now = await read(); expect(now[1], 'laser').toBeGreaterThan(was[1]);
  was = now; await use(page, 'Nature', 'Volcano'); await tap(); await wait(page, 5); now = await read(); expect(now[1], 'volcano').toBeGreaterThan(was[1]);
  was = now; await use(page, 'Nature', 'Freeze'); await hold(page, 900); now = await read(); expect(now[6], 'freeze').toBeGreaterThan(was[6]);
  expect(await page.evaluate(() => window.mantle.world.get(window.mantle.stage.focus)!.warmth)).toBeLessThan(0);
  was = now; await use(page, 'Weapons', 'Nuke'); await tap(); await wait(page, 1.6); now = await read(); expect(now[2], 'nuke').toBeGreaterThan(was[2]);
  was = now; await use(page, 'Weapons', 'Meteors'); await hold(page, 900); await wait(page, 2); now = await read(); expect(now[0], 'meteors').toBeLessThan(was[0]);
  const wet = await page.evaluate(() => window.mantle.world.get(window.mantle.stage.focus)!.water);
  await use(page, 'Weapons', 'Comet'); await tap(); await wait(page, 2.5);
  expect(await page.evaluate(() => window.mantle.world.get(window.mantle.stage.focus)!.water), 'comet').toBeGreaterThan(wet);
});

test('a core bomb breaks a world, and going back brings it home whole', async ({ page }) => {
  await open(page);
  const before = await ground(page, 'Tellara'), c = await middle(page), time = await page.evaluate(() => window.mantle.world.time);
  await use(page, 'Weapons', 'Core bomb'); await page.mouse.click(c.x, c.y); await wait(page, 4.5);
  expect(await page.evaluate(() => window.mantle.world.bodies.map((b) => b.name))).not.toContain('Tellara');
  expect(await page.evaluate(() => window.mantle.world.rocks.length)).toBeGreaterThan(30);
  await page.getByRole('button', { name: 'Go back in time' }).click();
  await page.evaluate((t) => { const s = document.querySelector<HTMLInputElement>('.past input')!; s.value = String(t); s.dispatchEvent(new Event('input', { bubbles: true })); }, time);
  await page.getByRole('button', { name: 'Go on from here' }).click();
  await wait(page, 5);
  expect(await page.evaluate(() => window.mantle.world.bodies.map((b) => b.name))).toContain('Tellara');
  const after = await ground(page, 'Tellara');
  expect(Math.abs(after[0] - before[0])).toBeLessThan(0.004); expect(after[1]).toBeLessThan(0.01); expect(after[5]).toBeGreaterThan(before[5] * 0.8);
});

test('everything can be made, wrong places are refused, and stars can blow up', async ({ page }) => {
  await open(page);
  const c = await middle(page);
  await page.evaluate(() => { const s = window.mantle.stage; s.wantDist = s.dist = 420; s.wantPitch = s.pitch = 1; });
  await page.waitForTimeout(200);
  let n = await page.evaluate(() => window.mantle.world.bodies.length);
  for (const [tool, x, y] of [['Planet', 0.72, 0.3], ['Gas giant', 0.8, 0.52], ['Star', 0.14, 0.62], ['Black hole', 0.9, 0.2], ['Moon', 0.5, 0.2]] as [string, number, number][]) {
    await use(page, 'Make', tool); await page.mouse.click(1280 * x, 720 * y); await page.waitForTimeout(120);
    expect(await page.evaluate(() => window.mantle.world.bodies.length), tool).toBe(++n);
  }
  await page.mouse.click(c.x, c.y);
  expect(await page.evaluate(() => window.mantle.world.bodies.length)).toBe(n);
  await use(page, 'Nature', 'Supernova'); await page.mouse.click(c.x, c.y);
  await expect(page.getByText('Only a star can go supernova')).toBeVisible();
  await page.evaluate(() => { const g = window.mantle, s = g.world.bodies.find((b) => b.name === 'Sol')!; g.select(s); g.stage.dist = g.stage.wantDist; });
  await page.waitForTimeout(1500); await page.mouse.click(c.x, c.y); await wait(page, 3.5);
  const names = await page.evaluate(() => window.mantle.world.bodies.map((b) => b.name));
  expect(names).toContain('Sol remnant'); expect(names).not.toContain('Sol');
});

test('rings go on and off, and a world can be thrown', async ({ page }) => {
  await open(page);
  const c = await middle(page), ring = () => page.evaluate(() => window.mantle.world.get(window.mantle.selected!)!.ring);
  await use(page, 'Make', 'Rings'); await page.mouse.click(c.x, c.y); expect(await ring()).toBeGreaterThan(0.5);
  await page.mouse.click(c.x, c.y); expect(await ring()).toBe(0);
  await use(page, 'Weapons', 'Throw');
  const was = await page.evaluate(() => [...window.mantle.world.get(window.mantle.selected!)!.vel]);
  await page.mouse.move(c.x, c.y); await page.mouse.down(); await page.mouse.move(c.x + 160, c.y - 30, { steps: 6 }); await page.mouse.up();
  const now = await page.evaluate(() => [...window.mantle.world.get(window.mantle.selected!)!.vel]);
  expect(Math.hypot(now[0] - was[0], now[2] - was[2])).toBeGreaterThan(1);
});

test('the game opens where it was left, damage included', async ({ page }) => {
  await open(page);
  await use(page, 'Weapons', 'Asteroid'); const c = await middle(page); await page.mouse.click(c.x, c.y); await wait(page, 4);
  const was = await page.evaluate(async () => { const g = window.mantle; g.paused = true; await window.saves.keep(); return { time: g.world.time, names: g.world.bodies.map((b) => b.name), whole: g.world.get(g.stage.focus)!.integrity }; });
  const land = await ground(page, 'Tellara');
  for (let i = 0; i < 2; i++) {
    await page.goto('./'); await page.waitForTimeout(300);
    // The usual page has no handle for tests, so ask through the stored save and the screen.
    await expect(page.locator('.who .name')).toHaveText('Tellara', { timeout: 20_000 });
  }
  await open(page);
  expect(await page.evaluate(() => window.saves.load('last'))).toBe(true);
  await page.evaluate(() => { window.mantle.paused = true; }); await page.waitForTimeout(400);
  const now = await page.evaluate(() => ({ time: window.mantle.world.time, names: window.mantle.world.bodies.map((b) => b.name), whole: window.mantle.world.get(window.mantle.stage.focus)!.integrity }));
  expect(now.names).toEqual(was.names); expect(now.time).toBeGreaterThanOrEqual(was.time); expect(now.whole).toBeCloseTo(was.whole, 5);
  const back = await ground(page, 'Tellara');
  expect(Math.abs(back[0] - land[0])).toBeLessThan(0.003);
});

test('worlds are saved under a name, opened again and deleted @phone', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByLabel('Name for this save').fill('Before the end'); await page.getByRole('button', { name: 'Save this' }).click();
  await expect(page.getByText('Before the end')).toBeVisible({ timeout: 20_000 });
  await page.getByRole('button', { name: 'Empty space' }).click();
  await expect(page.getByText('Nothing here yet. Pick something under Make.')).toBeVisible();
  await page.getByRole('button', { name: 'Menu' }).click(); await page.getByText('Before the end').click();
  await expect(page.locator('.who .name')).toHaveText('Tellara');
  await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('button', { name: 'Delete Before the end', exact: true }).click(); await page.getByRole('button', { name: 'Delete Before the end for good' }).click();
  await expect(page.getByText('Before the end')).toHaveCount(0);
});

test('two fingers zoom and never draw @phone', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone');
  await open(page);
  await use(page, 'Weapons', 'Asteroid');
  const before = await page.evaluate(() => window.mantle.stage.wantDist), cdp = await page.context().newCDPSession(page);
  const send = (type: string, pts: number[][]) => cdp.send('Input.dispatchTouchEvent', { type: type as 'touchStart', touchPoints: pts.map(([x, y], id) => ({ x, y, id })) });
  await send('touchStart', [[180, 400]]); await send('touchStart', [[180, 400], [220, 440]]);
  for (let i = 1; i < 8; i++) await send('touchMove', [[180 - i * 12, 400 - i * 12], [220 + i * 12, 440 + i * 12]]);
  await send('touchEnd', []);
  expect(await page.evaluate(() => window.mantle.stage.wantDist)).toBeLessThan(before * 0.75);
  expect(await page.evaluate(() => window.mantle.world.rocks.length)).toBe(0);
  for (const sel of ['.using', '.dock', 'header']) { const b = (await page.locator(sel).boundingBox())!; expect(b.x, sel).toBeGreaterThanOrEqual(0); expect(b.x + b.width, sel).toBeLessThanOrEqual(390.5); }
});

test('looking from far away is as quick as from close by @alone', async ({ page }) => {
  test.skip(!!process.env.CI, 'needs a graphics card');
  await open(page);
  const cost = (dist: number) => page.evaluate(async (d) => {
    const g = window.mantle, gl = g.stage.gl.getContext(), px = new Uint8Array(4), times: number[] = [];
    g.stage.wantDist = g.stage.dist = d;
    for (let i = 0; i < 24; i++) { const t = performance.now(); g.frame(1 / 60); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); times.push(performance.now() - t); await new Promise((r) => setTimeout(r)); }
    return times.sort((a, b) => a - b)[12];
  }, dist);
  expect(await cost(400)).toBeLessThan(Math.max(25, (await cost(8)) * 2));
});

test('breaking a world does not stop the picture @alone', async ({ page }) => {
  test.skip(!!process.env.CI, 'needs a graphics card');
  await open(page);
  const longest = await page.evaluate(() => new Promise<number>((done) => {
    const g = window.mantle, frame = g.frame.bind(g); let most = 0;
    g.frame = (r) => { const t = performance.now(); frame(r); most = Math.max(most, performance.now() - t); };
    g.world.hurt(g.world.get(g.stage.focus)!, 9, [1, 0, 0]);
    setTimeout(() => done(most), 1200);
  }));
  expect(longest).toBeLessThan(160);
});

test('a moon behind its planet has no name on the screen', async ({ page }) => {
  await open(page);
  const put = (side: number) => page.evaluate((k) => {
    const g = window.mantle, s = g.stage, moon = g.world.bodies.find((b) => b.name === 'Pip')!, home = g.world.get(s.focus)!; g.paused = true;
    s.wantDist = s.dist = 40; const d = s.camera.position.clone().normalize(), away = d.clone().cross(s.camera.up).normalize();
    const at = k ? away.multiplyScalar(6) : d.multiplyScalar(-6); moon.pos = [home.pos[0] + at.x, home.pos[1] + at.y, home.pos[2] + at.z];
  }, side);
  await put(1); await expect(page.locator('.names').getByText('Pip')).toBeVisible();
  await put(0); await expect(page.locator('.names').getByText('Pip')).toHaveCount(0);
});
