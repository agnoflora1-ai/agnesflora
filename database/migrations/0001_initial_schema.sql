-- =============================================================================
-- AgnesFlora - Migration 0001: Initial Relational Schema
-- Target: Supabase PostgreSQL 15+
-- Institution: St. Agnes College (Autonomous), Mangaluru
--
-- Notes:
-- - Zero image binaries are stored in PostgreSQL; all media lives in Supabase Storage.
-- - All timestamps use TIMESTAMPTZ in UTC.
-- - UUID primary keys generated via pgcrypto/gen_random_uuid().
-- - Foreign keys, CHECK constraints, unique constraints, and indexes enforce integrity.
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "pg_trgm";

-- -----------------------------------------------------------------------------
-- Enum Types
-- -----------------------------------------------------------------------------
DO $$ BEGIN
  CREATE TYPE public.app_role AS ENUM ('STUDENT', 'TEACHER', 'SUPER_ADMIN');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE public.plant_approval_status AS ENUM (
    'DRAFT',
    'PENDING_REVIEW',
    'REVISION_REQUESTED',
    'APPROVED',
    'REJECTED',
    'ARCHIVED'
  );
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE public.conservation_status AS ENUM (
    'UNKNOWN',
    'LEAST_CONCERN',
    'NEAR_THREATENED',
    'VULNERABLE',
    'ENDANGERED',
    'CRITICALLY_ENDANGERED',
    'CULTIVATED'
  );
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE public.plant_category AS ENUM (
    'TREE',
    'SHRUB',
    'HERB',
    'CLIMBER',
    'CREEPER',
    'FERN',
    'PALM',
    'AQUATIC',
    'SUCCULENT',
    'ORCHID',
    'GRASS',
    'MEDICINAL',
    'ORNAMENTAL',
    'OTHER'
  );
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE public.release_status AS ENUM (
    'DRAFT',
    'TESTING',
    'PUBLISHED',
    'DEPRECATED',
    'REVOKED'
  );
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE public.notification_type AS ENUM (
    'SYSTEM',
    'SUBMISSION_STATUS',
    'REVIEW_ASSIGNED',
    'PLANT_PUBLISHED',
    'APP_UPDATE',
    'SECURITY'
  );
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

-- -----------------------------------------------------------------------------
-- Utility Trigger: automatic updated_at maintenance
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

-- -----------------------------------------------------------------------------
-- 1. roles
-- Canonical role catalog referenced by profiles.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.roles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code public.app_role NOT NULL UNIQUE,
  display_name TEXT NOT NULL CHECK (char_length(display_name) BETWEEN 2 AND 80),
  description TEXT,
  permissions JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_roles_updated_at ON public.roles;
CREATE TRIGGER trg_roles_updated_at
  BEFORE UPDATE ON public.roles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 2. profiles
-- 1:1 extension of auth.users. Never trust frontend-supplied role values.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL CHECK (char_length(full_name) BETWEEN 1 AND 160),
  role_id UUID NOT NULL REFERENCES public.roles(id) ON DELETE RESTRICT,
  role_code public.app_role NOT NULL DEFAULT 'STUDENT',
  department_code TEXT CHECK (department_code IS NULL OR char_length(department_code) BETWEEN 2 AND 32),
  register_number TEXT UNIQUE CHECK (register_number IS NULL OR char_length(register_number) BETWEEN 3 AND 40),
  phone TEXT CHECK (phone IS NULL OR char_length(phone) BETWEEN 7 AND 24),
  avatar_storage_path TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  last_seen_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_profiles_role_code ON public.profiles(role_code);
CREATE INDEX IF NOT EXISTS idx_profiles_department_code ON public.profiles(department_code);
CREATE INDEX IF NOT EXISTS idx_profiles_active ON public.profiles(is_active);

DROP TRIGGER IF EXISTS trg_profiles_updated_at ON public.profiles;
CREATE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 3. plant_taxonomy
-- Hierarchical botanical classification reference.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.plant_taxonomy (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kingdom TEXT NOT NULL DEFAULT 'Plantae',
  phylum TEXT,
  class_name TEXT,
  order_name TEXT,
  family TEXT NOT NULL CHECK (char_length(family) BETWEEN 2 AND 120),
  genus TEXT NOT NULL CHECK (char_length(genus) BETWEEN 2 AND 120),
  species TEXT NOT NULL CHECK (char_length(species) BETWEEN 2 AND 120),
  subspecies TEXT,
  cultivar TEXT,
  author_citation TEXT,
  scientific_name TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_taxonomy_binomial UNIQUE (family, genus, species, subspecies, cultivar)
);

