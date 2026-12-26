-- =============================================================================
-- AgnesFlora - Migration 0005: Profile Academic Metadata & App Preferences
-- Supports Phase 3 private Android app profile & preferences without weakening
-- anti-privilege-escalation triggers on role/department/email/is_active.
-- =============================================================================

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS academic_year TEXT CHECK (
    academic_year IS NULL OR char_length(academic_year) BETWEEN 2 AND 40
  ),
  ADD COLUMN IF NOT EXISTS designation TEXT CHECK (
    designation IS NULL OR char_length(designation) BETWEEN 2 AND 80
  ),
  ADD COLUMN IF NOT EXISTS theme_preference TEXT NOT NULL DEFAULT 'system' CHECK (
    theme_preference IN ('system', 'light', 'dark')
  ),
  ADD COLUMN IF NOT EXISTS notification_preferences JSONB NOT NULL DEFAULT
    '{"push_enabled": true, "submission_updates": true, "app_updates": true, "announcements": true}'::jsonb;
