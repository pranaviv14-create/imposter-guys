import { randomUUID } from 'node:crypto';
import { sanitizeLook } from '../shared/cosmetics.ts';
import { pickImposters, scoreRound } from '../shared/scoring.ts';
import {
  DEFAULT_SETTINGS, MAX_ONLINE_PLAYERS, MIN_PLAYERS, REVEAL_SECS, maxImposters,
  type ChatLine, type ClientMsg, type ReportCode, type Clue, type Look, type Phase, type PublicState, type RoomSettings, type RoundResult, type ServerMsg,
} from '../shared/types.ts';
import { cleanText, clueGivesAwayWord, hintFor, pickWord, shuffle } from '../shared/words.ts';

type Send = (m: ServerMsg) => void;
/** Closes the socket that currently owns a seat (used when it is replaced or the player is removed). */
type Close = (code: number, reason: string) => void;

export interface Member {
  id: string;
  token: string; // secret, per browser tab — proves identity on reconnect
  profile: string; // secret, per device — keys the leaderboard
  name: string;
  look: Look;
  ready: boolean;
  connected: boolean;
  camOn: boolean;
  micOn: boolean;
  score: number;
  active: boolean;
  send: Send | null;
  /** closes the socket that owns this seat */
  close: Close | null;
  dropTimer: ReturnType<typeof setTimeout> | null;
}

export interface RoomHooks {
  onEmpty: (room: Room) => void;
  onResult: (room: Room, result: RoundResult, members: Member[]) => void;
  /** a disconnected player's seat was given up after the grace period (metrics) */
  onDropped?: (room: Room) => void;
  /** grace periods (ms) before a disconnected player is removed */
  dropLobbyMs?: number;
  dropGameMs?: number;
  /** multiplies every phase timer (used by slow automated test machines) */
  timeScale?: number;
  /** a player reported another one (see server/reports.ts) */
  onReport?: (room: Room, report: { reporter: Member; target: Member; reason: string; details: string; recentChat: string[]; requestId: string }) => { ok: boolean } | Promise<{ ok: boolean }>;
}

/** WebSocket close codes the client understands. */
export const CLOSE = { replaced: 4000, removed: 4001, revoked: 4002 } as const;

let nextId = 1;
const clampInt = (v: unknown, lo: number, hi: number, d: number) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d;
};

/**
 * One game room. All rules live here, on the server: clients only ever receive
 * the public state plus their own private slice (`you`), so nobody can read
 * another player's role, the secret word (if they are the imposter) or votes in progress.
 */
export class Room {
  members: Member[] = [];
  hostId = '';
  phase: Phase = 'lobby';
  round = 0;
  /** which game of the current match (1-based, 0 in the lobby) */
  game = 0;
  matchOver = false;
  private hint = '';
  /** the seating circle: game 1 starts with seat 1, game 2 with seat 2, and so on round the table */
  private seats: string[] = [];
  settings: RoomSettings = { ...DEFAULT_SETTINGS };
  // --- secrets (never serialised wholesale) ---
  private word = '';
  private imposters = new Set<string>();
  private votes = new Map<string, string>();
  // --- public round state ---
  category: string | null = null;
  turnOrder: string[] = [];
  turnIndex = 0;
  clueRound = 0;
  clues: Clue[] = [];
  acks = new Set<string>();
  deadline: number | null = null;
  chat: ChatLine[] = [];
  result: RoundResult | null = null;
  notice: string | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private used = new Set<string>();
  private lastCategory = '';
  /** how often each player has been imposter in this room (keeps the random choice fair over time) */
  private timesImposter: Record<string, number> = {};
  private chatId = 1;
  private closed = false;
  /** seats (tokens) and devices (profiles) the host removed: they can't come straight back into this room */
  private banned = new Set<string>();
  /** saved reports per player (the quota counts only reports that were actually stored) */
  private reportsBy = new Map<string, number>();
  /** every report attempt per player, saved or not, so failures can't hammer storage */
  private reportAttempts = new Map<string, number>();
  private reportInFlight = new Set<string>();
  /**
   * Report submissions per player, by request id, for the life of this room: a retry of a saved
   * submission gets the saved answer again (no second write, no extra quota); a retry while the
   * write is running starts no second write. Bounded: the newest REPORT_IDS_KEPT ids per player.
   */
  private reportReqs = new Map<string, Map<string, { state: 'saving' | 'saved' | 'failed'; target: string; targetName: string; reason: string }>>();

