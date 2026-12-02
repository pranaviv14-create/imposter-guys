/**
 * Every server setting, read once from the environment. All limits have safe defaults so
 * `npm start` and local development work with no configuration at all.
 * See README.md ("Server configuration") for what each one does.
 */
const num = (v: string | undefined, d: number) => (v !== undefined && v !== '' && Number.isFinite(Number(v)) ? Number(v) : d);
const list = (v: string | undefined) => (v ?? '').split(',').map((x) => x.trim()).filter(Boolean);
const flag = (v: string | undefined) => v === '1' || v === 'true' || v === 'yes';

export interface ServerConfig {
  port: number;
  staticDir: string;
  dataDir: string;
  /** browser origins allowed to open the game WebSocket; empty = allow any (development) */
  allowedOrigins: string[];
  /** how many proxies sit in front of the server (Render/most hosts: 1); 0 = use the socket address */
  trustProxyHops: number;
  timeScale: number;
  limits: {
    maxPayloadBytes: number;
    /** close a socket whose unsent output grows beyond this (slow or stalled client) */
    maxBufferedBytes: number;
    /** open connections per IP, and connections per IP that have not joined a room yet */
    connectionsPerIp: number;
    unauthenticatedPerIp: number;
    /** a connection must join or create a room within this time */
    helloTimeoutMs: number;
    /** per IP, per window */
    roomCreatesPerWindow: number;
    joinAttemptsPerWindow: number;
    failedJoinsPerWindow: number;
    windowMs: number;
    maxRooms: number;
    /** per socket: sustained messages per second and burst size */
    messagesPerSecond: number;
    messageBurst: number;
  };
  turn: {
    /** coturn-style REST credentials: shared secret + TURN URLs; credentials expire after ttlSeconds */
    secret: string;
    urls: string[];
    ttlSeconds: number;
    /** legacy static credentials (TURN_URL/TURN_USER/TURN_PASS) — prefer TURN_SECRET */
    staticUrl: string;
    staticUser: string;
    staticPass: string;
    /** full ICE server list as JSON (overrides everything above) */
    iceJson: string;
  };
  leaderboardEnabled: boolean;
  reports: { retentionDays: number; adminToken: string };
  metricsToken: string;
  /** PostgreSQL for durable reports; empty = the local file store */
  databaseUrl: string;
  /** 'require' (TLS, no certificate check), 'verify' (TLS + certificate check) or '' (as the URL says) */
  databaseSsl: string;
  /** the deployed git revision, shown in /api/health so staging and production can be told apart */
  release: string;
  /** Play Now (public matchmaking). Off unless MATCHMAKING_ENABLED is set. */
  matchmaking: { enabled: boolean; roomSize: number; cap: number };
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): ServerConfig {
  const scale = num(env.TIMER_SCALE, 1) || 1;
  return {
    port: num(env.PORT, 8787),
    staticDir: env.STATIC_DIR ?? 'dist',
    dataDir: env.DATA_DIR ?? 'data',
    allowedOrigins: list(env.ALLOWED_ORIGINS).map((o) => o.replace(/\/+$/, '')),
    trustProxyHops: num(env.TRUST_PROXY_HOPS, 1),
    timeScale: scale,
    limits: {
      maxPayloadBytes: num(env.MAX_PAYLOAD_BYTES, 32 * 1024),
      maxBufferedBytes: num(env.MAX_BUFFERED_BYTES, 2 * 1024 * 1024),
      connectionsPerIp: num(env.MAX_CONNECTIONS_PER_IP, 40),
      unauthenticatedPerIp: num(env.MAX_UNAUTHENTICATED_PER_IP, 15),
      helloTimeoutMs: num(env.HELLO_TIMEOUT_MS, 15_000),
      roomCreatesPerWindow: num(env.ROOM_CREATES_PER_WINDOW, 10),
      joinAttemptsPerWindow: num(env.JOIN_ATTEMPTS_PER_WINDOW, 120),
      failedJoinsPerWindow: num(env.FAILED_JOINS_PER_WINDOW, 20),
      windowMs: num(env.RATE_WINDOW_MS, 10 * 60_000),
      maxRooms: num(env.MAX_ROOMS, 2000),
      messagesPerSecond: num(env.MESSAGES_PER_SECOND, 40),
      messageBurst: num(env.MESSAGE_BURST, 400),
    },
    turn: {
      secret: env.TURN_SECRET ?? '',
      urls: list(env.TURN_URLS),
      ttlSeconds: num(env.TURN_TTL_SECONDS, 3600),
      staticUrl: env.TURN_URL ?? '',
      staticUser: env.TURN_USER ?? '',
      staticPass: env.TURN_PASS ?? '',
      iceJson: env.ICE_SERVERS ?? '',
    },
    leaderboardEnabled: flag(env.LEADERBOARD_ENABLED),
    reports: { retentionDays: num(env.REPORT_RETENTION_DAYS, 30), adminToken: env.REPORTS_ADMIN_TOKEN ?? '' },
    metricsToken: env.METRICS_TOKEN ?? '',
    databaseUrl: env.DATABASE_URL ?? '',
    databaseSsl: env.DATABASE_SSL ?? '',
    // Render sets RENDER_GIT_COMMIT on every deploy
    release: (env.RELEASE ?? env.RENDER_GIT_COMMIT ?? '').slice(0, 12),
    matchmaking: {
      enabled: flag(env.MATCHMAKING_ENABLED),
      roomSize: Math.min(15, Math.max(2, num(env.MATCHMAKING_ROOM_SIZE, 4))),
      cap: Math.max(1, num(env.MATCHMAKING_MAX_PLAYERS, 40)),
    },
  };
}
