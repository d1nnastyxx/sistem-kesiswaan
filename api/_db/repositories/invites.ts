import { and, desc, eq, gt, lt, sql } from 'drizzle-orm';
import type { RegistrationInvite } from '../../../types/index.js';
import type { InviteCreateInput, InvitePatchInput, InviteRepository } from '../contracts.js';
import { pgInvites } from '../schema/pg.js';
import { sqliteInvites } from '../schema/sqlite.js';
import type { SqlContext } from '../transaction.js';

interface RawInviteRow {
  code: string;
  kelas: string;
  quota: number;
  used: number;
  active: boolean;
  createdAtMs: number;
  expiresAt: number;
  createdBy: string;
}

function mapInviteRow(row: RawInviteRow): RegistrationInvite {
  return {
    code: row.code,
    kelas: row.kelas,
    quota: Number(row.quota),
    used: Number(row.used),
    active: Boolean(row.active),
    createdAtMs: Number(row.createdAtMs),
    expiresAt: Number(row.expiresAt),
    createdBy: row.createdBy
  };
}

function prepareInviteValues(input: InviteCreateInput) {
  return {
    code: input.code.trim().toUpperCase(),
    kelas: input.kelas,
    quota: Math.max(0, Math.trunc(input.quota)),
    used: Math.max(0, Math.trunc(input.used ?? 0)),
    active: input.active !== false,
    createdAtMs: Math.trunc(input.createdAtMs),
    expiresAt: Math.trunc(input.expiresAt),
    createdBy: input.createdBy
  };
}

export function createInviteRepository(ctx: SqlContext): InviteRepository {
  return {
    async getByCode(code: string): Promise<RegistrationInvite | null> {
      const normalized = code.trim().toUpperCase();
      if (!normalized) return null;
      if (ctx.dialect === 'postgres') {
        const db = await ctx.getExecutor();
        const [row] = await db
          .select()
          .from(pgInvites)
          .where(eq(pgInvites.code, normalized))
          .limit(1);
        return row ? mapInviteRow(row) : null;
      }
      const db = await ctx.getExecutor();
      const [row] = await db
        .select()
        .from(sqliteInvites)
        .where(eq(sqliteInvites.code, normalized))
        .limit(1);
      return row ? mapInviteRow(row) : null;
    },

    async list(): Promise<RegistrationInvite[]> {
      if (ctx.dialect === 'postgres') {
        const db = await ctx.getExecutor();
        const rows = await db.select().from(pgInvites).orderBy(desc(pgInvites.createdAtMs));
        return rows.map(mapInviteRow);
      }
      const db = await ctx.getExecutor();
      const rows = await db.select().from(sqliteInvites).orderBy(desc(sqliteInvites.createdAtMs));
      return rows.map(mapInviteRow);
    },

    async create(invite: InviteCreateInput): Promise<RegistrationInvite> {
      const vals = prepareInviteValues(invite);
      if (ctx.dialect === 'postgres') {
        const db = await ctx.getExecutor();
        const [row] = await db.insert(pgInvites).values(vals).returning();
        return mapInviteRow(row!);
      }
      const db = await ctx.getExecutor();
      const [row] = await db.insert(sqliteInvites).values(vals).returning();
      return mapInviteRow(row!);
    },

    async update(code: string, patch: InvitePatchInput): Promise<RegistrationInvite | null> {
      const normalized = code.trim().toUpperCase();
      if (!normalized) return null;
      const setObj: Record<string, unknown> = {};
      if (patch.kelas !== undefined) setObj.kelas = patch.kelas;
      if (patch.quota !== undefined) setObj.quota = Math.max(0, Math.trunc(patch.quota));
      if (patch.used !== undefined) setObj.used = Math.max(0, Math.trunc(patch.used));
      if (patch.active !== undefined) setObj.active = Boolean(patch.active);
      if (patch.expiresAt !== undefined) setObj.expiresAt = Math.trunc(patch.expiresAt);
      if (Object.keys(setObj).length === 0) return this.getByCode(normalized);

      if (ctx.dialect === 'postgres') {
        const db = await ctx.getExecutor();
        const [row] = await db
          .update(pgInvites)
          .set(setObj)
          .where(eq(pgInvites.code, normalized))
          .returning();
        return row ? mapInviteRow(row) : null;
      }
      const db = await ctx.getExecutor();
      const [row] = await db
        .update(sqliteInvites)
        .set(setObj)
        .where(eq(sqliteInvites.code, normalized))
        .returning();
      return row ? mapInviteRow(row) : null;
    },

    async upsert(invite: InviteCreateInput): Promise<RegistrationInvite> {
      const vals = prepareInviteValues(invite);
      if (ctx.dialect === 'postgres') {
        const db = await ctx.getExecutor();
        const [row] = await db
          .insert(pgInvites)
          .values(vals)
          .onConflictDoUpdate({
            target: pgInvites.code,
            set: {
              kelas: vals.kelas,
              quota: vals.quota,
              used: vals.used,
              active: vals.active,
              createdAtMs: vals.createdAtMs,
              expiresAt: vals.expiresAt,
              createdBy: vals.createdBy
            }
          })
          .returning();
        return mapInviteRow(row!);
      }
      const db = await ctx.getExecutor();
      const [row] = await db
        .insert(sqliteInvites)
        .values(vals)
        .onConflictDoUpdate({
          target: sqliteInvites.code,
          set: {
            kelas: vals.kelas,
            quota: vals.quota,
            used: vals.used,
            active: vals.active,
            createdAtMs: vals.createdAtMs,
            expiresAt: vals.expiresAt,
            createdBy: vals.createdBy
          }
        })
        .returning();
      return mapInviteRow(row!);
    },

    async deleteAll(): Promise<number> {
      if (ctx.dialect === 'postgres') {
        const db = await ctx.getExecutor();
        const rows = await db.delete(pgInvites).returning({ code: pgInvites.code });
        return rows.length;
      }
      const db = await ctx.getExecutor();
      const rows = await db.delete(sqliteInvites).returning({ code: sqliteInvites.code });
      return rows.length;
    },

    /**
     * Konsumsi kuota pendaftaran secara ATOMIK dengan conditional SQL UPDATE:
     * UPDATE invites SET used = used + 1
     * WHERE code = $1 AND active = TRUE AND expires_at > $2 AND used < quota
     * RETURNING *;
     */
    async consumeQuotaAtomically(code: string, nowMs: number): Promise<RegistrationInvite | null> {
      const normalized = code.trim().toUpperCase();
      if (!normalized) return null;
      if (ctx.dialect === 'postgres') {
        const db = await ctx.getExecutor();
        const [row] = await db
          .update(pgInvites)
          .set({ used: sql`${pgInvites.used} + 1` })
          .where(
            and(
              eq(pgInvites.code, normalized),
              eq(pgInvites.active, true),
              gt(pgInvites.expiresAt, nowMs),
              lt(pgInvites.used, pgInvites.quota)
            )
          )
          .returning();
        return row ? mapInviteRow(row) : null;
      }

      const db = await ctx.getExecutor();
      const [row] = await db
        .update(sqliteInvites)
        .set({ used: sql`${sqliteInvites.used} + 1` })
        .where(
          and(
            eq(sqliteInvites.code, normalized),
            eq(sqliteInvites.active, true),
            gt(sqliteInvites.expiresAt, nowMs),
            lt(sqliteInvites.used, sqliteInvites.quota)
          )
        )
        .returning();
      return row ? mapInviteRow(row) : null;
    }
  };
}
