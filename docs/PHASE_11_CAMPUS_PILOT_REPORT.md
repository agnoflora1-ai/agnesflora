# AgnesFlora — Phase 11 Campus Pilot Report & Known Limitations

## Pilot Execution Status
**Status:** `PENDING EXTERNAL EXECUTION` — No live college pilot data has been fabricated.

To run the controlled pilot at St. Agnes College (Autonomous), Mangaluru:
1. Obtain college approval for participating students, faculty reviewers, and physical plaque placement.
2. Deploy Supabase (`0001`–`0012` + policies + seeds), Render FastAPI backend, Vercel public website, and Upstash Redis.
3. Build and install signed preview/production APK (`v1.0.0`, `versionCode: 7`, `in.edu.stagnes.agnesflora`).
4. Enter 10–15 real campus plant specimens through Student → Teacher review → Approve → Print laminated weather-resistant A4 QR labels → Test outdoor Android/iOS scanning.

## Honest Known Limitations
1. **No live Supabase/Upstash credentials or Android SDK/EAS login in the build environment** — live DB migrations, live push/email delivery, physical APK installs, and real outdoor QR scanning must be run in staging/campus environments.
2. **AI Plant Identification defaults to `BOTANICAL_AI_PROVIDER=none`** — returns honest `MODEL_UNAVAILABLE` until `PLANTNET_API_KEY` or a self-hosted ONNX/PyTorch `BOTANICAL_AI_CUSTOM_URL` microservice is configured.
3. **Deep APK X.509 certificate pinning** requires `apksigner` inside CI/CD; backend currently checks ZIP integrity, `AndroidManifest.xml`, `classes.dex`, signature block presence, and SHA-256 checksum.
4. **Scheduled backups & outbox retries** require an external cron runner (`pg_dump` + worker) — no in-memory timer is used in production.
5. **Minor mobile UI items** deferred without affecting backend APIs: inline settings editor, inline admin plant-edit modal, native mobile CSV share button, and in-app binary APK file upload (best performed via CI/CD).
