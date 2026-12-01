/**
 * Durable reports in PostgreSQL: migration, save, duplicate retry, storage failure and recovery,
 * retention, authenticated retrieval and persistence across a server restart.
 *
 * Uses TEST_DATABASE_URL when set (a throwaway database: tables are dropped), otherwise starts a
 * private PostgreSQL with `embedded-postgres` in a temporary folder.
 */
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { request } from 'node:http';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import type pg from 'pg';
import { WebSocket } from 'ws';
import type { ServerMsg } from '../shared/types.ts';
import { createGameServer, type GameServer } from '../server/app.ts';
import { loadConfig } from '../server/config.ts';
import { createPool, migrate } from '../server/db.ts';
import { PgReports } from '../server/reports-pg.ts';
import type { ReportRecord, ReportStore, ReportWrite } from '../server/reports.ts';

const ADMIN = 'test-admin-token-0123456789';
const look = { color: 'sky', pattern: 'plain', hat: 'none', acc: 'none', face: 'classic' };
let url = process.env.TEST_DATABASE_URL ?? '';
let embedded: { stop(): Promise<void> } | null = null;
let pool: pg.Pool;
const cleanup: (() => Promise<unknown> | unknown)[] = [];

const freePort = () => new Promise<number>((ok) => { const s = createServer(); s.listen(0, () => { const a = s.address(); s.close(() => ok(typeof a === 'object' && a ? a.port : 0)); }); });

before(async () => {
  if (!url) {
    const { default: EmbeddedPostgres } = await import('embedded-postgres');
    const port = await freePort();
    const db = new EmbeddedPostgres({ databaseDir: mkdtempSync(join(tmpdir(), 'ig-pg-')), user: 'ig', password: 'ig-test', port, persistent: false, onLog: () => {}, onError: () => {} });
    await db.initialise();
    await db.start();
    await db.createDatabase('ig_test');
    embedded = db;
    url = `postgres://ig:ig-test@127.0.0.1:${port}/ig_test`;
  }
  pool = createPool(url);
  await pool.query('DROP TABLE IF EXISTS reports; DROP TABLE IF EXISTS schema_migrations');
});
after(async () => {
  for (const f of cleanup.reverse()) await f();
  await pool?.end();
  await embedded?.stop();
});

// ---------------------------------------------------------------- helpers
class Client {
  ws: WebSocket;
  inbox: ServerMsg[] = [];
  id = '';
  constructor(port: number) {
    this.ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    this.ws.on('message', (d) => this.inbox.push(JSON.parse(String(d))));
    this.ws.on('error', () => {});
    cleanup.push(() => this.ws.terminate());
  }
  opened() { return this.ws.readyState === WebSocket.OPEN ? Promise.resolve() : new Promise<void>((ok) => this.ws.once('open', () => ok())); }
  send(m: unknown) { this.ws.send(JSON.stringify(m)); }
  async waitFor(pred: (m: ServerMsg) => boolean, ms = 8000): Promise<ServerMsg> {
    const t0 = Date.now();
    for (;;) {
      const i = this.inbox.findIndex(pred);
      if (i >= 0) return this.inbox.splice(i, 1)[0];
      if (Date.now() - t0 > ms) throw new Error('timed out waiting for message');
      await new Promise((r) => setTimeout(r, 20));
    }
  }
  async hello(action: 'create' | 'join', code: string | undefined, name: string) {
    await this.opened();
    const token = `tok-${name}-${Math.random().toString(36).slice(2)}-xxxxxxxxxxxx`;
    this.send({ t: 'hello', action, code, token, profile: `prof-${token}`, name, look });
    const w = await this.waitFor((m) => m.t === 'welcome' || m.t === 'error');
    assert.equal(w.t, 'welcome');
    if (w.t === 'welcome') this.id = w.id;
    return { w, token };
  }
  async report(target: string, reason: string, rid: string) {
    this.send({ t: 'report', id: target, reason, rid });
    const r = await this.waitFor((m) => m.t === 'reportResult' && m.rid === rid);
    if (r.t !== 'reportResult') throw new Error('unexpected');
    return r;
  }
}

