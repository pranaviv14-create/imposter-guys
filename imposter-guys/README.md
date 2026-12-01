# IMPOSTER GUYS

**LOOK CUTE. BLUFF SMART. DON'T GET CAUGHT.**

A multiplayer social-deduction party game. Everyone gets the same secret word except the
imposters. Say one word each, out loud, read faces, vote.

## How a match works

- **A game** = one secret word. Everyone gets it except the imposter(s) (host picks 1 to 3; 2 need
  5+ players, 3 need 7+).
- **A round** = everyone says ONE word, in turn round the circle. The host picks how many rounds a
  game has.
- You say your word into the microphone. The game shows what it heard; fix it if needed and press
  **OK**. Then it appears over your Guy's head for everyone. While you speak, everyone else's mic
  is switched off (and other players are silenced on your phone), so only your voice is picked up.
- After the last round: talk time (optional, everyone's mic is open, plus text chat), then the
  vote. Tap the Guy you suspect, then "Vote". Points and rankings after every game.
- Play as many games as you like. Each game starts with the next player in the circle. The host
  presses **End & show rankings** for the final standings.
- Tap any Guy to see their words; tap your own to fix a word.
- **Hints** (host setting): Off, Category, or Category + a clue word for the imposter.
- The rules sheet explains all of this in the game; everyone can read it, the host changes it in
  the lobby or between games.

## Run it

```bash
npm install
npm run build
npm start          # http://localhost:8787  (game server + built client)
```

Development (hot reload, client on :5173 proxied to the server on :8787):

```bash
npm run dev
```

Node **24** is the supported runtime (`.nvmrc`, `engines` in `package.json`, `render.yaml`).

Tests:

```bash
npm test                                   # game rules + real WebSocket server tests (tests/ws.test.ts)
npm run smoke                              # health + create/join + one full text-only game (server must be running)
npm run test:browser                       # camera/mic stop on leave, kick, back button, late permission
node tests/e2e.mjs                         # 3 phone-sized browsers play a 2-game match
node tests/offline.mjs                     # pass-the-device mode with the network cut
```

`npm run smoke` targets `http://localhost:8787` by default; set `SMOKE_URL` to an explicitly chosen
staging server to smoke-test a deployment. Operations, moderation, leaderboard and capacity
testing are documented in [OPERATIONS.md](OPERATIONS.md).

Cameras and microphones only work on `https://` or `localhost` (a browser rule). Both hosts
below give you https automatically.

## Deploy (Netlify + Render, both free)

Netlify can only host the pages. The live rooms need a small always-on server with WebSockets,
which Netlify does not run, so that part goes on Render. Do it in this order:

1. **Put this folder on GitHub** (new repository, upload everything except `node_modules`).
2. **Server on Render**: render.com → New → Web Service → pick the repository. `render.yaml`
   already fills everything in (build `npm install --include=dev && npm run build`, start
   `npm start`, free plan). When it is live you get an address like
   `https://imposter-guys.onrender.com`. That address alone is already a complete, playable game.
3. **Site on Netlify**: netlify.com → Add new site → Import from GitHub → pick the repository.
   `netlify.toml` already sets the build. Before deploying, add one environment variable:
   `VITE_SERVER_URL` = your Render address from step 2. Deploy.
4. Open the Netlify address on your phones and play.

**Vercel instead of Netlify** works the same way: import the repository, add the same
`VITE_SERVER_URL` environment variable (your Render address), deploy. `vercel.json` is included.
Like Netlify, Vercel cannot run the game server itself, so step 2 (Render) is still needed.

**This repository keeps the app in a sub-folder (`imposter-guys/`).** Point every host at it,
otherwise the build cannot find `package.json`:

- **Render, from the Blueprint:** New → Blueprint, and set *Blueprint Path* to
  `imposter-guys/render.yaml`. The Blueprint sets `rootDir: imposter-guys` itself.
- **Render, a service you created by hand:** Settings → Build & Deploy → *Root Directory* =
  `imposter-guys`. Keep the build command `npm ci --include=dev && npm run build` and the start
  command `npm start` (both run inside that folder).
- **Vercel:** Project → Settings → General → *Root Directory* = `imposter-guys`.
- **Netlify:** Site configuration → Build & deploy → *Base directory* = `imposter-guys`.

Exact staging settings are in OPERATIONS.md ("Staging setup").

**How the frontend finds the game server:** `VITE_SERVER_URL` is baked into the site at build
time (Vercel/Netlify environment variable, e.g. `https://imposter-guys.onrender.com`, no trailing
slash). `public/config.js` (`window.IG_SERVER`) can override it after a build without rebuilding.
If both are empty the site talks to the server that served it (`npm start`, Render alone).
The site checks `/api/health` and only treats the server as ready when it answers with the
game's own JSON (`{"ok":true,"service":"imposter-guys"}`) — an HTML page does not count.

**Required on the game server for the split setup:** set `ALLOWED_ORIGINS` to the frontend
address, e.g. `ALLOWED_ORIGINS=https://imposter-guys.vercel.app`. When it is unset the server
accepts game connections from any website (and logs a warning); when it is set, other websites
are refused. See OPERATIONS.md for every server setting.

No GitHub? Run `npm install && npm run build` on a computer, write your Render address into
`dist/config.js` (`window.IG_SERVER = "https://..."`) and drag the `dist` folder onto
app.netlify.com/drop.

The free Render server sleeps after 15 minutes without players. The app starts waking it the
moment anyone opens the page and shows "Waking up the game server… Ns" until it is ready (up to
about a minute, once). To avoid the wait completely, make a free monitor at uptimerobot.com that
opens `https://YOUR-RENDER-ADDRESS/api/health` every 10 minutes; that keeps it awake.

Loading speed: `npm run build` pre-compresses the site (brotli/gzip), so phones download about
210 KB of game code instead of 920 KB, and the face-tracking model only loads when someone turns
their camera on. A splash screen shows instantly while the game loads.

## Architecture

```
shared/     rules used by BOTH sides: types, word bank, scoring, cosmetics catalogue
server/     authoritative game server (Node, ws): rooms, roles, turns, votes, signalling
src/three/  3D: procedural characters, world, stage director, face shader, thumbnails
src/lib/    face capture, WebRTC mesh, network client, audio, stores, router
src/pages/  Home, Play, Characters, Room (online), Offline, How to, Leaderboard, Profile, Settings
tests/      rule tests + browser end-to-end scripts
```

### Why an authoritative server instead of Firebase

The brief suggested Firebase plus Cloud Functions. I chose a small authoritative WebSocket
server instead, because the hard requirement here is secrecy: no client may ever be able to
read another player's role, the word (if they are the imposter) or votes in progress.

- With a database-first design that needs carefully written security rules *and* Cloud
  Functions for every transition. With a server-first design there is simply no shared
  document to read: each player is sent a view built for them (`Room.viewFor`), and the
  secret fields live only in server memory.
- It runs and is testable anywhere with one command, with no cloud project or keys.
- Trade-off: rooms live in one process's memory. That is fine for one instance; scaling out
  means sticky routing by room code or moving room state to Redis. The global leaderboard
  is a JSON file (`data/leaderboard.json`); swap `server/leaderboard.ts` for a database
  when you need durability across instances.

Identity is an anonymous secret generated in the browser (per tab for the seat, per device
for the leaderboard; only a hash of the latter is stored). There are no accounts.

### What the server enforces

- Imposters are chosen server-side. The word is sent to crewmates only.
- Words only from the player whose turn it is, one word each; a crewmate cannot use the secret
  word itself. Only the owner can edit a word, and only before the result.
- One vote per player, no self-votes, no votes from spectators, targets must be in the round.
  Other players only learn *that* you voted; the targets are revealed with the results.
- Host-only controls (start, skip, next round, rules, kick).
- Late joiners spectate until the next round.
- Disconnects: the seat is held (20 s in the lobby, 60 s in a round) and resumes on
  reconnect or refresh with the same role and score. The host role moves on immediately.
  A stalled turn is skipped, a missing voter never blocks the result, and if the imposter
  leaves for good the round is cancelled.

### Scoring (`shared/scoring.ts`, used online and offline)

- An imposter is caught only if they get more votes than every crewmate. A tie is an escape.
- Each imposter who escapes: +1. A caught imposter: +0.
- Every crewmate who voted for a real imposter: +1.
- The crew wins a game only when every imposter is caught.

## Voice

`src/lib/voice.ts` → `src/lib/rtc.ts`

- Words are recognised by the browser's built-in speech recogniser (Chrome, Edge, Safari, Samsung
  Internet). On Chrome this is Google's server speech model. Firefox has none, so players there
  type their word (the "Type" button is always available as a fallback).
