import { and, asc, desc, eq, gte, isNull, lte, ne, or, type SQL } from 'drizzle-orm';
import type {
  AttendanceMethod,
  AttendanceRecapRow,
  AttendanceRecord,
  AttendanceStatus
} from '../../../types/index.js';
import type {
  AttendanceAcademicYearFilters,
  AttendanceDailyFilters,
  AttendanceRepository,
  AttendanceStudentFilters,
  AttendanceUpsertInput,
  StoredAttendanceRow
} from '../contracts.js';
import { pgAttendanceRecords, pgMembers } from '../schema/pg.js';
import { sqliteAttendanceRecords, sqliteMembers } from '../schema/sqlite.js';
import type { SqlContext } from '../transaction.js';
import { monotonicNowMs, resolveAcademicYear } from '../academic-year.js';
import {
  assertValidDate,
  assertValidNisn,
  ATTENDANCE_METHODS,
  ATTENDANCE_STATUSES,
  normalizePagination,
  validateEnumAllowlist
} from '../validation.js';

interface RawAttendanceRow {
  id: number;
  date: string;
  nisn: string;
  academicYear: string;
  name: string;
  kelas: string;
  status: string;
  checkIn: string | null;
  checkOut: string | null;
  lateMinutes: number;
  method: string;
  notes: string | null;
  updatedAt: number;
}

function mapAttendanceRecord(row: RawAttendanceRow): AttendanceRecord {
  return {
    date: row.date,
    nisn: String(row.nisn),
    name: row.name,
    kelas: row.kelas ?? '',
    status: row.status as AttendanceStatus,
    checkIn: row.checkIn ?? '',
    checkOut: row.checkOut ?? '',
    lateMinutes: Number(row.lateMinutes ?? 0),
    method: row.method as AttendanceMethod,
    notes: row.notes ?? ''
  };
}

function mapStoredAttendanceRow(row: RawAttendanceRow): StoredAttendanceRow {
  return {
    ...mapAttendanceRecord(row),
    id: Number(row.id),
    academicYear: row.academicYear,
    updatedAt: Number(row.updatedAt)
  };
}

function prepareAttendanceValues(record: AttendanceUpsertInput) {
  const date = assertValidDate(record.date, 'attendance.date');
  const nisn = assertValidNisn(record.nisn, 'attendance.nisn');
  const status = validateEnumAllowlist(record.status, ATTENDANCE_STATUSES, 'attendance.status');
  const method = validateEnumAllowlist(record.method, ATTENDANCE_METHODS, 'attendance.method');
  const academicYear = record.academicYear || resolveAcademicYear({ date });
  const lateMinutes = Math.max(0, Math.round(Number(record.lateMinutes ?? 0) || 0));
  return {
    date,
    nisn,
    academicYear,
    name: record.name,
    kelas: record.kelas ?? '',
    status,
    checkIn: record.checkIn ?? '',
    checkOut: record.checkOut ?? '',
    lateMinutes,
    method,
    notes: record.notes ?? '',
    updatedAt: record.updatedAt ?? monotonicNowMs()
  };
}

