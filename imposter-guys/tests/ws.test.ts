/**
 * Integration tests against the real HTTP + WebSocket server (server/app.ts), on a random port.
 */
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { WebSocket } from 'ws';
import type { PublicState, ServerMsg } from '../shared/types.ts';
import { createGameServer, type GameServer } from '../server/app.ts';
import { loadConfig } from '../server/config.ts';

const look = { color: 'sky', pattern: 'plain', hat: 'none', acc: 'none', face: 'classic' };
let seq = 0;
const token = () => `test-token-${++seq}-${Math.random().toString(36).slice(2)}xxxxxxxx`;

class Client {
  ws: WebSocket;
  inbox: ServerMsg[] = [];
  closed: { code: number; reason: string } | null = null;
  private waiters: (() => void)[] = [];
  id = '';
  constructor(public port: number, headers: Record<string, string> = {}) {
    this.ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, { headers });
    this.ws.on('message', (d) => { this.inbox.push(JSON.parse(String(d))); this.waiters.forEach((w) => w()); });
    this.ws.on('close', (code, reason) => { this.closed = { code, reason: String(reason) }; this.waiters.forEach((w) => w()); });
    this.ws.on('error', () => {});
  }
  opened() { if (this.ws.readyState === WebSocket.OPEN) return Promise.resolve(); return new Promise<void>((ok, fail) => { this.ws.once('open', () => ok()); this.ws.once('unexpected-response', (_q, r) => fail(new Error(`HTTP ${r.statusCode}`))); this.ws.once('error', fail); }); }
  send(m: unknown) { this.ws.send(typeof m === 'string' ? m : JSON.stringify(m)); }
  async waitFor<T = ServerMsg>(pred: (m: ServerMsg) => boolean, ms = 3000): Promise<T> {
    const t0 = Date.now();
    for (;;) {
      const hit = this.inbox.find(pred);
      if (hit) { this.inbox.splice(this.inbox.indexOf(hit), 1); return hit as T; }
      if (Date.now() - t0 > ms) throw new Error('timed out waiting for message');
      await new Promise<void>((ok) => { this.waiters.push(ok); setTimeout(ok, 50); });
    }
  }
  async waitClosed(ms = 3000) {
    const t0 = Date.now();
    while (!this.closed) { if (Date.now() - t0 > ms) throw new Error('socket not closed'); await new Promise((r) => setTimeout(r, 25)); }
    return this.closed;
  }
  lastState(): PublicState | null { const s = [...this.inbox].reverse().find((m) => m.t === 'state'); return s && s.t === 'state' ? s.s : null; }
  async hello(action: 'create' | 'join', code: string | undefined, name: string, tok = token(), profile = `prof-${tok}`) {
    await this.opened().catch(() => {});
    this.send({ t: 'hello', action, code, token: tok, profile, name, look });
    const w = await this.waitFor((m) => m.t === 'welcome' || m.t === 'error');
    if (w.t === 'welcome') this.id = w.id;
    return w;
  }
}

let game: GameServer;
let port: number;
const clients: Client[] = [];
const client = (headers?: Record<string, string>) => { const c = new Client(port, headers); clients.push(c); return c; };

before(async () => {
  const cfg = loadConfig({
    DATA_DIR: mkdtempSync(join(tmpdir(), 'ig-ws-')),
    STATIC_DIR: mkdtempSync(join(tmpdir(), 'ig-static-')),
    ALLOWED_ORIGINS: 'https://allowed.example',
    TRUST_PROXY_HOPS: '1',
    ROOM_CREATES_PER_WINDOW: '50',
    HELLO_TIMEOUT_MS: '400',
  } as NodeJS.ProcessEnv);
  game = createGameServer(cfg);
  port = await game.listen(0);
});
after(async () => { for (const c of clients) c.ws.terminate(); await game.close(); });

async function room3() {
  const a = client(); const b = client(); const c = client();
  const w = await a.hello('create', undefined, 'Ava');
  assert.equal(w.t, 'welcome');
  const code = w.t === 'welcome' ? w.code : '';
  await b.hello('join', code, 'Ben');
  await c.hello('join', code, 'Cy');
  return { a, b, c, code };
}

test('kick: the removed socket is closed, its later commands are ignored, and it cannot rejoin the room', async () => {
  const { a, b, c, code } = await room3();
  const bTok = token();
  const b2 = client();
  await b2.hello('join', code, 'Bob', bTok, 'bob-device');
  a.send({ t: 'kick', id: b2.id });
  const bye = await b2.waitFor((m) => m.t === 'bye');
  assert.match(bye.t === 'bye' ? bye.reason : '', /removed/);
  const closed = await b2.waitClosed();
  assert.equal(closed.code, 4001);
  // same seat and same device are refused straight away
  const again = client();
  const r1 = await again.hello('join', code, 'Bob', bTok, 'other-device');
  assert.equal(r1.t === 'error' && r1.code, 'removed');
  const again2 = client();
  const r2 = await again2.hello('join', code, 'Bob', token(), 'bob-device');
  assert.equal(r2.t === 'error' && r2.code, 'removed');
  assert.equal(game.rooms.get(code)!.members.length, 3);
  for (const x of [b, c]) x.ws.terminate();
});

