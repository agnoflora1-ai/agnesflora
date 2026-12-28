-- AgnesFlora - Migration 0015: Phase 13 Security Monitoring

CREATE TABLE IF NOT EXISTS public.security_incidents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  incident_number TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  severity TEXT NOT NULL CHECK (severity IN ('INFORMATIONAL','LOW','MEDIUM','HIGH','CRITICAL')),
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','ACKNOWLEDGED','RESOLVED','REOPENED')),
  category TEXT NOT NULL,
  source_ip TEXT,
  affected_endpoint TEXT,
  request_id TEXT,
  detection_reason TEXT NOT NULL,
  response_action TEXT,
  resolution_status TEXT NOT NULL DEFAULT 'OPEN',
  administrator_notes TEXT,
  acknowledged_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  acknowledged_at TIMESTAMPTZ,
  resolved_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  resolved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_security_incidents_status_time
  ON public.security_incidents(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_security_incidents_severity_time
  ON public.security_incidents(severity, created_at DESC);

CREATE TABLE IF NOT EXISTS public.blocked_ip_addresses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ip_address TEXT NOT NULL,
  reason TEXT NOT NULL,
  incident_id UUID REFERENCES public.security_incidents(id) ON DELETE SET NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  removed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  removed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_blocked_ips_active_expiry
  ON public.blocked_ip_addresses(ip_address, is_active, expires_at);

CREATE TABLE IF NOT EXISTS public.security_rules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  rule_key TEXT NOT NULL UNIQUE,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  warning_threshold NUMERIC,
  critical_threshold NUMERIC,
  sustained_seconds INTEGER NOT NULL DEFAULT 60 CHECK (sustained_seconds >= 1),
  configuration JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.resource_metrics (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  metrics JSONB NOT NULL,
  collected_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_resource_metrics_time
  ON public.resource_metrics(collected_at DESC);

CREATE TABLE IF NOT EXISTS public.load_test_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  environment TEXT NOT NULL CHECK (environment IN ('STAGING')),
  profile TEXT NOT NULL,
  target_url TEXT NOT NULL,
  virtual_users INTEGER NOT NULL,
  request_rate INTEGER NOT NULL,
  duration_seconds INTEGER NOT NULL,
  ramp_up_seconds INTEGER NOT NULL,
  max_request_count INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING','RUNNING','CANCELLED','COMPLETED','FAILED','STOPPED')),
  authorization_key TEXT NOT NULL,
  started_at TIMESTAMPTZ,
  finished_at TIMESTAMPTZ,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.load_test_results (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id UUID NOT NULL REFERENCES public.load_test_runs(id) ON DELETE CASCADE,
  total_requests INTEGER NOT NULL,
  successful_requests INTEGER NOT NULL,
  failed_requests INTEGER NOT NULL,
  requests_per_second NUMERIC,
  median_latency_ms NUMERIC,
  p95_latency_ms NUMERIC,
  p99_latency_ms NUMERIC,
  timeout_count INTEGER NOT NULL DEFAULT 0,
  error_rate NUMERIC,
  peak_cpu NUMERIC,
  peak_ram NUMERIC,
  recovery_time_seconds NUMERIC,
  raw_metrics JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_load_test_runs_time
  ON public.load_test_runs(created_at DESC);

CREATE OR REPLACE FUNCTION public.set_security_incident_number()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.incident_number IS NULL OR NEW.incident_number = '' THEN
    NEW.incident_number := 'INC-' || to_char(NOW(), 'YYYYMMDD') || '-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 8);
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_security_incident_number ON public.security_incidents;
CREATE TRIGGER trg_security_incident_number
  BEFORE INSERT ON public.security_incidents
  FOR EACH ROW EXECUTE FUNCTION public.set_security_incident_number();

ALTER TABLE public.security_incidents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.blocked_ip_addresses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.security_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.resource_metrics ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.load_test_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.load_test_results ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "phase13_admin_incidents" ON public.security_incidents;
CREATE POLICY "phase13_admin_incidents" ON public.security_incidents
  FOR ALL TO authenticated USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());

DROP POLICY IF EXISTS "phase13_admin_blocks" ON public.blocked_ip_addresses;
CREATE POLICY "phase13_admin_blocks" ON public.blocked_ip_addresses
  FOR ALL TO authenticated USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());

DROP POLICY IF EXISTS "phase13_admin_rules" ON public.security_rules;
CREATE POLICY "phase13_admin_rules" ON public.security_rules
  FOR ALL TO authenticated USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());

DROP POLICY IF EXISTS "phase13_admin_metrics" ON public.resource_metrics;
CREATE POLICY "phase13_admin_metrics" ON public.resource_metrics
  FOR ALL TO authenticated USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());

DROP POLICY IF EXISTS "phase13_admin_load_runs" ON public.load_test_runs;
CREATE POLICY "phase13_admin_load_runs" ON public.load_test_runs
  FOR ALL TO authenticated USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());

DROP POLICY IF EXISTS "phase13_admin_load_results" ON public.load_test_results;
CREATE POLICY "phase13_admin_load_results" ON public.load_test_results
  FOR ALL TO authenticated USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());
