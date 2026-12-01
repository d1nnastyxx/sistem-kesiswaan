import { asc, eq, inArray } from 'drizzle-orm';
import type {
  ReportEvidenceCreateInput,
  ReportEvidenceRepository,
  StoredReportEvidenceRow,
  SupportedStorageProvider
} from '../contracts.js';
import { pgReportEvidences } from '../schema/pg.js';
import { sqliteReportEvidences } from '../schema/sqlite.js';
import type { SqlContext } from '../transaction.js';
import { validateEnumAllowlist } from '../validation.js';

const STORAGE_PROVIDERS = ['vercel', 'supabase', 'gdrive', 'inline'] as const satisfies readonly SupportedStorageProvider[];

interface RawEvidenceRow {
  id: number;
  reportId: string;
  name: string;
  mimeType: string;
  url: string;
  driveId: string | null;
  storageProvider: string;
  sortOrder: number;
}

function mapEvidenceRow(row: RawEvidenceRow): StoredReportEvidenceRow {
  const out: StoredReportEvidenceRow = {
    id: Number(row.id),
    reportId: row.reportId,
    name: row.name,
    type: row.mimeType,
    url: row.url,
    storageProvider: row.storageProvider as SupportedStorageProvider,
    sortOrder: Number(row.sortOrder ?? 0)
  };
  if (row.driveId) out.driveId = row.driveId;
  return out;
}

export function createReportEvidenceRepository(ctx: SqlContext): ReportEvidenceRepository {
  return {
    async listByReportId(reportId: string): Promise<StoredReportEvidenceRow[]> {
      if (!reportId.trim()) return [];
      if (ctx.dialect === 'postgres') {
        const db = await ctx.getExecutor();
        const rows = await db
          .select()
          .from(pgReportEvidences)
          .where(eq(pgReportEvidences.reportId, reportId))
          .orderBy(asc(pgReportEvidences.sortOrder), asc(pgReportEvidences.id));
        return rows.map(mapEvidenceRow);
      }
      const db = await ctx.getExecutor();
      const rows = await db
        .select()
        .from(sqliteReportEvidences)
        .where(eq(sqliteReportEvidences.reportId, reportId))
        .orderBy(asc(sqliteReportEvidences.sortOrder), asc(sqliteReportEvidences.id));
      return rows.map(mapEvidenceRow);
    },

    async listByReportIds(
      reportIds: readonly string[]
    ): Promise<Map<string, StoredReportEvidenceRow[]>> {
      const grouped = new Map<string, StoredReportEvidenceRow[]>();
      if (reportIds.length === 0) return grouped;

      const uniqueIds = [...new Set(reportIds)];
      let rows: RawEvidenceRow[];
      if (ctx.dialect === 'postgres') {
        const db = await ctx.getExecutor();
        rows = await db
          .select()
          .from(pgReportEvidences)
          .where(inArray(pgReportEvidences.reportId, uniqueIds))
          .orderBy(asc(pgReportEvidences.sortOrder), asc(pgReportEvidences.id));
      } else {
        const db = await ctx.getExecutor();
        rows = await db
          .select()
          .from(sqliteReportEvidences)
          .where(inArray(sqliteReportEvidences.reportId, uniqueIds))
          .orderBy(asc(sqliteReportEvidences.sortOrder), asc(sqliteReportEvidences.id));
      }

      for (const row of rows) {
        const mapped = mapEvidenceRow(row);
        const list = grouped.get(mapped.reportId);
        if (list) list.push(mapped);
        else grouped.set(mapped.reportId, [mapped]);
      }
      return grouped;
    },

    async createMany(evidences: ReportEvidenceCreateInput[]): Promise<number> {
      if (evidences.length === 0) return 0;
      const prepared = evidences.map((e, idx) => ({
        reportId: e.reportId,
        name: e.name,
        mimeType: e.mimeType,
        url: e.url,
        driveId: e.driveId ?? null,
        storageProvider: validateEnumAllowlist(
          e.storageProvider,
          STORAGE_PROVIDERS,
          'storageProvider'
        ),
        sortOrder: e.sortOrder ?? idx
      }));

      if (ctx.dialect === 'postgres') {
        const db = await ctx.getExecutor();
        await db.insert(pgReportEvidences).values(prepared);
        return prepared.length;
      }
      const db = await ctx.getExecutor();
      await db.insert(sqliteReportEvidences).values(prepared);
      return prepared.length;
    },

    async deleteByReportId(reportId: string): Promise<number> {
      if (!reportId.trim()) return 0;
      if (ctx.dialect === 'postgres') {
        const db = await ctx.getExecutor();
        const rows = await db
          .delete(pgReportEvidences)
          .where(eq(pgReportEvidences.reportId, reportId))
          .returning({ id: pgReportEvidences.id });
        return rows.length;
      }
      const db = await ctx.getExecutor();
      const rows = await db
        .delete(sqliteReportEvidences)
        .where(eq(sqliteReportEvidences.reportId, reportId))
        .returning({ id: sqliteReportEvidences.id });
      return rows.length;
    },

    async deleteAll(): Promise<number> {
      if (ctx.dialect === 'postgres') {
        const db = await ctx.getExecutor();
        const rows = await db.delete(pgReportEvidences).returning({ id: pgReportEvidences.id });
        return rows.length;
      }
      const db = await ctx.getExecutor();
      const rows = await db
        .delete(sqliteReportEvidences)
        .returning({ id: sqliteReportEvidences.id });
      return rows.length;
    }
  };
}
