import { and, eq, gt, lte } from 'drizzle-orm';
import type { IdempotencyRepository, IdempotencyRow, IdempotencyStatus } from '../contracts.js';
import { pgIdempotencyTx } from '../schema/pg.js';
import { sqliteIdempotencyTx } from '../schema/sqlite.js';
import type { SqlContext } from '../transaction.js';

interface RawIdempotencyRow {
  txId: string;
  status: string;
  responseJson: string | null;
  expiresAt: number;
}

function mapIdempotencyRow(row: RawIdempotencyRow): IdempotencyRow {
  return {
    txId: row.txId,
    status: row.status as IdempotencyStatus,
    responseJson: row.responseJson ?? null,
    expiresAt: Number(row.expiresAt)
  };
}

export function createIdempotencyRepository(ctx: SqlContext): IdempotencyRepository {
  return {
    async getByTxId(txId: string, nowMs: number = Date.now()): Promise<IdempotencyRow | null> {
      const cleaned = txId.trim().slice(0, 64);
      if (!cleaned) return null;
      if (ctx.dialect === 'postgres') {
        const db = await ctx.getExecutor();
        const [row] = await db
          .select()
          .from(pgIdempotencyTx)
          .where(and(eq(pgIdempotencyTx.txId, cleaned), gt(pgIdempotencyTx.expiresAt, nowMs)))
          .limit(1);
        return row ? mapIdempotencyRow(row) : null;
      }
      const db = await ctx.getExecutor();
      const [row] = await db
        .select()
        .from(sqliteIdempotencyTx)
        .where(and(eq(sqliteIdempotencyTx.txId, cleaned), gt(sqliteIdempotencyTx.expiresAt, nowMs)))
        .limit(1);
      return row ? mapIdempotencyRow(row) : null;
    },

    async createPending(
      txId: string,
      expiresAtMs: number,
      nowMs: number = Date.now()
    ): Promise<boolean> {
      const cleaned = txId.trim().slice(0, 64);
      if (!cleaned) return false;
      const exp = Math.trunc(expiresAtMs);

      if (ctx.dialect === 'postgres') {
        const db = await ctx.getExecutor();
        await db
          .delete(pgIdempotencyTx)
          .where(and(eq(pgIdempotencyTx.txId, cleaned), lte(pgIdempotencyTx.expiresAt, nowMs)));

        const rows = await db
          .insert(pgIdempotencyTx)
          .values({
            txId: cleaned,
            status: 'pending',
            responseJson: null,
            expiresAt: exp
          })
          .onConflictDoNothing({ target: pgIdempotencyTx.txId })
          .returning({ txId: pgIdempotencyTx.txId });
        return rows.length > 0;
      }

      const db = await ctx.getExecutor();
      await db
        .delete(sqliteIdempotencyTx)
        .where(and(eq(sqliteIdempotencyTx.txId, cleaned), lte(sqliteIdempotencyTx.expiresAt, nowMs)));

      const rows = await db
        .insert(sqliteIdempotencyTx)
        .values({
          txId: cleaned,
          status: 'pending',
          responseJson: null,
          expiresAt: exp
        })
        .onConflictDoNothing({ target: sqliteIdempotencyTx.txId })
        .returning({ txId: sqliteIdempotencyTx.txId });
      return rows.length > 0;
    },

    async complete(txId: string, responseJson: string, expiresAtMs: number): Promise<void> {
      const cleaned = txId.trim().slice(0, 64);
      if (!cleaned) return;
      const exp = Math.trunc(expiresAtMs);
      if (ctx.dialect === 'postgres') {
        const db = await ctx.getExecutor();
        await db
          .insert(pgIdempotencyTx)
          .values({
            txId: cleaned,
            status: 'done',
            responseJson,
            expiresAt: exp
          })
          .onConflictDoUpdate({
            target: pgIdempotencyTx.txId,
            set: {
              status: 'done',
              responseJson,
              expiresAt: exp
            }
          });
        return;
      }

      const db = await ctx.getExecutor();
      await db
        .insert(sqliteIdempotencyTx)
        .values({
          txId: cleaned,
          status: 'done',
          responseJson,
          expiresAt: exp
        })
        .onConflictDoUpdate({
          target: sqliteIdempotencyTx.txId,
          set: {
            status: 'done',
            responseJson,
            expiresAt: exp
          }
        });
    },

    async deleteByTxId(txId: string): Promise<boolean> {
      const cleaned = txId.trim().slice(0, 64);
      if (!cleaned) return false;
      if (ctx.dialect === 'postgres') {
        const db = await ctx.getExecutor();
        const rows = await db
          .delete(pgIdempotencyTx)
          .where(eq(pgIdempotencyTx.txId, cleaned))
          .returning({ txId: pgIdempotencyTx.txId });
        return rows.length > 0;
      }
      const db = await ctx.getExecutor();
      const rows = await db
        .delete(sqliteIdempotencyTx)
        .where(eq(sqliteIdempotencyTx.txId, cleaned))
        .returning({ txId: sqliteIdempotencyTx.txId });
      return rows.length > 0;
    },

    async deleteExpired(nowMs: number): Promise<number> {
      if (ctx.dialect === 'postgres') {
        const db = await ctx.getExecutor();
        const rows = await db
          .delete(pgIdempotencyTx)
          .where(lte(pgIdempotencyTx.expiresAt, nowMs))
          .returning({ txId: pgIdempotencyTx.txId });
        return rows.length;
      }
      const db = await ctx.getExecutor();
      const rows = await db
        .delete(sqliteIdempotencyTx)
        .where(lte(sqliteIdempotencyTx.expiresAt, nowMs))
        .returning({ txId: sqliteIdempotencyTx.txId });
      return rows.length;
    }
  };
}
