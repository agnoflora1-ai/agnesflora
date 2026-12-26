# AgnesFlora Monitoring, Deployment & Production Runbook

## Health Endpoints
- `GET /api/v1/health` & `GET /api/v1/health/live` — lightweight liveness probe (zero credentials leaked).
- `GET /api/v1/health/ready` — controlled dependency probe (Supabase PostgreSQL + Upstash Redis).
- `GET /api/v1/public/system-status` — public maintenance flag & API version.
- `GET /api/v1/admin/system-health` & `/history` — Super Admin monitoring panel.

## Deployment Targets
- **Website (Vercel)**: root `apps/web`, set `NEXT_PUBLIC_API_BASE_URL` and `NEXT_PUBLIC_SITE_URL`.
- **Backend (Render)**: root `backend`, build `pip install -r requirements.txt`, start `uvicorn app.main:app --host 0.0.0.0 --port $PORT`.
- **Database (Supabase)**: run `database/migrations/0001` through `0012`, then `database/policies/0001_rls_policies.sql`, then `database/seeds/0001_roles_and_settings.sql`.
- **Cache (Upstash Redis)**: set `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`. Outages degrade gracefully to PostgreSQL.

## Incident Playbook
1. **Elevated 5xx or DB outage**: Enable maintenance mode (`PATCH /api/v1/admin/maintenance`), inspect Render logs by `request_id`, check Supabase status dashboard.
2. **Redis outage**: Confirm catalog still serves from PostgreSQL fallback; inspect Upstash quota/eviction metrics.
3. **Faulty APK release**: Withdraw release immediately (`POST /api/v1/admin/app-releases/{id}/withdraw`) and publish a higher-`versionCode` fix.
4. **Suspected unauthorized access**: Suspend affected account (`POST /api/v1/admin/users/{id}/suspend`), inspect `security_events` & `audit_logs`, rotate credentials if needed.
