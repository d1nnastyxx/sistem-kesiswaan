import { and, asc, desc, eq, isNotNull, ne, sql, type SQL } from 'drizzle-orm';
import type { Member, MemberType } from '../../../types/index.js';
import type {
  MemberCreateInput,
  MemberListFilters,
  MemberPatchInput,
  MemberRepository,
  MemberSortField,
  MemberSummary
} from '../contracts.js';
import { pgMembers } from '../schema/pg.js';
import { sqliteMembers } from '../schema/sqlite.js';
import type { SqlContext } from '../transaction.js';
import { monotonicNowMs, msToWibFull } from '../academic-year.js';
import {
  assertValidNisn,
  MEMBER_SORT_FIELDS,
  MEMBER_TYPES,
  normalizePagination,
  resolveAllowedSortKey,
  SORT_DIRECTIONS,
  validateEnumAllowlist
} from '../validation.js';
import { isUniqueViolationError, UniqueConstraintError } from '../errors.js';

function normalizeUid(uid: string | null | undefined): string | null {
  if (!uid) return null;
  const cleaned = uid.trim().toUpperCase().slice(0, 32);
  return cleaned ? cleaned : null;
}

function clampMemberPoints(points: number | undefined): number {
  const n = Number(points ?? 0);
  if (!Number.isFinite(n)) return 0;
  return Math.min(250, Math.max(0, Math.round(n)));
}

