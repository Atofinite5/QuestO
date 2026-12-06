import amqplib, { Channel, ChannelModel, ConfirmChannel, ConsumeMessage } from 'amqplib';
import { env } from '../config/env.js';

export const RABBIT_EXCHANGE = 'questo.jobs';
export const RABBIT_DLX = 'questo.dlx';
export const RABBIT_DLQ = 'questo.dlq';

export const RABBIT_QUEUES = {
  verify: 'questo.verify',
  ai: 'questo.ai',
  sync: 'questo.sync',
} as const;

const RETRY_TIERS = [
  { exchange: 'questo.retry.5s.ex', queue: 'questo.retry.5s', ttlMs: 5_000 },
  { exchange: 'questo.retry.30s.ex', queue: 'questo.retry.30s', ttlMs: 30_000 },
  { exchange: 'questo.retry.120s.ex', queue: 'questo.retry.120s', ttlMs: 120_000 },
] as const;

export type RabbitConsumerHandler = (payload: {
  jobId: string;
  routingKey: string;
  message: ConsumeMessage;
}) => Promise<'ack' | 'retry' | 'dlq'>;

let connection: ChannelModel | null = null;
let publishChannel: ConfirmChannel | null = null;
let consumeChannel: Channel | null = null;
let connected = false;
let lastError = '';
let topologyReady = false;
let activeHandler: RabbitConsumerHandler | null = null;
let reconnectTimer: NodeJS.Timeout | null = null;

async function assertTopology(ch: Channel): Promise<void> {
  await ch.assertExchange(RABBIT_EXCHANGE, 'topic', { durable: true });
  await ch.assertExchange(RABBIT_DLX, 'topic', { durable: true });
  await ch.assertQueue(RABBIT_DLQ, { durable: true });
  await ch.bindQueue(RABBIT_DLQ, RABBIT_DLX, '#');

  const queueBindings: Array<{ queue: string; pattern: string }> = [
    { queue: RABBIT_QUEUES.verify, pattern: 'verify.#' },
    { queue: RABBIT_QUEUES.ai, pattern: 'ai.#' },
    { queue: RABBIT_QUEUES.sync, pattern: 'sync.#' },
  ];

  for (const qb of queueBindings) {
    await ch.assertQueue(qb.queue, {
      durable: true,
      deadLetterExchange: RABBIT_DLX,
    });
    await ch.bindQueue(qb.queue, RABBIT_EXCHANGE, qb.pattern);
  }

  // Exponential backoff TTL retry exchanges -> dead-letter back into questo.jobs preserving original routing key
  for (const tier of RETRY_TIERS) {
    await ch.assertExchange(tier.exchange, 'topic', { durable: true });
    await ch.assertQueue(tier.queue, {
      durable: true,
      messageTtl: tier.ttlMs,
      deadLetterExchange: RABBIT_EXCHANGE,
    });
    await ch.bindQueue(tier.queue, tier.exchange, '#');
  }

  topologyReady = true;
}

function scheduleReconnect(): void {
  if (reconnectTimer || !env.rabbitmqUrl.trim()) return;
  reconnectTimer = setTimeout(async () => {
    reconnectTimer = null;
    const ok = await RabbitService.init();
    if (ok && activeHandler) {
      await RabbitService.startConsumers(activeHandler).catch(() => {});
    }
  }, 5000);
  reconnectTimer.unref?.();
}

