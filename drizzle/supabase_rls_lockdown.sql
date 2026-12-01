-- =============================================================================
-- Kesiswaan SMADA v4.0 — Supabase RLS Deny-All Lockdown (All 15 Tables)
-- =============================================================================
-- SECURITY MODEL:
-- 1. PostgREST public roles (`anon`, `authenticated`, `PUBLIC`) are DENIED ALL
--    access to every table. Zero permissive policies are created.
-- 2. Server-side Drizzle connects exclusively via server environment DATABASE_URL
--    using the table-owning PostgreSQL role (`postgres`) or a dedicated backend
--    role explicitly granted table privileges and BYPASSRLS (never `anon` or
--    `authenticated`).
-- 3. Verify runtime role privileges explicitly after applying:
--      SELECT current_user, rolbypassrls FROM pg_roles WHERE rolname = current_user;
-- 4. NEVER expose DATABASE_URL, DIRECT_URL, or SUPABASE_SERVICE_ROLE_KEY to
--    the browser or frontend bundle.
-- =============================================================================

-- 1. members
ALTER TABLE public.members ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.members FROM anon, authenticated;
REVOKE ALL ON public.members FROM PUBLIC;

-- 2. pending_members
ALTER TABLE public.pending_members ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pending_members FROM anon, authenticated;
REVOKE ALL ON public.pending_members FROM PUBLIC;

-- 3. staff
ALTER TABLE public.staff ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.staff FROM anon, authenticated;
REVOKE ALL ON public.staff FROM PUBLIC;

-- 4. invites
ALTER TABLE public.invites ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.invites FROM anon, authenticated;
REVOKE ALL ON public.invites FROM PUBLIC;

-- 5. attendance_records
ALTER TABLE public.attendance_records ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.attendance_records FROM anon, authenticated;
REVOKE ALL ON public.attendance_records FROM PUBLIC;

-- 6. violations
ALTER TABLE public.violations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.violations FROM anon, authenticated;
REVOKE ALL ON public.violations FROM PUBLIC;

-- 7. reports
ALTER TABLE public.reports ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.reports FROM anon, authenticated;
REVOKE ALL ON public.reports FROM PUBLIC;

-- 8. report_evidences
ALTER TABLE public.report_evidences ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.report_evidences FROM anon, authenticated;
REVOKE ALL ON public.report_evidences FROM PUBLIC;

-- 9. devices
ALTER TABLE public.devices ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.devices FROM anon, authenticated;
REVOKE ALL ON public.devices FROM PUBLIC;

-- 10. unknown_uid_logs
ALTER TABLE public.unknown_uid_logs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.unknown_uid_logs FROM anon, authenticated;
REVOKE ALL ON public.unknown_uid_logs FROM PUBLIC;

-- 11. audit_logs
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.audit_logs FROM anon, authenticated;
REVOKE ALL ON public.audit_logs FROM PUBLIC;

-- 12. app_kv
ALTER TABLE public.app_kv ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.app_kv FROM anon, authenticated;
REVOKE ALL ON public.app_kv FROM PUBLIC;

-- 13. sessions
ALTER TABLE public.sessions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.sessions FROM anon, authenticated;
REVOKE ALL ON public.sessions FROM PUBLIC;

-- 14. idempotency_tx
ALTER TABLE public.idempotency_tx ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.idempotency_tx FROM anon, authenticated;
REVOKE ALL ON public.idempotency_tx FROM PUBLIC;

-- 15. rate_limits
ALTER TABLE public.rate_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.rate_limits FROM anon, authenticated;
REVOKE ALL ON public.rate_limits FROM PUBLIC;
