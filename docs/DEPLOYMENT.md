# AgnesFlora Operational Quick Reference

- **Architecture**: Monorepo (`apps/web`, `apps/mobile`, `backend`, `packages/*`, `database/*`). See `ARCHITECTURE.md`.
- **Database**: 12 ordered migrations (`0001`–`0012`) + RLS + idempotent role/settings seed. See `../database/README.md`.
- **API**: FastAPI OpenAPI schema live at `/docs` and `/openapi.json` (versioned under `/api/v1`).
- **Environment**: Copy `.env.example` into `backend/.env`, `apps/web/.env.local`, and `apps/mobile/.env`. Never commit real credentials.
- **Version Compatibility**:
  - Public Website: Next.js 15.3.2
  - Private Android APK: `v1.0.0` (`versionCode: 7`, permanent ID `in.edu.stagnes.agnesflora`)
  - Backend API: `/api/v1` (backward compatible with all Phases 1–10 mobile & web clients)
