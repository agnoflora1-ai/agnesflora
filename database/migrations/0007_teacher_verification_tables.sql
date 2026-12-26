-- =============================================================================
-- AgnesFlora - Migration 0007: Phase 5 Teacher Verification, Versioning & Locking
-- Reuses existing plant_submissions, plant_submission_history, plants, and audit_logs.
-- Adds optimistic locking, checklist results, correction requests, and plant versions.
-- =============================================================================

DO $$ BEGIN
  CREATE TYPE public.checklist_item_status AS ENUM (
    'VERIFIED',
    'NEEDS_CORRECTION',
    'NOT_APPLICABLE'
  );
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE public.rejection_reason_category AS ENUM (
    'INCORRECT_IDENTIFICATION',
    'INCORRECT_TAXONOMY',
    'DUPLICATE_RECORD',
    'INSUFFICIENT_PHOTOS',
    'INCOMPLETE_INFORMATION',
    'INCORRECT_LOCATION',
    'UNSUPPORTED_CLAIMS',
    'OTHER'
  );
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

-- Optimistic lock counter & rejection category on plant_submissions
ALTER TABLE public.plant_submissions
  ADD COLUMN IF NOT EXISTS lock_version INTEGER NOT NULL DEFAULT 1 CHECK (lock_version >= 1),
  ADD COLUMN IF NOT EXISTS rejection_category public.rejection_reason_category,
  ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS approved_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL;

-- -----------------------------------------------------------------------------
-- 1. plant_verification_checklist
-- Saves teacher checklist item assessments without auto-approving submissions.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.plant_verification_checklist (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  submission_id UUID NOT NULL REFERENCES public.plant_submissions(id) ON DELETE CASCADE,
  item_key TEXT NOT NULL CHECK (char_length(item_key) BETWEEN 2 AND 64),
  status public.checklist_item_status NOT NULL,
  comment TEXT CHECK (comment IS NULL OR char_length(comment) <= 500),
  reviewed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_checklist_submission_item UNIQUE (submission_id, item_key)
);

CREATE INDEX IF NOT EXISTS idx_checklist_submission
  ON public.plant_verification_checklist(submission_id);

DROP TRIGGER IF EXISTS trg_checklist_updated_at ON public.plant_verification_checklist;
CREATE TRIGGER trg_checklist_updated_at
  BEFORE UPDATE ON public.plant_verification_checklist
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 2. plant_correction_requests
-- Field-specific correction feedback returned to student contributors.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.plant_correction_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  submission_id UUID NOT NULL REFERENCES public.plant_submissions(id) ON DELETE CASCADE,
  requested_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  fields_requiring_correction TEXT[] NOT NULL DEFAULT '{}'::text[],
  field_feedback JSONB NOT NULL DEFAULT '{}'::jsonb,
  overall_explanation TEXT NOT NULL CHECK (char_length(overall_explanation) BETWEEN 5 AND 2000),
  resolved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_corrections_submission
  ON public.plant_correction_requests(submission_id, created_at DESC);

-- -----------------------------------------------------------------------------
-- 3. plant_versions
-- Immutable version snapshots created whenever an approved plant is edited.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.plant_versions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  plant_id UUID NOT NULL REFERENCES public.plants(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL CHECK (version_number >= 1),
  previous_data JSONB NOT NULL,
  updated_data JSONB NOT NULL,
  edit_reason TEXT,
  requires_reverification BOOLEAN NOT NULL DEFAULT FALSE,
  edited_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_plant_versions_number UNIQUE (plant_id, version_number)
);

CREATE INDEX IF NOT EXISTS idx_plant_versions_plant
  ON public.plant_versions(plant_id, version_number DESC);

DROP TRIGGER IF EXISTS trg_plant_versions_immutable ON public.plant_versions;
CREATE TRIGGER trg_plant_versions_immutable
  BEFORE UPDATE OR DELETE ON public.plant_versions
  FOR EACH ROW EXECUTE FUNCTION public.prevent_audit_log_mutation();

-- -----------------------------------------------------------------------------
-- Row Level Security
-- -----------------------------------------------------------------------------
ALTER TABLE public.plant_verification_checklist ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.plant_correction_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.plant_versions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "checklist_staff_manage" ON public.plant_verification_checklist;
CREATE POLICY "checklist_staff_manage"
  ON public.plant_verification_checklist FOR ALL
  TO authenticated
  USING (public.current_user_role() IN ('TEACHER', 'SUPER_ADMIN'))
  WITH CHECK (public.current_user_role() IN ('TEACHER', 'SUPER_ADMIN'));

DROP POLICY IF EXISTS "checklist_student_read_own" ON public.plant_verification_checklist;
CREATE POLICY "checklist_student_read_own"
  ON public.plant_verification_checklist FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.plant_submissions s
      WHERE s.id = plant_verification_checklist.submission_id
        AND s.submitted_by = auth.uid()
    )
  );

DROP POLICY IF EXISTS "corrections_staff_manage" ON public.plant_correction_requests;
CREATE POLICY "corrections_staff_manage"
  ON public.plant_correction_requests FOR ALL
  TO authenticated
  USING (public.current_user_role() IN ('TEACHER', 'SUPER_ADMIN'))
  WITH CHECK (public.current_user_role() IN ('TEACHER', 'SUPER_ADMIN'));

DROP POLICY IF EXISTS "corrections_student_read_own" ON public.plant_correction_requests;
CREATE POLICY "corrections_student_read_own"
  ON public.plant_correction_requests FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.plant_submissions s
      WHERE s.id = plant_correction_requests.submission_id
        AND s.submitted_by = auth.uid()
    )
  );

DROP POLICY IF EXISTS "plant_versions_staff_select" ON public.plant_versions;
CREATE POLICY "plant_versions_staff_select"
  ON public.plant_versions FOR SELECT
  TO authenticated
  USING (public.current_user_role() IN ('TEACHER', 'SUPER_ADMIN'));
