# AgnesFlora — User & Maintenance Guides

## Student Guide
1. Install the signed AgnesFlora Android APK (`v1.0.0`) provided by St. Agnes College.
2. Sign in with your college-provisioned email (no public registration).
3. Tap **Add Plant** to complete the 8-step submission wizard (names, taxonomy, description, habitat, uses, campus location, photos, review). Use **Identify Plant** anytime to check photo sharpness/lighting.
4. Save incomplete records as **Drafts** (stored safely offline in SQLite if disconnected), then **Submit** when ready.
5. Check **Alerts** for faculty feedback; edit & resubmit if corrections are requested.
6. Once **Approved**, open your plant details → **QR Code & Printable Label** to download or share its permanent `AGF-XXXX` plaque.

## Teacher Guide
1. Sign in with your faculty account.
2. Open **Submissions** to review student entries, inspect photos, complete the 10-item checklist, and check duplicate warnings.
3. Choose **Approve** (assigns permanent `AGF-XXXX` code and publishes), **Request Corrections** (returns with field notes), or **Reject** (requires written reason).
4. Manage approved flora under **Collection**, inspect **Students** contributions, and export bulk A4 QR label sheets from **QR Analytics & Bulk**.

## Super Admin Guide
1. Manage accounts, roles (with self-demotion & last-active-admin protection), plants, and analytics from the main tabs.
2. Open **Management** for: **Botanical Intelligence & AI**, **QR Bulk Export & Analytics**, **Botanical Glossary**, **Plant Categories**, **Taxonomy Reference**, **Website Configuration**, **Audit Logs**, **System Health**, **APK Releases**, **Security Audit Centre**, and **Maintenance & Backups**.
3. Follow `docs/APK_RELEASE_MANAGEMENT.md` and `docs/BACKUP_AND_RECOVERY.md` before every production release.

## Maintenance Schedule
- **Daily (Automated):** Monitor `/api/v1/health/ready`, `security_events`, `system_alerts`, and backup job status.
- **Weekly:** Review pending submissions, failed uploads, zero-match search queries, storage quota, and APK version adoption.
- **Monthly:** Apply dependency patches in staging, verify role permissions, test backup restoration (`pg_restore`) on an isolated DB, and update docs.
