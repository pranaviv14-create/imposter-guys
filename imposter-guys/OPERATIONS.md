# Operating Imposter Guys

How to run the game server safely: settings, moderation, the leaderboard, capacity testing,
and what still has to happen before rooms are opened to the public.

## Staging setup

Two services: the game server (Render) and the website (Vercel). Use your own staging addresses;
the ones below are examples of the exact form required.

**Game server (Render).** Create it from the Blueprint (Blueprint Path `imposter-guys/render.yaml`),
or by hand with Root Directory `imposter-guys`. Then set, under Environment:

| Variable | Value |
| --- | --- |
| `NODE_VERSION` | `24` |
| `ALLOWED_ORIGINS` | the website's exact origin: scheme + host, no path, no trailing slash, e.g. `https://imposter-guys-staging.vercel.app` (comma-separate several, e.g. a preview domain) |
| `TRUST_PROXY_HOPS` | `1` |
| `LEADERBOARD_ENABLED` | `0` |
| `REPORTS_ADMIN_TOKEN` | a long random string (to read reports) |
| `DATABASE_URL` | the staging Postgres connection string (its **own** database, never production's). Internal address on the same host network, or add `?sslmode=require` |
| `TURN_SECRET`, `TURN_URLS` | optional, from your TURN provider |

Check it: `https://YOUR-STAGING-SERVER/api/health` must return `{"ok":true,"service":"imposter-guys",...}`.

**Website (Vercel).** Root Directory `imposter-guys`, and the environment variable:

| Variable | Value |
| --- | --- |
| `VITE_SERVER_URL` | the staging game server's HTTPS address, no trailing slash, e.g. `https://imposter-guys-staging.onrender.com` |

`VITE_SERVER_URL` is built into the site, so redeploy the website after changing it. The two values
must match each other. If `ALLOWED_ORIGINS` does not contain the website's origin exactly, the
browser's game connection is refused. If `VITE_SERVER_URL` is wrong, the site keeps showing
"Waking up the game server".

Before pointing real players at it, run the smoke test against staging:
`SMOKE_URL=https://imposter-guys-staging.onrender.com npm run smoke`.

## Server configuration

Every setting is an environment variable with a safe default (`server/config.ts`), so
`npm start` and `npm run dev` need none of them.

| Variable | Default | What it does |
| --- | --- | --- |
| `PORT` | `8787` | HTTP + WebSocket port |
| `ALLOWED_ORIGINS` | *(empty = any)* | Comma-separated browser origins allowed to open game connections, e.g. `https://imposter-guys.vercel.app`. Same-origin is always allowed. **Set this in production.** |
| `TRUST_PROXY_HOPS` | `1` | Reverse proxies in front of the server (Render: 1). Used to find the real client address for per-network limits. `0` = use the socket address. |
| `MAX_CONNECTIONS_PER_IP` | `40` | Open game connections per network address |
| `MAX_UNAUTHENTICATED_PER_IP` | `15` | Connections per address that have not joined a room yet |
| `HELLO_TIMEOUT_MS` | `15000` | A connection must join or create a room within this time |
| `ROOM_CREATES_PER_WINDOW` | `10` | New rooms per address per window |
| `JOIN_ATTEMPTS_PER_WINDOW` | `120` | Join attempts (including reconnects) per address per window |
| `FAILED_JOINS_PER_WINDOW` | `20` | Wrong room codes per address per window (stops code guessing) |
| `RATE_WINDOW_MS` | `600000` | The window for the three limits above (10 minutes) |
| `MAX_ROOMS` | `2000` | Rooms open at once on this server |
| `MESSAGES_PER_SECOND` / `MESSAGE_BURST` | `40` / `400` | Per-connection message rate (token bucket). Video/voice setup is bursty, so the burst is generous. |
| `MAX_PAYLOAD_BYTES` | `32768` | Largest single message |
| `MAX_BUFFERED_BYTES` | `2097152` | A connection whose unsent output exceeds this (slow or stalled client) is closed |
| `TURN_SECRET`, `TURN_URLS`, `TURN_TTL_SECONDS` | — | Short-lived TURN credentials (see README, TURN) |
| `LEADERBOARD_ENABLED` | off | Public online rankings (see below) |
| `REPORTS_ADMIN_TOKEN` | — | Enables `GET /api/reports` for moderators |
| `REPORT_RETENTION_DAYS` | `30` | Reports older than this are deleted |
| `METRICS_TOKEN` | — | Enables `GET /api/metrics` (capacity tests) |
| `DATABASE_URL` | — | PostgreSQL for durable reports. Unset = the local file store (development only). The server applies pending migrations on start. |
| `DATABASE_SSL` | *(as the URL says)* | `require` = TLS without certificate check, `verify` = TLS with check |
| `RELEASE` | `RENDER_GIT_COMMIT` | Revision shown in `/api/health` (`release`), so staging and production builds can be compared |
| `DATA_DIR` | `data` | Where the local report file (and the opt-in leaderboard) are written |

Several people sharing one home or school network share one address, so keep the per-address
limits generous. The defaults allow a full 15-player room on one Wi-Fi with room to spare.

What the server checks on every message: the message shape and every field type against
`shared/validate.ts` (including the first join/create message and all WebRTC signalling), field
lengths, the per-connection rate, and that the connection still owns its seat. A seat taken over
by another tab, or a player removed by the host, has its old connection closed. Anything it
still sends is ignored. The server never logs session tokens, ICE credentials or message contents.

## Moderation

In a room, tap a player (in the lobby, between games, or during play) to open their card:

- **Mute:** you stop hearing their voice. Only you are affected.
- **Block:** muted, their chat is hidden, and their camera face is replaced by the cartoon face. Only you are affected.
- **Report:** pick a reason. The report goes to the server's report log (below). At most 5 reports per player per room.
- **Remove (host only):** the player is disconnected, and their seat and device cannot rejoin this room.

### Limits of anonymous enforcement

Players have no accounts. "Seat" is a per-tab secret, and "device" is a secret kept in the
browser's storage. Someone who is removed can get back in by opening a private window or
clearing site data, which creates a new seat and device. Removal therefore stops casual
re-entry, not a determined person. A ban across rooms would need sign-in. Public matchmaking
stays **disabled** until there is at least sign-in or another durable identity, plus moderators
able to act on reports.

### Where reports go and what is kept

With `DATABASE_URL` set, reports go to the `reports` table in PostgreSQL
(`migrations/001_reports.sql`). Without it they go to `DATA_DIR/reports.jsonl`, which is for local
development only: free hosts wipe it on every redeploy or restart. `/api/health` says which one is
in use (`"reportStore": "postgres"` or `"file"`).

Each report keeps:

- time, room code, and a room instance id (room codes are reused; the instance id is not)
- reporter and reported player: in-room seat id and display name
- reason, optional short note (up to 200 characters)
- the reported player's last 5 chat lines, as context
- the submission's request id, and the review fields (status, owner, time, note)

Not kept: IP addresses, session tokens, device secrets, audio, video, the secret word.
Reports older than `REPORT_RETENTION_DAYS` (default 30) are deleted when the server starts and
once a day.

**One row per submission.** The database enforces `UNIQUE (room_instance, reporter_seat,
request_id)`. A retry of a report that was already saved (for example because the confirmation
was lost on the way to the player) lands on the existing row: the player gets the success answer
again, no second row is written and no extra quota is used.

### Database setup and migrations

The schema lives in `migrations/NNN_name.sql`, applied in order and recorded in
`schema_migrations`. Applying them is repeatable: already applied files are skipped, and a lock
stops two servers from migrating at once.

- The server applies pending migrations on start when `DATABASE_URL` is set, and refuses to start if
  a migration fails (rather than silently losing reports).
- By hand: `DATABASE_URL=... npm run db -- migrate` (after `npm run build`), or
  `DATABASE_URL=... npx tsx server/db-cli.ts migrate` in a development checkout.

### Reviewing reports

Review owner: **MODERATOR_NAME (to be named)**. They check open reports at least once a day.

1. **Read open reports.** With database access:
   ```bash
   DATABASE_URL=... npm run db -- list
   ```
   or over HTTP with the moderator token (without the token the endpoint answers 404):
   ```bash
   curl -H "Authorization: Bearer $REPORTS_ADMIN_TOKEN" https://YOUR-SERVER/api/reports
   ```
2. **Take one.** Assigning sets the owner and moves the report from `open` to `in_review`:
   ```bash
   npm run db -- assign <id> "MODERATOR_NAME"
   ```
3. **Close it** as `actioned` (you did something: warned, removed, escalated) or `dismissed`,
   with a short note (up to 500 characters, no personal data):
   ```bash
   npm run db -- close <id> actioned "removed offensive name"
   ```
4. **Expired records** are deleted automatically after `REPORT_RETENTION_DAYS`. To delete them now:
   ```bash
   npm run db -- prune
   ```
   Retention applies to every report, whatever its review status, so act on reports within the window.

Keep the moderator token and database credentials in the host's secret settings, never in chat,
tickets or logs. Keep report contents out of test logs: the tests and `tests/report-flow.mjs` only
print counts.

**A report is confirmed only after it is saved.** The player sees "Thanks, your report was sent"
only once the store has confirmed the write. If saving fails they get "couldn't be sent" with a
Retry button, and their chosen reason stays selected. A failed attempt does not count towards
the 5 reports per player per room. Each player gets at most 10 attempts per room, saved or not,
so repeated failures can't hammer storage. A database that can't be reached fails the write
within about 5 seconds.

**Each report submission has a request id**, which a retry reuses, and the server echoes it in
its answer. Within a live room:
- If the report was already saved, a retry gets the saved answer again: nothing is written and no quota is used.
- If it is still being written, a retry starts no second write.
- If the write failed, retrying writes again, within the attempt limit. If the "failed" write had in
  fact reached the database, the unique constraint turns the retry into an acknowledgment.

The server remembers the last 20 ids per player, for as long as the room exists. In the
browser, the reason buttons are disabled while the connection is down. If the connection
drops before an answer arrives, or no answer comes within 15 seconds, the card keeps the
chosen reason and offers Retry once the connection is back. If the reported player has left,
the answer says so and the card stops waiting.

**Tests.** `npm test` includes `tests/reports-pg.test.ts` (migration, save, duplicate retry, lost
acknowledgment, storage failure and recovery, retention, authenticated retrieval, restart). It
starts a private PostgreSQL with `embedded-postgres`, or uses `TEST_DATABASE_URL` (a throwaway
database: its tables are dropped).

**Testing the report flow in a browser** (any server, including staging). The test uses unique
reporter names and prints only counts:

```bash
# local, Postgres-backed server
BASE=http://localhost:8787 REPORTS_ADMIN_TOKEN=... \
STORAGE_DOWN_CMD="...rename the reports table..." STORAGE_UP_CMD="...rename it back..." \
node tests/report-flow.mjs
```

Without `STORAGE_DOWN_CMD`/`STORAGE_UP_CMD` it can instead use a second server whose storage
always fails (`FAIL_BASE`), as before.

### Camera and microphone

Both are opt-in and ask the browser for permission. They are switched off whenever a player
leaves a room in any way: leave button, kicked, replaced by another tab, back button or
another page, or the connection giving up. They stay on through a temporary reconnect. If a
permission prompt is answered after the player has left, the late camera or mic is stopped
straight away.

Speech-to-text uses the browser's own recognition. Some browsers, such as Chrome, send that
audio to their speech service. The game says so next to the microphone and always offers
typing instead. Any future public-room setting must keep camera, mic and speech opt-in.

## Leaderboard

Online rankings are **off** by default (`LEADERBOARD_ENABLED` unset), and the Leaderboard page
says they are coming soon. Offline scores and personal stats on the device are unaffected.
The current file store is not good enough for public rankings:

- **Durability:** a JSON file on one free server is lost on redeploys and can't be shared by more than one server process.
- **Integrity:** identity is a self-declared device secret, so anyone can farm points with private rooms full of their own tabs.

Before turning it on for the public you need:

1. A database (any managed Postgres or Redis is enough) with a `results` table keyed by `(match_id, game_no, player_id)`, so every result is written exactly once. The opt-in file store already ignores repeats of the same room, game and player.
2. A rule for which games count, for example only rooms with at least 4 different devices, a minimum game length, and no rankings from rooms whose players share one device secret.
3. Ideally, sign-in, so that a ranking belongs to a person rather than a browser.

No cloud database was created as part of this work.

## Capacity testing

`scripts/loadtest.mjs` plays complete text-only games across many rooms (default 6 players per
room), then drops every connection at once and reconnects them (reconnect burst). It reports:

- join and reconnect success
- state-update latency, measured as a chat line until it comes back in a state update
- the server's event-loop lag and memory (from `/api/metrics`); lag figures include the monitor's ~10 ms sampling interval, so ~10 ms means "idle"
- traffic sent by the server to players

It runs against `localhost` unless you name a staging server explicitly, and it always refuses
the public game addresses (`LOAD_PRODUCTION_HOSTS`).

Start the target server with limits raised, because every bot comes from one machine:

```bash
MAX_CONNECTIONS_PER_IP=5000 MAX_UNAUTHENTICATED_PER_IP=5000 ROOM_CREATES_PER_WINDOW=5000 \
JOIN_ATTEMPTS_PER_WINDOW=50000 METRICS_TOKEN=some-token npm start
```

Then:

```bash
METRICS_TOKEN=some-token LOAD_PLAYERS=50 npm run loadtest:staging
```

```bash
LOAD_TARGET=https://staging.example.com LOAD_I_AM_STAGING=yes METRICS_TOKEN=some-token \
LOAD_PLAYERS=50,100,500,1000 npm run loadtest:staging
```

The run exits non-zero if join or reconnect success falls below 99%. Rooms stay in one
process's memory for now. Use these numbers to decide when to add room routing (several
server processes behind a router keyed by room code), not before.