CREATE INDEX IF NOT EXISTS idx_taxonomy_family ON public.plant_taxonomy(family);
CREATE INDEX IF NOT EXISTS idx_taxonomy_genus ON public.plant_taxonomy(genus);
CREATE INDEX IF NOT EXISTS idx_taxonomy_scientific_trgm
  ON public.plant_taxonomy USING gin (scientific_name gin_trgm_ops);

DROP TRIGGER IF EXISTS trg_plant_taxonomy_updated_at ON public.plant_taxonomy;
CREATE TRIGGER trg_plant_taxonomy_updated_at
  BEFORE UPDATE ON public.plant_taxonomy
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 4. plant_locations
-- Campus blocks, garden zones, beds, and GPS anchors.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.plant_locations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  zone_code TEXT NOT NULL UNIQUE CHECK (char_length(zone_code) BETWEEN 2 AND 32),
  zone_name TEXT NOT NULL CHECK (char_length(zone_name) BETWEEN 2 AND 160),
  building_or_block TEXT,
  description TEXT,
  latitude NUMERIC(9, 6) CHECK (latitude IS NULL OR latitude BETWEEN -90 AND 90),
  longitude NUMERIC(9, 6) CHECK (longitude IS NULL OR longitude BETWEEN -180 AND 180),
  altitude_m NUMERIC(7, 2),
  is_public BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_locations_zone_code ON public.plant_locations(zone_code);
CREATE INDEX IF NOT EXISTS idx_locations_public ON public.plant_locations(is_public);

DROP TRIGGER IF EXISTS trg_plant_locations_updated_at ON public.plant_locations;
CREATE TRIGGER trg_plant_locations_updated_at
  BEFORE UPDATE ON public.plant_locations
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 5. plants
-- Authoritative botanical catalog. Public website reads ONLY APPROVED & published rows.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.plants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  accession_code TEXT NOT NULL UNIQUE CHECK (char_length(accession_code) BETWEEN 3 AND 40),
  slug TEXT NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  common_name TEXT NOT NULL CHECK (char_length(common_name) BETWEEN 2 AND 180),
  local_name TEXT,
  scientific_name TEXT NOT NULL CHECK (char_length(scientific_name) BETWEEN 2 AND 220),
  category public.plant_category NOT NULL DEFAULT 'OTHER',
  conservation_status public.conservation_status NOT NULL DEFAULT 'UNKNOWN',
  taxonomy_id UUID REFERENCES public.plant_taxonomy(id) ON DELETE SET NULL,
  location_id UUID REFERENCES public.plant_locations(id) ON DELETE SET NULL,
  department_code TEXT CHECK (department_code IS NULL OR char_length(department_code) BETWEEN 2 AND 32),
  summary TEXT,
  description TEXT,
  morphological_notes TEXT,
  ecological_notes TEXT,
  medicinal_uses TEXT,
  native_region TEXT,
  blooming_season TEXT,
  planted_year SMALLINT CHECK (planted_year IS NULL OR planted_year BETWEEN 1800 AND 2200),
  latitude NUMERIC(9, 6) CHECK (latitude IS NULL OR latitude BETWEEN -90 AND 90),
  longitude NUMERIC(9, 6) CHECK (longitude IS NULL OR longitude BETWEEN -180 AND 180),
  approval_status public.plant_approval_status NOT NULL DEFAULT 'DRAFT',
  is_published BOOLEAN NOT NULL DEFAULT FALSE,
  approved_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  approved_at TIMESTAMPTZ,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_published_must_be_approved
    CHECK (NOT is_published OR approval_status = 'APPROVED')
);

CREATE INDEX IF NOT EXISTS idx_plants_public_catalog
  ON public.plants(category, common_name)
  WHERE approval_status = 'APPROVED' AND is_published = TRUE AND deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_plants_department_status
  ON public.plants(department_code, approval_status)
  WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_plants_taxonomy_id ON public.plants(taxonomy_id);