async function startGame(store: ReportStore): Promise<{ g: GameServer; port: number }> {
  const g = createGameServer(loadConfig({ DATA_DIR: mkdtempSync(join(tmpdir(), 'ig-rpg-')), STATIC_DIR: mkdtempSync(join(tmpdir(), 'ig-st-')), REPORTS_ADMIN_TOKEN: ADMIN } as NodeJS.ProcessEnv), { reportStore: store });
  const port = await g.listen(0);
  let closing: Promise<void> | null = null;
  const close = () => (closing ??= g.close());
  cleanup.push(close);
  return { g: { ...g, close }, port };
}
async function twoPlayers(port: number) {
  const a = new Client(port); const b = new Client(port);
  const { w, token } = await a.hello('create', undefined, 'Test Reporter');
  await b.hello('join', w.t === 'welcome' ? w.code : '', 'Test Target');
  return { a, b, tokenA: token };
}
const rowsFor = async (reporterSeat: string) => (await pool.query('SELECT * FROM reports WHERE reporter_seat = $1', [reporterSeat])).rows;
function get(port: number, path: string, auth?: string) {
  return new Promise<{ status: number; body: string }>((ok, fail) => {
    const req = request({ host: '127.0.0.1', port, path, headers: auth ? { authorization: `Bearer ${auth}` } : {} }, (res) => {
      let body = ''; res.on('data', (d) => (body += d)); res.on('end', () => ok({ status: res.statusCode ?? 0, body }));
    });
    req.on('error', fail); req.end();
  });
}

// ---------------------------------------------------------------- tests
test('migration: creates the schema with the uniqueness constraint, and is repeatable', async () => {
  const first = await migrate(pool);
  assert.deepEqual(first, ['001_reports.sql']);
  assert.deepEqual(await migrate(pool), [], 'a second run applies nothing');
  const c = await pool.query(`SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conname = 'reports_submission_unique'`);
  assert.match(c.rows[0].def, /UNIQUE \(room_instance, reporter_seat, request_id\)/);
  const cols = (await pool.query(`SELECT column_name FROM information_schema.columns WHERE table_name = 'reports'`)).rows.map((r) => r.column_name);
  for (const banned of ['ip', 'ip_address', 'token', 'session_token', 'profile', 'device', 'audio', 'video', 'word']) assert.ok(!cols.includes(banned), `no ${banned} column`);
});

test('successful save: confirmed only after the row is committed, with minimal data', async () => {
  const store = new PgReports(pool, 30);
  const { port } = await startGame(store);
  const { a, b, tokenA } = await twoPlayers(port);
  const r = await a.report(b.id, 'harassment', 'rid-save-1');
  assert.ok(r.ok && r.code === 'saved');
  const rows = await rowsFor(a.id);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].reason, 'harassment');
  assert.equal(rows[0].reporter_name, 'Test Reporter');
  assert.equal(rows[0].target_name, 'Test Target');
  assert.equal(rows[0].request_id, 'rid-save-1');
  assert.ok(!JSON.stringify(rows[0]).includes(tokenA), 'the session token is not stored');
  assert.ok(!JSON.stringify(rows[0]).includes('127.0.0.1'), 'no address is stored');
});

test('duplicate retry: same submission saves one row, acknowledges again, and uses no extra quota', async () => {
  const store = new PgReports(pool, 30);
  const { port } = await startGame(store);
  const { a, b } = await twoPlayers(port);
  const r1 = await a.report(b.id, 'cheating', 'rid-dup-1');
  const r2 = await a.report(b.id, 'cheating', 'rid-dup-1');
  assert.ok(r1.ok && r2.ok, 'both answers confirm');
  assert.equal(r2.reason, 'cheating');
  assert.equal((await rowsFor(a.id)).length, 1, 'one row');
  for (let i = 2; i <= 5; i++) assert.ok((await a.report(b.id, 'spam', `rid-dup-${i}`)).ok, `report ${i} of 5 still allowed`);
  const over = await a.report(b.id, 'spam', 'rid-dup-6');
  assert.ok(!over.ok && over.code === 'limit', 'the quota counted the duplicate once');
  assert.equal((await rowsFor(a.id)).length, 5);
});

test('duplicate retry when the acknowledgment was lost: the database constraint answers, no second row', async () => {
  // the first write commits, but the store reports a failure (as if the answer from the database was lost)
  const real = new PgReports(pool, 30);
  let loseFirst = true;
  const store: ReportStore = {
    kind: 'postgres',
    async add(rec: ReportRecord): Promise<ReportWrite> { const w = await real.add(rec); if (loseFirst) { loseFirst = false; return { ok: false, error: 'storage' }; } return w; },
    list: (n) => real.list(n),
  };
  const { port } = await startGame(store);
  const { a, b } = await twoPlayers(port);
  const r1 = await a.report(b.id, 'other', 'rid-lost-1');
  assert.ok(!r1.ok && r1.retryable && r1.reason === 'other', 'player sees a retryable error with the reason kept');
  assert.equal((await rowsFor(a.id)).length, 1, 'the row did reach the database');
  const r2 = await a.report(b.id, 'other', 'rid-lost-1');
  assert.ok(r2.ok, 'the retry is confirmed');
  assert.equal((await rowsFor(a.id)).length, 1, 'still one row');
  assert.deepEqual(await real.add({ ...(await real.list(1))[0], at: new Date().toISOString() }), { ok: true, duplicate: true }, 'the store reports the duplicate');
});

