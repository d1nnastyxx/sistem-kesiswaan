import fs from 'node:fs';
import path from 'node:path';
import { AsyncLocalStorage } from 'node:async_hooks';
import type { SqliteRemoteDatabase } from 'drizzle-orm/sqlite-proxy';
import type { SQLiteProxyTransaction } from 'drizzle-orm/sqlite-proxy/session';
import type { ExtractTablesWithRelations } from 'drizzle-orm';
import { sqliteSchema, type SqliteSchema } from '../schema/sqlite.js';
import type { SqliteSynchronousMode } from '../contracts.js';
import { DatabaseConfigError } from '../errors.js';
import { applySqliteSchemaMigrations } from '../migrations.js';

export type SqliteDbClient = SqliteRemoteDatabase<SqliteSchema>;
export type SqliteTxClient = SQLiteProxyTransaction<
  SqliteSchema,
  ExtractTablesWithRelations<SqliteSchema>
>;
export type SqliteExecutor = SqliteDbClient | SqliteTxClient;

export interface SqlitePragmaState {
  journalMode: string;
  synchronous: number;
  synchronousName: string;
  busyTimeout: number;
  foreignKeys: number;
}

export interface SqliteDriverOptions {
  databaseUrl?: string;
  synchronous?: SqliteSynchronousMode;
  busyTimeoutMs?: number;
  autoMigrate?: boolean;
  env?: Record<string, string | undefined>;
}

export interface ResolvedSqliteConfig {
  rawUrl: string;
  filePath: string;
  isMemory: boolean;
  synchronous: SqliteSynchronousMode;
  busyTimeoutMs: number;
  autoMigrate: boolean;
}

const ALLOWED_SYNCHRONOUS_MODES: readonly SqliteSynchronousMode[] = ['NORMAL', 'FULL'] as const;

type SqliteBindValue = string | number | bigint | Uint8Array | null;

interface NodeSqliteStatementLike {
  all(...params: SqliteBindValue[]): unknown[];
  get(...params: SqliteBindValue[]): unknown;
  run(...params: SqliteBindValue[]): { changes: number | bigint; lastInsertRowid: number | bigint };
  setReturnArrays?(enabled: boolean): void;
  columns?(): Array<{ name: string }>;
}

export interface NodeSqliteDatabaseLike {
  prepare(sql: string): NodeSqliteStatementLike;
  exec(sql: string): void;
  close(): void;
}

function normalizeSynchronousMode(raw: string | undefined): SqliteSynchronousMode {
  const cleaned = (raw ?? 'FULL').trim().toUpperCase();
  if (!cleaned) return 'FULL';
  if (!(ALLOWED_SYNCHRONOUS_MODES as readonly string[]).includes(cleaned)) {
    throw new DatabaseConfigError(
      `Nilai SQLITE_SYNCHRONOUS "${cleaned}" tidak valid. Nilai yang diizinkan: NORMAL, FULL.`,
      'sqlite'
    );
  }
  return cleaned as SqliteSynchronousMode;
}

export function resolveSqliteConfig(options: SqliteDriverOptions = {}): ResolvedSqliteConfig {
  const env = options.env ?? process.env;
  const rawUrl = (options.databaseUrl ?? env.DATABASE_URL ?? 'file:./data/kesiswaan.db').trim();
  if (!rawUrl) {
    throw new DatabaseConfigError('DATABASE_URL untuk SQLite tidak boleh kosong.', 'sqlite');
  }

  const lower = rawUrl.toLowerCase();
  const isMemory = rawUrl === ':memory:' || lower === 'file::memory:' || lower.startsWith('file::memory:?');
  let filePath = ':memory:';

  if (!isMemory) {
    let stripped = rawUrl;
    if (stripped.startsWith('file://')) {
      stripped = new URL(stripped).pathname;
    } else if (stripped.startsWith('file:')) {
      stripped = stripped.slice(5);
    }
    const qIdx = stripped.indexOf('?');
    if (qIdx >= 0) stripped = stripped.slice(0, qIdx);
    if (!stripped) {
      throw new DatabaseConfigError('Path file DATABASE_URL SQLite tidak valid.', 'sqlite');
    }
    filePath = path.resolve(stripped);
  }

  const synchronous = normalizeSynchronousMode(options.synchronous ?? env.SQLITE_SYNCHRONOUS);
  const busyTimeoutMs = Math.max(100, Math.min(60_000, Math.trunc(options.busyTimeoutMs ?? 5000)));
  const autoMigrate = options.autoMigrate ?? true;

  return {
    rawUrl,
    filePath,
    isMemory,
    synchronous,
    busyTimeoutMs,
    autoMigrate
  };
}

