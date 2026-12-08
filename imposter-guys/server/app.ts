import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { extname, isAbsolute, join, relative, resolve } from 'node:path';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { WebSocketServer, type WebSocket } from 'ws';
import { MAX_ONLINE_PLAYERS, type ServerMsg } from '../shared/types.ts';
import { parseClientMsg } from '../shared/validate.ts';
import { cleanText } from '../shared/words.ts';
import { loadConfig, type ServerConfig } from './config.ts';
import { Leaderboard } from './leaderboard.ts';
import { Gauge, TokenBucket, WindowCounter } from './limits.ts';
import { Reports, type ReportStore } from './reports.ts';
import { CLOSE, Room, type Member } from './room.ts';
import { Matchmaker, type QueueEntry } from './matchmaking.ts';
import { iceServersFor } from './turn.ts';

/** Identifies this server in /api/health, so clients can tell it apart from an HTML page. */
export const SERVICE = 'imposter-guys';

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.woff': 'font/woff', '.wasm': 'application/wasm',
  '.task': 'application/octet-stream', '.webmanifest': 'application/manifest+json', '.ico': 'image/x-icon',
};

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // no I or O

export interface GameServer {
  http: Server;
  config: ServerConfig;
  rooms: Map<string, Room>;
  listen(port?: number): Promise<number>;
  close(): Promise<void>;
}

/**
 * The whole game server: static site + JSON API + WebSocket game protocol.
 * `server/index.ts` starts it; the integration tests start their own instances.
 */
