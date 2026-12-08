// End-to-end test on phone-sized screens: 3 browsers play a 2-game match with voice words,
// mic check, tap-a-Guy word sheets, editing a misheard word and voting by tapping a Guy.
// Run: node tests/e2e.mjs   (server must be running on :8787)
//
// Headless browsers have no speech service, so the recogniser is replaced by a stand-in that
// "hears" whatever the test puts in window.__say. Everything after that point is the real app.
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
const { chromium } = createRequire(import.meta.url)('playwright');
const BASE = process.env.BASE ?? 'http://localhost:8787';
const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
const log = (...a) => console.log('•', ...a);

async function enter(name, code) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 });
  await ctx.addInitScript((me) => {
    if (me) localStorage.setItem('ig.settings', JSON.stringify({ quality: 'low', music: false, sfx: false }));
    window.__say = 'hello';
    window.SpeechRecognition = window.webkitSpeechRecognition = class {
      start() {
        this.t = setTimeout(() => {
          // in a game the stand-in "hears" <name><round>, e.g. "um ava2"; in the mic check it hears window.__say
          const round = /Round (\d)/.exec(document.querySelector('[data-testid=phase] small')?.textContent ?? '')?.[1];
          const transcript = round ? `um ${me.toLowerCase()}${round}` : window.__say;
          this.onresult?.({ resultIndex: 0, results: [Object.assign([{ transcript }], { isFinal: true })] });
        }, 500);
      }
      stop() { clearTimeout(this.t); } abort() { clearTimeout(this.t); }
    };
  }, name);
  const page = await ctx.newPage();
  page.setDefaultTimeout(120000);
  page.on('pageerror', (e) => console.log(`[${name} pageerror]`, e.message));
  page.on('console', (m) => { if (m.text().startsWith('EV')) console.log(name, m.text()); });
  await page.goto(`${BASE}/play/online${code ? `?join=${code}` : ''}`);
  await page.fill('#name', name);
  await page.click('#go');
  if (!code) await page.click('#vis-private');
  await page.waitForSelector('[data-testid=room-code]');
  page.name = name;
  return page;
}
const waitPhase = (p, re) => p.waitForFunction((src) => new RegExp(src, 'i').test(document.querySelector('[data-testid=phase] h3')?.textContent ?? ''), re.source);
const sub = (p) => p.textContent('[data-testid=phase] small');
const shot = (p, n) => p.screenshot({ path: `tests/out/${n}.png` });
async function peek(p) {
  const card = p.locator('[data-testid=role-card]');
  const box = await card.boundingBox();
  await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await p.mouse.down();
  await p.waitForTimeout(250);
  const text = await card.innerText();
  if (p.name === 'Ava') await shot(p, `02-role-g${games}`);
  await p.mouse.up();
  return /IMPOSTER/.test(text);
}
/** tap the 3D character standing above a name label */
async function tapGuy(p, label) {
  const box = await p.locator('.tag', { has: p.locator('.nm', { hasText: label }) }).boundingBox();
  if (process.env.DEBUG_TAP) {
    await p.evaluate(() => { if (window.__dbg) return; window.__dbg = 1; for (const t of ['pointerdown', 'pointerup', 'pointercancel']) window.addEventListener(t, (e) => console.log('EV', t, e.target.id || e.target.className, Math.round(e.clientX), Math.round(e.clientY), Math.round(e.timeStamp)), true); });
    console.log('tap', label, JSON.stringify(box), await p.evaluate(([x, y]) => { const e = document.elementFromPoint(x, y); return e.id + '|' + e.className; }, [box.x + box.width / 2, box.y - 65]));
  }
  await p.touchscreen.tap(box.x + box.width / 2, box.y - 65);
}
const bubbleOf = (p, label) => p.locator('.tag', { has: p.locator('.nm', { hasText: label }) }).locator('.bubble').textContent();
let games = 1;

