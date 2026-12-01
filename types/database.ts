import type {
  AttendanceMethod,
  AttendanceRecapRow,
  AttendanceRecord,
  AttendanceStatus
} from './attendance.js';
import type { AuditLog, AuthUser, StaffRecord, StaffRole, UserRole } from './auth.js';
import type { DeviceInfo, UnknownUidLog } from './device.js';
import type { Evidence, ReportRecord, ReportStatus } from './reports.js';
import type { Member, MemberType, PendingMember, RegistrationInvite } from './users.js';
import type { ViolationEntryType, ViolationRecord, ViolationStatus } from './violations.js';

export type DatabaseDriver = 'postgres' | 'sqlite';

export type SupportedStorageProvider = 'vercel' | 'supabase' | 'gdrive' | 'inline';

export type AppKvValueType = 'json' | 'string' | 'number' | 'boolean';

export interface DatabaseHealth {
  readonly ok: boolean;
  readonly driver: DatabaseDriver;
  readonly latencyMs: number | null;
  readonly error?: string;
}

export interface PaginationFilter {
  limit?: number;
  offset?: number;
}

export type MemberSortField = 'nisn' | 'name' | 'kelas' | 'points';
export type SortDirection = 'asc' | 'desc';

export interface MemberListFilters extends PaginationFilter {
  kelas?: string;
  type?: MemberType;
  excludeType?: MemberType;
  search?: string;
  hasUid?: boolean;
  sortBy?: MemberSortField;
  sortDir?: SortDirection;
}

export interface MemberSummary {
  nisn: string;
  name: string;
  kelas: string;
  type: MemberType;
  uid: string;
  points: number;
}

export interface MemberCreateInput {
  nisn: string;
  name: string;
  kelas?: string;
  type?: MemberType;
  uid?: string | null;
  pinHash?: string | null;
  points?: number;
  inviteCode?: string | null;
  registeredAt?: number | null;
  createdAt?: number;
  updatedAt?: number;
}

export interface MemberPatchInput {
  name?: string;
  kelas?: string;
  type?: MemberType;
  uid?: string | null;
  pinHash?: string | null;
  points?: number;
  inviteCode?: string | null;
  registeredAt?: number | null;
  updatedAt?: number;
}

export interface PendingMemberFilters extends PaginationFilter {
  kelas?: string;
  inviteCode?: string;
}

export interface PendingMemberCreateInput {
  nisn: string;
  name: string;
  kelas?: string;
  type?: MemberType;
  uid?: string | null;
  pinHash?: string | null;
  points?: number;
  inviteCode?: string | null;
  registeredAt?: number | null;
}

export interface PendingMemberPatchInput {
  name?: string;
  kelas?: string;
  type?: MemberType;
  uid?: string | null;
  pinHash?: string | null;
  points?: number;
  inviteCode?: string | null;
  registeredAt?: number | null;
}

export interface StoredStaffRow extends StaffRecord {
  username: string;
  tokenVersion: number;
  revokedAt: number | null;
  createdAt: number;
  updatedAt: number;
}

export interface StaffCreateInput {
  username: string;
  fullName: string;
  role: StaffRole;
  active?: boolean;
  passHash: string;
  tokenVersion?: number;
  revokedAt?: number | null;
  createdAt?: number;
  updatedAt?: number;
}

export interface StaffPatchInput {
  fullName?: string;
  role?: StaffRole;
  active?: boolean;
  passHash?: string;
  tokenVersion?: number;
  revokedAt?: number | null;
  updatedAt?: number;
}

export interface InviteCreateInput {
  code: string;
  kelas: string;
  quota: number;
  used?: number;
  active?: boolean;
  createdAtMs: number;
  expiresAt: number;
  createdBy: string;
}

export interface InvitePatchInput {
  kelas?: string;
  quota?: number;
  used?: number;
  active?: boolean;
  expiresAt?: number;
}

export interface AttendanceDailyFilters extends PaginationFilter {
  kelas?: string;
  status?: AttendanceStatus;
}

export interface AttendanceStudentFilters extends PaginationFilter {
  fromDate?: string;
  toDate?: string;
  academicYear?: string;
}

export interface AttendanceAcademicYearFilters extends PaginationFilter {
  fromDate?: string;
  toDate?: string;
  kelas?: string;
}

