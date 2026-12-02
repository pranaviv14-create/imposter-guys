import type { Look, ServerMsg } from '../shared/types.ts';
import type { Room } from './room.ts';

/**
 * Play Now: a server-side queue that seats waiting players together in a new public room.
 *
 * - Off unless MATCHMAKING_ENABLED is set. Private rooms and invite codes never depend on it.
 * - One queue entry per seat token (a browser tab): a double click, refresh or reconnect replaces
 *   the entry's socket instead of adding a second one, and a token already seated in a public room
 *   is sent back to that room instead of being queued again.
 * - Players who cancel or disconnect leave the queue straight away.
 * - At most `cap` players are in Play Now at once (waiting + seated in public rooms); the next
 *   player gets a clear "full, try again" answer.
 * - A public room only admits the players it was created for (its code can't be guessed into).
 */
export interface QueueEntry {
  token: string;
  profile: string;
  name: string;
  look: Look;
  send: (m: ServerMsg) => void;
  /** seats this player in `room` through the normal join path; returns false if that failed */
  assign: (room: Room) => boolean;
  /** set by the matchmaker: when this tab first joined the queue (kept across a refresh) */
  queuedAt?: number;
}

const pct = (xs: number[], p: number) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))]; };

export type EnqueueResult =
  | { kind: 'disabled' }
  | { kind: 'full' }
  | { kind: 'queued' }
  | { kind: 'seated'; room: Room };

export interface MatchmakingOptions {
  enabled: boolean;
  /** players per public room */
  roomSize: number;
  /** most players in Play Now at once (waiting + in public rooms) */
  cap: number;
}

export class Matchmaker {
  private queue = new Map<string, QueueEntry>();
  private publicRooms = new Set<Room>();
  private allowed = new WeakMap<Room, Set<string>>();
  private seatedIn = new Map<string, Room>();
  /** pilot counters since the server started (no personal data) */
  stats = {
    joined: 0, matched: 0, full: 0, rooms: 0,
    cancelled: 0, leftWhileWaiting: 0,
    publicDisconnects: 0, publicReconnects: 0, publicDropped: 0,
    publicGamesCompleted: 0, privateGamesCompleted: 0,
  };
  /** the last WAITS_KEPT queue wait times (ms), for p50/p95 */
  private waits: number[] = [];
  static readonly WAITS_KEPT = 500;

  constructor(readonly opts: MatchmakingOptions, private createRoom: () => Room) {}

  /** players currently waiting plus players in public rooms */
  load(): number {
    let n = this.queue.size;
    for (const r of this.publicRooms) n += r.members.length;
    return n;
  }
  waiting(): number { return this.queue.size; }
  isPublic(room: Room): boolean { return this.publicRooms.has(room); }

  /** May this token join `room` by code? Private rooms: always. Public rooms: only their own players. */
  mayJoin(room: Room, token: string): boolean {
    return !this.publicRooms.has(room) || !!this.allowed.get(room)?.has(token);
  }

  enqueue(e: QueueEntry): EnqueueResult {
    if (!this.opts.enabled) return { kind: 'disabled' };
    const seated = this.seatedIn.get(e.token);
    if (seated && this.publicRooms.has(seated)) return { kind: 'seated', room: seated };
    if (!this.queue.has(e.token) && this.load() >= this.opts.cap) { this.stats.full++; return { kind: 'full' }; }
    // same tab again (double click, refresh, reconnect): keep its place and its start time, use the newest socket
    const prev = this.queue.get(e.token);
    e.queuedAt = prev?.queuedAt ?? Date.now();
    if (!prev) this.stats.joined++;
    this.queue.set(e.token, e);
    this.broadcast();
    this.tryMatch();
    return { kind: 'queued' };
  }

  /** Removes the entry if it is still this socket's (a newer socket for the same tab keeps its place). */
  cancel(token: string, entry: QueueEntry, why: 'cancel' | 'disconnect' | 'other' = 'other') {
    if (this.queue.get(token) !== entry) return;
    this.queue.delete(token);
    if (why === 'cancel') this.stats.cancelled++;
    if (why === 'disconnect') this.stats.leftWhileWaiting++;
    this.broadcast();
  }

  /** Pilot metrics for /api/metrics: counts and wait times only. */
  snapshot() {
    return {
      enabled: this.opts.enabled, cap: this.opts.cap, roomSize: this.opts.roomSize,
      waiting: this.queue.size, load: this.load(), publicRooms: this.publicRooms.size,
      ...this.stats,
      waitMs: { samples: this.waits.length, p50: pct(this.waits, 50), p95: pct(this.waits, 95), max: this.waits.length ? Math.max(...this.waits) : null },
      longestCurrentWaitMs: this.queue.size ? Date.now() - Math.min(...[...this.queue.values()].map((e) => e.queuedAt ?? Date.now())) : 0,
    };
  }

  /** Called when a public room empties. */
  roomClosed(room: Room) {
    if (!this.publicRooms.delete(room)) return;
    for (const [t, r] of this.seatedIn) if (r === room) this.seatedIn.delete(t);
  }

  private broadcast() {
    for (const e of this.queue.values()) e.send({ t: 'queued', waiting: this.queue.size, size: this.opts.roomSize });
  }

  private tryMatch() {
    while (this.queue.size >= this.opts.roomSize) {
      const group = [...this.queue.values()].slice(0, this.opts.roomSize);
      for (const e of group) this.queue.delete(e.token);
      const room = this.createRoom();
      this.publicRooms.add(room);
      this.allowed.set(room, new Set(group.map((e) => e.token)));
      this.stats.rooms++;
      const now = Date.now();
      for (const e of group) {
        this.waits.push(now - (e.queuedAt ?? now));
        if (this.waits.length > Matchmaker.WAITS_KEPT) this.waits.shift();
        this.seatedIn.set(e.token, room);
        if (e.assign(room)) this.stats.matched++;
      }
      if (!room.members.length) this.roomClosed(room);
    }
    this.broadcast();
  }
}
