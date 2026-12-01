import { z } from 'zod';
import type {
  AttendanceMethod,
  AttendanceStatus,
  MemberSortField,
  MemberType,
  ReportStatus,
  SortDirection,
  StaffRole,
  UserRole,
  ViolationEntryType,
  ViolationStatus
} from '../../types/index.js';

export const NISN_RE = /^\d{1,18}$/;
export const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
export const HHMM_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export const MAX_PAGINATION_LIMIT = 2000;
export const DEFAULT_PAGINATION_LIMIT = 500;

export const MEMBER_TYPES = ['siswa', 'guru'] as const satisfies readonly MemberType[];
export const STAFF_ROLES = ['super_admin', 'tatib', 'viewer'] as const satisfies readonly StaffRole[];
export const USER_ROLES = ['root_admin', 'super_admin', 'tatib', 'viewer', 'user'] as const satisfies readonly UserRole[];
export const ATTENDANCE_STATUSES = ['HADIR', 'TERLAMBAT', 'SAKIT', 'IZIN', 'ALFA'] as const satisfies readonly AttendanceStatus[];
export const ATTENDANCE_METHODS = ['RFID', 'QR', 'MANUAL'] as const satisfies readonly AttendanceMethod[];
export const VIOLATION_TYPES = ['violation', 'reward'] as const satisfies readonly ViolationEntryType[];
export const VIOLATION_STATUSES = ['pending', 'approved', 'rejected'] as const satisfies readonly ViolationStatus[];
export const REPORT_STATUSES = ['pending', 'valid', 'rejected'] as const satisfies readonly ReportStatus[];
export const MEMBER_SORT_FIELDS = ['nisn', 'name', 'kelas', 'points'] as const satisfies readonly MemberSortField[];
export const SORT_DIRECTIONS = ['asc', 'desc'] as const satisfies readonly SortDirection[];

export const nisnSchema = z.string().regex(NISN_RE, 'NISN harus berupa string 1-18 digit angka.');

export const calendarDateSchema = z
  .string()
  .regex(DATE_RE, 'Format tanggal harus YYYY-MM-DD.')
  .refine(isValidCalendarDate, 'Tanggal kalender tidak valid.');

export const memberTypeSchema = z.enum(MEMBER_TYPES);
export const staffRoleSchema = z.enum(STAFF_ROLES);
export const userRoleSchema = z.enum(USER_ROLES);
export const attendanceStatusSchema = z.enum(ATTENDANCE_STATUSES);
export const attendanceMethodSchema = z.enum(ATTENDANCE_METHODS);
export const violationTypeSchema = z.enum(VIOLATION_TYPES);
export const violationStatusSchema = z.enum(VIOLATION_STATUSES);
export const reportStatusSchema = z.enum(REPORT_STATUSES);
export const memberSortFieldSchema = z.enum(MEMBER_SORT_FIELDS);
export const sortDirectionSchema = z.enum(SORT_DIRECTIONS);

/**
 * Validasi tanggal kalender nyata (menolak 2026-02-30, 2026-13-01, 2025-02-29, dll.).
 */
export function isValidCalendarDate(val: unknown): val is string {
  if (typeof val !== 'string') return false;
  const m = DATE_RE.exec(val);
  if (!m) return false;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const d = new Date(Date.UTC(year, month - 1, day));
  return (
    d.getUTCFullYear() === year &&
    d.getUTCMonth() === month - 1 &&
    d.getUTCDate() === day
  );
}

export function isValidNisn(val: unknown): val is string {
  return typeof val === 'string' && NISN_RE.test(val);
}

export function assertValidNisn(val: string, field = 'nisn'): string {
  if (!isValidNisn(val)) {
    throw new Error(`Invalid ${field}: must match ^\\d{1,18}$`);
  }
  return val;
}

export function assertValidDate(val: string, field = 'date'): string {
  if (!isValidCalendarDate(val)) {
    throw new Error(`Invalid ${field}: must be a valid YYYY-MM-DD calendar date`);
  }
  return val;
}

export interface NormalizedPagination {
  limit: number;
  offset: number;
}

export function normalizePagination(
  input: { limit?: unknown; offset?: unknown } | undefined,
  defaultLimit = DEFAULT_PAGINATION_LIMIT,
  maxLimit = MAX_PAGINATION_LIMIT
): NormalizedPagination {
  const rawLimit = input?.limit;
  const rawOffset = input?.offset;

  let limit = defaultLimit;
  if (rawLimit !== undefined && rawLimit !== null && rawLimit !== '') {
    const n = Number(rawLimit);
    if (!Number.isFinite(n) || !Number.isInteger(n) || n < 1) {
      throw new Error('Pagination limit must be a positive integer');
    }
    limit = Math.min(maxLimit, n);
  }

  let offset = 0;
  if (rawOffset !== undefined && rawOffset !== null && rawOffset !== '') {
    const n = Number(rawOffset);
    if (!Number.isFinite(n) || !Number.isInteger(n) || n < 0) {
      throw new Error('Pagination offset must be a non-negative integer');
    }
    offset = n;
  }

  return { limit, offset };
}

export function validateEnumAllowlist<T extends string>(
  val: unknown,
  allowed: readonly T[],
  field: string
): T {
  if (typeof val !== 'string' || !(allowed as readonly string[]).includes(val)) {
    throw new Error(`Invalid ${field}: value not in allowlist`);
  }
  return val as T;
}

export function resolveAllowedSortKey<T extends string>(
  requested: unknown,
  allowed: readonly T[],
  fallback: T
): T {
  if (requested === undefined || requested === null || requested === '') return fallback;
  if (typeof requested !== 'string' || !(allowed as readonly string[]).includes(requested)) {
    throw new Error(`Invalid sort column: not in allowlist`);
  }
  return requested as T;
}
