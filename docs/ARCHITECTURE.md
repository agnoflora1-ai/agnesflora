# AgnesFlora — Architecture Overview

## System Boundaries

AgnesFlora consists of **exactly two** user-facing applications sharing one backend and authoritative database:

1. **Application A — Public Website (`apps/web`)**: Next.js 15 + TypeScript. Unauthenticated public botanical exploration, search, categories, plant detail pages, and QR destinations (`/qr/[code]`). No public dashboard, registration, or plant submission.
2. **Application B — Private Android App (`apps/mobile`)**: React Native + Expo SDK 53 + TypeScript. Single installable Android APK (`in.edu.stagnes.agnesflora`) serving `STUDENT`, `TEACHER`, and `SUPER_ADMIN` with role-aware navigation.
3. **Backend API (`backend`)**: FastAPI + Python 3.13 exposing versioned REST endpoints under `/api/v1` with OpenAPI docs at `/api/v1/docs`.
4. **Authoritative Database & Auth (`database/`, Supabase)**: PostgreSQL 15+ with strict Row Level Security (RLS), Supabase Auth, and Supabase Storage buckets (`plant-images`, `plant-drafts`, `apk-releases`).
5. **Caching & Rate Limiting (Upstash Redis)**: REST-based cache with configurable TTLs, SCAN-based namespace invalidation, and per-IP fixed-window rate limiting.

## Shared Monorepo Packages

- `@agnesflora/shared-types` — API envelopes, domain entities, offline sync queue types.
- `@agnesflora/constants` — Roles, categories, endpoints, storage buckets, cache TTLs, design tokens.
- `@agnesflora/validation` — Shared Zod schemas for search filters, QR codes, login, profile updates, and APK release metadata.

## Security Model

- Frontend-supplied roles are **never** trusted.
- FastAPI verifies Supabase JWT signatures (HS256 via secret or RS256/ES256 via JWKS) and loads authoritative roles from `public.profiles`.
- PostgreSQL RLS policies isolate student submissions, scope teachers by `department_code`, restrict public reads to `APPROVED` + `is_published = true` plants, and enforce `BEFORE UPDATE` anti-escalation triggers on `profiles`.
- `audit_logs` is append-only (UPDATE/DELETE rejected by database trigger).
- Image binaries and APKs are never stored inside PostgreSQL.
