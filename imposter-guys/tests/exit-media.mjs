// Browser test: camera and microphone are switched off on every way out of a room.
//   1. leaving while the camera/mic permission prompt is still open (late tracks are stopped)
//   2. being removed by the host
//   3. navigating away with the browser's back button
// Needs a running server: npm run build && npm start   (or BASE=http://host:port)
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const BASE = process.env.BASE ?? 'http://localhost:8787';
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const log = (...a) => console.log('•', ...a);

/** Replaces getUserMedia with a fake that answers after `delayMs` and remembers every stream it hands out. */
const fakeMedia = (delayMs) => {
  window.__streams = [];
  navigator.mediaDevices.getUserMedia = (c) => new Promise((ok) => setTimeout(() => {
    let s;
    if (c && c.video) {
      const cv = document.createElement('canvas'); cv.width = 64; cv.height = 48;
      const g = cv.getContext('2d'); setInterval(() => { g.fillStyle = `hsl(${Date.now() % 360},50%,50%)`; g.fillRect(0, 0, 64, 48); }, 50);
      s = cv.captureStream(10);
    } else {
      const ac = new AudioContext(); const o = ac.createOscillator(); const d = ac.createMediaStreamDestination(); o.connect(d); o.start();
      s = d.stream;
    }
    window.__streams.push(s);
    ok(s);
  }, delayMs));
};
const liveTracks = (p) => p.evaluate(() => (window.__streams ?? []).flatMap((s) => s.getTracks()).filter((t) => t.readyState === 'live').length);
const handedOut = (p) => p.evaluate(() => (window.__streams ?? []).length);

async function player(name, { code, delay = 0 } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1000, height: 720 } });
  await ctx.addInitScript(() => localStorage.setItem('ig.settings', JSON.stringify({ quality: 'low', music: false, micAuto: false })));
  await ctx.addInitScript(fakeMedia, delay);
  const p = await ctx.newPage();
  p.setDefaultTimeout(120_000);
  p.on('pageerror', (e) => console.log(`[${name}]`, e.message));
  await p.goto(`${BASE}/play/online${code ? `?join=${code}` : ''}`);
  await p.fill('#name', name);
  await p.click('#go');
  if (!code) await p.click('#vis-private');
  await p.waitForSelector('[data-testid=room-code]');
  return p;
}

// 1. leave while the permission prompts are still pending
const slow = await player('Slow', { delay: 2500 });
await slow.click('[aria-label="Turn camera on"]');
await slow.click('[aria-label*="microphone" i]');
await slow.waitForTimeout(200);
assert.equal(await handedOut(slow), 0, 'prompts are still pending');
await slow.click('#leave');
await slow.waitForTimeout(3500); // the "user" answers the prompts after having left
assert.equal(await handedOut(slow), 2, 'both prompts resolved after leaving');
assert.equal(await liveTracks(slow), 0, 'late camera/mic tracks must be stopped');
log('left while camera + mic prompts were pending: both late streams were stopped at once');

// 2. removed by the host
const host = await player('Host');
const code = await host.textContent('[data-testid=room-code]');
const guest = await player('Guest', { code });
await guest.click('[aria-label="Turn camera on"]');
await guest.click('[aria-label*="microphone" i]');
await guest.waitForFunction(() => (window.__streams ?? []).length === 2);
assert.equal(await liveTracks(guest), 2);
await host.waitForFunction(() => [...window.__stage.actors.values()].some((a) => /Guest/.test(a.spec.name ?? '')));
await host.evaluate(() => { const [id] = [...window.__stage.actors.entries()].find(([, a]) => /Guest/.test(a.spec.name ?? '')); window.__stage.spec.onTap(id); });
await host.click('#remove-player');
await host.click('#confirm-remove');
await guest.waitForFunction(() => (window.__streams ?? []).flatMap((s) => s.getTracks()).every((t) => t.readyState === 'ended'), null, { timeout: 30_000 })
  .catch(async (e) => {
    console.log('guest tracks:', await guest.evaluate(() => (window.__streams ?? []).flatMap((s) => s.getTracks()).map((t) => `${t.kind}:${t.readyState}`)), 'url:', guest.url());
    console.log('guest sees:', (await guest.evaluate(() => document.body.innerText)).slice(0, 200).replace(/\n/g, ' | '));
    throw e;
  });
log('removed by the host: camera and mic stopped');

// 3. navigating away with the back button
const nav = await player('Nav', { code });
await nav.click('[aria-label="Turn camera on"]');
await nav.waitForFunction(() => (window.__streams ?? []).length === 1);
await nav.goBack();
await nav.waitForFunction(() => (window.__streams ?? []).flatMap((s) => s.getTracks()).every((t) => t.readyState === 'ended'), null, { timeout: 15_000 });
await host.waitForFunction(() => ![...window.__stage.actors.values()].some((a) => /Nav/.test(a.spec.name ?? '')), null, { timeout: 15_000 });
log('navigated away: camera stopped and the seat was released');

await browser.close();
console.log('EXIT MEDIA PASSED');
