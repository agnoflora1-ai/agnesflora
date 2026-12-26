-- =============================================================================
-- AgnesFlora - Migration 0014: Full Shutdown / Hard Maintenance Lockout Flag
-- Adds block_access to public.maintenance_settings so Super Admin can toggle
-- between a soft warning banner (FALSE) and a full-screen + API 503 shutdown
-- during the scheduled ACTIVE maintenance window (TRUE).
-- =============================================================================

ALTER TABLE public.maintenance_settings
  ADD COLUMN IF NOT EXISTS block_access BOOLEAN NOT NULL DEFAULT FALSE;
