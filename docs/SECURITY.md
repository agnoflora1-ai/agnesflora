# AgnesFlora Security Guide

## Authentication & Authorization
- **Authority**: Supabase Auth issues JWTs; FastAPI verifies signatures/expiry server-side and loads authoritative `role_code` and `is_active`/`account_status` from `public.profiles`.
- **Zero Trust on Client Roles**: Role claims sent by frontend/mobile clients or JWT metadata are ignored.
- **Role Boundaries**:
  - Public website: unauthenticated reads of `APPROVED` & `is_published=TRUE` records only.
  - `STUDENT`: own drafts/submissions, own approved plant QRs, own profile preview.
  - `TEACHER`: verification queue, checklist, approve/reject/corrections, direct unverified plants, bulk QR exports.
  - `SUPER_ADMIN`: user/role lifecycle (self-demotion & last-active-admin guards), categories/taxonomy/glossary, APK releases, maintenance mode, security centre.

## Data & Logging Hygiene
- Never log passwords, JWTs, refresh tokens, service-role keys, or raw auth headers.
- `audit_logs` and `security_events` are enforced append-only via PostgreSQL triggers.
- Public visitor AI identification images are processed in memory and **not** retained.
- QR scan analytics hash deduplication keys with a rotating salt; no raw IPs, names, emails, or GPS coordinates are stored.

## Secret Rotation Procedure
1. Generate new keys in Supabase / Upstash / provider consoles.
2. Update Render and Vercel environment variables simultaneously.
3. Restart backend workers and confirm `GET /api/v1/health/ready`.
4. Revoke old keys and record rotation in `security_events` / ops log.