  /** unique for every room ever created (codes are reused): reports are keyed by it */
  readonly instance = randomUUID();
  /** a Play Now room (set by the matchmaker) */
  isPublic = false;

  constructor(public code: string, private hooks: RoomHooks) {}

  // ---------------------------------------------------------------- membership

  join(input: { token: string; profile: string; name: string; look: unknown }, send: Send, close: Close | null = null): Member | { error: string; msg: string } {
    if (this.banned.has(`t:${input.token}`) || (input.profile && this.banned.has(`p:${input.profile}`))) {
      return { error: 'removed', msg: 'The host removed you from this room.' };
    }
    const existing = this.members.find((m) => m.token === input.token);
    if (existing) {
      // reconnect / refresh: re-attach the socket, keep role, score and seat.
      // The old socket (if still open) is told why, then revoked and closed: it can no longer act for this seat.
      if (existing.send && existing.send !== send) {
        existing.send({ t: 'bye', reason: 'Opened in another tab' });
        existing.close?.(CLOSE.replaced, 'replaced');
      }
      existing.send = send;
      existing.close = close;
      existing.connected = true;
      if (existing.dropTimer) clearTimeout(existing.dropTimer);
      existing.dropTimer = null;
      this.broadcast();
      return existing;
    }
    if (this.members.length >= MAX_ONLINE_PLAYERS) return { error: 'full', msg: 'That room is full.' };
    let name = cleanText(input.name, 14) || 'Guy';
    const taken = (n: string) => this.members.some((m) => m.name.toLowerCase() === n.toLowerCase());
    for (let i = 2; taken(name); i++) name = `${name.replace(/ \d+$/, '').slice(0, 12)} ${i}`;
    const m: Member = {
      id: `p${nextId++}${Math.random().toString(36).slice(2, 6)}`,
      token: input.token, profile: input.profile, name, look: sanitizeLook(input.look),
      ready: false, connected: true, camOn: false, micOn: false, score: 0,
      active: false, // late joiners sit out until the next round starts
      send, close, dropTimer: null,
    };
    this.members.push(m);
    if (!this.hostId || !this.get(this.hostId)) this.hostId = m.id;
    this.broadcast();
    return m;
  }

  /** True only while this socket still owns this seat in this (open) room. */
  owns(m: Member, send: Send): boolean {
    return !this.closed && m.send === send && this.members.includes(m);
  }

  disconnect(m: Member, send: Send) {
    if (m.send !== send || !this.members.includes(m)) return; // a newer socket already took over, or the seat is gone
    m.send = null;
    m.close = null;
    m.connected = false;
    m.camOn = false;
    m.micOn = false;
    if (m.dropTimer) clearTimeout(m.dropTimer);
    const grace = this.phase === 'lobby' ? this.hooks.dropLobbyMs ?? 20_000 : this.hooks.dropGameMs ?? 60_000;
    m.dropTimer = setTimeout(() => { this.hooks.onDropped?.(this); this.remove(m, null); }, grace);
    this.reassignHost();
    // don't let an absent player stall the table
    if (this.phase === 'clues' && this.turnOrder[this.turnIndex] === m.id && this.deadline) {
      const soon = Date.now() + 8000;
      if (this.deadline > soon) this.arm(8000, () => this.submitClue(m.id, '…', true));
    }
    if (this.phase === 'reveal') this.checkAcks();
    if (this.phase === 'voting') this.checkVotes();
    this.broadcast();
  }

