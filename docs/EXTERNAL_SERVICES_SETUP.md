# AgnesFlora — External Services Configuration Guide

Complete these steps to connect live cloud services for development and production.

## 1. Supabase (PostgreSQL, Auth, Storage)

1. Create two projects: `agnesflora-dev` and `agnesflora-prod` (region: Mumbai `ap-south-1` recommended for Mangaluru latency).
2. In **SQL Editor**, run the repository SQL files in order:
   - `database/migrations/0001_initial_schema.sql`
   - `database/migrations/0002_auth_hooks_and_helpers.sql`
   - `database/migrations/0003_storage_buckets.sql`
   - `database/policies/0001_rls_policies.sql`
   - `database/seeds/0001_roles_and_settings.sql`
3. Under **Authentication → Providers → Email**, disable public sign-ups (`Allow new users to sign up` = OFF) because accounts are institutionally provisioned.
4. Collect from **Project Settings → API**:
   - `SUPABASE_URL`
   - `SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY` (backend only — **NEVER** put in web/mobile!)
   - `SUPABASE_JWT_SECRET` (if using HS256 legacy JWT signing)

## 2. Upstash Redis

1. Create two databases (`agnesflora-redis-dev`, `agnesflora-redis-prod`) in `ap-south-1` (Mumbai) or nearest region.
2. Copy **REST URL** (`UPSTASH_REDIS_REST_URL`) and **REST Token** (`UPSTASH_REDIS_REST_TOKEN`) into `backend/.env` and Render environment variables.
3. Verify connectivity via `GET /api/v1/health/ready` → `dependencies.upstash_redis.status: "connected"`.

## 3. Render (FastAPI Backend)

1. Connect this Git repository to Render.
2. Use `infrastructure/render.yaml` Blueprint (or create a Docker Web Service pointing `rootDir: backend`).
3. Supply all `sync: false` environment variables in Render Dashboard (`ALLOWED_ORIGINS` must explicitly list your Vercel domain and local dev origins).
4. Health check path: `/api/v1/health`.

## 4. Vercel (Next.js Public Website)

1. Import this Git repository in Vercel with **Root Directory** = `apps/web`.
2. Build Command: `cd ../.. && pnpm build:packages && pnpm --filter @agnesflora/web build`.
3. Set environment variables:
   - `NEXT_PUBLIC_API_BASE_URL` → Render backend URL
   - `NEXT_PUBLIC_SITE_URL` → Deployed website URL
   - `NEXT_PUBLIC_SUPABASE_URL` → Your Supabase project URL

## 5. Expo EAS (Private Android APK)

1. Log in and initialize inside `apps/mobile`:
   ```powershell
   npx eas-cli login
   npx eas-cli init
   ```
2. Set `EAS_PROJECT_ID` and production secrets via EAS environment variables.
3. Build installable APK:
   ```powershell
   npx eas-cli build --platform android --profile preview
   npx eas-cli build --platform android --profile production
   ```
