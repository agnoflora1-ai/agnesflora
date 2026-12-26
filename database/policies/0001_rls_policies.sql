-- =============================================================================
-- AgnesFlora - Row Level Security (RLS) Policies
-- Principle of Least Privilege. Run immediately after database migrations.
-- =============================================================================

ALTER TABLE public.roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.plant_taxonomy ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.plant_locations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.plants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.plant_images ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.plant_submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.qr_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.qr_scan_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_releases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_settings ENABLE ROW LEVEL SECURITY;

-- -----------------------------------------------------------------------------
-- roles
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "roles_authenticated_read" ON public.roles;
CREATE POLICY "roles_authenticated_read"
  ON public.roles FOR SELECT
  TO authenticated
  USING (TRUE);

DROP POLICY IF EXISTS "roles_super_admin_manage" ON public.roles;
CREATE POLICY "roles_super_admin_manage"
  ON public.roles FOR ALL
  TO authenticated
  USING (public.is_super_admin())
  WITH CHECK (public.is_super_admin());

-- -----------------------------------------------------------------------------
-- profiles
-- Students can ONLY read/update their own profile (protected fields enforced by trigger).
-- Teachers can read profiles inside their own department.
-- Super Admins manage all profiles.
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "profiles_select_own" ON public.profiles;
CREATE POLICY "profiles_select_own"
  ON public.profiles FOR SELECT
  TO authenticated
  USING (
    id = auth.uid()
    OR public.is_super_admin()
    OR (
      public.is_teacher()
      AND department_code IS NOT NULL
      AND department_code = public.current_user_department()
    )
  );

DROP POLICY IF EXISTS "profiles_update_own" ON public.profiles;
CREATE POLICY "profiles_update_own"
  ON public.profiles FOR UPDATE
  TO authenticated
  USING (id = auth.uid() OR public.is_super_admin())
  WITH CHECK (id = auth.uid() OR public.is_super_admin());

DROP POLICY IF EXISTS "profiles_super_admin_insert" ON public.profiles;
CREATE POLICY "profiles_super_admin_insert"
  ON public.profiles FOR INSERT
  TO authenticated
  WITH CHECK (public.is_super_admin());

DROP POLICY IF EXISTS "profiles_super_admin_delete" ON public.profiles;
CREATE POLICY "profiles_super_admin_delete"
  ON public.profiles FOR DELETE
  TO authenticated
  USING (public.is_super_admin());

-- -----------------------------------------------------------------------------
-- plant_taxonomy
-- Reference botanical taxonomy readable publicly; managed by teachers/super admins.
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "taxonomy_public_read" ON public.plant_taxonomy;
CREATE POLICY "taxonomy_public_read"
  ON public.plant_taxonomy FOR SELECT
  TO anon, authenticated
  USING (TRUE);

DROP POLICY IF EXISTS "taxonomy_staff_manage" ON public.plant_taxonomy;
CREATE POLICY "taxonomy_staff_manage"
  ON public.plant_taxonomy FOR ALL
  TO authenticated
  USING (public.current_user_role() IN ('TEACHER', 'SUPER_ADMIN'))
  WITH CHECK (public.current_user_role() IN ('TEACHER', 'SUPER_ADMIN'));

-- -----------------------------------------------------------------------------
-- plant_locations
-- Public zones readable publicly; non-public zones only by authenticated staff.
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "locations_public_read" ON public.plant_locations;
CREATE POLICY "locations_public_read"
  ON public.plant_locations FOR SELECT
  TO anon, authenticated
  USING (
    is_public = TRUE
    OR public.current_user_role() IN ('TEACHER', 'SUPER_ADMIN')
  );

DROP POLICY IF EXISTS "locations_staff_manage" ON public.plant_locations;
CREATE POLICY "locations_staff_manage"
  ON public.plant_locations FOR ALL
  TO authenticated
  USING (public.current_user_role() IN ('TEACHER', 'SUPER_ADMIN'))
  WITH CHECK (public.current_user_role() IN ('TEACHER', 'SUPER_ADMIN'));

-- -----------------------------------------------------------------------------
-- plants
-- Public website ONLY sees APPROVED, published, non-deleted records.
-- Teachers see records in their department. Super Admins see & manage everything.
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "plants_public_read_approved" ON public.plants;
CREATE POLICY "plants_public_read_approved"
  ON public.plants FOR SELECT
  TO anon, authenticated
  USING (
    approval_status = 'APPROVED'
    AND is_published = TRUE
    AND deleted_at IS NULL
  );

DROP POLICY IF EXISTS "plants_teacher_read_department" ON public.plants;
CREATE POLICY "plants_teacher_read_department"
  ON public.plants FOR SELECT
  TO authenticated
  USING (
    deleted_at IS NULL
    AND public.is_teacher()
    AND department_code IS NOT NULL
    AND department_code = public.current_user_department()
  );

