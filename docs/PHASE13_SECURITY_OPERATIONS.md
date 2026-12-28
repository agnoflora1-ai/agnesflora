# Phase 13 Security Operations

## Authentication and authorization

Phase 13 preserves Supabase Auth and does not add OTP workflows. Every security route
uses the backend `SUPER_ADMIN` role dependency, backed by the authoritative
`profiles.role_code` value. Frontend role state is not trusted.

## Traffic protection

- Request bodies are limited to `MAX_REQUEST_BODY_BYTES` (16 MB default).
- Redis rate limiting uses atomic counters with a bounded in-memory fallback.
- A trusted client IP is used only from explicitly configured proxy IPs.
- `TRUSTED_PROXY_IPS` must contain exact peer proxy addresses.
- Temporary IP blocks use a server-side expiring registry and are audited in Supabase.
- The middleware emits `Retry-After` for rate limits and safe 413/403 responses.

## Monitoring

The security overview uses `psutil` or a Linux `/proc/meminfo` fallback. CPU, RAM,
process memory, available memory, disk usage and connections are labeled with their
source and collection time. Missing measurements are reported as unavailable.

Frontend and hosting-edge availability cannot be derived from backend process
telemetry alone and are therefore not fabricated.

## Load testing

Browser load generation is prohibited by the implementation. The load-test API
creates authorization-bound test records but does not execute network traffic.
Hard limits are 10 virtual users, 20 requests/second, 60 seconds, a 30-second
ramp-up, and 1000 requests.

Only localhost or staging hostnames are accepted. Production load testing is disabled.
Tests require an isolated staging worker using k6 or Locust before real execution.

## Deployment

1. Apply `database/migrations/0015_phase13_security_monitoring.sql` in Supabase.
2. Confirm all new tables have RLS policies.
3. Install backend dependencies from `backend/requirements.txt`.
4. Set `MAX_REQUEST_BODY_BYTES` and `TRUSTED_PROXY_IPS`.
5. Configure Redis credentials in Render. Redis is optional; local fallback remains bounded.
6. Build and deploy the portal.
7. Verify `/api/v1/admin/security/overview` with a Super Admin token.

## Limitations

Render process metrics describe one backend process/container, not the entire platform.
Automatic DDoS mitigation requires Vercel/edge WAF configuration and origin protection
outside application code. Browser-side reports are not evidence of external load tests.
