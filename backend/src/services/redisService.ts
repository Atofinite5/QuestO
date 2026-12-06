import crypto from 'node:crypto';
import Redis from 'ioredis';
import { env } from '../config/env.js';
import { store } from '../store/memoryStore.js';

const RELEASE_LOCK_LUA = `
if redis.call("get", KEYS[1]) == ARGV[1] then
  return redis.call("del", KEYS[1])
end
return 0
`;

const CLAIM_DEBOUNCE_LUA = `
if redis.call("get", KEYS[1]) == ARGV[1] then
  redis.call("del", KEYS[1])
  return 1
end
return 0
`;

let client: Redis | null = null;
let connected = false;
let lastError = '';
let initStarted = false;

const localLocks = new Map<string, Promise<unknown>>();
const localDebounceTimers = new Map<string, { timer: NodeJS.Timeout; token: string }>();
const localRateWindows = new Map<string, { count: number; resetAt: number }>();
const localCache = new Map<string, { value: string; expiresAt: number }>();

function getClient(): Redis | null {
  const url = env.redisUrl.trim();
  if (!url) return null;
  if (!client && !initStarted) {
    initStarted = true;
    client = new Redis(url, {
      lazyConnect: true,
      maxRetriesPerRequest: 2,
      enableReadyCheck: true,
      connectTimeout: 4000,
      retryStrategy(times) {
        return Math.min(times * 500, 5000);
      },
    });
    client.on('ready', () => {
      connected = true;
      lastError = '';
      console.log('   ├─ Redis:                  Connected ✓');
    });
    client.on('close', () => {
      connected = false;
    });
    client.on('error', (err) => {
      connected = false;
      lastError = err?.message || 'Redis connection error';
    });
  }
  return client;
}

async function withLocalMutex<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prev = localLocks.get(key) || Promise.resolve();
  const next = prev.then(fn, fn);
  const tail = next.catch(() => {});
  localLocks.set(key, tail);
  try {
    return await next;
  } finally {
    if (localLocks.get(key) === tail) {
      localLocks.delete(key);
    }
  }
}

