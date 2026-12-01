import type { CacheStore } from './contracts.js';

export function createNoopCache(): CacheStore {
  return {
    provider: 'noop',
    async get<T>(_key: string): Promise<T | null> {
      return null;
    },
    async set<T>(_key: string, _value: T, _ttlSeconds: number): Promise<void> {
      // No-op when Redis caching is disabled
    },
    async delete(_key: string): Promise<void> {
      // No-op
    },
    async deleteMany(_keys: readonly string[]): Promise<void> {
      // No-op
    },
    async close(): Promise<void> {
      // No-op
    }
  };
}

export const noopCache: CacheStore = createNoopCache();
