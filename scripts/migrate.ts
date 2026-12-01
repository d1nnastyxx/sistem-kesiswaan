import fs from 'node:fs';
import path from 'node:path';
import { createSqliteDriver } from '../api/_db/drivers/sqlite.js';
import { applyPostgresSchemaMigrations } from '../api/_db/migrations.js';

function loadEnv(): void {
  for (const name of ['.env.local', '.env']) {
    const p = path.resolve(name);
    if (!fs.existsSync(p)) continue;
    for (const line of fs.readFileSync(p, 'utf8').split(/\r?\n/)) {
      const m = /^\s*([^#=]+?)\s*=\s*(.*)\s*$/.exec(line);
      if (!m) continue;
      const key = m[1]?.trim();
      const val = m[2]?.trim().replace(/^["']|["']$/g, '');
      if (key && val !== undefined && !process.env[key]) {
        process.env[key] = val;
      }
    }
  }
}

async function main(): Promise<void> {
  loadEnv();
  const isProd = process.env.NODE_ENV === 'production' || process.env.VERCEL_ENV === 'production';
  const driver = (process.env.DB_DRIVER ?? (isProd ? 'postgres' : 'sqlite')).trim().toLowerCase();
  const applyRls = process.argv.includes('--supabase-rls');

  if (driver === 'sqlite') {
    const sqlite = createSqliteDriver({ autoMigrate: true });
    try {
      const pragmas = await sqlite.getPragmaState();
      console.log(
        `[migrate] SQLite siap di ${sqlite.config.filePath} (WAL=${pragmas.journalMode}, sync=${pragmas.synchronousName}, FK=${pragmas.foreignKeys}, busy_timeout=${pragmas.busyTimeout}ms)`
      );
    } finally {
      await sqlite.close();
    }
    return;
  }

  if (driver === 'postgres') {
    const applied = await applyPostgresSchemaMigrations({ applySupabaseRls: applyRls });
    console.log(
      applied.length > 0
        ? `[migrate] PostgreSQL menerapkan ${applied.length} migrasi: ${applied.join(', ')}`
        : '[migrate] PostgreSQL sudah up-to-date (tidak ada migrasi baru).'
    );
    return;
  }

  console.error(`[migrate] DB_DRIVER "${driver}" tidak valid. Gunakan "postgres" atau "sqlite".`);
  process.exit(1);
}

main().catch((err) => {
  console.error('[migrate] Gagal menjalankan migrasi:', err);
  process.exit(1);
});
