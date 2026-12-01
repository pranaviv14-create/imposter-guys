/**
 * Database and moderation commands (needs DATABASE_URL; see OPERATIONS.md "Reviewing reports").
 *
 *   npm run db -- migrate                         apply pending migrations
 *   npm run db -- list [--all] [--limit N]        open / in-review reports, newest first (--all: every status)
 *   npm run db -- assign <id> "<moderator>"       set the review owner (open -> in_review)
 *   npm run db -- close <id> actioned|dismissed ["note"]
 *   npm run db -- prune                           delete reports older than REPORT_RETENTION_DAYS (also runs daily in the server)
 *
 * In development (no build): npx tsx server/db-cli.ts <command> ...
 */
import { loadConfig } from './config.ts';
import { createPool, migrate } from './db.ts';
import { PgReports, assignReport, closeReport } from './reports-pg.ts';

const cfg = loadConfig();
const [cmd, ...args] = process.argv.slice(2);
const usage = () => { console.error('usage: db migrate | list [--all] [--limit N] | assign <id> "<moderator>" | close <id> actioned|dismissed ["note"] | prune'); process.exit(2); };
if (!cfg.databaseUrl) { console.error('DATABASE_URL is not set.'); process.exit(2); }
if (!cmd) usage();

const pool = createPool(cfg.databaseUrl, { ssl: cfg.databaseSsl });
try {
  if (cmd === 'migrate') {
    const applied = await migrate(pool);
    console.log(applied.length ? `applied: ${applied.join(', ')}` : 'schema up to date');
  } else if (cmd === 'list') {
    const all = args.includes('--all');
    const li = args.indexOf('--limit');
    const limit = li >= 0 ? Number(args[li + 1]) || 50 : 50;
    const res = await pool.query(
      `SELECT id, created_at, room_code, reason, reporter_name, target_name, details, recent_chat, review_status, review_owner
         FROM reports ${all ? '' : `WHERE review_status IN ('open', 'in_review')`} ORDER BY created_at DESC LIMIT $1`, [limit]);
    if (!res.rows.length) console.log(all ? 'no reports' : 'no open reports');
    for (const r of res.rows) {
      console.log(`#${r.id}  ${r.created_at.toISOString()}  room ${r.room_code}  [${r.review_status}${r.review_owner ? ` · ${r.review_owner}` : ''}]`);
      console.log(`    ${r.reporter_name} reported ${r.target_name} for ${r.reason}${r.details ? `: "${r.details}"` : ''}`);
      if (r.recent_chat.length) console.log(`    recent chat: ${r.recent_chat.map((c: string) => JSON.stringify(c)).join(' · ')}`);
    }
  } else if (cmd === 'assign') {
    const [id, owner] = args;
    if (!id || !owner) usage();
    console.log((await assignReport(pool, id, owner)) ? `report #${id} assigned to ${owner}` : `no report #${id}`);
  } else if (cmd === 'close') {
    const [id, status, note = ''] = args;
    if (!id || (status !== 'actioned' && status !== 'dismissed')) usage();
    console.log((await closeReport(pool, id, status as 'actioned' | 'dismissed', note)) ? `report #${id} ${status}` : `no report #${id}`);
  } else if (cmd === 'prune') {
    const store = new PgReports(pool, cfg.reports.retentionDays);
    console.log(`deleted ${await store.prune()} report(s) older than ${cfg.reports.retentionDays} days`);
  } else usage();
} finally {
  await pool.end().catch(() => {});
}
