// Types shared by the browser client, the offline engine and the authoritative game server.

export interface Look {
  color: string;
  pattern: string;
  hat: string;
  acc: string;
  face: string;
}

export type Phase = 'lobby' | 'reveal' | 'clues' | 'discussion' | 'voting' | 'results';
export type Role = 'crew' | 'imposter' | 'spectator';

export interface RoomSettings {
  /** imposters per game (the host's choice; only capped by how many players are in the game) */
  imposters: number;
  /** rounds per game: how many words each player says before the vote */
  clueRounds: number;
  turnSecs: number;
  /** 0 = no separate discussion phase, go straight from the last word to the vote */
  discussSecs: number;
  voteSecs: number;
  /** what the imposter gets to go on: 0 nothing, 1 the category, 2 the category and a clue word */
  hints: number;
}

export const DEFAULT_SETTINGS: RoomSettings = { imposters: 1, clueRounds: 2, turnSecs: 30, discussSecs: 60, voteSecs: 45, hints: 1 };
/** The host chooses freely; the only cap is the number of players actually in the game. */
export const maxImposters = (players: number) => Math.max(1, players);
export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 10;
export const MAX_ONLINE_PLAYERS = 15;
export const REVEAL_SECS = 20;

export interface PublicPlayer {
  id: string;
  name: string;
  look: Look;
  ready: boolean;
  connected: boolean;
  camOn: boolean;
  micOn: boolean;
  score: number;
  /** takes part in the current round (false = joined late, waiting for the next round) */
  active: boolean;
  /** has locked a vote in (the target stays private until results) */
  voted: boolean;
}

export interface Clue { playerId: string; text: string; round: number; edited?: boolean }
export interface ChatLine { id: number; from: string; name: string; text: string }

export interface RoundResult {
  /** every imposter of this game */
  imposterIds: string[];
  /** the imposters who were voted out */
  caughtIds: string[];
  /** first imposter (kept for the one-imposter offline mode) */
  imposterId: string;
  word: string;
  category: string;
  /** voterId -> targetId */
  votes: Record<string, string>;
  /** targetId -> number of votes */
  tally: Record<string, number>;
  /** true when EVERY imposter was caught */
  caught: boolean;
  winner: 'crew' | 'imposter';
  /** playerId -> points earned this round */
  deltas: Record<string, number>;
}

export interface PublicState {
  code: string;
  /** a Play Now room (strangers): camera and mic stay off on entry */
  public: boolean;
  hostId: string;
  phase: Phase;
  round: number;
  /** which game of the match this is (1-based); players play as many games as they like */
  game: number;
  /** the host ended the match: show the final rankings */
  matchOver: boolean;
  players: PublicPlayer[];
  settings: RoomSettings;
  category: string | null;
  turnOrder: string[];
  turnIndex: number;
  clueRound: number;
  clues: Clue[];
  /** server epoch ms at which the current phase/turn ends */
  deadline: number | null;
  serverNow: number;
  chat: ChatLine[];
  result: RoundResult | null;
  notice: string | null;
  /** private slice — only ever sent to this one player */
  you: { id: string; role: Role | null; word: string | null; acked: boolean; vote: string | null; hint: string | null };
}

export type ClientMsg =
  | { t: 'hello'; action: 'create' | 'join' | 'queue'; listed?: boolean; autoJoin?: boolean; code?: string; token: string; profile: string; name: string; look: Look; settings?: Partial<RoomSettings> }
  | { t: 'ready'; v: boolean }
  | { t: 'look'; look: Look }
  | { t: 'cam'; on: boolean }
  | { t: 'mic'; on: boolean }
  | { t: 'settings'; settings: Partial<RoomSettings> }
  | { t: 'start' }
  | { t: 'ack' }
  | { t: 'clue'; text: string }
  | { t: 'edit'; round: number; text: string }
  | { t: 'skip' }
  | { t: 'vote'; target: string }
  | { t: 'next' }
  | { t: 'end' }
  | { t: 'lobby' }
  | { t: 'chat'; text: string }
  | { t: 'emote'; kind: string }
  | { t: 'kick'; id: string }
  /** report a player to the moderators (see server/reports.ts) */
  /** `rid` identifies one report submission; a retry of the same submission reuses it */
  | { t: 'report'; id: string; reason: 'cheating' | 'offensive-name' | 'harassment' | 'inappropriate-camera' | 'spam' | 'other'; details?: string; rid: string }
  | { t: 'signal'; to: string; data: unknown }
  | { t: 'leave' };

export type ServerMsg =
  | { t: 'welcome'; id: string; code: string; ice: RTCIceServerLike[] }
  | { t: 'state'; s: PublicState }
  | { t: 'error'; code: string; msg: string }
  | { t: 'signal'; from: string; data: unknown }
  | { t: 'emote'; from: string; kind: string }
  | { t: 'bye'; reason: string }
  /** the outcome of a report, sent only after storage answered */
  | { t: 'reportResult'; rid: string; target: string; reason: string; ok: boolean; retryable: boolean; code: ReportCode; msg: string }
  /** a friendly, non-error message */
  | { t: 'notice'; msg: string }
  /** Play Now: still waiting; `waiting` players are in the queue, a room starts at `size` */
  | { t: 'queued'; waiting: number; size: number };

/** Outcome of a report: saved, or why not (retryable: failed, busy). */
export type ReportCode = 'saved' | 'failed' | 'busy' | 'limit' | 'attempts' | 'gone';

export interface RTCIceServerLike { urls: string | string[]; username?: string; credential?: string }

export interface LeaderRow {
  name: string;
  look: Look;
  rounds: number;
  wins: number;
  imposterRounds: number;
  escapes: number;
  points: number;
}
