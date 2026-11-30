import type { RoundResult } from './types.ts';

/**
 * The single source of truth for how a game is decided and scored.
 * Used by the online server and by the offline pass-the-device engine.
 *
 *  - An imposter is CAUGHT only when they got more votes than every crewmate (a tie lets them slip away).
 *  - Each imposter who escapes -> +2. A caught imposter -> +0.
 *  - Every crewmate who voted for a real imposter -> +1 when the crew wins.
 *  - The crew wins the game only when every imposter was caught.
 */
export const POINTS = { imposterEscape: 2, crewCorrectVote: 1 } as const;

export function scoreRound(input: {
  playerIds: string[];
  imposterIds?: string[];
  imposterId?: string;
  word: string;
  category: string;
  votes: Record<string, string>;
}): RoundResult {
  const { playerIds, word, category } = input;
  const imposterIds = input.imposterIds ?? (input.imposterId ? [input.imposterId] : []);
  const imps = new Set(imposterIds);
  const valid = new Set(playerIds);
  const votes: Record<string, string> = {};
  const tally: Record<string, number> = {};
  for (const [voter, target] of Object.entries(input.votes)) {
    if (!valid.has(voter) || !valid.has(target) || voter === target) continue;
    votes[voter] = target;
    tally[target] = (tally[target] ?? 0) + 1;
  }
  const crewTop = Math.max(0, ...playerIds.filter((id) => !imps.has(id)).map((id) => tally[id] ?? 0));
  const caughtIds = imposterIds.filter((id) => (tally[id] ?? 0) > crewTop);
  const caught = imposterIds.length > 0 && caughtIds.length === imposterIds.length;

  const deltas: Record<string, number> = {};
  for (const id of playerIds) deltas[id] = 0;
  for (const id of imposterIds) if (!caughtIds.includes(id) && id in deltas) deltas[id] += POINTS.imposterEscape;
  for (const [voter, target] of Object.entries(votes)) {
    if (caught && !imps.has(voter) && imps.has(target)) deltas[voter] += POINTS.crewCorrectVote;
  }
  return { imposterIds, caughtIds, imposterId: imposterIds[0] ?? '', word, category, votes, tally, caught, winner: caught ? 'crew' : 'imposter', deltas };
}

/**
 * Chooses this game's imposters at random, but evened out over time: players who have been
 * imposter more often, and last game's imposters, are less likely (never impossible) to be picked.
 * Keeping everyone possible matters: a hard "never the same person twice" rule would let
 * crewmates in small groups work out who the imposter must be.
 */
export function pickImposters(
  playerIds: string[],
  count: number,
  timesImposter: Record<string, number>,
  lastImposters: Set<string>,
  rand: () => number = Math.random,
): string[] {
  const n = Math.max(1, Math.min(count, playerIds.length));
  const left = playerIds.slice();
  const chosen: string[] = [];
  while (chosen.length < n && left.length) {
    const weights = left.map((id) => (1 / (1 + (timesImposter[id] ?? 0))) * (lastImposters.has(id) ? 0.5 : 1));
    let x = rand() * weights.reduce((a, b) => a + b, 0);
    let i = 0;
    while (i < left.length - 1 && (x -= weights[i]) > 0) i++;
    chosen.push(left.splice(i, 1)[0]);
  }
  return chosen;
}
