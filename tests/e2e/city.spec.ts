import { expect, test, type Page } from '@playwright/test';
import type { Game } from '../../src/game/game';
import type { Saves } from '../../src/game/save';

declare global { interface Window { mantle: Game; saves: Saves } }

const trouble = new WeakMap<Page, string[]>();
/** Without `live` the map services are cut off, and the city is made up. */
async function open(page: Page, live = false): Promise<void> {
  const list: string[] = []; trouble.set(page, list);
  page.on('pageerror', (e) => list.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|net::ERR/.test(m.text())) list.push(m.text()); });
  if (!live) await page.route(/eox\.at|openfreemap|amazonaws/, (r) => r.abort());
  await page.goto('./?fresh=sol');
  await page.waitForFunction(() => { const g = window.mantle, e = g?.world.bodies.find((b) => b.name === 'Earth'); return !!e && !!g.stage.surface(e.id)?.people; }, undefined, { timeout: 60_000 });
}
test.afterEach(({ page }) => { expect(trouble.get(page) ?? []).toEqual([]); });

/** The way a player gets into a city: by the list. */
async function visit(page: Page, name: string): Promise<void> {
  await page.getByRole('button', { name: 'Countries of the Earth' }).click(); await page.getByRole('tab', { name: 'Cities' }).click();
  await page.getByLabel('Find a city').fill(name); await page.locator('.sheet li button').first().click();
  if (await page.locator('.sheet').count()) await page.getByRole('button', { name: 'Close', exact: true }).click();
  await page.getByRole('button', { name: `Go down into ${name}` }).click();
  await page.waitForFunction(() => !!window.mantle.town?.scene, undefined, { timeout: 40_000 });
  await page.waitForTimeout(1200);
}
const town = (page: Page) => page.evaluate(() => { const t = window.mantle.town!; return { dead: t.dead, alive: t.crowd.alive, houses: t.land!.count, deeds: t.deeds.map((d) => d.id), flood: t.flood }; });
const tap = async (page: Page) => { const v = page.viewportSize()!; await page.mouse.click(v.width / 2, v.height * 0.45); };
const clock = (page: Page, s: number) => page.evaluate((s) => new Promise<void>((done) => { const t = window.mantle.town!, until = t.clock + s; const look = () => (t.clock >= until ? done() : requestAnimationFrame(look)); look(); }), s);

test('a city can be visited, bombed, left and found again as it was @phone', async ({ page }) => {
  await open(page); await visit(page, 'Lahore');
  expect((await town(page)).houses).toBeGreaterThan(4000);
  await page.getByRole('button', { name: /^Little Boy/ }).click(); await tap(page); await clock(page, 3);
  const hit = await town(page); expect(hit.dead).toBeGreaterThan(20_000); expect(hit.deeds).toEqual(['littleboy']);
  await expect(page.locator('.card .lost')).toContainText('dead');
  for (const sel of ['.about', '.dock', '.card', '.bar']) { const b = (await page.locator(sel).boundingBox())!, v = page.viewportSize()!; expect(b.x, sel).toBeGreaterThanOrEqual(0); expect(b.x + b.width, sel).toBeLessThanOrEqual(v.width + 0.5); }
  const before = await page.evaluate(() => window.mantle.stage.surface(window.mantle.home!.id)!.people![5]);
  await page.getByRole('button', { name: 'Back to the globe' }).click();
  await expect(page.locator('.land')).toContainText('of 6.6 million');
  // Pakistan is missing exactly those people.
  await expect.poll(() => page.evaluate(() => window.mantle.stage.surface(window.mantle.home!.id)!.people![5]), { timeout: 10_000 }).toBeLessThan(before - hit.dead * 0.99);
  await page.getByRole('button', { name: 'Go down into Lahore' }).click(); await page.waitForFunction(() => !!window.mantle.town?.scene, undefined, { timeout: 40_000 });
  const again = await town(page); expect(again.deeds).toEqual(['littleboy']); expect(Math.abs(again.dead / hit.dead - 1)).toBeLessThan(0.02);
  await page.getByRole('button', { name: 'Rebuild the city' }).click(); expect((await town(page)).dead).toBeLessThan(1);
  await page.keyboard.press('Escape'); await expect(page.locator('.land')).toContainText('6.6 million people');
});

