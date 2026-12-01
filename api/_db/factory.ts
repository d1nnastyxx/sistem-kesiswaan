import type {
  DatabaseDriver,
  DatabaseFactoryOptions,
  DatabaseHealth,
  DataStore
} from './contracts.js';
import type { PgExecutor } from './drivers/postgres.js';
import type { SqliteExecutor, SqliteDriverHandle } from './drivers/sqlite.js';
import { createPostgresDriver } from './drivers/postgres.js';
import { createSqliteDriver } from './drivers/sqlite.js';
import { DatabaseConfigError, UnsupportedDriverError } from './errors.js';
import type { SqlContext } from './transaction.js';
import { createMemberRepository } from './repositories/members.js';
import { createPendingMemberRepository } from './repositories/pending-members.js';
import { createStaffRepository } from './repositories/staff.js';
import { createInviteRepository } from './repositories/invites.js';
import { createAttendanceRepository } from './repositories/attendance.js';
import { createViolationRepository } from './repositories/violations.js';
import { createReportEvidenceRepository } from './repositories/report-evidences.js';
import { createReportRepository } from './repositories/reports.js';
import { createDeviceRepository } from './repositories/devices.js';
import { createUnknownUidRepository } from './repositories/unknown-uid-logs.js';
import { createAuditLogRepository } from './repositories/audit-logs.js';
import { createAppConfigRepository } from './repositories/app-config.js';
import { createSessionRepository } from './repositories/sessions.js';
import { createIdempotencyRepository } from './repositories/idempotency.js';
import { createRateLimitRepository } from './repositories/rate-limits.js';

function isProductionEnv(env: Record<string, string | undefined>): boolean {
  return env.NODE_ENV === 'production' || env.VERCEL_ENV === 'production';
}

/**
 * Menentukan driver database aktif dari environment:
 * - Eksplisit: `DB_DRIVER` (`postgres` | `sqlite`)
 * - Default produksi: `postgres`
 * - Default lokal/development/test: `sqlite`
 */
export function resolveDatabaseDriver(
  env: Record<string, string | undefined> = process.env
): string {
  const explicit = env.DB_DRIVER?.trim().toLowerCase();
  if (explicit) return explicit;
  return isProductionEnv(env) ? 'postgres' : 'sqlite';
}

function buildRepositories(ctx: SqlContext) {
  const reportEvidences = createReportEvidenceRepository(ctx);
  return {
    members: createMemberRepository(ctx),
    pendingMembers: createPendingMemberRepository(ctx),
    staff: createStaffRepository(ctx),
    invites: createInviteRepository(ctx),
    attendance: createAttendanceRepository(ctx),
    violations: createViolationRepository(ctx),
    reports: createReportRepository(ctx, reportEvidences),
    reportEvidences,
    devices: createDeviceRepository(ctx),
    unknownUidLogs: createUnknownUidRepository(ctx),
    auditLogs: createAuditLogRepository(ctx),
    appConfig: createAppConfigRepository(ctx),
    sessions: createSessionRepository(ctx),
    idempotency: createIdempotencyRepository(ctx),
    rateLimits: createRateLimitRepository(ctx)
  };
}

function createTxScopedStore(
  driver: DatabaseDriver,
  ctx: SqlContext,
  nestedTx: <T>(cb: (tx: DataStore) => Promise<T>) => Promise<T>,
  pingFn: () => Promise<string>
): DataStore {
  const repos = buildRepositories(ctx);
  return {
    driver,
    ...repos,
    ping: pingFn,
    async healthCheck(): Promise<DatabaseHealth> {
      try {
        const t0 = performance.now();
        await pingFn();
        return { ok: true, driver, latencyMs: Math.round(performance.now() - t0) };
      } catch (err) {
        return {
          ok: false,
          driver,
          latencyMs: null,
          error: err instanceof Error ? err.message : 'Database ping failed'
        };
      }
    },
    transaction: nestedTx,
    async close(): Promise<void> {
      // Koneksi transaksi dimiliki oleh parent DataStore
    }
  };
}

/**
 * Satu-satunya factory pemilihan driver database (PostgreSQL / SQLite).
 * Tidak ada silent fallback ke SQLite apabila konfigurasi PostgreSQL gagal.
 */
