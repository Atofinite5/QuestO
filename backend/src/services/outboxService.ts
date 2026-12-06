import crypto from 'node:crypto';
import os from 'node:os';
import { env } from '../config/env.js';
import { JobOutboxRecord, OutboxJobStatus, OutboxJobType, store } from '../store/memoryStore.js';
import { getSupabaseClient } from './dataService.js';
import { pgQuery, withPgTransaction } from './pgPool.js';
import { RabbitService } from './rabbitService.js';
import { RedisService } from './redisService.js';

export type OutboxJobHandler = (job: JobOutboxRecord) => Promise<Record<string, unknown> | void>;

const RETRY_DELAYS_MS = [5_000, 30_000, 120_000];
const WORKER_ID = `worker-${os.hostname()}-${process.pid}`;
const handlers = new Map<OutboxJobType, OutboxJobHandler>();

let sweepTimer: NodeJS.Timeout | null = null;
let heartbeatTimer: NodeJS.Timeout | null = null;
let sweepInFlight = false;
let initialized = false;

function routingKeyForType(jobType: OutboxJobType): string {
  switch (jobType) {
    case 'verify_task':
      return 'verify.task';
    case 'verify_standup':
      return 'verify.standup';
    case 'ai_async':
      return 'ai.async';
    case 'dispatch_email':
      return 'sync.email';
    case 'dispatch_slack':
      return 'sync.slack';
    case 'dispatch_n8n':
      return 'sync.n8n';
    case 'sync_sheets':
      return 'sync.sheets';
  }
}

function mapOutboxFromDb(r: any): JobOutboxRecord {
  return {
    id: String(r.id),
    orgId: String(r.org_id || ''),
    jobType: r.job_type as OutboxJobType,
    routingKey: String(r.routing_key || routingKeyForType(r.job_type)),
    payload: r.payload && typeof r.payload === 'object' ? r.payload : {},
    status: r.status as OutboxJobStatus,
    idempotencyKey: r.idempotency_key || undefined,
    attempts: Number(r.attempts || 0),
    maxAttempts: Number(r.max_attempts || 4),
    lastError: String(r.last_error || ''),
    nextRetryAt: r.next_retry_at ? new Date(r.next_retry_at).toISOString() : null,
    workerId: String(r.worker_id || ''),
    result: r.result && typeof r.result === 'object' ? r.result : null,
    createdAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
    updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : new Date().toISOString(),
    startedAt: r.started_at ? new Date(r.started_at).toISOString() : null,
    completedAt: r.completed_at ? new Date(r.completed_at).toISOString() : null,
  };
}

function mapOutboxToSupabase(job: JobOutboxRecord): Record<string, unknown> {
  return {
    id: job.id,
    org_id: job.orgId || '',
    job_type: job.jobType,
    routing_key: job.routingKey,
    payload: job.payload || {},
    status: job.status,
    idempotency_key: job.idempotencyKey || null,
    attempts: job.attempts,
    max_attempts: job.maxAttempts,
    last_error: job.lastError || '',
    next_retry_at: job.nextRetryAt || null,
    worker_id: job.workerId || '',
    result: job.result || null,
    created_at: job.createdAt,
    updated_at: job.updatedAt,
    started_at: job.startedAt || null,
    completed_at: job.completedAt || null,
  };
}

function syncMemoryRow(job: JobOutboxRecord): void {
  const idx = store.jobOutbox.findIndex((j) => j.id === job.id);
  if (idx >= 0) {
    store.jobOutbox[idx] = job;
  } else {
    store.jobOutbox.unshift(job);
    if (store.jobOutbox.length > 500) store.jobOutbox.length = 500;
  }
}

