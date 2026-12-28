# SBI Android preview

This folder builds a separate Capacitor app from the SBI pages in the repository root. Android 8.0 or newer and a current Android System WebView are required. Its package ID is `dz.benouatas.sbi.preview`.

## Automatic updates

The main branch workflow versions and signs both the full APK and a compressed web bundle. Install the first OTA-capable APK over the previous version. The menu checks GitHub on launch and resume with a one-hour cache. A manual check bypasses the cache. The native plugin downloads compatible bundles while SBI is open. The download includes all bundled pages and scripts except js/vendor, which is copied from the APK. Size depends on the whole web bundle.

The app verifies the signed envelope with its installed certificate, checks the runtime fingerprint and release number, and extracts into private storage. A new activity starts the trial. If startup fails to confirm within 45 seconds or the process dies during the trial, SBI returns to the last confirmed version or the built-in pages. The failed release can still be installed as an APK. This check covers startup only. Database changes and edits are never rolled back by the updater.

For a device check, install the baseline APK, then publish a web-only change. Check for updates, wait for the ready message, fully close SBI and relaunch. Confirm the Web version in the menu and re-open in airplane mode. Native changes require installing the latest APK. Keep the same signing identity and increment the release number for fixes.

## Build locally

Install Node 24, JDK 21 and the Android SDK with platform 36 and build tools 35 and 36. Set ANDROID_HOME and JAVA_HOME. From this directory on Linux or macOS run the following commands.

```sh
npm ci
npm run apk
```

The test APK is generated at `android/app/build/outputs/apk/debug/app-debug.apk`. On Windows run `npm run sync` and `npm test`, then open the generated android directory in Android Studio. Treat android and www as generated directories. Keep changes in the source files here or in the shared website. Sync downloads fixed versions of the site's external scripts and verifies SHA-256 before packaging.

To generate an unsigned, non-debuggable preview for signing with a private test key, run the following after sync and tests.

```sh
cd android
./gradlew -Pandroid.precompileDependenciesResources=false :app:assembleRelease
```

Keep signing keys out of Git. An in-place Android update requires the same signing key. Use a separately managed permanent key and production package ID before wider distribution.

## What to verify on a phone

- Sign in with an existing SBI test account. The app uses the live database and the same roles. Changes affect live records. It has its own session and local storage.
- Open Parc and Planning. Use the Android back gesture with the drawer and a machine preview open. At the dashboard Back minimizes the app.
- Tap the scanner and use a known machine label. Where Google Code Scanner is unavailable, verify camera permissions, image import and manual lookup. Inventory keeps the continuous camera scanner.
- Check shared machine links and printed QR links from a second phone. They should start with the public SBI site address.
- Check printing and saving PDF, Excel and CSV files. The Android document picker handles generated files up to 24 MiB. Browser popup printing, OCR and large exports need device checks. Use the website if a popup workflow is unavailable.
- Test sign-out and reopening. The existing site maintenance checks read the live configuration. Compatible web updates are staged locally from signed GitHub releases. Data sync still requires network access.

## Android alerts

Register the Android package `dz.benouatas.sbi.preview` in Firebase. Use the same Firebase project for both steps.

1. Save the entire Android client google-services.json as the GitHub Actions repository secret `SBI_FIREBASE_ANDROID_JSON`. For local builds keep it in mobile/google-services.json. This configuration is embedded in the app. Never use a private key here.
2. Enable the Firebase Cloud Messaging HTTP v1 API. Give a dedicated sender service account permission to send FCM messages. Store its JSON key only as the Supabase Edge Functions secret `SBI_FCM_SERVICE_ACCOUNT`. Keep it out of source control, chat and the Android build.
3. Apply the sbi_android_push migration and deploy sbi-push with JWT verification off. The function consumes a random single-use ticket issued by the database, valid for five minutes. The migration targets the SBI project URL. Do not repeat this step on an already configured project.
4. Build again with the client config. Untagged test builds can run without it. Release tags require it. Sign with the existing preview key.

On the phone open Notifications, choose Activer les alertes Android and grant permission. With SBI in the background, use another test account to plan a delivery. Only enabled admins should get that alert. A Statut entry for a blocked or noncompliant machine alerts enabled users. The actor is excluded. No customer names or machine identifiers appear on the lock screen. Tapping opens SBI. Disable alerts or sign out and repeat to check suppression.

Push is best effort. Unregistered tokens are removed and registrations expire after 30 days without refresh. If a message is missed, check the in-app inbox. This preview does not add biometrics or full offline editing.

## Android 0.1.3 preview

The package stays at `dz.benouatas.sbi.preview` with version code 4. It includes the updated interface, swipe drawer, faster fleet display, native scanner and an Android version check. It does not install web deployments as native updates.

To upgrade 0.1.0 in place, run this command in the mobile folder on the computer holding the original preview private key. Use the unsigned release build and replace the last two arguments with the keystore path and alias. Enter passwords only at the local prompts.

```sh
bash sign-preview.sh android/app/build/outputs/apk/release/app-release-unsigned.apk /path/to/preview.jks alias
```

The script verifies the original signing certificate before exporting the signed APK. Its SHA-256 fingerprint is `58111b1d38b38d6f6d5d0c367df962db9cdaae5afa97c7aaedd8f5dd02ff39c6`. The APK only contains the public certificate. Check the original build machine, private backups or signing environment for the keystore. Never commit the key or passwords.

Install over 0.1.0 without uninstalling. Test the above checklist and both menu versions on a phone. After verification, publish the signed asset as `SBI-Android-0.1.3-preview.apk` under a new GitHub release tagged `android-v0.1.3`. Keep the previous release available. The 0.1.0 client requires a manual download to receive this first update.

For later versions, bump both version and androidVersionCode in package.json and refresh the lockfile. Update the signing script's version checks and filename. Keep the asset pattern `SBI-Android-X.Y.Z-preview.apk`. The app uses numeric APK filename versions because the historical GitHub tag v4.3.1 hosts Android 0.1.0. Checks use the most recent 100 public releases on launch and resume with a one-hour cache. The menu button bypasses the cache. A prompt on the login page or dashboard offers the newer APK once per session. The system browser handles downloads and the user confirms Android installation.
