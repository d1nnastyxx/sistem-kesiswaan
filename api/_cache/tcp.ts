import {
  safeDeserializeCacheValue,
  safeSerializeCacheValue,
  type CacheStore,
  type CircuitBreakerOptions
} from './contracts.js';
import { CacheCircuitBreaker } from './circuit-breaker.js';

export interface TcpRedisClientLike {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, expiryMode: 'EX', time: number): Promise<unknown>;
  del(...keys: string[]): Promise<number>;
  quit?(): Promise<unknown>;
  disconnect?(): void;
}

export interface TcpRedisCacheOptions extends CircuitBreakerOptions {
  redisUrl: string;
  prefix?: string;
  clientFactory?: () => Promise<TcpRedisClientLike>;
}

export interface ResilientTcpCacheStore extends CacheStore {
  readonly breaker: CacheCircuitBreaker;
}

export function createTcpRedisCache(options: TcpRedisCacheOptions): ResilientTcpCacheStore {
  const prefix = (options.prefix ?? 'cache').replace(/:+$/, '');
  const k = (key: string): string => `${prefix}:${key}`;
  const timeoutMs = Math.max(50, Math.trunc(options.timeoutMs ?? 1500));
  const breaker = new CacheCircuitBreaker({
    timeoutMs,
    cooldownMs: options.cooldownMs ?? 30_000,
    failureThreshold: options.failureThreshold ?? 1,
    now: options.now,
    onStateChange: options.onStateChange
  });

  let clientPromise: Promise<TcpRedisClientLike> | null = null;
  const getClient = (): Promise<TcpRedisClientLike> => {
    if (!clientPromise) {
      clientPromise = (
        options.clientFactory
          ? options.clientFactory()
          : import('ioredis').then((mod) => {
              type RedisCtorType = new (
                url: string,
                opts: Record<string, unknown>
              ) => TcpRedisClientLike & { on(event: string, listener: (...args: unknown[]) => void): void };
              const exported = mod as unknown as { Redis?: RedisCtorType; default?: RedisCtorType };
              const RedisCtor = exported.Redis ?? exported.default;
              if (!RedisCtor) {
                throw new Error('ioredis constructor tidak tersedia.');
              }
              const instance = new RedisCtor(options.redisUrl, {
                connectTimeout: timeoutMs,
                commandTimeout: timeoutMs,
                maxRetriesPerRequest: 1,
                enableOfflineQueue: false,
                lazyConnect: true
              });
              instance.on('error', () => {
                // Ditangani oleh circuit breaker fail-open tanpa unhandled error event
              });
              return instance;
            })
      ).catch((err) => {
        clientPromise = null;
        throw err;
      });
    }
    return clientPromise;
  };

  return {
    provider: 'tcp',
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
        await client.set(k(key), safeSerializeCacheValue(value), 'EX', ttl);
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
      if (!clientPromise) return;
      const current = clientPromise;
      clientPromise = null;
      try {
        const client = await current;
        if (typeof client.quit === 'function') {
          await client.quit().catch(() => client.disconnect?.());
        } else {
          client.disconnect?.();
        }
      } catch {
        // Abaikan error saat close
      }
    }
  };
}
