import { sql } from 'drizzle-orm';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import type { PgTransaction } from 'drizzle-orm/pg-core';
import type { ExtractTablesWithRelations } from 'drizzle-orm';
import type { PostgresJsQueryResultHKT } from 'drizzle-orm/postgres-js';
import { pgSchema, type PgSchema } from '../schema/pg.js';
import { DatabaseConfigError } from '../errors.js';

export type PgDbClient = PostgresJsDatabase<PgSchema>;
export type PgTxClient = PgTransaction<
  PostgresJsQueryResultHKT,
  PgSchema,
  ExtractTablesWithRelations<PgSchema>
>;
export type PgExecutor = PgDbClient | PgTxClient;

export type PgSslSetting = 'require' | 'prefer' | 'verify-full' | false;

export interface PostgresDriverOptions {
  databaseUrl?: string;
  poolMax?: number;
  idleTimeout?: number;
  connectTimeout?: number;
  ssl?: string;
  env?: Record<string, string | undefined>;
}

export interface ResolvedPostgresConfig {
  url: string;
  host: string;
  port: number;
  isLocalHost: boolean;
  prepare: false;
  max: number;
  idle_timeout: number;
  connect_timeout: number;
  ssl: PgSslSetting;
}

const ALLOWED_SSL_VALUES = new Set(['', 'require', 'prefer', 'verify-full', 'disable', 'false']);

export function isLocalOrLanHost(hostname: string): boolean {
  const h = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!h) return false;
  if (h === 'localhost' || h === '127.0.0.1' || h === '::1' || h === 'postgres' || h === 'db') {
    return true;
  }
  if (/^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(h)) return true;
  if (/^192\.168\.\d{1,3}\.\d{1,3}$/.test(h)) return true;
  const m172 = /^172\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/.exec(h);
  if (m172) {
    const second = Number(m172[1]);
    if (second >= 16 && second <= 31) return true;
  }
  return false;
}

function parsePositiveInt(raw: string | number | undefined, fallback: number, min: number, max: number): number {
  if (raw === undefined || raw === null || raw === '') return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n) || !Number.isInteger(n) || n < min || n > max) {
    return fallback;
  }
  return n;
}

/**
 * Validasi dan resolusi konfigurasi runtime PostgreSQL.
 * PENTING: Runtime selalu memakai `DATABASE_URL` (termasuk Supabase Transaction Pooler :6543),
 * BUKAN `DIRECT_URL` (khusus migration tooling).
 */
export function resolvePostgresConfig(options: PostgresDriverOptions = {}): ResolvedPostgresConfig {
  const env = options.env ?? process.env;
  const url = (options.databaseUrl ?? env.DATABASE_URL ?? '').trim();
  if (!url) {
    throw new DatabaseConfigError(
      'DATABASE_URL wajib diisi untuk driver PostgreSQL (jangan gunakan DIRECT_URL untuk runtime).',
      'postgres'
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new DatabaseConfigError('Format DATABASE_URL PostgreSQL tidak valid.', 'postgres');
  }

  if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') {
    throw new DatabaseConfigError(
      'DATABASE_URL PostgreSQL harus menggunakan skema postgres:// atau postgresql://.',
      'postgres'
    );
  }

  const host = parsed.hostname;
  if (!host) {
    throw new DatabaseConfigError('Host pada DATABASE_URL PostgreSQL tidak boleh kosong.', 'postgres');
  }

  const port = parsed.port ? Number(parsed.port) : 5432;
  const isLocalHost = isLocalOrLanHost(host);

  const sslRaw = (options.ssl ?? env.DB_SSL ?? '').trim().toLowerCase();
  if (!ALLOWED_SSL_VALUES.has(sslRaw)) {
    throw new DatabaseConfigError(
      `Nilai DB_SSL "${sslRaw}" tidak valid. Gunakan require, prefer, verify-full, atau disable.`,
      'postgres'
    );
  }

  let ssl: PgSslSetting;
  if (sslRaw === 'disable' || sslRaw === 'false') {
    ssl = false;
  } else if (sslRaw === 'require' || sslRaw === 'prefer' || sslRaw === 'verify-full') {
    ssl = sslRaw;
  } else {
    ssl = isLocalHost ? false : 'require';
  }

  const isServerless = Boolean(env.VERCEL || env.AWS_LAMBDA_FUNCTION_NAME || env.NETLIFY);
  const maxCap = isServerless ? 5 : 20;
  const defaultMax = 5;
  const max = parsePositiveInt(options.poolMax ?? env.DB_POOL_MAX, defaultMax, 1, maxCap);
  const idleTimeout = parsePositiveInt(options.idleTimeout ?? env.DB_IDLE_TIMEOUT, 20, 1, 300);
  const connectTimeout = parsePositiveInt(options.connectTimeout ?? env.DB_CONNECT_TIMEOUT, 10, 1, 60);

  return {
    url,
    host,
    port,
    isLocalHost,
    prepare: false,
    max,
    idle_timeout: idleTimeout,
    connect_timeout: connectTimeout,
    ssl
  };
}

export interface PostgresDriverHandle {
  readonly driver: 'postgres';
  readonly config: ResolvedPostgresConfig;
  getDb(): Promise<PgDbClient>;
  transaction<T>(callback: (tx: PgTxClient) => Promise<T>): Promise<T>;
  ping(): Promise<string>;
  close(): Promise<void>;
}

interface PostgresSqlLike {
  end(options?: { timeout?: number }): Promise<void>;
}

export function createPostgresDriver(options: PostgresDriverOptions = {}): PostgresDriverHandle {
  const config = resolvePostgresConfig(options);

  let initPromise: Promise<{ db: PgDbClient; client: PostgresSqlLike }> | null = null;

  const init = async (): Promise<{ db: PgDbClient; client: PostgresSqlLike }> => {
    if (!initPromise) {
      initPromise = (async () => {
        const [{ default: postgres }, { drizzle }] = await Promise.all([
          import('postgres'),
          import('drizzle-orm/postgres-js')
        ]);

        const client = postgres(config.url, {
          prepare: config.prepare,
          max: config.max,
          idle_timeout: config.idle_timeout,
          connect_timeout: config.connect_timeout,
          ssl: config.ssl
        });

        const db = drizzle(client, { schema: pgSchema });
        return { db, client };
      })().catch((err) => {
        initPromise = null;
        throw err;
      });
    }
    return initPromise;
  };

  return {
    driver: 'postgres',
    config,

    async getDb(): Promise<PgDbClient> {
      const { db } = await init();
      return db;
    },

    async transaction<T>(callback: (tx: PgTxClient) => Promise<T>): Promise<T> {
      const { db } = await init();
      return db.transaction(async (tx) => callback(tx));
    },

    async ping(): Promise<string> {
      const { db } = await init();
      await db.execute(sql`SELECT 1 AS ok`);
      return 'PONG';
    },

    async close(): Promise<void> {
      if (!initPromise) return;
      const current = initPromise;
      initPromise = null;
      const { client } = await current;
      await client.end({ timeout: 5 });
    }
  };
}