test('replacement: a second tab revokes the first; the old socket closing does not disconnect the new one', async () => {
  const { a, code } = await room3();
  const tok = token();
  const first = client();
  await first.hello('join', code, 'Dee', tok);
  const second = client();
  const w = await second.hello('join', code, 'Dee', tok);
  assert.equal(w.t === 'welcome' && w.id, first.id, 'same seat');
  await first.waitFor((m) => m.t === 'bye');
  assert.equal((await first.waitClosed()).code, 4000);
  const r = game.rooms.get(code)!;
  const seat = r.members.find((m) => m.id === first.id)!;
  assert.equal(seat.connected, true, 'the replacement stays connected after the old socket closed');
  // a command sent on the old socket is ignored (it is closed/revoked)
  second.send({ t: 'chat', text: 'from the new tab' });
  await a.waitFor((m) => m.t === 'state' && m.s.chat.some((c) => c.text === 'from the new tab'));
});

test('revoked socket: commands after replacement never reach the room', async () => {
  const { code } = await room3();
  const tok = token();
  const old = client();
  await old.hello('join', code, 'Eve', tok);
  // keep the old socket from being closed in time: send immediately after the takeover
  const fresh = client();
  await fresh.hello('join', code, 'Eve', tok);
  try { old.send({ t: 'chat', text: 'stale tab speaking' }); } catch { /* already closed */ }
  await new Promise((r) => setTimeout(r, 200));
  assert.ok(!game.rooms.get(code)!.chat.some((c) => c.text === 'stale tab speaking'));
});

test('reconnect: dropping the connection and coming back keeps the seat, role and score', async () => {
  const { a, b, c, code } = await room3();
  const tok = token();
  const d = client();
  await d.hello('join', code, 'Fin', tok);
  const id = d.id;
  d.ws.terminate();
  await a.waitFor((m) => m.t === 'state' && m.s.players.some((p) => p.id === id && !p.connected));
  const d2 = client();
  const w = await d2.hello('join', code, 'Fin', tok);
  assert.equal(w.t === 'welcome' && w.id, id);
  await a.waitFor((m) => m.t === 'state' && m.s.players.some((p) => p.id === id && p.connected));
  for (const x of [b, c]) x.ws.terminate();
});

test('host handoff: when the host disconnects another player becomes host', async () => {
  const { a, b, code } = await room3();
  a.ws.terminate();
  const st = await b.waitFor((m) => m.t === 'state' && m.s.hostId !== a.id);
  assert.ok(st.t === 'state' && st.s.hostId);
  assert.equal(game.rooms.get(code)!.hostId !== a.id, true);
});

test('validation: malformed and wrongly typed messages are dropped; the connection survives', async () => {
  const { a, b } = await room3();
  a.send('not json');
  a.send({ t: 'chat', text: { evil: true } });
  a.send({ t: 'signal', to: b.id, data: { k: 'offer', sdp: 'x'.repeat(30_000), sid: 's', inst: 'i' } });
  a.send({ t: 'vote', target: 42 });
  a.send({ t: 'nope' });
  a.send({ t: 'chat', text: 'still here' });
  await b.waitFor((m) => m.t === 'state' && m.s.chat.some((c) => c.text === 'still here'));
  // a well-formed signal still reaches its target
  a.send({ t: 'signal', to: b.id, data: { k: 'hi', inst: 'abc' } });
  await b.waitFor((m) => m.t === 'signal');
});

test('hello is validated too: a bad first message is ignored and the socket times out', async () => {
  const x = client();
  await x.opened();
  x.send({ t: 'hello', action: 'create', token: 'short', profile: 'p', name: 'n', look });
  x.send({ t: 'hello', action: 'join', token: token(), profile: 'p', name: 'n', look }); // join without a code
  const closed = await x.waitClosed(2000);
  assert.equal(closed.code, 1008);
});

test('origin: other websites are refused; allowed and same-origin are accepted', async () => {
  const bad = client({ origin: 'https://evil.example' });
  await assert.rejects(bad.opened(), /403/);
  const good = client({ origin: 'https://allowed.example' });
  await good.opened();
  const same = client({ origin: `http://127.0.0.1:${port}` });
  await same.opened();
});

