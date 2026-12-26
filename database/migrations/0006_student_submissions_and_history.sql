-- =============================================================================
-- AgnesFlora - Migration 0006: Phase 4 Student Submissions, Images & History
-- Extends existing public.plant_submissions and adds private submission_images
-- and append-only plant_submission_history tables with strict owner-only RLS.
-- No image binaries are stored in PostgreSQL.
-- =============================================================================

-- Ensure photo type enum exists
DO $$ BEGIN
  CREATE TYPE public.submission_image_type AS ENUM (
    'WHOLE_PLANT',
    'LEAVES',
    'FLOWERS',
    'FRUITS',
    'STEM_OR_BARK',
    'OTHER'
  );
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

-- Extend plant_submissions for fast indexing, readable IDs, and workflow history
ALTER TABLE public.plant_submissions
  ADD COLUMN IF NOT EXISTS submission_code TEXT UNIQUE,
  ADD COLUMN IF NOT EXISTS common_name TEXT,
  ADD COLUMN IF NOT EXISTS scientific_name TEXT,
  ADD COLUMN IF NOT EXISTS category public.plant_category DEFAULT 'OTHER',
  ADD COLUMN IF NOT EXISTS rejection_reason TEXT,
  ADD COLUMN IF NOT EXISTS resubmission_count INTEGER NOT NULL DEFAULT 0 CHECK (resubmission_count >= 0);

-- Indexes required for student dashboard, search, sorting, and ownership queries
CREATE INDEX IF NOT EXISTS idx_submissions_submitted_by_created
  ON public.plant_submissions(submitted_by, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_submissions_status
  ON public.plant_submissions(status);
CREATE INDEX IF NOT EXISTS idx_submissions_plant_id
  ON public.plant_submissions(plant_id);
CREATE INDEX IF NOT EXISTS idx_submissions_common_name_trgm
  ON public.plant_submissions USING gin (common_name gin_trgm_ops)
  WHERE common_name IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_submissions_scientific_name_trgm
  ON public.plant_submissions USING gin (scientific_name gin_trgm_ops)
  WHERE scientific_name IS NOT NULL;

-- -----------------------------------------------------------------------------
-- submission_images
-- Private student draft/submission photographs stored in Supabase Storage
-- bucket 'plant-drafts' at plants/{student_user_id}/{submission_id}/{filename}.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.submission_images (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  submission_id UUID NOT NULL REFERENCES public.plant_submissions(id) ON DELETE CASCADE,
  uploaded_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  storage_bucket TEXT NOT NULL DEFAULT 'plant-drafts' CHECK (storage_bucket = 'plant-drafts'),
  storage_path TEXT NOT NULL CHECK (
    char_length(storage_path) BETWEEN 5 AND 512
    AND storage_path NOT LIKE 'data:%'
    AND storage_path NOT LIKE 'http%'
  ),
  original_filename TEXT CHECK (original_filename IS NULL OR char_length(original_filename) <= 255),
  mime_type TEXT NOT NULL CHECK (mime_type IN ('image/jpeg', 'image/png', 'image/webp')),
  file_size_bytes BIGINT NOT NULL CHECK (file_size_bytes > 0 AND file_size_bytes <= 10485760),
  image_type public.submission_image_type NOT NULL DEFAULT 'WHOLE_PLANT',
  caption TEXT CHECK (caption IS NULL OR char_length(caption) <= 300),
  sort_order INTEGER NOT NULL DEFAULT 0 CHECK (sort_order >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_submission_images_bucket_path UNIQUE (storage_bucket, storage_path)
);

CREATE INDEX IF NOT EXISTS idx_submission_images_submission
  ON public.submission_images(submission_id, sort_order ASC, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_submission_images_owner
  ON public.submission_images(uploaded_by);

-- -----------------------------------------------------------------------------
-- plant_submission_history
-- Append-only timeline of draft creation, edits, submissions, rejections & approvals.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.plant_submission_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  submission_id UUID NOT NULL REFERENCES public.plant_submissions(id) ON DELETE CASCADE,
  actor_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  actor_role public.app_role,
  from_status public.plant_approval_status,
  to_status public.plant_approval_status NOT NULL,
  action TEXT NOT NULL CHECK (char_length(action) BETWEEN 2 AND 80),
  notes TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_submission_history_sub_time
  ON public.plant_submission_history(submission_id, created_at DESC);

-- Prevent updates/deletes on history ledger
DROP TRIGGER IF EXISTS trg_submission_history_immutable ON public.plant_submission_history;
CREATE TRIGGER trg_submission_history_immutable
  BEFORE UPDATE OR DELETE ON public.plant_submission_history
  FOR EACH ROW EXECUTE FUNCTION public.prevent_audit_log_mutation();

-- -----------------------------------------------------------------------------
-- Strict Row Level Security on new tables
-- -----------------------------------------------------------------------------
ALTER TABLE public.submission_images ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.plant_submission_history ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "submission_images_owner_select" ON public.submission_images;
CREATE POLICY "submission_images_owner_select"
  ON public.submission_images FOR SELECT
  TO authenticated
  USING (
    uploaded_by = auth.uid()
    OR public.is_super_admin()
    OR (
      public.is_teacher()
      AND EXISTS (
        SELECT 1 FROM public.plant_submissions s
        WHERE s.id = submission_images.submission_id
          AND s.department_code = public.current_user_department()
      )
    )
  );

DROP POLICY IF EXISTS "submission_images_owner_insert" ON public.submission_images;
CREATE POLICY "submission_images_owner_insert"
  ON public.submission_images FOR INSERT
  TO authenticated
  WITH CHECK (
    uploaded_by = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.plant_submissions s
      WHERE s.id = submission_images.submission_id
        AND s.submitted_by = auth.uid()
        AND s.status IN ('DRAFT', 'REJECTED', 'REVISION_REQUESTED')
    )
  );

DROP POLICY IF EXISTS "submission_images_owner_delete" ON public.submission_images;
CREATE POLICY "submission_images_owner_delete"
  ON public.submission_images FOR DELETE
  TO authenticated
  USING (
    (
      uploaded_by = auth.uid()
      AND EXISTS (
        SELECT 1 FROM public.plant_submissions s
        WHERE s.id = submission_images.submission_id
          AND s.submitted_by = auth.uid()
          AND s.status IN ('DRAFT', 'REJECTED', 'REVISION_REQUESTED')
      )
    )
    OR public.is_super_admin()
  );

DROP POLICY IF EXISTS "submission_history_owner_select" ON public.plant_submission_history;
CREATE POLICY "submission_history_owner_select"
  ON public.plant_submission_history FOR SELECT
  TO authenticated
  USING (
    public.is_super_admin()
    OR EXISTS (
      SELECT 1 FROM public.plant_submissions s
      WHERE s.id = plant_submission_history.submission_id
        AND (
          s.submitted_by = auth.uid()
          OR (public.is_teacher() AND s.department_code = public.current_user_department())
        )
    )
  );