/** `reportStore` replaces the file store: PostgreSQL (server/index.ts sets it up when DATABASE_URL is set), or a test store. */
export function createGameServer(config: ServerConfig = loadConfig(), deps: { reportStore?: ReportStore } = {}): GameServer {
  const cfg = config;
  const L = cfg.limits;
  const DIST = resolve(cfg.staticDir);
  const rooms = new Map<string, Room>();
  const roomSerial = new WeakMap<Room, number>();
  let serial = 0;
  const leaderboard = new Leaderboard(resolve(cfg.dataDir, 'leaderboard.json'));
  const reports: ReportStore = deps.reportStore ?? new Reports(resolve(cfg.dataDir, 'reports.jsonl'), cfg.reports.retentionDays);

  // ---------------------------------------------------------------- metrics (no personal data)
  const loop = monitorEventLoopDelay({ resolution: 10 });
  loop.enable();
  const stats = { bytesOut: 0, messagesIn: 0, dropped: 0, rejectedConnections: 0, connections: 0 };

  // ---------------------------------------------------------------- per-IP limits
  const perIp = new Gauge();
  const unauthenticated = new Gauge();
  const creates = new WindowCounter(L.roomCreatesPerWindow, L.windowMs);
  const joins = new WindowCounter(L.joinAttemptsPerWindow, L.windowMs);
  const failedJoins = new WindowCounter(L.failedJoinsPerWindow, L.windowMs);
  const sweeper = setInterval(() => { creates.sweep(); joins.sweep(); failedJoins.sweep(); }, 60_000);
  sweeper.unref();

  /** Client address, taking `trustProxyHops` reverse proxies (which append to X-Forwarded-For) into account. */
  function clientIp(req: IncomingMessage): string {
    const fwd = String(req.headers['x-forwarded-for'] ?? '').split(',').map((s) => s.trim()).filter(Boolean);
    if (cfg.trustProxyHops > 0 && fwd.length) return fwd[Math.max(0, fwd.length - cfg.trustProxyHops)];
    return req.socket.remoteAddress ?? 'unknown';
  }

  function originAllowed(req: IncomingMessage): boolean {
    const origin = req.headers.origin;
    if (!origin) return true; // not a browser (browsers always send Origin on WebSocket upgrades)
    if (!cfg.allowedOrigins.length) return true; // unset: development / single-origin hosting
    if (cfg.allowedOrigins.includes(origin)) return true;
    try { return new URL(origin).host === req.headers.host; } catch { return false; } // same origin
  }

  const newCode = (): string => {
    for (;;) {
      let c = '';
      for (let i = 0; i < 5; i++) c += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
      if (!rooms.has(c)) return c;
    }
  };

  // ---------------------------------------------------------------- HTTP
  const json = (res: ServerResponse, status: number, body: unknown) => {
    res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end(JSON.stringify(body));
  };
  const bearer = (req: IncomingMessage) => String(req.headers.authorization ?? '').replace(/^Bearer\s+/i, '');

  function handleHttp(req: IncomingMessage, res: ServerResponse) {
    res.setHeader('x-content-type-options', 'nosniff');
    let pathname: string;
    try {
      pathname = new URL(req.url ?? '/', 'http://x').pathname;
      pathname = decodeURIComponent(pathname);
      if (pathname.includes('\0')) throw new Error('nul');
    } catch {
      res.writeHead(400, { 'content-type': 'text/plain' });
      return res.end('Bad request');
    }
    if (pathname.startsWith('/api/')) {
      res.setHeader('access-control-allow-origin', '*');
      if (pathname === '/api/health') return json(res, 200, { ok: true, service: SERVICE, rooms: rooms.size, reportStore: reports.kind ?? 'custom', release: cfg.release || undefined, matchmaking: cfg.matchmaking.enabled, instantPublic: true });
      if (pathname === '/api/rooms') {
        const listed = cfg.matchmaking.enabled ? [...rooms.values()].filter(r => r.isPublic && !matchmaker.isPublic(r) && r.members.some(m => m.connected)) : [];
        return json(res, 200, { rooms: listed.map(r => {
          const host = r.get(r.hostId);
          return { code: r.code, host: host?.name, color: host?.look.color, players: r.members.length, max: MAX_ONLINE_PLAYERS, status: r.phase };
        }) });
      }
      if (pathname === '/api/leaderboard') {
        return json(res, 200, cfg.leaderboardEnabled ? { enabled: true, rows: leaderboard.top(50) } : { enabled: false, rows: [] });
      }
      if (pathname === '/api/reports' && cfg.reports.adminToken && bearer(req) === cfg.reports.adminToken) {
        void Promise.resolve(reports.list()).then((list) => json(res, 200, { reports: list }), () => json(res, 500, { error: 'reports unavailable' }));
        return;
      }
      if (pathname === '/api/metrics' && cfg.metricsToken && bearer(req) === cfg.metricsToken) {
        const mem = process.memoryUsage();
        let players = 0;
        for (const r of rooms.values()) players += r.members.length;
        return json(res, 200, {
          rooms: rooms.size, players, ...stats,
          matchmaking: matchmaker.snapshot(),
          eventLoopLagMs: { mean: loop.mean / 1e6, p99: loop.percentile(99) / 1e6, max: loop.max / 1e6 },
          memoryMb: { rss: mem.rss / 1048576, heapUsed: mem.heapUsed / 1048576 },
        });
      }
      res.writeHead(404);
      return res.end();
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, { allow: 'GET, HEAD' }); return res.end(); }
    // static files with SPA fallback; the resolved path must stay inside the static root
    let file = resolve(DIST, `.${pathname}`);
    const rel = relative(DIST, file);
    if (rel.startsWith('..') || isAbsolute(rel)) { res.writeHead(403); return res.end(); }
    if (!existsSync(file) || statSync(file).isDirectory()) file = join(DIST, 'index.html');
    if (!existsSync(file)) { res.writeHead(404); return res.end('Build the client first: npm run build'); }
    const ext = extname(file);
    // send the pre-compressed copy made at build time (scripts/compress.mjs) when the browser accepts it
    const accept = String(req.headers['accept-encoding'] ?? '');
    const enc = /\bbr\b/.test(accept) && existsSync(`${file}.br`) ? 'br' : /\bgzip\b/.test(accept) && existsSync(`${file}.gz`) ? 'gzip' : null;
    const body = enc ? `${file}.${enc === 'br' ? 'br' : 'gz'}` : file;
    const immutable = file.startsWith(join(DIST, 'assets')) || file.startsWith(join(DIST, 'mediapipe'));
    res.writeHead(200, {
      'content-type': MIME[ext] ?? 'application/octet-stream',
      'content-length': statSync(body).size,
      'cache-control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
      vary: 'accept-encoding',
      ...(enc ? { 'content-encoding': enc } : {}),
    });
    if (req.method === 'HEAD') return res.end();
    createReadStream(body).pipe(res);
  }

  const http = createServer((req, res) => {
    try { handleHttp(req, res); } catch (e) {
      console.error('http error:', (e as Error).message);
      if (!res.headersSent) res.writeHead(500);
      res.end();
    }
  });

  // ---------------------------------------------------------------- rooms and Play Now
  function makeRoom(): Room {
    const r = new Room(newCode(), {
      onEmpty: (x) => { rooms.delete(x.code); matchmaker.roomClosed(x); },
      onDropped: (x) => { if (x.isPublic) matchmaker.stats.publicDropped++; },
      onResult: (x, result, members) => {
        if (x.isPublic) matchmaker.stats.publicGamesCompleted++; else matchmaker.stats.privateGamesCompleted++;
        if (cfg.leaderboardEnabled) leaderboard.record(result, members, `${roomSerial.get(x)}:${x.round}`);
      },
      onReport: (x, rep) => reports.add({
        at: new Date().toISOString(), room: x.code, roomInstance: x.instance, requestId: rep.requestId,
        reporter: { id: rep.reporter.id, name: rep.reporter.name }, target: { id: rep.target.id, name: rep.target.name },
        reason: rep.reason, details: rep.details, recentChat: rep.recentChat,
      }),
      timeScale: cfg.timeScale,
      dropLobbyMs: 20_000 * cfg.timeScale,
      dropGameMs: 60_000 * cfg.timeScale,
    });
    roomSerial.set(r, ++serial);
    rooms.set(r.code, r);
    return r;
  }
  const matchmaker = new Matchmaker(cfg.matchmaking, () => { const r = makeRoom(); r.isPublic = true; return r; });

  // ---------------------------------------------------------------- WebSocket game protocol
  const wss = new WebSocketServer({
    server: http,
    path: '/ws',
    maxPayload: L.maxPayloadBytes,
    verifyClient: (info, done) => {
      const ip = clientIp(info.req);
      if (!originAllowed(info.req)) { stats.rejectedConnections++; return done(false, 403, 'Origin not allowed'); }
      if (perIp.get(ip) >= L.connectionsPerIp || unauthenticated.get(ip) >= L.unauthenticatedPerIp) {
        stats.rejectedConnections++;
        return done(false, 429, 'Too many connections');
      }
      done(true);
    },
  });

  wss.on('connection', (ws: WebSocket, req: IncomingMessage) => {
    const ip = clientIp(req);
    perIp.inc(ip);
    unauthenticated.inc(ip);
    stats.connections++;
    let authed = false;
    let room: Room | null = null;
    let me: Member | null = null;
    /** this socket's Play Now queue entry while it waits */
    let queued: QueueEntry | null = null;
    let alive = true;
    let floods = 0;
    const bucket = new TokenBucket(L.messagesPerSecond, L.messageBurst);

    const send = (m: ServerMsg) => {
      if (ws.readyState !== ws.OPEN) return;
      // a slow or stalled client must not make the server hold unbounded output for it
      if (ws.bufferedAmount > L.maxBufferedBytes) { ws.terminate(); return; }
      const data = JSON.stringify(m);
      stats.bytesOut += data.length;
      ws.send(data);
    };
    const close = (code: number, reason: string) => {
      room = null;
      me = null;
      // let the 'bye' message flush, then close
      setTimeout(() => { if (ws.readyState === ws.OPEN) ws.close(code, reason); }, 50);
    };
    const markAuthed = () => { if (!authed) { authed = true; unauthenticated.dec(ip); } };

    const helloTimer = setTimeout(() => { if (!authed) ws.close(1008, 'join timeout'); }, L.helloTimeoutMs);

    ws.on('pong', () => { alive = true; });
    const beat = setInterval(() => {
      if (!alive) return ws.terminate();
      alive = false;
      ws.ping();
    }, 10_000);

    ws.on('message', (raw, isBinary) => {
      stats.messagesIn++;
      if (isBinary) return;
      if (!bucket.take()) {
        stats.dropped++;
        if (++floods > 200) ws.close(1008, 'too many messages');
        return;
      }
      let parsed: unknown;
      try { parsed = JSON.parse(String(raw)); } catch { return; }
      const msg = parseClientMsg(parsed);
      if (!msg) { stats.dropped++; return; }

      if (msg.t === 'hello') {
        if (room) return;
        const refuse = (code: string, text: string) => send({ t: 'error', code, msg: text });
        const seat = (target: Room): boolean => {
          const returning = target.isPublic && target.members.some((x) => x.token === msg.token && !x.connected);
          const joined = target.join({ token: msg.token, profile: cleanText(msg.profile, 128), name: msg.name, look: msg.look }, send, close);
          if ('error' in joined) {
            if (!target.members.length) rooms.delete(target.code);
            refuse(joined.error, joined.msg);
            return false;
          }
          if (queued) { matchmaker.cancel(msg.token, queued); queued = null; }
          if (returning) matchmaker.stats.publicReconnects++;
          room = target;
          me = joined;
          markAuthed();
          clearTimeout(helloTimer);
          send({ t: 'welcome', id: me.id, code: room.code, ice: iceServersFor(cfg.turn) });
          send({ t: 'state', s: room.viewFor(me) });
          return true;
        };
        if (msg.action === 'queue') {
          if (!joins.take(ip)) return refuse('limit', 'Too many join attempts from your network. Please wait a few minutes.');
          // a different tab token on this socket: drop the old entry; the same token keeps its place
          if (queued && queued.token !== msg.token) matchmaker.cancel(queued.token, queued);
          const entry: QueueEntry = { token: msg.token, profile: cleanText(msg.profile, 128), name: msg.name, look: msg.look, send, assign: (r) => seat(r) };
          queued = entry;
          const res = matchmaker.enqueue(entry);
          if (res.kind === 'disabled') { queued = null; return refuse('mm-off', "Play Now isn't open yet. Create a room or join one with a code."); }
          if (res.kind === 'full') { queued = null; return refuse('mm-full', 'Play Now is full right now. Please try again in a few minutes, or create a room and invite friends.'); }
          if (res.kind === 'seated') { queued = null; seat(res.room); return; }
          // waiting: keep this connection open without the join timeout
          markAuthed();
          clearTimeout(helloTimer);
          return;
        }
        let target: Room | undefined;
        if (msg.action === 'create') {
          if (msg.listed && !cfg.matchmaking.enabled) return refuse('mm-off', 'Public rooms are unavailable.');
          if (msg.listed && msg.autoJoin) {
            if (!joins.take(ip)) return refuse('limit', 'Too many join attempts. Please try again later.');
            const open = [...rooms.values()].find(r => r.isPublic && !matchmaker.isPublic(r) && r.phase === 'lobby' && r.members.length < MAX_ONLINE_PLAYERS && r.members.some(m => m.connected));
            if (open) { seat(open); return; }
          }
          if (!creates.take(ip)) return refuse('limit', 'Too many new rooms from your network. Please wait a few minutes.');
          if (rooms.size >= L.maxRooms) return refuse('busy', 'The game is very busy right now. Please try again in a few minutes.');
          const r = makeRoom();
          r.isPublic = msg.listed === true;
          if (msg.settings) r.handleSettings(msg.settings);
          target = r;
        } else {
          if (failedJoins.exhausted(ip)) return refuse('limit', 'Too many wrong room codes. Please wait a few minutes.');
          if (!joins.take(ip)) return refuse('limit', 'Too many join attempts from your network. Please wait a few minutes.');
          target = rooms.get(cleanText(msg.code, 8).toUpperCase());
          // a Play Now room only admits the players it was made for (same answer as a wrong code)
          if (!target || !matchmaker.mayJoin(target, msg.token)) {
            failedJoins.take(ip);
            return refuse('noroom', "We couldn't find that room. Check the code and try again.");
          }
        }
        seat(target);
        return;
      }
      if (!room || !me) {
        if (queued && msg.t === 'leave') { matchmaker.cancel(queued.token, queued, 'cancel'); queued = null; }
        return;
      }
      // the seat may have been taken over by a newer socket, or the player removed: this socket is revoked
      if (!room.owns(me, send)) {
        room = null;
        me = null;
        ws.close(CLOSE.revoked, 'revoked');
        return;
      }
      try { room.handle(me, msg); } catch (e) { console.error('room error:', (e as Error).message); }
      if (msg.t === 'leave') { room = null; me = null; }
    });

    ws.on('close', () => {
      clearInterval(beat);
      clearTimeout(helloTimer);
      perIp.dec(ip);
      if (!authed) unauthenticated.dec(ip);
      stats.connections--;
      if (queued) { matchmaker.cancel(queued.token, queued, 'disconnect'); queued = null; }
      if (room?.isPublic && me && room.owns(me, send)) matchmaker.stats.publicDisconnects++;
      // only the socket that still owns the seat can mark it disconnected (Room.disconnect checks this)
      if (room && me) room.disconnect(me, send);
    });
    ws.on('error', () => { /* 'close' follows */ });
  });

  return {
    http,
    config: cfg,
    rooms,
    listen: (port = cfg.port) => new Promise((ok) => http.listen(port, () => {
      const a = http.address();
      ok(typeof a === 'object' && a ? a.port : port);
    })),
    close: () => new Promise((ok) => {
      clearInterval(sweeper);
      loop.disable();
      for (const c of wss.clients) c.terminate();
      wss.close(() => {
        http.close(() => {
          leaderboard.flush();
          // a store passed in by the caller is the caller's to close
          void Promise.resolve(deps.reportStore ? undefined : reports.close?.()).finally(() => ok());
        });
        http.closeAllConnections();
      });
    }),
  };
}
