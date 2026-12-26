-- =============================================================================
-- AgnesFlora - Migration 0010: Botanical Glossary & Public Discovery Config
-- Target: Supabase PostgreSQL 15+
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Botanical Glossary (editable by Super Admin, public read for active terms)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.botanical_glossary (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  term TEXT NOT NULL UNIQUE CHECK (char_length(term) BETWEEN 2 AND 100),
  definition TEXT NOT NULL CHECK (char_length(definition) BETWEEN 10 AND 2000),
  category TEXT NOT NULL DEFAULT 'General' CHECK (char_length(category) BETWEEN 2 AND 60),
  related_terms TEXT[] NOT NULL DEFAULT '{}',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_glossary_term_lower ON public.botanical_glossary(lower(term));
CREATE INDEX IF NOT EXISTS idx_glossary_active ON public.botanical_glossary(is_active);

DROP TRIGGER IF EXISTS trg_glossary_updated_at ON public.botanical_glossary;
CREATE TRIGGER trg_glossary_updated_at
  BEFORE UPDATE ON public.botanical_glossary
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.botanical_glossary ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "glossary_public_read" ON public.botanical_glossary;
CREATE POLICY "glossary_public_read"
  ON public.botanical_glossary FOR SELECT
  USING (is_active = TRUE);

DROP POLICY IF EXISTS "glossary_admin_all" ON public.botanical_glossary;
CREATE POLICY "glossary_admin_all"
  ON public.botanical_glossary FOR ALL
  TO authenticated
  USING (public.is_super_admin())
  WITH CHECK (public.is_super_admin());

-- Idempotent reference botanical definitions (educational textbook terminology; no fake plants)
INSERT INTO public.botanical_glossary (slug, term, definition, category, related_terms)
VALUES
  ('alternate', 'Alternate', 'A leaf arrangement in which a single leaf attaches at each node along the stem, alternating sides as the stem ascends.', 'Leaf Arrangement', ARRAY['opposite']),
  ('opposite', 'Opposite', 'A leaf arrangement in which two leaves attach directly across from each other at the same node on a stem.', 'Leaf Arrangement', ARRAY['alternate']),
  ('pinnate', 'Pinnate', 'A compound leaf structure where leaflets are arranged in pairs along both sides of a central stalk (rachis), resembling a feather.', 'Leaf Morphology', ARRAY['palmate']),
  ('palmate', 'Palmate', 'A compound leaf or venation pattern where leaflets or primary veins radiate outward from a single central point, like fingers on a hand.', 'Leaf Morphology', ARRAY['pinnate']),
  ('inflorescence', 'Inflorescence', 'A cluster or group of flowers arranged on a single main stem or branched axis, distinct from a solitary flower.', 'Floral Biology', ARRAY['evergreen', 'deciduous']),
  ('evergreen', 'Evergreen', 'A plant that retains functional green foliage throughout the year, shedding older leaves gradually rather than all in one season.', 'Growth Habit', ARRAY['deciduous']),
  ('deciduous', 'Deciduous', 'A perennial plant that sheds all of its leaves seasonally, typically during dry or cold periods, before regrowing foliage in a new cycle.', 'Growth Habit', ARRAY['evergreen']),
  ('native', 'Native', 'A plant species occurring naturally in a particular region or ecosystem without direct human introduction.', 'Ecology', ARRAY['exotic']),
  ('exotic', 'Exotic', 'A plant species introduced to a region outside its natural geographic range through cultivation, trade, or accidental dispersal.', 'Ecology', ARRAY['native']),
  ('herb', 'Herb', 'A vascular plant with soft, non-woody green stems above ground that often completes its seasonal growth without forming persistent timber.', 'Plant Form', ARRAY['shrub', 'tree']),
  ('shrub', 'Shrub', 'A perennial woody plant that is typically shorter than a tree and produces multiple stems branching near or from the base.', 'Plant Form', ARRAY['tree', 'herb']),
  ('tree', 'Tree', 'A tall perennial woody plant usually supported by a single main trunk that branches above ground to form an elevated canopy.', 'Plant Form', ARRAY['shrub', 'evergreen']),
  ('climber', 'Climber', 'A weak-stemmed plant that grows upward by attaching to supports such as trees, walls, or trellises using tendrils, roots, or twining stems.', 'Plant Form', ARRAY['herb', 'shrub']),
  ('perennial', 'Perennial', 'A plant that lives for more than two growing seasons, often regrowing or flowering repeatedly year after year.', 'Life Cycle', ARRAY['evergreen', 'deciduous']),
  ('succulent', 'Succulent', 'A plant adapted to dry environments with thickened, fleshy leaves, stems, or roots capable of storing water.', 'Adaptation', ARRAY['herb', 'native']),
  ('monocot', 'Monocot', 'A flowering plant group whose seeds typically contain one embryonic leaf (cotyledon), often showing parallel leaf veins and floral parts in threes.', 'Taxonomy', ARRAY['inflorescence'])
ON CONFLICT (slug) DO NOTHING;

-- -----------------------------------------------------------------------------
-- 2. Extend website_configuration with profile section visibility & collections
-- -----------------------------------------------------------------------------
ALTER TABLE public.website_configuration
  ADD COLUMN IF NOT EXISTS profile_section_visibility JSONB NOT NULL DEFAULT '{
    "taxonomy": true,
    "morphological_notes": true,
    "habitat_cultivation": true,
    "ecological_notes": true,
    "uses": true,
    "campus_location": true,
    "related_plants": true
  }'::jsonb,
  ADD COLUMN IF NOT EXISTS featured_collection_slugs TEXT[] NOT NULL DEFAULT ARRAY[
    'native-plants',
    'flowering-plants',
    'trees',
    'medicinal-plants',
    'ornamental-plants',
    'recently-added'
  ];
