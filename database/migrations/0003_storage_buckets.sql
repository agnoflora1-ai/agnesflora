-- =============================================================================
-- AgnesFlora - Migration 0003: Supabase Storage Buckets & Policies
-- Buckets:
--   1. plant-images  (public read for approved catalog media; managed write)
--   2. plant-drafts  (private per-user submission drafts)
--   3. apk-releases  (private; Super Admin upload, signed URL delivery)
-- =============================================================================

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  (
    'plant-images',
    'plant-images',
    TRUE,
    10485760,
    ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/avif']
  ),
  (
    'plant-drafts',
    'plant-drafts',
    FALSE,
    15728640,
    ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/avif']
  ),
  (
    'apk-releases',
    'apk-releases',
    FALSE,
    262144000,
    ARRAY['application/vnd.android.package-archive', 'application/octet-stream']
  )
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- plant-images: public read, teacher/super_admin write
DROP POLICY IF EXISTS "plant_images_public_read" ON storage.objects;
CREATE POLICY "plant_images_public_read"
  ON storage.objects FOR SELECT
  USING (bucket_id = 'plant-images');

DROP POLICY IF EXISTS "plant_images_staff_write" ON storage.objects;
CREATE POLICY "plant_images_staff_write"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'plant-images'
    AND public.current_user_role() IN ('TEACHER', 'SUPER_ADMIN')
  );

DROP POLICY IF EXISTS "plant_images_staff_delete" ON storage.objects;
CREATE POLICY "plant_images_staff_delete"
  ON storage.objects FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'plant-images'
    AND public.current_user_role() IN ('TEACHER', 'SUPER_ADMIN')
  );

-- plant-drafts: owner folder isolation (<user_id>/...)
DROP POLICY IF EXISTS "plant_drafts_owner_read" ON storage.objects;
CREATE POLICY "plant_drafts_owner_read"
  ON storage.objects FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'plant-drafts'
    AND (
      (storage.foldername(name))[1] = auth.uid()::text
      OR public.current_user_role() IN ('TEACHER', 'SUPER_ADMIN')
    )
  );

DROP POLICY IF EXISTS "plant_drafts_owner_insert" ON storage.objects;
CREATE POLICY "plant_drafts_owner_insert"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'plant-drafts'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS "plant_drafts_owner_delete" ON storage.objects;
CREATE POLICY "plant_drafts_owner_delete"
  ON storage.objects FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'plant-drafts'
    AND (
      (storage.foldername(name))[1] = auth.uid()::text
      OR public.is_super_admin()
    )
  );

-- apk-releases: strictly Super Admin write/manage; downloads happen via backend signed URLs
DROP POLICY IF EXISTS "apk_releases_admin_all" ON storage.objects;
CREATE POLICY "apk_releases_admin_all"
  ON storage.objects FOR ALL
  TO authenticated
  USING (bucket_id = 'apk-releases' AND public.is_super_admin())
  WITH CHECK (bucket_id = 'apk-releases' AND public.is_super_admin());
