-- =============================================================================
-- AgnesFlora - Seed 0001: Canonical Roles & Baseline System Settings
-- Safe & idempotent. Contains NO fake plants, NO fake users, NO fake metrics.
-- =============================================================================

INSERT INTO public.roles (code, display_name, description, permissions)
VALUES
  (
    'STUDENT',
    'Student Contributor',
    'Private Android app contributor who manages personal drafts and views approved campus plants.',
    '["plants:read_public", "submissions:create_own", "submissions:read_own", "submissions:update_own_draft", "notifications:read_own", "app_releases:read_published"]'::jsonb
  ),
  (
    'TEACHER',
    'Department Faculty Reviewer',
    'Department-scoped botanical reviewer with access to department plants, submissions, and QR scan events.',
    '["plants:read_public", "plants:read_department", "plants:update_department", "submissions:read_department", "submissions:review_department", "qr_codes:manage_department", "analytics:read_department", "notifications:read_own", "app_releases:read_published"]'::jsonb
  ),
  (
    'SUPER_ADMIN',
    'System Super Administrator',
    'Authorized institution-wide administrator managing roles, catalog approval, audit logs, settings, and APK releases.',
    '["*"]'::jsonb
  )
ON CONFLICT (code) DO UPDATE SET
  display_name = EXCLUDED.display_name,
  description = EXCLUDED.description,
  permissions = EXCLUDED.permissions;

INSERT INTO public.app_settings (key, value, description, is_public)
VALUES
  (
    'institution.info',
    '{"name": "St. Agnes College (Autonomous)", "city": "Mangaluru", "state": "Karnataka", "country": "India", "platform": "AgnesFlora"}'::jsonb,
    'Institutional identity displayed on public website and mobile app.',
    TRUE
  ),
  (
    'public_web.features',
    '{"allow_public_registration": false, "allow_public_submissions": false, "allow_public_dashboard": false, "qr_resolution_enabled": true}'::jsonb,
    'Authoritative Phase 1 feature flags enforcing public website boundaries.',
    TRUE
  ),
  (
    'mobile.android_release',
    '{"application_id": "in.edu.stagnes.agnesflora", "min_supported_version_code": 1, "active_channel": "production"}'::jsonb,
    'Baseline Android release configuration managed by Super Admins.',
    FALSE
  ),
  (
    'media.constraints',
    '{"max_image_bytes": 10485760, "allowed_mime_types": ["image/jpeg", "image/png", "image/webp", "image/avif"]}'::jsonb,
    'Allowed image upload constraints enforced across clients and backend.',
    FALSE
  )
ON CONFLICT (key) DO UPDATE SET
  value = EXCLUDED.value,
  description = EXCLUDED.description,
  is_public = EXCLUDED.is_public;
