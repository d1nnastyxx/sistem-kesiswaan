import { and, asc, eq, type SQL } from 'drizzle-orm';
import type { PendingMember } from '../../../types/index.js';
import type {
  PendingMemberCreateInput,
  PendingMemberFilters,
  PendingMemberPatchInput,
  PendingMemberRepository
} from '../contracts.js';
import { pgPendingMembers } from '../schema/pg.js';
import { sqlitePendingMembers } from '../schema/sqlite.js';
import type { SqlContext } from '../transaction.js';
import { msToWibFull } from '../academic-year.js';
import {
  assertValidNisn,
  MEMBER_TYPES,
  normalizePagination,
  validateEnumAllowlist
} from '../validation.js';
import { isUniqueViolationError, UniqueConstraintError } from '../errors.js';

interface RawPendingRow {
  nisn: string;
  name: string;
  kelas: string;
  type: string;
  uid: string | null;
  pinHash: string | null;
  points: number;
  inviteCode: string | null;
  registeredAt: number | null;
}

function mapPendingRow(row: RawPendingRow): PendingMember {
  return {
    nisn: String(row.nisn),
    name: row.name,
    kelas: row.kelas ?? '',
    type: row.type === 'guru' ? 'guru' : 'siswa',
    uid: row.uid ?? '',
    pinHash: row.pinHash ?? '',
    points: Number(row.points ?? 0),
    inviteCode: row.inviteCode ?? '',
    registeredAt:
      row.registeredAt !== null && row.registeredAt !== undefined
        ? msToWibFull(row.registeredAt)
        : ''
  };
}

function preparePendingValues(input: PendingMemberCreateInput) {
  const nisn = assertValidNisn(input.nisn, 'nisn');
  const type = validateEnumAllowlist(input.type ?? 'siswa', MEMBER_TYPES, 'pending.type');
  const points = Math.min(250, Math.max(0, Math.round(Number(input.points ?? 0) || 0)));
  return {
    nisn,
    name: input.name,
    kelas: input.kelas ?? '',
    type,
    uid: input.uid && input.uid.trim() ? input.uid.trim().toUpperCase() : null,
    pinHash: input.pinHash ?? null,
    points,
    inviteCode: input.inviteCode ?? null,
    registeredAt: input.registeredAt ?? Date.now()
  };
}