DROP POLICY IF EXISTS "plants_super_admin_all" ON public.plants;
CREATE POLICY "plants_super_admin_all"
  ON public.plants FOR ALL
  TO authenticated
  USING (public.is_super_admin())
  WITH CHECK (public.is_super_admin());

DROP POLICY IF EXISTS "plants_teacher_update_department" ON public.plants;
CREATE POLICY "plants_teacher_update_department"
  ON public.plants FOR UPDATE
  TO authenticated
  USING (
    public.is_teacher()
    AND department_code IS NOT NULL
    AND department_code = public.current_user_department()
    AND deleted_at IS NULL
  )
  WITH CHECK (
    public.is_teacher()
    AND department_code IS NOT NULL
    AND department_code = public.current_user_department()
  );

-- -----------------------------------------------------------------------------
-- plant_images
-- Readable publicly only if attached to an approved, published plant.
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "plant_images_public_read_approved" ON public.plant_images;
CREATE POLICY "plant_images_public_read_approved"
  ON public.plant_images FOR SELECT
  TO anon, authenticated
  USING (
    storage_bucket = 'plant-images'
    AND EXISTS (
      SELECT 1 FROM public.plants p
      WHERE p.id = plant_images.plant_id
        AND p.approval_status = 'APPROVED'
        AND p.is_published = TRUE
        AND p.deleted_at IS NULL
    )
  );

DROP POLICY IF EXISTS "plant_images_staff_read" ON public.plant_images;
CREATE POLICY "plant_images_staff_read"
  ON public.plant_images FOR SELECT
  TO authenticated
  USING (
    public.is_super_admin()
    OR (
      public.is_teacher()
      AND EXISTS (
        SELECT 1 FROM public.plants p
        WHERE p.id = plant_images.plant_id
          AND p.department_code = public.current_user_department()
      )
    )
  );

DROP POLICY IF EXISTS "plant_images_staff_manage" ON public.plant_images;
CREATE POLICY "plant_images_staff_manage"
  ON public.plant_images FOR ALL
  TO authenticated
  USING (
    public.is_super_admin()
    OR (
      public.is_teacher()
      AND EXISTS (
        SELECT 1 FROM public.plants p
        WHERE p.id = plant_images.plant_id
          AND p.department_code = public.current_user_department()
      )
    )
  )
  WITH CHECK (
    public.is_super_admin()
    OR (
      public.is_teacher()
      AND EXISTS (
        SELECT 1 FROM public.plants p
        WHERE p.id = plant_images.plant_id
          AND p.department_code = public.current_user_department()
      )
    )
  );

-- -----------------------------------------------------------------------------
-- plant_submissions
-- Strictly isolated: students can NEVER see another student's submissions.
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "submissions_student_select_own" ON public.plant_submissions;
CREATE POLICY "submissions_student_select_own"
  ON public.plant_submissions FOR SELECT
  TO authenticated
  USING (
    submitted_by = auth.uid()
    OR public.is_super_admin()
    OR (
      public.is_teacher()
      AND (
        assigned_reviewer_id = auth.uid()
        OR (
          department_code IS NOT NULL
          AND department_code = public.current_user_department()
        )
      )
    )
  );

DROP POLICY IF EXISTS "submissions_student_insert_own" ON public.plant_submissions;
CREATE POLICY "submissions_student_insert_own"
  ON public.plant_submissions FOR INSERT
  TO authenticated
  WITH CHECK (
    submitted_by = auth.uid()
    AND status IN ('DRAFT', 'PENDING_REVIEW')
  );

DROP POLICY IF EXISTS "submissions_student_update_own_draft" ON public.plant_submissions;
CREATE POLICY "submissions_student_update_own_draft"
  ON public.plant_submissions FOR UPDATE
  TO authenticated
  USING (
    (submitted_by = auth.uid() AND status IN ('DRAFT', 'REVISION_REQUESTED'))
    OR public.is_super_admin()
    OR (
      public.is_teacher()
      AND department_code IS NOT NULL
      AND department_code = public.current_user_department()
    )
  )
  WITH CHECK (
    (submitted_by = auth.uid() AND status IN ('DRAFT', 'PENDING_REVIEW'))
    OR public.is_super_admin()
    OR (
      public.is_teacher()
      AND department_code IS NOT NULL
      AND department_code = public.current_user_department()
    )
  );

DROP POLICY IF EXISTS "submissions_delete_own_draft_or_admin" ON public.plant_submissions;
CREATE POLICY "submissions_delete_own_draft_or_admin"
  ON public.plant_submissions FOR DELETE
  TO authenticated
  USING (
    (submitted_by = auth.uid() AND status = 'DRAFT')
    OR public.is_super_admin()
  );

