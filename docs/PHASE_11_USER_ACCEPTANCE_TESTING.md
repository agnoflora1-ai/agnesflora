# AgnesFlora — Phase 11 User Acceptance Testing (UAT) Checklist

> Status legend: `AUTOMATED-PASS` (verified via backend tests/builds), `PENDING-DEVICE` (requires physical Android/browser & live backend), `PENDING-PILOT` (requires authorized college participants).

| Role | Test Case | Expected Result | Current Status |
|---|---|---|---|
| Student | Login & session restoration | Valid token routes to Student tabs; suspended blocked | AUTOMATED-PASS / PENDING-DEVICE |
| Student | Create/edit draft, upload photo, submit | Draft saved; images validated; status → `PENDING_REVIEW` | AUTOMATED-PASS / PENDING-DEVICE |
| Student | Edit rejected/correction-requested record & resubmit | Allowed only for owner; increments resubmission count | AUTOMATED-PASS |
| Student | Offline draft survives app restart & syncs | Stored in local SQLite until server confirms | PENDING-DEVICE |
| Student | Access QR for own approved plant | Permanent `AGF-XXXX` URL returned | AUTOMATED-PASS |
| Teacher | Review queue, checklist, approve/reject/corrections | Optimistic locking prevents concurrent overwrite | AUTOMATED-PASS |
| Teacher | Verify duplicate detection & data-quality warnings | Warnings shown; never auto-rejects | AUTOMATED-PASS |
| Super Admin | Manage users, roles, categories, taxonomy, glossary | Guarded by `SUPER_ADMIN` RBAC & audit logged | AUTOMATED-PASS |
| Super Admin | Create, validate, publish, withdraw APK release | Unvalidated publish blocked; withdraw halts rollout | AUTOMATED-PASS |
| Super Admin | Maintenance mode & security alerts | Logged to append-only `security_events` | AUTOMATED-PASS |
| Public Visitor | Scan permanent QR `/p/AGF-XXXX` without login | Shows approved botanical profile or archived notice | AUTOMATED-PASS / PENDING-PILOT |
| Public Visitor | Use `/explore`, `/families`, `/collections`, `/glossary` | Real catalog data, zero private fields leaked | AUTOMATED-PASS / PENDING-PILOT |
| Public Visitor | Physical outdoor QR scan test (rain/sunlight glare) | Decodes cleanly on Android/iOS cameras | PENDING-PILOT |
