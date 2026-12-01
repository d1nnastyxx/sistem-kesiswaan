import { and, eq, gt, inArray, isNotNull, isNull, lte, or } from 'drizzle-orm';
import type { AppConfigRepository, AppKvValueType } from '../contracts.js';
import { pgAppKv } from '../schema/pg.js';
import { sqliteAppKv } from '../schema/sqlite.js';
import type { SqlContext } from '../transaction.js';
import { monotonicNowMs } from '../academic-year.js';

function serializeKvValue(value: unknown): { value: string; valueType: AppKvValueType } {
  if (typeof value === 'string') {
    return { value, valueType: 'string' };
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return { value: String(value), valueType: 'number' };
  }
  if (typeof value === 'boolean') {
    return { value: value ? 'true' : 'false', valueType: 'boolean' };
  }
  return { value: JSON.stringify(value), valueType: 'json' };
}

function deserializeKvValue<T>(raw: string, valueType: string): T | null {
  switch (valueType) {
    case 'string':
      return raw as unknown as T;
    case 'number': {
      const n = Number(raw);
      return (Number.isFinite(n) ? n : null) as unknown as T | null;
    }
    case 'boolean':
      return (raw === 'true') as unknown as T;
    case 'json':
      try {
        return JSON.parse(raw) as T;
      } catch {
        return null;
      }
    default:
      return null;
  }
}

export function createAppConfigRepository(ctx: SqlContext): AppConfigRepository {
  return {
    async get<T = unknown>(key: string, nowMs: number = Date.now()): Promise<T | null> {
      const cleaned = key.trim().slice(0, 160);
      if (!cleaned) return null;

      if (ctx.dialect === 'postgres') {
        const db = await ctx.getExecutor();
        const [row] = await db
          .select()
          .from(pgAppKv)
          .where(
            and(
              eq(pgAppKv.key, cleaned),
              or(isNull(pgAppKv.expiresAt), gt(pgAppKv.expiresAt, nowMs))
            )
          )
          .limit(1);
        return row ? deserializeKvValue<T>(row.value, row.valueType) : null;
      }

      const db = await ctx.getExecutor();
      const [row] = await db
        .select()
        .from(sqliteAppKv)
        .where(
          and(
            eq(sqliteAppKv.key, cleaned),
            or(isNull(sqliteAppKv.expiresAt), gt(sqliteAppKv.expiresAt, nowMs))
          )
        )
        .limit(1);
      return row ? deserializeKvValue<T>(row.value, row.valueType) : null;
    },

    async getMany(
      keys: readonly string[],
      nowMs: number = Date.now()
    ): Promise<Record<string, unknown>> {
      const cleaned = [...new Set(keys.map((k) => k.trim().slice(0, 160)).filter(Boolean))];
      const out: Record<string, unknown> = {};
      if (cleaned.length === 0) return out;

      if (ctx.dialect === 'postgres') {
        const db = await ctx.getExecutor();
        const rows = await db
          .select()
          .from(pgAppKv)
          .where(
            and(
              inArray(pgAppKv.key, cleaned),
              or(isNull(pgAppKv.expiresAt), gt(pgAppKv.expiresAt, nowMs))
            )
          );
        for (const r of rows) out[r.key] = deserializeKvValue(r.value, r.valueType);
        return out;
      }

      const db = await ctx.getExecutor();
      const rows = await db
        .select()
        .from(sqliteAppKv)
        .where(
          and(
            inArray(sqliteAppKv.key, cleaned),
            or(isNull(sqliteAppKv.expiresAt), gt(sqliteAppKv.expiresAt, nowMs))
          )
        );
      for (const r of rows) out[r.key] = deserializeKvValue(r.value, r.valueType);
      return out;
    },

    async set<T = unknown>(
      key: string,
      value: T,
      expiresAtMs: number | null = null
    ): Promise<void> {
      const cleaned = key.trim().slice(0, 160);
      if (!cleaned) return;
      const serialized = serializeKvValue(value);
      const updatedAt = monotonicNowMs();
      const expiresAt = expiresAtMs !== null && expiresAtMs !== undefined ? Math.trunc(expiresAtMs) : null;

      if (ctx.dialect === 'postgres') {
        const db = await ctx.getExecutor();
        await db
          .insert(pgAppKv)
          .values({
            key: cleaned,
            value: serialized.value,
            valueType: serialized.valueType,
            updatedAt,
            expiresAt
          })
          .onConflictDoUpdate({
            target: pgAppKv.key,
            set: {
              value: serialized.value,
              valueType: serialized.valueType,
              updatedAt,
              expiresAt
            }
          });
        return;
      }

      const db = await ctx.getExecutor();
      await db
        .insert(sqliteAppKv)
        .values({
          key: cleaned,
          value: serialized.value,
          valueType: serialized.valueType,
          updatedAt,
          expiresAt
        })
        .onConflictDoUpdate({
          target: sqliteAppKv.key,
          set: {
            value: serialized.value,
            valueType: serialized.valueType,
            updatedAt,
            expiresAt
          }
        });
    },

    async delete(key: string): Promise<boolean> {
      const cleaned = key.trim().slice(0, 160);
      if (!cleaned) return false;
      if (ctx.dialect === 'postgres') {
        const db = await ctx.getExecutor();
        const rows = await db
          .delete(pgAppKv)
          .where(eq(pgAppKv.key, cleaned))
          .returning({ key: pgAppKv.key });
        return rows.length > 0;
      }
      const db = await ctx.getExecutor();
      const rows = await db
        .delete(sqliteAppKv)
        .where(eq(sqliteAppKv.key, cleaned))
        .returning({ key: sqliteAppKv.key });
      return rows.length > 0;
    },

    async deleteExpired(nowMs: number): Promise<number> {
      if (ctx.dialect === 'postgres') {
        const db = await ctx.getExecutor();
        const rows = await db
          .delete(pgAppKv)
          .where(and(isNotNull(pgAppKv.expiresAt), lte(pgAppKv.expiresAt, nowMs)))
          .returning({ key: pgAppKv.key });
        return rows.length;
      }
      const db = await ctx.getExecutor();
      const rows = await db
        .delete(sqliteAppKv)
        .where(and(isNotNull(sqliteAppKv.expiresAt), lte(sqliteAppKv.expiresAt, nowMs)))
        .returning({ key: sqliteAppKv.key });
      return rows.length;
    }
  };
}
