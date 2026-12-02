import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

/**
 * Player reports. Two stores implement `ReportStore`:
 * - `PgReports` (server/reports-pg.ts): PostgreSQL, used whenever DATABASE_URL is set. Durable.
 * - `Reports` (below): one JSON line each in DATA_DIR/reports.jsonl, for local development.
 *
 * Kept on purpose: when, which room, who reported whom (in-room seat id + display name), the
 * reason, an optional short note, and the reported player's last 5 chat lines as context.
 * NOT kept: IP addresses, session tokens, device secrets, audio, video or the secret word.
 * Reports older than REPORT_RETENTION_DAYS are deleted on startup and once a day.
 * Review: GET /api/reports with "Authorization: Bearer <REPORTS_ADMIN_TOKEN>" (see OPERATIONS.md).
 */
export interface ReportRecord {
  /** assigned by the store (database row id); absent before saving */
  id?: string;
  at: string;
  room: string;
  /** one live room (room codes are reused over time; this id is not) */
  roomInstance: string;
  /** the client's id for this submission; a retry reuses it */
  requestId: string;
  reporter: { id: string; name: string };
  target: { id: string; name: string };
  reason: string;
  details: string;
  recentChat: string[];
  /** moderation state (database store only) */
  review?: { status: string; owner: string | null; reviewedAt: string | null; note: string | null };
}

/**
 * What a report store says about one write. `ok: false` means nothing was saved.
 * `duplicate: true` means this submission (room instance + reporter seat + request id) was
 * already saved earlier: nothing new was written.
 */
export type ReportWrite = { ok: true; duplicate?: boolean } | { ok: false; error: string };

/** Anything that can store reports. */
export interface ReportStore {
  readonly kind?: string;
  add(r: ReportRecord): ReportWrite | Promise<ReportWrite>;
  list(limit?: number): ReportRecord[] | Promise<ReportRecord[]>;
  close?(): void | Promise<void>;
}

const key = (r: ReportRecord) => `${r.roomInstance}\u0000${r.reporter.id}\u0000${r.requestId}`;

/** Local-development store: a JSON-lines file. Lost on hosts that wipe the disk on redeploy. */
export class Reports implements ReportStore {
  readonly kind = 'file';
  private seen = new Set<string>();
  private timer: ReturnType<typeof setInterval>;

  constructor(private file: string, private retentionDays: number) {
    this.prune();
    for (const r of this.read()) if (r.roomInstance && r.requestId) this.seen.add(key(r));
    this.timer = setInterval(() => this.prune(), 24 * 3600_000);
    this.timer.unref();
  }

  /** Appends one report; succeeds only once the line is in the file. A repeat of a saved submission writes nothing. */
  add(r: ReportRecord): ReportWrite {
    if (this.seen.has(key(r))) return { ok: true, duplicate: true };
    try {
      mkdirSync(dirname(this.file), { recursive: true });
      appendFileSync(this.file, `${JSON.stringify(r)}\n`);
      this.seen.add(key(r));
      return { ok: true };
    } catch (e) {
      // the message (an OS error) never contains report contents
      console.error('could not save a report:', (e as Error).message);
      return { ok: false, error: 'storage' };
    }
  }

  list(limit = 200): ReportRecord[] {
    return this.read().slice(-limit).reverse();
  }

  private read(): ReportRecord[] {
    if (!existsSync(this.file)) return [];
    try {
      return readFileSync(this.file, 'utf8').split('\n').filter(Boolean).flatMap((l) => { try { return [JSON.parse(l) as ReportRecord]; } catch { return []; } });
    } catch { return []; }
  }

  prune(now = Date.now()) {
    if (!existsSync(this.file)) return;
    const cutoff = now - this.retentionDays * 24 * 3600_000;
    let lines: string[];
    try { lines = readFileSync(this.file, 'utf8').split('\n').filter(Boolean); } catch { return; }
    const keep = lines.filter((l) => { try { return Date.parse((JSON.parse(l) as ReportRecord).at) >= cutoff; } catch { return false; } });
    if (keep.length !== lines.length) writeFileSync(this.file, keep.map((l) => `${l}\n`).join(''));
  }

  close() { clearInterval(this.timer); }
}
