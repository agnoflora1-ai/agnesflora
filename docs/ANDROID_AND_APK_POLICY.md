# AgnesFlora — Android Identity, Signing Key & APK Release Policy

## Permanent Identity

- **Display Name**: `AgnesFlora`
- **Android Application ID (`package`)**: `in.edu.stagnes.agnesflora`
- **Distribution**: Private installable Android APK (NOT split into public/private apps).

## Signing Key Policy (CRITICAL)

> **NEVER replace, regenerate, or lose the Android production signing keystore between releases.**
> Changing the keystore breaks in-place upgrades on every student, teacher, and administrator device.

1. Use **EAS-managed remote credentials** (`credentialsSource: "remote"` in `apps/mobile/eas.json`) or maintain an encrypted institutional backup of the `.jks` keystore and passwords in an approved password vault.
2. Always increment `android.versionCode` strictly monotonically for every new APK release.
3. Upload compiled `.apk` binaries to Supabase Storage private bucket `apk-releases`, compute the SHA-256 checksum, and record metadata in `public.app_releases`.
4. Clients authenticate with Supabase Auth and call `GET /api/v1/app-updates/check?channel=production&current_version_code=<n>`. Backend responds with update status, mandatory flag, SHA-256 checksum, and a short-lived signed download URL.