export interface AttendanceUpsertInput {
  date: string;
  nisn: string;
  academicYear?: string;
  name: string;
  kelas: string;
  status: AttendanceStatus;
  checkIn?: string | null;
  checkOut?: string | null;
  lateMinutes?: number;
  method: AttendanceMethod;
  notes?: string | null;
  updatedAt?: number;
}

export interface StoredAttendanceRow extends AttendanceRecord {
  id: number;
  academicYear: string;
  updatedAt: number;
}

export interface ViolationListFilters extends PaginationFilter {
  nisn?: string;
  status?: ViolationStatus;
  type?: ViolationEntryType;
  academicYear?: string;
}

export interface ViolationCreateInput {
  id: string;
  type: ViolationEntryType;
  nisn: string;
  academicYear?: string;
  name: string;
  kelas: string;
  ruleTitle: string;
  points: number;
  notes?: string | null;
  status: ViolationStatus;
  submittedBy: string;
  reviewedBy?: string | null;
  reviewedAt?: number | null;
  createdAt?: number;
}

export interface ViolationReviewResult {
  updated: boolean;
  violation: ViolationRecord | null;
  nextPoints: number | null;
}

export interface ReportListFilters extends PaginationFilter {
  reporterId?: string;
  status?: ReportStatus;
}

export interface ReportCreateInput {
  id: string;
  reporterId: string;
  reporterName: string;
  reporterRole: UserRole;
  reportedNisn?: string | null;
  reportedName?: string | null;
  reportedKelas?: string | null;
  chronology: string;
  status?: ReportStatus;
  reviewNote?: string | null;
  reviewedBy?: string | null;
  reviewedAt?: number | null;
  createdAt?: number;
  evidences?: ReportEvidenceCreateInput[];
}

export interface ReportEvidenceCreateInput {
  reportId: string;
  name: string;
  mimeType: string;
  url: string;
  driveId?: string | null;
  storageProvider: SupportedStorageProvider;
  sortOrder?: number;
}

export interface StoredReportEvidenceRow extends Evidence {
  id: number;
  reportId: string;
  storageProvider: SupportedStorageProvider;
  sortOrder: number;
}

export interface ReportVerifyResult {
  updated: boolean;
  report: ReportRecord | null;
}

export interface DeviceHeartbeatInput {
  deviceId: string;
  lastSeen?: number | null;
  ip?: string | null;
  bufferCount?: number;
  lastUid?: string | null;
}

export interface StoredDeviceRow extends DeviceInfo {
  lastSeenMs: number | null;
}

export interface UnknownUidCreateInput {
  uid: string;
  deviceId?: string | null;
  loggedAt?: number;
}

export interface UnknownUidListFilters extends PaginationFilter {
  uid?: string;
  deviceId?: string;
}

export interface AuditLogCreateInput {
  loggedAt?: number;
  actor: string;
  role: UserRole;
  action: string;
  target?: string | null;
  detail?: string | null;
}

export interface AuditLogListFilters extends PaginationFilter {
  actor?: string;
  action?: string;
}

export interface SessionRecord extends AuthUser {
  token: string;
  iat: number;
  tokenVersion: number;
  expiresAt: number;
}

export interface SessionCreateInput {
  token: string;
  userId: string;
  fullName: string;
  role: UserRole;
  kelas?: string | null;
  memberType?: MemberType | null;
  iat: number;
  tokenVersion: number;
  expiresAt: number;
}

export type IdempotencyStatus = 'pending' | 'done';

export interface IdempotencyRow {
  txId: string;
  status: IdempotencyStatus;
  responseJson: string | null;
  expiresAt: number;
}

export interface RateLimitRow {
  rlKey: string;
  count: number;
  expiresAt: number;
}

export interface MemberRepository {
  getByNisn(nisn: string): Promise<Member | null>;
  getByUid(uid: string): Promise<Member | null>;
  list(filters?: MemberListFilters): Promise<Member[]>;
  create(member: MemberCreateInput): Promise<Member>;
  update(nisn: string, patch: MemberPatchInput): Promise<Member | null>;
  upsert(member: MemberCreateInput): Promise<Member>;
  delete(nisn: string): Promise<boolean>;
  deleteAll(): Promise<number>;
  bulkImport(members: MemberCreateInput[]): Promise<number>;
  findSummaryByUid(uid: string): Promise<MemberSummary | null>;
  adjustPointsAtomically(nisn: string, delta: number, maxPoints: number): Promise<number | null>;
  resetAllPoints(): Promise<number>;
}