async function persistRow(job: JobOutboxRecord): Promise<void> {
  syncMemoryRow(job);
  const res = await pgQuery(
    `INSERT INTO public.job_outbox (
       id, org_id, job_type, routing_key, payload, status, idempotency_key,
       attempts, max_attempts, last_error, next_retry_at, worker_id, result,
       created_at, updated_at, started_at, completed_at
     ) VALUES ($1,$2,$3,$4,$5::jsonb,$6,$7,$8,$9,$10,$11,$12,$13::jsonb,$14,$15,$16,$17)
     ON CONFLICT (id) DO UPDATE SET
       status = EXCLUDED.status,
       attempts = EXCLUDED.attempts,
       last_error = EXCLUDED.last_error,
       next_retry_at = EXCLUDED.next_retry_at,
       worker_id = EXCLUDED.worker_id,
       result = EXCLUDED.result,
       updated_at = EXCLUDED.updated_at,
       started_at = EXCLUDED.started_at,
       completed_at = EXCLUDED.completed_at`,
    [
      job.id,
      job.orgId || '',
      job.jobType,
      job.routingKey,
      JSON.stringify(job.payload || {}),
      job.status,
      job.idempotencyKey || null,
      job.attempts,
      job.maxAttempts,
      job.lastError || '',
      job.nextRetryAt || null,
      job.workerId || '',
      job.result ? JSON.stringify(job.result) : null,
      job.createdAt,
      job.updatedAt,
      job.startedAt || null,
      job.completedAt || null,
    ]
  );
  if (!res) {
    const sb = getSupabaseClient();
    if (sb) {
      await sb.from('job_outbox').upsert(mapOutboxToSupabase(job)).then(
        () => {},
        () => {}
      );
    }
  }
}

async function loadJob(jobId: string): Promise<JobOutboxRecord | null> {
  const res = await pgQuery('SELECT * FROM public.job_outbox WHERE id = $1 LIMIT 1', [jobId]);
  if (res && res.rows[0]) {
    const mapped = mapOutboxFromDb(res.rows[0]);
    syncMemoryRow(mapped);
    return mapped;
  }
  const sb = getSupabaseClient();
  if (sb) {
    const { data, error } = await sb.from('job_outbox').select('*').eq('id', jobId).maybeSingle();
    if (!error && data) {
      const mapped = mapOutboxFromDb(data);
      syncMemoryRow(mapped);
      return mapped;
    }
  }
  return store.jobOutbox.find((j) => j.id === jobId) || null;
}

async function markQueuedIfPending(jobId: string): Promise<void> {
  const res = await pgQuery(
    `UPDATE public.job_outbox
     SET status = 'queued', updated_at = now()
     WHERE id = $1 AND status = 'pending'
     RETURNING *`,
    [jobId]
  );
  if (res) {
    if (res.rows[0]) syncMemoryRow(mapOutboxFromDb(res.rows[0]));
    return;
  }
  const mem = store.jobOutbox.find((j) => j.id === jobId);
  if (mem && mem.status === 'pending') {
    mem.status = 'queued';
    mem.updatedAt = new Date().toISOString();
    const sb = getSupabaseClient();
    if (sb) {
      await sb.from('job_outbox').update({ status: 'queued', updated_at: mem.updatedAt }).eq('id', jobId).eq('status', 'pending').then(
        () => {},
        () => {}
      );
    }
  }
}

async function claimJob(jobId: string): Promise<JobOutboxRecord | null> {
  const res = await pgQuery(
    `UPDATE public.job_outbox
     SET status = 'processing',
         worker_id = $2,
         started_at = COALESCE(started_at, now()),
         updated_at = now(),
         attempts = attempts + 1
     WHERE id = $1
       AND status IN ('pending', 'queued', 'retry_scheduled')
     RETURNING *`,
    [jobId, WORKER_ID]
  );
  if (res) {
    if (!res.rows[0]) return null;
    const claimed = mapOutboxFromDb(res.rows[0]);
    syncMemoryRow(claimed);
    return claimed;
  }

  // Fallback atomic claim via memoryStore + Supabase
  const mem = store.jobOutbox.find((j) => j.id === jobId);
  if (mem && !['pending', 'queued', 'retry_scheduled'].includes(mem.status)) {
    return null;
  }
  const loaded = mem || (await loadJob(jobId));
  if (!loaded || !['pending', 'queued', 'retry_scheduled'].includes(loaded.status)) {
    return null;
  }
  const nowIso = new Date().toISOString();
  loaded.status = 'processing';
  loaded.workerId = WORKER_ID;
  loaded.startedAt = loaded.startedAt || nowIso;
  loaded.updatedAt = nowIso;
  loaded.attempts += 1;
  await persistRow(loaded);
  return loaded;
}

