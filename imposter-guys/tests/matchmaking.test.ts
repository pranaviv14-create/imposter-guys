/**
 * Play Now (public matchmaking) against the real server: flag, matching, duplicates, cancel,
 * disconnect, cap, public-room privacy, and private rooms still working alongside.
 */
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { WebSocket } from 'ws';
import type { ServerMsg } from '../shared/types.ts';
import { createGameServer, type GameServer } from '../server/app.ts';
import { loadConfig } from '../server/config.ts';

const look = { color: 'sky', pattern: 'plain', hat: 'none', acc: 'none', face: 'classic' };
const servers: GameServer[] = [];
const sockets: WebSocket[] = [];
after(async () => { for (const s of sockets) s.terminate(); for (const g of servers) await g.close(); });

async function server(env: Record<string, string>) {
  const g = createGameServer(loadConfig({ DATA_DIR: mkdtempSync(join(tmpdir(), 'ig-mm-')), STATIC_DIR: mkdtempSync(join(tmpdir(), 'ig-mm-st-')), ROOM_CREATES_PER_WINDOW: '100', ...env } as NodeJS.ProcessEnv));
  servers.push(g);
  return { g, port: await g.listen(0) };
}
let n = 0;
const tok = () => `mm-token-${++n}-${Math.random().toString(36).slice(2)}-xxxxxxxxxxxx`;

class C {
  ws: WebSocket; inbox: ServerMsg[] = []; closed = false;
  constructor(port: number, public token = tok(), public name = `P${n}`) {
    this.ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    this.ws.on('message', (d) => this.inbox.push(JSON.parse(String(d))));
    this.ws.on('close', () => { this.closed = true; });
    this.ws.on('error', () => {});
    sockets.push(this.ws);
  }
  opened() { return this.ws.readyState === WebSocket.OPEN ? Promise.resolve() : new Promise<void>((ok) => this.ws.once('open', () => ok())); }
  async send(m: unknown) { await this.opened(); this.ws.send(JSON.stringify(m)); }
  hello(action: 'create' | 'join' | 'queue', code?: string) { return this.send({ t: 'hello', action, code, token: this.token, profile: `prof-${this.token}`, name: this.name, look }); }
  async waitFor(pred: (m: ServerMsg) => boolean, ms = 3000): Promise<ServerMsg> {
    const t0 = Date.now();
    for (;;) {
      const i = this.inbox.findIndex(pred);
      if (i >= 0) return this.inbox.splice(i, 1)[0];
      if (Date.now() - t0 > ms) throw new Error('timed out');
      await new Promise((r) => setTimeout(r, 15));
    }
  }
  lastQueued() { return [...this.inbox].reverse().find((m) => m.t === 'queued') as Extract<ServerMsg, { t: 'queued' }> | undefined; }
}
const settle = (ms = 80) => new Promise((r) => setTimeout(r, ms));
const welcome = (c: C) => c.waitFor((m) => m.t === 'welcome' || m.t === 'error') as Promise<Extract<ServerMsg, { t: 'welcome' | 'error' }>>;

test('flag off (default): Play Now is refused clearly; create and invite-code join still work', async () => {
  const { port } = await server({});
  const q = new C(port);
  await q.hello('queue');
  const r = await welcome(q);
  assert.equal(r.t, 'error');
  assert.equal(r.t === 'error' && r.code, 'mm-off');
  const a = new C(port); await a.hello('create'); const w = await welcome(a);
  assert.equal(w.t, 'welcome');
  const b = new C(port); await b.hello('join', w.t === 'welcome' ? w.code : ''); assert.equal((await welcome(b)).t, 'welcome');
});

test('three players queue and land in the same public room; camera-safe public flag is set', async () => {
  const { port } = await server({ MATCHMAKING_ENABLED: '1', MATCHMAKING_ROOM_SIZE: '3' });
  const cs = [new C(port), new C(port), new C(port)];
  await cs[0].hello('queue'); await cs[1].hello('queue');
  await settle();
  assert.deepEqual({ w: cs[0].lastQueued()?.waiting, s: cs[0].lastQueued()?.size }, { w: 2, s: 3 }, 'waiting count is shared');
  await cs[2].hello('queue');
  const ws = await Promise.all(cs.map(welcome));
  const codes = new Set(ws.map((w) => (w.t === 'welcome' ? w.code : 'x')));
  assert.equal(codes.size, 1, 'one room for all three');
  const st = await cs[0].waitFor((m) => m.t === 'state');
  assert.ok(st.t === 'state' && st.s.public === true && st.s.players.length >= 1);
});

test('duplicates: a double click and a refresh keep one queue entry; a re-queue after matching returns to the same seat', async () => {
  const { g, port } = await server({ MATCHMAKING_ENABLED: '1', MATCHMAKING_ROOM_SIZE: '3' });
  const a = new C(port);
  await a.hello('queue'); await a.hello('queue'); // double click
  const aRefresh = new C(port, a.token, a.name); // refresh: new socket, same tab token
  await aRefresh.hello('queue');
  await settle();
  assert.equal(aRefresh.lastQueued()?.waiting, 1, 'still one entry');
  a.ws.terminate(); await settle(); // the old socket goes away: the newer socket keeps the place
  const b = new C(port), c = new C(port);
  await b.hello('queue'); await c.hello('queue');
  const [wa] = await Promise.all([welcome(aRefresh), welcome(b), welcome(c)]);
  assert.equal(wa.t, 'welcome');
  const room = g.rooms.get(wa.t === 'welcome' ? wa.code : '')!;
  assert.equal(room.members.length, 3, 'three seats, no duplicate');
  // same tab queues again (e.g. a refresh that lost the room page): back to its own seat, not a new entry
  const again = new C(port, a.token, a.name);
  await again.hello('queue');
  const w2 = await welcome(again);
  assert.ok(w2.t === 'welcome' && w2.code === room.code && w2.id === (wa.t === 'welcome' && wa.id));
  assert.equal(room.members.length, 3);
});