export interface PendingMemberRepository {
  getByNisn(nisn: string): Promise<PendingMember | null>;
  list(filters?: PendingMemberFilters): Promise<PendingMember[]>;
  create(member: PendingMemberCreateInput): Promise<PendingMember>;
  update(nisn: string, patch: PendingMemberPatchInput): Promise<PendingMember | null>;
  upsert(member: PendingMemberCreateInput): Promise<PendingMember>;
  delete(nisn: string): Promise<boolean>;
  deleteAll(): Promise<number>;
}

export interface StaffRepository {
  getByUsername(username: string): Promise<StoredStaffRow | null>;
  list(): Promise<StoredStaffRow[]>;
  create(staff: StaffCreateInput): Promise<StoredStaffRow>;
  update(username: string, patch: StaffPatchInput): Promise<StoredStaffRow | null>;
  upsert(staff: StaffCreateInput): Promise<StoredStaffRow>;
  delete(username: string): Promise<boolean>;
  deleteAll(): Promise<number>;
  incrementTokenVersion(username: string): Promise<number | null>;
  revokeSessions(username: string, revokedAt: number): Promise<boolean>;
}

export interface InviteRepository {
  getByCode(code: string): Promise<RegistrationInvite | null>;
  list(): Promise<RegistrationInvite[]>;
  create(invite: InviteCreateInput): Promise<RegistrationInvite>;
  update(code: string, patch: InvitePatchInput): Promise<RegistrationInvite | null>;
  upsert(invite: InviteCreateInput): Promise<RegistrationInvite>;
  deleteAll(): Promise<number>;
  consumeQuotaAtomically(code: string, nowMs: number): Promise<RegistrationInvite | null>;
}

export interface AttendanceRepository {
  getByDateAndNisn(date: string, nisn: string): Promise<AttendanceRecord | null>;
  listDaily(date: string, filters?: AttendanceDailyFilters): Promise<AttendanceRecord[]>;
  listByStudent(nisn: string, filters?: AttendanceStudentFilters): Promise<AttendanceRecord[]>;
  listByAcademicYear(
    academicYear: string,
    filters?: AttendanceAcademicYearFilters
  ): Promise<StoredAttendanceRow[]>;
  listByDateRange(fromDate?: string, toDate?: string): Promise<StoredAttendanceRow[]>;
  insertFirstTapIfAbsent(record: AttendanceUpsertInput): Promise<boolean>;
  upsertTap(record: AttendanceUpsertInput): Promise<AttendanceRecord>;
  checkOut(date: string, nisn: string, checkOutTime: string): Promise<AttendanceRecord | null>;
  getDailyRecap(date: string, kelas?: string): Promise<AttendanceRecapRow[]>;
  getStudentHistory(nisn: string, filters?: AttendanceStudentFilters): Promise<AttendanceRecord[]>;
  deleteByDate(date: string): Promise<number>;
  deleteAll(): Promise<number>;
}

export interface ViolationRepository {
  getById(id: string): Promise<ViolationRecord | null>;
  list(filters?: ViolationListFilters): Promise<ViolationRecord[]>;
  create(violation: ViolationCreateInput): Promise<ViolationRecord>;
  reviewAtomically(
    id: string,
    decision: Exclude<ViolationStatus, 'pending'>,
    reviewer: string,
    reviewedAtMs: number,
    maxPoints: number
  ): Promise<ViolationReviewResult>;
  listByAcademicYear(
    academicYear: string,
    filters?: ViolationListFilters
  ): Promise<ViolationRecord[]>;
  deleteAll(): Promise<number>;
}

export interface ReportRepository {
  getById(id: string): Promise<ReportRecord | null>;
  list(filters?: ReportListFilters): Promise<ReportRecord[]>;
  create(report: ReportCreateInput): Promise<ReportRecord>;
  verifyAtomically(
    id: string,
    decision: Exclude<ReportStatus, 'pending'>,
    reviewer: string,
    reviewNote: string,
    reviewedAtMs: number
  ): Promise<ReportVerifyResult>;
  deleteAll(): Promise<number>;
}

