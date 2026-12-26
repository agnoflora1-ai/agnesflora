-- =============================================================================
-- AgnesFlora - Migration 0008: Phase 6 Super Admin Control Centre
-- Extends existing profiles & plant_taxonomy; adds plant_categories and
-- website_configuration without duplicating existing tables.
-- =============================================================================

DO $$ BEGIN
  CREATE TYPE public.account_status AS ENUM ('ACTIVE', 'INACTIVE', 'SUSPENDED');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS account_status public.account_status NOT NULL DEFAULT 'ACTIVE',
  ADD COLUMN IF NOT EXISTS status_reason TEXT,
  ADD COLUMN IF NOT EXISTS created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_profiles_account_status ON public.profiles(account_status);

-- Extend existing plant_taxonomy with synonyms and active flag (no duplicate table)
ALTER TABLE public.plant_taxonomy
  ADD COLUMN IF NOT EXISTS synonyms TEXT[] NOT NULL DEFAULT '{}'::text[],
  ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE;

-- -----------------------------------------------------------------------------
-- plant_categories: dynamic category management by Super Admin
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.plant_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE CHECK (code ~ '^[A-Z0-9_]{2,40}$'),
  slug TEXT NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9-]+$'),
  display_name TEXT NOT NULL CHECK (char_length(display_name) BETWEEN 2 AND 80),
  description TEXT,
  icon_name TEXT DEFAULT 'leaf-outline',
  image_url TEXT,
  display_order INTEGER NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_plant_categories_updated_at ON public.plant_categories;
CREATE TRIGGER trg_plant_categories_updated_at
  BEFORE UPDATE ON public.plant_categories
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Idempotently populate the 14 canonical botanical categories
INSERT INTO public.plant_categories (code, slug, display_name, display_order)
VALUES
  ('TREE', 'trees', 'Trees', 1),
  ('SHRUB', 'shrubs', 'Shrubs', 2),
  ('HERB', 'herbs', 'Herbs', 3),
  ('CLIMBER', 'climbers', 'Climbers', 4),
  ('CREEPER', 'creepers', 'Creepers', 5),
  ('FERN', 'ferns', 'Ferns', 6),
  ('PALM', 'palms', 'Palms', 7),
  ('AQUATIC', 'aquatic', 'Aquatic', 8),
  ('SUCCULENT', 'succulents', 'Succulents', 9),
  ('ORCHID', 'orchids', 'Orchids', 10),
  ('GRASS', 'grasses', 'Grasses', 11),
  ('MEDICINAL', 'medicinal', 'Medicinal', 12),
  ('ORNAMENTAL', 'ornamental', 'Ornamental', 13),
  ('OTHER', 'other', 'Other Flora', 14)
ON CONFLICT (code) DO NOTHING;

-- -----------------------------------------------------------------------------
-- website_configuration: non-secret public website configuration managed by Admin
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.website_configuration (
  id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  public_title TEXT NOT NULL DEFAULT 'AgnesFlora — St. Agnes College (Autonomous)',
  homepage_announcement TEXT,
  about_content TEXT,
  contact_email TEXT,
  public_search_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  maintenance_mode BOOLEAN NOT NULL DEFAULT FALSE,
  maintenance_message TEXT,
  featured_plant_ids UUID[] NOT NULL DEFAULT '{}'::uuid[],
  updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.website_configuration (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

DROP TRIGGER IF EXISTS trg_website_config_updated_at ON public.website_configuration;
CREATE TRIGGER trg_website_config_updated_at
  BEFORE UPDATE ON public.website_configuration
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- -----------------------------------------------------------------------------
-- Row Level Security
-- -----------------------------------------------------------------------------
ALTER TABLE public.plant_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.website_configuration ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "categories_public_read" ON public.plant_categories;
CREATE POLICY "categories_public_read"
  ON public.plant_categories FOR SELECT
  TO anon, authenticated
  USING (is_active = TRUE OR public.is_super_admin());

DROP POLICY IF EXISTS "categories_super_admin_manage" ON public.plant_categories;
CREATE POLICY "categories_super_admin_manage"
  ON public.plant_categories FOR ALL
  TO authenticated
  USING (public.is_super_admin())
  WITH CHECK (public.is_super_admin());

DROP POLICY IF EXISTS "website_config_public_read" ON public.website_configuration;
CREATE POLICY "website_config_public_read"
  ON public.website_configuration FOR SELECT
  TO anon, authenticated
  USING (TRUE);

DROP POLICY IF EXISTS "website_config_super_admin_manage" ON public.website_configuration;
CREATE POLICY "website_config_super_admin_manage"
  ON public.website_configuration FOR ALL
  TO authenticated
  USING (public.is_super_admin())
  WITH CHECK (public.is_super_admin());