export function createPendingMemberRepository(ctx: SqlContext): PendingMemberRepository {
  return {
    async getByNisn(nisn: string): Promise<PendingMember | null> {
      if (!/^\d{1,18}$/.test(nisn)) return null;
      if (ctx.dialect === 'postgres') {
        const db = await ctx.getExecutor();
        const [row] = await db
          .select()
          .from(pgPendingMembers)
          .where(eq(pgPendingMembers.nisn, nisn))
          .limit(1);
        return row ? mapPendingRow(row) : null;
      }
      const db = await ctx.getExecutor();
      const [row] = await db
        .select()
        .from(sqlitePendingMembers)
        .where(eq(sqlitePendingMembers.nisn, nisn))
        .limit(1);
      return row ? mapPendingRow(row) : null;
    },

    async list(filters: PendingMemberFilters = {}): Promise<PendingMember[]> {
      const { limit, offset } = normalizePagination(filters, 1000, 2000);
      if (ctx.dialect === 'postgres') {
        const db = await ctx.getExecutor();
        const conds: SQL[] = [];
        if (filters.kelas) conds.push(eq(pgPendingMembers.kelas, filters.kelas));
        if (filters.inviteCode) conds.push(eq(pgPendingMembers.inviteCode, filters.inviteCode));
        const base = db.select().from(pgPendingMembers);
        const filtered = conds.length > 0 ? base.where(and(...conds)) : base;
        const rows = await filtered.orderBy(asc(pgPendingMembers.nisn)).limit(limit).offset(offset);
        return rows.map(mapPendingRow);
      }
      const db = await ctx.getExecutor();
      const conds: SQL[] = [];
      if (filters.kelas) conds.push(eq(sqlitePendingMembers.kelas, filters.kelas));
      if (filters.inviteCode) conds.push(eq(sqlitePendingMembers.inviteCode, filters.inviteCode));
      const base = db.select().from(sqlitePendingMembers);
      const filtered = conds.length > 0 ? base.where(and(...conds)) : base;
      const rows = await filtered
        .orderBy(asc(sqlitePendingMembers.nisn))
        .limit(limit)
        .offset(offset);
      return rows.map(mapPendingRow);
    },

    async create(member: PendingMemberCreateInput): Promise<PendingMember> {
      const vals = preparePendingValues(member);
      try {
        if (ctx.dialect === 'postgres') {
          const db = await ctx.getExecutor();
          const [row] = await db.insert(pgPendingMembers).values(vals).returning();
          return mapPendingRow(row!);
        }
        const db = await ctx.getExecutor();
        const [row] = await db.insert(sqlitePendingMembers).values(vals).returning();
        return mapPendingRow(row!);
      } catch (err) {
        if (isUniqueViolationError(err)) {
          throw new UniqueConstraintError('NISN sudah ada di antrean pending_members.', ctx.dialect, {
            cause: err
          });
        }
        throw err;
      }
    },

    async update(nisn: string, patch: PendingMemberPatchInput): Promise<PendingMember | null> {
      assertValidNisn(nisn, 'nisn');
      const setObj: Record<string, unknown> = {};
      if (patch.name !== undefined) setObj.name = patch.name;
      if (patch.kelas !== undefined) setObj.kelas = patch.kelas;
      if (patch.type !== undefined) {
        setObj.type = validateEnumAllowlist(patch.type, MEMBER_TYPES, 'pending.type');
      }
      if (patch.uid !== undefined) {
        setObj.uid = patch.uid && patch.uid.trim() ? patch.uid.trim().toUpperCase() : null;
      }
      if (patch.pinHash !== undefined) setObj.pinHash = patch.pinHash;
      if (patch.points !== undefined) {
        setObj.points = Math.min(250, Math.max(0, Math.round(Number(patch.points) || 0)));
      }
      if (patch.inviteCode !== undefined) setObj.inviteCode = patch.inviteCode;
      if (patch.registeredAt !== undefined) setObj.registeredAt = patch.registeredAt;
      if (Object.keys(setObj).length === 0) return this.getByNisn(nisn);

      if (ctx.dialect === 'postgres') {
        const db = await ctx.getExecutor();
        const [row] = await db
          .update(pgPendingMembers)
          .set(setObj)
          .where(eq(pgPendingMembers.nisn, nisn))
          .returning();
        return row ? mapPendingRow(row) : null;
      }
      const db = await ctx.getExecutor();
      const [row] = await db
        .update(sqlitePendingMembers)
        .set(setObj)
        .where(eq(sqlitePendingMembers.nisn, nisn))
        .returning();
      return row ? mapPendingRow(row) : null;
    },

    async upsert(member: PendingMemberCreateInput): Promise<PendingMember> {
      const vals = preparePendingValues(member);
      if (ctx.dialect === 'postgres') {
        const db = await ctx.getExecutor();
        const [row] = await db
          .insert(pgPendingMembers)
          .values(vals)
          .onConflictDoUpdate({
            target: pgPendingMembers.nisn,
            set: {
              name: vals.name,
              kelas: vals.kelas,
              type: vals.type,
              uid: vals.uid,
              pinHash: vals.pinHash,
              points: vals.points,
              inviteCode: vals.inviteCode,
              registeredAt: vals.registeredAt
            }
          })
          .returning();
        return mapPendingRow(row!);
      }
      const db = await ctx.getExecutor();
      const [row] = await db
        .insert(sqlitePendingMembers)
        .values(vals)
        .onConflictDoUpdate({
          target: sqlitePendingMembers.nisn,
          set: {
            name: vals.name,
            kelas: vals.kelas,
            type: vals.type,
            uid: vals.uid,
            pinHash: vals.pinHash,
            points: vals.points,
            inviteCode: vals.inviteCode,
            registeredAt: vals.registeredAt
          }
        })
        .returning();
      return mapPendingRow(row!);
    },

    async delete(nisn: string): Promise<boolean> {
      if (!/^\d{1,18}$/.test(nisn)) return false;
      if (ctx.dialect === 'postgres') {
        const db = await ctx.getExecutor();
        const rows = await db
          .delete(pgPendingMembers)
          .where(eq(pgPendingMembers.nisn, nisn))
          .returning({ nisn: pgPendingMembers.nisn });
        return rows.length > 0;
      }
      const db = await ctx.getExecutor();
      const rows = await db
        .delete(sqlitePendingMembers)
        .where(eq(sqlitePendingMembers.nisn, nisn))
        .returning({ nisn: sqlitePendingMembers.nisn });
      return rows.length > 0;
    },

    async deleteAll(): Promise<number> {
      if (ctx.dialect === 'postgres') {
        const db = await ctx.getExecutor();
        const rows = await db.delete(pgPendingMembers).returning({ nisn: pgPendingMembers.nisn });
        return rows.length;
      }
      const db = await ctx.getExecutor();
      const rows = await db
        .delete(sqlitePendingMembers)
        .returning({ nisn: sqlitePendingMembers.nisn });
      return rows.length;
    }
  };
}
