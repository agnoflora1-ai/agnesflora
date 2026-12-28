# Isolated staging load-test worker

This is a separate, single-consumer service for authorized, bounded, read-only
checks against the configured AgnesFlora staging API and website. The worker
does not accept a URL in a job and does not have Supabase credentials. It gets
job IDs from Upstash Redis and reports job state to the API over HTTPS.

## Safety controls

- Load tests are disabled by default. Only Super Admins can create or cancel jobs.
- The API accepts environment IDs, not target URLs, and only queues environments
  explicitly enabled in `load_test_environments`.
- The worker independently limits profiles, users, duration, request rate and
  request count. Targets must be configured HTTPS origins on staging hostnames
  that resolve exclusively to public IP addresses.
- Locust scenarios use GET requests only, disable redirects and cap response
  bodies. Cancellation, target errors, resource limits and lost orchestration
  connectivity stop the running process.
- A Redis lease permits one active worker. Jobs interrupted by a restart are
  marked failed and are never automatically replayed.

## Configure before deploying

1. Apply `database/migrations/0016_phase13_1_load_test_worker.sql` to the
   Supabase project used by the control-plane API. The migration seeds both
   environments disabled.
2. Set the API control plane's `LOAD_TESTING_ENABLED=true`,
   `LOAD_TEST_STAGING_API_URL` and/or `LOAD_TEST_STAGING_WEB_URL` to the
   corresponding staging **origin** (for example
   `https://agnesflora-api-staging.onrender.com`). Do not put a production
   hostname in these variables.
3. Generate one dedicated random secret with at least 32 characters. Set it as
   `LOAD_TEST_WORKER_TOKEN` on both the control-plane API and the worker.
   Never put this token in the portal, mobile app, or a browser request.
4. Configure the worker's `LOAD_TEST_ORCHESTRATOR_URL` as the HTTPS origin of
   that control-plane API. This is where the worker sends authenticated job
   callbacks; it is separate from the staging target URLs.
5. Set the same read/write Upstash REST URL and token on the control-plane API
   and worker. Keep the existing key namespace reserved for this service.
6. Configure the worker's `LOAD_TEST_STAGING_API_URL` and
   `LOAD_TEST_STAGING_WEB_URL` to exactly the staging origins approved in the
   API settings. Leave an unused environment blank.
7. After verifying the configuration and access approvals, enable only the
   intended staging row(s) in `load_test_environments`. The portal will list an
   environment only when the enabled database row and fresh worker heartbeat
   agree, and the worker's configured origin exactly matches the API's staging
   origin.
8. Deploy `load-testing-worker/render.yaml` as a separate Render Blueprint.
   Its blueprint sets `autoDeploy: false` and requests a paid `starter` worker;
   review Render's current price for your region before creating it. No worker
   is deployed by this repository change.

## Local checks

From this directory, install `requirements-dev.txt` in an isolated Python 3.12
environment to run `python -m pytest tests`. Install `requirements.txt` in the
deployment image; `python -m app.main` intentionally exits unless all required
service credentials and staging origins are configured.

Do not use a production URL as a test target, enable the feature before the
worker is healthy, or queue real staging traffic until the staging owner has
approved the requested test window and request budget.
