import type {
  AppConfig,
  AuditLog,
  AuthUser,
  SanctionRule,
  Session,
  StaffSummary
} from '@shared/auth';
import type { AttendanceRecapRow, AttendanceRecord, TapResponse } from '@shared/attendance';
import type { DeviceInfo, PendingUidCapture, UnknownUidLog, WifiConfig } from '@shared/device';
import type { AnonymousReportRecord, Evidence, ReportRecord } from '@shared/reports';
import type {
  BulkImportSkipped,
  PublicInviteInfo,
  PublicMember,
  PublicPendingMember,
  RegistrationInvite
} from '@shared/users';
import type { RewardRule, ViolationRecord, ViolationRule, YearArchive } from '@shared/violations';
import type { BackupCounts, BackupMode, BackupSnapshot, ErrorCode, HealthResponse } from '@shared/api';

export interface OfflineQueuedResponse {
  ok: true;
  offlineQueued: true;
  status: 'QUEUED';
  message: string;
}

export interface AuthSessionResponse {
  user: Session;
  config: AppConfig;
  staff: StaffSummary[];
  auditLogs: AuditLog[];
}

export interface LoginResponse {
  token: string;
  user: AuthUser;
}

export interface SaveConfigResponse {
  ok: true;
  config: AppConfig;
}

export interface StaffUsersResponse {
  members: PublicMember[];
  pending: PublicPendingMember[];
  invites: RegistrationInvite[];
}

export interface StudentProfileResponse {
  me: PublicMember;
}

export interface CreateInviteResponse {
  ok: true;
  invite: RegistrationInvite;
}

export interface ApproveAllPendingResponse {
  ok: true;
  count: number;
}

export interface SelfRegisterResponse {
  ok: true;
  message: string;
}

export interface BulkImportResponse {
  ok: true;
  imported: number;
  skipped: BulkImportSkipped[];
}

export interface AttendanceRecapResponse {
  date: string;
  records: AttendanceRecapRow[];
}

export interface AttendanceHistoryResponse {
  date: string;
  history: AttendanceRecord[];
}

export interface ManualAttendanceResponse {
  ok: true;
  record: AttendanceRecord;
}

export interface StaffViolationsResponse {
  rules: ViolationRule[];
  rewards: RewardRule[];
  violations: ViolationRecord[];
  sanctions: readonly SanctionRule[];
  maxPoints: number;
}

export interface StudentViolationsResponse {
  violations: ViolationRecord[];
  sanctions: readonly SanctionRule[];
  maxPoints: number;
}

export interface SubmitViolationResponse {
  ok: true;
  violation: ViolationRecord;
}

export interface AddRewardResponse {
  ok: true;
  nextPoints: number;
}

export interface ResetYearResponse {
  ok: true;
  resetCount: number;
  archiveId: string;
}

export interface AdminReportsResponse {
  reports: ReportRecord[];
}

export interface StudentReportsResponse {
  reports: AnonymousReportRecord[];
}

export interface InitUploadResponse {
  provider: 'vercel' | 'supabase' | 'gdrive';
  uploadUrl?: string;
}

export interface SubmitReportResponse {
  ok: true;
  reportId: string;
}

export interface VerifyReportResponse {
  ok: true;
  report: ReportRecord;
}

export interface DeviceStatusResponse {
  devices: DeviceInfo[];
  wifi: Partial<WifiConfig>;
  unknownLogs: UnknownUidLog[];
  regModeActive: boolean;
}

export interface PollUidResponse {
  pending: PendingUidCapture | null;
}

export interface SaveWifiResponse {
  ok: true;
  wifi: WifiConfig;
}

export interface SetRegModeResponse {
  ok: true;
  enabled: boolean;
}

export interface RestoreBackupResponse {
  ok: true;
  mode: BackupMode;
  restored: BackupCounts;
  dryRun?: boolean;
  counts?: BackupCounts | null;
}

export type {
  BackupSnapshot,
  ErrorCode,
  Evidence,
  HealthResponse,
  PublicInviteInfo,
  TapResponse,
  YearArchive
};