test('storage failure and recovery: retryable error, reason kept, retry succeeds once storage is back', async () => {
  const store = new PgReports(pool, 30);
  const { port } = await startGame(store);
  const { a, b } = await twoPlayers(port);
  await pool.query('ALTER TABLE reports RENAME TO reports_offline');
  let r1;
  try {
    r1 = await a.report(b.id, 'inappropriate-camera', 'rid-fail-1');
  } finally {
    await pool.query('ALTER TABLE reports_offline RENAME TO reports');
  }
  assert.ok(!r1.ok && r1.retryable && r1.code === 'failed');
  assert.equal(r1.reason, 'inappropriate-camera', 'the chosen reason comes back so the card keeps it');
  assert.equal((await rowsFor(a.id)).length, 0, 'nothing saved');
  const r2 = await a.report(b.id, 'inappropriate-camera', 'rid-fail-1');
  assert.ok(r2.ok, 'retry with the same request id succeeds');
  assert.equal((await rowsFor(a.id)).length, 1);
});

test('unreachable database: the write fails quickly and retryably', async () => {
  const deadPool = createPool(`postgres://ig:ig-test@127.0.0.1:${await freePort()}/none`);
  const store = new PgReports(deadPool, 30);
  cleanup.push(() => store.close());
  const t0 = Date.now();
  const w = await store.add({ at: new Date().toISOString(), room: 'ABCDE', roomInstance: crypto.randomUUID(), requestId: 'x', reporter: { id: 'p1', name: 'A' }, target: { id: 'p2', name: 'B' }, reason: 'spam', details: '', recentChat: [] });
  assert.deepEqual(w, { ok: false, error: 'storage' });
  assert.ok(Date.now() - t0 < 7000, 'within the connection timeout');
});

test('retention: reports older than the window are deleted, newer ones kept', async () => {
  const store = new PgReports(pool, 30);
  cleanup.push(() => clearInterval((store as unknown as { timer: NodeJS.Timeout }).timer));
  const base = { room: 'RETEN', reporter: { id: 'ret-seat', name: 'Old' }, target: { id: 't', name: 'T' }, reason: 'spam', details: '', recentChat: [] };
  const inst = crypto.randomUUID();
  await store.add({ ...base, roomInstance: inst, requestId: 'old', at: new Date(Date.now() - 31 * 86400_000).toISOString() });
  await store.add({ ...base, roomInstance: inst, requestId: 'new', at: new Date(Date.now() - 29 * 86400_000).toISOString() });
  assert.equal(await store.prune(), 1);
  assert.deepEqual((await rowsFor('ret-seat')).map((r) => r.request_id), ['new']);
});

test('moderator access: /api/reports needs the token; reports survive a server restart', async () => {
  const store1 = new PgReports(createPool(url), 30);
  const s1 = await startGame(store1);
  const { a, b } = await twoPlayers(s1.port);
  assert.ok((await a.report(b.id, 'offensive-name', 'rid-restart-1')).ok);
  assert.equal((await get(s1.port, '/api/reports')).status, 404, 'no token: not found');
  assert.equal((await get(s1.port, '/api/reports', 'wrong-token')).status, 404, 'wrong token: not found');
  // restart: stop the server and its database pool, start a fresh one
  a.ws.terminate(); b.ws.terminate();
  await s1.g.close(); await store1.close();
  const store2 = new PgReports(createPool(url), 30);
  cleanup.push(() => store2.close());
  const s2 = await startGame(store2);
  const res = await get(s2.port, '/api/reports', ADMIN);
  assert.equal(res.status, 200);
  const found = (JSON.parse(res.body).reports as ReportRecord[]).filter((r) => r.requestId === 'rid-restart-1');
  assert.equal(found.length, 1, 'exactly one matching record after the restart');
  assert.equal(found[0].review?.status, 'open');
  const health = JSON.parse((await get(s2.port, '/api/health')).body);
  assert.equal(health.reportStore, 'postgres');
});