  private remove(m: Member, reason: string | null) {
    const idx = this.members.indexOf(m);
    if (idx < 0) return;
    if (m.dropTimer) clearTimeout(m.dropTimer);
    if (reason && m.send) m.send({ t: 'bye', reason });
    // revoke the seat's socket: whatever it sends from now on is ignored, and it is closed
    if (m.close) m.close(reason === 'left' ? 1000 : CLOSE.removed, reason === 'left' ? 'left' : 'removed');
    m.close = null;
    m.send = null;
    m.connected = false;
    this.members.splice(idx, 1);
    if (!this.members.length) return this.close();
    this.reassignHost();
    const inRound = this.phase !== 'lobby' && this.phase !== 'results';
    if (inRound && m.active) {
      this.votes.delete(m.id);
      for (const [voter, target] of this.votes) if (target === m.id) this.votes.delete(voter);
      if (this.imposters.delete(m.id) && !this.imposters.size) return this.toLobby(`${m.name} was the imposter and left — game cancelled.`);
      if (this.roundPlayers().length < MIN_PLAYERS) return this.toLobby('Not enough players left — back to the lobby.');
      const ti = this.turnOrder.indexOf(m.id);
      if (ti >= 0) {
        this.turnOrder.splice(ti, 1);
        if (this.phase === 'clues') {
          if (ti < this.turnIndex) this.turnIndex--;
          else if (ti === this.turnIndex) this.enterTurn();
        }
      }
      if (this.phase === 'reveal') this.checkAcks();
      if (this.phase === 'voting') this.checkVotes();
    }
    this.broadcast();
  }

  private reassignHost() {
    const host = this.get(this.hostId);
    if (host?.connected) return;
    const next = this.members.find((m) => m.connected);
    if (next) this.hostId = next.id;
  }

  private close() {
    if (this.closed) return;
    this.closed = true;
    if (this.timer) clearTimeout(this.timer);
    for (const m of this.members) if (m.dropTimer) clearTimeout(m.dropTimer);
    this.hooks.onEmpty(this);
  }

  get(id: string) { return this.members.find((m) => m.id === id); }
  private roundPlayers() { return this.members.filter((m) => m.active); }

  // ---------------------------------------------------------------- messages

