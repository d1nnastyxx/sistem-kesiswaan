import { and, desc, eq, type SQL } from 'drizzle-orm';
import type { AuditLog, UserRole } from '../../../types/index.js';
import type { AuditLogCreateInput, AuditLogListFilters, AuditLogRepository } from '../contracts.js';
import { pgAuditLogs } from '../schema/pg.js';
import { sqliteAuditLogs } from '../schema/sqlite.js';
import type { SqlContext } from '../transaction.js';
import { monotonicNowMs, msToWibFull } from '../academic-year.js';
import { normalizePagination, USER_ROLES, validateEnumAllowlist } from '../validation.js';

interface RawAuditRow {
  id: number;
  loggedAt: number;
  actor: string;
  role: string;
  action: string;
  target: string | null;
  detail: string | null;
}

function mapAuditRow(row: RawAuditRow): AuditLog {
  return {
    time: msToWibFull(Number(row.loggedAt)),
    actor: row.actor,
    role: row.role as UserRole,
    action: row.action,
    target: row.target ?? '',
    detail: row.detail ?? ''
  };
}

export function createAuditLogRepository(ctx: SqlContext): AuditLogRepository {
  return {
    async create(entry: AuditLogCreateInput): Promise<AuditLog> {
      const role = validateEnumAllowlist(entry.role, USER_ROLES, 'audit.role');
      const vals = {
        loggedAt: entry.loggedAt ?? monotonicNowMs(),
        actor: entry.actor,
        role,
        action: entry.action,
        target: entry.target ?? '',
        detail: entry.detail ?? ''
      };
      if (ctx.dialect === 'postgres') {
        const db = await ctx.getExecutor();
        const [row] = await db.insert(pgAuditLogs).values(vals).returning();
        return mapAuditRow(row!);
      }
      const db = await ctx.getExecutor();
      const [row] = await db.insert(sqliteAuditLogs).values(vals).returning();
      return mapAuditRow(row!);
    },

    async list(filters: AuditLogListFilters = {}): Promise<AuditLog[]> {
      const { limit, offset } = normalizePagination(filters, 200, 1000);
      if (ctx.dialect === 'postgres') {
        const db = await ctx.getExecutor();
        const conds: SQL[] = [];
        if (filters.actor) conds.push(eq(pgAuditLogs.actor, filters.actor));
        if (filters.action) conds.push(eq(pgAuditLogs.action, filters.action));
        const base = db.select().from(pgAuditLogs);
        const filtered = conds.length > 0 ? base.where(and(...conds)) : base;
        const rows = await filtered
          .orderBy(desc(pgAuditLogs.loggedAt), desc(pgAuditLogs.id))
          .limit(limit)
          .offset(offset);
        return rows.map(mapAuditRow);
      }

      const db = await ctx.getExecutor();
      const conds: SQL[] = [];
      if (filters.actor) conds.push(eq(sqliteAuditLogs.actor, filters.actor));
      if (filters.action) conds.push(eq(sqliteAuditLogs.action, filters.action));
      const base = db.select().from(sqliteAuditLogs);
      const filtered = conds.length > 0 ? base.where(and(...conds)) : base;
      const rows = await filtered
        .orderBy(desc(sqliteAuditLogs.loggedAt), desc(sqliteAuditLogs.id))
        .limit(limit)
        .offset(offset);
      return rows.map(mapAuditRow);
    },

    async deleteAll(): Promise<number> {
      if (ctx.dialect === 'postgres') {
        const db = await ctx.getExecutor();
        const rows = await db.delete(pgAuditLogs).returning({ id: pgAuditLogs.id });
        return rows.length;
      }
      const db = await ctx.getExecutor();
      const rows = await db.delete(sqliteAuditLogs).returning({ id: sqliteAuditLogs.id });
      return rows.length;
    }
  };
}
