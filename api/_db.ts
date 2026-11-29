// =========================================================
// DATABASE ACCESS GATEWAY (satu-satunya pintu akses database)
// Seluruh api/*.ts hanya boleh mengimpor `db` dari modul ini.
// Arsitektur Ports & Adapters memungkinkan penambahan adapter
// MySQL / PostgreSQL / MongoDB / SQLite tanpa mengubah API handler.
// =========================================================
import { createDatabaseAdapter } from './_db/factory.js';
import type { DatabaseAdapter } from './_db/contracts.js';

export const db: DatabaseAdapter = createDatabaseAdapter();

export { createDatabaseAdapter, resolveDatabaseProvider } from './_db/factory.js';
export { createRedisAdapter } from './_db/adapters/redis.js';
export { createMemoryAdapter } from './_db/adapters/memory.js';
export {
  ACTIVE_PROVIDERS,
  PLANNED_PROVIDERS,
  ALL_DATABASE_PROVIDERS
} from './_db/contracts.js';
export type {
  DatabaseAdapter,
  DatabaseCapabilities,
  DatabaseFactoryOptions,
  DatabaseHealth,
  DatabaseProvider,
  MemoryDatabaseAdapter
} from './_db/contracts.js';
export {
  DatabaseConfigError,
  DatabaseError,
  UnsupportedOperationError,
  UnsupportedProviderError
} from './_db/errors.js';