  handle(m: Member, msg: ClientMsg) {
    const isHost = m.id === this.hostId;
    switch (msg.t) {
      case 'ready':
        if (this.phase !== 'lobby') return;
        m.ready = !!msg.v;
        break;
      case 'look':
        m.look = sanitizeLook(msg.look);
        break;
      case 'cam':
        m.camOn = !!msg.on;
        break;
      case 'mic':
        m.micOn = !!msg.on;
        break;
      case 'settings':
        if (!isHost || (this.phase !== 'lobby' && this.phase !== 'results')) return this.err(m, 'forbidden', 'Only the host can change the rules, between games.');
        this.handleSettings(msg.settings);
        break;
      case 'start':
      case 'next': {
        if (!isHost) return this.err(m, 'forbidden', 'Only the host can start the round.');
        if (this.phase !== 'lobby' && this.phase !== 'results') return;
        const present = this.members.filter((p) => p.connected);
        if (present.length < MIN_PLAYERS) return this.err(m, 'few', `You need at least ${MIN_PLAYERS} players.`);
        if (this.phase === 'lobby' && present.some((p) => p.id !== this.hostId && !p.ready)) return this.err(m, 'unready', 'Everyone needs to be ready first.');
        if (this.phase === 'lobby' || this.matchOver) {
          // a fresh match: scores start from zero and the seating circle is fixed
          this.game = 0;
          this.seats = [];
          this.matchOver = false;
          for (const p of this.members) p.score = 0;
        }
        this.startRound();
        return;
      }
      case 'end':
        // the host stops playing: show the final rankings of everything played so far
        if (!isHost) return this.err(m, 'forbidden', 'Only the host can end the match.');
        if (this.phase !== 'results') return;
        this.matchOver = true;
        break;
      case 'ack':
        if (this.phase !== 'reveal' || !m.active) return;
        this.acks.add(m.id);
        this.checkAcks();
        break;
      case 'clue':
        if (this.phase !== 'clues' || this.turnOrder[this.turnIndex] !== m.id) return this.err(m, 'turn', "It's not your turn.");
        this.submitClue(m.id, msg.text, false);
        return;
      case 'edit':
        return this.editClue(m, msg.round, msg.text);
      case 'skip':
        if (!isHost) return this.err(m, 'forbidden', 'Only the host can skip ahead.');
        if (this.phase === 'discussion') this.beginVoting();
        else if (this.phase === 'reveal') this.beginClues();
        else if (this.phase === 'clues') this.submitClue(this.turnOrder[this.turnIndex], '…', true);
        return;
      case 'vote':
        return this.castVote(m, msg.target);
      case 'lobby':
        if (!isHost) return this.err(m, 'forbidden', 'Only the host can do that.');
        if (this.phase === 'results') this.toLobby(null);
        return;
      case 'chat': {
        const text = cleanText(msg.text, 140);
        if (!text) return;
        // crewmates must not type the secret word into chat during a live round
        if (m.active && !this.imposters.has(m.id) && this.phase !== 'lobby' && this.phase !== 'results' && clueGivesAwayWord(text, this.word)) {
          return this.err(m, 'word', "Careful — don't type the secret word!");
        }
        this.chat.push({ id: this.chatId++, from: m.id, name: m.name, text });
        if (this.chat.length > 40) this.chat.shift();
        break;
      }
      case 'emote': {
        const kind = cleanText(msg.kind, 12);
        for (const p of this.members) p.send?.({ t: 'emote', from: m.id, kind });
        return;
      }
      case 'kick': {
        if (!isHost || msg.id === m.id) return;
        const target = this.get(msg.id);
        if (!target) return;
        // room-scoped: the removed seat and device can't simply rejoin this room (see README, moderation limits)
        this.banned.add(`t:${target.token}`);
        if (target.profile) this.banned.add(`p:${target.profile}`);
        this.remove(target, 'The host removed you from the room.');
        return;
      }
      case 'report':
        void this.report(m, msg.id, msg.reason, msg.details, msg.rid);
        return;
      case 'signal': {
        // WebRTC signalling relay — strictly between two members of this same room
        const target = this.get(String(msg.to));
        if (target && target !== m) target.send?.({ t: 'signal', from: m.id, data: msg.data });
        return;
      }
      case 'leave':
        this.remove(m, 'left');
        return;
      default:
        return;
    }
    this.broadcast();
  }

  /** Clamps and stores rule changes (host between games, or the creator when the room is made). */
  handleSettings(raw: Partial<RoomSettings> | undefined) {
    this.settings = {
      imposters: clampInt(raw?.imposters, 1, MAX_ONLINE_PLAYERS, this.settings.imposters),
      clueRounds: clampInt(raw?.clueRounds, 1, 10, this.settings.clueRounds),
      turnSecs: clampInt(raw?.turnSecs, 10, 90, this.settings.turnSecs),
      discussSecs: clampInt(raw?.discussSecs, 0, 300, this.settings.discussSecs),
      voteSecs: clampInt(raw?.voteSecs, 10, 120, this.settings.voteSecs),
      hints: clampInt(raw?.hints, 0, 2, this.settings.hints),
    };
  }

  /** Most saved reports one player can send per room, most attempts (saved or failed), and request ids remembered per player. */
  static readonly REPORTS_PER_PLAYER = 5;
  static readonly REPORT_ATTEMPTS_PER_PLAYER = 10;
  static readonly REPORT_IDS_KEPT = 20;