test('cancel and disconnect remove players from the queue', async () => {
  const { port } = await server({ MATCHMAKING_ENABLED: '1', MATCHMAKING_ROOM_SIZE: '3' });
  const a = new C(port), b = new C(port);
  await a.hello('queue'); await b.hello('queue'); await settle();
  assert.equal(b.lastQueued()?.waiting, 2);
  await a.send({ t: 'leave' }); await settle();
  assert.equal(b.lastQueued()?.waiting, 1, 'cancel');
  const c = new C(port); await c.hello('queue'); await settle();
  assert.equal(b.lastQueued()?.waiting, 2);
  c.ws.terminate(); await settle(150);
  assert.equal(b.lastQueued()?.waiting, 1, 'disconnect');
});

test('capacity: past the cap a player gets a clear "full, try again" answer', async () => {
  const { port } = await server({ MATCHMAKING_ENABLED: '1', MATCHMAKING_ROOM_SIZE: '3', MATCHMAKING_MAX_PLAYERS: '4' });
  const first = [new C(port), new C(port), new C(port)];
  for (const c of first) await c.hello('queue');
  await Promise.all(first.map(welcome)); // 3 in a public room
  const d = new C(port); await d.hello('queue'); await settle(); // 4th waits (load 4)
  assert.equal(d.lastQueued()?.waiting, 1);
  const e = new C(port); await e.hello('queue');
  const r = await welcome(e);
  assert.ok(r.t === 'error' && r.code === 'mm-full' && /try again/i.test(r.msg));
  // someone leaves the public room: room for one more
  await first[0].send({ t: 'leave' }); await settle(150);
  const f = new C(port); await f.hello('queue'); await settle();
  assert.equal(f.lastQueued()?.waiting, 2);
});

test('public rooms admit only their own players; private rooms work alongside', async () => {
  const { port } = await server({ MATCHMAKING_ENABLED: '1', MATCHMAKING_ROOM_SIZE: '2' });
  const a = new C(port), b = new C(port);
  await a.hello('queue'); await b.hello('queue');
  const wa = await welcome(a); await welcome(b);
  const code = wa.t === 'welcome' ? wa.code : '';
  const stranger = new C(port); await stranger.hello('join', code);
  const r = await welcome(stranger);
  assert.ok(r.t === 'error' && r.code === 'noroom', 'a stranger with the code is refused like a wrong code');
  // the matched player reconnects by code (as the client does after a dropped connection)
  const back = new C(port, a.token, a.name); await back.hello('join', code);
  const rb = await welcome(back);
  assert.ok(rb.t === 'welcome' && wa.t === 'welcome' && rb.id === wa.id, 'same seat after reconnect');
  const host = new C(port); await host.hello('create'); const wh = await welcome(host);
  const friend = new C(port); await friend.hello('join', wh.t === 'welcome' ? wh.code : '');
  assert.equal((await welcome(friend)).t, 'welcome');
  const st = await host.waitFor((m) => m.t === 'state');
  assert.ok(st.t === 'state' && st.s.public === false, 'private room is not public');
});

test('pilot metrics: queue joins, cancels, leaves, matches, wait times, public disconnects, reconnects and drops', async () => {
  const { port } = await server({ MATCHMAKING_ENABLED: '1', MATCHMAKING_ROOM_SIZE: '2', METRICS_TOKEN: 'metrics-test-token', TIMER_SCALE: '0.02' });
  const metrics = async () => {
    const r = await fetch(`http://127.0.0.1:${port}/api/metrics`, { headers: { authorization: 'Bearer metrics-test-token' } });
    return (await r.json()).matchmaking;
  };
  assert.equal((await fetch(`http://127.0.0.1:${port}/api/metrics`)).status, 404, 'metrics need the token');
  const quitter = new C(port); await quitter.hello('queue'); await settle();
  await quitter.send({ t: 'leave' }); await settle();
  const dropper = new C(port); await dropper.hello('queue'); await settle();
  dropper.ws.terminate(); await settle(150);
  const a = new C(port); await a.hello('queue'); await settle(300); // a waits ~300 ms
  const b = new C(port); await b.hello('queue');
  const [wa] = await Promise.all([welcome(a), welcome(b)]);
  let m = await metrics();
  assert.equal(m.joined, 4);
  assert.equal(m.cancelled, 1);
  assert.equal(m.leftWhileWaiting, 1);
  assert.equal(m.matched, 2);
  assert.equal(m.rooms, 1);
  assert.equal(m.waitMs.samples, 2);
  assert.ok(m.waitMs.max >= 250, `longest wait recorded (${m.waitMs.max} ms)`);
  // a seated player loses the connection, then comes back to the same seat
  a.ws.terminate(); await settle(100);
  const back = new C(port, a.token, a.name); await back.hello('join', wa.t === 'welcome' ? wa.code : '');
  assert.equal((await welcome(back)).t, 'welcome');
  // b loses the connection and doesn't come back: the seat is dropped after the (scaled) grace period
  b.ws.terminate(); await settle(800);
  m = await metrics();
  assert.equal(m.publicDisconnects, 2);
  assert.equal(m.publicReconnects, 1);
  assert.equal(m.publicDropped, 1);
  assert.ok(!JSON.stringify(m).includes(a.token), 'no tokens in metrics');
});
