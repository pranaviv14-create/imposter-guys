import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

/**
 * Player reports, stored as one JSON line each in DATA_DIR/reports.jsonl.
 *
 * Kept on purpose: when, which room, who reported whom (in-room id + display name), the
 * reason, an optional short note, and the reported player's last 5 chat lines as context.
 * NOT kept: IP addresses, session tokens, device secrets, audio, video or the secret word.
 * Lines older than REPORT_RETENTION_DAYS are deleted on startup and once a day.
 * Review: GET /api/reports with "Authorization: Bearer <REPORTS_ADMIN_TOKEN>", or read the file.
 */
export interface ReportRecord {
  at: string;
  room: string;
  reporter: { id: string; name: string };
  target: { id: string; name: string };
  reason: string;
  details: string;
  recentChat: string[];
}

/** What a report store says about one write. `ok: false` means nothing was saved. */
export type ReportWrite = { ok: true } | { ok: false; error: string };

/** Anything that can store reports (the file store below, or a durable service later). */
export interface ReportStore {
  add(r: ReportRecord): ReportWrite | Promise<ReportWrite>;
  list(limit?: number): ReportRecord[] | Promise<ReportRecord[]>;
}

export class Reports implements ReportStore {
  constructor(private file: string, private retentionDays: number) {
    this.prune();
    setInterval(() => this.prune(), 24 * 3600_000).unref();
  }

  /** Appends one report; succeeds only once the line is in the file. */
  add(r: ReportRecord): ReportWrite {
    try {
      mkdirSync(dirname(this.file), { recursive: true });
      appendFileSync(this.file, `${JSON.stringify(r)}\n`);
      return { ok: true };
    } catch (e) {
      // the message (an OS error) never contains report contents
      console.error('could not save a report:', (e as Error).message);
      return { ok: false, error: 'storage' };
    }
  }

  list(limit = 200): ReportRecord[] {
    if (!existsSync(this.file)) return [];
    return readFileSync(this.file, 'utf8').split('\n').filter(Boolean).slice(-limit).map((l) => JSON.parse(l) as ReportRecord).reverse();
  }

  prune(now = Date.now()) {
    if (!existsSync(this.file)) return;
    const cutoff = now - this.retentionDays * 24 * 3600_000;
    const lines = readFileSync(this.file, 'utf8').split('\n').filter(Boolean);
    const keep = lines.filter((l) => { try { return Date.parse((JSON.parse(l) as ReportRecord).at) >= cutoff; } catch { return false; } });
    if (keep.length !== lines.length) writeFileSync(this.file, keep.map((l) => `${l}\n`).join(''));
  }
}