CREATE INDEX IF NOT EXISTS idx_plants_location_id ON public.plants(location_id);
CREATE INDEX IF NOT EXISTS idx_plants_common_name_trgm
  ON public.plants USING gin (common_name gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_plants_scientific_name_trgm
  ON public.plants USING gin (scientific_name gin_trgm_ops);

DROP TRIGGER IF EXISTS trg_plants_updated_at ON public.plants;
CREATE TRIGGER trg_plants_updated_at
  BEFORE UPDATE ON public.plants
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 6. plant_images
-- Metadata references to Supabase Storage objects ONLY (never image binaries).
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.plant_images (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  plant_id UUID NOT NULL REFERENCES public.plants(id) ON DELETE CASCADE,
  storage_bucket TEXT NOT NULL CHECK (storage_bucket IN ('plant-images', 'plant-drafts')),
  storage_path TEXT NOT NULL CHECK (
    char_length(storage_path) BETWEEN 3 AND 512
    AND storage_path NOT LIKE 'data:%'
    AND storage_path NOT LIKE 'http%'
  ),
  mime_type TEXT NOT NULL CHECK (mime_type IN ('image/jpeg', 'image/png', 'image/webp', 'image/avif')),
  file_size_bytes BIGINT NOT NULL CHECK (file_size_bytes > 0 AND file_size_bytes <= 20971520),
  width_px INTEGER CHECK (width_px IS NULL OR width_px > 0),
  height_px INTEGER CHECK (height_px IS NULL OR height_px > 0),
  alt_text TEXT NOT NULL DEFAULT '' CHECK (char_length(alt_text) <= 280),
  caption TEXT CHECK (caption IS NULL OR char_length(caption) <= 500),
  is_primary BOOLEAN NOT NULL DEFAULT FALSE,
  sort_order INTEGER NOT NULL DEFAULT 0 CHECK (sort_order >= 0),
  uploaded_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_plant_images_bucket_path UNIQUE (storage_bucket, storage_path)
);

CREATE INDEX IF NOT EXISTS idx_plant_images_plant_order
  ON public.plant_images(plant_id, is_primary DESC, sort_order ASC);
CREATE UNIQUE INDEX IF NOT EXISTS uq_plant_images_single_primary
  ON public.plant_images(plant_id)
  WHERE is_primary = TRUE;

DROP TRIGGER IF EXISTS trg_plant_images_updated_at ON public.plant_images;
CREATE TRIGGER trg_plant_images_updated_at
  BEFORE UPDATE ON public.plant_images
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 7. plant_submissions
-- Private student/teacher draft & review workflow table (workflow UI in later phase).
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.plant_submissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  client_draft_id UUID UNIQUE,
  plant_id UUID REFERENCES public.plants(id) ON DELETE SET NULL,
  submitted_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  department_code TEXT CHECK (department_code IS NULL OR char_length(department_code) BETWEEN 2 AND 32),
  assigned_reviewer_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  status public.plant_approval_status NOT NULL DEFAULT 'DRAFT',
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  image_manifest JSONB NOT NULL DEFAULT '[]'::jsonb,
  reviewer_notes TEXT,
  submitted_at TIMESTAMPTZ,
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_submissions_owner ON public.plant_submissions(submitted_by, status);
CREATE INDEX IF NOT EXISTS idx_submissions_dept_status ON public.plant_submissions(department_code, status);
CREATE INDEX IF NOT EXISTS idx_submissions_reviewer ON public.plant_submissions(assigned_reviewer_id, status);

DROP TRIGGER IF EXISTS trg_plant_submissions_updated_at ON public.plant_submissions;
CREATE TRIGGER trg_plant_submissions_updated_at
  BEFORE UPDATE ON public.plant_submissions
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 8. qr_codes
-- Permanent QR target mappings for campus plant signage.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.qr_codes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE CHECK (code ~ '^[A-Za-z0-9_-]{6,64}$'),
  plant_id UUID NOT NULL REFERENCES public.plants(id) ON DELETE CASCADE,
  target_path TEXT NOT NULL CHECK (target_path LIKE '/plants/%'),
  label_title TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  expires_at TIMESTAMPTZ,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_qr_codes_plant_id ON public.qr_codes(plant_id);
CREATE INDEX IF NOT EXISTS idx_qr_codes_active ON public.qr_codes(code) WHERE is_active = TRUE;

DROP TRIGGER IF EXISTS trg_qr_codes_updated_at ON public.qr_codes;
CREATE TRIGGER trg_qr_codes_updated_at
  BEFORE UPDATE ON public.qr_codes
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 9. qr_scan_events
-- Privacy-respecting QR scan telemetry (written by backend service role).
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.qr_scan_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  qr_code_id UUID NOT NULL REFERENCES public.qr_codes(id) ON DELETE CASCADE,
  plant_id UUID NOT NULL REFERENCES public.plants(id) ON DELETE CASCADE,
  scanned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  source TEXT NOT NULL DEFAULT 'WEB' CHECK (source IN ('WEB', 'ANDROID_APP', 'UNKNOWN')),
  visitor_hash TEXT CHECK (visitor_hash IS NULL OR char_length(visitor_hash) <= 128),
  user_agent_family TEXT CHECK (user_agent_family IS NULL OR char_length(user_agent_family) <= 120),
  referer_host TEXT CHECK (referer_host IS NULL OR char_length(referer_host) <= 180),
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS idx_qr_scans_qr_time ON public.qr_scan_events(qr_code_id, scanned_at DESC);
CREATE INDEX IF NOT EXISTS idx_qr_scans_plant_time ON public.qr_scan_events(plant_id, scanned_at DESC);

-- -----------------------------------------------------------------------------
-- 10. notifications
-- Per-user notification inbox for app users.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  recipient_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  type public.notification_type NOT NULL DEFAULT 'SYSTEM',
  title TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 180),
  body TEXT NOT NULL CHECK (char_length(body) BETWEEN 1 AND 1500),
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_notifications_recipient_unread
  ON public.notifications(recipient_id, is_read, created_at DESC);