process.on('uncaughtException', async (e) => { console.log('FAILED', e.message.split('\n')[0], e.stack.split('\n').find((l) => l.includes('e2e.mjs:'))); for (const p of globalThis.__pages ?? []) await p.screenshot({ path: `tests/out/fail-${p.name}.png` }).catch(() => {}); process.exit(1); });
// ---------------------------------------------------------------- lobby
const A = await enter('Ava');
const code = await A.textContent('[data-testid=room-code]');
const B = await enter('Ben', code);
const C = await enter('Cy', code);
const all = [A, B, C];
globalThis.__pages = all;
await A.click('#rules');
// rounds per game is a −/+ stepper now; 2 is already the default
await A.waitForSelector('[data-testid=step-clueRounds]');
await A.click('[data-set=discussSecs-0]');
await A.click('[data-set=hints-2]');
await A.waitForFunction(() => /1 imposter.*2 rounds per game.*No talk time.*Category \+ clue/.test(document.querySelector('[data-testid=rules-summary]')?.textContent ?? ''));
await shot(A, '01-lobby-rules');
await A.getByRole('button', { name: 'Done' }).click();
// other players can read the rules but not change them
await B.click('#rules');
assert.equal(await B.locator('[data-set=clueRounds-up]').isDisabled(), true);
await B.getByRole('button', { name: 'Done' }).click();
// mic check
await A.click('#mic-check');
await A.waitForFunction(() => /is on/.test(document.querySelector('[data-testid=mic-status]')?.textContent ?? ''));
await A.evaluate(() => { window.__say = 'banana'; });
await A.getByText('Test voice → word').click();
await A.waitForFunction(() => document.querySelector('[data-testid=mic-heard]')?.textContent === 'banana');
await A.waitForTimeout(300);
await shot(A, '01-mic-check');
await A.getByRole('button', { name: 'Close' }).click();
log('mic check: microphone on, level meter shown, test word heard');
// voice chat: Ava's microphone reaches Ben as a live audio track
await B.waitForFunction(() => [...document.querySelectorAll('audio')].some((a) => a.srcObject?.getAudioTracks()[0]?.readyState === 'live'), null, { timeout: 30000 });
const rx = await B.evaluate(async () => { await new Promise((r) => setTimeout(r, 1500)); return [...document.querySelectorAll('audio')].filter((a) => !a.paused && a.srcObject?.getAudioTracks()[0] && !a.srcObject.getAudioTracks()[0].muted).length; });
assert.ok(rx >= 1, 'Ben is playing Ava\'s voice');
log('voice chat: Ben receives and plays Ava\'s microphone');

await B.click('#ready'); await C.click('#ready');
await A.locator('#start:not([disabled])').click();

async function playGame(expectFirst) {
  for (const p of all) await waitPhase(p, /secret roles/);
  const imp = [];
  for (const p of all) if (await peek(p)) imp.push(p);
  assert.equal(imp.length, 1);
  await waitPhase(A, /word/);
  const order = (await A.locator('.order[aria-label="Turn order"] .chip').allTextContents()).map((t) => t.replace(/^\d+\. /, ''));
  assert.equal(order[0], expectFirst, `game ${games} starts with ${expectFirst}`);
  log(`game ${games}: turn order ${order.join(' → ')}, imposter ${imp[0].name}`);
  for (let round = 1; round <= 2; round++) {
    for (const who of order) {
      const p = all.find((x) => x.name === who);
      const word = `${who.toLowerCase()}${round}`;
      // Ava's mic is on (mic check), so her turn listens by itself. The others tap the mic once in their
      // first turn, which also turns their microphone on, so their later turns listen by themselves too.
      if (games === 1 && round === 1) {
        if (p === A) { await A.waitForSelector('.speak-btn.live', { timeout: 3000 }).then(() => shot(A, '03-my-turn-listening')).catch(() => {}); }
        else await p.click('#speak');
      }
      // the heard word waits for OK (and can be fixed first)
      await p.waitForSelector('#confirm-word');
      assert.equal(await p.inputValue('#confirm-word'), word);
      if (p === A && round === 1 && games === 1) await shot(A, '03b-confirm-word');
      if (games === 1 && round === 2) {
        // turn-taking: only the speaker's microphone is live; Ava (mic on) is silent on others' turns
        const live = await A.evaluate(() => window.__rtc().some((x) => x.voiceLive));
        assert.equal(live, p === A, `Ava's voice should be ${p === A ? 'live' : 'paused'} during ${who}'s turn`);
      }
      await p.click('#ok-word');
      const other = all.find((x) => x !== p);
      await other.waitForFunction(([n, w]) => [...document.querySelectorAll('.tag')].some((t) => t.querySelector('.nm')?.textContent.startsWith(n) && t.querySelector('.bubble')?.textContent.includes(w)), [who, word]);
    }
  }
  await waitPhase(A, /vote/);
  assert.equal(await bubbleOf(B, 'Ava'), 'ava1 · ava2', 'both of Ava\'s words float over her head');
  return imp[0];
}

