import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, resolve } from 'node:path';
import { WebSocketServer, type WebSocket } from 'ws';
import type { ClientMsg, RTCIceServerLike, ServerMsg } from '../shared/types.ts';
import { cleanText } from '../shared/words.ts';
import { Leaderboard } from './leaderboard.ts';
import { Room, type Member } from './room.ts';

const PORT = Number(process.env.PORT ?? 8787);
const DIST = resolve(process.env.STATIC_DIR ?? 'dist');
const leaderboard = new Leaderboard(resolve(process.env.DATA_DIR ?? 'data', 'leaderboard.json'));
const rooms = new Map<string, Room>();

/** ICE servers are handed to players only after they join a room. Add TURN via env — never in frontend code. */
function iceServers(): RTCIceServerLike[] {
  if (process.env.ICE_SERVERS) {
    try { return JSON.parse(process.env.ICE_SERVERS); } catch { console.error('ICE_SERVERS is not valid JSON'); }
  }
  const list: RTCIceServerLike[] = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }];
  if (process.env.TURN_URL) list.push({ urls: process.env.TURN_URL, username: process.env.TURN_USER, credential: process.env.TURN_PASS });
  return list;
}

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // no I or O
function newCode(): string {
  for (;;) {
    let c = '';
    for (let i = 0; i < 5; i++) c += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
    if (!rooms.has(c)) return c;
  }
}

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.woff': 'font/woff', '.wasm': 'application/wasm',
  '.task': 'application/octet-stream', '.webmanifest': 'application/manifest+json', '.ico': 'image/x-icon',
};

const server = createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://x');
  if (url.pathname.startsWith('/api/')) res.setHeader('access-control-allow-origin', '*');
  if (url.pathname === '/api/health') {
    res.setHeader('cache-control', 'no-store');
    res.writeHead(200, { 'content-type': 'application/json' });
    return res.end(JSON.stringify({ ok: true, rooms: rooms.size }));
  }
  if (url.pathname === '/api/leaderboard') {
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    return res.end(JSON.stringify({ rows: leaderboard.top(50) }));
  }
  if (url.pathname.startsWith('/api/')) { res.writeHead(404); return res.end(); }
  // static files with SPA fallback
  let file = normalize(join(DIST, decodeURIComponent(url.pathname)));
  if (!file.startsWith(DIST)) { res.writeHead(403); return res.end(); }
  if (!existsSync(file) || statSync(file).isDirectory()) file = join(DIST, 'index.html');
  if (!existsSync(file)) { res.writeHead(404); return res.end('Build the client first: npm run build'); }
  const ext = extname(file);
  // send the pre-compressed copy made at build time (scripts/compress.mjs) when the browser accepts it
  const accept = String(req.headers['accept-encoding'] ?? '');
  const enc = /\bbr\b/.test(accept) && existsSync(`${file}.br`) ? 'br' : /\bgzip\b/.test(accept) && existsSync(`${file}.gz`) ? 'gzip' : null;
  const body = enc ? `${file}.${enc === 'br' ? 'br' : 'gz'}` : file;
  const immutable = file.includes(join(DIST, 'assets')) || file.includes(join(DIST, 'mediapipe'));
  res.writeHead(200, {
    'content-type': MIME[ext] ?? 'application/octet-stream',
    'content-length': statSync(body).size,
    'cache-control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
    vary: 'accept-encoding',
    ...(enc ? { 'content-encoding': enc } : {}),
  });
  if (req.method === 'HEAD') return res.end();
  createReadStream(body).pipe(res);
});

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 64 * 1024 });

wss.on('connection', (ws: WebSocket) => {
  let room: Room | null = null;
  let me: Member | null = null;
  let alive = true;
  let budget = 60; // simple flood guard, refilled by the heartbeat
  const send = (m: ServerMsg) => { if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(m)); };

  ws.on('pong', () => { alive = true; });
  const beat = setInterval(() => {
    budget = 60;
    if (!alive) return ws.terminate();
    alive = false;
    ws.ping();
  }, 10_000);

  ws.on('message', (raw) => {
    if (--budget < 0) return;
    let msg: ClientMsg;
    try { msg = JSON.parse(String(raw)); } catch { return; }
    if (!msg || typeof msg !== 'object' || typeof msg.t !== 'string') return;

    if (msg.t === 'hello') {
      if (room) return;
      const token = cleanText(msg.token, 64);
      if (token.length < 16) return send({ t: 'error', code: 'auth', msg: 'Bad session.' });
      let target: Room | undefined;
      if (msg.action === 'create') {
        target = new Room(newCode(), {
          onEmpty: (r) => rooms.delete(r.code),
          onResult: (_r, result, members) => leaderboard.record(result, members),
          timeScale: Number(process.env.TIMER_SCALE) || 1,
          dropLobbyMs: 20_000 * (Number(process.env.TIMER_SCALE) || 1),
          dropGameMs: 60_000 * (Number(process.env.TIMER_SCALE) || 1),
        });
        rooms.set(target.code, target);
      } else {
        target = rooms.get(cleanText(msg.code, 8).toUpperCase());
        if (!target) return send({ t: 'error', code: 'noroom', msg: "We couldn't find that room. Check the code and try again." });
      }
      const joined = target.join({ token, profile: cleanText(msg.profile, 64), name: msg.name, look: msg.look }, send);
      if ('error' in joined) return send({ t: 'error', code: joined.error, msg: joined.msg });
      room = target;
      me = joined;
      send({ t: 'welcome', id: me.id, code: room.code, ice: iceServers() });
      send({ t: 'state', s: room.viewFor(me) });
      return;
    }
    if (!room || !me) return;
    try { room.handle(me, msg); } catch (e) { console.error('room error', e); }
    if (msg.t === 'leave') { room = null; me = null; }
  });

  ws.on('close', () => {
    clearInterval(beat);
    if (room && me) room.disconnect(me, send);
  });
});

server.listen(PORT, () => console.log(`IMPOSTER GUYS server on http://localhost:${PORT}`));
process.on('SIGTERM', () => { leaderboard.flush(); process.exit(0); });
process.on('SIGINT', () => { leaderboard.flush(); process.exit(0); });