async function markCompleted(job: JobOutboxRecord, result?: Record<string, unknown> | null): Promise<JobOutboxRecord> {
  const nowIso = new Date().toISOString();
  job.status = 'completed';
  job.lastError = '';
  job.nextRetryAt = null;
  job.result = result ?? null;
  job.updatedAt = nowIso;
  job.completedAt = nowIso;
  await persistRow(job);
  return job;
}

async function markFailureAndScheduleRetry(
  job: JobOutboxRecord,
  errorMsg: string
): Promise<{ status: 'retry_scheduled' | 'failed'; job: JobOutboxRecord; delayMs?: number }> {
  const nowIso = new Date().toISOString();
  job.lastError = String(errorMsg || 'Unknown job failure').slice(0, 1000);
  job.updatedAt = nowIso;

  if (job.attempts >= job.maxAttempts) {
    job.status = 'failed';
    job.nextRetryAt = null;
    await persistRow(job);
    return { status: 'failed', job };
  }

  const delayMs = RETRY_DELAYS_MS[Math.min(Math.max(0, job.attempts - 1), RETRY_DELAYS_MS.length - 1)];
  job.status = 'retry_scheduled';
  job.nextRetryAt = new Date(Date.now() + delayMs).toISOString();
  await persistRow(job);
  return { status: 'retry_scheduled', job, delayMs };
}

async function processClaimedJob(job: JobOutboxRecord): Promise<'ack' | 'retry' | 'dlq'> {
  const handler = handlers.get(job.jobType);
  if (!handler) {
    await markFailureAndScheduleRetry({ ...job, attempts: job.maxAttempts }, `No worker handler registered for ${job.jobType}`);
    return 'dlq';
  }

  try {
    const result = await handler(job);
    await markCompleted(job, result || null);
    return 'ack';
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    const outcome = await markFailureAndScheduleRetry(job, errMsg);
    if (outcome.status === 'failed') {
      return 'dlq';
    }
    if (RabbitService.isConnected()) {
      await RabbitService.scheduleRetry(
        job.routingKey,
        { jobId: job.id, orgId: job.orgId, jobType: job.jobType },
        job.attempts
      );
    }
    return 'retry';
  }
}

async function processJobById(jobId: string): Promise<'ack' | 'retry' | 'dlq'> {
  const claimed = await claimJob(jobId);
  if (!claimed) {
    // Already completed/processing/failed or missing — ack to prevent stuck redelivery
    return 'ack';
  }
  return processClaimedJob(claimed);
}

