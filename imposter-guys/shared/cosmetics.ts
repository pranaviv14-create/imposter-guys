import type { Look } from './types.ts';

export interface Stats {
  rounds: number;
  wins: number;
  losses: number;
  imposterRounds: number;
  escapes: number;
  catches: number;
  points: number;
}
export const EMPTY_STATS: Stats = { rounds: 0, wins: 0, losses: 0, imposterRounds: 0, escapes: 0, catches: 0, points: 0 };

export interface Item {
  id: string;
  name: string;
  /** undefined = free from the start */
  unlock?: { label: string; test: (s: Stats) => boolean };
}

export interface ColorItem extends Item { hex: string; accent: string }

export const COLORS: ColorItem[] = [
  { id: 'bubblegum', name: 'Bubblegum', hex: '#ff5fa2', accent: '#ffd1e6' },
  { id: 'sky', name: 'Sky', hex: '#38b6ff', accent: '#c9ecff' },
  { id: 'lemon', name: 'Lemon', hex: '#ffd23f', accent: '#fff3bf' },
  { id: 'mint', name: 'Mint', hex: '#3ddc97', accent: '#c8f7e2' },
  { id: 'grape', name: 'Grape', hex: '#8b5cf6', accent: '#ded2ff' },
  { id: 'tangerine', name: 'Tangerine', hex: '#ff8a3c', accent: '#ffe0c7' },
  { id: 'cherry', name: 'Cherry', hex: '#f43f5e', accent: '#ffd0d8' },
  { id: 'lagoon', name: 'Lagoon', hex: '#14b8c4', accent: '#c4f3f6' },
  { id: 'cream', name: 'Cream', hex: '#f6ead2', accent: '#ffffff' },
  { id: 'peach', name: 'Peach', hex: '#ffb38a', accent: '#ffeadf' },
  { id: 'lime', name: 'Lime', hex: '#9be03b', accent: '#e6fbc8' },
  { id: 'ocean', name: 'Ocean', hex: '#2f6bff', accent: '#cddcff' },
  { id: 'rose', name: 'Rose', hex: '#ff8fab', accent: '#ffe3ea' },
  { id: 'forest', name: 'Forest', hex: '#1f9d55', accent: '#c6f0d8' },
  { id: 'cocoa', name: 'Cocoa', hex: '#9a6340', accent: '#f2dccb' },
  { id: 'charcoal', name: 'Charcoal', hex: '#454b5e', accent: '#cfd5e3' },
  { id: 'snow', name: 'Snow', hex: '#f4f7fb', accent: '#b8d8ff' },
  { id: 'lilac', name: 'Lilac', hex: '#c69bff', accent: '#f0e4ff', unlock: { label: 'Play 3 rounds', test: (s) => s.rounds >= 3 } },
  { id: 'midnight', name: 'Midnight', hex: '#3b3a7a', accent: '#b9b8ff', unlock: { label: 'Escape as imposter once', test: (s) => s.escapes >= 1 } },
  { id: 'gold', name: 'Solid Gold', hex: '#f5b821', accent: '#fff0b8', unlock: { label: 'Earn 10 points', test: (s) => s.points >= 10 } },
];

export const PATTERNS: Item[] = [
  { id: 'plain', name: 'Classic Suit' },
  { id: 'belly', name: 'Soft Belly' },
  { id: 'stripes', name: 'Sailor Stripes' },
  { id: 'dots', name: 'Polka Pop' },
  { id: 'overalls', name: 'Overalls' },
  { id: 'zigzag', name: 'Zig-Zag' },
  { id: 'hearts', name: 'Sweethearts' },
  { id: 'checker', name: 'Checkers' },
  { id: 'rainbow', name: 'Rainbow Band' },
  { id: 'spots', name: 'Moo Spots' },
  { id: 'hoodie', name: 'Hoodie' },
  { id: 'stars', name: 'Starry', unlock: { label: 'Win 2 rounds', test: (s) => s.wins >= 2 } },
  { id: 'tux', name: 'Tuxedo', unlock: { label: 'Catch the imposter 3 times', test: (s) => s.catches >= 3 } },
];

