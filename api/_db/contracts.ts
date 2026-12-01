import type { DatabaseDriver } from '../../types/database.js';

export type {
  AppConfigRepository,
  AppKvValueType,
  AttendanceAcademicYearFilters,
  AttendanceDailyFilters,
  AttendanceRepository,
  AttendanceStudentFilters,
  AttendanceUpsertInput,
  AuditLogCreateInput,
  AuditLogListFilters,
  AuditLogRepository,
  CacheStore,
  DatabaseDriver,
  DatabaseHealth,
  DataStore,
  DeviceHeartbeatInput,
  DeviceRepository,
  IdempotencyRepository,
  IdempotencyRow,
  IdempotencyStatus,
  InviteCreateInput,
  InvitePatchInput,
  InviteRepository,
  MemberCreateInput,
  MemberListFilters,
  MemberPatchInput,
  MemberRepository,
  MemberSortField,
  MemberSummary,
  PaginationFilter,
  PendingMemberCreateInput,
  PendingMemberFilters,
  PendingMemberPatchInput,
  PendingMemberRepository,
  RateLimitRepository,
  RateLimitRow,
  ReportCreateInput,
  ReportEvidenceCreateInput,
  ReportEvidenceRepository,
  ReportListFilters,
  ReportRepository,
  ReportVerifyResult,
  SessionCreateInput,
  SessionRecord,
  SessionRepository,
  SortDirection,
  StaffCreateInput,
  StaffPatchInput,
  StaffRepository,
  StoredAttendanceRow,
  StoredDeviceRow,
  StoredReportEvidenceRow,
  StoredStaffRow,
  SupportedStorageProvider,
  UnknownUidCreateInput,
  UnknownUidListFilters,
  UnknownUidRepository,
  ViolationCreateInput,
  ViolationListFilters,
  ViolationRepository,
  ViolationReviewResult
} from '../../types/database.js';

export const SUPPORTED_DRIVERS: readonly DatabaseDriver[] = ['postgres', 'sqlite'] as const;

export type SqliteSynchronousMode = 'NORMAL' | 'FULL';

export interface DatabaseFactoryOptions {
  driver?: string;
  databaseUrl?: string;
  directUrl?: string;
  poolMax?: number;
  idleTimeout?: number;
  connectTimeout?: number;
  ssl?: string;
  sqliteSynchronous?: SqliteSynchronousMode;
  autoMigrate?: boolean;
  env?: Record<string, string | undefined>;
}
