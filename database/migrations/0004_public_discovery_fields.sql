-- =============================================================================
-- AgnesFlora - Migration 0004: Phase 2 Public Discovery & Filter Attributes
-- Adds optional botanical filter/discovery metadata on public.plants.
-- All columns are nullable or defaulted for full backwards compatibility.
-- =============================================================================

ALTER TABLE public.plants
  ADD COLUMN IF NOT EXISTS is_native BOOLEAN,
  ADD COLUMN IF NOT EXISTS is_flowering BOOLEAN,
  ADD COLUMN IF NOT EXISTS habitat TEXT,
  ADD COLUMN IF NOT EXISTS distribution TEXT,
  ADD COLUMN IF NOT EXISTS uses_tags TEXT[] NOT NULL DEFAULT '{}'::text[],
  ADD COLUMN IF NOT EXISTS is_featured BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS plant_of_the_day_date DATE;

CREATE INDEX IF NOT EXISTS idx_plants_featured_public
  ON public.plants(is_featured, common_name)
  WHERE approval_status = 'APPROVED' AND is_published = TRUE AND deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_plants_potd_date
  ON public.plants(plant_of_the_day_date)
  WHERE plant_of_the_day_date IS NOT NULL
    AND approval_status = 'APPROVED'
    AND is_published = TRUE
    AND deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_plants_native_flowering
  ON public.plants(is_native, is_flowering)
  WHERE approval_status = 'APPROVED' AND is_published = TRUE AND deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_plants_uses_tags_gin
  ON public.plants USING gin (uses_tags);

CREATE INDEX IF NOT EXISTS idx_plants_local_name_trgm
  ON public.plants USING gin (local_name gin_trgm_ops)
  WHERE local_name IS NOT NULL;