export function createAttendanceRepository(ctx: SqlContext): AttendanceRepository {
  return {
    async getByDateAndNisn(date: string, nisn: string): Promise<AttendanceRecord | null> {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{1,18}$/.test(nisn)) return null;
      if (ctx.dialect === 'postgres') {
        const db = await ctx.getExecutor();
        const [row] = await db
          .select()
          .from(pgAttendanceRecords)
          .where(and(eq(pgAttendanceRecords.date, date), eq(pgAttendanceRecords.nisn, nisn)))
          .limit(1);
        return row ? mapAttendanceRecord(row) : null;
      }
      const db = await ctx.getExecutor();
      const [row] = await db
        .select()
        .from(sqliteAttendanceRecords)
        .where(and(eq(sqliteAttendanceRecords.date, date), eq(sqliteAttendanceRecords.nisn, nisn)))
        .limit(1);
      return row ? mapAttendanceRecord(row) : null;
    },

    async listDaily(date: string, filters: AttendanceDailyFilters = {}): Promise<AttendanceRecord[]> {
      assertValidDate(date, 'date');
      const { limit, offset } = normalizePagination(filters, 2000, 5000);
      if (ctx.dialect === 'postgres') {
        const db = await ctx.getExecutor();
        const conds: SQL[] = [eq(pgAttendanceRecords.date, date)];
        if (filters.kelas) conds.push(eq(pgAttendanceRecords.kelas, filters.kelas));
        if (filters.status) {
          conds.push(
            eq(
              pgAttendanceRecords.status,
              validateEnumAllowlist(filters.status, ATTENDANCE_STATUSES, 'status')
            )
          );
        }
        const rows = await db
          .select()
          .from(pgAttendanceRecords)
          .where(and(...conds))
          .orderBy(asc(pgAttendanceRecords.kelas), asc(pgAttendanceRecords.name))
          .limit(limit)
          .offset(offset);
        return rows.map(mapAttendanceRecord);
      }

      const db = await ctx.getExecutor();
      const conds: SQL[] = [eq(sqliteAttendanceRecords.date, date)];
      if (filters.kelas) conds.push(eq(sqliteAttendanceRecords.kelas, filters.kelas));
      if (filters.status) {
        conds.push(
          eq(
            sqliteAttendanceRecords.status,
            validateEnumAllowlist(filters.status, ATTENDANCE_STATUSES, 'status')
          )
        );
      }
      const rows = await db
        .select()
        .from(sqliteAttendanceRecords)
        .where(and(...conds))
        .orderBy(asc(sqliteAttendanceRecords.kelas), asc(sqliteAttendanceRecords.name))
        .limit(limit)
        .offset(offset);
      return rows.map(mapAttendanceRecord);
    },

    async listByStudent(
      nisn: string,
      filters: AttendanceStudentFilters = {}
    ): Promise<AttendanceRecord[]> {
      assertValidNisn(nisn, 'nisn');
      const { limit, offset } = normalizePagination(filters, 60, 500);
      if (ctx.dialect === 'postgres') {
        const db = await ctx.getExecutor();
        const conds: SQL[] = [eq(pgAttendanceRecords.nisn, nisn)];
        if (filters.fromDate) {
          conds.push(gte(pgAttendanceRecords.date, assertValidDate(filters.fromDate, 'fromDate')));
        }
        if (filters.toDate) {
          conds.push(lte(pgAttendanceRecords.date, assertValidDate(filters.toDate, 'toDate')));
        }
        if (filters.academicYear) {
          conds.push(eq(pgAttendanceRecords.academicYear, filters.academicYear));
        }
        const rows = await db
          .select()
          .from(pgAttendanceRecords)
          .where(and(...conds))
          .orderBy(desc(pgAttendanceRecords.date), desc(pgAttendanceRecords.id))
          .limit(limit)
          .offset(offset);
        return rows.map(mapAttendanceRecord);
      }

      const db = await ctx.getExecutor();
      const conds: SQL[] = [eq(sqliteAttendanceRecords.nisn, nisn)];
      if (filters.fromDate) {
        conds.push(gte(sqliteAttendanceRecords.date, assertValidDate(filters.fromDate, 'fromDate')));
      }
      if (filters.toDate) {
        conds.push(lte(sqliteAttendanceRecords.date, assertValidDate(filters.toDate, 'toDate')));
      }
      if (filters.academicYear) {
        conds.push(eq(sqliteAttendanceRecords.academicYear, filters.academicYear));
      }
      const rows = await db
        .select()
        .from(sqliteAttendanceRecords)
        .where(and(...conds))
        .orderBy(desc(sqliteAttendanceRecords.date), desc(sqliteAttendanceRecords.id))
        .limit(limit)
        .offset(offset);
      return rows.map(mapAttendanceRecord);
    },

    async listByAcademicYear(
      academicYear: string,
      filters: AttendanceAcademicYearFilters = {}
    ): Promise<StoredAttendanceRow[]> {
      const { limit, offset } = normalizePagination(filters, 5000, 50000);
      if (ctx.dialect === 'postgres') {
        const db = await ctx.getExecutor();
        const conds: SQL[] = [eq(pgAttendanceRecords.academicYear, academicYear)];
        if (filters.fromDate) {
          conds.push(gte(pgAttendanceRecords.date, assertValidDate(filters.fromDate, 'fromDate')));
        }
        if (filters.toDate) {
          conds.push(lte(pgAttendanceRecords.date, assertValidDate(filters.toDate, 'toDate')));
        }
        if (filters.kelas) conds.push(eq(pgAttendanceRecords.kelas, filters.kelas));
        const rows = await db
          .select()
          .from(pgAttendanceRecords)
          .where(and(...conds))
          .orderBy(asc(pgAttendanceRecords.date), asc(pgAttendanceRecords.nisn))
          .limit(limit)
          .offset(offset);
        return rows.map(mapStoredAttendanceRow);
      }

      const db = await ctx.getExecutor();
      const conds: SQL[] = [eq(sqliteAttendanceRecords.academicYear, academicYear)];
      if (filters.fromDate) {
        conds.push(gte(sqliteAttendanceRecords.date, assertValidDate(filters.fromDate, 'fromDate')));
      }
      if (filters.toDate) {
        conds.push(lte(sqliteAttendanceRecords.date, assertValidDate(filters.toDate, 'toDate')));
      }
      if (filters.kelas) conds.push(eq(sqliteAttendanceRecords.kelas, filters.kelas));
      const rows = await db
        .select()
        .from(sqliteAttendanceRecords)
        .where(and(...conds))
        .orderBy(asc(sqliteAttendanceRecords.date), asc(sqliteAttendanceRecords.nisn))
        .limit(limit)
        .offset(offset);
      return rows.map(mapStoredAttendanceRow);
    },

    async listByDateRange(fromDate?: string, toDate?: string): Promise<StoredAttendanceRow[]> {
      if (ctx.dialect === 'postgres') {
        const db = await ctx.getExecutor();
        const conds: SQL[] = [];
        if (fromDate) conds.push(gte(pgAttendanceRecords.date, assertValidDate(fromDate, 'fromDate')));
        if (toDate) conds.push(lte(pgAttendanceRecords.date, assertValidDate(toDate, 'toDate')));
        const base = db.select().from(pgAttendanceRecords);
        const filtered = conds.length > 0 ? base.where(and(...conds)) : base;
        const rows = await filtered.orderBy(
          asc(pgAttendanceRecords.date),
          asc(pgAttendanceRecords.nisn)
        );
        return rows.map(mapStoredAttendanceRow);
      }

      const db = await ctx.getExecutor();
      const conds: SQL[] = [];
      if (fromDate) {
        conds.push(gte(sqliteAttendanceRecords.date, assertValidDate(fromDate, 'fromDate')));
      }
      if (toDate) {
        conds.push(lte(sqliteAttendanceRecords.date, assertValidDate(toDate, 'toDate')));
      }
      const base = db.select().from(sqliteAttendanceRecords);
      const filtered = conds.length > 0 ? base.where(and(...conds)) : base;
      const rows = await filtered.orderBy(
        asc(sqliteAttendanceRecords.date),
        asc(sqliteAttendanceRecords.nisn)
      );
      return rows.map(mapStoredAttendanceRow);
    },

    async insertFirstTapIfAbsent(record: AttendanceUpsertInput): Promise<boolean> {
      const vals = prepareAttendanceValues(record);
      if (ctx.dialect === 'postgres') {
        const db = await ctx.getExecutor();
        const rows = await db
          .insert(pgAttendanceRecords)
          .values(vals)
          .onConflictDoNothing({ target: [pgAttendanceRecords.date, pgAttendanceRecords.nisn] })
          .returning({ id: pgAttendanceRecords.id });
        return rows.length > 0;
      }

      const db = await ctx.getExecutor();
      const rows = await db
        .insert(sqliteAttendanceRecords)
        .values(vals)
        .onConflictDoNothing({
          target: [sqliteAttendanceRecords.date, sqliteAttendanceRecords.nisn]
        })
        .returning({ id: sqliteAttendanceRecords.id });
      return rows.length > 0;
    },

    async upsertTap(record: AttendanceUpsertInput): Promise<AttendanceRecord> {
      const vals = prepareAttendanceValues(record);
      if (ctx.dialect === 'postgres') {
        const db = await ctx.getExecutor();
        const [row] = await db
          .insert(pgAttendanceRecords)
          .values(vals)
          .onConflictDoUpdate({
            target: [pgAttendanceRecords.date, pgAttendanceRecords.nisn],
            set: {
              academicYear: vals.academicYear,
              name: vals.name,
              kelas: vals.kelas,
              status: vals.status,
              checkIn: vals.checkIn,
              checkOut: vals.checkOut,
              lateMinutes: vals.lateMinutes,
              method: vals.method,
              notes: vals.notes,
              updatedAt: vals.updatedAt
            }
          })
          .returning();
        return mapAttendanceRecord(row!);
      }

      const db = await ctx.getExecutor();
      const [row] = await db
        .insert(sqliteAttendanceRecords)
        .values(vals)
        .onConflictDoUpdate({
          target: [sqliteAttendanceRecords.date, sqliteAttendanceRecords.nisn],
          set: {
            academicYear: vals.academicYear,
            name: vals.name,
            kelas: vals.kelas,
            status: vals.status,
            checkIn: vals.checkIn,
            checkOut: vals.checkOut,
            lateMinutes: vals.lateMinutes,
            method: vals.method,
            notes: vals.notes,
            updatedAt: vals.updatedAt
          }
        })
        .returning();
      return mapAttendanceRecord(row!);
    },

    async checkOut(
      date: string,
      nisn: string,
      checkOutTime: string
    ): Promise<AttendanceRecord | null> {
      assertValidDate(date, 'date');
      assertValidNisn(nisn, 'nisn');
      const now = monotonicNowMs();

      if (ctx.dialect === 'postgres') {
        const db = await ctx.getExecutor();
        const [row] = await db
          .update(pgAttendanceRecords)
          .set({ checkOut: checkOutTime, updatedAt: now })
          .where(
            and(
              eq(pgAttendanceRecords.date, date),
              eq(pgAttendanceRecords.nisn, nisn),
              or(isNull(pgAttendanceRecords.checkOut), eq(pgAttendanceRecords.checkOut, ''))
            )
          )
          .returning();
        return row ? mapAttendanceRecord(row) : null;
      }

      const db = await ctx.getExecutor();
      const [row] = await db
        .update(sqliteAttendanceRecords)
        .set({ checkOut: checkOutTime, updatedAt: now })
        .where(
          and(
            eq(sqliteAttendanceRecords.date, date),
            eq(sqliteAttendanceRecords.nisn, nisn),
            or(isNull(sqliteAttendanceRecords.checkOut), eq(sqliteAttendanceRecords.checkOut, ''))
          )
        )
        .returning();
      return row ? mapAttendanceRecord(row) : null;
    },

    async getDailyRecap(date: string, kelas?: string): Promise<AttendanceRecapRow[]> {
      assertValidDate(date, 'date');
      const cleanKelas = kelas?.trim().toUpperCase() || '';

      let studentRows: Array<{ nisn: string; name: string; kelas: string }>;
      let dailyRows: AttendanceRecord[];

      if (ctx.dialect === 'postgres') {
        const db = await ctx.getExecutor();
        const memberConds: SQL[] = [ne(pgMembers.type, 'guru')];
        if (cleanKelas) memberConds.push(eq(pgMembers.kelas, cleanKelas));
        const [mRows, aRows] = await Promise.all([
          db
            .select({ nisn: pgMembers.nisn, name: pgMembers.name, kelas: pgMembers.kelas })
            .from(pgMembers)
            .where(and(...memberConds)),
          db
            .select()
            .from(pgAttendanceRecords)
            .where(eq(pgAttendanceRecords.date, date))
        ]);
        studentRows = mRows;
        dailyRows = aRows.map(mapAttendanceRecord);
      } else {
        const db = await ctx.getExecutor();
        const memberConds: SQL[] = [ne(sqliteMembers.type, 'guru')];
        if (cleanKelas) memberConds.push(eq(sqliteMembers.kelas, cleanKelas));
        const [mRows, aRows] = await Promise.all([
          db
            .select({
              nisn: sqliteMembers.nisn,
              name: sqliteMembers.name,
              kelas: sqliteMembers.kelas
            })
            .from(sqliteMembers)
            .where(and(...memberConds)),
          db
            .select()
            .from(sqliteAttendanceRecords)
            .where(eq(sqliteAttendanceRecords.date, date))
        ]);
        studentRows = mRows;
        dailyRows = aRows.map(mapAttendanceRecord);
      }

      const byNisn = new Map<string, AttendanceRecord>();
      for (const r of dailyRows) byNisn.set(r.nisn, r);

      studentRows.sort((a, b) => `${a.kelas}${a.name}`.localeCompare(`${b.kelas}${b.name}`));

      return studentRows.map((m): AttendanceRecapRow => {
        const rec = byNisn.get(m.nisn) ?? null;
        return {
          nisn: String(m.nisn),
          name: m.name,
          kelas: m.kelas || '-',
          status: rec?.status || 'BELUM_TAP',
          checkIn: rec?.checkIn || '-',
          checkOut: rec?.checkOut || '-',
          lateMinutes: Number(rec?.lateMinutes || 0),
          notes: rec?.notes || ''
        };
      });
    },

    async getStudentHistory(
      nisn: string,
      filters: AttendanceStudentFilters = {}
    ): Promise<AttendanceRecord[]> {
      return this.listByStudent(nisn, filters);
    },

    async deleteByDate(date: string): Promise<number> {
      assertValidDate(date, 'date');
      if (ctx.dialect === 'postgres') {
        const db = await ctx.getExecutor();
        const rows = await db
          .delete(pgAttendanceRecords)
          .where(eq(pgAttendanceRecords.date, date))
          .returning({ id: pgAttendanceRecords.id });
        return rows.length;
      }
      const db = await ctx.getExecutor();
      const rows = await db
        .delete(sqliteAttendanceRecords)
        .where(eq(sqliteAttendanceRecords.date, date))
        .returning({ id: sqliteAttendanceRecords.id });
      return rows.length;
    },

    async deleteAll(): Promise<number> {
      if (ctx.dialect === 'postgres') {
        const db = await ctx.getExecutor();
        const rows = await db
          .delete(pgAttendanceRecords)
          .returning({ id: pgAttendanceRecords.id });
        return rows.length;
      }
      const db = await ctx.getExecutor();
      const rows = await db
        .delete(sqliteAttendanceRecords)
        .returning({ id: sqliteAttendanceRecords.id });
      return rows.length;
    }
  };
}
