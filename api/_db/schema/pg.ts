import { sql } from 'drizzle-orm';
import {
  bigint,
  bigserial,
  boolean,
  check,
  index,
  integer,
  pgTable,
  text,
  uniqueIndex,
  varchar
} from 'drizzle-orm/pg-core';

// =========================================================
// TABLE 1 — members (NISN VARCHAR(18) — leading zeros preserved)
// =========================================================
export const pgMembers = pgTable(
  'members',
  {
    nisn: varchar('nisn', { length: 18 }).primaryKey(),
    name: varchar('name', { length: 120 }).notNull(),
    kelas: varchar('kelas', { length: 32 }).notNull().default(''),
    type: varchar('type', { length: 16 }).notNull().default('siswa'),
    uid: varchar('uid', { length: 32 }),
    pinHash: text('pin_hash'),
    points: integer('points').notNull().default(0),
    inviteCode: varchar('invite_code', { length: 32 }),
    registeredAt: bigint('registered_at', { mode: 'number' }),
    createdAt: bigint('created_at', { mode: 'number' }).notNull(),
    updatedAt: bigint('updated_at', { mode: 'number' }).notNull()
  },
  (table) => [
    uniqueIndex('idx_members_uid_unique').on(table.uid).where(sql`${table.uid} IS NOT NULL`),
    index('idx_members_kelas').on(table.kelas),
    check('chk_members_points_range', sql`${table.points} >= 0 AND ${table.points} <= 250`),
    check('chk_members_type', sql`${table.type} IN ('siswa', 'guru')`)
  ]
);

// =========================================================
// TABLE 2 — pending_members
// =========================================================
export const pgPendingMembers = pgTable(
  'pending_members',
  {
    nisn: varchar('nisn', { length: 18 }).primaryKey(),
    name: text('name').notNull(),
    kelas: text('kelas').notNull().default(''),
    type: text('type').notNull().default('siswa'),
    uid: text('uid'),
    pinHash: text('pin_hash'),
    points: integer('points').notNull().default(0),
    inviteCode: varchar('invite_code', { length: 32 }),
    registeredAt: bigint('registered_at', { mode: 'number' })
  },
  (table) => [
    index('idx_pending_members_invite').on(table.inviteCode),
    check('chk_pending_points_range', sql`${table.points} >= 0 AND ${table.points} <= 250`),
    check('chk_pending_type', sql`${table.type} IN ('siswa', 'guru')`)
  ]
);

// =========================================================
// TABLE 3 — staff
// =========================================================
export const pgStaff = pgTable(
  'staff',
  {
    username: varchar('username', { length: 40 }).primaryKey(),
    fullName: text('full_name').notNull(),
    role: text('role').notNull(),
    active: boolean('active').notNull().default(true),
    passHash: text('pass_hash').notNull(),
    tokenVersion: integer('token_version').notNull().default(1),
    revokedAt: bigint('revoked_at', { mode: 'number' }),
    createdAt: bigint('created_at', { mode: 'number' }).notNull(),
    updatedAt: bigint('updated_at', { mode: 'number' }).notNull()
  },
  (table) => [
    check('chk_staff_role', sql`${table.role} IN ('super_admin', 'tatib', 'viewer')`),
    check('chk_staff_token_version', sql`${table.tokenVersion} >= 1`)
  ]
);

// =========================================================
// TABLE 4 — invites
// =========================================================
export const pgInvites = pgTable(
  'invites',
  {
    code: varchar('code', { length: 32 }).primaryKey(),
    kelas: text('kelas').notNull(),
    quota: integer('quota').notNull(),
    used: integer('used').notNull().default(0),
    active: boolean('active').notNull().default(true),
    createdAtMs: bigint('created_at_ms', { mode: 'number' }).notNull(),
    expiresAt: bigint('expires_at', { mode: 'number' }).notNull(),
    createdBy: text('created_by').notNull()
  },
  (table) => [
    index('idx_invites_active_expires').on(table.active, table.expiresAt),
    check('chk_invites_quota_nonneg', sql`${table.quota} >= 0`),
    check('chk_invites_used_nonneg', sql`${table.used} >= 0`),
    check('chk_invites_used_lte_quota', sql`${table.used} <= ${table.quota}`)
  ]
);

