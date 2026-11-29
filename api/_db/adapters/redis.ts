import type { Redis } from '@upstash/redis';
import type { DatabaseAdapter, DatabaseCapabilities, DatabaseHealth } from '../contracts.js';
import { DatabaseConfigError } from '../errors.js';

export interface RedisAdapterOptions {
  prefix?: string;
  url?: string;
  token?: string;
}

function safeParse<T>(val: unknown, fallback: T): T {
  if (val === null || val === undefined) return fallback;
  if (typeof val === 'object') return val as T;
  if (typeof val === 'string') {
    try {
      return JSON.parse(val) as T;
    } catch {
      return fallback;
    }
  }
  return val as T;
}

function serialize(val: unknown): string {
  return typeof val === 'string' ? val : JSON.stringify(val);
}

const REDIS_CAPABILITIES: DatabaseCapabilities = {
  ttl: true,
  atomicIncr: true,
  atomicSetNX: true,
  patternScan: true,
  transactions: false
};

/**
 * DRIVER 1: UPSTASH REDIS (Aktif Default / Free Tier)
 * Import dibuat lazy agar driver memory / test offline tidak memuat @upstash/redis.
 * Mempertahankan penuh prefix `DB_PREFIX`, format key, dan serialisasi v2.x.
 */
export function createRedisAdapter(options: RedisAdapterOptions = {}): DatabaseAdapter {
  const prefix = options.prefix ?? process.env.DB_PREFIX ?? 'v2';
  let clientPromise: Promise<Redis> | null = null;

  const client = async (): Promise<Redis> => {
    if (!clientPromise) {
      const url = options.url ?? process.env.UPSTASH_REDIS_REST_URL ?? process.env.KV_REST_API_URL;
      const token = options.token ?? process.env.UPSTASH_REDIS_REST_TOKEN ?? process.env.KV_REST_API_TOKEN;
      if (!url || !token) {
        throw new DatabaseConfigError(
          'Konfigurasi Upstash Redis (UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN) belum diisi.',
          'redis'
        );
      }
      clientPromise = import('@upstash/redis').then(
        ({ Redis: UpstashRedis }) => new UpstashRedis({ url, token })
      );
    }
    return clientPromise;
  };

  const k = (name: string): string => `${prefix}:${name}`;

  const adapter: DatabaseAdapter = {
    provider: 'redis',
    driver: 'redis',
    capabilities: REDIS_CAPABILITIES,

    async connect(): Promise<void> {
      await client();
    },

    async disconnect(): Promise<void> {
      // Upstash menggunakan REST HTTP stateless; tidak ada socket persisten untuk ditutup.
      clientPromise = null;
    },

    async ping(): Promise<string> {
      const r = await client();
      return String(await r.ping());
    },

    async healthCheck(): Promise<DatabaseHealth> {
      try {
        const t0 = performance.now();
        await adapter.ping();
        return { ok: true, provider: 'redis', latencyMs: Math.round(performance.now() - t0) };
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Database ping failed';
        return { ok: false, provider: 'redis', latencyMs: null, error: msg };
      }
    },

    async get<T = unknown>(key: string): Promise<T | null> {
      const r = await client();
      return safeParse<T | null>(await r.get(k(key)), null);
    },

    async set<T = unknown>(key: string, val: T, ttlSec = 0): Promise<unknown> {
      const r = await client();
      if (ttlSec > 0) return r.set(k(key), serialize(val), { ex: ttlSec });
      return r.set(k(key), serialize(val));
    },

    async setNX<T = unknown>(key: string, val: T, ttlSec = 60): Promise<boolean> {
      const r = await client();
      const res: unknown = await r.set(k(key), serialize(val), { nx: true, ex: Math.max(1, ttlSec) });
      return res === 'OK' || res === true;
    },

    async incr(key: string, ttlSec = 0): Promise<number> {
      const r = await client();
      const n = Number(await r.incr(k(key)));
      if (n === 1 && ttlSec > 0) await r.expire(k(key), ttlSec);
      return n;
    },

    async del(key: string): Promise<number> {
      const r = await client();
      return Number(await r.del(k(key)));
    },

    async keys(pattern: string): Promise<string[]> {
      const r = await client();
      const out = new Set<string>();
      let cursor = '0';
      let guard = 0;
      do {
        const [next, batch] = await r.scan(cursor, { match: k(pattern), count: 500 });
        for (const full of batch ?? []) {
          out.add(String(full).slice(prefix.length + 1));
        }
        cursor = String(next);
        guard++;
      } while (cursor !== '0' && guard < 1000);
      return [...out].sort();
    },

    async getItem<T = unknown>(col: string, id: string): Promise<T | null> {
      const r = await client();
      return safeParse<T | null>(await r.hget(k(col), String(id)), null);
    },

    async setItem<T = unknown>(col: string, id: string, obj: T): Promise<unknown> {
      const r = await client();
      return r.hset(k(col), { [String(id)]: JSON.stringify(obj) });
    },

    async setItems<T = unknown>(col: string, mapObj: Record<string, T>): Promise<void> {
      const r = await client();
      const batch: Record<string, string> = {};
      for (const [id, val] of Object.entries(mapObj)) {
        batch[id] = serialize(val);
      }
      if (Object.keys(batch).length > 0) await r.hset(k(col), batch);
    },

    async delItem(col: string, id: string): Promise<unknown> {
      const r = await client();
      return r.hdel(k(col), String(id));
    },

    async getAll<T = unknown>(col: string): Promise<Record<string, T>> {
      const r = await client();
      const raw = (await r.hgetall<Record<string, unknown>>(k(col))) ?? {};
      const out: Record<string, T> = {};
      for (const [id, val] of Object.entries(raw)) {
        out[id] = safeParse<T>(val, {} as T);
      }
      return out;
    },

    async pushLog<T = unknown>(col: string, obj: T, maxLen = 500): Promise<void> {
      const r = await client();
      await r.lpush(k(col), JSON.stringify(obj));
      await r.ltrim(k(col), 0, maxLen - 1);
    },

    async getLogs<T = unknown>(col: string, limit = 300): Promise<T[]> {
      const r = await client();
      const raw = (await r.lrange(k(col), 0, limit - 1)) ?? [];
      return raw.map(v => safeParse<T>(v, {} as T));
    },

    async replaceLogs<T = unknown>(col: string, arr: T[]): Promise<void> {
      const r = await client();
      await r.del(k(col));
      if (arr.length > 0) {
        await r.rpush(k(col), ...arr.map(v => JSON.stringify(v)));
      }
    }
  };

  return adapter;
}
