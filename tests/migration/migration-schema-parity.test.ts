import '../_setup.js';
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { getTableConfig as getPgTableConfig } from 'drizzle-orm/pg-core';
import { getTableConfig as getSqliteTableConfig } from 'drizzle-orm/sqlite-core';
import { pgSchema } from '../../api/_db/schema/pg.js';
import { sqliteSchema } from '../../api/_db/schema/sqlite.js';
import { createSqliteDriver } from '../../api/_db/drivers/sqlite.js';
import {
  applySqliteSchemaMigrations,
  EXPECTED_TABLES,
  getDrizzleDir,
  readPostgresMigrationSql
} from '../../api/_db/migrations.js';

describe('Schema Parity, Migrations & Supabase RLS Verification', () => {
  test('SQLite migration pada database kosong membuat seluruh 15 tabel, indexes, dan idempotent', async () => {
    const driver = createSqliteDriver({ databaseUrl: ':memory:', autoMigrate: false });
    try {
      const raw = await driver.getRawDatabase();
      const firstRun = applySqliteSchemaMigrations(raw);
      assert.equal(firstRun.length, 1);

      // Re-run idempotent (tidak menerapkan ulang migrasi yang sama)
      const secondRun = applySqliteSchemaMigrations(raw);
      assert.equal(secondRun.length, 0);

      const tables = raw
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name != '_kesiswaan_migrations'")
        .all() as Array<{ name: string }>;
      const actualNames = tables.map(t => t.name).sort();
      const expectedNames = [...EXPECTED_TABLES].sort();
      assert.deepEqual(actualNames, expectedNames, 'Seluruh 15 tabel wajib terbuat');

      const indexes = raw
        .prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND name NOT LIKE 'sqlite_%'")
        .all() as Array<{ name: string }>;
      const idxNames = new Set(indexes.map(i => i.name));
      for (const reqIdx of [
        'idx_members_uid_unique',
        'idx_attendance_nisn_date',
        'idx_attendance_year_date',
        'idx_violations_nisn_status',
        'idx_violations_status_created',
        'idx_violations_academic_year',
        'idx_report_evidences_report',
        'idx_unknown_uid_logged',
        'idx_audit_logged_at',
        'idx_audit_actor',
        'idx_sessions_expires',
        'idx_sessions_user',
        'idx_idempotency_expires',
        'idx_rate_limits_expires'
      ]) {
        assert.ok(idxNames.has(reqIdx), `Index SQLite wajib ada: ${reqIdx}`);
      }
    } finally {
      await driver.close();
    }
  });

  test('PostgreSQL & SQLite Drizzle schema parity penuh (15 tabel & seluruh nama kolom identik)', () => {
    const pgKeys = Object.keys(pgSchema).sort();
    const sqliteKeys = Object.keys(sqliteSchema).sort();
    assert.deepEqual(pgKeys, sqliteKeys);
    assert.equal(pgKeys.length, 15);

    for (const key of pgKeys as Array<keyof typeof pgSchema>) {
      const pgConf = getPgTableConfig(pgSchema[key]);
      const sqConf = getSqliteTableConfig(sqliteSchema[key]);
      assert.equal(pgConf.name, sqConf.name, `Nama tabel tidak cocok untuk ${key}`);
      const pgCols = pgConf.columns.map(c => c.name).sort();
      const sqCols = sqConf.columns.map(c => c.name).sort();
      assert.deepEqual(pgCols, sqCols, `Kolom tidak cocok untuk tabel ${pgConf.name}`);
    }
  });

  test('PostgreSQL SQL migrations (0000, 0001, 0002) mencakup semua 15 tabel, indexes, FK, dan constraints', () => {
    const schemaSql = readPostgresMigrationSql('0000_initial_schema.sql');
    const indexesSql = readPostgresMigrationSql('0001_indexes.sql');
    const constraintsSql = readPostgresMigrationSql('0002_constraints.sql');

    for (const tbl of EXPECTED_TABLES) {
      assert.match(schemaSql, new RegExp(`CREATE TABLE IF NOT EXISTS public\\.${tbl}\\b`), tbl);
    }
    assert.match(schemaSql, /nisn\s+VARCHAR\(18\)\s+PRIMARY KEY/);
    assert.match(schemaSql, /ON DELETE CASCADE/);
    assert.match(schemaSql, /UNIQUE \(date, nisn\)/);

    assert.match(indexesSql, /CREATE UNIQUE INDEX IF NOT EXISTS idx_members_uid_unique/);
    assert.match(indexesSql, /WHERE uid IS NOT NULL/);
    assert.match(indexesSql, /idx_attendance_nisn_date/);
    assert.match(indexesSql, /idx_attendance_year_date/);
    assert.match(indexesSql, /idx_violations_nisn_status/);
    assert.match(indexesSql, /idx_report_evidences_report/);

    assert.match(constraintsSql, /points >= 0 AND points <= 250/);
    assert.match(constraintsSql, /used <= quota/);
    assert.match(constraintsSql, /chk_idempotency_status/);
  });

  test('Supabase RLS deny-all lockdown (drizzle/supabase_rls_lockdown.sql) mengunci seluruh 15 tabel tanpa policy permisif', () => {
    const rlsPath = path.join(getDrizzleDir(), 'supabase_rls_lockdown.sql');
    assert.equal(fs.existsSync(rlsPath), true);
    const rlsSql = fs.readFileSync(rlsPath, 'utf8');

    for (const tbl of EXPECTED_TABLES) {
      assert.match(
        rlsSql,
        new RegExp(`ALTER TABLE public\\.${tbl} ENABLE ROW LEVEL SECURITY;`),
        `RLS belum aktif untuk ${tbl}`
      );
      assert.match(
        rlsSql,
        new RegExp(`REVOKE ALL ON public\\.${tbl} FROM anon, authenticated;`),
        `REVOKE anon/authenticated belum ada untuk ${tbl}`
      );
    }

    assert.doesNotMatch(rlsSql, /CREATE POLICY/i, 'Tidak boleh ada permissive public policy');
    assert.doesNotMatch(rlsSql, /\bGRANT\b.*\b(anon|authenticated)\b/i, 'Tidak boleh GRANT ke anon/authenticated');
  });
});
