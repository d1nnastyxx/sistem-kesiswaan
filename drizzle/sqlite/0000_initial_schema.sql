-- =============================================================================
-- Kesiswaan SMADA v4.0 — SQLite Migration 0000: Full Schema, Indexes & Constraints
-- Full parity with PostgreSQL schema (all 15 tables)
-- =============================================================================

-- 1. members
CREATE TABLE IF NOT EXISTS members (
  nisn          TEXT    PRIMARY KEY,
  name          TEXT    NOT NULL,
  kelas         TEXT    NOT NULL DEFAULT '',
  type          TEXT    NOT NULL DEFAULT 'siswa' CHECK (type IN ('siswa', 'guru')),
  uid           TEXT    NULL,
  pin_hash      TEXT    NULL,
  points        INTEGER NOT NULL DEFAULT 0 CHECK (points >= 0 AND points <= 250),
  invite_code   TEXT    NULL,
  registered_at INTEGER NULL,
  created_at    INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_members_uid_unique
  ON members (uid)
  WHERE uid IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_members_kelas
  ON members (kelas);

-- 2. pending_members
CREATE TABLE IF NOT EXISTS pending_members (
  nisn          TEXT    PRIMARY KEY,
  name          TEXT    NOT NULL,
  kelas         TEXT    NOT NULL DEFAULT '',
  type          TEXT    NOT NULL DEFAULT 'siswa' CHECK (type IN ('siswa', 'guru')),
  uid           TEXT    NULL,
  pin_hash      TEXT    NULL,
  points        INTEGER NOT NULL DEFAULT 0 CHECK (points >= 0 AND points <= 250),
  invite_code   TEXT    NULL,
  registered_at INTEGER NULL
);

CREATE INDEX IF NOT EXISTS idx_pending_members_invite
  ON pending_members (invite_code);

-- 3. staff
CREATE TABLE IF NOT EXISTS staff (
  username      TEXT    PRIMARY KEY,
  full_name     TEXT    NOT NULL,
  role          TEXT    NOT NULL CHECK (role IN ('super_admin', 'tatib', 'viewer')),
  active        INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  pass_hash     TEXT    NOT NULL,
  token_version INTEGER NOT NULL DEFAULT 1 CHECK (token_version >= 1),
  revoked_at    INTEGER NULL,
  created_at    INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL
);

-- 4. invites
CREATE TABLE IF NOT EXISTS invites (
  code          TEXT    PRIMARY KEY,
  kelas         TEXT    NOT NULL,
  quota         INTEGER NOT NULL CHECK (quota >= 0),
  used          INTEGER NOT NULL DEFAULT 0 CHECK (used >= 0),
  active        INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  created_at_ms INTEGER NOT NULL,
  expires_at    INTEGER NOT NULL,
  created_by    TEXT    NOT NULL,
  CHECK (used <= quota)
);

CREATE INDEX IF NOT EXISTS idx_invites_active_expires
  ON invites (active, expires_at);

-- 5. attendance_records
CREATE TABLE IF NOT EXISTS attendance_records (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  date          TEXT    NOT NULL,
  nisn          TEXT    NOT NULL,
  academic_year TEXT    NOT NULL,
  name          TEXT    NOT NULL,
  kelas         TEXT    NOT NULL DEFAULT '',
  status        TEXT    NOT NULL CHECK (status IN ('HADIR', 'TERLAMBAT', 'SAKIT', 'IZIN', 'ALFA')),
  check_in      TEXT    NULL,
  check_out     TEXT    NULL,
  late_minutes  INTEGER NOT NULL DEFAULT 0 CHECK (late_minutes >= 0),
  method        TEXT    NOT NULL CHECK (method IN ('RFID', 'QR', 'MANUAL')),
  notes         TEXT    NULL,
  updated_at    INTEGER NOT NULL,
  UNIQUE (date, nisn)
);

CREATE INDEX IF NOT EXISTS idx_attendance_nisn_date
  ON attendance_records (nisn, date DESC);

CREATE INDEX IF NOT EXISTS idx_attendance_year_date
  ON attendance_records (academic_year, date);

-- 6. violations
CREATE TABLE IF NOT EXISTS violations (
  id            TEXT    PRIMARY KEY,
  type          TEXT    NOT NULL CHECK (type IN ('violation', 'reward')),
  nisn          TEXT    NOT NULL,
  academic_year TEXT    NOT NULL,
  name          TEXT    NOT NULL,
  kelas         TEXT    NOT NULL DEFAULT '',
  rule_title    TEXT    NOT NULL,
  points        INTEGER NOT NULL,
  notes         TEXT    NULL,
  status        TEXT    NOT NULL CHECK (status IN ('pending', 'approved', 'rejected')),
  submitted_by  TEXT    NOT NULL,
  reviewed_by   TEXT    NULL,
  reviewed_at   INTEGER NULL,
  created_at    INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_violations_nisn_status
  ON violations (nisn, status);

CREATE INDEX IF NOT EXISTS idx_violations_status_created
  ON violations (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_violations_academic_year
  ON violations (academic_year);

-- 7. reports
CREATE TABLE IF NOT EXISTS reports (
  id             TEXT    PRIMARY KEY,
  reporter_id    TEXT    NOT NULL,
  reporter_name  TEXT    NOT NULL,
  reporter_role  TEXT    NOT NULL,
  reported_nisn  TEXT    NULL,
  reported_name  TEXT    NULL,
  reported_kelas TEXT    NULL,
  chronology     TEXT    NOT NULL,
  status         TEXT    NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'valid', 'rejected')),
  review_note    TEXT    NULL,
  reviewed_by    TEXT    NULL,
  reviewed_at    INTEGER NULL,
  created_at     INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_reports_reporter_created
  ON reports (reporter_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_reports_status_created
  ON reports (status, created_at DESC);

-- 8. report_evidences
CREATE TABLE IF NOT EXISTS report_evidences (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  report_id        TEXT    NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
  name             TEXT    NOT NULL,
  mime_type        TEXT    NOT NULL,
  url              TEXT    NOT NULL,
  drive_id         TEXT    NULL,
  storage_provider TEXT    NOT NULL CHECK (storage_provider IN ('vercel', 'supabase', 'gdrive', 'inline')),
  sort_order       INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_report_evidences_report
  ON report_evidences (report_id, sort_order);

-- 9. devices
CREATE TABLE IF NOT EXISTS devices (
  device_id    TEXT    PRIMARY KEY,
  last_seen    INTEGER NULL,
  ip           TEXT    NULL,
  buffer_count INTEGER NOT NULL DEFAULT 0,
  last_uid     TEXT    NULL
);

-- 10. unknown_uid_logs
CREATE TABLE IF NOT EXISTS unknown_uid_logs (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  uid       TEXT    NOT NULL,
  device_id TEXT    NULL,
  logged_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_unknown_uid_logged
  ON unknown_uid_logs (logged_at DESC);

-- 11. audit_logs
CREATE TABLE IF NOT EXISTS audit_logs (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  logged_at INTEGER NOT NULL,
  actor     TEXT    NOT NULL,
  role      TEXT    NOT NULL,
  action    TEXT    NOT NULL,
  target    TEXT    NULL,
  detail    TEXT    NULL
);

CREATE INDEX IF NOT EXISTS idx_audit_logged_at
  ON audit_logs (logged_at DESC);

CREATE INDEX IF NOT EXISTS idx_audit_actor
  ON audit_logs (actor, logged_at DESC);

-- 12. app_kv
CREATE TABLE IF NOT EXISTS app_kv (
  key        TEXT    PRIMARY KEY,
  value      TEXT    NOT NULL,
  value_type TEXT    NOT NULL CHECK (value_type IN ('json', 'string', 'number', 'boolean')),
  updated_at INTEGER NOT NULL,
  expires_at INTEGER NULL
);

CREATE INDEX IF NOT EXISTS idx_app_kv_expires
  ON app_kv (expires_at);

-- 13. sessions
CREATE TABLE IF NOT EXISTS sessions (
  token         TEXT    PRIMARY KEY,
  user_id       TEXT    NOT NULL,
  full_name     TEXT    NOT NULL,
  role          TEXT    NOT NULL,
  kelas         TEXT    NULL,
  member_type   TEXT    NULL,
  iat           INTEGER NOT NULL,
  token_version INTEGER NOT NULL DEFAULT 0,
  expires_at    INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sessions_expires
  ON sessions (expires_at);

CREATE INDEX IF NOT EXISTS idx_sessions_user
  ON sessions (user_id);

-- 14. idempotency_tx
CREATE TABLE IF NOT EXISTS idempotency_tx (
  tx_id         TEXT    PRIMARY KEY,
  status        TEXT    NOT NULL CHECK (status IN ('pending', 'done')),
  response_json TEXT    NULL,
  expires_at    INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_idempotency_expires
  ON idempotency_tx (expires_at);

-- 15. rate_limits
CREATE TABLE IF NOT EXISTS rate_limits (
  rl_key     TEXT    PRIMARY KEY,
  count      INTEGER NOT NULL CHECK (count >= 0),
  expires_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_rate_limits_expires
  ON rate_limits (expires_at);
