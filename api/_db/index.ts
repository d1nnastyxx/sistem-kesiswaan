import { createDataStore, resolveDatabaseDriver } from './factory.js';
import type { DataStore } from './contracts.js';

let singletonStore: DataStore | null = null;

export function getDataStore(): DataStore {
  if (!singletonStore) {
    singletonStore = createDataStore();
  }
  return singletonStore;
}

export async function closeDataStore(): Promise<void> {
  if (!singletonStore) return;
  const current = singletonStore;
  singletonStore = null;
  await current.close();
}

export const dataStore: DataStore = getDataStore();

export { createDataStore, resolveDatabaseDriver };
export {
  DatabaseConfigError,
  DatabaseError,
  UniqueConstraintError,
  UnsupportedDriverError,
  isUniqueViolationError
} from './errors.js';
export { SUPPORTED_DRIVERS } from './contracts.js';
export type {
  AppConfigRepository,
  AttendanceRepository,
  AuditLogRepository,
  DatabaseDriver,
  DatabaseFactoryOptions,
  DatabaseHealth,
  DataStore,
  DeviceRepository,
  IdempotencyRepository,
  InviteRepository,
  MemberRepository,
  PendingMemberRepository,
  RateLimitRepository,
  ReportEvidenceRepository,
  ReportRepository,
  SessionRepository,
  SqliteSynchronousMode,
  StaffRepository,
  UnknownUidRepository,
  ViolationRepository
} from './contracts.js';
export {
  computeAcademicYearFromDate,
  computeAcademicYearFromMs,
  isValidAcademicYear,
  monotonicNowMs,
  msToWibDate,
  msToWibFull,
  resolveAcademicYear,
  wibFullToMs
} from './academic-year.js';
export {
  cleanupExpiredRecords,
  resetCleanupTimerForTests,
  triggerOpportunisticCleanup
} from './cleanup.js';
export {
  assertValidDate,
  assertValidNisn,
  isValidCalendarDate,
  isValidNisn,
  normalizePagination,
  resolveAllowedSortKey,
  validateEnumAllowlist
} from './validation.js';
