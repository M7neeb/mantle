// Takes pictures on the real graphics card: node tools/look.mjs <script.mjs> <folder> [phone]
import { chromium } from '@playwright/test';
import { pathToFileURL } from 'node:url';
const [, , script, out, phone] = process.argv;
const { default: run } = await import(pathToFileURL(script).href);
const browser = await chromium.launch({ channel: 'msedge', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage(phone ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true } : { viewport: { width: 1600, height: 900 } });
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log(m.type(), m.text().slice(0, 1800)); });
page.on('pageerror', (e) => console.log('PAGE', e.stack?.slice(0, 900)));
await page.goto(process.env.URL ?? 'http://localhost:5199/?fresh');
await page.waitForFunction(() => window.mantle);
await run(page, (name) => page.screenshot({ path: `${out}/${name}.png` }));
await browser.close();
