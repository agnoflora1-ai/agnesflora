# AgnesFlora — Phase 11 Security Test & Review Report

## Verified Automated Security Controls
All 46 backend tests passed against the current codebase, covering:
1. **Unauthenticated & invalid JWT rejection** (`test_security_and_rbac.py`) — missing token, expired token, wrong signature, malformed token.
2. **Client-supplied role ignored** (`test_frontend_supplied_role_in_jwt_metadata_is_ignored`) — role always loaded from authoritative `public.profiles`.
3. **Suspended/inactive account blocking** (`test_suspended_account_returns_account_deactivated`, `test_deactivated_account_raises_forbidden`).
4. **Student isolation & ownership** (`test_phase4_student_workflow.py`, `test_phase7_qr_system.py`, `test_phase8_discovery.py`) — students blocked (`403`) from another student's drafts, QR generation, and profile preview.
5. **Teacher privilege boundaries** (`test_phase5_teacher_workflow.py`, `test_phase6_super_admin.py`) — teachers cannot access Super Admin endpoints, modify roles, or publish APKs.
6. **Super Admin self-protection** (`test_last_super_admin_self_deactivation_and_role_guards`) — blocks self-deactivation, self-demotion, and removing the last active Super Admin.
7. **Private storage & draft exclusion** (`test_phase8_discovery.py`) — public gallery strictly filters to `storage_bucket = 'plant-images'`; `plant-drafts` is never returned publicly.
8. **AI safety & RBAC** (`test_phase9_botanical_ai.py`) — students blocked from teacher/admin AI routes; visitor images are not permanently stored.
9. **APK validation & locking** (`test_phase10_operations.py`) — rejects non-`.apk`, corrupt ZIP, missing manifest, unsigned APK; blocks publishing unvalidated drafts (`409`); logs all actions to append-only `security_events`.

## Remaining Risks & Required External Controls (Honest Disclosure)
- **Live PostgreSQL RLS testing**: SQL policies are written (`database/policies/0001_rls_policies.sql` + per-migration RLS), but live multi-role SQL tests have **not** yet been executed against a deployed Supabase project.
- **APK X.509 certificate pinning**: Backend validates ZIP structure + signature presence + SHA-256. Run `apksigner verify --print-certs` in CI/CD before production publication to confirm exact keystore fingerprint match.
- **No claim of zero vulnerabilities**: Dependency updates, penetration testing, and periodic credential rotation remain ongoing requirements (see `docs/MAINTENANCE_GUIDE.md`).
