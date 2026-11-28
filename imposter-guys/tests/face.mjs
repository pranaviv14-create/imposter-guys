// Live-face check with a fake camera fed from a video file of a real face.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const cam = process.argv[2];
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', `--use-file-for-fake-video-capture=${cam}`] });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
page.on('console', (m) => { if (m.type() === 'error' || /face|Face/.test(m.text())) console.log('[console]', m.type(), m.text().slice(0, 300)); });
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
await page.goto('http://localhost:8787/characters');
await page.waitForTimeout(1500);
await page.getByRole('tab', { name: 'Face' }).click();
await page.getByRole('switch', { name: 'Live face camera' }).click();
await page.waitForFunction(() => /Live!/.test(document.querySelector('[data-testid=cam-status]')?.textContent ?? ''), null, { timeout: 60000 }).catch(() => console.log('TIMEOUT waiting for tracking'));
console.log('status:', await page.textContent('[data-testid=cam-status]'));
await page.waitForTimeout(4000);
await page.screenshot({ path: 'tests/out/face1.png' });
// dump the packed face canvas itself
const data = await page.evaluate(() => { const st = window.__stage; return st.localTex.image.toDataURL('image/png'); });
(await import('node:fs')).writeFileSync('tests/out/packed.png', Buffer.from(data.split(',')[1], 'base64'));
await page.waitForTimeout(1500);
await page.screenshot({ path: 'tests/out/face2.png' });
await page.getByRole('switch', { name: 'Live face camera' }).click();
await page.waitForTimeout(800);
console.log('after off:', await page.textContent('[data-testid=cam-status]'));
await browser.close();