export interface ReportEvidenceRepository {
  listByReportId(reportId: string): Promise<StoredReportEvidenceRow[]>;
  listByReportIds(reportIds: readonly string[]): Promise<Map<string, StoredReportEvidenceRow[]>>;
  createMany(evidences: ReportEvidenceCreateInput[]): Promise<number>;
  deleteByReportId(reportId: string): Promise<number>;
  deleteAll(): Promise<number>;
}

export interface DeviceRepository {
  getByDeviceId(deviceId: string): Promise<StoredDeviceRow | null>;
  list(): Promise<StoredDeviceRow[]>;
  upsertHeartbeat(device: DeviceHeartbeatInput): Promise<StoredDeviceRow>;
  deleteAll(): Promise<number>;
}

export interface UnknownUidRepository {
  create(entry: UnknownUidCreateInput): Promise<UnknownUidLog>;
  list(filters?: UnknownUidListFilters): Promise<UnknownUidLog[]>;
  deleteAll(): Promise<number>;
}

export interface AuditLogRepository {
  create(entry: AuditLogCreateInput): Promise<AuditLog>;
  list(filters?: AuditLogListFilters): Promise<AuditLog[]>;
  deleteAll(): Promise<number>;
}

export interface AppConfigRepository {
  get<T = unknown>(key: string, nowMs?: number): Promise<T | null>;
  getMany(keys: readonly string[], nowMs?: number): Promise<Record<string, unknown>>;
  set<T = unknown>(key: string, value: T, expiresAtMs?: number | null): Promise<void>;
  delete(key: string): Promise<boolean>;
  deleteExpired(nowMs: number): Promise<number>;
}

export interface SessionRepository {
  create(session: SessionCreateInput): Promise<SessionRecord>;
  getByToken(token: string, nowMs?: number): Promise<SessionRecord | null>;
  deleteByToken(token: string): Promise<boolean>;
  deleteByUserId(userId: string): Promise<number>;
  deleteExpired(nowMs: number): Promise<number>;
}

export interface IdempotencyRepository {
  getByTxId(txId: string, nowMs?: number): Promise<IdempotencyRow | null>;
  createPending(txId: string, expiresAtMs: number, nowMs?: number): Promise<boolean>;
  complete(txId: string, responseJson: string, expiresAtMs: number): Promise<void>;
  deleteByTxId(txId: string): Promise<boolean>;
  deleteExpired(nowMs: number): Promise<number>;
}

export interface RateLimitRepository {
  increment(key: string, windowSeconds: number, nowMs?: number): Promise<RateLimitRow>;
  get(key: string, nowMs?: number): Promise<RateLimitRow | null>;
  delete(key: string): Promise<boolean>;
  listByPrefix(prefix: string, nowMs?: number): Promise<RateLimitRow[]>;
  deleteExpired(nowMs: number): Promise<number>;
}

export interface DataStore {
  readonly driver: DatabaseDriver;
  readonly members: MemberRepository;
  readonly pendingMembers: PendingMemberRepository;
  readonly staff: StaffRepository;
  readonly invites: InviteRepository;
  readonly attendance: AttendanceRepository;
  readonly violations: ViolationRepository;
  readonly reports: ReportRepository;
  readonly reportEvidences: ReportEvidenceRepository;
  readonly devices: DeviceRepository;
  readonly unknownUidLogs: UnknownUidRepository;
  readonly auditLogs: AuditLogRepository;
  readonly appConfig: AppConfigRepository;
  readonly sessions: SessionRepository;
  readonly idempotency: IdempotencyRepository;
  readonly rateLimits: RateLimitRepository;

  ping(): Promise<string>;
  healthCheck(): Promise<DatabaseHealth>;
  transaction<T>(callback: (tx: DataStore) => Promise<T>): Promise<T>;
  close(): Promise<void>;
  /** Hapus seluruh isi tabel — HANYA untuk test disposable database. */
  _resetForTests?(): Promise<void>;
}

export interface CacheStore {
  readonly provider: 'noop' | 'upstash' | 'tcp';
  get<T>(key: string): Promise<T | null>;
  set<T>(key: string, value: T, ttlSeconds: number): Promise<void>;
  delete(key: string): Promise<void>;
  deleteMany(keys: readonly string[]): Promise<void>;
  close(): Promise<void>;
}
