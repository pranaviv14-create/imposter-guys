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

export class Reports {
  constructor(private file: string, private retentionDays: number) {
    this.prune();
    setInterval(() => this.prune(), 24 * 3600_000).unref();
  }

  add(r: ReportRecord) {
    try {
      mkdirSync(dirname(this.file), { recursive: true });
      appendFileSync(this.file, `${JSON.stringify(r)}\n`);
    } catch (e) {
      console.error('could not save a report:', (e as Error).message);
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
