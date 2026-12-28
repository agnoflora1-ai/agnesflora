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
2. Keep `LOAD_TESTING_ENABLED=false` on the API while deploying. Set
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
7. After the worker is healthy and its staging origins match the API settings,
   enable only the intended staging row(s) in `load_test_environments`. Then set
   `LOAD_TESTING_ENABLED=true` on the API. The portal lists an environment only
   when its enabled database row and fresh worker heartbeat agree.

## Free-tier VM deployment

The worker needs a place to run a Docker container; Upstash provides the Redis
queue, not compute. One option is an Oracle Cloud **Always Free** Compute VM,
if an eligible shape is available in your account and region. See
[Oracle Cloud Free Tier](https://www.oracle.com/cloud/free/) and verify the
instance is marked Always Free before creating it. The free allowance is
limited and subject to Oracle's terms and capacity; avoid trial or paid
resources if a zero-cost deployment is required.

1. Create an eligible Linux VM and install Docker Engine using the instructions
   for that OS. Restrict SSH ingress to your IP; this worker needs no inbound
   application port, only outbound HTTPS to the API, Upstash and approved
   staging origins.
2. Clone the pushed repository on the VM and build the worker image:

   ```sh
   docker build -t agnesflora-load-test-worker ./load-testing-worker
   ```

3. Create `/opt/agnesflora/load-test-worker.env` with the worker variables
   from `.env.example`. Set the control-plane API origin, the same worker token
   and Upstash credentials as the API, and only the approved staging origins.
   Protect the file so only root can read it (`chmod 600`).
4. Start the worker with a restart policy and a memory ceiling:

   ```sh
   docker run -d \
     --name agnesflora-load-test-worker \
     --restart unless-stopped \
     --memory=512m \
     --env-file /opt/agnesflora/load-test-worker.env \
     agnesflora-load-test-worker
   ```

   No port mapping is needed. The container processes queued jobs and reports
   health to the control-plane API. Confirm a fresh heartbeat and matching
   staging environments in the admin portal before enabling the feature and
   database environment row.

For comparison, `render.yaml` defines an optional Render Background Worker.
Render does not offer a free compute plan for Background Workers; that
blueprint uses a paid plan. Do not deploy it if your requirement is zero
hosting cost.

## Local checks

From this directory, install `requirements-dev.txt` in an isolated Python 3.12
environment to run `python -m pytest tests`. Install `requirements.txt` in the
deployment image; `python -m app.main` intentionally exits unless all required
service credentials and staging origins are configured.

Do not use a production URL as a test target, enable the feature before the
worker is healthy, or queue real staging traffic until the staging owner has
approved the requested test window and request budget.
