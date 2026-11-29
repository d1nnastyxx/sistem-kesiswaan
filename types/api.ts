import type { IncomingHttpHeaders } from 'node:http';
import type { AuditLog, StaffRecord, StoredConfig } from './auth.js';
import type { AttendanceRecord } from './attendance.js';
import type { DeviceInfo, UnknownUidLog, WifiConfig } from './device.js';
import type { ReportRecord } from './reports.js';
import type { Member, PendingMember, RegistrationInvite, RfidMapping } from './users.js';
import type { ViolationRecord } from './violations.js';

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD' | 'OPTIONS';

export type QueryParams = Record<string, string | string[] | undefined>;

/**
 * Request interface kompatibel dengan Vercel Serverless (`VercelRequest`),
 * Node.js standalone `server.ts`, dan unit test mock.
 */
export interface ApiRequest {
  method?: string;
  url?: string;
  headers: IncomingHttpHeaders & Record<string, string | string[] | undefined>;
  query?: QueryParams;
  body?: unknown;
  rawBodyLength?: number;
  socket?: { remoteAddress?: string };
}

/**
 * Response interface kompatibel dengan Vercel Serverless (`VercelResponse`),
 * adapter `server.ts`, dan unit test mock.
 */
export interface ApiResponse {
  statusCode: number;
  headersSent?: boolean;
  status(code: number): this;
  json(body: unknown): unknown;
  send(body: string | Buffer): unknown;
  setHeader(name: string, value: string | number | readonly string[]): unknown;
  getHeader?(name: string): string | number | string[] | undefined;
}

export type ApiHandler = (req: ApiRequest, res: ApiResponse) => Promise<unknown> | unknown;

export type ErrorCode =
  | 'VALIDATION_ERROR'
  | 'INVALID_JSON'
  | 'INVALID_PAYLOAD'
  | 'UNKNOWN_ACTION'
  | 'REWARD_NOT_ELIGIBLE'
  | 'INVALID_BACKUP'
  | 'UNAUTHORIZED'
  | 'INVALID_CREDENTIALS'
  | 'DEVICE_UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'ROOT_ONLY'
  | 'PASSWORD_CONFIRM_FAILED'
  | 'INVITE_INVALID'
  | 'INVITE_EXPIRED'
  | 'INVITE_FULL'
  | 'NOT_FOUND'
  | 'METHOD_NOT_ALLOWED'
  | 'CONFLICT'
  | 'UID_CONFLICT'
  | 'ALREADY_REVIEWED'
  | 'TX_IN_PROGRESS'
  | 'GONE'
  | 'ARCHIVE_REQUIRED'
  | 'PAYLOAD_TOO_LARGE'
  | 'RATE_LIMITED'
  | 'DAILY_LIMIT'
  | 'INTERNAL_ERROR'
  | 'STORAGE_NOT_CONFIGURED'
  | 'UPSTREAM_ERROR'
  | 'DB_UNAVAILABLE'
  | 'BAD_REQUEST'
  | (string & {});

export interface ApiErrorResponse {
  ok: false;
  code: ErrorCode;
  error: string;
  details?: string[];
}

export interface RateLimitResult {
  allowed: boolean;
  count: number;
  remaining: number;
  retryAfter: number;
}

export interface TxPendingMarker {
  __pending: true;
}

export type TxClaimResult<T = unknown> =
  | { state: 'none' }
  | { state: 'new' }
  | { state: 'cached'; result: T }
  | { state: 'pending' };

export interface IdempotentResult<T = unknown> {
  status: number;
  body: T;
  cache?: boolean;
}

export type BackupMode = 'replace' | 'merge';

export interface BackupData {
  members: Record<string, Member>;
  pending_members: Record<string, PendingMember>;
  staff: Record<string, StaffRecord>;
  invites: Record<string, RegistrationInvite>;
  devices: Record<string, DeviceInfo>;
  rfid_map: Record<string, RfidMapping>;
  violations: ViolationRecord[];
  reports: ReportRecord[];
  audit_staff: AuditLog[];
  unknown_logs: UnknownUidLog[];
  config: StoredConfig | null;
  device_wifi: WifiConfig | null;
  attendance: Record<string, Record<string, AttendanceRecord>>;
  attendance_user: Record<string, AttendanceRecord[]>;
}

export interface BackupCounts {
  members: number;
  staff: number;
  attendanceDays: number;
  violations: number;
  reports: number;
}

export interface BackupSnapshot {
  schema: 'kesiswaan-smada/backup';
  version: 1;
  appVersion: string;
  schoolName: string;
  createdAt: string;
  createdBy: string;
  scope: {
    attFrom: string | null;
    attTo: string | null;
  };
  counts: BackupCounts;
  data: BackupData;
}

export type HealthStatus = 'ok' | 'degraded' | 'down';

export interface HealthResponse {
  ok: boolean;
  status: HealthStatus;
  dbLatencyMs: number | null;
  activeDevices: number;
  version: string;
  timestamp: string;
  code?: ErrorCode;
  error?: string;
}
