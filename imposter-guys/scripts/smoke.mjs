#!/usr/bin/env node
// Smoke test: is the game server healthy, and can players create, join and finish a text-only game?
//
//   npm run smoke                                     -> http://localhost:8787 (start the server first: npm start)
//   SMOKE_URL=https://staging.example.com npm run smoke -> an explicitly configured staging server
//
// It plays one short game with three scripted players (no camera, no microphone).
import { Bot, checkTarget } from './lib/bot.mjs';

const base = (process.env.SMOKE_URL ?? 'http://localhost:8787').replace(/\/+$/, '');
checkTarget(base, { allowRemote: !!process.env.SMOKE_URL });
const step = (s) => console.log(`• ${s}`);
const fail = (s) => { console.error(`✖ ${s}`); process.exit(1); };

// 1. health: must be the game server's JSON, not an HTML page that happens to answer 200
const r = await fetch(`${base}/api/health`).catch((e) => fail(`cannot reach ${base}: ${e.message}`));
const type = r.headers.get('content-type') ?? '';
if (!r.ok || !type.includes('application/json')) fail(`health check returned ${r.status} ${type || '(no content type)'}`);
const body = await r.json();
if (body.ok !== true || body.service !== 'imposter-guys') fail(`health check is not the game server: ${JSON.stringify(body)}`);
step(`health ok (${base})`);

// 2. create + join
const bots = ['Smoke A', 'Smoke B', 'Smoke C'].map((n) => new Bot(base, n));
const timeout = setTimeout(() => fail('timed out'), 120_000);
try {
  const w = await bots[0].hello('create', undefined, { clueRounds: 1, discussSecs: 0, turnSecs: 15, voteSecs: 20 });
  step(`room ${w.code} created`);
  for (const b of bots.slice(1)) await b.hello('join', w.code);
  await bots[0].next((m) => m.t === 'state' && m.s.players.length === 3);
  step('two more players joined');

  // 3. play a whole text-only game
  for (const b of bots) b.autoplay();
  bots[1].onState(bots[1], bots[1].state);
  bots[2].onState(bots[2], bots[2].state);
  await bots[0].next((m) => m.t === 'state' && m.s.players.filter((p) => p.ready).length === 2);
  bots[0].send({ t: 'start' });
  const res = await bots[0].next((m) => m.t === 'state' && m.s.phase === 'results', 90_000);
  const result = res.s.result;
  step(`game finished: ${result.caught ? 'imposter caught' : 'imposter escaped'}, word "${result.word}", ${Object.keys(result.votes).length} votes`);
  for (const b of bots) b.send({ t: 'leave' });
  console.log('SMOKE PASSED');
} catch (e) {
  fail(e.message);
} finally {
  clearTimeout(timeout);
  for (const b of bots) b.close();
}
