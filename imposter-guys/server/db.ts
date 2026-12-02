import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import pg from 'pg';

/**
 * PostgreSQL connection and migrations.
 *
 * DATABASE_URL is a normal Postgres connection string. For a managed database reached over the
 * internet, add `?sslmode=require` (or set DATABASE_SSL=require); an internal address on the
 * same host network can usually go without TLS.
 */
export function createPool(url: string, opts: { ssl?: string } = {}): pg.Pool {
  const ssl = opts.ssl === 'require' ? { rejectUnauthorized: false } : opts.ssl === 'verify' ? { rejectUnauthorized: true } : undefined;
  const pool = new pg.Pool({
    connectionString: url,
    ssl,
    max: 5,
    // a slow or unreachable database must fail the write quickly so the player gets a retryable error
    connectionTimeoutMillis: 5_000,
    statement_timeout: 5_000,
    query_timeout: 6_000,
    idleTimeoutMillis: 30_000,
    application_name: 'imposter-guys',
  });
  // an idle client losing its connection must not crash the game server; never log query contents
  pool.on('error', (e) => console.error('database connection error:', (e as { code?: string }).code ?? e.message));
  return pool;
}

const LOCK_ID = 7_262_001; // pg_advisory_lock key: one migrator at a time, even with several servers starting

/**
 * Applies every migrations/NNN_*.sql file not applied yet, in name order, each in its own
 * transaction, and records it in schema_migrations. Safe to run on every start.
 * Returns the names applied by this run.
 */
export async function migrate(pool: pg.Pool, dir = resolve(process.env.MIGRATIONS_DIR ?? 'migrations')): Promise<string[]> {
  const files = readdirSync(dir).filter((f) => /^\d+_[\w-]+\.sql$/.test(f)).sort();
  const client = await pool.connect();
  const applied: string[] = [];
  try {
    await client.query('SELECT pg_advisory_lock($1)', [LOCK_ID]);
    await client.query('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
    const done = new Set((await client.query<{ name: string }>('SELECT name FROM schema_migrations')).rows.map((r) => r.name));
    for (const f of files) {
      if (done.has(f)) continue;
      await client.query('BEGIN');
      try {
        await client.query(readFileSync(resolve(dir, f), 'utf8'));
        await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [f]);
        await client.query('COMMIT');
        applied.push(f);
      } catch (e) {
        await client.query('ROLLBACK');
        throw new Error(`migration ${f} failed: ${(e as Error).message}`);
      }
    }
  } finally {
    await client.query('SELECT pg_advisory_unlock($1)', [LOCK_ID]).catch(() => {});
    client.release();
  }
  return applied;
}
