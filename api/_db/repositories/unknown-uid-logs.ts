import { and, desc, eq, type SQL } from 'drizzle-orm';
import type { UnknownUidLog } from '../../../types/index.js';
import type {
  UnknownUidCreateInput,
  UnknownUidListFilters,
  UnknownUidRepository
} from '../contracts.js';
import { pgUnknownUidLogs } from '../schema/pg.js';
import { sqliteUnknownUidLogs } from '../schema/sqlite.js';
import type { SqlContext } from '../transaction.js';
import { monotonicNowMs, msToWibFull } from '../academic-year.js';
import { normalizePagination } from '../validation.js';

interface RawUnknownUidRow {
  id: number;
  uid: string;
  deviceId: string | null;
  loggedAt: number;
}

function mapUnknownUidRow(row: RawUnknownUidRow): UnknownUidLog {
  return {
    uid: row.uid,
    deviceId: row.deviceId ?? 'ESP32',
    time: msToWibFull(Number(row.loggedAt))
  };
}

export function createUnknownUidRepository(ctx: SqlContext): UnknownUidRepository {
  return {
    async create(entry: UnknownUidCreateInput): Promise<UnknownUidLog> {
      const vals = {
        uid: entry.uid.trim().toUpperCase(),
        deviceId: entry.deviceId ? entry.deviceId.trim().toUpperCase() : 'ESP32',
        loggedAt: entry.loggedAt ?? monotonicNowMs()
      };
      if (ctx.dialect === 'postgres') {
        const db = await ctx.getExecutor();
        const [row] = await db.insert(pgUnknownUidLogs).values(vals).returning();
        return mapUnknownUidRow(row!);
      }
      const db = await ctx.getExecutor();
      const [row] = await db.insert(sqliteUnknownUidLogs).values(vals).returning();
      return mapUnknownUidRow(row!);
    },

    async list(filters: UnknownUidListFilters = {}): Promise<UnknownUidLog[]> {
      const { limit, offset } = normalizePagination(filters, 100, 1000);
      if (ctx.dialect === 'postgres') {
        const db = await ctx.getExecutor();
        const conds: SQL[] = [];
        if (filters.uid) conds.push(eq(pgUnknownUidLogs.uid, filters.uid.trim().toUpperCase()));
        if (filters.deviceId) {
          conds.push(eq(pgUnknownUidLogs.deviceId, filters.deviceId.trim().toUpperCase()));
        }
        const base = db.select().from(pgUnknownUidLogs);
        const filtered = conds.length > 0 ? base.where(and(...conds)) : base;
        const rows = await filtered
          .orderBy(desc(pgUnknownUidLogs.loggedAt), desc(pgUnknownUidLogs.id))
          .limit(limit)
          .offset(offset);
        return rows.map(mapUnknownUidRow);
      }

      const db = await ctx.getExecutor();
      const conds: SQL[] = [];
      if (filters.uid) conds.push(eq(sqliteUnknownUidLogs.uid, filters.uid.trim().toUpperCase()));
      if (filters.deviceId) {
        conds.push(eq(sqliteUnknownUidLogs.deviceId, filters.deviceId.trim().toUpperCase()));
      }
      const base = db.select().from(sqliteUnknownUidLogs);
      const filtered = conds.length > 0 ? base.where(and(...conds)) : base;
      const rows = await filtered
        .orderBy(desc(sqliteUnknownUidLogs.loggedAt), desc(sqliteUnknownUidLogs.id))
        .limit(limit)
        .offset(offset);
      return rows.map(mapUnknownUidRow);
    },

    async deleteAll(): Promise<number> {
      if (ctx.dialect === 'postgres') {
        const db = await ctx.getExecutor();
        const rows = await db.delete(pgUnknownUidLogs).returning({ id: pgUnknownUidLogs.id });
        return rows.length;
      }
      const db = await ctx.getExecutor();
      const rows = await db.delete(sqliteUnknownUidLogs).returning({ id: sqliteUnknownUidLogs.id });
      return rows.length;
    }
  };
}
