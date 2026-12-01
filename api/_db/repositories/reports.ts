import { and, desc, eq, type SQL } from 'drizzle-orm';
import type { Evidence, ReportRecord, ReportStatus, UserRole } from '../../../types/index.js';
import type {
  ReportCreateInput,
  ReportEvidenceRepository,
  ReportListFilters,
  ReportRepository,
  ReportVerifyResult,
  StoredReportEvidenceRow
} from '../contracts.js';
import { pgReports } from '../schema/pg.js';
import { sqliteReports } from '../schema/sqlite.js';
import type { SqlContext } from '../transaction.js';
import { monotonicNowMs, msToWibFull } from '../academic-year.js';
import {
  normalizePagination,
  REPORT_STATUSES,
  USER_ROLES,
  validateEnumAllowlist
} from '../validation.js';

interface RawReportRow {
  id: string;
  reporterId: string;
  reporterName: string;
  reporterRole: string;
  reportedNisn: string | null;
  reportedName: string | null;
  reportedKelas: string | null;
  chronology: string;
  status: string;
  reviewNote: string | null;
  reviewedBy: string | null;
  reviewedAt: number | null;
  createdAt: number;
}

function stripEvidenceMeta(rows: StoredReportEvidenceRow[] | undefined): Evidence[] {
  if (!rows) return [];
  return rows.map((e) => {
    const out: Evidence = { name: e.name, type: e.type, url: e.url };
    if (e.driveId) out.driveId = e.driveId;
    return out;
  });
}

function mapReportRow(row: RawReportRow, evidences: Evidence[]): ReportRecord {
  const rec: ReportRecord = {
    id: row.id,
    reporterId: row.reporterId,
    reporterName: row.reporterName,
    reporterRole: row.reporterRole as UserRole,
    reportedNisn: row.reportedNisn ?? '',
    reportedName: row.reportedName ?? '',
    reportedKelas: row.reportedKelas ?? '',
    chronology: row.chronology,
    evidences,
    status: row.status as ReportStatus,
    createdAt: msToWibFull(Number(row.createdAt))
  };
  if (row.reviewNote !== null && row.reviewNote !== undefined) rec.reviewNote = row.reviewNote;
  if (row.reviewedBy !== null && row.reviewedBy !== undefined) rec.reviewedBy = row.reviewedBy;
  if (row.reviewedAt !== null && row.reviewedAt !== undefined) {
    rec.reviewedAt = msToWibFull(Number(row.reviewedAt));
  }
  return rec;
}