- The microphone is also sent to the other players over the same encrypted peer-to-peer
  connections as the faces. Nothing is recorded.

## The live face

`src/lib/face.ts` → `src/three/faceTex.ts` → `src/lib/rtc.ts`

1. `getUserMedia` after an explicit toggle. Camera is optional everywhere.
2. MediaPipe Face Landmarker (478 landmarks, runs locally from `/public/mediapipe`).
3. The face contour is cut out, rotated upright using the eye line, centred, scaled and
   temporally smoothed. Exposure is normalised from a tiny probe of the face.
4. The result is written to a 512×256 "packed" canvas: colour on the left, a feathered matte
   on the right.
5. That canvas is the texture on a face surface that hugs the character's body. The material
   is a lit PBR material, so the face takes the scene's light and shadow, and its feathered
   alpha melts into the suit colour or pattern underneath.
6. For other players the same canvas is sent with `canvas.captureStream()` over a WebRTC
   mesh. Because a video codec has no alpha channel, the matte travels as the right half of
   the frame and is recombined in the shader.

Privacy consequences of that design: the raw camera picture and your room never leave your
device; only the cut-out face is sent, peer-to-peer and encrypted, to members of your room.
Nothing is recorded or stored. With the camera off (or declined, or no face in view) the
character wears an animated cartoon face.