interface RawMemberRow {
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

function mapMemberRow(row: RawMemberRow): Member {
  const member: Member = {
    nisn: String(row.nisn),
    name: row.name,
    kelas: row.kelas ?? '',
    type: row.type === 'guru' ? 'guru' : 'siswa',
    uid: row.uid ?? '',
    pinHash: row.pinHash ?? '',
    points: Number(row.points ?? 0)
  };
  if (row.inviteCode) member.inviteCode = row.inviteCode;
  if (row.registeredAt !== null && row.registeredAt !== undefined) {
    member.registeredAt = msToWibFull(row.registeredAt);
  }
  return member;
}

function mapMemberSummary(row: RawMemberRow): MemberSummary {
  return {
    nisn: String(row.nisn),
    name: row.name,
    kelas: row.kelas ?? '',
    type: row.type === 'guru' ? 'guru' : 'siswa',
    uid: row.uid ?? '',
    points: Number(row.points ?? 0)
  };
}

function prepareCreateValues(input: MemberCreateInput): {
  nisn: string;
  name: string;
  kelas: string;
  type: MemberType;
  uid: string | null;
  pinHash: string | null;
  points: number;
  inviteCode: string | null;
  registeredAt: number | null;
  createdAt: number;
  updatedAt: number;
} {
  const nisn = assertValidNisn(input.nisn, 'nisn');
  const type = validateEnumAllowlist(input.type ?? 'siswa', MEMBER_TYPES, 'member.type');
  const now = monotonicNowMs();
  return {
    nisn,
    name: input.name,
    kelas: input.kelas ?? '',
    type,
    uid: normalizeUid(input.uid),
    pinHash: input.pinHash ?? null,
    points: clampMemberPoints(input.points),
    inviteCode: input.inviteCode ?? null,
    registeredAt: input.registeredAt ?? null,
    createdAt: input.createdAt ?? now,
    updatedAt: input.updatedAt ?? now
  };
}

export function createMemberRepository(ctx: SqlContext): MemberRepository {
  return {
    async getByNisn(nisn: string): Promise<Member | null> {
      if (!/^\d{1,18}$/.test(nisn)) return null;
      if (ctx.dialect === 'postgres') {
        const db = await ctx.getExecutor();
        const [row] = await db.select().from(pgMembers).where(eq(pgMembers.nisn, nisn)).limit(1);
        return row ? mapMemberRow(row) : null;
      }
      const db = await ctx.getExecutor();
      const [row] = await db
        .select()
        .from(sqliteMembers)
        .where(eq(sqliteMembers.nisn, nisn))
        .limit(1);
      return row ? mapMemberRow(row) : null;
    },

    async getByUid(uid: string): Promise<Member | null> {
      const normalized = normalizeUid(uid);
      if (!normalized) return null;
      if (ctx.dialect === 'postgres') {
        const db = await ctx.getExecutor();
        const [row] = await db
          .select()
          .from(pgMembers)
          .where(eq(pgMembers.uid, normalized))
          .limit(1);
        return row ? mapMemberRow(row) : null;
      }
      const db = await ctx.getExecutor();
      const [row] = await db
        .select()
        .from(sqliteMembers)
        .where(eq(sqliteMembers.uid, normalized))
        .limit(1);
      return row ? mapMemberRow(row) : null;
    },

    async findSummaryByUid(uid: string): Promise<MemberSummary | null> {
      const normalized = normalizeUid(uid);
      if (!normalized) return null;
      if (ctx.dialect === 'postgres') {
        const db = await ctx.getExecutor();
        const [row] = await db
          .select({
            nisn: pgMembers.nisn,
            name: pgMembers.name,
            kelas: pgMembers.kelas,
            type: pgMembers.type,
            uid: pgMembers.uid,
            pinHash: pgMembers.pinHash,
            points: pgMembers.points,
            inviteCode: pgMembers.inviteCode,
            registeredAt: pgMembers.registeredAt
          })
          .from(pgMembers)
          .where(eq(pgMembers.uid, normalized))
          .limit(1);
        return row ? mapMemberSummary(row) : null;
      }
      const db = await ctx.getExecutor();
      const [row] = await db
        .select({
          nisn: sqliteMembers.nisn,
          name: sqliteMembers.name,
          kelas: sqliteMembers.kelas,
          type: sqliteMembers.type,
          uid: sqliteMembers.uid,
          pinHash: sqliteMembers.pinHash,
          points: sqliteMembers.points,
          inviteCode: sqliteMembers.inviteCode,
          registeredAt: sqliteMembers.registeredAt
        })
        .from(sqliteMembers)
        .where(eq(sqliteMembers.uid, normalized))
        .limit(1);
      return row ? mapMemberSummary(row) : null;
    },

    async list(filters: MemberListFilters = {}): Promise<Member[]> {
      const { limit, offset } = normalizePagination(filters, 2000, 5000);
      const sortBy: MemberSortField = resolveAllowedSortKey(
        filters.sortBy,
        MEMBER_SORT_FIELDS,
        'kelas'
      );
      const sortDir = resolveAllowedSortKey(filters.sortDir, SORT_DIRECTIONS, 'asc');
      const dirFn = sortDir === 'desc' ? desc : asc;

      if (ctx.dialect === 'postgres') {
        const db = await ctx.getExecutor();
        const conditions: SQL[] = [];
        if (filters.kelas) conditions.push(eq(pgMembers.kelas, filters.kelas));
        if (filters.type) {
          conditions.push(eq(pgMembers.type, validateEnumAllowlist(filters.type, MEMBER_TYPES, 'type')));
        }
        if (filters.excludeType) {
          conditions.push(
            ne(pgMembers.type, validateEnumAllowlist(filters.excludeType, MEMBER_TYPES, 'excludeType'))
          );
        }
        if (filters.hasUid) conditions.push(isNotNull(pgMembers.uid));
        if (filters.search && filters.search.trim()) {
          const pattern = `%${filters.search.trim().toLowerCase()}%`;
          conditions.push(
            sql`(lower(${pgMembers.name}) LIKE ${pattern} OR lower(${pgMembers.nisn}) LIKE ${pattern})`
          );
        }

        const sortColumns = {
          nisn: pgMembers.nisn,
          name: pgMembers.name,
          kelas: pgMembers.kelas,
          points: pgMembers.points
        } as const;

        const orderByExprs =
          sortBy === 'kelas'
            ? [dirFn(pgMembers.kelas), asc(pgMembers.name)]
            : [dirFn(sortColumns[sortBy]), asc(pgMembers.nisn)];

        const base = db.select().from(pgMembers);
        const filtered = conditions.length > 0 ? base.where(and(...conditions)) : base;
        const rows = await filtered.orderBy(...orderByExprs).limit(limit).offset(offset);
        return rows.map(mapMemberRow);
      }

      const db = await ctx.getExecutor();
      const conditions: SQL[] = [];
      if (filters.kelas) conditions.push(eq(sqliteMembers.kelas, filters.kelas));
      if (filters.type) {
        conditions.push(
          eq(sqliteMembers.type, validateEnumAllowlist(filters.type, MEMBER_TYPES, 'type'))
        );
      }
      if (filters.excludeType) {
        conditions.push(
          ne(
            sqliteMembers.type,
            validateEnumAllowlist(filters.excludeType, MEMBER_TYPES, 'excludeType')
          )
        );
      }
      if (filters.hasUid) conditions.push(isNotNull(sqliteMembers.uid));
      if (filters.search && filters.search.trim()) {
        const pattern = `%${filters.search.trim().toLowerCase()}%`;
        conditions.push(
          sql`(lower(${sqliteMembers.name}) LIKE ${pattern} OR lower(${sqliteMembers.nisn}) LIKE ${pattern})`
        );
      }

      const sortColumns = {
        nisn: sqliteMembers.nisn,
        name: sqliteMembers.name,
        kelas: sqliteMembers.kelas,
        points: sqliteMembers.points
      } as const;

      const orderByExprs =
        sortBy === 'kelas'
          ? [dirFn(sqliteMembers.kelas), asc(sqliteMembers.name)]
          : [dirFn(sortColumns[sortBy]), asc(sqliteMembers.nisn)];

      const base = db.select().from(sqliteMembers);
      const filtered = conditions.length > 0 ? base.where(and(...conditions)) : base;
      const rows = await filtered.orderBy(...orderByExprs).limit(limit).offset(offset);
      return rows.map(mapMemberRow);
    },

    async create(member: MemberCreateInput): Promise<Member> {
      const vals = prepareCreateValues(member);
      try {
        if (ctx.dialect === 'postgres') {
          const db = await ctx.getExecutor();
          const [row] = await db.insert(pgMembers).values(vals).returning();
          return mapMemberRow(row!);
        }
        const db = await ctx.getExecutor();
        const [row] = await db.insert(sqliteMembers).values(vals).returning();
        return mapMemberRow(row!);
      } catch (err) {
        if (isUniqueViolationError(err)) {
          throw new UniqueConstraintError('Duplikasi NISN atau UID kartu pada tabel members.', ctx.dialect, {
            cause: err
          });
        }
        throw err;
      }
    },

    async update(nisn: string, patch: MemberPatchInput): Promise<Member | null> {
      assertValidNisn(nisn, 'nisn');
      const now = patch.updatedAt ?? monotonicNowMs();
      const setObj: Record<string, unknown> = { updatedAt: now };
      if (patch.name !== undefined) setObj.name = patch.name;
      if (patch.kelas !== undefined) setObj.kelas = patch.kelas;
      if (patch.type !== undefined) {
        setObj.type = validateEnumAllowlist(patch.type, MEMBER_TYPES, 'member.type');
      }
      if (patch.uid !== undefined) setObj.uid = normalizeUid(patch.uid);
      if (patch.pinHash !== undefined) setObj.pinHash = patch.pinHash;
      if (patch.points !== undefined) setObj.points = clampMemberPoints(patch.points);
      if (patch.inviteCode !== undefined) setObj.inviteCode = patch.inviteCode;
      if (patch.registeredAt !== undefined) setObj.registeredAt = patch.registeredAt;

      try {
        if (ctx.dialect === 'postgres') {
          const db = await ctx.getExecutor();
          const [row] = await db
            .update(pgMembers)
            .set(setObj)
            .where(eq(pgMembers.nisn, nisn))
            .returning();
          return row ? mapMemberRow(row) : null;
        }
        const db = await ctx.getExecutor();
        const [row] = await db
          .update(sqliteMembers)
          .set(setObj)
          .where(eq(sqliteMembers.nisn, nisn))
          .returning();
        return row ? mapMemberRow(row) : null;
      } catch (err) {
        if (isUniqueViolationError(err)) {
          throw new UniqueConstraintError('UID kartu sudah dipakai anggota lain.', ctx.dialect, {
            cause: err
          });
        }
        throw err;
      }
    },

    async upsert(member: MemberCreateInput): Promise<Member> {
      const vals = prepareCreateValues(member);
      try {
        if (ctx.dialect === 'postgres') {
          const db = await ctx.getExecutor();
          const [row] = await db
            .insert(pgMembers)
            .values(vals)
            .onConflictDoUpdate({
              target: pgMembers.nisn,
              set: {
                name: vals.name,
                kelas: vals.kelas,
                type: vals.type,
                uid: vals.uid,
                pinHash: vals.pinHash,
                points: vals.points,
                inviteCode: vals.inviteCode,
                registeredAt: vals.registeredAt,
                updatedAt: vals.updatedAt
              }
            })
            .returning();
          return mapMemberRow(row!);
        }
        const db = await ctx.getExecutor();
        const [row] = await db
          .insert(sqliteMembers)
          .values(vals)
          .onConflictDoUpdate({
            target: sqliteMembers.nisn,
            set: {
              name: vals.name,
              kelas: vals.kelas,
              type: vals.type,
              uid: vals.uid,
              pinHash: vals.pinHash,
              points: vals.points,
              inviteCode: vals.inviteCode,
              registeredAt: vals.registeredAt,
              updatedAt: vals.updatedAt
            }
          })
          .returning();
        return mapMemberRow(row!);
      } catch (err) {
        if (isUniqueViolationError(err)) {
          throw new UniqueConstraintError('UID kartu sudah dipakai anggota lain.', ctx.dialect, {
            cause: err
          });
        }
        throw err;
      }
    },

    async delete(nisn: string): Promise<boolean> {
      if (!/^\d{1,18}$/.test(nisn)) return false;
      if (ctx.dialect === 'postgres') {
        const db = await ctx.getExecutor();
        const rows = await db
          .delete(pgMembers)
          .where(eq(pgMembers.nisn, nisn))
          .returning({ nisn: pgMembers.nisn });
        return rows.length > 0;
      }
      const db = await ctx.getExecutor();
      const rows = await db
        .delete(sqliteMembers)
        .where(eq(sqliteMembers.nisn, nisn))
        .returning({ nisn: sqliteMembers.nisn });
      return rows.length > 0;
    },

    async deleteAll(): Promise<number> {
      if (ctx.dialect === 'postgres') {
        const db = await ctx.getExecutor();
        const rows = await db.delete(pgMembers).returning({ nisn: pgMembers.nisn });
        return rows.length;
      }
      const db = await ctx.getExecutor();
      const rows = await db.delete(sqliteMembers).returning({ nisn: sqliteMembers.nisn });
      return rows.length;
    },

    async bulkImport(membersList: MemberCreateInput[]): Promise<number> {
      if (membersList.length === 0) return 0;
      let count = 0;
      for (const item of membersList) {
        await this.upsert(item);
        count++;
      }
      return count;
    },

    async adjustPointsAtomically(
      nisn: string,
      delta: number,
      maxPoints: number
    ): Promise<number | null> {
      assertValidNisn(nisn, 'nisn');
      const intDelta = Math.trunc(delta);
      const cap = Math.max(0, Math.min(250, Math.trunc(maxPoints)));
      const now = monotonicNowMs();

      if (ctx.dialect === 'postgres') {
        const db = await ctx.getExecutor();
        const [row] = await db
          .update(pgMembers)
          .set({
            points: sql`LEAST(${cap}, GREATEST(0, ${pgMembers.points} + ${intDelta}))`,
            updatedAt: now
          })
          .where(eq(pgMembers.nisn, nisn))
          .returning({ points: pgMembers.points });
        return row ? Number(row.points) : null;
      }

      const db = await ctx.getExecutor();
      const [row] = await db
        .update(sqliteMembers)
        .set({
          points: sql`MIN(${cap}, MAX(0, ${sqliteMembers.points} + ${intDelta}))`,
          updatedAt: now
        })
        .where(eq(sqliteMembers.nisn, nisn))
        .returning({ points: sqliteMembers.points });
      return row ? Number(row.points) : null;
    },

    async resetAllPoints(): Promise<number> {
      const now = monotonicNowMs();
      if (ctx.dialect === 'postgres') {
        const db = await ctx.getExecutor();
        const rows = await db
          .update(pgMembers)
          .set({ points: 0, updatedAt: now })
          .returning({ nisn: pgMembers.nisn });
        return rows.length;
      }
      const db = await ctx.getExecutor();
      const rows = await db
        .update(sqliteMembers)
        .set({ points: 0, updatedAt: now })
        .returning({ nisn: sqliteMembers.nisn });
      return rows.length;
    }
  };
}
