import { defineConfig } from 'drizzle-kit';

const driver = (process.env.DB_DRIVER ?? 'postgres').trim().toLowerCase();
const isSqlite = driver === 'sqlite';

export default defineConfig(
  isSqlite
    ? {
        dialect: 'sqlite',
        schema: './api/_db/schema/sqlite.ts',
        out: './drizzle/sqlite',
        dbCredentials: {
          url: process.env.DATABASE_URL || 'file:./data/kesiswaan.db'
        }
      }
    : {
        dialect: 'postgresql',
        schema: './api/_db/schema/pg.ts',
        out: './drizzle',
        dbCredentials: {
          url:
            process.env.DIRECT_URL ||
            process.env.DATABASE_URL ||
            'postgresql://kesiswaan:kesiswaan@localhost:5432/kesiswaan'
        }
      }
);