export const RabbitService = {
  isConfigured(): boolean {
    return Boolean(env.rabbitmqUrl.trim());
  },

  isConnected(): boolean {
    return Boolean(connection && publishChannel && connected);
  },

  getStatus(): {
    configured: boolean;
    connected: boolean;
    topologyReady: boolean;
    exchange: string;
    queues: string[];
    dlq: string;
    lastError?: string;
  } {
    return {
      configured: this.isConfigured(),
      connected: this.isConnected(),
      topologyReady,
      exchange: RABBIT_EXCHANGE,
      queues: Object.values(RABBIT_QUEUES),
      dlq: RABBIT_DLQ,
      ...(lastError ? { lastError } : {}),
    };
  },

  async init(): Promise<boolean> {
    const url = env.rabbitmqUrl.trim();
    if (!url) return false;
    if (this.isConnected()) return true;

    try {
      const conn = await amqplib.connect(url, { timeout: 5000 });
      conn.on('error', (err) => {
        connected = false;
        lastError = err?.message || 'RabbitMQ connection error';
      });
      conn.on('close', () => {
        connected = false;
        connection = null;
        publishChannel = null;
        consumeChannel = null;
        topologyReady = false;
        scheduleReconnect();
      });

      const pub = await conn.createConfirmChannel();
      pub.on('error', (err) => {
        lastError = err?.message || 'RabbitMQ publish channel error';
      });
      await assertTopology(pub);

      connection = conn;
      publishChannel = pub;
      connected = true;
      lastError = '';
      console.log('   ├─ RabbitMQ:               Connected ✓ (ConfirmChannel + DLQ ready)');
      return true;
    } catch (err) {
      connected = false;
      lastError = err instanceof Error ? err.message : 'RabbitMQ connect failed';
      return false;
    }
  },

  async publishJob(
    routingKey: string,
    payload: { jobId: string; orgId?: string; jobType: string },
    options?: { attempt?: number }
  ): Promise<boolean> {
    if (!this.isConnected() || !publishChannel) {
      const ok = await this.init();
      if (!ok || !publishChannel) return false;
    }
    const ch = publishChannel;
    const body = Buffer.from(JSON.stringify(payload), 'utf8');
    return new Promise<boolean>((resolve) => {
      try {
        ch.publish(
          RABBIT_EXCHANGE,
          routingKey,
          body,
          {
            persistent: true,
            contentType: 'application/json',
            messageId: payload.jobId,
            headers: {
              'x-job-id': payload.jobId,
              'x-org-id': payload.orgId || '',
              'x-attempt': options?.attempt ?? 0,
            },
          },
          (err) => {
            if (err) {
              lastError = err.message;
              resolve(false);
            } else {
              resolve(true);
            }
          }
        );
      } catch (err) {
        lastError = err instanceof Error ? err.message : 'RabbitMQ publish failed';
        resolve(false);
      }
    });
  },

  async scheduleRetry(
    routingKey: string,
    payload: { jobId: string; orgId?: string; jobType: string },
    attemptNumber: number
  ): Promise<{ scheduled: boolean; delayMs: number; tierQueue: string }> {
    const tierIndex = Math.min(Math.max(0, attemptNumber - 1), RETRY_TIERS.length - 1);
    const tier = RETRY_TIERS[tierIndex];

    if (!this.isConnected() || !publishChannel) {
      return { scheduled: false, delayMs: tier.ttlMs, tierQueue: tier.queue };
    }

    const ch = publishChannel;
    const body = Buffer.from(JSON.stringify(payload), 'utf8');
    const scheduled = await new Promise<boolean>((resolve) => {
      try {
        ch.publish(
          tier.exchange,
          routingKey,
          body,
          {
            persistent: true,
            contentType: 'application/json',
            messageId: payload.jobId,
            headers: {
              'x-job-id': payload.jobId,
              'x-org-id': payload.orgId || '',
              'x-attempt': attemptNumber,
            },
          },
          (err) => resolve(!err)
        );
      } catch {
        resolve(false);
      }
    });
    return { scheduled, delayMs: tier.ttlMs, tierQueue: tier.queue };
  },

  async startConsumers(handler: RabbitConsumerHandler): Promise<boolean> {
    activeHandler = handler;
    if (!connection) {
      const ok = await this.init();
      if (!ok || !connection) return false;
    }

    if (consumeChannel) return true;

    const ch = await connection.createChannel();
    await assertTopology(ch);
    // Sequential one-by-one execution on low-memory VM without breaking pipeline
    await ch.prefetch(1);
    consumeChannel = ch;

    for (const queueName of Object.values(RABBIT_QUEUES)) {
      await ch.consume(
        queueName,
        async (msg) => {
          if (!msg) return;
          let jobId = '';
          try {
            const parsed = JSON.parse(msg.content.toString('utf8')) as { jobId?: string };
            jobId = String(parsed?.jobId || msg.properties.messageId || '').trim();
          } catch {
            jobId = String(msg.properties.messageId || '').trim();
          }

          if (!jobId) {
            ch.nack(msg, false, false);
            return;
          }

          try {
            const verdict = await handler({
              jobId,
              routingKey: msg.fields.routingKey,
              message: msg,
            });
            if (verdict === 'dlq') {
              ch.nack(msg, false, false);
            } else {
              // Both 'ack' and 'retry' (already persisted + published to retry TTL queue) ack the current delivery
              ch.ack(msg);
            }
          } catch (err) {
            lastError = err instanceof Error ? err.message : 'Consumer handler error';
            // Handler must commit failure state to Postgres before returning; fallback nack to DLQ on unexpected crash
            ch.nack(msg, false, false);
          }
        },
        { noAck: false }
      );
    }

    return true;
  },

  async close(): Promise<void> {
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    try {
      await consumeChannel?.close();
    } catch {
      /* ignore */
    }
    try {
      await publishChannel?.close();
    } catch {
      /* ignore */
    }
    try {
      await connection?.close();
    } catch {
      /* ignore */
    }
    consumeChannel = null;
    publishChannel = null;
    connection = null;
    connected = false;
    topologyReady = false;
  },
};