  /**
   * Stores a report and tells the reporter the real outcome, echoing their request id.
   * The success answer is sent only after storage confirms the write. Every path answers,
   * so the reporter's screen never waits forever.
   */
  private async report(m: Member, targetId: string, reason: string, details: string | undefined, rid: string) {
    const answer = (code: ReportCode, msg: string, target = targetId, why = reason) =>
      m.send?.({ t: 'reportResult', rid, target, reason: why, ok: code === 'saved', retryable: code === 'failed' || code === 'busy', code, msg });
    if (!this.hooks.onReport) return answer('failed', 'Reports are not available right now.');
    const reqs = this.reportReqs.get(m.id) ?? new Map();
    this.reportReqs.set(m.id, reqs);
    const known = reqs.get(rid);
    // an already saved submission: same answer again, nothing written, no quota used
    if (known?.state === 'saved') return answer('saved', `Thanks — your report about ${known.targetName} was sent to the moderators.`, known.target, known.reason);
    // the same submission is still being written: don't start a second write; its result will be sent when it finishes
    if (known?.state === 'saving') return;
    const target = this.get(targetId);
    if (!target || target === m) return answer('gone', "That player isn't in the room any more, so the report wasn't sent.");
    if ((this.reportsBy.get(m.id) ?? 0) >= Room.REPORTS_PER_PLAYER) return answer('limit', "You've sent the maximum number of reports for this room.");
    if ((this.reportAttempts.get(m.id) ?? 0) >= Room.REPORT_ATTEMPTS_PER_PLAYER) return answer('attempts', "Reports can't be sent right now. Please try again later.");
    if (this.reportInFlight.has(m.id)) return answer('busy', 'Your previous report is still being sent. Please try again in a moment.');
    this.reportAttempts.set(m.id, (this.reportAttempts.get(m.id) ?? 0) + 1);
    this.reportInFlight.add(m.id);
    const entry = { state: 'saving' as 'saving' | 'saved' | 'failed', target: target.id, targetName: target.name, reason };
    reqs.delete(rid);
    reqs.set(rid, entry);
    while (reqs.size > Room.REPORT_IDS_KEPT) reqs.delete(reqs.keys().next().value!);
    let saved = false;
    try {
      const recentChat = this.chat.filter((c) => c.from === target.id).slice(-5).map((c) => c.text);
      saved = (await this.hooks.onReport(this, { reporter: m, target, reason, details: cleanText(details, 200), recentChat, requestId: rid })).ok;
    } catch {
      saved = false;
    } finally {
      this.reportInFlight.delete(m.id);
    }
    entry.state = saved ? 'saved' : 'failed';
    // m.send is whichever socket owns the seat now, so a reconnected player still gets the answer
    if (!saved) return answer('failed', "Your report couldn't be sent. Please try again.", target.id);
    this.reportsBy.set(m.id, (this.reportsBy.get(m.id) ?? 0) + 1);
    answer('saved', `Thanks — your report about ${target.name} was sent to the moderators.`, target.id);
  }

  private err(m: Member, code: string, msg: string) { m.send?.({ t: 'error', code, msg }); }

  // ---------------------------------------------------------------- round flow