### Real-device WebRTC test at the 15-player limit

Faces and voices travel peer-to-peer in a full mesh: in a 15-player room every phone sends its
face and voice to 14 others. The bots above can't measure this. Run it by hand:

1. Deploy to staging with TURN configured (`TURN_SECRET`, `TURN_URLS`).
2. Gather 15 real devices: at least 5 mid-range Android phones and 3 iPhones on mobile data (not Wi-Fi), plus laptops. Include one phone behind a strict network (corporate or hotel Wi-Fi).
3. Everyone joins one room with camera and mic on. Play 3 complete games.
4. Record per device:
   - time until every face appears
   - faces that never appear
   - audio dropouts
   - phone temperature and battery drain over 15 minutes
   - browser memory (Chrome `chrome://inspect`, Safari Web Inspector)
5. Repeat with 8 and 10 players to find where quality drops.

If 15 cameras don't hold up on mid-range phones, the next step is a media server (SFU, such as
LiveKit or mediasoup) instead of the mesh, or a lower camera limit per room.

## Before public rooms (open launch blockers)

- Durable report storage is built (PostgreSQL); it still needs a production database, a named review owner, and the staging verification below. Rankings still need their own storage.
- Some form of identity (sign-in) if bans or rankings must hold across rooms.
- TURN in production, and the 15-player real-device test above.
- A capacity run on staging at 100–1,000 players, and room routing if a single process falls short.
- Public matchmaking (deliberately not built yet).