export const OutboxService = {
  getWorkerId(): string {
    return WORKER_ID;
  },

  registerHandler(jobType: OutboxJobType, handler: OutboxJobHandler): void {
    handlers.set(jobType, handler);
  },

  async enqueueJob(opts: {
    orgId?: string;
    jobType: OutboxJobType;
    routingKey?: string;
    payload: Record<string, unknown>;
    idempotencyKey?: string;
    maxAttempts?: number;
    executeInlineIfNoBroker?: boolean;
  }): Promise<{ job: JobOutboxRecord; deduplicated: boolean; publishedToBroker: boolean }> {
    const orgId = String(opts.orgId || '').trim();
    const routingKey = opts.routingKey || routingKeyForType(opts.jobType);
    const idempotencyKey = opts.idempotencyKey ? String(opts.idempotencyKey).trim() : undefined;

    // Rate-limit protection per org on async job bursts (very generous default: 240 jobs/min/org)
    if (orgId) {
      const rl = await RedisService.checkOrgRateLimit(orgId, 'outbox', 240, 60);
      if (!rl.allowed) {
        throw new Error(`Rate limit exceeded for organization ${orgId} (${rl.count}/${rl.limit} jobs/min).`);
      }
    }

    if (idempotencyKey) {
      const existingPg = await pgQuery(
        'SELECT * FROM public.job_outbox WHERE idempotency_key = $1 LIMIT 1',
        [idempotencyKey]
      );
      if (existingPg?.rows[0]) {
        const mapped = mapOutboxFromDb(existingPg.rows[0]);
        syncMemoryRow(mapped);
        return { job: mapped, deduplicated: true, publishedToBroker: false };
      }
      const existingMem = store.jobOutbox.find((j) => j.idempotencyKey === idempotencyKey);
      if (existingMem) {
        return { job: existingMem, deduplicated: true, publishedToBroker: false };
      }
    }

    const nowIso = new Date().toISOString();
    const job: JobOutboxRecord = {
      id: `job_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
      orgId,
      jobType: opts.jobType,
      routingKey,
      payload: opts.payload || {},
      status: 'pending',
      idempotencyKey,
      attempts: 0,
      maxAttempts: opts.maxAttempts ?? 4,
      lastError: '',
      nextRetryAt: null,
      workerId: '',
      result: null,
      createdAt: nowIso,
      updatedAt: nowIso,
      startedAt: null,
      completedAt: null,
    };

    // Transactional outbox write first
    const txResult = await withPgTransaction(async (client) => {
      if (idempotencyKey) {
        const dupe = await client.query('SELECT * FROM public.job_outbox WHERE idempotency_key = $1 LIMIT 1', [
          idempotencyKey,
        ]);
        if (dupe.rows[0]) {
          return { job: mapOutboxFromDb(dupe.rows[0]), deduplicated: true };
        }
      }
      const inserted = await client.query(
        `INSERT INTO public.job_outbox (
           id, org_id, job_type, routing_key, payload, status, idempotency_key,
           attempts, max_attempts, last_error, created_at, updated_at
         ) VALUES ($1,$2,$3,$4,$5::jsonb,$6,$7,$8,$9,$10,$11,$12)
         RETURNING *`,
        [
          job.id,
          job.orgId,
          job.jobType,
          job.routingKey,
          JSON.stringify(job.payload),
          job.status,
          job.idempotencyKey || null,
          0,
          job.maxAttempts,
          '',
          job.createdAt,
          job.updatedAt,
        ]
      );
      return { job: mapOutboxFromDb(inserted.rows[0]), deduplicated: false };
    });

    if (txResult?.deduplicated) {
      syncMemoryRow(txResult.job);
      return { job: txResult.job, deduplicated: true, publishedToBroker: false };
    }

    const persistedJob = txResult?.job || job;
    if (!txResult) {
      await persistRow(persistedJob);
    } else {
      syncMemoryRow(persistedJob);
    }

    let publishedToBroker = false;
    if (RabbitService.isConnected()) {
      publishedToBroker = await RabbitService.publishJob(
        persistedJob.routingKey,
        { jobId: persistedJob.id, orgId: persistedJob.orgId, jobType: persistedJob.jobType },
        { attempt: 0 }
      );
      if (publishedToBroker) {
        await markQueuedIfPending(persistedJob.id);
      }
    }

    // Graceful fallback when RabbitMQ env is unset or disconnected: run inline asynchronously
    if (!publishedToBroker && opts.executeInlineIfNoBroker !== false && !RabbitService.isConfigured()) {
      setImmediate(() => {
        void processJobById(persistedJob.id);
      });
    }

    return { job: persistedJob, deduplicated: false, publishedToBroker };
  },

  /**
   * Executes an operation immediately while persisting an ACID outbox record.
   * If execution throws, the failure is persisted (`retry_scheduled` / `failed`) and queued for RabbitMQ retry.
   */
  async executeAndTrack<T>(
    opts: {
      orgId?: string;
      jobType: OutboxJobType;
      routingKey?: string;
      payload: Record<string, unknown>;
      idempotencyKey?: string;
      maxAttempts?: number;
    },
    fn: () => Promise<T>
  ): Promise<{ value: T; job: JobOutboxRecord }> {
    const nowIso = new Date().toISOString();
    const job: JobOutboxRecord = {
      id: `job_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
      orgId: String(opts.orgId || '').trim(),
      jobType: opts.jobType,
      routingKey: opts.routingKey || routingKeyForType(opts.jobType),
      payload: opts.payload || {},
      status: 'processing',
      idempotencyKey: opts.idempotencyKey,
      attempts: 1,
      maxAttempts: opts.maxAttempts ?? 4,
      lastError: '',
      nextRetryAt: null,
      workerId: WORKER_ID,
      result: null,
      createdAt: nowIso,
      updatedAt: nowIso,
      startedAt: nowIso,
      completedAt: null,
    };
    await persistRow(job);

    try {
      const value = await fn();
      const serializableResult =
        value && typeof value === 'object' ? (value as unknown as Record<string, unknown>) : { value };
      await markCompleted(job, serializableResult);
      return { value, job };
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      const outcome = await markFailureAndScheduleRetry(job, errMsg);
      if (outcome.status === 'retry_scheduled' && RabbitService.isConnected()) {
        await RabbitService.scheduleRetry(
          job.routingKey,
          { jobId: job.id, orgId: job.orgId, jobType: job.jobType },
          job.attempts
        );
      }
      throw err;
    }
  },

  async sweepDueJobs(): Promise<{ swept: number; published: number; executedInline: number }> {
    if (sweepInFlight) return { swept: 0, published: 0, executedInline: 0 };
    sweepInFlight = true;
    let swept = 0;
    let published = 0;
    let executedInline = 0;

    try {
      // Recover jobs stranded in 'processing' for > 5 minutes (e.g. abrupt process crash)
      const staleCutoffIso = new Date(Date.now() - 5 * 60_000).toISOString();
      const staleRes = await pgQuery(
        `UPDATE public.job_outbox
         SET status = CASE WHEN attempts >= max_attempts THEN 'failed' ELSE 'retry_scheduled' END,
             last_error = COALESCE(NULLIF(last_error, ''), 'Recovered stale processing job after worker timeout'),
             next_retry_at = CASE WHEN attempts >= max_attempts THEN NULL ELSE now() END,
             updated_at = now()
         WHERE status = 'processing' AND updated_at < $1`,
        [staleCutoffIso]
      );
      if (!staleRes) {
        for (const mem of store.jobOutbox) {
          if (mem.status === 'processing' && mem.updatedAt < staleCutoffIso) {
            mem.status = mem.attempts >= mem.maxAttempts ? 'failed' : 'retry_scheduled';
            mem.lastError = mem.lastError || 'Recovered stale processing job after worker timeout';
            mem.nextRetryAt = mem.status === 'failed' ? null : new Date().toISOString();
            mem.updatedAt = new Date().toISOString();
          }
        }
      }

      let dueJobs: JobOutboxRecord[] = [];
      const res = await pgQuery(
        `SELECT * FROM public.job_outbox
         WHERE status = 'pending'
            OR (status = 'retry_scheduled' AND (next_retry_at IS NULL OR next_retry_at <= now()))
         ORDER BY created_at ASC
         LIMIT 25`
      );
      if (res) {
        dueJobs = res.rows.map(mapOutboxFromDb);
      } else {
        const nowMs = Date.now();
        dueJobs = store.jobOutbox
          .filter(
            (j) =>
              j.status === 'pending' ||
              (j.status === 'retry_scheduled' && (!j.nextRetryAt || Date.parse(j.nextRetryAt) <= nowMs))
          )
          .slice(-25)
          .reverse();
      }

      for (const job of dueJobs) {
        swept += 1;
        if (RabbitService.isConnected()) {
          const ok = await RabbitService.publishJob(
            job.routingKey,
            { jobId: job.id, orgId: job.orgId, jobType: job.jobType },
            { attempt: job.attempts }
          );
          if (ok) {
            await markQueuedIfPending(job.id);
            published += 1;
          }
        } else if (!RabbitService.isConfigured() || job.status === 'retry_scheduled' || job.status === 'pending') {
          await processJobById(job.id);
          executedInline += 1;
        }
      }
    } finally {
      sweepInFlight = false;
    }

    return { swept, published, executedInline };
  },

  async getJob(jobId: string): Promise<JobOutboxRecord | null> {
    return loadJob(jobId);
  },

  async listJobs(filters?: { status?: string; orgId?: string; jobType?: string; limit?: number }): Promise<JobOutboxRecord[]> {
    const limit = Math.min(200, Math.max(1, filters?.limit || 50));
    const conditions: string[] = [];
    const params: unknown[] = [];

    if (filters?.status) {
      params.push(filters.status);
      conditions.push(`status = $${params.length}`);
    }
    if (filters?.orgId) {
      params.push(filters.orgId);
      conditions.push(`lower(org_id) = lower($${params.length})`);
    }
    if (filters?.jobType) {
      params.push(filters.jobType);
      conditions.push(`job_type = $${params.length}`);
    }
    params.push(limit);

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const res = await pgQuery(
      `SELECT * FROM public.job_outbox ${where} ORDER BY created_at DESC LIMIT $${params.length}`,
      params
    );
    if (res) {
      return res.rows.map(mapOutboxFromDb);
    }

    const sb = getSupabaseClient();
    if (sb) {
      let query = sb.from('job_outbox').select('*').order('created_at', { ascending: false }).limit(limit);
      if (filters?.status) query = query.eq('status', filters.status);
      if (filters?.orgId) query = query.ilike('org_id', filters.orgId);
      if (filters?.jobType) query = query.eq('job_type', filters.jobType);
      const { data, error } = await query;
      if (!error && data) return data.map(mapOutboxFromDb);
    }

    return store.jobOutbox
      .filter((j) => (!filters?.status || j.status === filters.status))
      .filter((j) => (!filters?.orgId || j.orgId.toLowerCase() === filters.orgId.toLowerCase()))
      .filter((j) => (!filters?.jobType || j.jobType === filters.jobType))
      .slice(0, limit);
  },

  async replayJob(jobId: string): Promise<{ ok: boolean; job?: JobOutboxRecord; message?: string }> {
    const job = await loadJob(jobId);
    if (!job) return { ok: false, message: 'Outbox job not found.' };

    job.status = 'pending';
    job.attempts = 0;
    job.lastError = '';
    job.nextRetryAt = null;
    job.completedAt = null;
    job.updatedAt = new Date().toISOString();
    await persistRow(job);

    if (RabbitService.isConnected()) {
      const ok = await RabbitService.publishJob(
        job.routingKey,
        { jobId: job.id, orgId: job.orgId, jobType: job.jobType },
        { attempt: 0 }
      );
      if (ok) {
        job.status = 'queued';
        job.updatedAt = new Date().toISOString();
        await persistRow(job);
      }
    } else if (!RabbitService.isConfigured()) {
      setImmediate(() => {
        void processJobById(job.id);
      });
    }

    return { ok: true, job };
  },

  async startPipeline(): Promise<void> {
    if (initialized) return;
    initialized = true;

    if (RabbitService.isConfigured()) {
      const ok = await RabbitService.init();
      if (ok) {
        await RabbitService.startConsumers(async ({ jobId }) => {
          return processJobById(jobId);
        });
      }
    }

    if (!sweepTimer) {
      sweepTimer = setInterval(() => {
        void this.sweepDueJobs();
      }, env.outboxSweepIntervalMs);
      sweepTimer.unref?.();
    }

    if (!heartbeatTimer) {
      const pulse = () =>
        RedisService.setWorkerHeartbeat(WORKER_ID, {
          pid: process.pid,
          hostname: os.hostname(),
          rabbitConnected: RabbitService.isConnected(),
          rssMb: Math.round(process.memoryUsage().rss / 1_048_576),
        });
      void pulse();
      heartbeatTimer = setInterval(() => {
        void pulse();
      }, 15_000);
      heartbeatTimer.unref?.();
    }

    // Immediate startup sweep for any jobs stranded during previous shutdown
    setTimeout(() => {
      void this.sweepDueJobs();
    }, 1500).unref?.();
  },

  async stopPipeline(): Promise<void> {
    if (sweepTimer) {
      clearInterval(sweepTimer);
      sweepTimer = null;
    }
    if (heartbeatTimer) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
    initialized = false;
  },
};
