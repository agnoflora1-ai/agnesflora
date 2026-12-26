# AgnesFlora Database Scripts

Apply these SQL files to your **Supabase PostgreSQL** project in the exact order below (either via the Supabase SQL Editor or Supabase CLI `supabase db push`).

## Execution Order

1. `migrations/0001_initial_schema.sql` — Extensions, enums, triggers, and all 13 tables (`roles`, `profiles`, `plant_taxonomy`, `plant_locations`, `plants`, `plant_images`, `plant_submissions`, `qr_codes`, `qr_scan_events`, `notifications`, `audit_logs`, `app_releases`, `app_settings`).
2. `migrations/0002_auth_hooks_and_helpers.sql` — Security-definer role helper functions, anti-privilege-escalation trigger on `profiles`, and `auth.users` provisioning trigger.
3. `migrations/0003_storage_buckets.sql` — Creates `plant-images` (public read), `plant-drafts` (private per-user), and `apk-releases` (private Super Admin managed) storage buckets and policies.
4. `migrations/0004_public_discovery_fields.sql` — Adds Phase 2 discovery/filter columns (`is_native`, `is_flowering`, `habitat`, `distribution`, `uses_tags`, `is_featured`, `plant_of_the_day_date`) and trigram/GIN indexes on `plants`.
5. `migrations/0005_profile_metadata.sql` — Adds Phase 3 optional profile fields (`academic_year`, `designation`, `theme_preference`, `notification_preferences`) on `profiles`.
6. `migrations/0006_student_submissions_and_history.sql` — Extends `plant_submissions` for Phase 4 search/readable IDs/rejection feedback and creates `submission_images` (private `plant-drafts` metadata, max 10 MB, JPEG/PNG/WebP) and immutable `plant_submission_history` with strict owner-only RLS.
7. `migrations/0007_teacher_verification_tables.sql` — Adds Phase 5 optimistic lock counter on `plant_submissions`, `plant_verification_checklist`, `plant_correction_requests`, and immutable `plant_versions` with RLS.
8. `migrations/0008_super_admin_tables.sql` — Adds Phase 6 account statuses, `plant_categories`, `taxonomy` synonym/active fields, and `website_configuration` with RLS.
9. `migrations/0009_qr_system_and_analytics.sql` — Adds Phase 7 atomic `AGF-XXXX` permanent plant code sequence & immutable trigger, extends `qr_codes` and `qr_scan_events`, creates `qr_exports`, and adds `qr-assets` & `qr-exports` storage buckets.
10. `migrations/0010_glossary_and_discovery_config.sql` — Creates `botanical_glossary` (16 reference terms + RLS) and extends `website_configuration` with `profile_section_visibility` and `featured_collection_slugs`.
11. `migrations/0011_botanical_ai_intelligence.sql` — Creates Phase 9 botanical AI request/result/feedback, search insight, model registry, and data-quality issue tables with strict RLS (no public visitor image binaries stored).
12. `migrations/0012_phase10_operations_and_releases.sql` — Extends `app_releases` with rollout/validation/withdrawal fields and creates `notification_deliveries`, `system_health_checks`, `system_alerts`, immutable `security_events`, `backup_history`, `scheduled_job_runs`, and `maintenance_settings`.
13. `policies/0001_rls_policies.sql` — Enables Row Level Security on every table and installs strict role-scoped access policies.
11. `seeds/0001_roles_and_settings.sql` — Idempotent seed of canonical roles (`STUDENT`, `TEACHER`, `SUPER_ADMIN`) and baseline `app_settings`.

> **Note on ordering:** `0002_auth_hooks_and_helpers.sql` creates `handle_new_auth_user()`, which looks up the `STUDENT` row in `public.roles` when a new `auth.users` record is created. Ensure `seeds/0001_roles_and_settings.sql` is applied before inviting or creating users.

> **No fake data:** This repository intentionally does NOT seed placeholder plants, fake student records, or mock scan statistics. Real botanical records and campus zones will be populated through authorized workflows in subsequent phases.

## Promoting the First Super Admin

All new users created in Supabase Auth receive the `STUDENT` role automatically regardless of signup metadata. To promote your first institutional Super Admin, run once in the Supabase SQL Editor:

```sql
UPDATE public.profiles
SET role_id = (SELECT id FROM public.roles WHERE code = 'SUPER_ADMIN'),
    role_code = 'SUPER_ADMIN'
WHERE email = 'admin@stagnescollege.edu.in';
```
