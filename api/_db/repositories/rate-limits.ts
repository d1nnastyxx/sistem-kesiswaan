import { and, eq, gt, lte, sql } from 'drizzle-orm';
import type { RateLimitRepository, RateLimitRow } from '../contracts.js';
import { pgRateLimits } from '../schema/pg.js';
import { sqliteRateLimits } from '../schema/sqlite.js';
import type { SqlContext } from '../transaction.js';

interface RawRateLimitRow {
  rlKey: string;
  count: number;
  expiresAt: number;
}

function mapRateLimitRow(row: RawRateLimitRow): RateLimitRow {
  return {
    rlKey: row.rlKey,
    count: Number(row.count),
    expiresAt: Number(row.expiresAt)
  };
}

export function createRateLimitRepository(ctx: SqlContext): RateLimitRepository {
  return {
    async increment(
      key: string,
      windowSeconds: number,
      nowMs: number = Date.now()
    ): Promise<RateLimitRow> {
      const cleaned = key.trim().slice(0, 160);
      const safeWindowSec = Math.max(1, Math.trunc(windowSeconds));
      const newExpires = nowMs + safeWindowSec * 1000;

      if (ctx.dialect === 'postgres') {
        const db = await ctx.getExecutor();
        const [row] = await db
          .insert(pgRateLimits)
          .values({
            rlKey: cleaned,
            count: 1,
            expiresAt: newExpires
          })
          .onConflictDoUpdate({
            target: pgRateLimits.rlKey,
            set: {
              count: sql`CASE WHEN ${pgRateLimits.expiresAt} <= ${nowMs} THEN 1 ELSE ${pgRateLimits.count} + 1 END`,
              expiresAt: sql`CASE WHEN ${pgRateLimits.expiresAt} <= ${nowMs} THEN ${newExpires} ELSE ${pgRateLimits.expiresAt} END`
            }
          })
          .returning();
        return mapRateLimitRow(row!);
      }

      const db = await ctx.getExecutor();
      const [row] = await db
        .insert(sqliteRateLimits)
        .values({
          rlKey: cleaned,
          count: 1,
          expiresAt: newExpires
        })
        .onConflictDoUpdate({
          target: sqliteRateLimits.rlKey,
          set: {
            count: sql`CASE WHEN ${sqliteRateLimits.expiresAt} <= ${nowMs} THEN 1 ELSE ${sqliteRateLimits.count} + 1 END`,
            expiresAt: sql`CASE WHEN ${sqliteRateLimits.expiresAt} <= ${nowMs} THEN ${newExpires} ELSE ${sqliteRateLimits.expiresAt} END`
          }
        })
        .returning();
      return mapRateLimitRow(row!);
    },

    async get(key: string, nowMs: number = Date.now()): Promise<RateLimitRow | null> {
      const cleaned = key.trim().slice(0, 160);
      if (!cleaned) return null;
      if (ctx.dialect === 'postgres') {
        const db = await ctx.getExecutor();
        const [row] = await db
          .select()
          .from(pgRateLimits)
          .where(and(eq(pgRateLimits.rlKey, cleaned), gt(pgRateLimits.expiresAt, nowMs)))
          .limit(1);
        return row ? mapRateLimitRow(row) : null;
      }
      const db = await ctx.getExecutor();
      const [row] = await db
        .select()
        .from(sqliteRateLimits)
        .where(and(eq(sqliteRateLimits.rlKey, cleaned), gt(sqliteRateLimits.expiresAt, nowMs)))
        .limit(1);
      return row ? mapRateLimitRow(row) : null;
    },

    async delete(key: string): Promise<boolean> {
      const cleaned = key.trim().slice(0, 160);
      if (!cleaned) return false;
      if (ctx.dialect === 'postgres') {
        const db = await ctx.getExecutor();
        const rows = await db
          .delete(pgRateLimits)
          .where(eq(pgRateLimits.rlKey, cleaned))
          .returning({ rlKey: pgRateLimits.rlKey });
        return rows.length > 0;
      }
      const db = await ctx.getExecutor();
      const rows = await db
        .delete(sqliteRateLimits)
        .where(eq(sqliteRateLimits.rlKey, cleaned))
        .returning({ rlKey: sqliteRateLimits.rlKey });
      return rows.length > 0;
    },

    async listByPrefix(prefix: string, nowMs: number = Date.now()): Promise<RateLimitRow[]> {
      const escaped = prefix.replace(/[%_\\]/g, '\\$&');
      const pattern = `${escaped}%`;
      if (ctx.dialect === 'postgres') {
        const db = await ctx.getExecutor();
        const rows = await db
          .select()
          .from(pgRateLimits)
          .where(
            and(
              sql`${pgRateLimits.rlKey} LIKE ${pattern} ESCAPE '\\'`,
              gt(pgRateLimits.expiresAt, nowMs)
            )
          );
        return rows.map(mapRateLimitRow);
      }
      const db = await ctx.getExecutor();
      const rows = await db
        .select()
        .from(sqliteRateLimits)
        .where(
          and(
            sql`${sqliteRateLimits.rlKey} LIKE ${pattern} ESCAPE '\\'`,
            gt(sqliteRateLimits.expiresAt, nowMs)
          )
        );
      return rows.map(mapRateLimitRow);
    },

    async deleteExpired(nowMs: number): Promise<number> {
      if (ctx.dialect === 'postgres') {
        const db = await ctx.getExecutor();
        const rows = await db
          .delete(pgRateLimits)
          .where(lte(pgRateLimits.expiresAt, nowMs))
          .returning({ rlKey: pgRateLimits.rlKey });
        return rows.length;
      }
      const db = await ctx.getExecutor();
      const rows = await db
        .delete(sqliteRateLimits)
        .where(lte(sqliteRateLimits.expiresAt, nowMs))
        .returning({ rlKey: sqliteRateLimits.rlKey });
      return rows.length;
    }
  };
}
