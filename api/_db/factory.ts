import {
  PLANNED_PROVIDERS,
  type DatabaseAdapter,
  type DatabaseFactoryOptions,
  type DatabaseProvider
} from './contracts.js';
import { createMemoryAdapter } from './adapters/memory.js';
import { createRedisAdapter } from './adapters/redis.js';
import { UnsupportedProviderError } from './errors.js';

/**
 * Menentukan provider database aktif dari konfigurasi environment.
 * Prioritas: DB_PROVIDER -> DB_DRIVER (backward compatibility) -> 'redis' (default).
 */
export function resolveDatabaseProvider(
  env: Record<string, string | undefined> = process.env
): string {
  const raw = env.DB_PROVIDER ?? env.DB_DRIVER ?? 'redis';
  return raw.trim().toLowerCase() || 'redis';
}

/**
 * Factory adapter database (Ports & Adapters).
 * Tidak melakukan fallback diam-diam ke provider lain jika provider tidak didukung.
 */
export function createDatabaseAdapter(options: DatabaseFactoryOptions = {}): DatabaseAdapter {
  const env = options.env ?? process.env;
  const provider = (options.provider ?? resolveDatabaseProvider(env)).trim().toLowerCase();
  const prefix = options.prefix ?? env.DB_PREFIX ?? 'v2';

  if (provider === 'redis') {
    return createRedisAdapter({
      prefix,
      url: env.UPSTASH_REDIS_REST_URL ?? env.KV_REST_API_URL,
      token: env.UPSTASH_REDIS_REST_TOKEN ?? env.KV_REST_API_TOKEN
    });
  }

  if (provider === 'memory') {
    return createMemoryAdapter({ prefix });
  }

  const isPlanned = (PLANNED_PROVIDERS as readonly string[]).includes(provider);
  throw new UnsupportedProviderError(provider as DatabaseProvider, isPlanned);
}
