-- AgnesFlora - Migration 0016: Phase 13.1 isolated load-test worker

CREATE TABLE IF NOT EXISTS public.load_test_environments (
  id TEXT PRIMARY KEY CHECK (id IN ('staging-api', 'staging-web')),
  display_name TEXT NOT NULL,
  enabled BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.load_test_environments (id, display_name, enabled)
VALUES
  ('staging-api', 'AgnesFlora Staging API', FALSE),
  ('staging-web', 'AgnesFlora Staging Website', FALSE)
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.load_test_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  idempotency_key TEXT UNIQUE,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  environment_id TEXT NOT NULL REFERENCES public.load_test_environments(id),
  profile TEXT NOT NULL CHECK (profile IN ('SMOKE','NORMAL','GRADUAL','RECOVERY')),
  scenario TEXT NOT NULL CHECK (scenario IN ('HEALTH','PUBLIC_READ_ONLY','PUBLIC_VISITOR')),
  virtual_users SMALLINT NOT NULL CHECK (virtual_users BETWEEN 1 AND 10),
  request_rate SMALLINT NOT NULL CHECK (request_rate BETWEEN 1 AND 5),
  duration_seconds SMALLINT NOT NULL CHECK (duration_seconds BETWEEN 10 AND 60),
  ramp_up_seconds SMALLINT NOT NULL CHECK (ramp_up_seconds BETWEEN 0 AND 30),
  max_request_count SMALLINT NOT NULL CHECK (max_request_count BETWEEN 1 AND 1000),
  status TEXT NOT NULL DEFAULT 'CREATED'
    CHECK (status IN ('CREATED','QUEUED','VALIDATING','RUNNING','CANCELLING','CANCELLED',
                      'COMPLETED','FAILED','TIMED_OUT','STOPPED_BY_SAFETY_LIMIT')),
  worker_id TEXT,
  cancellation_reason TEXT,
  error_summary TEXT,
  heartbeat_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '30 minutes'),
  started_at TIMESTAMPTZ,
  finished_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_load_test_jobs_status_created
  ON public.load_test_jobs(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_load_test_jobs_creator_created
  ON public.load_test_jobs(created_by, created_at DESC);

ALTER TABLE public.load_test_results ALTER COLUMN run_id DROP NOT NULL;
ALTER TABLE public.load_test_results
  ADD COLUMN IF NOT EXISTS job_id UUID REFERENCES public.load_test_jobs(id) ON DELETE CASCADE;
ALTER TABLE public.load_test_results
  ADD COLUMN IF NOT EXISTS peak_cpu_percent NUMERIC;
ALTER TABLE public.load_test_results
  ADD COLUMN IF NOT EXISTS peak_memory_mb NUMERIC;
ALTER TABLE public.load_test_results
  ADD COLUMN IF NOT EXISTS duration_seconds NUMERIC;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'load_test_results_run_or_job'
      AND conrelid = 'public.load_test_results'::regclass
  ) THEN
    ALTER TABLE public.load_test_results
      ADD CONSTRAINT load_test_results_run_or_job
      CHECK (run_id IS NOT NULL OR job_id IS NOT NULL);
  END IF;
END;
$$;
CREATE UNIQUE INDEX IF NOT EXISTS idx_load_test_results_job
  ON public.load_test_results(job_id) WHERE job_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.load_test_metrics (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id UUID NOT NULL REFERENCES public.load_test_jobs(id) ON DELETE CASCADE,
  metrics JSONB NOT NULL,
  collected_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_load_test_metrics_job_time
  ON public.load_test_metrics(job_id, collected_at DESC);

CREATE TABLE IF NOT EXISTS public.load_test_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id UUID REFERENCES public.load_test_jobs(id) ON DELETE SET NULL,
  actor_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  actor_type TEXT NOT NULL CHECK (actor_type IN ('SUPER_ADMIN','WORKER','SYSTEM')),
  event_type TEXT NOT NULL,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_load_test_audit_job_time
  ON public.load_test_audit_logs(job_id, created_at DESC);

ALTER TABLE public.load_test_environments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.load_test_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.load_test_metrics ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.load_test_audit_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "load_test_environments_admin" ON public.load_test_environments;
CREATE POLICY "load_test_environments_admin" ON public.load_test_environments
  FOR ALL TO authenticated USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());
DROP POLICY IF EXISTS "load_test_jobs_admin" ON public.load_test_jobs;
CREATE POLICY "load_test_jobs_admin" ON public.load_test_jobs
  FOR ALL TO authenticated USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());
DROP POLICY IF EXISTS "load_test_metrics_admin" ON public.load_test_metrics;
CREATE POLICY "load_test_metrics_admin" ON public.load_test_metrics
  FOR ALL TO authenticated USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());
DROP POLICY IF EXISTS "load_test_audit_admin" ON public.load_test_audit_logs;
CREATE POLICY "load_test_audit_admin" ON public.load_test_audit_logs
  FOR ALL TO authenticated USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());