export const HATS: Item[] = [
  { id: 'none', name: 'No Hat' },
  { id: 'party', name: 'Party Cone' },
  { id: 'propeller', name: 'Propeller Cap' },
  { id: 'sprout', name: 'Sprout' },
  { id: 'flower', name: 'Daisy' },
  { id: 'chef', name: 'Chef Puff' },
  { id: 'tophat', name: 'Top Hat' },
  { id: 'headphones', name: 'Headphones' },
  { id: 'beanie', name: 'Pom Beanie' },
  { id: 'bunny', name: 'Bunny Ears' },
  { id: 'cat', name: 'Cat Ears' },
  { id: 'cowboy', name: 'Cowboy Hat' },
  { id: 'beret', name: 'Beret' },
  { id: 'bow', name: 'Big Bow' },
  { id: 'viking', name: 'Viking Horns', unlock: { label: 'Play 5 rounds', test: (s) => s.rounds >= 5 } },
  { id: 'wizard', name: 'Wizard Hat', unlock: { label: 'Escape as imposter twice', test: (s) => s.escapes >= 2 } },
  { id: 'halo', name: 'Totally Innocent Halo', unlock: { label: 'Catch the imposter 5 times', test: (s) => s.catches >= 5 } },
  { id: 'crown', name: 'Royal Crown', unlock: { label: 'Win 5 rounds', test: (s) => s.wins >= 5 } },
];

export const ACCS: Item[] = [
  { id: 'none', name: 'Nothing' },
  { id: 'scarf', name: 'Cozy Scarf' },
  { id: 'bowtie', name: 'Bow Tie' },
  { id: 'backpack', name: 'Backpack' },
  { id: 'balloon', name: 'Balloon' },
  { id: 'lei', name: 'Flower Lei' },
  { id: 'bell', name: 'Bell Collar' },
  { id: 'cape', name: 'Hero Cape', unlock: { label: 'Win 3 rounds', test: (s) => s.wins >= 3 } },
  { id: 'wings', name: 'Tiny Wings', unlock: { label: 'Play 8 rounds', test: (s) => s.rounds >= 8 } },
  { id: 'medal', name: 'Gold Medal', unlock: { label: 'Earn 6 points', test: (s) => s.points >= 6 } },
];

/** How the face area is presented when the live camera is off (or as the fallback). */
export const FACES: Item[] = [
  { id: 'classic', name: 'Bright Eyes' },
  { id: 'sleepy', name: 'Sleepy' },
  { id: 'cheeky', name: 'Cheeky Wink' },
  { id: 'star', name: 'Starstruck', unlock: { label: 'Escape as imposter 3 times', test: (s) => s.escapes >= 3 } },
];

export const DEFAULT_LOOK: Look = { color: 'bubblegum', pattern: 'belly', hat: 'none', acc: 'none', face: 'classic' };

const has = (list: Item[], id: unknown) => typeof id === 'string' && list.some((i) => i.id === id);

/** Coerces untrusted input into a valid look (used by the server on everything it receives). */
export function sanitizeLook(raw: unknown): Look {
  const r = (raw ?? {}) as Record<string, unknown>;
  return {
    color: has(COLORS, r.color) ? (r.color as string) : DEFAULT_LOOK.color,
    pattern: has(PATTERNS, r.pattern) ? (r.pattern as string) : DEFAULT_LOOK.pattern,
    hat: has(HATS, r.hat) ? (r.hat as string) : DEFAULT_LOOK.hat,
    acc: has(ACCS, r.acc) ? (r.acc as string) : DEFAULT_LOOK.acc,
    face: has(FACES, r.face) ? (r.face as string) : DEFAULT_LOOK.face,
  };
}

export function isUnlocked(item: Item, stats: Stats): boolean {
  return !item.unlock || item.unlock.test(stats);
}

export function colorOf(id: string): ColorItem {
  return COLORS.find((c) => c.id === id) ?? COLORS[0];
}

export function randomLook(rand: () => number = Math.random): Look {
  const free = <T extends Item>(l: T[]) => l.filter((i) => !i.unlock);
  const pick = <T,>(l: T[]) => l[Math.floor(rand() * l.length)];
  return { color: pick(free(COLORS)).id, pattern: pick(free(PATTERNS)).id, hat: pick(free(HATS)).id, acc: pick(free(ACCS)).id, face: pick(free(FACES)).id };
}
