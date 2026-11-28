// Offline pass-the-device mode on a phone-sized screen, with the network cut after load.
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
const { chromium } = createRequire(import.meta.url)('playwright');
const BASE = process.env.BASE ?? 'http://localhost:8787';
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 });
const page = await ctx.newPage();
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
const log = (...a) => console.log('•', ...a);
await page.goto(`${BASE}/`);
await page.waitForTimeout(1500);
await page.screenshot({ path: 'tests/out/off-home-mobile.png' });
await page.click('#play-offline');
await page.waitForSelector('#offline-start');
await ctx.setOffline(true); // from here on: no network at all
log('network disabled');
await page.click('#add-player');
const names = ['Ana', 'Bo', 'Cat', 'Dev'];
for (let i = 0; i < 4; i++) await page.fill(`[aria-label="Player ${i + 1} name"]`, names[i]);
await page.waitForTimeout(1500);
await page.screenshot({ path: 'tests/out/off-setup.png' });
await page.click('#offline-start');

const hold = async () => {
  const card = page.locator('[data-testid=role-card]');
  const box = await card.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(200);
  const text = await card.innerText();
  const word = (await page.locator('[data-testid=secret-word]').count()) ? await page.textContent('[data-testid=secret-word]') : null;
  await page.mouse.up();
  return { text, word };
};

const roles = {};
for (let i = 0; i < 4; i++) {
  await page.waitForSelector('[data-testid=cover-pass]');
  const who = (await page.textContent('.cover .who')).trim();
  // the pass screen shows nothing secret
  assert.ok(!/IMPOSTER|secret word ·/.test(await page.innerText('.cover')));
  if (i === 0) await page.screenshot({ path: 'tests/out/off-pass.png' });
  await page.click('#im-here');
  assert.equal(await page.isDisabled('#hide-pass'), true, 'must peek before passing on');
  assert.match(await page.innerText('[data-testid=role-card]'), /HOLD TO REVEAL/);
  const r = await hold();
  roles[who] = /IMPOSTER/.test(r.text) ? 'IMPOSTER' : r.word;
  assert.match(await page.innerText('[data-testid=role-card]'), /HOLD TO REVEAL/, 'secret hides on release');
  if (i === 0) await page.screenshot({ path: 'tests/out/off-reveal.png' });
  await page.click('#hide-pass');
}
log('roles dealt:', JSON.stringify(roles));
const imp = Object.keys(roles).filter((n) => roles[n] === 'IMPOSTER');
assert.equal(imp.length, 1);
assert.equal(new Set(Object.values(roles)).size, 2);

for (let i = 0; i < 4; i++) { await page.waitForSelector('#next-clue'); if (i === 1) { await page.waitForTimeout(1200); await page.screenshot({ path: 'tests/out/off-clues.png' }); } await page.click('#next-clue'); }
await page.waitForSelector('#vote-now');
log('clue order complete -> discussion with timer:', (await page.textContent('[role=timer]')).trim(), 's');
await page.click('#vote-now');
for (let i = 0; i < 4; i++) {
  const who = (await page.textContent('.cover .who')).trim();
  await page.click('#im-here');
  assert.equal(await page.locator(`[data-vote="${who}"]`).count(), 0, 'no self vote');
  assert.equal(await page.isDisabled('#lock-vote'), true);
  // two crew vote correctly, one crew votes wrong, imposter votes for a crewmate -> caught 2:1:1
  const crew = Object.keys(roles).filter((n) => n !== imp[0]);
  const target = who === imp[0] ? crew[0] : who === crew[2] ? crew[1] : imp[0];
  await page.click(`[data-vote="${target}"]`);
  if (i === 0) await page.screenshot({ path: 'tests/out/off-vote.png' });
  await page.click('#lock-vote');
}
await page.waitForSelector('[data-testid=result-title]');
assert.equal(await page.textContent('[data-testid=result-title]'), 'The crew wins!');
assert.equal(await page.textContent('[data-testid=imposter-name]'), imp[0]);
const crew = Object.keys(roles).filter((n) => n !== imp[0]);
const score = (n) => page.textContent(`[data-score="${n}"]`);
assert.equal(await score(imp[0]), '0');
assert.equal(await score(crew[0]), '1');
assert.equal(await score(crew[1]), '1');
assert.equal(await score(crew[2]), '0');
log('results + scoring correct:', await page.textContent('[data-testid=result-title]'), '| word', await page.textContent('[data-testid=result-word]'));
await page.waitForTimeout(4200);
await page.screenshot({ path: 'tests/out/off-results.png' });
await page.click('#offline-next');
await page.waitForSelector('[data-testid=cover-pass]');
log('next round starts');
await browser.close();
console.log('\nOFFLINE E2E PASSED');
