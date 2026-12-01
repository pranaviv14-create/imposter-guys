#!/usr/bin/env node
// Staging capacity test: complete text-only games across many rooms, then a reconnect burst.
//
//   npm run loadtest:staging                         -> localhost:8787, 50 players
//   LOAD_PLAYERS=50,100,500,1000 npm run loadtest:staging
//   LOAD_TARGET=https://staging.example.com LOAD_I_AM_STAGING=yes LOAD_PLAYERS=100 npm run loadtest:staging
//
// Safety: only localhost unless LOAD_TARGET is set AND LOAD_I_AM_STAGING=yes. Hosts listed in
// LOAD_PRODUCTION_HOSTS (default: the public game addresses) are always refused.
// The target server must be started with raised per-IP limits, because every bot comes from
// this one machine — see README "Capacity testing" for the exact settings.
// Set METRICS_TOKEN (same value as on the server) to capture server event-loop lag and memory.
import { Bot, checkTarget } from './lib/bot.mjs';

const target = (process.env.LOAD_TARGET ?? 'http://localhost:8787').replace(/\/+$/, '');
const productionHosts = (process.env.LOAD_PRODUCTION_HOSTS ?? 'imposter-guys.vercel.app,imposter-guys.onrender.com').split(',').map((s) => s.trim()).filter(Boolean);
try {
  checkTarget(target, { allowRemote: !!process.env.LOAD_TARGET && process.env.LOAD_I_AM_STAGING === 'yes', productionHosts });
} catch (e) { console.error(`✖ ${e.message}`); process.exit(2); }

const sizes = (process.env.LOAD_PLAYERS ?? '50').split(',').map(Number).filter((n) => n > 0);
const roomSize = Number(process.env.LOAD_ROOM_SIZE ?? 6);
const metricsToken = process.env.METRICS_TOKEN ?? '';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pct = (xs, p) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))]; };

async function metrics() {
  if (!metricsToken) return null;
  try {
    const r = await fetch(`${target}/api/metrics`, { headers: { authorization: `Bearer ${metricsToken}` } });
    return r.ok ? await r.json() : null;
  } catch { return null; }
}

async function run(players) {
  const rooms = Math.ceil(players / roomSize);
  const before = await metrics();
  const t0 = Date.now();
  const all = [];
  const joinTimes = [];
  let joinFails = 0;

  // create rooms and fill them, in parallel per room
  await Promise.all(Array.from({ length: rooms }, async (_, r) => {
    const n = Math.min(roomSize, players - r * roomSize);
    const host = new Bot(target, `H${r}`);
    const t = Date.now();
    try {
      const w = await host.hello('create', undefined, { clueRounds: 1, discussSecs: 0, turnSecs: 20, voteSecs: 20 });
      joinTimes.push(Date.now() - t);
      all.push(host);
      for (let i = 1; i < n; i++) {
        const b = new Bot(target, `P${r}-${i}`);
        const tj = Date.now();
        try { await b.hello('join', w.code); joinTimes.push(Date.now() - tj); all.push(b); } catch { joinFails++; b.close(); }
      }
    } catch { joinFails += n; host.close(); }
  }));
  const joined = all.length;

  // everyone plays one full game
  for (const b of all) b.autoplay();
  for (const b of all) b.onState(b, b.state);
  const hosts = all.filter((b) => b.state && b.id === b.state.hostId);
  await sleep(500);
  for (const h of hosts) h.send({ t: 'start' });
  const finished = await Promise.allSettled(hosts.map((h) => h.next((m) => m.t === 'state' && m.s.phase === 'results', 120_000)));
  const gamesDone = finished.filter((f) => f.status === 'fulfilled').length;

  // state-update latency: a chat line from one player, timed until it comes back in a state update
  await Promise.allSettled(hosts.map(async (h) => {
    for (let i = 0; i < 3; i++) {
      h.probe = { text: `probe-${h.name}-${i}`, at: Date.now() };
      h.send({ t: 'chat', text: h.probe.text });
      await h.next((m) => m.t === 'state' && m.s.chat.some((c) => c.text.startsWith(`probe-${h.name}-${i}`)), 10_000).catch(() => {});
    }
  }));
  const latencies = hosts.flatMap((h) => h.latencies);

  // reconnect burst: every connection drops at once and comes back with the same seat
  const tokens = all.map((b) => ({ token: b.token, name: b.name, code: b.code, id: b.id }));
  for (const b of all) b.close();
  await sleep(300);
  const tr = Date.now();
  const back = await Promise.allSettled(tokens.map(async (t) => {
    const b = new Bot(target, t.name, { token: t.token });
    const w = await b.hello('join', t.code);
    all.push(b);
    if (w.id !== t.id) throw new Error('got a different seat');
    return Date.now() - tr;
  }));
  const reconnected = back.filter((x) => x.status === 'fulfilled');
  const reconnectTimes = reconnected.map((x) => x.value);
  const after = await metrics();
  const bytesIn = all.reduce((n, b) => n + b.bytesIn, 0);
  for (const b of all) { b.send({ t: 'leave' }); b.close(); }

  return {
    players, rooms, durationS: (Date.now() - t0) / 1000,
    join: { ok: joined, failed: joinFails, successRate: joined / players, p50ms: pct(joinTimes, 50), p95ms: pct(joinTimes, 95) },
    gamesFinished: `${gamesDone}/${hosts.length}`,
    stateLatencyMs: { p50: pct(latencies, 50), p95: pct(latencies, 95), max: latencies.length ? Math.max(...latencies) : null },
    reconnect: { ok: reconnected.length, of: tokens.length, successRate: reconnected.length / Math.max(1, tokens.length), p95ms: pct(reconnectTimes, 95) },
    trafficToClientsMB: bytesIn / 1048576,
    server: after ? {
      eventLoopLagMs: after.eventLoopLagMs, memoryMb: after.memoryMb,
      bytesOutMB: before ? (after.bytesOut - before.bytesOut) / 1048576 : after.bytesOut / 1048576,
      rejectedConnections: after.rejectedConnections,
    } : '(set METRICS_TOKEN to capture server metrics)',
  };
}

console.log(`Capacity test against ${target}: ${sizes.join(', ')} players, rooms of ${roomSize}`);
const results = [];
for (const n of sizes) {
  console.log(`\n▶ ${n} players`);
  const r = await run(n);
  results.push(r);
  console.log(JSON.stringify(r, null, 2));
  await sleep(2000);
}
const bad = results.filter((r) => r.join.successRate < 0.99 || r.reconnect.successRate < 0.99);
console.log(bad.length ? `\n✖ ${bad.length} run(s) below 99% join/reconnect success` : '\n✔ all runs at or above 99% join and reconnect success');
process.exit(bad.length ? 1 : 0);
