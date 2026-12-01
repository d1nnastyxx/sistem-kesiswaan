-- =============================================================================
-- Kesiswaan SMADA v4.0 — PostgreSQL Migration 0001: Indexes
-- Optimized for 1,200 students, 2,400 taps/day, 120-180 taps/min burst
-- =============================================================================

-- members: partial unique index for non-null UID + class lookup
CREATE UNIQUE INDEX IF NOT EXISTS idx_members_uid_unique
  ON public.members (uid)
  WHERE uid IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_members_kelas
  ON public.members (kelas);

-- pending_members
CREATE INDEX IF NOT EXISTS idx_pending_members_invite
  ON public.pending_members (invite_code);

-- invites
CREATE INDEX IF NOT EXISTS idx_invites_active_expires
  ON public.invites (active, expires_at);

-- attendance_records
CREATE INDEX IF NOT EXISTS idx_attendance_nisn_date
  ON public.attendance_records (nisn, date DESC);

CREATE INDEX IF NOT EXISTS idx_attendance_year_date
  ON public.attendance_records (academic_year, date);

-- violations
CREATE INDEX IF NOT EXISTS idx_violations_nisn_status
  ON public.violations (nisn, status);

CREATE INDEX IF NOT EXISTS idx_violations_status_created
  ON public.violations (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_violations_academic_year
  ON public.violations (academic_year);

-- reports & report_evidences
CREATE INDEX IF NOT EXISTS idx_reports_reporter_created
  ON public.reports (reporter_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_reports_status_created
  ON public.reports (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_report_evidences_report
  ON public.report_evidences (report_id, sort_order);

-- unknown_uid_logs
CREATE INDEX IF NOT EXISTS idx_unknown_uid_logged
  ON public.unknown_uid_logs (logged_at DESC);

-- audit_logs
CREATE INDEX IF NOT EXISTS idx_audit_logged_at
  ON public.audit_logs (logged_at DESC);

CREATE INDEX IF NOT EXISTS idx_audit_actor
  ON public.audit_logs (actor, logged_at DESC);

-- app_kv
CREATE INDEX IF NOT EXISTS idx_app_kv_expires
  ON public.app_kv (expires_at);

-- sessions
CREATE INDEX IF NOT EXISTS idx_sessions_expires
  ON public.sessions (expires_at);

CREATE INDEX IF NOT EXISTS idx_sessions_user
  ON public.sessions (user_id);

-- idempotency_tx
CREATE INDEX IF NOT EXISTS idx_idempotency_expires
  ON public.idempotency_tx (expires_at);

-- rate_limits
CREATE INDEX IF NOT EXISTS idx_rate_limits_expires
  ON public.rate_limits (expires_at);
