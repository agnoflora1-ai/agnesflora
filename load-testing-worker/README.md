# Isolated staging load-test worker

This is a separate, single-consumer service for authorized, bounded, read-only
checks against the configured AgnesFlora staging API and website. The worker
does not accept a URL in a job and does not have Supabase credentials. The
on-demand workflow passes a job ID, which the worker claims from Upstash Redis
and reports to the API over HTTPS.

## Safety controls

- Load tests are disabled by default. Only Super Admins can create or cancel jobs.
- The API accepts environment IDs, not target URLs, and only queues environments
  explicitly enabled in `load_test_environments`.
- The worker independently limits profiles, users, duration, request rate and
  request count. Targets must be configured HTTPS origins on staging hostnames
  that resolve exclusively to public IP addresses.
- Locust scenarios use GET requests only, disable redirects and cap response
  bodies. Cancellation, target errors, resource limits and lost orchestration
  connectivity stop the running process. Job results include up to ten
  sanitized request failure samples (HTTP status and exception class, without
  response bodies or exception messages) in the Worker diagnostics section.
- A Redis lease permits one active worker. Jobs interrupted by a restart are
  marked failed and are never automatically replayed.

## Before enabling

Apply `database/migrations/0016_phase13_1_load_test_worker.sql` to the Supabase
project; it seeds both environments disabled. Keep `LOAD_TESTING_ENABLED=false`
and the environment rows disabled until the GitHub workflow, API settings,
Upstash credentials, and matching staging secrets are configured below. Never
put the worker token in the portal, mobile app, or a browser request.

## Free GitHub Actions runner

The public AgnesFlora repository can run this worker on GitHub-hosted standard
runners without a separate VM or paid worker service. GitHub currently provides
standard runner usage in public repositories for free. The workflow starts
when the control-plane API dispatches an authorized job, runs it once and exits.
GitHub's pricing and usage policies can change, so confirm the current terms
before enabling this in production.

1. Push `.github/workflows/load-test-worker.yml` to the repository's `main`
   branch. The workflow has read-only repository permissions and a 15-minute
   job timeout.
2. Create a fine-grained GitHub token restricted to this repository with
   **Actions: write** permission. Set it as `LOAD_TEST_GITHUB_TOKEN` on the
   control-plane API. Also configure:
   - `LOAD_TEST_GITHUB_REPOSITORY=agnoflora1-ai/agnesflora`
   - `LOAD_TEST_GITHUB_WORKFLOW=load-test-worker.yml`
   - `LOAD_TEST_GITHUB_REF=main`
   The token is used only by the API to call GitHub's workflow-dispatch API.
   See [GitHub Actions billing](https://docs.github.com/en/billing/concepts/product-billing/github-actions)
   for current public-repository runner terms.
3. Add these GitHub Actions repository secrets:
   - `LOAD_TEST_ORCHESTRATOR_URL`: HTTPS origin of the control-plane API
   - `LOAD_TEST_WORKER_TOKEN`: the same dedicated token configured on the API
   - `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`: the same
     read/write Upstash credentials configured on the API
   - `LOAD_TEST_STAGING_API_URL` and/or `LOAD_TEST_STAGING_WEB_URL`: only the
     approved staging origins, exactly matching the API configuration
4. On the control-plane API, keep `LOAD_TESTING_ENABLED=false` while setting
   `LOAD_TEST_WORKER_TOKEN`, the approved staging origin(s), the GitHub
   dispatcher settings, and Upstash credentials. Apply
   `database/migrations/0016_phase13_1_load_test_worker.sql` to the Supabase
   project and enable only the intended staging environment row.
5. After verifying the GitHub workflow and secrets, set
   `LOAD_TESTING_ENABLED=true`. The portal should show the on-demand runner as
   ready even when no workflow is running. Queue only an approved staging test
   within the built-in profile limits; no production URL or arbitrary target
   is accepted.

GitHub runners serialize job execution through the existing Redis lease.
Supabase Edge Functions and Netlify functions are not used to host Locust; the
worker needs a Python process and its own bounded runtime. Upstash supplies the
queue but is not compute.

## Local checks

From this directory, install `requirements-dev.txt` in an isolated Python 3.12
environment to run `python -m pytest tests`. Install `requirements.txt` in the
GitHub Actions runner. `python -m app.main --job-id <authorized-job-id>` runs a
single queued job; plain `python -m app.main` starts the persistent queue
consumer for local or VM use.

Do not use a production URL as a test target or enable the feature before the
GitHub workflow, secrets and staging origins have been verified. Queue real
staging traffic only after the staging owner has approved the test window and
request budget.
