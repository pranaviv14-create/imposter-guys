import { useSyncExternalStore } from 'react';
import { EMPTY_STATS, randomLook, sanitizeLook, type Stats } from '../../shared/cosmetics';
import type { Look } from '../../shared/types';

export interface Store<T> { get: () => T; set: (v: T | ((p: T) => T)) => void; subscribe: (f: () => void) => () => void }

export function createStore<T>(initial: T, onChange?: (v: T) => void): Store<T> {
  let value = initial;
  const subs = new Set<() => void>();
  return {
    get: () => value,
    set: (v) => {
      const next = typeof v === 'function' ? (v as (p: T) => T)(value) : v;
      if (next === value) return;
      value = next;
      onChange?.(value);
      subs.forEach((f) => f());
    },
    subscribe: (f) => { subs.add(f); return () => subs.delete(f); },
  };
}
export function useStore<T>(s: Store<T>): T { return useSyncExternalStore(s.subscribe, s.get, s.get); }

function load<T>(key: string, fallback: T): T {
  try { const raw = localStorage.getItem(key); return raw ? { ...fallback, ...JSON.parse(raw) } : fallback; } catch { return fallback; }
}
function save(key: string, v: unknown) { try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* private mode */ } }
export function randomSecret(): string {
  const a = new Uint8Array(16);
  crypto.getRandomValues(a);
  return Array.from(a, (b) => b.toString(16).padStart(2, '0')).join('');
}

// ------------------------------------------------------------------ profile
export interface GameRecord {
  at: number;
  mode: 'online' | 'offline';
  word: string;
  imposter: string;
  caught: boolean;
  /** what happened to this device's player: null when they only hosted an offline game */
  me: { role: 'crew' | 'imposter'; won: boolean; points: number } | null;
  players: string[];
}
export interface Profile {
  name: string;
  look: Look;
  stats: Stats;
  history: GameRecord[];
  /** device secret; only its hash is ever stored on the server (leaderboard key) */
  secret: string;
  /** aggregated pass-the-device scores, keyed by player name */
  local: Record<string, { rounds: number; wins: number; points: number; look: Look }>;
}

const FUN_NAMES = ['Wobbles', 'Beanie', 'Noodle', 'Pickle', 'Sprinkle', 'Waffles', 'Bubbles', 'Mochi', 'Peanut', 'Jellybop'];
const initialProfile = load<Profile>('ig.profile', {
  name: FUN_NAMES[Math.floor(Math.random() * FUN_NAMES.length)], look: randomLook(), stats: EMPTY_STATS, history: [], secret: randomSecret(), local: {},
});
initialProfile.look = sanitizeLook(initialProfile.look);
initialProfile.stats = { ...EMPTY_STATS, ...initialProfile.stats };
export const profileStore = createStore<Profile>(initialProfile, (p) => save('ig.profile', p));
save('ig.profile', initialProfile);

/** Records one finished round into this device's profile. */
export function recordGame(rec: GameRecord, caughtImposter = false) {
  profileStore.set((p) => {
    const stats = { ...p.stats };
    if (rec.me) {
      stats.rounds++;
      stats.points += rec.me.points;
      if (rec.me.won) stats.wins++; else stats.losses++;
      if (rec.me.role === 'imposter') { stats.imposterRounds++; if (!rec.caught) stats.escapes++; }
      else if (caughtImposter) stats.catches++;
    }
    return { ...p, stats, history: [rec, ...p.history].slice(0, 30) };
  });
}

// ------------------------------------------------------------------ settings
export interface Settings {
  sfx: boolean;
  music: boolean;
  volume: number;
  quality: 'auto' | 'low' | 'high';
  reducedMotion: boolean;
  /** turn the live-face camera on automatically when entering a room */
  camAuto: boolean;
}
export const settingsStore = createStore<Settings>(
  load<Settings>('ig.settings', { sfx: true, music: true, volume: 0.7, quality: 'auto', reducedMotion: false, camAuto: false }),
  (s) => save('ig.settings', s),
);

// ------------------------------------------------------------------ toasts
export interface Toast { id: number; text: string; kind: 'info' | 'error' | 'good' }
export const toastStore = createStore<Toast[]>([]);
let toastId = 1;
export function toast(text: string, kind: Toast['kind'] = 'info') {
  const id = toastId++;
  toastStore.set((l) => [...l.slice(-2), { id, text, kind }]);
  setTimeout(() => toastStore.set((l) => l.filter((t) => t.id !== id)), 3600);
}
