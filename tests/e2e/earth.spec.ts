import { expect, test, type Page } from '@playwright/test';
import type { Game } from '../../src/game/game';
import type { Saves } from '../../src/game/save';

declare global { interface Window { mantle: Game; saves: Saves } }

const trouble = new WeakMap<Page, string[]>();
async function open(page: Page): Promise<void> {
  const list: string[] = []; trouble.set(page, list);
  page.on('pageerror', (e) => list.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') list.push(m.text()); });
  await page.goto('./?fresh=sol');
  await page.waitForFunction(() => { const g = window.mantle, e = g?.world.bodies.find((b) => b.name === 'Earth'); return !!e && g.world.time > 0.4 && !!g.stage.surface(e.id)?.people; }, undefined, { timeout: 60_000 });
  await page.evaluate(() => { const s = window.mantle.stage; s.dist = s.wantDist; s.yaw = s.wantYaw; });
}
test.afterEach(({ page }) => { expect(trouble.get(page) ?? []).toEqual([]); });

/** People in all, or in one country, counted afresh. */
const people = (page: Page, country?: string) => page.evaluate(async (n) => {
  const g = window.mantle, e = g.world.bodies.find((b) => b.name === 'Earth')!, s = g.stage.surface(e.id)!, json = await (await fetch('maps/earth.json')).json();
  s.people = undefined;
  while (!s.people) await new Promise((r) => setTimeout(r, 60));
  return (s.people as Float64Array)[n ? json.countries.findIndex((c: unknown[]) => c[0] === n) + 1 : 0];
}, country);
const wait = (page: Page, seconds: number) => page.evaluate((s) => new Promise<void>((done) => { const until = window.mantle.world.time + s; const look = () => (window.mantle.world.time >= until ? done() : requestAnimationFrame(look)); look(); }), seconds);
/** Uses a tool at a longitude and latitude, or on a body as a whole. */
const strike = (page: Page, id: string, name = 'Earth', lon = 0, lat = 0, size?: number) => page.evaluate(([id, name, lon, lat, size]) => {
  const g = window.mantle, b = g.world.bodies.find((o) => o.name === name)!, a = (-Number(lon) * Math.PI) / 180, u = (Number(lat) * Math.PI) / 180, at: [number, number, number] = [Math.cos(a) * Math.cos(u), Math.sin(u), Math.sin(a) * Math.cos(u)];
  g.strike(String(id), { body: b, local: at, world: at }, size as number | undefined);
}, [id, name, lon, lat, size] as const);
const body = (page: Page, name: string) => page.evaluate((n) => { const b = window.mantle.world.bodies.find((o) => o.name === n); return b && { people: b.people, water: b.water, air: b.air, temp: b.temp, radius: b.radius, mass: b.mass, shield: b.shield, belts: b.belts.length, integrity: b.integrity, kind: b.kind, dye: b.dye }; }, name);

test('the count holds while nothing happens, also after leaving, saving and loading @phone', async ({ page }) => {
  await open(page);
  const start = await people(page);
  expect(start).toBeGreaterThan(8.1e9);
  await page.keyboard.press('4'); await wait(page, 60); await page.keyboard.press('2');
  expect(Math.abs((await people(page)) / start - 1)).toBeLessThan(0.01);
  await page.evaluate(() => { const g = window.mantle; g.select(g.world.bodies.find((b) => b.name === 'Mars')); });
  await page.evaluate(async () => { await window.saves.keep(); if (!(await window.saves.load('last'))) throw new Error('not loaded'); });
  await page.waitForTimeout(500);
  expect(Math.abs((await people(page)) / start - 1)).toBeLessThan(0.01);
});

test('a nuke empties the country it hits and no other, and going back brings the people back', async ({ page }) => {
  await open(page);
  const was = await people(page, 'Japan'), far = await people(page, 'Brazil'), time = await page.evaluate(() => window.mantle.world.time);
  await strike(page, 'nuke', 'Earth', 138, 36, 0.13); await wait(page, 2);
  expect(await people(page, 'Japan')).toBeLessThan(was * 0.5); expect(await people(page, 'Brazil')).toBe(far);
  await page.evaluate((t) => { const g = window.mantle; g.rewind(t); g.showPast(); g.resume(); }, time);
  await page.waitForTimeout(300);
  expect(await people(page, 'Japan')).toBeGreaterThan(was * 0.95);
});

test('more water drowns the low countries first', async ({ page }) => {
  await open(page);
  const high = await people(page, 'Switzerland');
  await page.evaluate(() => { window.mantle.world.bodies.find((b) => b.name === 'Earth')!.water = 0.6; }); await page.keyboard.press('3'); await wait(page, 25);
  expect(await people(page, 'Netherlands')).toBeLessThan(2e6); expect(await people(page, 'Switzerland')).toBeGreaterThan(high * 0.9);
});

test('countries can be found, visited and closed @phone', async ({ page }, info) => {
  await open(page);
  await page.getByRole('button', { name: 'Countries of the Earth' }).click();
  await expect(page.getByRole('button', { name: /^India / })).toContainText('billion');
  await page.getByLabel('Find a country').fill('islamabad'); await page.getByRole('button', { name: /^Pakistan/ }).click();
  if (info.project.name !== 'phone') await page.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(page.locator('.land')).toContainText('251 million'); await expect(page.locator('.land')).toContainText('Islamabad');
  // The camera ends up above it.
  await page.waitForTimeout(2500);
  expect(await page.evaluate(() => { const g = window.mantle, h = g.stage.pick(g.world, innerWidth / 2, innerHeight / 2 - 17); return h && g.nation(h.body, h.local)?.name; })).toBe('Pakistan');
  await page.getByRole('button', { name: 'Close Pakistan' }).click(); await expect(page.locator('.land')).toHaveCount(0);
  await page.getByRole('button', { name: 'Countries of the Earth' }).click(); await page.getByLabel('Find a country').fill('atlantis'); await expect(page.getByText('No country by that name.')).toBeVisible();
});

test('tapping the globe picks a country, tapping the sea lets go', async ({ page }) => {
  await open(page);
  await page.evaluate(() => { const g = window.mantle; g.visit(7); g.leave(); });
  const at = (lon: number, lat: number) => page.evaluate(([lon, lat]) => { const g = window.mantle, s = g.stage, a = (-lon * Math.PI) / 180, u = (lat * Math.PI) / 180; s.above = [Math.cos(a) * Math.cos(u), Math.sin(u), Math.sin(a) * Math.cos(u)]; s.wantDist = 5; g.paused = true; }, [lon, lat]);
  await at(-52, -10); await page.waitForTimeout(1800); await page.mouse.click(640, 343); await expect(page.locator('.land')).toContainText('Brazil');
  await at(-30, 30); await page.waitForTimeout(1800); await page.mouse.click(640, 343); await expect(page.locator('.land')).toHaveCount(0);
});

test('every world can be reached from the list @phone', async ({ page }) => {
  await open(page);
  for (const name of ['Saturn', 'Titan', "Halley's Comet", 'Sun']) {
    await page.getByRole('button', { name: 'Go to a world' }).click(); await page.locator('.sheet').getByText(name, { exact: true }).click();
    await expect(page.locator('.who .name')).toHaveText(name);
    if (await page.locator('.sheet').count()) await page.getByRole('button', { name: 'Close', exact: true }).click();
    await page.waitForTimeout(2600);
    // It stands in the middle and fills a good part of the picture.
    const seen = await page.evaluate(() => { const g = window.mantle, b = g.world.get(g.stage.focus)!, p = g.stage.project(b.pos)!; return { off: Math.abs(p.x - innerWidth / 2), size: p.scale * b.radius }; });
    expect(seen.off, name).toBeLessThan(60); expect(seen.size, name).toBeGreaterThan(50);
  }
});

test('war, storm and wave take their toll', async ({ page }) => {
  await open(page);
  const cuba = await people(page, 'Haiti'), russia = await people(page, 'Russia'), portugal = await people(page, 'Portugal');
  await strike(page, 'storm', 'Earth', -69, 17); await strike(page, 'tsunami', 'Earth', -14, 38, 0.8);
  await strike(page, 'war', 'Earth', 100, 62); await expect(page.getByText('Now tap its target')).toBeVisible(); await strike(page, 'war', 'Earth', 104, 35);
  await wait(page, 14);
  expect(await people(page, 'Haiti'), 'storm').toBeLessThan(cuba * 0.98); expect(await people(page, 'Portugal'), 'wave').toBeLessThan(portugal); expect(await people(page, 'Russia'), 'war').toBeLessThan(russia * 0.97);
});

test('invaders burn cities until they are shot', async ({ page }) => {
  await open(page);
  const start = await people(page);
  await strike(page, 'invaders', 'Earth', 20, 45); await wait(page, 9);
  expect(await people(page)).toBeLessThan(start);
  await page.evaluate(() => { window.mantle.stage.wantDist = 9; });
  // Tap whichever is in sight until none is left.
  await expect(async () => {
    const p = await page.evaluate(() => { const g = window.mantle, f = g.fleets[0], b = g.world.bodies.find((o) => o.name === 'Earth')!; if (!f || f.beaten) return 'done'; for (const s of f.seen(g.world, g.world.time)) { const q = g.stage.project(s.at); if (q && g.stage.inSight(s.at, b) && q.x > 60 && q.x < 1100 && q.y > 110 && q.y < 560) return { x: q.x, y: q.y }; } g.stage.wantYaw += 1; return null; });
    if (p && p !== 'done') await page.mouse.click(p.x, p.y);
    expect(p).toBe('done');
  }).toPass({ timeout: 30_000, intervals: [60] });
  expect(await page.evaluate(() => window.mantle.tasks.got.has('invaders'))).toBe(true);
});

test('shield, mirrors, belt, life, collapse and halving do what they say', async ({ page }) => {
  await open(page);
  await strike(page, 'shield', 'Moon'); expect((await body(page, 'Moon'))!.shield).toBe(1);
  const before = (await body(page, 'Moon'))!.integrity; await strike(page, 'asteroid', 'Moon', 0, 0, 0.2); await wait(page, 2.5);
  expect((await body(page, 'Moon'))!.integrity).toBe(before); expect((await body(page, 'Moon'))!.shield).toBeLessThan(1);
  const belts = (await body(page, 'Sun'))!.belts; await strike(page, 'swarm', 'Sun'); await strike(page, 'belt', 'Mars', 0, 0, 3);
  expect((await body(page, 'Sun'))!.belts).toBe(belts + 1); expect((await body(page, 'Mars'))!.belts).toBe(1);
  await strike(page, 'life', 'Mars'); await page.keyboard.press('3'); await wait(page, 24); await page.keyboard.press('2');
  const mars = (await body(page, 'Mars'))!; expect(mars.temp).toBeGreaterThan(5); expect(mars.water).toBeGreaterThan(0.4); expect(await page.evaluate(() => window.mantle.tasks.got.has('mars'))).toBe(true);
  await strike(page, 'implode', 'Venus'); await wait(page, 4); expect(await body(page, 'Venus')).toBeUndefined(); expect((await body(page, 'Venus (collapsed)'))!.kind).toBe('hole');
  await strike(page, 'halve', 'Mercury'); await wait(page, 1); expect(await body(page, 'Mercury')).toBeUndefined();
});

test('growing, shrinking and the look panel change a world, and it is still so after loading', async ({ page }) => {
  await open(page);
  await page.getByRole('tab', { name: 'Paint', exact: true }).click(); await page.getByRole('button', { name: 'Grow', exact: true }).click();
  await page.mouse.move(640, 343); await page.mouse.down(); await page.waitForTimeout(500); await page.mouse.up(); await page.keyboard.press('Escape');
  const big = (await body(page, 'Earth'))!; expect(big.radius).toBeGreaterThan(2.2); expect(big.mass).toBeGreaterThan(4);
  await page.locator('.who').click(); await page.getByRole('tab', { name: 'Look' }).click();
  await page.locator('.colours input').first().evaluate((e: HTMLInputElement) => { e.value = '#c04080'; e.dispatchEvent(new Event('input', { bubbles: true })); });
  await page.locator('.field input').fill('Pinkworld'); await page.locator('.field input').press('Enter');
  await expect(page.locator('.who .name')).toHaveText('Pinkworld');
  await page.evaluate(async () => { await window.saves.keep(); await window.saves.load('last'); });
  const back = (await body(page, 'Pinkworld'))!; expect(back.radius).toBeCloseTo(big.radius, 1); expect(back.dye![0]).toBeGreaterThan(back.dye![1]);
  // The panel stays open through a load.
  await page.getByRole('button', { name: 'Usual colours' }).click(); expect((await body(page, 'Pinkworld'))!.dye).toBeUndefined();
  await page.getByRole('button', { name: 'Remove', exact: true }).click(); expect(await body(page, 'Pinkworld')).toBeUndefined();
});

test('every "what if" runs without trouble @phone', async ({ page }) => {
  await open(page);
  const names = ['The end of the dinosaurs', 'Yellowstone erupts', 'All the ice melts', 'Everyone presses the button', 'They are here', 'The Moon comes down', 'Jupiter next door', 'A star passes by', 'The Sun grows old', 'The Sun is gone'];
  await page.evaluate(() => { window.mantle.speed = 4; });
  for (const n of names) {
    const sheet = page.locator('.sheet');
    if (!(await page.getByRole('button', { name: 'Countries of the Earth' }).count())) break;
    await page.getByRole('button', { name: 'Countries of the Earth' }).click(); await sheet.getByRole('tab', { name: 'What if' }).click(); await sheet.getByText(n).click();
    if (await sheet.count()) await page.getByRole('button', { name: 'Close', exact: true }).click();
    await page.waitForTimeout(700);
  }
  expect(await page.evaluate(() => window.mantle.world.bodies.some((b) => b.kind === 'star' && b.name === 'Sun'))).toBe(false);
  expect(await page.evaluate(() => window.mantle.world.bodies.every((b) => [...b.pos, ...b.vel, b.radius, b.mass].every(Number.isFinite)))).toBe(true);
});

test('another Earth can be placed, and both are counted', async ({ page }) => {
  await open(page);
  await page.evaluate(() => { const g = window.mantle; g.pickTool('planet'); g.sorts.planet = 'real-earth'; g.stage.wantDist = g.stage.dist = 60; g.stage.wantPitch = g.stage.pitch = 1; });
  await page.waitForTimeout(300); await page.mouse.click(980, 200); await page.waitForTimeout(400);
  await expect.poll(() => page.evaluate(() => window.mantle.world.bodies.filter((b) => b.real === 'earth' && b.people > 0.5).length), { timeout: 15_000 }).toBe(2);
});

test('without the maps the game still starts', async ({ page }) => {
  await page.route('**/maps/**', (r) => r.abort());
  await page.goto('./?fresh=sol');
  await page.waitForFunction(() => window.mantle?.world.time > 0.5, undefined, { timeout: 40_000 });
  await expect(page.locator('.who .name')).toHaveText('Earth');
  trouble.set(page, []);
});

test('sounds and music arrive, play after the first touch, and the volume is kept @phone', async ({ page }) => {
  await open(page);
  const look = () => page.evaluate(() => { const s = (window as unknown as { sound: { files: Map<string, AudioBuffer>; band?: { song: HTMLAudioElement } } }).sound; return { files: s.files.size, quiet: [...s.files].filter(([, b]) => Math.max(...b.getChannelData(0).filter((_, i) => i % 7 === 0)) < 0.05).map(([n]) => n), at: s.band?.song.currentTime ?? 0, stopped: s.band?.song.paused }; });
  expect((await look()).files).toBe(0);
  await page.mouse.click(20, 300);
  await expect.poll(async () => (await look()).files, { timeout: 20_000 }).toBe(38);
  await expect.poll(async () => (await look()).at, { timeout: 20_000 }).toBeGreaterThan(0.5);
  expect((await look()).quiet).toEqual([]);
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByLabel('Music').evaluate((e: HTMLInputElement) => { e.value = '0'; e.dispatchEvent(new Event('input', { bubbles: true })); });
  expect((await look()).stopped).toBe(true);
  await page.goto('./?fresh=sol'); await page.waitForFunction(() => window.mantle?.world.time > 0.4);
  expect(await page.evaluate(() => (window as unknown as { sound: { music: number } }).sound.music)).toBe(0);
});

test('the laws of nature, the speed of time and the view can be changed @phone', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: /^Speed/ }).click(); await page.getByRole('button', { name: '64×', exact: true }).click();
  expect(await page.evaluate(() => window.mantle.speed)).toBe(64);
  const t0 = await page.evaluate(() => window.mantle.world.time); await page.waitForTimeout(1000);
  expect(await page.evaluate(() => window.mantle.world.time) - t0).toBeGreaterThan(25);
  await page.keyboard.press('0'); expect(await page.evaluate(() => window.mantle.speed)).toBe(0.05);
  await page.keyboard.press('.'); expect(await page.evaluate(() => window.mantle.speed)).toBe(0.15);
  await page.keyboard.press('2');
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.locator('.sheet input[type=range]').first().evaluate((e: HTMLInputElement) => { e.value = '1'; e.dispatchEvent(new Event('input', { bubbles: true })); });
  expect(await page.evaluate(() => window.mantle.world.rules.gravity)).toBe(2);
  await page.getByRole('button', { name: 'Round every orbit' }).click();
  await page.getByText('Worlds can collide').click(); expect(await page.evaluate(() => window.mantle.world.rules.collide)).toBe(false);
  await page.getByText('Paths of the orbits').click(); expect(await page.evaluate(() => window.mantle.stage.layers.orbits)).toBe(false);
  // The laws go with the world into a save.
  await page.evaluate(async () => { await window.saves.keep(); window.mantle.world.rules.gravity = 1; await window.saves.load('last'); });
  expect(await page.evaluate(() => [window.mantle.world.rules.gravity, window.mantle.world.rules.collide])).toEqual([2, false]);
  await page.getByRole('button', { name: 'Usual laws' }).click(); expect(await page.evaluate(() => window.mantle.world.rules.gravity)).toBe(1);
});
