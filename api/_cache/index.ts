import {
  CACHE_KEYS,
  CACHE_TTL,
  type CacheFactoryOptions,
  type CacheStore
} from './contracts.js';
import { createNoopCache, noopCache } from './noop.js';
import { createUpstashCache } from './upstash.js';
import { createTcpRedisCache } from './tcp.js';

function parsePositiveInt(val: string | number | undefined, fallback: number): number {
  if (val === undefined || val === null || val === '') return fallback;
  const n = Number(val);
  return Number.isFinite(n) && n > 0 ? Math.trunc(n) : fallback;
}

/**
 * Factory layer cache Redis opsional:
 * - Default `REDIS_ENABLED=false` -> `noopCache` (ZERO Redis package loaded).
 * - Jika `REDIS_ENABLED=true`:
 *   1. Prioritas Upstash REST (`UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN`)
 *   2. TCP Redis (`REDIS_URL`) via lazy dynamic import `ioredis`
 *   3. Jika keduanya kosong -> warning + fallback aman ke `noopCache`.
 */
export function createCacheStore(options: CacheFactoryOptions = {}): CacheStore {
  const env = options.env ?? process.env;
  const enabled =
    options.enabled !== undefined
      ? options.enabled
      : String(env.REDIS_ENABLED ?? 'false').trim().toLowerCase() === 'true';

  if (!enabled) {
    return noopCache;
  }

  const timeoutMs = parsePositiveInt(options.timeoutMs ?? env.REDIS_TIMEOUT_MS, 1500);
  const cooldownMs = parsePositiveInt(
    options.circuitBreakerMs ?? env.REDIS_CIRCUIT_BREAKER_MS,
    30_000
  );
  const prefix = options.prefix ?? env.DB_PREFIX ?? 'kesiswaan';

  const upstashUrl = (
    options.upstashUrl ??
    env.UPSTASH_REDIS_REST_URL ??
    env.KV_REST_API_URL ??
    ''
  ).trim();
  const upstashToken = (
    options.upstashToken ??
    env.UPSTASH_REDIS_REST_TOKEN ??
    env.KV_REST_API_TOKEN ??
    ''
  ).trim();

  if (upstashUrl && upstashToken) {
    return createUpstashCache({
      url: upstashUrl,
      token: upstashToken,
      timeoutMs,
      cooldownMs,
      prefix
    });
  }

  const redisUrl = (options.redisUrl ?? env.REDIS_URL ?? '').trim();
  if (redisUrl) {
    return createTcpRedisCache({
      redisUrl,
      timeoutMs,
      cooldownMs,
      prefix
    });
  }

  console.warn(
    '[REDIS CACHE] REDIS_ENABLED=true tetapi UPSTASH_REDIS_REST_* maupun REDIS_URL tidak diisi. Menggunakan noopCache.'
  );
  return createNoopCache();
}

let activeCache: CacheStore = createCacheStore();

export function getCacheStore(): CacheStore {
  return activeCache;
}

export function setCacheStore(store: CacheStore): void {
  activeCache = store;
}

export async function closeCacheStore(): Promise<void> {
  await activeCache.close();
}

export {
  CACHE_KEYS,
  CACHE_TTL,
  createNoopCache,
  noopCache,
  createUpstashCache,
  createTcpRedisCache
};
export { CacheCircuitBreaker, CacheTimeoutError } from './circuit-breaker.js';
export type {
  CacheFactoryOptions,
  CacheProvider,
  CacheStore,
  CircuitBreakerOptions,
  CircuitState
} from './contracts.js';
export type { UpstashCacheOptions, UpstashClientLike } from './upstash.js';
export type { TcpRedisCacheOptions, TcpRedisClientLike } from './tcp.js';
