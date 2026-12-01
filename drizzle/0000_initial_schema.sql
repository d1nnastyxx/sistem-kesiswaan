-- =============================================================================
-- Kesiswaan SMADA v4.0 — PostgreSQL Migration 0000: Initial Schema (15 Tables)
-- Deterministic, versioned, idempotent DDL for PostgreSQL / Supabase
-- =============================================================================

-- 1. members (NISN VARCHAR(18) — leading zeros preserved; replaces Redis members + rfid_map)
CREATE TABLE IF NOT EXISTS public.members (
  nisn          VARCHAR(18)  PRIMARY KEY,
  name          VARCHAR(120) NOT NULL,
  kelas         VARCHAR(32)  NOT NULL DEFAULT '',
  type          VARCHAR(16)  NOT NULL DEFAULT 'siswa',
  uid           VARCHAR(32)  NULL,
  pin_hash      TEXT         NULL,
  points        INTEGER      NOT NULL DEFAULT 0,
  invite_code   VARCHAR(32)  NULL,
  registered_at BIGINT       NULL,
  created_at    BIGINT       NOT NULL,
  updated_at    BIGINT       NOT NULL
);

-- 2. pending_members
CREATE TABLE IF NOT EXISTS public.pending_members (
  nisn          VARCHAR(18)  PRIMARY KEY,
  name          TEXT         NOT NULL,
  kelas         TEXT         NOT NULL DEFAULT '',
  type          TEXT         NOT NULL DEFAULT 'siswa',
  uid           TEXT         NULL,
  pin_hash      TEXT         NULL,
  points        INTEGER      NOT NULL DEFAULT 0,
  invite_code   VARCHAR(32)  NULL,
  registered_at BIGINT       NULL
);

-- 3. staff
CREATE TABLE IF NOT EXISTS public.staff (
  username      VARCHAR(40)  PRIMARY KEY,
  full_name     TEXT         NOT NULL,
  role          TEXT         NOT NULL,
  active        BOOLEAN      NOT NULL DEFAULT TRUE,
  pass_hash     TEXT         NOT NULL,
  token_version INTEGER      NOT NULL DEFAULT 1,
  revoked_at    BIGINT       NULL,
  created_at    BIGINT       NOT NULL,
  updated_at    BIGINT       NOT NULL
);

-- 4. invites
CREATE TABLE IF NOT EXISTS public.invites (
  code          VARCHAR(32)  PRIMARY KEY,
  kelas         TEXT         NOT NULL,
  quota         INTEGER      NOT NULL,
  used          INTEGER      NOT NULL DEFAULT 0,
  active        BOOLEAN      NOT NULL DEFAULT TRUE,
  created_at_ms BIGINT       NOT NULL,
  expires_at    BIGINT       NOT NULL,
  created_by    TEXT         NOT NULL
);

-- 5. attendance_records (single source of truth for daily recap & student portal history)
CREATE TABLE IF NOT EXISTS public.attendance_records (
  id            BIGSERIAL    PRIMARY KEY,
  date          VARCHAR(10)  NOT NULL,
  nisn          VARCHAR(18)  NOT NULL,
  academic_year VARCHAR(16)  NOT NULL,
  name          TEXT         NOT NULL,
  kelas         TEXT         NOT NULL DEFAULT '',
  status        TEXT         NOT NULL,
  check_in      TEXT         NULL,
  check_out     TEXT         NULL,
  late_minutes  INTEGER      NOT NULL DEFAULT 0,
  method        TEXT         NOT NULL,
  notes         TEXT         NULL,
  updated_at    BIGINT       NOT NULL,
  CONSTRAINT uq_attendance_date_nisn UNIQUE (date, nisn)
);

-- 6. violations
CREATE TABLE IF NOT EXISTS public.violations (
  id            VARCHAR(32)  PRIMARY KEY,
  type          TEXT         NOT NULL,
  nisn          VARCHAR(18)  NOT NULL,
  academic_year VARCHAR(16)  NOT NULL,
  name          TEXT         NOT NULL,
  kelas         TEXT         NOT NULL DEFAULT '',
  rule_title    TEXT         NOT NULL,
  points        INTEGER      NOT NULL,
  notes         TEXT         NULL,
  status        TEXT         NOT NULL,
  submitted_by  TEXT         NOT NULL,
  reviewed_by   TEXT         NULL,
  reviewed_at   BIGINT       NULL,
  created_at    BIGINT       NOT NULL
);

