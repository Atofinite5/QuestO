import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Pool, PoolClient, QueryResult, QueryResultRow } from 'pg';
import { env } from '../config/env.js';

let pool: Pool | null = null;
let pgHealthy = false;
let lastPgError = '';
let backoffUntil = 0;

function isValidDbUrl(raw: string): boolean {
  const clean = raw.trim();
  return Boolean(clean && /^postgres(ql)?:\/\//i.test(clean) && !clean.includes('[YOUR-'));
}

export function getPgPool(): Pool | null {
  if (!isValidDbUrl(env.databaseUrl)) return null;
  if (Date.now() < backoffUntil) return null;

  if (!pool) {
    const url = env.databaseUrl.trim();
    const isLocal = url.includes('localhost') || url.includes('127.0.0.1');
    pool = new Pool({
      connectionString: url,
      max: 3, // Low footprint for 1 GB RAM Oracle E2.1.Micro VM
      idleTimeoutMillis: 15_000,
      connectionTimeoutMillis: 4_500,
      ssl: isLocal ? false : { rejectUnauthorized: false },
    });
    pool.on('error', (err) => {
      pgHealthy = false;
      lastPgError = err?.message || 'Postgres pool error';
    });
  }
  return pool;
}

export async function pgQuery<T extends QueryResultRow = any>(
  sql: string,
  params: unknown[] = []
): Promise<QueryResult<T> | null> {
  const p = getPgPool();
  if (!p) return null;
  try {
    const res = await p.query<T>(sql, params);
    pgHealthy = true;
    lastPgError = '';
    return res;
  } catch (err) {
    pgHealthy = false;
    lastPgError = err instanceof Error ? err.message : 'Postgres query failed';
    if (/ECONNREFUSED|ETIMEDOUT|ENOTFOUND|ENETUNREACH|EAI_AGAIN/i.test(lastPgError)) {
      backoffUntil = Date.now() + 30_000;
    }
    return null;
  }
}

export async function withPgTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T | null> {
  const p = getPgPool();
  if (!p) return null;
  let client: PoolClient | null = null;
  try {
    client = await p.connect();
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    pgHealthy = true;
    lastPgError = '';
    return result;
  } catch (err) {
    if (client) {
      await client.query('ROLLBACK').catch(() => {});
    }
    const msg = err instanceof Error ? err.message : 'Postgres transaction failed';
    if (/ECONNREFUSED|ETIMEDOUT|ENOTFOUND|ENETUNREACH|EAI_AGAIN/i.test(msg)) {
      pgHealthy = false;
      lastPgError = msg;
      backoffUntil = Date.now() + 30_000;
      return null;
    }
    throw err;
  } finally {
    client?.release();
  }
}

export async function ensureMigrationSchema(): Promise<{ applied: boolean; reason?: string }> {
  const p = getPgPool();
  if (!p) {
    return { applied: false, reason: 'DATABASE_URL not configured or unreachable' };
  }
  try {
    const migrationPath = path.resolve(
      path.dirname(fileURLToPath(import.meta.url)),
      '../../../supabase/migrations/202612070001_job_outbox_and_devices.sql'
    );
    if (!fs.existsSync(migrationPath)) {
      return { applied: false, reason: 'Migration file not found' };
    }
    const sql = fs.readFileSync(migrationPath, 'utf8');
    await p.query(sql);
    pgHealthy = true;
    lastPgError = '';
    return { applied: true };
  } catch (err) {
    lastPgError = err instanceof Error ? err.message : 'Migration apply failed';
    return { applied: false, reason: lastPgError };
  }
}

export function getPgStatus(): { configured: boolean; connected: boolean; lastError?: string } {
  return {
    configured: isValidDbUrl(env.databaseUrl),
    connected: pgHealthy,
    ...(lastPgError ? { lastError: lastPgError } : {}),
  };
}

export async function closePgPool(): Promise<void> {
  if (pool) {
    await pool.end().catch(() => {});
    pool = null;
    pgHealthy = false;
  }
}
