# AgnesFlora

Digital botanical garden platform for **St. Agnes College (Autonomous), Mangaluru**.

## Applications

- **`apps/web`** — Public Next.js + TypeScript website (unauthenticated plant exploration, categories, plant details, QR destinations).
- **`apps/mobile`** — Private Expo React Native Android APK (`in.edu.stagnes.agnesflora`) for `STUDENT`, `TEACHER`, and `SUPER_ADMIN` roles.
- **`backend`** — FastAPI + Python REST API (`/api/v1`) with OpenAPI docs, JWT verification, RBAC, Supabase integration, and Upstash Redis caching/rate limiting.
- **`database`** — Supabase PostgreSQL migrations, auth hooks, Storage bucket policies, RLS policies, and baseline seeds.
- **`packages/*`** — Shared TypeScript packages (`shared-types`, `constants`, `validation`).
- **`infrastructure`** — Render & Vercel deployment configurations.
- **`docs`** — Architecture, design system, external services setup, signing policy, and pinned versions.

## Quick Start (Windows PowerShell)

```powershell
# 1. Install JS workspace dependencies & build shared packages
pnpm install
pnpm build:packages

# 2. Run FastAPI backend (Terminal 1)
Copy-Item backend\.env.example backend\.env   # fill in Supabase / Upstash keys
backend\.venv\Scripts\uvicorn.exe app.main:app --app-dir backend --reload --host 0.0.0.0 --port 8000

# 3. Run Next.js public website (Terminal 2)
Copy-Item apps\web\.env.example apps\web\.env.local
pnpm dev:web

# 4. Run Expo private Android app (Terminal 3)
Copy-Item apps\mobile\.env.example apps\mobile\.env
pnpm dev:mobile
```

See [docs/EXTERNAL_SERVICES_SETUP.md](docs/EXTERNAL_SERVICES_SETUP.md) for configuring Supabase, Upstash Redis, Render, Vercel, and Expo EAS.