test('every bomb and disaster works in a city', async ({ page }) => {
  await open(page); await visit(page, 'Karachi');
  let dead = 0;
  for (const [tab, name, id] of [['Bombs', /^Davy Crockett/, 'crockett'], ['Disasters', /^Tornado/, 'twister'], ['Disasters', /^Earthquake/, 'quake'], ['Bombs', /^Fat Man/, 'fatman'], ['Disasters', /^Mothership/, 'ray'], ['Bombs', /^Tsar Bomba/, 'tsar']] as [string, RegExp, string][]) {
    await page.getByRole('tab', { name: tab }).click(); await page.getByRole('button', { name }).click();
    await page.evaluate((k) => { const s = window.mantle.town!.scene!; s.want.set(0, 0, 0); s.wantDist = s.dist = k; }, 7); await page.waitForTimeout(500); await tap(page);
    await clock(page, id === 'ray' ? 6 : 3); const t = await town(page); expect(t.deeds.at(-1), id).toBe(id); expect(t.dead, id).toBeGreaterThan(dead); dead = t.dead;
  }
  await page.getByRole('tab', { name: 'Disasters' }).click(); await page.getByRole('button', { name: /^Flood/ }).click(); await page.evaluate(() => { const s = window.mantle.town!.scene!; s.wantDist = s.dist = 7; }); await page.waitForTimeout(300); await tap(page);
  expect((await town(page)).flood).toBe(12);
  for (const hour of ['Evening', 'Night', 'Morning', 'Afternoon']) { await page.getByRole('button', { name: /Time of day/ }).click(); await expect(page.getByRole('button', { name: `Time of day: ${hour}` })).toBeVisible(); }
  expect(await page.evaluate(() => ['city', 'tsar'].every((t) => window.mantle.tasks.got.has(t)))).toBe(true);
});

test('the first of everything in a city does not stop the picture', async ({ page }) => {
  await open(page); await visit(page, 'Lahore');
  const count = () => page.evaluate(() => window.mantle.stage.gl.info.programs!.length), ready = await count();
  // A shader that is built when a bomb goes off freezes the picture at the worst moment.
  await page.evaluate(() => { const t = window.mantle.town!; for (const [i, id] of ['fatman', 'ray', 'twister', 'flood'].entries()) t.use(id, i - 1, 0); });
  await clock(page, 7); expect((await town(page)).deeds).toHaveLength(3);
  expect(await count()).toBe(ready);
});

test('what happened to a city survives saving, and going back in time undoes it', async ({ page }) => {
  await open(page);
  await visit(page, 'Paris'); await tap(page); await clock(page, 3); const { dead } = await town(page); await page.keyboard.press('Escape');
  await page.evaluate(async () => { const early = window.saves.keep(); window.mantle.infect('Test', 5); await window.saves.keep(); await early; if (!(await window.saves.load('last'))) throw new Error('not loaded'); });
  const kept = await page.evaluate(() => { const b = window.mantle.home!; return { dead: b.strikes[0]?.dead, name: b.outbreak?.name }; }); expect(kept.dead).toBeCloseTo(dead, 0); expect(kept.name).toBe('Test');
  await page.reload(); await page.waitForFunction(() => !!window.mantle?.home, undefined, { timeout: 60_000 });
  await page.waitForTimeout(1500); await page.evaluate(() => { const g = window.mantle; g.home!.strikes = []; });
  const t = await page.evaluate(() => window.mantle.world.time); await visit(page, 'Paris'); await tap(page); await clock(page, 3); await page.keyboard.press('Escape');
  await page.waitForTimeout(700); expect(await page.evaluate(() => window.mantle.home!.strikes.length)).toBe(1);
  await page.evaluate((t) => { const g = window.mantle; g.rewind(t); g.showPast(); g.resume(); }, t); expect(await page.evaluate(() => window.mantle.home!.strikes.length)).toBe(0);
});