-- -----------------------------------------------------------------------------
-- 11. audit_logs
-- Immutable append-only security and governance ledger.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  actor_role public.app_role,
  action TEXT NOT NULL CHECK (char_length(action) BETWEEN 2 AND 120),
  entity_type TEXT NOT NULL CHECK (char_length(entity_type) BETWEEN 2 AND 80),
  entity_id TEXT,
  ip_address INET,
  request_id TEXT,
  changes JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_entity ON public.audit_logs(entity_type, entity_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_actor ON public.audit_logs(actor_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON public.audit_logs(created_at DESC);

CREATE OR REPLACE FUNCTION public.prevent_audit_log_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs is append-only; % is not permitted', TG_OP;
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_logs_immutable ON public.audit_logs;
CREATE TRIGGER trg_audit_logs_immutable
  BEFORE UPDATE OR DELETE ON public.audit_logs
  FOR EACH ROW EXECUTE FUNCTION public.prevent_audit_log_mutation();

-- -----------------------------------------------------------------------------
-- 12. app_releases
-- Super Admin-controlled private Android APK release metadata.
-- APK binaries are stored in Supabase Storage bucket 'apk-releases'.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.app_releases (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  channel TEXT NOT NULL DEFAULT 'production' CHECK (channel IN ('internal', 'staging', 'production')),
  version_name TEXT NOT NULL CHECK (version_name ~ '^[0-9]+\.[0-9]+\.[0-9]+([+-][A-Za-z0-9.-]+)?$'),
  version_code INTEGER NOT NULL CHECK (version_code > 0),
  release_notes TEXT NOT NULL DEFAULT '',
  min_supported_version_code INTEGER NOT NULL DEFAULT 1 CHECK (min_supported_version_code > 0),
  is_mandatory BOOLEAN NOT NULL DEFAULT FALSE,
  storage_bucket TEXT NOT NULL DEFAULT 'apk-releases' CHECK (storage_bucket = 'apk-releases'),
  storage_path TEXT NOT NULL CHECK (
    char_length(storage_path) BETWEEN 5 AND 512
    AND storage_path LIKE '%.apk'
  ),
  file_size_bytes BIGINT CHECK (file_size_bytes IS NULL OR file_size_bytes > 0),
  sha256_checksum TEXT NOT NULL CHECK (sha256_checksum ~ '^[a-fA-F0-9]{64}$'),
  status public.release_status NOT NULL DEFAULT 'DRAFT',
  published_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  published_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_app_releases_channel_code UNIQUE (channel, version_code),
  CONSTRAINT uq_app_releases_channel_name UNIQUE (channel, version_name),
  CONSTRAINT chk_min_supported_lte_current CHECK (min_supported_version_code <= version_code),
  CONSTRAINT chk_published_has_timestamp CHECK (status <> 'PUBLISHED' OR published_at IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS idx_app_releases_lookup
  ON public.app_releases(channel, status, version_code DESC);

DROP TRIGGER IF EXISTS trg_app_releases_updated_at ON public.app_releases;
CREATE TRIGGER trg_app_releases_updated_at
  BEFORE UPDATE ON public.app_releases
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 13. app_settings
-- Dynamic platform configuration managed by Super Admins.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.app_settings (
  key TEXT PRIMARY KEY CHECK (key ~ '^[a-z0-9._-]{2,100}$'),
  value JSONB NOT NULL,
  description TEXT,
  is_public BOOLEAN NOT NULL DEFAULT FALSE,
  updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_app_settings_public ON public.app_settings(is_public);

DROP TRIGGER IF EXISTS trg_app_settings_updated_at ON public.app_settings;
CREATE TRIGGER trg_app_settings_updated_at
  BEFORE UPDATE ON public.app_settings
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
