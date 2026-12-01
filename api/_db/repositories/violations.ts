import { and, desc, eq, sql, type SQL } from 'drizzle-orm';
import type {
  ViolationEntryType,
  ViolationRecord,
  ViolationStatus
} from '../../../types/index.js';
import type {
  ViolationCreateInput,
  ViolationListFilters,
  ViolationRepository,
  ViolationReviewResult
} from '../contracts.js';
import { pgMembers, pgViolations } from '../schema/pg.js';
import { sqliteMembers, sqliteViolations } from '../schema/sqlite.js';
import type { SqlContext } from '../transaction.js';
import { monotonicNowMs, msToWibFull, resolveAcademicYear } from '../academic-year.js';
import {
  assertValidNisn,
  normalizePagination,
  validateEnumAllowlist,
  VIOLATION_STATUSES,
  VIOLATION_TYPES
} from '../validation.js';

interface RawViolationRow {
  id: string;
  type: string;
  nisn: string;
  academicYear: string;
  name: string;
  kelas: string;
  ruleTitle: string;
  points: number;
  notes: string | null;
  status: string;
  submittedBy: string;
  reviewedBy: string | null;
  reviewedAt: number | null;
  createdAt: number;
}

function mapViolationRow(row: RawViolationRow): ViolationRecord {
  const rec: ViolationRecord = {
    id: row.id,
    type: row.type as ViolationEntryType,
    nisn: String(row.nisn),
    name: row.name,
    kelas: row.kelas ?? '',
    ruleTitle: row.ruleTitle,
    points: Number(row.points),
    notes: row.notes ?? '',
    status: row.status as ViolationStatus,
    submittedBy: row.submittedBy,
    reviewedBy: row.reviewedBy ?? '',
    createdAt: msToWibFull(Number(row.createdAt))
  };
  if (row.reviewedAt !== null && row.reviewedAt !== undefined) {
    rec.reviewedAt = msToWibFull(Number(row.reviewedAt));
  }
  return rec;
}

function prepareViolationValues(input: ViolationCreateInput) {
  const nisn = assertValidNisn(input.nisn, 'violation.nisn');
  const type = validateEnumAllowlist(input.type, VIOLATION_TYPES, 'violation.type');
  const status = validateEnumAllowlist(input.status, VIOLATION_STATUSES, 'violation.status');
  const createdAt = input.createdAt ?? monotonicNowMs();
  const academicYear = input.academicYear || resolveAcademicYear({ nowMs: createdAt });
  return {
    id: input.id,
    type,
    nisn,
    academicYear,
    name: input.name,
    kelas: input.kelas ?? '',
    ruleTitle: input.ruleTitle,
    points: Math.trunc(input.points),
    notes: input.notes ?? '',
    status,
    submittedBy: input.submittedBy,
    reviewedBy: input.reviewedBy ?? '',
    reviewedAt: input.reviewedAt ?? null,
    createdAt
  };
}