-- 7. reports
CREATE TABLE IF NOT EXISTS public.reports (
  id             VARCHAR(32) PRIMARY KEY,
  reporter_id    TEXT        NOT NULL,
  reporter_name  TEXT        NOT NULL,
  reporter_role  TEXT        NOT NULL,
  reported_nisn  VARCHAR(18) NULL,
  reported_name  TEXT        NULL,
  reported_kelas TEXT        NULL,
  chronology     TEXT        NOT NULL,
  status         TEXT        NOT NULL DEFAULT 'pending',
  review_note    TEXT        NULL,
  reviewed_by    TEXT        NULL,
  reviewed_at    BIGINT      NULL,
  created_at     BIGINT      NOT NULL
);

-- 8. report_evidences (FK -> reports.id ON DELETE CASCADE)
CREATE TABLE IF NOT EXISTS public.report_evidences (
  id               BIGSERIAL   PRIMARY KEY,
  report_id        VARCHAR(32) NOT NULL,
  name             TEXT        NOT NULL,
  mime_type        TEXT        NOT NULL,
  url              TEXT        NOT NULL,
  drive_id         TEXT        NULL,
  storage_provider TEXT        NOT NULL,
  sort_order       INTEGER     NOT NULL DEFAULT 0,
  CONSTRAINT fk_report_evidences_report
    FOREIGN KEY (report_id)
    REFERENCES public.reports (id)
    ON DELETE CASCADE
);

-- 9. devices
CREATE TABLE IF NOT EXISTS public.devices (
  device_id    VARCHAR(32) PRIMARY KEY,
  last_seen    BIGINT      NULL,
  ip           TEXT        NULL,
  buffer_count INTEGER     NOT NULL DEFAULT 0,
  last_uid     TEXT        NULL
);

-- 10. unknown_uid_logs
CREATE TABLE IF NOT EXISTS public.unknown_uid_logs (
  id        BIGSERIAL   PRIMARY KEY,
  uid       TEXT        NOT NULL,
  device_id VARCHAR(32) NULL,
  logged_at BIGINT      NOT NULL
);

-- 11. audit_logs
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id        BIGSERIAL PRIMARY KEY,
  logged_at BIGINT    NOT NULL,
  actor     TEXT      NOT NULL,
  role      TEXT      NOT NULL,
  action    TEXT      NOT NULL,
  target    TEXT      NULL,
  detail    TEXT      NULL
);

-- 12. app_kv (structured key-value store for config, device_wifi, reg_mode, pending_uid, tickets)
CREATE TABLE IF NOT EXISTS public.app_kv (
  key        VARCHAR(160) PRIMARY KEY,
  value      TEXT         NOT NULL,
  value_type TEXT         NOT NULL,
  updated_at BIGINT       NOT NULL,
  expires_at BIGINT       NULL
);

-- 13. sessions
CREATE TABLE IF NOT EXISTS public.sessions (
  token         VARCHAR(128) PRIMARY KEY,
  user_id       TEXT         NOT NULL,
  full_name     TEXT         NOT NULL,
  role          TEXT         NOT NULL,
  kelas         TEXT         NULL,
  member_type   TEXT         NULL,
  iat           BIGINT       NOT NULL,
  token_version INTEGER      NOT NULL DEFAULT 0,
  expires_at    BIGINT       NOT NULL
);

-- 14. idempotency_tx
CREATE TABLE IF NOT EXISTS public.idempotency_tx (
  tx_id         VARCHAR(64) PRIMARY KEY,
  status        TEXT        NOT NULL,
  response_json TEXT        NULL,
  expires_at    BIGINT      NOT NULL
);

-- 15. rate_limits
CREATE TABLE IF NOT EXISTS public.rate_limits (
  rl_key     VARCHAR(160) PRIMARY KEY,
  count      INTEGER      NOT NULL,
  expires_at BIGINT       NOT NULL
);
