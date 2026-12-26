-- =============================================================================
-- AgnesFlora - Migration 0011: Botanical Intelligence, AI Identification Logs,
-- Feedback, Search Insights & Data-Quality Issues
-- Target: Supabase PostgreSQL 15+
-- Notes:
-- - Zero public visitor images are permanently stored in PostgreSQL or Storage.
-- - No raw IPs, names, emails, or GPS coordinates are collected in AI/search logs.
-- - AI providers are strictly optional & modular; defaults run without paid APIs.
-- =============================================================================

-- 1. Model registry & evaluation history
CREATE TABLE IF NOT EXISTS public.botanical_model_versions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  provider TEXT NOT NULL CHECK (char_length(provider) BETWEEN 2 AND 60),
  model_name TEXT NOT NULL CHECK (char_length(model_name) BETWEEN 2 AND 120),
  version TEXT NOT NULL CHECK (char_length(version) BETWEEN 1 AND 60),
  license_note TEXT,
  is_active BOOLEAN NOT NULL DEFAULT FALSE,
  top1_accuracy NUMERIC(5, 4) CHECK (top1_accuracy IS NULL OR top1_accuracy BETWEEN 0 AND 1),
  top5_accuracy NUMERIC(5, 4) CHECK (top5_accuracy IS NULL OR top5_accuracy BETWEEN 0 AND 1),
  evaluated_at TIMESTAMPTZ,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_botanical_model UNIQUE (provider, model_name, version)
);

-- 2. Privacy-safe AI identification request log (no visitor image binaries stored)
CREATE TABLE IF NOT EXISTS public.botanical_ai_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  requested_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  scope TEXT NOT NULL DEFAULT 'PUBLIC' CHECK (scope IN ('PUBLIC', 'STUDENT', 'TEACHER', 'ADMIN')),
  provider TEXT NOT NULL DEFAULT 'none',
  organ TEXT NOT NULL DEFAULT 'auto' CHECK (organ IN ('leaf', 'flower', 'fruit', 'bark', 'whole_plant', 'auto')),
  outcome TEXT NOT NULL CHECK (
    outcome IN (
      'HIGH_CONFIDENCE',
      'MODERATE_CONFIDENCE',
      'LOW_CONFIDENCE',
      'UNABLE_TO_IDENTIFY',
      'MODEL_UNAVAILABLE',
      'QUALITY_REJECTED',
      'ERROR'
    )
  ),
  image_width INTEGER,
  image_height INTEGER,
  image_quality_score NUMERIC(4, 3),
  image_warnings JSONB NOT NULL DEFAULT '[]'::jsonb,
  processing_ms INTEGER,
  error_code TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ai_requests_created ON public.botanical_ai_requests(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ai_requests_outcome ON public.botanical_ai_requests(outcome);

-- 3. Candidate results linked to an AI request
CREATE TABLE IF NOT EXISTS public.botanical_identification_results (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id UUID NOT NULL REFERENCES public.botanical_ai_requests(id) ON DELETE CASCADE,
  rank INTEGER NOT NULL CHECK (rank >= 1),
  scientific_name TEXT NOT NULL,
  common_name TEXT,
  family TEXT,
  raw_score NUMERIC(5, 4),
  matched_plant_id UUID REFERENCES public.plants(id) ON DELETE SET NULL,
  explanation TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ai_results_request ON public.botanical_identification_results(request_id, rank);

-- 4. Anonymous / role-safe identification feedback
CREATE TABLE IF NOT EXISTS public.botanical_identification_feedback (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id UUID NOT NULL REFERENCES public.botanical_ai_requests(id) ON DELETE CASCADE,
  feedback_type TEXT NOT NULL CHECK (
    feedback_type IN ('HELPFUL', 'INCORRECT', 'NO_MATCH', 'BETTER_WITH_NEW_PHOTO')
  ),
  notes TEXT CHECK (notes IS NULL OR char_length(notes) <= 500),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ai_feedback_request ON public.botanical_identification_feedback(request_id);

-- 5. Privacy-safe smart search query telemetry (no PII)
CREATE TABLE IF NOT EXISTS public.botanical_search_queries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  query_text TEXT NOT NULL CHECK (char_length(query_text) BETWEEN 1 AND 180),
  interpreted_filters JSONB NOT NULL DEFAULT '{}'::jsonb,
  result_count INTEGER NOT NULL DEFAULT 0 CHECK (result_count >= 0),
  used_fallback BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_search_queries_created ON public.botanical_search_queries(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_search_queries_zero ON public.botanical_search_queries(result_count) WHERE result_count = 0;

-- 6. Rule-based Botanical Data Quality Issues
CREATE TABLE IF NOT EXISTS public.botanical_data_quality_issues (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  plant_id UUID REFERENCES public.plants(id) ON DELETE CASCADE,
  issue_code TEXT NOT NULL,
  severity TEXT NOT NULL CHECK (severity IN ('INFO', 'WARNING', 'REQUIRES_REVIEW')),
  message TEXT NOT NULL,
  recommendation TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'RESOLVED', 'IGNORED')),
  resolved_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  resolved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_dq_issues_status ON public.botanical_data_quality_issues(status, severity);

-- Strict Row-Level Security (zero public reads on internal logs/issues)
ALTER TABLE public.botanical_model_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.botanical_ai_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.botanical_identification_results ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.botanical_identification_feedback ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.botanical_search_queries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.botanical_data_quality_issues ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "ai_models_staff_read" ON public.botanical_model_versions;
CREATE POLICY "ai_models_staff_read"
  ON public.botanical_model_versions FOR SELECT
  TO authenticated
  USING (public.current_user_role() IN ('TEACHER', 'SUPER_ADMIN'));

DROP POLICY IF EXISTS "ai_requests_owner_or_admin" ON public.botanical_ai_requests;
CREATE POLICY "ai_requests_owner_or_admin"
  ON public.botanical_ai_requests FOR SELECT
  TO authenticated
  USING (requested_by = auth.uid() OR public.is_super_admin());

DROP POLICY IF EXISTS "dq_issues_staff_read" ON public.botanical_data_quality_issues;
CREATE POLICY "dq_issues_staff_read"
  ON public.botanical_data_quality_issues FOR SELECT
  TO authenticated
  USING (public.current_user_role() IN ('TEACHER', 'SUPER_ADMIN'));