export const RedisService = {
  async init(): Promise<boolean> {
    const c = getClient();
    if (!c) return false;
    if (connected) return true;
    try {
      await c.connect();
      await c.ping();
      connected = true;
      lastError = '';
      return true;
    } catch (err) {
      connected = false;
      lastError = err instanceof Error ? err.message : 'Redis connect failed';
      return false;
    }
  },

  isConfigured(): boolean {
    return Boolean(env.redisUrl.trim());
  },

  isConnected(): boolean {
    return Boolean(client && connected && client.status === 'ready');
  },

  getStatus(): { configured: boolean; connected: boolean; mode: 'redis' | 'memory-fallback'; lastError?: string } {
    const live = this.isConnected();
    return {
      configured: this.isConfigured(),
      connected: live,
      mode: live ? 'redis' : 'memory-fallback',
      ...(lastError ? { lastError } : {}),
    };
  },

  async withDistributedLock<T>(
    lockKey: string,
    ttlMs: number,
    fn: () => Promise<T>,
    waitTimeoutMs = 5000
  ): Promise<T> {
    const c = getClient();
    if (!c || !this.isConnected()) {
      return withLocalMutex(lockKey, fn);
    }

    const fullKey = `questo:lock:${lockKey}`;
    const token = crypto.randomUUID();
    const deadline = Date.now() + waitTimeoutMs;
    let acquired = false;

    while (Date.now() <= deadline) {
      try {
        const res = await c.set(fullKey, token, 'PX', ttlMs, 'NX');
        if (res === 'OK') {
          acquired = true;
          break;
        }
      } catch {
        // Fall back to local mutex if Redis drops mid-request
        return withLocalMutex(lockKey, fn);
      }
      await new Promise((r) => setTimeout(r, 40 + Math.floor(Math.random() * 45)));
    }

    if (!acquired) {
      throw new Error(`Distributed lock timeout for ${lockKey}`);
    }

    try {
      return await fn();
    } finally {
      try {
        await c.eval(RELEASE_LOCK_LUA, 1, fullKey, token);
      } catch {
        /* TTL expiry protects against stuck lock */
      }
    }
  },

  async claimWebhookDelivery(deliveryId: string, ttlSeconds = 86_400): Promise<boolean> {
    const cleanId = String(deliveryId || '').trim();
    if (!cleanId) return true;

    const c = getClient();
    if (c && this.isConnected()) {
      try {
        const res = await c.set(`questo:webhook:github:${cleanId}`, '1', 'EX', ttlSeconds, 'NX');
        return res === 'OK';
      } catch {
        /* fall through to in-memory dedup */
      }
    }

    if (store.processedDeliveries.has(cleanId)) {
      return false;
    }
    if (store.processedDeliveries.size >= 2000) {
      const oldest = store.processedDeliveries.values().next().value;
      if (oldest) store.processedDeliveries.delete(oldest);
    }
    store.processedDeliveries.add(cleanId);
    return true;
  },

  async scheduleDebouncedTask(
    scopeKey: string,
    delayMs: number,
    onFire: () => Promise<void> | void
  ): Promise<void> {
    const cleanKey = String(scopeKey || 'default').trim().toLowerCase();
    const token = crypto.randomUUID();

    const prev = localDebounceTimers.get(cleanKey);
    if (prev) clearTimeout(prev.timer);

    const c = getClient();
    if (c && this.isConnected()) {
      try {
        await c.set(`questo:sheets:debounce:${cleanKey}`, token, 'PX', Math.max(delayMs + 15_000, 20_000));
      } catch {
        /* proceed with local debounce timer */
      }
    }

    const timer = setTimeout(async () => {
      const current = localDebounceTimers.get(cleanKey);
      if (current?.token === token) {
        localDebounceTimers.delete(cleanKey);
      }
      if (c && this.isConnected()) {
        try {
          const claimed = await c.eval(CLAIM_DEBOUNCE_LUA, 1, `questo:sheets:debounce:${cleanKey}`, token);
          if (Number(claimed) !== 1) return;
        } catch {
          /* continue if Redis unavailable */
        }
      }
      await onFire();
    }, delayMs);

    timer.unref?.();
    localDebounceTimers.set(cleanKey, { timer, token });
  },

  async setWorkerHeartbeat(workerId: string, meta: Record<string, unknown>, ttlSeconds = 30): Promise<void> {
    const payload = JSON.stringify({ workerId, ...meta, at: new Date().toISOString() });
    const c = getClient();
    if (c && this.isConnected()) {
      try {
        await c.set(`questo:worker:hb:${workerId}`, payload, 'EX', ttlSeconds);
        return;
      } catch {
        /* ignore */
      }
    }
    localCache.set(`worker:hb:${workerId}`, { value: payload, expiresAt: Date.now() + ttlSeconds * 1000 });
  },

  async getWorkerHeartbeats(): Promise<Array<Record<string, unknown>>> {
    const c = getClient();
    if (c && this.isConnected()) {
      try {
        const keys = await c.keys('questo:worker:hb:*');
        if (keys.length === 0) return [];
        const vals = await c.mget(...keys);
        return vals
          .filter((v): v is string => Boolean(v))
          .map((v) => {
            try {
              return JSON.parse(v);
            } catch {
              return null;
            }
          })
          .filter(Boolean);
      } catch {
        /* fall through */
      }
    }
    const now = Date.now();
    const out: Array<Record<string, unknown>> = [];
    for (const [k, v] of localCache.entries()) {
      if (!k.startsWith('worker:hb:')) continue;
      if (v.expiresAt < now) {
        localCache.delete(k);
        continue;
      }
      try {
        out.push(JSON.parse(v.value));
      } catch {
        /* ignore */
      }
    }
    return out;
  },

  async checkOrgRateLimit(
    orgId: string,
    bucket: string,
    limit: number,
    windowSeconds: number
  ): Promise<{ allowed: boolean; count: number; limit: number; remaining: number }> {
    const cleanOrg = String(orgId || 'global').trim().toLowerCase();
    const key = `questo:rl:${bucket}:${cleanOrg}`;
    const c = getClient();

    if (c && this.isConnected()) {
      try {
        const count = await c.incr(key);
        if (count === 1) await c.expire(key, windowSeconds);
        return {
          allowed: count <= limit,
          count,
          limit,
          remaining: Math.max(0, limit - count),
        };
      } catch {
        /* fall through */
      }
    }

    const now = Date.now();
    const cur = localRateWindows.get(key);
    if (!cur || cur.resetAt <= now) {
      localRateWindows.set(key, { count: 1, resetAt: now + windowSeconds * 1000 });
      return { allowed: true, count: 1, limit, remaining: Math.max(0, limit - 1) };
    }
    cur.count += 1;
    return {
      allowed: cur.count <= limit,
      count: cur.count,
      limit,
      remaining: Math.max(0, limit - cur.count),
    };
  },

  async cacheGet(key: string): Promise<string | null> {
    const c = getClient();
    if (c && this.isConnected()) {
      try {
        return await c.get(`questo:cache:${key}`);
      } catch {
        /* fall through */
      }
    }
    const hit = localCache.get(key);
    if (!hit) return null;
    if (hit.expiresAt < Date.now()) {
      localCache.delete(key);
      return null;
    }
    return hit.value;
  },

  async cacheSet(key: string, value: string, ttlSeconds: number): Promise<void> {
    const c = getClient();
    if (c && this.isConnected()) {
      try {
        await c.set(`questo:cache:${key}`, value, 'EX', ttlSeconds);
        return;
      } catch {
        /* fall through */
      }
    }
    if (localCache.size >= 1000) {
      const oldest = localCache.keys().next().value;
      if (oldest) localCache.delete(oldest);
    }
    localCache.set(key, { value, expiresAt: Date.now() + ttlSeconds * 1000 });
  },

  async close(): Promise<void> {
    for (const item of localDebounceTimers.values()) clearTimeout(item.timer);
    localDebounceTimers.clear();
    if (client) {
      try {
        await client.quit();
      } catch {
        client.disconnect();
      }
      client = null;
      connected = false;
      initStarted = false;
    }
  },
};
