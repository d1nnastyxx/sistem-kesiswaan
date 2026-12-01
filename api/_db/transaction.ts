import type { PgExecutor } from './drivers/postgres.js';
import type { SqliteExecutor } from './drivers/sqlite.js';

export type SqlContext =
  | { readonly dialect: 'postgres'; readonly getExecutor: () => Promise<PgExecutor> }
  | { readonly dialect: 'sqlite'; readonly getExecutor: () => Promise<SqliteExecutor> };
