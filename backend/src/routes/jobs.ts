import { Request, Response, Router } from 'express';
import { resolveRequestOrgId } from '../services/dataService.js';
import { OutboxService } from '../services/outboxService.js';
import { getPgStatus } from '../services/pgPool.js';
import { RabbitService } from '../services/rabbitService.js';
import { RedisService } from '../services/redisService.js';
import { authenticateRequestActor } from '../services/workspaceService.js';
import { OutboxJobType } from '../store/memoryStore.js';

export const adminJobsRouter = Router();
export const aiJobsRouter = Router();

/* ─── Admin Outbox / DLQ Inspection & Replay ────────────────── */
adminJobsRouter.get('/', async (req: Request, res: Response) => {
  const gate = await authenticateRequestActor(req.headers);
  if (!gate.ok || !gate.actor.isSuperAdmin) {
    return res.status(gate.ok ? 403 : gate.status).json({
      status: 'error',
      message: 'Only Governing Organization Super Admin can inspect the async job outbox.',
    });
  }

  const status = typeof req.query.status === 'string' ? req.query.status.trim() : undefined;
  const orgId = typeof req.query.orgId === 'string' ? req.query.orgId.trim() : undefined;
  const jobType = typeof req.query.jobType === 'string' ? req.query.jobType.trim() : undefined;
  const limit = Number(req.query.limit || 50);

  const [jobs, heartbeats] = await Promise.all([
    OutboxService.listJobs({ status, orgId, jobType, limit }),
    RedisService.getWorkerHeartbeats(),
  ]);

  const counts = jobs.reduce<Record<string, number>>((acc, j) => {
    acc[j.status] = (acc[j.status] || 0) + 1;
    return acc;
  }, {});

  res.json({
    status: 'success',
    workerId: OutboxService.getWorkerId(),
    infrastructure: {
      postgres: getPgStatus(),
      rabbitmq: RabbitService.getStatus(),
      redis: RedisService.getStatus(),
      activeWorkers: heartbeats,
    },
    counts,
    jobs,
  });
});

adminJobsRouter.post('/sweep', async (req: Request, res: Response) => {
  const gate = await authenticateRequestActor(req.headers);
  if (!gate.ok || !gate.actor.isSuperAdmin) {
    return res.status(gate.ok ? 403 : gate.status).json({
      status: 'error',
      message: 'Only Governing Organization Super Admin can trigger outbox sweeps.',
    });
  }
  const result = await OutboxService.sweepDueJobs();
  res.json({ status: 'success', ...result });
});

adminJobsRouter.post('/:id/replay', async (req: Request, res: Response) => {
  const gate = await authenticateRequestActor(req.headers);
  if (!gate.ok || !gate.actor.isSuperAdmin) {
    return res.status(gate.ok ? 403 : gate.status).json({
      status: 'error',
      message: 'Only Governing Organization Super Admin can replay failed/DLQ jobs.',
    });
  }
  const result = await OutboxService.replayJob(String(req.params.id || '').trim());
  if (!result.ok) {
    return res.status(404).json({ status: 'error', message: result.message || 'Job not found' });
  }
  res.json({ status: 'success', job: result.job });
});

/* ─── Async AI Execution Endpoints (/api/ai/jobs) ───────────── */
aiJobsRouter.post('/', async (req: Request, res: Response) => {
  const orgId = resolveRequestOrgId(req);
  const auth = await authenticateRequestActor(req.headers, orgId);
  if (!auth.ok) {
    return res.status(auth.status).json({ status: 'error', message: auth.message });
  }
  const promptText = String(req.body?.prompt || req.body?.promptText || '').trim();
  if (!promptText) {
    return res.status(400).json({ status: 'error', message: 'prompt is required for async AI execution.' });
  }
  const operation = String(req.body?.operation || 'workspace_brief').trim();
  const idempotencyKey =
    typeof req.body?.idempotencyKey === 'string' && req.body.idempotencyKey.trim()
      ? req.body.idempotencyKey.trim()
      : undefined;

  const { job, deduplicated, publishedToBroker } = await OutboxService.enqueueJob({
    orgId: orgId || auth.actor.orgId,
    jobType: 'ai_async' as OutboxJobType,
    routingKey: 'ai.async',
    idempotencyKey,
    payload: {
      operation,
      promptText,
      systemInstruction: typeof req.body?.systemInstruction === 'string' ? req.body.systemInstruction : undefined,
      actorEmail: auth.actor.email,
      orgId: orgId || auth.actor.orgId,
    },
  });

  res.status(202).json({
    status: 'queued',
    deduplicated,
    publishedToBroker,
    jobId: job.id,
    jobStatus: job.status,
    pollUrl: `/api/ai/jobs/${job.id}`,
  });
});

aiJobsRouter.get('/:id', async (req: Request, res: Response) => {
  const orgId = resolveRequestOrgId(req);
  const auth = await authenticateRequestActor(req.headers, orgId);
  if (!auth.ok) {
    return res.status(auth.status).json({ status: 'error', message: auth.message });
  }
  const job = await OutboxService.getJob(String(req.params.id || '').trim());
  if (!job) {
    return res.status(404).json({ status: 'error', message: 'Async job not found.' });
  }
  if (!auth.actor.isSuperAdmin && job.orgId && auth.actor.orgId && job.orgId.toLowerCase() !== auth.actor.orgId.toLowerCase()) {
    return res.status(403).json({ status: 'error', message: 'Cross-organization job inspection denied.' });
  }
  res.json({ status: 'success', job });
});