function normalizeParam(value: unknown): SqliteBindValue {
  if (value === null || value === undefined) return null;
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (typeof value === 'number' || typeof value === 'string' || typeof value === 'bigint') {
    return value;
  }
  if (value instanceof Uint8Array) return value;
  if (value instanceof Date) return value.getTime();
  return String(value);
}

function extractRowArray(row: unknown): unknown[] {
  if (Array.isArray(row)) return row;
  if (row && typeof row === 'object') {
    return Object.values(row as Record<string, unknown>);
  }
  return [row];
}

function syncCodeToName(code: number): string {
  switch (code) {
    case 0:
      return 'OFF';
    case 1:
      return 'NORMAL';
    case 2:
      return 'FULL';
    case 3:
      return 'EXTRA';
    default:
      return String(code);
  }
}

function configureAndVerifyPragmas(
  rawDb: NodeSqliteDatabaseLike,
  config: ResolvedSqliteConfig
): SqlitePragmaState {
  rawDb.exec('PRAGMA foreign_keys = ON;');
  rawDb.exec(`PRAGMA busy_timeout = ${config.busyTimeoutMs};`);

  if (!config.isMemory) {
    rawDb.exec('PRAGMA journal_mode = WAL;');
    // config.synchronous telah divalidasi ketat terhadap allowlist ['NORMAL', 'FULL']
    rawDb.exec(`PRAGMA synchronous = ${config.synchronous};`);
  }

  const fkRow = rawDb.prepare('PRAGMA foreign_keys').get() as Record<string, unknown> | undefined;
  const btRow = rawDb.prepare('PRAGMA busy_timeout').get() as Record<string, unknown> | undefined;
  const jmRow = rawDb.prepare('PRAGMA journal_mode').get() as Record<string, unknown> | undefined;
  const syRow = rawDb.prepare('PRAGMA synchronous').get() as Record<string, unknown> | undefined;

  const foreignKeys = Number(Object.values(fkRow ?? {})[0] ?? 0);
  const busyTimeout = Number(Object.values(btRow ?? {})[0] ?? 0);
  const journalMode = String(Object.values(jmRow ?? {})[0] ?? '').toLowerCase();
  const synchronous = Number(Object.values(syRow ?? {})[0] ?? -1);

  if (foreignKeys !== 1) {
    throw new DatabaseConfigError(
      `Gagal mengaktifkan SQLite PRAGMA foreign_keys (nilai aktual: ${foreignKeys}).`,
      'sqlite'
    );
  }

  if (!config.isMemory && journalMode !== 'wal') {
    throw new DatabaseConfigError(
      `Gagal mengaktifkan SQLite WAL mode pada file database (nilai aktual: ${journalMode}).`,
      'sqlite'
    );
  }

  return {
    journalMode,
    synchronous,
    synchronousName: syncCodeToName(synchronous),
    busyTimeout,
    foreignKeys
  };
}

class AsyncQueueMutex {
  private tail: Promise<void> = Promise.resolve();

  async runExclusive<T>(fn: () => Promise<T>): Promise<T> {
    let release!: () => void;
    const prev = this.tail;
    const next = new Promise<void>((resolve) => {
      release = resolve;
    });
    this.tail = prev.then(() => next);
    await prev;
    try {
      return await fn();
    } finally {
      release();
    }
  }
}

export interface SqliteDriverHandle {
  readonly driver: 'sqlite';
  readonly config: ResolvedSqliteConfig;
  getDb(): Promise<SqliteDbClient>;
  getRawDatabase(): Promise<NodeSqliteDatabaseLike>;
  getPragmaState(): Promise<SqlitePragmaState>;
  transaction<T>(callback: (tx: SqliteTxClient) => Promise<T>): Promise<T>;
  ping(): Promise<string>;
  close(): Promise<void>;
}

/**
 * Driver SQLite berbasis built-in `node:sqlite` (Node.js 22+) + Drizzle `sqlite-proxy`.
 * - Zero native compilation (tanpa node-gyp), 100% kompatibel Windows x64 & Termux Android ARM64.
 * - Mendukung real WAL mode, synchronous=FULL/NORMAL, busy_timeout, foreign_keys=ON (diverifikasi read-back).
 * - AsyncLocalStorage + FIFO mutex menjamin transaksi ACID paralel aman tanpa konflik nested transaction.
 */
