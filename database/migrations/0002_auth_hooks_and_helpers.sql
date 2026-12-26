-- =============================================================================
-- AgnesFlora - Migration 0002: Auth Helper Functions & Anti-Escalation Triggers
-- =============================================================================

CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS public.app_role
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT p.role_code
  FROM public.profiles p
  WHERE p.id = auth.uid() AND p.is_active = TRUE
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.current_user_department()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT p.department_code
  FROM public.profiles p
  WHERE p.id = auth.uid() AND p.is_active = TRUE
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.is_super_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(public.current_user_role() = 'SUPER_ADMIN', FALSE);
$$;

CREATE OR REPLACE FUNCTION public.is_teacher()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(public.current_user_role() = 'TEACHER', FALSE);
$$;

-- Enforce that non-super-admins cannot modify privileged profile attributes
-- even if they pass the row-level UPDATE check on their own profile row.
CREATE OR REPLACE FUNCTION public.enforce_profile_field_protection()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF current_setting('role', TRUE) = 'service_role' OR public.is_super_admin() THEN
    RETURN NEW;
  END IF;

  IF NEW.role_id IS DISTINCT FROM OLD.role_id
     OR NEW.role_code IS DISTINCT FROM OLD.role_code
     OR NEW.department_code IS DISTINCT FROM OLD.department_code
     OR NEW.register_number IS DISTINCT FROM OLD.register_number
     OR NEW.is_active IS DISTINCT FROM OLD.is_active
     OR NEW.email IS DISTINCT FROM OLD.email THEN
    RAISE EXCEPTION 'Insufficient privileges to modify protected profile fields';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_protect_fields ON public.profiles;
CREATE TRIGGER trg_profiles_protect_fields
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.enforce_profile_field_protection();

-- Automatically provision a lowest-privilege STUDENT profile for new auth.users.
-- Role promotion to TEACHER or SUPER_ADMIN must ONLY be performed by a Super Admin
-- or trusted backend service role script. User metadata role fields are IGNORED.
CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_student_role_id UUID;
  v_full_name TEXT;
BEGIN
  SELECT id INTO v_student_role_id
  FROM public.roles
  WHERE code = 'STUDENT'
  LIMIT 1;

  IF v_student_role_id IS NULL THEN
    RAISE EXCEPTION 'Canonical STUDENT role is missing from public.roles; run seeds first.';
  END IF;

  v_full_name := COALESCE(
    NULLIF(TRIM(NEW.raw_user_meta_data ->> 'full_name'), ''),
    split_part(COALESCE(NEW.email, 'user'), '@', 1)
  );

  INSERT INTO public.profiles (id, email, full_name, role_id, role_code)
  VALUES (NEW.id, NEW.email, LEFT(v_full_name, 160), v_student_role_id, 'STUDENT')
  ON CONFLICT (id) DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_auth_user();
