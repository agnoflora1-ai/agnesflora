-- =============================================================================
-- AgnesFlora - Migration 0009: Permanent Plant IDs (AGF-XXXX), QR Assets,
-- Privacy-Safe Scan Analytics & Temporary Bulk Export History
-- Target: Supabase PostgreSQL 15+
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Atomic Permanent Plant Identifier Sequence (AGF-0001, AGF-0002, ...)
-- -----------------------------------------------------------------------------
CREATE SEQUENCE IF NOT EXISTS public.agf_plant_code_seq
  START WITH 1
  INCREMENT BY 1
  NO MAXVALUE
  CACHE 1;

ALTER TABLE public.plants
  ADD COLUMN IF NOT EXISTS permanent_code TEXT UNIQUE
  CHECK (permanent_code IS NULL OR permanent_code ~ '^AGF-[0-9]{4,}$');

CREATE INDEX IF NOT EXISTS idx_plants_permanent_code
  ON public.plants(permanent_code)
  WHERE permanent_code IS NOT NULL;

CREATE OR REPLACE FUNCTION public.allocate_next_agf_code()
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_num BIGINT;
BEGIN
  v_num := nextval('public.agf_plant_code_seq');
  RETURN 'AGF-' || LPAD(v_num::text, GREATEST(4, char_length(v_num::text)), '0');
END;
$$;

-- Prevent accidental modification or removal of an already-assigned permanent_code
CREATE OR REPLACE FUNCTION public.protect_permanent_plant_code()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.permanent_code IS NOT NULL AND NEW.permanent_code IS DISTINCT FROM OLD.permanent_code THEN
    RAISE EXCEPTION 'permanent_code (%) is immutable and cannot be changed or removed', OLD.permanent_code;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_plants_protect_permanent_code ON public.plants;
CREATE TRIGGER trg_plants_protect_permanent_code
  BEFORE UPDATE ON public.plants
  FOR EACH ROW EXECUTE FUNCTION public.protect_permanent_plant_code();

-- Backfill any existing approved plants that do not yet have a permanent_code
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT id FROM public.plants
    WHERE approval_status = 'APPROVED' AND permanent_code IS NULL
    ORDER BY created_at ASC, id ASC
  LOOP
    UPDATE public.plants
    SET permanent_code = public.allocate_next_agf_code()
    WHERE id = r.id;
  END LOOP;
END $$;

-- -----------------------------------------------------------------------------
-- 2. Extend qr_codes for permanent URLs, status lifecycle & reproducible assets
-- -----------------------------------------------------------------------------
ALTER TABLE public.qr_codes
  ADD COLUMN IF NOT EXISTS permanent_url TEXT,
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'ACTIVE'
    CHECK (status IN ('ACTIVE', 'DISABLED')),
  ADD COLUMN IF NOT EXISTS asset_format TEXT NOT NULL DEFAULT 'PNG'
    CHECK (asset_format IN ('PNG', 'SVG')),
  ADD COLUMN IF NOT EXISTS storage_bucket TEXT,
  ADD COLUMN IF NOT EXISTS storage_path TEXT,
  ADD COLUMN IF NOT EXISTS error_correction TEXT NOT NULL DEFAULT 'H'
    CHECK (error_correction IN ('L', 'M', 'Q', 'H')),
  ADD COLUMN IF NOT EXISTS disabled_reason TEXT,
  ADD COLUMN IF NOT EXISTS updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL;

-- Ensure at most one ACTIVE QR mapping per plant
CREATE UNIQUE INDEX IF NOT EXISTS uq_qr_codes_active_plant
  ON public.qr_codes(plant_id)
  WHERE status = 'ACTIVE';

-- -----------------------------------------------------------------------------
-- 3. Extend qr_scan_events for deduplication, event types, bot & internal flags
-- -----------------------------------------------------------------------------
ALTER TABLE public.qr_scan_events
  ADD COLUMN IF NOT EXISTS event_type TEXT NOT NULL DEFAULT 'QR_SCAN'
    CHECK (event_type IN ('QR_SCAN', 'PAGE_VIEW')),
  ADD COLUMN IF NOT EXISTS dedupe_key TEXT CHECK (dedupe_key IS NULL OR char_length(dedupe_key) <= 128),
  ADD COLUMN IF NOT EXISTS is_bot BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS is_internal BOOLEAN NOT NULL DEFAULT FALSE;

CREATE INDEX IF NOT EXISTS idx_qr_scans_dedupe
  ON public.qr_scan_events(plant_id, dedupe_key, scanned_at DESC)
  WHERE dedupe_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_qr_scans_analytics
  ON public.qr_scan_events(event_type, is_bot, is_internal, scanned_at DESC);

-- -----------------------------------------------------------------------------
-- 4. Bulk QR Exports Table (temporary private exports with expiration)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.qr_exports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  requested_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  plant_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  plant_count INTEGER NOT NULL DEFAULT 0 CHECK (plant_count >= 0),
  export_format TEXT NOT NULL
    CHECK (export_format IN ('PNG', 'SVG', 'PDF_INDIVIDUAL', 'PDF_A4', 'ZIP')),
  template TEXT NOT NULL DEFAULT 'STANDARD',
  layout_config JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING', 'PROCESSING', 'COMPLETED', 'PARTIAL', 'FAILED', 'EXPIRED')),
  succeeded_count INTEGER NOT NULL DEFAULT 0 CHECK (succeeded_count >= 0),
  failed_items JSONB NOT NULL DEFAULT '[]'::jsonb,
  storage_bucket TEXT DEFAULT 'qr-exports',
  storage_path TEXT,
  file_size_bytes BIGINT CHECK (file_size_bytes IS NULL OR file_size_bytes >= 0),
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '24 hours')
);

CREATE INDEX IF NOT EXISTS idx_qr_exports_requester ON public.qr_exports(requested_by, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_qr_exports_expires ON public.qr_exports(expires_at) WHERE status IN ('COMPLETED', 'PARTIAL');

ALTER TABLE public.qr_exports ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "qr_exports_owner_or_admin_read" ON public.qr_exports;
CREATE POLICY "qr_exports_owner_or_admin_read"
  ON public.qr_exports FOR SELECT
  TO authenticated
  USING (
    requested_by = auth.uid()
    OR public.current_user_role() IN ('TEACHER', 'SUPER_ADMIN')
  );

-- -----------------------------------------------------------------------------
-- 5. Storage Buckets for QR Assets & Temporary Private Bulk Exports
-- -----------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  (
    'qr-assets',
    'qr-assets',
    FALSE,
    5242880,
    ARRAY['image/png', 'image/svg+xml']
  ),
  (
    'qr-exports',
    'qr-exports',
    FALSE,
    52428800,
    ARRAY['application/pdf', 'application/zip', 'image/png', 'image/svg+xml']
  )
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "qr_assets_staff_read" ON storage.objects;
CREATE POLICY "qr_assets_staff_read"
  ON storage.objects FOR SELECT
  TO authenticated
  USING (bucket_id = 'qr-assets');

DROP POLICY IF EXISTS "qr_exports_staff_read" ON storage.objects;
CREATE POLICY "qr_exports_staff_read"
  ON storage.objects FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'qr-exports'
    AND (
      (storage.foldername(name))[1] = auth.uid()::text
      OR public.is_super_admin()
    )
  );
