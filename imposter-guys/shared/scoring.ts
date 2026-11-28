import type { RoundResult } from './types.ts';

/**
 * The single source of truth for how a game is decided and scored.
 * Used by the online server and by the offline pass-the-device engine.
 *
 *  - An imposter is CAUGHT only when they got more votes than every crewmate (a tie lets them slip away).
 *  - Each imposter who escapes -> +1. A caught imposter -> +0.
 *  - Every crewmate who voted for a real imposter -> +1 (good detective work always pays).
 *  - The crew wins the game only when every imposter was caught.
 */
export const POINTS = { imposterEscape: 1, crewCorrectVote: 1 } as const;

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
    if (!imps.has(voter) && imps.has(target)) deltas[voter] += POINTS.crewCorrectVote;
  }
  return { imposterIds, caughtIds, imposterId: imposterIds[0] ?? '', word, category, votes, tally, caught, winner: caught ? 'crew' : 'imposter', deltas };
}
