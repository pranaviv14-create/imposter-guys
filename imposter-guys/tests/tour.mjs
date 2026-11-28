// screenshots a list of routes: node tests/tour.mjs w h name:path ...
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const [w, h, ...items] = process.argv.slice(2);
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const ctx = await browser.newContext({ viewport: { width: +w, height: +h }, deviceScaleFactor: 1, hasTouch: +w < 600, isMobile: +w < 600 });
const page = await ctx.newPage();
page.on('console', (m) => { if (m.type() === 'error') console.log('[console]', m.text().slice(0, 300)); });
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
for (const it of items) {
  const [name, path] = it.split(':');
  await page.goto(`http://localhost:8787${path}`);
  await page.waitForTimeout(4500);
  await page.screenshot({ path: `tests/out/${name}.png` });
}
await browser.close();
