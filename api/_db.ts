// =========================================================
// DATABASE ACCESS GATEWAY (satu-satunya pintu akses SQL)
// Seluruh api/*.ts hanya mengakses `dataStore` (Domain Repository Pattern).
// =========================================================
export {
  dataStore,
  getDataStore,
  closeDataStore,
  createDataStore,
  resolveDatabaseDriver,
  SUPPORTED_DRIVERS,
  DatabaseConfigError,
  DatabaseError,
  UniqueConstraintError,
  UnsupportedDriverError,
  isUniqueViolationError,
  computeAcademicYearFromDate,
  computeAcademicYearFromMs,
  isValidAcademicYear,
  monotonicNowMs,
  msToWibDate,
  msToWibFull,
  resolveAcademicYear,
  wibFullToMs,
  cleanupExpiredRecords,
  triggerOpportunisticCleanup,
  assertValidDate,
  assertValidNisn,
  isValidCalendarDate,
  isValidNisn,
  normalizePagination,
  resolveAllowedSortKey,
  validateEnumAllowlist
} from './_db/index.js';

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
} from './_db/index.js';
