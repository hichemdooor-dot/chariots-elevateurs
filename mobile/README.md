# SBI Android preview

This folder builds a separate Capacitor app from the SBI pages in the repository root. Android 8.0 or newer and a current Android System WebView are required. Its package ID is `dz.benouatas.sbi.preview`.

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
- Test sign-out and reopening. The existing site maintenance checks read the live configuration. Site updates require rebuilding and installing a new APK. Data sync still requires network access.

This preview does not add background push, biometric login or an offline write queue.
