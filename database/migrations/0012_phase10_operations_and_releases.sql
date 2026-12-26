-- =============================================================================
-- AgnesFlora - Migration 0012: Phase 10 Operations, APK Rollouts, Notification
-- Delivery Outbox, Security Alerts, Health History, Backups, Jobs & Maintenance
-- Target: Supabase PostgreSQL 15+
-- =============================================================================

-- 1. Extend existing app_releases with rollout, validation & withdrawal metadata
ALTER TABLE public.app_releases
  ADD COLUMN IF NOT EXISTS package_id TEXT NOT NULL DEFAULT 'in.edu.stagnes.agnesflora',
  ADD COLUMN IF NOT EXISTS rollout_percentage SMALLINT NOT NULL DEFAULT 100
    CHECK (rollout_percentage BETWEEN 0 AND 100),
  ADD COLUMN IF NOT EXISTS target_audience TEXT NOT NULL DEFAULT 'ALL'
    CHECK (target_audience IN ('INTERNAL', 'TEACHERS', 'ALL')),
  ADD COLUMN IF NOT EXISTS validation_status TEXT NOT NULL DEFAULT 'PENDING'
    CHECK (validation_status IN ('PENDING', 'VALID', 'INVALID')),
  ADD COLUMN IF NOT EXISTS validation_report JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS signing_cert_sha256 TEXT,
  ADD COLUMN IF NOT EXISTS withdrawn_reason TEXT,
  ADD COLUMN IF NOT EXISTS withdrawn_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS download_count INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS public.app_release_download_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  release_id UUID NOT NULL REFERENCES public.app_releases(id) ON DELETE CASCADE,
  user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  app_version_code INTEGER,
  status TEXT NOT NULL DEFAULT 'SIGNED_URL_ISSUED'
    CHECK (status IN ('SIGNED_URL_ISSUED', 'DOWNLOAD_REPORTED', 'INSTALL_REPORTED', 'FAILED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_release_downloads_rel ON public.app_release_download_events(release_id, created_at DESC);

-- 2. Reliable idempotent notification delivery outbox
CREATE TABLE IF NOT EXISTS public.notification_deliveries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  notification_id UUID REFERENCES public.notifications(id) ON DELETE CASCADE,
  dedupe_key TEXT NOT NULL UNIQUE,
  channel TEXT NOT NULL CHECK (channel IN ('IN_APP', 'PUSH', 'EMAIL')),
  status TEXT NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING', 'DELIVERED', 'SKIPPED_UNCONFIGURED', 'RETRYING', 'FAILED', 'DEAD_LETTER')),
  retry_count INTEGER NOT NULL DEFAULT 0 CHECK (retry_count >= 0),
  max_retries INTEGER NOT NULL DEFAULT 3,
  next_retry_at TIMESTAMPTZ,
  last_error TEXT,
  provider_message_id TEXT,
  delivered_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_notif_deliveries_status ON public.notification_deliveries(status, next_retry_at);

-- 3. System health history & configurable alerts
CREATE TABLE IF NOT EXISTS public.system_health_checks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  overall_status TEXT NOT NULL CHECK (overall_status IN ('HEALTHY', 'DEGRADED', 'UNAVAILABLE', 'UNKNOWN')),
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  checked_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_health_history_time ON public.system_health_checks(checked_at DESC);

CREATE TABLE IF NOT EXISTS public.system_alerts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  alert_key TEXT NOT NULL,
  severity TEXT NOT NULL CHECK (severity IN ('INFO', 'WARNING', 'CRITICAL')),
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'SYSTEM',
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'ACKNOWLEDGED', 'RESOLVED')),
  acknowledged_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  acknowledged_at TIMESTAMPTZ,
  resolved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_system_alerts_status ON public.system_alerts(status, severity, created_at DESC);

-- 4. Security events ledger (append-only; never stores passwords/tokens/keys)
CREATE TABLE IF NOT EXISTS public.security_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  event_type TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'INFO' CHECK (severity IN ('INFO', 'WARNING', 'CRITICAL')),
  outcome TEXT NOT NULL DEFAULT 'SUCCESS' CHECK (outcome IN ('SUCCESS', 'DENIED', 'FAILED')),
  target_id TEXT,
  request_id TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_security_events_time ON public.security_events(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_security_events_type ON public.security_events(event_type, created_at DESC);

CREATE OR REPLACE FUNCTION public.prevent_security_event_mutation()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'security_events is append-only; % is not permitted', TG_OP;
END;
$$;

DROP TRIGGER IF EXISTS trg_security_events_immutable ON public.security_events;
CREATE TRIGGER trg_security_events_immutable
  BEFORE UPDATE OR DELETE ON public.security_events
  FOR EACH ROW EXECUTE FUNCTION public.prevent_security_event_mutation();

-- 5. Backup history & scheduled job execution log
CREATE TABLE IF NOT EXISTS public.backup_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  backup_type TEXT NOT NULL CHECK (backup_type IN ('PROVIDER_PITR', 'LOGICAL_EXPORT', 'MANUAL_CHECK')),
  status TEXT NOT NULL CHECK (status IN ('REQUESTED', 'RUNNING', 'VERIFIED', 'FAILED', 'UNAVAILABLE')),
  destination TEXT,
  size_bytes BIGINT,
  checksum_sha256 TEXT,
  requested_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  notes TEXT,
  verified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.scheduled_job_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  job_name TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('RUNNING', 'COMPLETED', 'FAILED', 'SKIPPED')),
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  finished_at TIMESTAMPTZ,
  error_message TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS idx_job_runs_name ON public.scheduled_job_runs(job_name, started_at DESC);

-- 6. Maintenance Mode singleton configuration
CREATE TABLE IF NOT EXISTS public.maintenance_settings (
  id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  web_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  mobile_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  message TEXT NOT NULL DEFAULT 'AgnesFlora is undergoing scheduled maintenance. Please check back shortly.',
  expected_completion_at TIMESTAMPTZ,
  updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.maintenance_settings (id, web_enabled, mobile_enabled)
VALUES (1, FALSE, FALSE)
ON CONFLICT (id) DO NOTHING;

-- Strict Row Level Security on all operational tables
ALTER TABLE public.app_release_download_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notification_deliveries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.system_health_checks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.system_alerts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.security_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.backup_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.scheduled_job_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.maintenance_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "maintenance_public_read" ON public.maintenance_settings;
CREATE POLICY "maintenance_public_read"
  ON public.maintenance_settings FOR SELECT
  USING (TRUE);

DROP POLICY IF EXISTS "ops_admin_alerts_read" ON public.system_alerts;
CREATE POLICY "ops_admin_alerts_read"
  ON public.system_alerts FOR SELECT TO authenticated
  USING (public.is_super_admin());

DROP POLICY IF EXISTS "ops_admin_security_read" ON public.security_events;
CREATE POLICY "ops_admin_security_read"
  ON public.security_events FOR SELECT TO authenticated
  USING (public.is_super_admin());

DROP POLICY IF EXISTS "ops_admin_backups_read" ON public.backup_history;
CREATE POLICY "ops_admin_backups_read"
  ON public.backup_history FOR SELECT TO authenticated
  USING (public.is_super_admin());
