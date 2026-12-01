import { sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  sqliteTable,
  text,
  uniqueIndex
} from 'drizzle-orm/sqlite-core';

// =========================================================
// TABLE 1 — members (NISN TEXT — leading zeros preserved)
// =========================================================
export const sqliteMembers = sqliteTable(
  'members',
  {
    nisn: text('nisn').primaryKey(),
    name: text('name').notNull(),
    kelas: text('kelas').notNull().default(''),
    type: text('type').notNull().default('siswa'),
    uid: text('uid'),
    pinHash: text('pin_hash'),
    points: integer('points').notNull().default(0),
    inviteCode: text('invite_code'),
    registeredAt: integer('registered_at', { mode: 'number' }),
    createdAt: integer('created_at', { mode: 'number' }).notNull(),
    updatedAt: integer('updated_at', { mode: 'number' }).notNull()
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
export const sqlitePendingMembers = sqliteTable(
  'pending_members',
  {
    nisn: text('nisn').primaryKey(),
    name: text('name').notNull(),
    kelas: text('kelas').notNull().default(''),
    type: text('type').notNull().default('siswa'),
    uid: text('uid'),
    pinHash: text('pin_hash'),
    points: integer('points').notNull().default(0),
    inviteCode: text('invite_code'),
    registeredAt: integer('registered_at', { mode: 'number' })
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
export const sqliteStaff = sqliteTable(
  'staff',
  {
    username: text('username').primaryKey(),
    fullName: text('full_name').notNull(),
    role: text('role').notNull(),
    active: integer('active', { mode: 'boolean' }).notNull().default(true),
    passHash: text('pass_hash').notNull(),
    tokenVersion: integer('token_version').notNull().default(1),
    revokedAt: integer('revoked_at', { mode: 'number' }),
    createdAt: integer('created_at', { mode: 'number' }).notNull(),
    updatedAt: integer('updated_at', { mode: 'number' }).notNull()
  },
  (table) => [
    check('chk_staff_role', sql`${table.role} IN ('super_admin', 'tatib', 'viewer')`),
    check('chk_staff_token_version', sql`${table.tokenVersion} >= 1`)
  ]
);

// =========================================================
// TABLE 4 — invites
// =========================================================
export const sqliteInvites = sqliteTable(
  'invites',
  {
    code: text('code').primaryKey(),
    kelas: text('kelas').notNull(),
    quota: integer('quota').notNull(),
    used: integer('used').notNull().default(0),
    active: integer('active', { mode: 'boolean' }).notNull().default(true),
    createdAtMs: integer('created_at_ms', { mode: 'number' }).notNull(),
    expiresAt: integer('expires_at', { mode: 'number' }).notNull(),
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
export const sqliteAttendanceRecords = sqliteTable(
  'attendance_records',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    date: text('date').notNull(),
    nisn: text('nisn').notNull(),
    academicYear: text('academic_year').notNull(),
    name: text('name').notNull(),
    kelas: text('kelas').notNull().default(''),
    status: text('status').notNull(),
    checkIn: text('check_in'),
    checkOut: text('check_out'),
    lateMinutes: integer('late_minutes').notNull().default(0),
    method: text('method').notNull(),
    notes: text('notes'),
    updatedAt: integer('updated_at', { mode: 'number' }).notNull()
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
export const sqliteViolations = sqliteTable(
  'violations',
  {
    id: text('id').primaryKey(),
    type: text('type').notNull(),
    nisn: text('nisn').notNull(),
    academicYear: text('academic_year').notNull(),
    name: text('name').notNull(),
    kelas: text('kelas').notNull().default(''),
    ruleTitle: text('rule_title').notNull(),
    points: integer('points').notNull(),
    notes: text('notes'),
    status: text('status').notNull(),
    submittedBy: text('submitted_by').notNull(),
    reviewedBy: text('reviewed_by'),
    reviewedAt: integer('reviewed_at', { mode: 'number' }),
    createdAt: integer('created_at', { mode: 'number' }).notNull()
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
export const sqliteReports = sqliteTable(
  'reports',
  {
    id: text('id').primaryKey(),
    reporterId: text('reporter_id').notNull(),
    reporterName: text('reporter_name').notNull(),
    reporterRole: text('reporter_role').notNull(),
    reportedNisn: text('reported_nisn'),
    reportedName: text('reported_name'),
    reportedKelas: text('reported_kelas'),
    chronology: text('chronology').notNull(),
    status: text('status').notNull().default('pending'),
    reviewNote: text('review_note'),
    reviewedBy: text('reviewed_by'),
    reviewedAt: integer('reviewed_at', { mode: 'number' }),
    createdAt: integer('created_at', { mode: 'number' }).notNull()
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
export const sqliteReportEvidences = sqliteTable(
  'report_evidences',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    reportId: text('report_id')
      .notNull()
      .references(() => sqliteReports.id, { onDelete: 'cascade' }),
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
export const sqliteDevices = sqliteTable('devices', {
  deviceId: text('device_id').primaryKey(),
  lastSeen: integer('last_seen', { mode: 'number' }),
  ip: text('ip'),
  bufferCount: integer('buffer_count').notNull().default(0),
  lastUid: text('last_uid')
});

// =========================================================
// TABLE 10 — unknown_uid_logs
// =========================================================
export const sqliteUnknownUidLogs = sqliteTable(
  'unknown_uid_logs',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    uid: text('uid').notNull(),
    deviceId: text('device_id'),
    loggedAt: integer('logged_at', { mode: 'number' }).notNull()
  },
  (table) => [index('idx_unknown_uid_logged').on(table.loggedAt)]
);

// =========================================================
// TABLE 11 — audit_logs
// =========================================================
export const sqliteAuditLogs = sqliteTable(
  'audit_logs',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    loggedAt: integer('logged_at', { mode: 'number' }).notNull(),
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
export const sqliteAppKv = sqliteTable(
  'app_kv',
  {
    key: text('key').primaryKey(),
    value: text('value').notNull(),
    valueType: text('value_type').notNull(),
    updatedAt: integer('updated_at', { mode: 'number' }).notNull(),
    expiresAt: integer('expires_at', { mode: 'number' })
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
export const sqliteSessions = sqliteTable(
  'sessions',
  {
    token: text('token').primaryKey(),
    userId: text('user_id').notNull(),
    fullName: text('full_name').notNull(),
    role: text('role').notNull(),
    kelas: text('kelas'),
    memberType: text('member_type'),
    iat: integer('iat', { mode: 'number' }).notNull(),
    tokenVersion: integer('token_version').notNull().default(0),
    expiresAt: integer('expires_at', { mode: 'number' }).notNull()
  },
  (table) => [
    index('idx_sessions_expires').on(table.expiresAt),
    index('idx_sessions_user').on(table.userId)
  ]
);

// =========================================================
// TABLE 14 — idempotency_tx
// =========================================================
export const sqliteIdempotencyTx = sqliteTable(
  'idempotency_tx',
  {
    txId: text('tx_id').primaryKey(),
    status: text('status').notNull(),
    responseJson: text('response_json'),
    expiresAt: integer('expires_at', { mode: 'number' }).notNull()
  },
  (table) => [
    index('idx_idempotency_expires').on(table.expiresAt),
    check('chk_idempotency_status', sql`${table.status} IN ('pending', 'done')`)
  ]
);

// =========================================================
// TABLE 15 — rate_limits
// =========================================================
export const sqliteRateLimits = sqliteTable(
  'rate_limits',
  {
    rlKey: text('rl_key').primaryKey(),
    count: integer('count').notNull(),
    expiresAt: integer('expires_at', { mode: 'number' }).notNull()
  },
  (table) => [
    index('idx_rate_limits_expires').on(table.expiresAt),
    check('chk_rate_limits_count', sql`${table.count} >= 0`)
  ]
);

export const sqliteSchema = {
  members: sqliteMembers,
  pendingMembers: sqlitePendingMembers,
  staff: sqliteStaff,
  invites: sqliteInvites,
  attendanceRecords: sqliteAttendanceRecords,
  violations: sqliteViolations,
  reports: sqliteReports,
  reportEvidences: sqliteReportEvidences,
  devices: sqliteDevices,
  unknownUidLogs: sqliteUnknownUidLogs,
  auditLogs: sqliteAuditLogs,
  appKv: sqliteAppKv,
  sessions: sqliteSessions,
  idempotencyTx: sqliteIdempotencyTx,
  rateLimits: sqliteRateLimits
};

export type SqliteSchema = typeof sqliteSchema;