export function createSqliteDriver(options: SqliteDriverOptions = {}): SqliteDriverHandle {
  const config = resolveSqliteConfig(options);
  const mutex = new AsyncQueueMutex();
  const txContext = new AsyncLocalStorage<{ depth: number }>();

  let initPromise: Promise<{
    rawDb: NodeSqliteDatabaseLike;
    db: SqliteDbClient;
    pragmas: SqlitePragmaState;
  }> | null = null;
  let closed = false;

  const init = async (): Promise<{
    rawDb: NodeSqliteDatabaseLike;
    db: SqliteDbClient;
    pragmas: SqlitePragmaState;
  }> => {
    if (closed) {
      throw new DatabaseConfigError('Koneksi database SQLite sudah ditutup.', 'sqlite');
    }
    if (!initPromise) {
      initPromise = (async () => {
        if (!config.isMemory) {
          const dir = path.dirname(config.filePath);
          fs.mkdirSync(dir, { recursive: true, mode: 0o750 });
        }

        // Lazy dynamic import: tidak pernah dimuat di produksi PostgreSQL / Vercel
        const [nodeSqlite, { drizzle }] = await Promise.all([
          import('node:sqlite'),
          import('drizzle-orm/sqlite-proxy')
        ]);

        const rawDb = new nodeSqlite.DatabaseSync(config.filePath) as unknown as NodeSqliteDatabaseLike;

        if (!config.isMemory && process.platform !== 'win32') {
          try {
            fs.chmodSync(config.filePath, 0o600);
          } catch {
            // Abaikan bila filesystem tidak mendukung POSIX chmod (mis. mounted volume)
          }
        }

        const pragmas = configureAndVerifyPragmas(rawDb, config);

        if (config.autoMigrate) {
          applySqliteSchemaMigrations(rawDb);
        }

        const execStatement = (
          sqlText: string,
          params: unknown[],
          method: 'run' | 'all' | 'values' | 'get'
        ): { rows: unknown[] } => {
          const bound = params.map(normalizeParam);
          const stmt = rawDb.prepare(sqlText);

          if (method === 'run') {
            stmt.run(...bound);
            return { rows: [] };
          }

          if (typeof stmt.setReturnArrays === 'function') {
            stmt.setReturnArrays(true);
          }

          if (method === 'get') {
            const row = stmt.get(...bound);
            return {
              rows: (row === undefined ? undefined : extractRowArray(row)) as unknown as unknown[]
            };
          }

          const rawRows = stmt.all(...bound);
          const mapped = rawRows.map(extractRowArray);
          return { rows: mapped };
        };

        const db = drizzle(
          async (sqlText, params, method) => {
            if (txContext.getStore()) {
              return execStatement(sqlText, params, method);
            }
            return mutex.runExclusive(async () => execStatement(sqlText, params, method));
          },
          { schema: sqliteSchema }
        );

        return { rawDb, db, pragmas };
      })().catch((err) => {
        initPromise = null;
        throw err;
      });
    }
    return initPromise;
  };

  return {
    driver: 'sqlite',
    config,

    async getDb(): Promise<SqliteDbClient> {
      const { db } = await init();
      return db;
    },

    async getRawDatabase(): Promise<NodeSqliteDatabaseLike> {
      const { rawDb } = await init();
      return rawDb;
    },

    async getPragmaState(): Promise<SqlitePragmaState> {
      const { rawDb } = await init();
      return configureAndVerifyPragmas(rawDb, config);
    },

    async transaction<T>(callback: (tx: SqliteTxClient) => Promise<T>): Promise<T> {
      const { db } = await init();
      const active = txContext.getStore();
      if (active) {
        return txContext.run({ depth: active.depth + 1 }, () =>
          db.transaction(async (tx) => callback(tx))
        );
      }
      return mutex.runExclusive(async () =>
        txContext.run({ depth: 1 }, () =>
          db.transaction(async (tx) => callback(tx), { behavior: 'immediate' })
        )
      );
    },

    async ping(): Promise<string> {
      const { rawDb } = await init();
      const executePing = (): string => {
        const row = rawDb.prepare('SELECT 1 AS ok').get() as Record<string, unknown> | undefined;
        if (Number(Object.values(row ?? {})[0]) !== 1) {
          throw new Error('SQLite ping returned unexpected result');
        }
        return 'PONG';
      };
      if (txContext.getStore()) return executePing();
      return mutex.runExclusive(async () => executePing());
    },

    async close(): Promise<void> {
      if (!initPromise) {
        closed = true;
        return;
      }
      const current = initPromise;
      initPromise = null;
      closed = true;
      await mutex.runExclusive(async () => {
        const { rawDb } = await current;
        rawDb.close();
      });
    }
  };
}