export function createReportRepository(
  ctx: SqlContext,
  evidenceRepo: ReportEvidenceRepository
): ReportRepository {
  return {
    async getById(id: string): Promise<ReportRecord | null> {
      const cleaned = id.trim();
      if (!cleaned) return null;
      let row: RawReportRow | undefined;
      if (ctx.dialect === 'postgres') {
        const db = await ctx.getExecutor();
        [row] = await db.select().from(pgReports).where(eq(pgReports.id, cleaned)).limit(1);
      } else {
        const db = await ctx.getExecutor();
        [row] = await db.select().from(sqliteReports).where(eq(sqliteReports.id, cleaned)).limit(1);
      }
      if (!row) return null;
      const evs = await evidenceRepo.listByReportId(row.id);
      return mapReportRow(row, stripEvidenceMeta(evs));
    },

    async list(filters: ReportListFilters = {}): Promise<ReportRecord[]> {
      const { limit, offset } = normalizePagination(filters, 300, 1000);
      let rows: RawReportRow[];
      if (ctx.dialect === 'postgres') {
        const db = await ctx.getExecutor();
        const conds: SQL[] = [];
        if (filters.reporterId) conds.push(eq(pgReports.reporterId, filters.reporterId));
        if (filters.status) {
          conds.push(
            eq(pgReports.status, validateEnumAllowlist(filters.status, REPORT_STATUSES, 'status'))
          );
        }
        const base = db.select().from(pgReports);
        const filtered = conds.length > 0 ? base.where(and(...conds)) : base;
        rows = await filtered
          .orderBy(desc(pgReports.createdAt), desc(pgReports.id))
          .limit(limit)
          .offset(offset);
      } else {
        const db = await ctx.getExecutor();
        const conds: SQL[] = [];
        if (filters.reporterId) conds.push(eq(sqliteReports.reporterId, filters.reporterId));
        if (filters.status) {
          conds.push(
            eq(
              sqliteReports.status,
              validateEnumAllowlist(filters.status, REPORT_STATUSES, 'status')
            )
          );
        }
        const base = db.select().from(sqliteReports);
        const filtered = conds.length > 0 ? base.where(and(...conds)) : base;
        rows = await filtered
          .orderBy(desc(sqliteReports.createdAt), desc(sqliteReports.id))
          .limit(limit)
          .offset(offset);
      }

      const evMap = await evidenceRepo.listByReportIds(rows.map((r) => r.id));
      return rows.map((r) => mapReportRow(r, stripEvidenceMeta(evMap.get(r.id))));
    },

    async create(report: ReportCreateInput): Promise<ReportRecord> {
      const reporterRole = validateEnumAllowlist(
        report.reporterRole,
        USER_ROLES,
        'report.reporterRole'
      );
      const status = validateEnumAllowlist(
        report.status ?? 'pending',
        REPORT_STATUSES,
        'report.status'
      );
      const vals = {
        id: report.id,
        reporterId: report.reporterId,
        reporterName: report.reporterName,
        reporterRole,
        reportedNisn: report.reportedNisn ? report.reportedNisn : null,
        reportedName: report.reportedName ? report.reportedName : null,
        reportedKelas: report.reportedKelas ? report.reportedKelas : null,
        chronology: report.chronology,
        status,
        reviewNote: report.reviewNote ?? null,
        reviewedBy: report.reviewedBy ?? null,
        reviewedAt: report.reviewedAt ?? null,
        createdAt: report.createdAt ?? monotonicNowMs()
      };

      let inserted: RawReportRow;
      if (ctx.dialect === 'postgres') {
        const db = await ctx.getExecutor();
        const [row] = await db.insert(pgReports).values(vals).returning();
        inserted = row!;
      } else {
        const db = await ctx.getExecutor();
        const [row] = await db.insert(sqliteReports).values(vals).returning();
        inserted = row!;
      }

      const evidencesInput = report.evidences ?? [];
      if (evidencesInput.length > 0) {
        await evidenceRepo.createMany(
          evidencesInput.map((e, idx) => ({ ...e, reportId: inserted.id, sortOrder: e.sortOrder ?? idx }))
        );
      }
      const evs = await evidenceRepo.listByReportId(inserted.id);
      return mapReportRow(inserted, stripEvidenceMeta(evs));
    },

    async verifyAtomically(
      id: string,
      decision: Exclude<ReportStatus, 'pending'>,
      reviewer: string,
      reviewNote: string,
      reviewedAtMs: number
    ): Promise<ReportVerifyResult> {
      const validDecision = validateEnumAllowlist(
        decision,
        ['valid', 'rejected'] as const,
        'decision'
      );

      let updated: RawReportRow | undefined;
      if (ctx.dialect === 'postgres') {
        const db = await ctx.getExecutor();
        [updated] = await db
          .update(pgReports)
          .set({
            status: validDecision,
            reviewNote,
            reviewedBy: reviewer,
            reviewedAt: reviewedAtMs
          })
          .where(and(eq(pgReports.id, id), eq(pgReports.status, 'pending')))
          .returning();
      } else {
        const db = await ctx.getExecutor();
        [updated] = await db
          .update(sqliteReports)
          .set({
            status: validDecision,
            reviewNote,
            reviewedBy: reviewer,
            reviewedAt: reviewedAtMs
          })
          .where(and(eq(sqliteReports.id, id), eq(sqliteReports.status, 'pending')))
          .returning();
      }

      if (!updated) {
        return { updated: false, report: null };
      }

      const evs = await evidenceRepo.listByReportId(updated.id);
      return { updated: true, report: mapReportRow(updated, stripEvidenceMeta(evs)) };
    },

    async deleteAll(): Promise<number> {
      if (ctx.dialect === 'postgres') {
        const db = await ctx.getExecutor();
        const rows = await db.delete(pgReports).returning({ id: pgReports.id });
        return rows.length;
      }
      const db = await ctx.getExecutor();
      const rows = await db.delete(sqliteReports).returning({ id: sqliteReports.id });
      return rows.length;
    }
  };
}