// ---------------------------------------------------------------- game 1
let imp = await playGame('Ava');
await shot(A, '04-voting');
// tap someone else: read their words
await tapGuy(A, 'Ben');
await A.waitForSelector('[data-testid=words-sheet]');
assert.match(await A.textContent('[data-testid=words-sheet]'), /Ben's words.*ben1.*ben2/s);
await A.waitForTimeout(900);
await shot(A, '05-ben-words-vote');
await A.getByRole('button', { name: 'Close' }).click();
// tap yourself: fix a misheard word
await tapGuy(A, 'Ava (you)');
await A.waitForSelector('[data-edit="2"]');
await A.fill('[data-edit="2"]', 'fixed');
await A.waitForTimeout(900);
await shot(A, '06-edit-own-word');
await A.getByRole('button', { name: 'Save' }).last().click();
await B.waitForFunction(() => [...document.querySelectorAll('.tag .bubble')].some((b) => b.textContent === 'ava1 · fixed'));
await A.getByRole('button', { name: 'Close' }).click();
log('tapped a Guy to read words; edited own misheard word, everyone sees the fix');
// vote by tapping the Guy
const target = (p) => (p === imp ? all.find((x) => x !== imp) : imp).name;
for (const p of all) {
  await tapGuy(p, target(p));
  await p.click('#vote-this');
}
await waitPhase(A, /caught|escaped/);
assert.equal(await A.textContent('[data-testid=imposter-name]'), imp.name);
await A.waitForTimeout(3200);
await shot(A, '07-results-game1');
const pts1 = await A.locator('.list .pts').allTextContents();
log('game 1 result:', await A.textContent('[data-testid=result-title]'), 'scores', pts1.join(','));
assert.match(await A.textContent('#next-round'), /Next game \(2\)/);

// ---------------------------------------------------------------- game 2 (starts with the next player in the circle)
games = 2;
await A.click('#next-round');
imp = await playGame('Ben');
for (const p of all) { await tapGuy(p, target(p)); await p.click('#vote-this'); }
await waitPhase(A, /caught|escaped/);
await A.click('#end-match');
await waitPhase(A, /final rankings/);
await A.waitForSelector('[data-testid=champion]', { state: 'attached' });
await A.waitForTimeout(3200);
assert.equal(await A.getByTestId('result-title').count(), 0);
const podium = await A.evaluate(() => [...window.__stage.actors.values()].map(a => ({
  rank: a.spec.rank, height: a.slot.y, anim: a.spec.anim
})));
for (const a of podium) {
  if (a.rank === 1) assert.equal(a.anim, 'celebrate');
  for (const b of podium) {
    if (a.rank === b.rank) assert.equal(a.height, b.height);
    if (a.rank <= 3 && a.rank < b.rank) assert.ok(a.height > b.height);
  }
}
await shot(A, '08-final-results');
log('final:', await A.textContent('[data-testid=champion]'));
assert.match(await A.textContent('#next-round'), /New match/);

// nothing on any phone screen is wider than the screen
for (const p of all) assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways overflow');
await browser.close();
console.log('\nALL GOOD');
