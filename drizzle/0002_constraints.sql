-- =============================================================================
-- Kesiswaan SMADA v4.0 — PostgreSQL Migration 0002: Domain Constraints
-- Enforces discipline point bounds (0-250), invite quota invariants, and enums
-- =============================================================================

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_members_points_range') THEN
    ALTER TABLE public.members
      ADD CONSTRAINT chk_members_points_range CHECK (points >= 0 AND points <= 250);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_members_type') THEN
    ALTER TABLE public.members
      ADD CONSTRAINT chk_members_type CHECK (type IN ('siswa', 'guru'));
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_pending_points_range') THEN
    ALTER TABLE public.pending_members
      ADD CONSTRAINT chk_pending_points_range CHECK (points >= 0 AND points <= 250);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_pending_type') THEN
    ALTER TABLE public.pending_members
      ADD CONSTRAINT chk_pending_type CHECK (type IN ('siswa', 'guru'));
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_staff_role') THEN
    ALTER TABLE public.staff
      ADD CONSTRAINT chk_staff_role CHECK (role IN ('super_admin', 'tatib', 'viewer'));
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_staff_token_version') THEN
    ALTER TABLE public.staff
      ADD CONSTRAINT chk_staff_token_version CHECK (token_version >= 1);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_invites_quota_nonneg') THEN
    ALTER TABLE public.invites
      ADD CONSTRAINT chk_invites_quota_nonneg CHECK (quota >= 0);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_invites_used_nonneg') THEN
    ALTER TABLE public.invites
      ADD CONSTRAINT chk_invites_used_nonneg CHECK (used >= 0);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_invites_used_lte_quota') THEN
    ALTER TABLE public.invites
      ADD CONSTRAINT chk_invites_used_lte_quota CHECK (used <= quota);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_attendance_status') THEN
    ALTER TABLE public.attendance_records
      ADD CONSTRAINT chk_attendance_status CHECK (status IN ('HADIR', 'TERLAMBAT', 'SAKIT', 'IZIN', 'ALFA'));
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_attendance_method') THEN
    ALTER TABLE public.attendance_records
      ADD CONSTRAINT chk_attendance_method CHECK (method IN ('RFID', 'QR', 'MANUAL'));
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_attendance_late_minutes') THEN
    ALTER TABLE public.attendance_records
      ADD CONSTRAINT chk_attendance_late_minutes CHECK (late_minutes >= 0);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_violations_type') THEN
    ALTER TABLE public.violations
      ADD CONSTRAINT chk_violations_type CHECK (type IN ('violation', 'reward'));
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_violations_status') THEN
    ALTER TABLE public.violations
      ADD CONSTRAINT chk_violations_status CHECK (status IN ('pending', 'approved', 'rejected'));
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_reports_status') THEN
    ALTER TABLE public.reports
      ADD CONSTRAINT chk_reports_status CHECK (status IN ('pending', 'valid', 'rejected'));
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_report_evidences_provider') THEN
    ALTER TABLE public.report_evidences
      ADD CONSTRAINT chk_report_evidences_provider CHECK (storage_provider IN ('vercel', 'supabase', 'gdrive', 'inline'));
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_app_kv_value_type') THEN
    ALTER TABLE public.app_kv
      ADD CONSTRAINT chk_app_kv_value_type CHECK (value_type IN ('json', 'string', 'number', 'boolean'));
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_idempotency_status') THEN
    ALTER TABLE public.idempotency_tx
      ADD CONSTRAINT chk_idempotency_status CHECK (status IN ('pending', 'done'));
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_rate_limits_count') THEN
    ALTER TABLE public.rate_limits
      ADD CONSTRAINT chk_rate_limits_count CHECK (count >= 0);
  END IF;
END
$$;
