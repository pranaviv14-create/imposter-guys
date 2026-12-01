import type pg from 'pg';
import type { ReportRecord, ReportStore, ReportWrite } from './reports.ts';

type Row = {
  id: string; created_at: Date; room_code: string; room_instance: string; reporter_seat: string; reporter_name: string;
  target_seat: string; target_name: string; reason: string; details: string; recent_chat: string[]; request_id: string;
  review_status: string; review_owner: string | null; reviewed_at: Date | null; review_note: string | null;
};

const toRecord = (r: Row): ReportRecord => ({
  id: r.id,
  at: r.created_at.toISOString(),
  room: r.room_code,
  roomInstance: r.room_instance,
  requestId: r.request_id,
  reporter: { id: r.reporter_seat, name: r.reporter_name },
  target: { id: r.target_seat, name: r.target_name },
  reason: r.reason,
  details: r.details,
  recentChat: r.recent_chat,
  review: { status: r.review_status, owner: r.review_owner, reviewedAt: r.reviewed_at?.toISOString() ?? null, note: r.review_note },
});

/**
 * Reports in PostgreSQL (table created by migrations/001_reports.sql).
 *
 * A write succeeds only once the database has committed the row. The unique constraint on
 * (room_instance, reporter_seat, request_id) makes a retried submission land on the row that is
 * already there: the answer is `{ ok: true, duplicate: true }`, and no second row is created.
 * Rows older than the retention window are deleted on start and once a day.
 */
export class PgReports implements ReportStore {
  readonly kind = 'postgres';
  private timer: ReturnType<typeof setInterval>;

  constructor(private pool: pg.Pool, private retentionDays: number) {
    void this.prune().catch(() => {});
    this.timer = setInterval(() => { void this.prune().catch(() => {}); }, 24 * 3600_000);
    this.timer.unref();
  }

  async add(r: ReportRecord): Promise<ReportWrite> {
    try {
      const res = await this.pool.query(
        `INSERT INTO reports (created_at, room_code, room_instance, reporter_seat, reporter_name, target_seat, target_name, reason, details, recent_chat, request_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11)
         ON CONFLICT ON CONSTRAINT reports_submission_unique DO NOTHING
         RETURNING id`,
        [r.at, r.room, r.roomInstance, r.reporter.id, r.reporter.name, r.target.id, r.target.name, r.reason, r.details, JSON.stringify(r.recentChat.slice(-5)), r.requestId],
      );
      return res.rowCount === 1 ? { ok: true } : { ok: true, duplicate: true };
    } catch (e) {
      // only the error code or a connection message, never the report's contents
      console.error('could not save a report:', (e as { code?: string }).code ?? (e as Error).message);
      return { ok: false, error: 'storage' };
    }
  }

  async list(limit = 200): Promise<ReportRecord[]> {
    const res = await this.pool.query<Row>('SELECT * FROM reports ORDER BY created_at DESC, id DESC LIMIT $1', [Math.max(1, Math.min(1000, limit))]);
    return res.rows.map(toRecord);
  }

  /** Deletes reports older than the retention window; returns how many were removed. */
  async prune(now = new Date()): Promise<number> {
    const res = await this.pool.query('DELETE FROM reports WHERE created_at < $1::timestamptz - make_interval(days => $2::int)', [now.toISOString(), this.retentionDays]);
    return res.rowCount ?? 0;
  }

  async close() { clearInterval(this.timer); await this.pool.end(); }
}

/** Moderator actions (used by the `db` command line, see OPERATIONS.md). */
export async function assignReport(pool: pg.Pool, id: string, owner: string) {
  const res = await pool.query(`UPDATE reports SET review_owner = $2, review_status = CASE WHEN review_status = 'open' THEN 'in_review' ELSE review_status END WHERE id = $1`, [id, owner]);
  return res.rowCount ?? 0;
}

export async function closeReport(pool: pg.Pool, id: string, status: 'actioned' | 'dismissed', note: string) {
  const res = await pool.query(`UPDATE reports SET review_status = $2, reviewed_at = now(), review_note = NULLIF($3, '') WHERE id = $1`, [id, status, note.slice(0, 500)]);
  return res.rowCount ?? 0;
}
