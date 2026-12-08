// Browser test of the report flow on a player's card.
//   BASE      a normal server   -> the report is confirmed only after it is saved
//   FAIL_BASE a server whose report storage fails (e.g. DATA_DIR pointing at a file)
//             -> an error with Retry, the chosen reason is kept, no success shown
//   REPORTS_FILE  the report file of the BASE server (to count saved lines), or
//   REPORTS_ADMIN_TOKEN  count this run's saved reports through BASE/api/reports instead (any store,
//                 also staging). Only counts are printed, never report contents.
//   STORAGE_DOWN_CMD / STORAGE_UP_CMD  shell commands that break and restore BASE's report storage
//                 (e.g. rename the reports table). With them, the failure test runs on BASE and also
//                 checks that Retry succeeds once storage is back.
// Also covers: reason buttons disabled while disconnected, and a lost acknowledgment
// (the confirmation is dropped in transit): the screen stops waiting, Retry reuses the same
// request id, and the server confirms without saving a second copy.
// Start both servers first (see the commands in OPERATIONS.md, "Testing the report flow").
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const BASE = process.env.BASE ?? 'http://localhost:8787';
const FAIL_BASE = process.env.FAIL_BASE;
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const log = (...a) => console.log('•', ...a);
/** close every window opened so far (3D pages are heavy on slow test machines) */
const closeAll = async () => { for (const c of browser.contexts()) await c.close(); };

import { readFileSync, existsSync } from 'node:fs';
import { execSync } from 'node:child_process';
/** this run's reporter name: unique, so counts only include this run's reports */
const RUN = Math.random().toString(36).slice(2, 6).toUpperCase();
const REPORTER = `Test Rep ${RUN}`;
async function savedLines() {
  if (process.env.REPORTS_ADMIN_TOKEN) {
    const r = await fetch(`${BASE}/api/reports`, { headers: { authorization: `Bearer ${process.env.REPORTS_ADMIN_TOKEN}` } });
    if (!r.ok) throw new Error(`reports API answered ${r.status}`);
    return (await r.json()).reports.filter((x) => x.reporter?.name === REPORTER).length;
  }
  return process.env.REPORTS_FILE && existsSync(process.env.REPORTS_FILE) ? readFileSync(process.env.REPORTS_FILE, 'utf8').split('\n').filter(Boolean).filter((l) => l.includes(REPORTER)).length : null;
}
const run = (cmd) => execSync(cmd, { stdio: 'ignore' });

async function player(base, name, code, { dropFirstReportAck = false, controllable = false } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1000, height: 720 } });
  const link = { down: false, current: null };
  if (dropFirstReportAck || controllable) {
    // man-in-the-middle the game socket: pass everything through, optionally dropping the first
    // report answer, and able to cut the connection and refuse reconnects (a network outage)
    let dropped = !dropFirstReportAck;
    await ctx.routeWebSocket(/\/ws$/, (ws) => {
      if (link.down) { ws.close({ code: 1006, reason: 'outage' }); return; }
      link.current = ws;
      const server = ws.connectToServer();
      ws.onMessage((m) => server.send(m));
      server.onMessage((m) => {
        if (!dropped && String(m).includes('"t":"reportResult"')) { dropped = true; return; }
        ws.send(m);
      });
    });
  }
  await ctx.addInitScript(() => localStorage.setItem('ig.settings', JSON.stringify({ quality: 'low', music: false, micAuto: false })));
  const p = await ctx.newPage();
  p.setDefaultTimeout(120_000);
  p.on('pageerror', (e) => console.log(`[${name}]`, e.message));
  await p.goto(`${base}/play/online${code ? `?join=${code}` : ''}`);
  await p.fill('#name', name);
  await p.click('#go');
  if (!code) await p.click('#vis-private');
  await p.waitForSelector('[data-testid=room-code]');
  p.outage = () => { link.down = true; link.current?.close({ code: 1006, reason: 'outage' }); };
  p.restore = () => { link.down = false; };
  return p;
}

