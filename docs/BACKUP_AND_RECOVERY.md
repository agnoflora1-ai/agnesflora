# AgnesFlora Backup & Disaster Recovery

## Strategy
- **Primary database**: Supabase PostgreSQL (`public` schema).
- **Storage**: Supabase Storage (`plant-images`, `plant-drafts`, `qr-assets`, `qr-exports`, `apk-releases`).
- **Backups**: Enable Supabase daily backups / Point-in-Time Recovery (PITR) on the production plan, paired with a scheduled external encrypted `pg_dump` job executed outside the FastAPI API process.

## Scheduled Logical Export Command (External Cron / GitHub Actions)
Store `DATABASE_URL` and encryption key strictly in CI/runner secrets (never in the repo, Vercel, or mobile APK):
```bash
pg_dump "$DATABASE_URL" --format=custom --no-owner --no-acl -f agnesflora_$(date +%Y%m%d).dump
sha256sum agnesflora_*.dump
```
Upload encrypted artifacts to off-Supabase private object storage with >= 30-day retention.

## Targets (Realistic Baseline)
- **RPO**: 24 hours (daily dump) or < 5 minutes if Supabase PITR is enabled on your plan.
- **RTO**: 60 minutes (provision clean DB → apply `pg_restore` → verify row counts → swap env var).

## Recovery Verification Checklist
Restore into an isolated staging database before declaring backups valid and verify:
1. `profiles` & `roles` relationships.
2. `plants`, `permanent_code` (`AGF-XXXX`), and `plant_taxonomy`.
3. `qr_codes` mappings and `qr_scan_events`.
4. `plant_images` paths against Supabase Storage objects.
5. `notifications`, `audit_logs`, `security_events`, and `app_releases`.
