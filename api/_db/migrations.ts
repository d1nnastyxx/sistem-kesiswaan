import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { NodeSqliteDatabaseLike } from './drivers/sqlite.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const EXPECTED_TABLES = [
  'members',
  'pending_members',
  'staff',
  'invites',
  'attendance_records',
  'violations',
  'reports',
  'report_evidences',
  'devices',
  'unknown_uid_logs',
  'audit_logs',
  'app_kv',
  'sessions',
  'idempotency_tx',
  'rate_limits'
] as const;

export const PG_MIGRATION_FILES = [
  '0000_initial_schema.sql',
  '0001_indexes.sql',
  '0002_constraints.sql'
] as const;

export const SQLITE_MIGRATION_FILES = ['0000_initial_schema.sql'] as const;

function resolveProjectRoot(): string {
  // api/_db/migrations.ts -> root is ../..
  // dist/api/_db/migrations.js -> root is ../../..
  const candidateA = path.resolve(__dirname, '..', '..');
  if (fs.existsSync(path.join(candidateA, 'drizzle'))) return candidateA;
  const candidateB = path.resolve(__dirname, '..', '..', '..');
  if (fs.existsSync(path.join(candidateB, 'drizzle'))) return candidateB;
  return process.cwd();
}

export function getDrizzleDir(): string {
  return path.join(resolveProjectRoot(), 'drizzle');
}

export function readSqliteMigrationSql(fileName: string): string {
  const fullPath = path.join(getDrizzleDir(), 'sqlite', fileName);
  return fs.readFileSync(fullPath, 'utf8');
}

export function readPostgresMigrationSql(fileName: string): string {
  const fullPath = path.join(getDrizzleDir(), fileName);
  return fs.readFileSync(fullPath, 'utf8');
}

/**
 * Menjalankan migrasi SQLite secara versioned & idempotent pada koneksi `node:sqlite`.
 */
export function applySqliteSchemaMigrations(rawDb: NodeSqliteDatabaseLike): string[] {
  rawDb.exec(`
    CREATE TABLE IF NOT EXISTS _kesiswaan_migrations (
      name       TEXT    PRIMARY KEY,
      applied_at INTEGER NOT NULL
    );
  `);

  const applied: string[] = [];
  for (const fileName of SQLITE_MIGRATION_FILES) {
    const existing = rawDb
      .prepare('SELECT name FROM _kesiswaan_migrations WHERE name = ?')
      .get(fileName);
    if (existing) continue;

    const ddl = readSqliteMigrationSql(fileName);
    rawDb.exec('BEGIN IMMEDIATE;');
    try {
      rawDb.exec(ddl);
      rawDb
        .prepare('INSERT INTO _kesiswaan_migrations (name, applied_at) VALUES (?, ?)')
        .run(fileName, Date.now());
      rawDb.exec('COMMIT;');
      applied.push(fileName);
    } catch (err) {
      rawDb.exec('ROLLBACK;');
      throw err;
    }
  }
  return applied;
}

/**
 * Menjalankan migrasi PostgreSQL menggunakan `DIRECT_URL` (prioritas) atau `DATABASE_URL`.
 * Opsional: apply `supabase_rls_lockdown.sql` jika `applySupabaseRls: true`.
 */
export async function applyPostgresSchemaMigrations(options: {
  connectionUrl?: string;
  applySupabaseRls?: boolean;
  ssl?: 'require' | 'prefer' | 'verify-full' | false;
} = {}): Promise<string[]> {
  const url = (
    options.connectionUrl ??
    process.env.DIRECT_URL ??
    process.env.DATABASE_URL ??
    ''
  ).trim();
  if (!url) {
    throw new Error('DIRECT_URL atau DATABASE_URL wajib diisi untuk migrasi PostgreSQL.');
  }

  const { default: postgres } = await import('postgres');
  const { isLocalOrLanHost } = await import('./drivers/postgres.js');
  const parsed = new URL(url);
  const ssl =
    options.ssl !== undefined ? options.ssl : isLocalOrLanHost(parsed.hostname) ? false : 'require';

  const client = postgres(url, {
    max: 1,
    prepare: false,
    idle_timeout: 10,
    connect_timeout: 15,
    ssl
  });

  const applied: string[] = [];
  try {
    await client.unsafe(`
      CREATE TABLE IF NOT EXISTS public._kesiswaan_migrations (
        name       VARCHAR(160) PRIMARY KEY,
        applied_at BIGINT       NOT NULL
      );
    `);

    const files: string[] = [...PG_MIGRATION_FILES];
    if (options.applySupabaseRls) {
      files.push('supabase_rls_lockdown.sql');
    }

    for (const fileName of files) {
      const rows = await client`SELECT name FROM public._kesiswaan_migrations WHERE name = ${fileName}`;
      if (rows.length > 0) continue;

      const ddl = readPostgresMigrationSql(fileName);
      await client.begin(async (tx) => {
        await tx.unsafe(ddl);
        await tx`INSERT INTO public._kesiswaan_migrations (name, applied_at) VALUES (${fileName}, ${Date.now()})`;
      });
      applied.push(fileName);
    }
  } finally {
    await client.end({ timeout: 5 });
  }
  return applied;
}
