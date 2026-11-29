import type { DatabaseProvider } from '../../types/database.js';

export type {
  DatabaseAdapter,
  DatabaseCapabilities,
  DatabaseHealth,
  DatabaseProvider,
  MemoryDatabaseAdapter
} from '../../types/database.js';

export const ACTIVE_PROVIDERS: readonly DatabaseProvider[] = ['redis', 'memory'] as const;

export const PLANNED_PROVIDERS: readonly DatabaseProvider[] = [
  'mysql',
  'postgres',
  'mongodb',
  'sqlite'
] as const;

export const ALL_DATABASE_PROVIDERS: readonly DatabaseProvider[] = [
  ...ACTIVE_PROVIDERS,
  ...PLANNED_PROVIDERS
] as const;

export interface DatabaseFactoryOptions {
  provider?: string;
  prefix?: string;
  env?: Record<string, string | undefined>;
}