If the tracking model cannot load, a "basic" mode crops a fixed oval from the centre of the
picture instead.

### TURN

WebRTC needs a TURN relay for players behind strict NATs. The server hands ICE servers to
players after they join a room; configure them with environment variables, never in
frontend code:

Preferred: short-lived credentials. Give the server the TURN service's shared secret; it mints a
fresh username/password for every player when they join a room (TURN REST scheme: coturn
`use-auth-secret`, and compatible managed services). Credentials expire after `TURN_TTL_SECONDS`
(default 1 hour), and the secret never reaches a browser:

```bash
TURN_SECRET=... TURN_URLS=turn:turn.example.com:3478,turns:turn.example.com:5349 npm start
```

Older options (static credentials, or a full list) still work:

```bash
TURN_URL=turn:turn.example.com:3478 TURN_USER=... TURN_PASS=... npm start
ICE_SERVERS='[{"urls":"stun:..."},{"urls":"turn:...","username":"...","credential":"..."}]' npm start
```

Without TURN, public STUN is used, which works on most home networks but not all mobile or
corporate ones. Players whose video cannot connect still play; they are simply shown with
the cartoon face.

## Known limitations

- **Face integration is 2.5D.** The live face is a flat, front-on cut-out projected onto the
  curved body. It follows the character's body as it turns and bounces, but your own head
  turning does not rotate the character, and a strongly turned head is not re-projected.
- **Lighting match is approximate.** Exposure is normalised and scene lighting is applied,
  but a face lit by a coloured lamp will keep that colour.
- **Voice on real phones is not covered by the automated test.** The test uses a stand-in
  recogniser and a fake microphone. On some Android phones the browser pauses the voice-chat
  microphone for a moment while speech recognition is listening.
- **Pass-the-device (offline) mode still uses the old one-imposter, typed-clue flow.**
- **Online rooms seat 15 players.** Face and voice streams use a peer mesh. Media performance with all 15 cameras enabled has not been verified.
- **One server process.** See the architecture note above.
- **Ambient occlusion is faked** with contact shadows under each character rather than a
  screen-space pass, to keep phones fast.
- Characters and world are built procedurally in code (no imported sculpted meshes).