test('the news reports what happened and leads there @phone', async ({ page }, info) => {
  await open(page); await visit(page, 'Paris'); await tap(page); await clock(page, 3); await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'News', exact: true }).click();
  const s = page.locator('.sheet li button').filter({ hasText: 'Paris' }).first(); await expect(s).toBeVisible(); await expect(s).toContainText('2027');
  await page.evaluate(() => { const g = window.mantle; g.leave(); }); await s.click(); if (info.project.name !== 'phone') await page.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(page.locator('.land')).toContainText('Paris');
});

test('an outbreak spreads, can be evolved and is counted @phone', async ({ page }) => {
  await open(page); const start = await page.evaluate(() => window.mantle.stage.surface(window.mantle.home!.id)!.people![0]);
  await page.getByRole('button', { name: 'Countries of the Earth' }).click(); await page.getByRole('tab', { name: 'Outbreak' }).click();
  await page.getByPlaceholder('Grey fever').fill('Red cough'); await page.getByLabel('Starts in').selectOption({ label: 'India' }); await page.getByRole('button', { name: 'Let it loose' }).click();
  await page.getByRole('button', { name: /^Coughing/ }).click(); await expect(page.getByRole('button', { name: /^Coughing/ })).toContainText('Has it');
  await expect(page.getByRole('button', { name: /^Organ failure/ })).toBeDisabled();
  await page.evaluate(() => { const g = window.mantle, b = g.home!; b.outbreak = { ...b.outbreak!, points: 200 }; for (const t of ['planes', 'water', 'fever', 'lungs', 'failure']) g.evolve(t); g.setSpeed(3); });
  await expect.poll(() => page.evaluate(() => window.mantle.stage.surface(window.mantle.home!.id)!.people![0]), { timeout: 45_000 }).toBeLessThan(start - 5e6);
  expect(await page.evaluate(() => window.mantle.news.stories.some((s) => s.text.includes('Red cough')))).toBe(true);
  await page.getByRole('button', { name: 'End it' }).click(); await expect(page.getByRole('button', { name: 'Let it loose' })).toBeVisible();
});

test('a real city comes with its real houses and names', async ({ page }) => {
  test.skip(!!process.env.CI, 'needs the map services');
  await open(page, true); await visit(page, 'Paris');
  const l = await page.evaluate(() => { const l = window.mantle.town!.land!; return { real: l.real, houses: l.count, spots: l.spots.length, tiles: l.levels.map((v) => v.at.w) }; });
  expect(l.real).toBe(true); expect(l.houses).toBeGreaterThan(20_000); expect(l.spots).toBeGreaterThan(10); expect(Math.min(...l.tiles)).toBeGreaterThan(12);
});

test('the busiest picture of a real city is quick @alone', async ({ page }) => {
  test.skip(!!process.env.CI, 'needs a graphics card and the map services');
  await open(page, true); await visit(page, 'Paris');
  await page.getByRole('button', { name: /^Fat Man/ }).click(); await tap(page); await clock(page, 5);
  // The game stops drawing by itself and keeps its full sharpness, so each run times the same work.
  const { ms, size } = await page.evaluate(async () => {
    const g = window.mantle, gl = g.stage.gl.getContext(), px = new Uint8Array(4), t: number[] = [];
    window.requestAnimationFrame = () => 0; await new Promise((r) => setTimeout(r, 100));
    g.stage['scale'] = 1; g.stage['calm'] = 0; g.stage.resize();
    for (let i = 0; i < 40; i++) { const a = performance.now(); g.frame(0); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); t.push(performance.now() - a); await new Promise((r) => setTimeout(r)); }
    return { ms: t.slice(10).sort((a, b) => a - b)[15], size: [g.stage.canvas.width, g.stage.canvas.height] };
  });
  console.log(`city picture ${ms.toFixed(1)} ms at ${size.join(' x ')}`); expect(ms).toBeLessThan(40);
});
