-- =============================================================================
-- AgnesFlora - Migration 0013: Scheduled Maintenance Windows & Portal Toggle
-- Adds portal_enabled plus scheduled_start_at / scheduled_end_at to the
-- existing singleton public.maintenance_settings table.
-- Safe to run multiple times (IF NOT EXISTS).
-- =============================================================================

ALTER TABLE public.maintenance_settings
  ADD COLUMN IF NOT EXISTS portal_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS scheduled_start_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS scheduled_end_at TIMESTAMPTZ;

COMMENT ON COLUMN public.maintenance_settings.portal_enabled IS
  'Show maintenance banner on the private web portal (apps/portal).';
COMMENT ON COLUMN public.maintenance_settings.scheduled_start_at IS
  'Optional UTC timestamp when the maintenance window begins.';
COMMENT ON COLUMN public.maintenance_settings.scheduled_end_at IS
  'Optional UTC timestamp when the maintenance window ends.';