// =========================================================
// TABLE 5 — attendance_records (single source of truth)
// =========================================================
export const pgAttendanceRecords = pgTable(
  'attendance_records',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    date: varchar('date', { length: 10 }).notNull(),
    nisn: varchar('nisn', { length: 18 }).notNull(),
    academicYear: varchar('academic_year', { length: 16 }).notNull(),
    name: text('name').notNull(),
    kelas: text('kelas').notNull().default(''),
    status: text('status').notNull(),
    checkIn: text('check_in'),
    checkOut: text('check_out'),
    lateMinutes: integer('late_minutes').notNull().default(0),
    method: text('method').notNull(),
    notes: text('notes'),
    updatedAt: bigint('updated_at', { mode: 'number' }).notNull()
  },
  (table) => [
    uniqueIndex('uq_attendance_date_nisn').on(table.date, table.nisn),
    index('idx_attendance_nisn_date').on(table.nisn, table.date),
    index('idx_attendance_year_date').on(table.academicYear, table.date),
    check(
      'chk_attendance_status',
      sql`${table.status} IN ('HADIR', 'TERLAMBAT', 'SAKIT', 'IZIN', 'ALFA')`
    ),
    check('chk_attendance_method', sql`${table.method} IN ('RFID', 'QR', 'MANUAL')`),
    check('chk_attendance_late_minutes', sql`${table.lateMinutes} >= 0`)
  ]
);

// =========================================================
// TABLE 6 — violations
// =========================================================
export const pgViolations = pgTable(
  'violations',
  {
    id: varchar('id', { length: 32 }).primaryKey(),
    type: text('type').notNull(),
    nisn: varchar('nisn', { length: 18 }).notNull(),
    academicYear: varchar('academic_year', { length: 16 }).notNull(),
    name: text('name').notNull(),
    kelas: text('kelas').notNull().default(''),
    ruleTitle: text('rule_title').notNull(),
    points: integer('points').notNull(),
    notes: text('notes'),
    status: text('status').notNull(),
    submittedBy: text('submitted_by').notNull(),
    reviewedBy: text('reviewed_by'),
    reviewedAt: bigint('reviewed_at', { mode: 'number' }),
    createdAt: bigint('created_at', { mode: 'number' }).notNull()
  },
  (table) => [
    index('idx_violations_nisn_status').on(table.nisn, table.status),
    index('idx_violations_status_created').on(table.status, table.createdAt),
    index('idx_violations_academic_year').on(table.academicYear),
    check('chk_violations_type', sql`${table.type} IN ('violation', 'reward')`),
    check('chk_violations_status', sql`${table.status} IN ('pending', 'approved', 'rejected')`)
  ]
);

// =========================================================
// TABLE 7 — reports
// =========================================================
export const pgReports = pgTable(
  'reports',
  {
    id: varchar('id', { length: 32 }).primaryKey(),
    reporterId: text('reporter_id').notNull(),
    reporterName: text('reporter_name').notNull(),
    reporterRole: text('reporter_role').notNull(),
    reportedNisn: varchar('reported_nisn', { length: 18 }),
    reportedName: text('reported_name'),
    reportedKelas: text('reported_kelas'),
    chronology: text('chronology').notNull(),
    status: text('status').notNull().default('pending'),
    reviewNote: text('review_note'),
    reviewedBy: text('reviewed_by'),
    reviewedAt: bigint('reviewed_at', { mode: 'number' }),
    createdAt: bigint('created_at', { mode: 'number' }).notNull()
  },
  (table) => [
    index('idx_reports_reporter_created').on(table.reporterId, table.createdAt),
    index('idx_reports_status_created').on(table.status, table.createdAt),
    check('chk_reports_status', sql`${table.status} IN ('pending', 'valid', 'rejected')`)
  ]
);

// =========================================================
// TABLE 8 — report_evidences (FK ON DELETE CASCADE)
// =========================================================
export const pgReportEvidences = pgTable(
  'report_evidences',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    reportId: varchar('report_id', { length: 32 })
      .notNull()
      .references(() => pgReports.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    mimeType: text('mime_type').notNull(),
    url: text('url').notNull(),
    driveId: text('drive_id'),
    storageProvider: text('storage_provider').notNull(),
    sortOrder: integer('sort_order').notNull().default(0)
  },
  (table) => [
    index('idx_report_evidences_report').on(table.reportId, table.sortOrder),
    check(
      'chk_report_evidences_provider',
      sql`${table.storageProvider} IN ('vercel', 'supabase', 'gdrive', 'inline')`
    )
  ]
);

