import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { LeaderRow, RoundResult } from '../shared/types.ts';
import type { Member } from './room.ts';

/**
 * Tiny file-backed global leaderboard. Keys are a hash of the device's profile secret.
 *
 * OFF by default (LEADERBOARD_ENABLED). It is not fit for public rankings yet: a JSON file on one
 * server is lost on redeploys of free hosts, and anonymous device secrets are self-declared, so
 * anyone can farm points with private rooms full of their own tabs. See README ("Leaderboard").
 * When enabled, each (room, game, player) result is counted at most once.
 */
export class Leaderboard {
  private rows: Record<string, LeaderRow> = {};
  private counted = new Set<string>();
  private dirty: ReturnType<typeof setTimeout> | null = null;

  constructor(private file: string) {
    try { this.rows = JSON.parse(readFileSync(file, 'utf8')); } catch { /* first run */ }
  }

  /** `matchKey` identifies one finished game (room code + game number); repeats are ignored. */
  record(result: RoundResult, members: Member[], matchKey: string) {
    for (const m of members) {
      if (!m.profile) continue;
      const once = `${matchKey}|${m.id}`;
      if (this.counted.has(once)) continue;
      this.counted.add(once);
      if (this.counted.size > 200_000) this.counted.clear();
      const key = createHash('sha256').update(m.profile).digest('hex').slice(0, 20);
      const row = (this.rows[key] ??= { name: m.name, look: m.look, rounds: 0, wins: 0, imposterRounds: 0, escapes: 0, points: 0 });
      const imposter = result.imposterIds.includes(m.id);
      const escaped = imposter && !result.caughtIds.includes(m.id);
      row.name = m.name;
      row.look = m.look;
      row.rounds++;
      row.points += result.deltas[m.id] ?? 0;
      if (imposter) { row.imposterRounds++; if (escaped) { row.escapes++; row.wins++; } }
      else if (result.caught) row.wins++;
    }
    if (!this.dirty) this.dirty = setTimeout(() => this.flush(), 2000);
  }

  top(n = 50): LeaderRow[] {
    return Object.values(this.rows).sort((a, b) => b.points - a.points || b.wins - a.wins || a.rounds - b.rounds).slice(0, n);
  }

  flush() {
    this.dirty = null;
    try { mkdirSync(dirname(this.file), { recursive: true }); writeFileSync(this.file, JSON.stringify(this.rows)); } catch (e) { console.error('leaderboard save failed', e); }
  }
}