  private arm(ms: number, fn: () => void) {
    if (this.timer) clearTimeout(this.timer);
    ms *= this.hooks.timeScale ?? 1;
    this.deadline = Date.now() + ms;
    this.timer = setTimeout(fn, ms);
  }
  private disarm() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.deadline = null;
  }

  private startRound() {
    const players = this.members.filter((m) => m.connected);
    for (const m of this.members) m.active = m.connected;
    const pick = pickWord(this.used, Math.random, this.lastCategory);
    this.lastCategory = pick.category;
    this.word = pick.word;
    this.category = pick.category;
    this.hint = hintFor(pick.word);
    this.game++;
    const count = Math.min(this.settings.imposters, maxImposters(players.length));
    this.imposters = new Set(pickImposters(players.map((p) => p.id), count, this.timesImposter, this.imposters));
    for (const id of this.imposters) this.timesImposter[id] = (this.timesImposter[id] ?? 0) + 1;
    // keep the circle stable across games; newcomers sit down at the end of it
    const here = new Set(players.map((p) => p.id));
    this.seats = [...this.seats.filter((id) => here.has(id)), ...players.map((p) => p.id).filter((id) => !this.seats.includes(id))];
    const first = (this.game - 1) % this.seats.length;
    this.turnOrder = [...this.seats.slice(first), ...this.seats.slice(0, first)];
    this.turnIndex = 0;
    this.clueRound = 1;
    this.clues = [];
    this.votes.clear();
    this.acks.clear();
    this.result = null;
    this.notice = null;
    this.round++;
    this.phase = 'reveal';
    this.arm(REVEAL_SECS * 1000, () => this.beginClues());
    this.broadcast();
  }

  private checkAcks() {
    if (this.phase !== 'reveal') return;
    const waiting = this.roundPlayers().filter((m) => m.connected && !this.acks.has(m.id));
    if (!waiting.length) this.beginClues();
  }

  private beginClues() {
    this.phase = 'clues';
    this.turnIndex = 0;
    this.clueRound = 1;
    this.enterTurn();
  }

  /** Normalises the turn pointer (wrapping rounds / ending the phase) and starts the turn clock. */
  private enterTurn() {
    if (this.turnIndex >= this.turnOrder.length) {
      this.turnIndex = 0;
      this.clueRound++;
    }
    if (this.clueRound > this.settings.clueRounds || !this.turnOrder.length) return this.beginDiscussion();
    const current = this.get(this.turnOrder[this.turnIndex]);
    const secs = current?.connected ? this.settings.turnSecs : 6;
    const id = this.turnOrder[this.turnIndex];
    this.arm(secs * 1000, () => this.submitClue(id, '…', true));
    this.broadcast();
  }

  private submitClue(playerId: string, raw: unknown, forced: boolean) {
    if (this.phase !== 'clues' || this.turnOrder[this.turnIndex] !== playerId) return;
    const m = this.get(playerId);
    let text = forced ? '…' : cleanText(raw, 24);
    if (!forced) {
      if (!text) return m && this.err(m, 'empty', 'Type a clue first.');
      if (text.split(' ').length > 1) return m && this.err(m, 'long', 'One word only!');
      // Only checked for crewmates: checking the imposter would let them probe for the word.
      if (!this.imposters.has(playerId) && clueGivesAwayWord(text, this.word)) return m && this.err(m, 'word', "You can't use the secret word itself!");
    }
    this.clues.push({ playerId, text, round: this.clueRound });
    this.turnIndex++;
    this.enterTurn();
  }

  /** Fix a word the microphone misheard. Only your own words, only before the result, and everyone sees it was edited. */
  private editClue(m: Member, round: unknown, raw: unknown) {
    if (this.phase !== 'clues' && this.phase !== 'discussion' && this.phase !== 'voting') return;
    const clue = this.clues.find((c) => c.playerId === m.id && c.round === Number(round));
    if (!clue) return this.err(m, 'noclue', 'You have not said that word yet.');
    const text = cleanText(raw, 24);
    if (!text) return this.err(m, 'empty', 'Type a word first.');
    if (text.split(' ').length > 1) return this.err(m, 'long', 'One word only!');
    if (!this.imposters.has(m.id) && clueGivesAwayWord(text, this.word)) return this.err(m, 'word', "You can't use the secret word itself!");
    if (text === clue.text) return;
    clue.text = text;
    clue.edited = true;
    this.broadcast();
  }

  private beginDiscussion() {
    if (this.settings.discussSecs <= 0) return this.beginVoting();
    this.phase = 'discussion';
    this.arm(this.settings.discussSecs * 1000, () => this.beginVoting());
    this.broadcast();
  }

  private beginVoting() {
    this.phase = 'voting';
    this.votes.clear();
    this.arm(this.settings.voteSecs * 1000, () => this.finish());
    this.broadcast();
  }

  private castVote(m: Member, targetId: unknown) {
    if (this.phase !== 'voting') return this.err(m, 'phase', 'Voting is not open.');
    if (!m.active) return this.err(m, 'spectator', "You're watching this round — you can vote in the next one.");
    if (this.votes.has(m.id)) return this.err(m, 'dup', 'Your vote is already locked in.');
    const target = typeof targetId === 'string' ? this.get(targetId) : undefined;
    if (!target || !target.active) return this.err(m, 'target', 'Pick a player who is in this round.');
    if (target.id === m.id) return this.err(m, 'self', "You can't vote for yourself.");
    this.votes.set(m.id, target.id);
    this.broadcast();
    this.checkVotes();
  }

  private checkVotes() {
    if (this.phase !== 'voting') return;
    const waiting = this.roundPlayers().filter((m) => m.connected && !this.votes.has(m.id));
    if (!waiting.length) this.finish();
  }

  private finish() {
    if (this.phase !== 'voting') return;
    this.disarm();
    const players = this.roundPlayers();
    const result = scoreRound({
      playerIds: players.map((p) => p.id),
      imposterIds: players.filter((p) => this.imposters.has(p.id)).map((p) => p.id),
      word: this.word,
      category: this.category ?? '',
      votes: Object.fromEntries(this.votes),
    });
    for (const p of players) p.score += result.deltas[p.id] ?? 0;
    this.result = result;
    this.phase = 'results';
    this.hooks.onResult(this, result, players);
    this.broadcast();
  }

  private toLobby(notice: string | null) {
    this.disarm();
    this.phase = 'lobby';
    this.notice = notice;
    this.word = '';
    this.hint = '';
    this.game = 0;
    this.matchOver = false;
    this.seats = [];
    this.imposters.clear();
    this.category = null;
    this.turnOrder = [];
    this.clues = [];
    this.votes.clear();
    this.result = null;
    for (const m of this.members) { m.ready = false; m.active = false; }
    this.broadcast();
  }

  // ---------------------------------------------------------------- views

  /** Builds the state one specific player is allowed to see. */
  viewFor(m: Member): PublicState {
    const inRound = this.phase !== 'lobby';
    const role = !inRound ? null : !m.active ? 'spectator' : this.imposters.has(m.id) ? 'imposter' : 'crew';
    const revealAll = this.phase === 'results';
    return {
      code: this.code,
      public: this.isPublic,
      hostId: this.hostId,
      phase: this.phase,
      round: this.round,
      game: this.game,
      matchOver: this.matchOver,
      players: this.members.map((p) => ({
        id: p.id, name: p.name, look: p.look, ready: p.ready, connected: p.connected, camOn: p.camOn, micOn: p.micOn,
        score: p.score, active: p.active, voted: this.phase === 'voting' && this.votes.has(p.id),
      })),
      settings: this.settings,
      // the imposter only learns the category when hints are on
      category: role === 'imposter' && !revealAll && this.settings.hints < 1 ? null : this.category,
      turnOrder: this.turnOrder,
      turnIndex: this.turnIndex,
      clueRound: this.clueRound,
      clues: this.clues,
      deadline: this.deadline,
      serverNow: Date.now(),
      chat: this.chat,
      result: revealAll ? this.result : null,
      notice: this.notice,
      you: {
        id: m.id,
        role,
        // the word reaches crewmates only; the imposter and spectators get null until results
        word: revealAll ? this.word : role === 'crew' ? this.word : null,
        acked: this.acks.has(m.id),
        hint: role === 'imposter' && this.settings.hints >= 2 ? this.hint : null,
        vote: this.votes.get(m.id) ?? null,
      },
    };
  }

  broadcast() {
    if (this.closed) return;
    for (const m of this.members) m.send?.({ t: 'state', s: this.viewFor(m) });
  }
}
