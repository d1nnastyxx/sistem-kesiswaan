import {
  safeDeserializeCacheValue,
  safeSerializeCacheValue,
  type CacheStore,
  type CircuitBreakerOptions
} from './contracts.js';
import { CacheCircuitBreaker } from './circuit-breaker.js';

export interface UpstashClientLike {
  get<T = unknown>(key: string): Promise<T | null>;
  set(key: string, value: string, opts?: { ex?: number }): Promise<unknown>;
  del(...keys: string[]): Promise<number>;
}

export interface UpstashCacheOptions extends CircuitBreakerOptions {
  url: string;
  token: string;
  prefix?: string;
  clientFactory?: () => Promise<UpstashClientLike>;
}

export interface ResilientCacheStore extends CacheStore {
  readonly breaker: CacheCircuitBreaker;
}

export function createUpstashCache(options: UpstashCacheOptions): ResilientCacheStore {
  const prefix = (options.prefix ?? 'cache').replace(/:+$/, '');
  const k = (key: string): string => `${prefix}:${key}`;
  const breaker = new CacheCircuitBreaker({
    timeoutMs: options.timeoutMs ?? 1500,
    cooldownMs: options.cooldownMs ?? 30_000,
    failureThreshold: options.failureThreshold ?? 1,
    now: options.now,
    onStateChange: options.onStateChange
  });

  let clientPromise: Promise<UpstashClientLike> | null = null;
  const getClient = (): Promise<UpstashClientLike> => {
    if (!clientPromise) {
      clientPromise = (
        options.clientFactory
          ? options.clientFactory()
          : import('@upstash/redis').then(
              ({ Redis }) =>
                new Redis({
                  url: options.url,
                  token: options.token
                }) as unknown as UpstashClientLike
            )
      ).catch((err) => {
        clientPromise = null;
        throw err;
      });
    }
    return clientPromise;
  };

  return {
    provider: 'upstash',
    breaker,

    async get<T>(key: string): Promise<T | null> {
      return breaker.execute(async () => {
        const client = await getClient();
        const raw = await client.get(k(key));
        return safeDeserializeCacheValue<T>(raw);
      }, null);
    },

    async set<T>(key: string, value: T, ttlSeconds: number): Promise<void> {
      const ttl = Math.max(1, Math.trunc(ttlSeconds));
      await breaker.execute(async () => {
        const client = await getClient();
        await client.set(k(key), safeSerializeCacheValue(value), { ex: ttl });
      }, undefined);
    },

    async delete(key: string): Promise<void> {
      await breaker.execute(async () => {
        const client = await getClient();
        await client.del(k(key));
      }, undefined);
    },

    async deleteMany(keys: readonly string[]): Promise<void> {
      const unique = [...new Set(keys.filter(Boolean))];
      if (unique.length === 0) return;
      await breaker.execute(async () => {
        const client = await getClient();
        await client.del(...unique.map(k));
      }, undefined);
    },

    async close(): Promise<void> {
      clientPromise = null;
    }
  };
}
