import type { ClientMsg } from './types.ts';

/**
 * Runtime validation of everything a client can send. The server runs every incoming
 * message through `parseClientMsg` before it reaches any game logic, so a message with
 * a wrong field type, an oversized string or an unknown shape is dropped at the boundary.
 *
 * Limits here are the raw (pre-cleaning) ceilings; the game logic still trims and cleans
 * text to its own shorter lengths (name 14, clue 24, chat 140...).
 */
export const LIMITS = {
  token: { min: 16, max: 128 },
  profile: 128,
  name: 64,
  code: 8,
  lookField: 32,
  clue: 64,
  chat: 280,
  emote: 16,
  id: 40,
  reason: 32,
  details: 200,
  rid: 40,
  sdp: 20_000,
  inst: 80,
  sid: 40,
  candidate: 1024,
} as const;

export const REPORT_REASONS = ['cheating', 'offensive-name', 'harassment', 'inappropriate-camera', 'spam', 'other'] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown, max: number, min = 0): v is string => typeof v === 'string' && v.length >= min && v.length <= max;
const optStr = (v: unknown, max: number) => v === undefined || str(v, max);
const int = (v: unknown, lo: number, hi: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi;
const bool = (v: unknown): v is boolean => typeof v === 'boolean';

function look(v: unknown): boolean {
  if (!isObj(v)) return false;
  for (const k of ['color', 'pattern', 'hat', 'acc', 'face']) if (!optStr(v[k], LIMITS.lookField)) return false;
  return Object.keys(v).length <= 8;
}

function settings(v: unknown): boolean {
  if (!isObj(v) || Object.keys(v).length > 10) return false;
  for (const k of ['imposters', 'clueRounds', 'turnSecs', 'discussSecs', 'voteSecs', 'hints']) {
    if (v[k] !== undefined && !int(v[k], 0, 1000)) return false;
  }
  return true;
}

/** WebRTC signalling payload (see src/lib/rtc.ts `Sig`). */
function signalData(v: unknown): boolean {
  if (!isObj(v)) return false;
  switch (v.k) {
    case 'hi':
      return str(v.inst, LIMITS.inst);
    case 'offer':
    case 'answer':
      return str(v.sdp, LIMITS.sdp, 1) && str(v.sid, LIMITS.sid) && str(v.inst, LIMITS.inst);
    case 'ice': {
      const c = v.c;
      if (!str(v.sid, LIMITS.sid) || !isObj(c)) return false;
      return (c.candidate === undefined || str(c.candidate, LIMITS.candidate))
        && (c.sdpMid === undefined || c.sdpMid === null || str(c.sdpMid, 64))
        && (c.sdpMLineIndex === undefined || c.sdpMLineIndex === null || int(c.sdpMLineIndex, 0, 64))
        && (c.usernameFragment === undefined || c.usernameFragment === null || str(c.usernameFragment, 256));
    }
    default:
      return false;
  }
}

/** Returns the message if it is well-formed, otherwise null. */
export function parseClientMsg(raw: unknown): ClientMsg | null {
  if (!isObj(raw) || typeof raw.t !== 'string') return null;
  const m = raw;
  switch (m.t) {
    case 'hello':
      return (m.action === 'create' || m.action === 'join' || m.action === 'queue')
        && str(m.token, LIMITS.token.max, LIMITS.token.min)
        && str(m.profile, LIMITS.profile)
        && str(m.name, LIMITS.name)
        && (m.listed === undefined || typeof m.listed === 'boolean')
        && (m.autoJoin === undefined || typeof m.autoJoin === 'boolean')
        && optStr(m.code, LIMITS.code)
        && (m.action !== 'join' || str(m.code, LIMITS.code, 1))
        && look(m.look)
        && (m.settings === undefined || settings(m.settings))
        ? (m as ClientMsg) : null;
    case 'ready':
      return bool(m.v) ? (m as ClientMsg) : null;
    case 'look':
      return look(m.look) ? (m as ClientMsg) : null;
    case 'cam':
    case 'mic':
      return bool(m.on) ? (m as ClientMsg) : null;
    case 'settings':
      return settings(m.settings) ? (m as ClientMsg) : null;
    case 'start': case 'ack': case 'skip': case 'next': case 'end': case 'lobby': case 'leave':
      return m as ClientMsg;
    case 'clue':
      return str(m.text, LIMITS.clue) ? (m as ClientMsg) : null;
    case 'edit':
      return int(m.round, 1, 100) && str(m.text, LIMITS.clue) ? (m as ClientMsg) : null;
    case 'vote':
      return str(m.target, LIMITS.id, 1) ? (m as ClientMsg) : null;
    case 'chat':
      return str(m.text, LIMITS.chat) ? (m as ClientMsg) : null;
    case 'emote':
      return str(m.kind, LIMITS.emote) ? (m as ClientMsg) : null;
    case 'kick':
      return str(m.id, LIMITS.id, 1) ? (m as ClientMsg) : null;
    case 'report':
      return str(m.id, LIMITS.id, 1) && (REPORT_REASONS as readonly string[]).includes(m.reason as string) && optStr(m.details, LIMITS.details) && str(m.rid, LIMITS.rid, 1)
        ? (m as ClientMsg) : null;
    case 'signal':
      return str(m.to, LIMITS.id, 1) && signalData(m.data) ? (m as ClientMsg) : null;
    default:
      return null;
  }
}