async function openReport(base, opts) {
  const a = await player(base, REPORTER, undefined, opts);
  const code = await a.textContent('[data-testid=room-code]');
  await player(base, 'Target', code);
  await a.waitForFunction(() => [...window.__stage.actors.values()].some((x) => /Target/.test(x.spec.name ?? '')));
  await a.evaluate(() => { const [id] = [...window.__stage.actors.entries()].find(([, x]) => /Target/.test(x.spec.name ?? '')); window.__stage.spec.onTap(id); });
  await a.click('#report-player');
  if (!opts?.noClick) await a.click('#report-harassment');
  return a;
}

const status = (p) => p.locator('[data-testid=report-status]').innerText();

if (process.env.STORAGE_DOWN_CMD && process.env.STORAGE_UP_CMD) {
  // controlled storage failure on BASE, then recovery
  const before = await savedLines();
  run(process.env.STORAGE_DOWN_CMD);
  let a;
  try {
    a = await openReport(BASE);
    await a.waitForSelector('#retry-report');
    assert.match(await status(a), /couldn't be sent.*Harassment/i, 'retryable error, reason kept');
    assert.ok(!/Thanks/.test(await a.innerText('body')), 'no success message anywhere');
  } finally {
    run(process.env.STORAGE_UP_CMD);
  }
  if (before !== null) assert.equal(await savedLines(), before, 'nothing saved while storage was down');
  await a.click('#retry-report');
  await a.waitForFunction(() => /Thanks/.test(document.querySelector('[data-testid=report-status]')?.textContent ?? ''));
  if (before !== null) assert.equal(await savedLines(), before + 1, 'saved once after recovery');
  log('storage failure: retryable error with the reason kept; Retry succeeded once storage was back, saved once');
  await closeAll();
} else if (FAIL_BASE) {
  const a = await openReport(FAIL_BASE);
  await a.waitForSelector('#retry-report');
  const text = await status(a);
  assert.match(text, /couldn't be sent/i);
  assert.match(text, /Harassment/, 'the chosen reason is kept');
  assert.ok(!/Thanks/.test(await a.innerText('body')), 'no success message anywhere');
  await a.click('#retry-report');
  await a.waitForSelector('#retry-report');
  assert.match(await status(a), /couldn't be sent.*Harassment/i);
  log('storage failing: error shown with Retry, reason kept, no success message; Retry tries again');
  await closeAll();
}

// disconnected: the reason buttons are disabled until the connection is back
const off = await openReport(BASE, { noClick: true, controllable: true });
off.outage();
await off.waitForSelector('[data-testid=report-offline]', { timeout: 60_000 });
assert.equal(await off.isDisabled('#report-harassment'), true, 'cannot submit while disconnected');
off.restore();
await off.waitForFunction(() => !document.querySelector('#report-harassment')?.disabled, null, { timeout: 60_000 });
log('while disconnected the report buttons are disabled; they come back with the connection');
await closeAll();

// lost acknowledgment after a successful write
const before = await savedLines();
const lost = await openReport(BASE, { dropFirstReportAck: true });
await lost.waitForSelector('#retry-report', { timeout: 30_000 }); // stops waiting after 15 s
assert.match(await status(lost), /No answer.*Harassment/i, 'reason kept');
if (before !== null) assert.equal(await savedLines(), before + 1, 'the first send was saved');
await lost.click('#retry-report');
await lost.waitForFunction(() => /Thanks/.test(document.querySelector('[data-testid=report-status]')?.textContent ?? ''));
if (before !== null) assert.equal(await savedLines(), before + 1, 'the retry did not save a second copy (exactly one record)');
log('lost acknowledgment: screen offered Retry, Retry was confirmed, the report was saved once');
await closeAll();

const ok = await openReport(BASE);
await ok.waitForFunction(() => /Thanks/.test(document.querySelector('[data-testid=report-status]')?.textContent ?? ''));
log('storage working: success shown only after the server confirmed the save');
await browser.close();
console.log('REPORT FLOW PASSED');