export function createViolationRepository(ctx: SqlContext): ViolationRepository {
  return {
    async getById(id: string): Promise<ViolationRecord | null> {
      const cleaned = id.trim();
      if (!cleaned) return null;
      if (ctx.dialect === 'postgres') {
        const db = await ctx.getExecutor();
        const [row] = await db
          .select()
          .from(pgViolations)
          .where(eq(pgViolations.id, cleaned))
          .limit(1);
        return row ? mapViolationRow(row) : null;
      }
      const db = await ctx.getExecutor();
      const [row] = await db
        .select()
        .from(sqliteViolations)
        .where(eq(sqliteViolations.id, cleaned))
        .limit(1);
      return row ? mapViolationRow(row) : null;
    },

    async list(filters: ViolationListFilters = {}): Promise<ViolationRecord[]> {
      const { limit, offset } = normalizePagination(filters, 500, 2000);
      if (ctx.dialect === 'postgres') {
        const db = await ctx.getExecutor();
        const conds: SQL[] = [];
        if (filters.nisn) conds.push(eq(pgViolations.nisn, assertValidNisn(filters.nisn, 'nisn')));
        if (filters.status) {
          conds.push(
            eq(
              pgViolations.status,
              validateEnumAllowlist(filters.status, VIOLATION_STATUSES, 'status')
            )
          );
        }
        if (filters.type) {
          conds.push(
            eq(pgViolations.type, validateEnumAllowlist(filters.type, VIOLATION_TYPES, 'type'))
          );
        }
        if (filters.academicYear) {
          conds.push(eq(pgViolations.academicYear, filters.academicYear));
        }
        const base = db.select().from(pgViolations);
        const filtered = conds.length > 0 ? base.where(and(...conds)) : base;
        const rows = await filtered
          .orderBy(desc(pgViolations.createdAt), desc(pgViolations.id))
          .limit(limit)
          .offset(offset);
        return rows.map(mapViolationRow);
      }

      const db = await ctx.getExecutor();
      const conds: SQL[] = [];
      if (filters.nisn) {
        conds.push(eq(sqliteViolations.nisn, assertValidNisn(filters.nisn, 'nisn')));
      }
      if (filters.status) {
        conds.push(
          eq(
            sqliteViolations.status,
            validateEnumAllowlist(filters.status, VIOLATION_STATUSES, 'status')
          )
        );
      }
      if (filters.type) {
        conds.push(
          eq(sqliteViolations.type, validateEnumAllowlist(filters.type, VIOLATION_TYPES, 'type'))
        );
      }
      if (filters.academicYear) {
        conds.push(eq(sqliteViolations.academicYear, filters.academicYear));
      }
      const base = db.select().from(sqliteViolations);
      const filtered = conds.length > 0 ? base.where(and(...conds)) : base;
      const rows = await filtered
        .orderBy(desc(sqliteViolations.createdAt), desc(sqliteViolations.id))
        .limit(limit)
        .offset(offset);
      return rows.map(mapViolationRow);
    },

    async create(violation: ViolationCreateInput): Promise<ViolationRecord> {
      const vals = prepareViolationValues(violation);
      if (ctx.dialect === 'postgres') {
        const db = await ctx.getExecutor();
        const [row] = await db.insert(pgViolations).values(vals).returning();
        return mapViolationRow(row!);
      }
      const db = await ctx.getExecutor();
      const [row] = await db.insert(sqliteViolations).values(vals).returning();
      return mapViolationRow(row!);
    },

    /**
     * Review pelanggaran secara ATOMIK (dipanggil di dalam transaksi SQL):
     * 1. Conditional UPDATE WHERE id = $1 AND status = 'pending' RETURNING *
     * 2. Jika decision === 'approved', perbarui poin siswa secara atomik dengan clamp 0..maxPoints
     */
    async reviewAtomically(
      id: string,
      decision: Exclude<ViolationStatus, 'pending'>,
      reviewer: string,
      reviewedAtMs: number,
      maxPoints: number
    ): Promise<ViolationReviewResult> {
      const validDecision = validateEnumAllowlist(
        decision,
        ['approved', 'rejected'] as const,
        'decision'
      );
      const cap = Math.max(0, Math.min(250, Math.trunc(maxPoints)));

      if (ctx.dialect === 'postgres') {
        const db = await ctx.getExecutor();
        const [updated] = await db
          .update(pgViolations)
          .set({
            status: validDecision,
            reviewedBy: reviewer,
            reviewedAt: reviewedAtMs
          })
          .where(and(eq(pgViolations.id, id), eq(pgViolations.status, 'pending')))
          .returning();

        if (!updated) {
          return { updated: false, violation: null, nextPoints: null };
        }

        let nextPoints: number | null = null;
        if (validDecision === 'approved') {
          const delta = Math.trunc(Number(updated.points || 0));
          const [memberRow] = await db
            .update(pgMembers)
            .set({
              points: sql`LEAST(${cap}, GREATEST(0, ${pgMembers.points} + ${delta}))`,
              updatedAt: reviewedAtMs
            })
            .where(eq(pgMembers.nisn, updated.nisn))
            .returning({ points: pgMembers.points });
          nextPoints = memberRow ? Number(memberRow.points) : null;
        }

        return { updated: true, violation: mapViolationRow(updated), nextPoints };
      }

      const db = await ctx.getExecutor();
      const [updated] = await db
        .update(sqliteViolations)
        .set({
          status: validDecision,
          reviewedBy: reviewer,
          reviewedAt: reviewedAtMs
        })
        .where(and(eq(sqliteViolations.id, id), eq(sqliteViolations.status, 'pending')))
        .returning();

      if (!updated) {
        return { updated: false, violation: null, nextPoints: null };
      }

      let nextPoints: number | null = null;
      if (validDecision === 'approved') {
        const delta = Math.trunc(Number(updated.points || 0));
        const [memberRow] = await db
          .update(sqliteMembers)
          .set({
            points: sql`MIN(${cap}, MAX(0, ${sqliteMembers.points} + ${delta}))`,
            updatedAt: reviewedAtMs
          })
          .where(eq(sqliteMembers.nisn, updated.nisn))
          .returning({ points: sqliteMembers.points });
        nextPoints = memberRow ? Number(memberRow.points) : null;
      }

      return { updated: true, violation: mapViolationRow(updated), nextPoints };
    },

    async listByAcademicYear(
      academicYear: string,
      filters: ViolationListFilters = {}
    ): Promise<ViolationRecord[]> {
      return this.list({ ...filters, academicYear });
    },

    async deleteAll(): Promise<number> {
      if (ctx.dialect === 'postgres') {
        const db = await ctx.getExecutor();
        const rows = await db.delete(pgViolations).returning({ id: pgViolations.id });
        return rows.length;
      }
      const db = await ctx.getExecutor();
      const rows = await db.delete(sqliteViolations).returning({ id: sqliteViolations.id });
      return rows.length;
    }
  };
}