export function createDataStore(options: DatabaseFactoryOptions = {}): DataStore {
  const env = options.env ?? process.env;
  const driverName = (options.driver ?? resolveDatabaseDriver(env)).trim().toLowerCase();

  if (driverName === 'postgres') {
    const pgHandle = createPostgresDriver({
      databaseUrl: options.databaseUrl,
      poolMax: options.poolMax,
      idleTimeout: options.idleTimeout,
      connectTimeout: options.connectTimeout,
      ssl: options.ssl,
      env
    });

    const rootCtx: SqlContext = {
      dialect: 'postgres',
      getExecutor: () => pgHandle.getDb()
    };
    const repos = buildRepositories(rootCtx);

    const wrapPgTx = (txClient: PgExecutor): DataStore =>
      createTxScopedStore(
        'postgres',
        { dialect: 'postgres', getExecutor: async () => txClient },
        async <T>(cb: (innerTx: DataStore) => Promise<T>): Promise<T> =>
          txClient.transaction(async (subTx) => cb(wrapPgTx(subTx))),
        () => pgHandle.ping()
      );

    const store: DataStore = {
      driver: 'postgres',
      ...repos,
      ping: () => pgHandle.ping(),
      async healthCheck(): Promise<DatabaseHealth> {
        try {
          const t0 = performance.now();
          await store.ping();
          return { ok: true, driver: 'postgres', latencyMs: Math.round(performance.now() - t0) };
        } catch (err) {
          return {
            ok: false,
            driver: 'postgres',
            latencyMs: null,
            error: err instanceof Error ? err.message : 'Database ping failed'
          };
        }
      },
      transaction<T>(callback: (tx: DataStore) => Promise<T>): Promise<T> {
        return pgHandle.transaction(async (txClient) => callback(wrapPgTx(txClient)));
      },
      close: () => pgHandle.close()
    };

    return store;
  }

  if (driverName === 'sqlite') {
    const sqliteHandle: SqliteDriverHandle = createSqliteDriver({
      databaseUrl: options.databaseUrl,
      synchronous: options.sqliteSynchronous,
      autoMigrate: options.autoMigrate,
      env
    });

    const rootCtx: SqlContext = {
      dialect: 'sqlite',
      getExecutor: () => sqliteHandle.getDb()
    };
    const repos = buildRepositories(rootCtx);

    const wrapSqliteTx = (txClient: SqliteExecutor): DataStore =>
      createTxScopedStore(
        'sqlite',
        { dialect: 'sqlite', getExecutor: async () => txClient },
        async <T>(cb: (innerTx: DataStore) => Promise<T>): Promise<T> =>
          txClient.transaction(async (subTx) => cb(wrapSqliteTx(subTx))),
        () => sqliteHandle.ping()
      );

    const store: DataStore = {
      driver: 'sqlite',
      ...repos,
      ping: () => sqliteHandle.ping(),
      async healthCheck(): Promise<DatabaseHealth> {
        try {
          const t0 = performance.now();
          await store.ping();
          return { ok: true, driver: 'sqlite', latencyMs: Math.round(performance.now() - t0) };
        } catch (err) {
          return {
            ok: false,
            driver: 'sqlite',
            latencyMs: null,
            error: err instanceof Error ? err.message : 'Database ping failed'
          };
        }
      },
      transaction<T>(callback: (tx: DataStore) => Promise<T>): Promise<T> {
        return sqliteHandle.transaction(async (txClient) => callback(wrapSqliteTx(txClient)));
      },
      close: () => sqliteHandle.close(),
      async _resetForTests(): Promise<void> {
        if (!sqliteHandle.config.isMemory) {
          throw new DatabaseConfigError(
            'Operasi _resetForTests hanya diizinkan pada disposable in-memory SQLite (:memory:).',
            'sqlite'
          );
        }
        await store.transaction(async (tx) => {
          await tx.reportEvidences.deleteAll();
          await tx.reports.deleteAll();
          await tx.violations.deleteAll();
          await tx.attendance.deleteAll();
          await tx.pendingMembers.deleteAll();
          await tx.members.deleteAll();
          await tx.invites.deleteAll();
          await tx.staff.deleteAll();
          await tx.devices.deleteAll();
          await tx.unknownUidLogs.deleteAll();
          await tx.auditLogs.deleteAll();
        });
        const rawDb = await sqliteHandle.getRawDatabase();
        rawDb.exec('DELETE FROM app_kv; DELETE FROM sessions; DELETE FROM idempotency_tx; DELETE FROM rate_limits;');
      }
    };

    return store;
  }

  throw new UnsupportedDriverError(driverName);
}