// =========================================================
// TABLE 9 — devices
// =========================================================
export const pgDevices = pgTable('devices', {
  deviceId: varchar('device_id', { length: 32 }).primaryKey(),
  lastSeen: bigint('last_seen', { mode: 'number' }),
  ip: text('ip'),
  bufferCount: integer('buffer_count').notNull().default(0),
  lastUid: text('last_uid')
});

// =========================================================
// TABLE 10 — unknown_uid_logs
// =========================================================
export const pgUnknownUidLogs = pgTable(
  'unknown_uid_logs',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    uid: text('uid').notNull(),
    deviceId: varchar('device_id', { length: 32 }),
    loggedAt: bigint('logged_at', { mode: 'number' }).notNull()
  },
  (table) => [index('idx_unknown_uid_logged').on(table.loggedAt)]
);

// =========================================================
// TABLE 11 — audit_logs
// =========================================================
export const pgAuditLogs = pgTable(
  'audit_logs',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    loggedAt: bigint('logged_at', { mode: 'number' }).notNull(),
    actor: text('actor').notNull(),
    role: text('role').notNull(),
    action: text('action').notNull(),
    target: text('target'),
    detail: text('detail')
  },
  (table) => [
    index('idx_audit_logged_at').on(table.loggedAt),
    index('idx_audit_actor').on(table.actor, table.loggedAt)
  ]
);

// =========================================================
// TABLE 12 — app_kv
// =========================================================
export const pgAppKv = pgTable(
  'app_kv',
  {
    key: varchar('key', { length: 160 }).primaryKey(),
    value: text('value').notNull(),
    valueType: text('value_type').notNull(),
    updatedAt: bigint('updated_at', { mode: 'number' }).notNull(),
    expiresAt: bigint('expires_at', { mode: 'number' })
  },
  (table) => [
    index('idx_app_kv_expires').on(table.expiresAt),
    check(
      'chk_app_kv_value_type',
      sql`${table.valueType} IN ('json', 'string', 'number', 'boolean')`
    )
  ]
);

// =========================================================
// TABLE 13 — sessions
// =========================================================
export const pgSessions = pgTable(
  'sessions',
  {
    token: varchar('token', { length: 128 }).primaryKey(),
    userId: text('user_id').notNull(),
    fullName: text('full_name').notNull(),
    role: text('role').notNull(),
    kelas: text('kelas'),
    memberType: text('member_type'),
    iat: bigint('iat', { mode: 'number' }).notNull(),
    tokenVersion: integer('token_version').notNull().default(0),
    expiresAt: bigint('expires_at', { mode: 'number' }).notNull()
  },
  (table) => [
    index('idx_sessions_expires').on(table.expiresAt),
    index('idx_sessions_user').on(table.userId)
  ]
);

// =========================================================
// TABLE 14 — idempotency_tx
// =========================================================
export const pgIdempotencyTx = pgTable(
  'idempotency_tx',
  {
    txId: varchar('tx_id', { length: 64 }).primaryKey(),
    status: text('status').notNull(),
    responseJson: text('response_json'),
    expiresAt: bigint('expires_at', { mode: 'number' }).notNull()
  },
  (table) => [
    index('idx_idempotency_expires').on(table.expiresAt),
    check('chk_idempotency_status', sql`${table.status} IN ('pending', 'done')`)
  ]
);

// =========================================================
// TABLE 15 — rate_limits
// =========================================================
export const pgRateLimits = pgTable(
  'rate_limits',
  {
    rlKey: varchar('rl_key', { length: 160 }).primaryKey(),
    count: integer('count').notNull(),
    expiresAt: bigint('expires_at', { mode: 'number' }).notNull()
  },
  (table) => [
    index('idx_rate_limits_expires').on(table.expiresAt),
    check('chk_rate_limits_count', sql`${table.count} >= 0`)
  ]
);

export const pgSchema = {
  members: pgMembers,
  pendingMembers: pgPendingMembers,
  staff: pgStaff,
  invites: pgInvites,
  attendanceRecords: pgAttendanceRecords,
  violations: pgViolations,
  reports: pgReports,
  reportEvidences: pgReportEvidences,
  devices: pgDevices,
  unknownUidLogs: pgUnknownUidLogs,
  auditLogs: pgAuditLogs,
  appKv: pgAppKv,
  sessions: pgSessions,
  idempotencyTx: pgIdempotencyTx,
  rateLimits: pgRateLimits
};

export type PgSchema = typeof pgSchema;