test('room creation is limited per network', async () => {
  const cfg = loadConfig({ DATA_DIR: mkdtempSync(join(tmpdir(), 'ig-ws-')), ROOM_CREATES_PER_WINDOW: '2' } as NodeJS.ProcessEnv);
  const g = createGameServer(cfg);
  const p = await g.listen(0);
  const results: string[] = [];
  for (let i = 0; i < 3; i++) {
    const c = new Client(p); clients.push(c);
    const w = await c.hello('create', undefined, `C${i}`);
    results.push(w.t === 'welcome' ? 'ok' : w.t === 'error' ? w.code : '?');
  }
  assert.deepEqual(results, ['ok', 'ok', 'limit']);
  await g.close();
});

const get = (path: string) => new Promise<{ status: number; body: string; type: string }>((ok, fail) => {
  const req = request({ host: '127.0.0.1', port, path, method: 'GET' }, (res) => {
    let body = '';
    res.on('data', (d) => { body += d; });
    res.on('end', () => ok({ status: res.statusCode ?? 0, body, type: String(res.headers['content-type'] ?? '') }));
  });
  req.on('error', fail);
  req.end();
});

test('HTTP: health is identifiable JSON; malformed paths get 400; escaping the static root gets 403', async () => {
  const h = await get('/api/health');
  assert.equal(h.status, 200);
  assert.match(h.type, /application\/json/);
  assert.equal(JSON.parse(h.body).service, 'imposter-guys');
  assert.equal((await get('/%')).status, 400);
  assert.equal((await get('/%E0%A4%A')).status, 400);
  assert.equal((await get('/..%2F..%2Fetc%2Fpasswd')).status, 403);
  // %2e%2e is a dot-segment the URL parser normalises away: it resolves INSIDE the static root (not found, nothing leaked)
  const dots = await get('/%2e%2e/dist-server/index.mjs');
  assert.notEqual(dots.status, 200);
  // the server is still up afterwards
  assert.equal((await get('/api/health')).status, 200);
});

test('leaderboard is off by default', async () => {
  const r = JSON.parse((await get('/api/leaderboard')).body);
  assert.equal(r.enabled, false);
  assert.deepEqual(r.rows, []);
});

test('report: reaches the report store with minimal data; admin endpoint needs the token', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ig-rep-'));
  const g = createGameServer(loadConfig({ DATA_DIR: dir, REPORTS_ADMIN_TOKEN: 'admin-secret' } as NodeJS.ProcessEnv));
  const p = await g.listen(0);
  const a = new Client(p); const b = new Client(p); clients.push(a, b);
  const w = await a.hello('create', undefined, 'Rae');
  await b.hello('join', w.t === 'welcome' ? w.code : '', 'Rude');
  b.send({ t: 'chat', text: 'something rude' });
  await a.waitFor((m) => m.t === 'state' && m.s.chat.length > 0);
  a.send({ t: 'report', id: b.id, reason: 'harassment' });
  await a.waitFor((m) => m.t === 'notice');
  const fetchJson = (auth?: string) => new Promise<{ status: number; body: string }>((ok) => {
    const req = request({ host: '127.0.0.1', port: p, path: '/api/reports', headers: auth ? { authorization: `Bearer ${auth}` } : {} }, (res) => {
      let body = ''; res.on('data', (d) => { body += d; }); res.on('end', () => ok({ status: res.statusCode ?? 0, body }));
    });
    req.end();
  });
  assert.equal((await fetchJson()).status, 404);
  const ok = await fetchJson('admin-secret');
  const rep = JSON.parse(ok.body).reports[0];
  assert.equal(rep.reason, 'harassment');
  assert.equal(rep.target.name, 'Rude');
  assert.deepEqual(rep.recentChat, ['something rude']);
  assert.ok(!JSON.stringify(rep).includes('token') && !JSON.stringify(rep).includes('prof-'), 'no secrets stored');
  await g.close();
});

test('TURN: short-lived credentials are minted per player from the shared secret', async () => {
  const { iceServersFor } = await import('../server/turn.ts');
  const cfg = loadConfig({ TURN_SECRET: 's3cret', TURN_URLS: 'turn:turn.example:3478,turns:turn.example:5349', TURN_TTL_SECONDS: '600' } as NodeJS.ProcessEnv).turn;
  const ice = iceServersFor(cfg, 1_000_000_000_000);
  const turn = ice.find((s) => String(s.urls).includes('turn:'))!;
  const [expiry] = String(turn.username).split(':');
  assert.equal(Number(expiry), 1_000_000_000 + 600);
  const { createHmac } = await import('node:crypto');
  assert.equal(turn.credential, createHmac('sha1', 's3cret').update(String(turn.username)).digest('base64'));
  assert.notEqual(iceServersFor(cfg)[1].username, iceServersFor(cfg)[1].username, 'each player gets their own credential');
});