-- -----------------------------------------------------------------------------
-- qr_codes
-- Public read for active QR codes linked to approved, published plants.
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "qr_codes_public_read_active" ON public.qr_codes;
CREATE POLICY "qr_codes_public_read_active"
  ON public.qr_codes FOR SELECT
  TO anon, authenticated
  USING (
    is_active = TRUE
    AND (expires_at IS NULL OR expires_at > NOW())
    AND EXISTS (
      SELECT 1 FROM public.plants p
      WHERE p.id = qr_codes.plant_id
        AND p.approval_status = 'APPROVED'
        AND p.is_published = TRUE
        AND p.deleted_at IS NULL
    )
  );

DROP POLICY IF EXISTS "qr_codes_staff_manage" ON public.qr_codes;
CREATE POLICY "qr_codes_staff_manage"
  ON public.qr_codes FOR ALL
  TO authenticated
  USING (
    public.is_super_admin()
    OR (
      public.is_teacher()
      AND EXISTS (
        SELECT 1 FROM public.plants p
        WHERE p.id = qr_codes.plant_id
          AND p.department_code = public.current_user_department()
      )
    )
  )
  WITH CHECK (
    public.is_super_admin()
    OR (
      public.is_teacher()
      AND EXISTS (
        SELECT 1 FROM public.plants p
        WHERE p.id = qr_codes.plant_id
          AND p.department_code = public.current_user_department()
      )
    )
  );

-- -----------------------------------------------------------------------------
-- qr_scan_events
-- Inserts happen strictly through the FastAPI backend (service_role) to allow
-- rate limiting and validation. Teachers view their department; Super Admins view all.
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "qr_scans_staff_read" ON public.qr_scan_events;
CREATE POLICY "qr_scans_staff_read"
  ON public.qr_scan_events FOR SELECT
  TO authenticated
  USING (
    public.is_super_admin()
    OR (
      public.is_teacher()
      AND EXISTS (
        SELECT 1 FROM public.plants p
        WHERE p.id = qr_scan_events.plant_id
          AND p.department_code = public.current_user_department()
      )
    )
  );

-- -----------------------------------------------------------------------------
-- notifications
-- Users read & mark read ONLY their own notifications.
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "notifications_owner_read" ON public.notifications;
CREATE POLICY "notifications_owner_read"
  ON public.notifications FOR SELECT
  TO authenticated
  USING (recipient_id = auth.uid() OR public.is_super_admin());

DROP POLICY IF EXISTS "notifications_owner_update" ON public.notifications;
CREATE POLICY "notifications_owner_update"
  ON public.notifications FOR UPDATE
  TO authenticated
  USING (recipient_id = auth.uid() OR public.is_super_admin())
  WITH CHECK (recipient_id = auth.uid() OR public.is_super_admin());

DROP POLICY IF EXISTS "notifications_admin_insert" ON public.notifications;
CREATE POLICY "notifications_admin_insert"
  ON public.notifications FOR INSERT
  TO authenticated
  WITH CHECK (public.is_super_admin());

-- -----------------------------------------------------------------------------
-- audit_logs
-- Read-only for Super Admins. Writes performed exclusively by backend service_role.
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "audit_logs_super_admin_read" ON public.audit_logs;
CREATE POLICY "audit_logs_super_admin_read"
  ON public.audit_logs FOR SELECT
  TO authenticated
  USING (public.is_super_admin());

-- -----------------------------------------------------------------------------
-- app_releases
-- Authenticated app users may view PUBLISHED releases for update checks.
-- Super Admins manage all releases across channels/statuses.
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "app_releases_authenticated_read_published" ON public.app_releases;
CREATE POLICY "app_releases_authenticated_read_published"
  ON public.app_releases FOR SELECT
  TO authenticated
  USING (status = 'PUBLISHED' OR public.is_super_admin());

DROP POLICY IF EXISTS "app_releases_super_admin_manage" ON public.app_releases;
CREATE POLICY "app_releases_super_admin_manage"
  ON public.app_releases FOR ALL
  TO authenticated
  USING (public.is_super_admin())
  WITH CHECK (public.is_super_admin());

-- -----------------------------------------------------------------------------
-- app_settings
-- Public keys readable broadly; all keys managed solely by Super Admins.
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "app_settings_public_read" ON public.app_settings;
CREATE POLICY "app_settings_public_read"
  ON public.app_settings FOR SELECT
  TO anon, authenticated
  USING (is_public = TRUE OR public.is_super_admin());

DROP POLICY IF EXISTS "app_settings_super_admin_manage" ON public.app_settings;
CREATE POLICY "app_settings_super_admin_manage"
  ON public.app_settings FOR ALL
  TO authenticated
  USING (public.is_super_admin())
  WITH CHECK (public.is_super_admin());
