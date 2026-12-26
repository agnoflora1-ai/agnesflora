# AgnesFlora APK Release Management

## Permanent Android Identity
- **Application ID**: `in.edu.stagnes.agnesflora` (NEVER change between releases).
- **Signing Keystore**: Managed remotely by Expo EAS Credentials. **NEVER rotate or replace** the keystore between releases—losing it prevents existing devices from installing in-place updates.

## Release Workflow
1. Increment `version` and `android.versionCode` in `apps/mobile/app.config.ts`.
2. Build signed APK:
   ```powershell
   Set-Location apps/mobile
   npx eas-cli build --platform android --profile production
   ```
3. In the Super Admin app (`Management → APK Releases`), create a `DRAFT` release matching the exact `version_name` and `version_code`.
4. Upload the signed `.apk` to `POST /api/v1/admin/app-releases/{id}/upload` — backend validates `.apk` structure, `AndroidManifest.xml`, `classes.dex`, signature presence, and computes SHA-256.
5. For deep X.509 certificate fingerprint pinning, run `apksigner verify --print-certs agnesflora.apk` in CI/CD and compare against your documented EAS keystore fingerprint before publishing.
6. Publish (`POST /api/v1/admin/app-releases/{id}/publish`) and adjust staged rollout (`rollout_percentage`, `target_audience`).

## Faulty Release Withdrawal & Rollback
Android does **not** permit silent downgrades over a higher `versionCode`.
1. Immediately call **Withdraw** (`POST /api/v1/admin/app-releases/{id}/withdraw`) to set `status=REVOKED` and `rollout_percentage=0`.
2. Build and publish a **corrective release** with a **higher** `versionCode` containing the fix or reverted code.
