# Native identity verification

TaskHub launches QoreID 3.0.0 for NIN/selfie capture and Didit 4.16.2 for document/selfie capture from `nin-verification`. Both use the existing authenticated backend session endpoints. SDK callbacks indicate capture completion only: the existing result poller and backend decision still control verified status, duplicate/name-mismatch handling and resubmission permission. No website handoff or browser fallback is used by this screen.

Didit accepts an explicit backend `sessionToken`/`session_token`, or extracts the token from Didit's documented `https://verify.didit.me/session/<token>` response URL. Other hosts and URL formats fail without opening a browser. QoreID uses `sdkSessionToken`. Android's `SESSION_RESULT` is initialization; iOS uses that event for terminal pending capture. The iOS adapter emits `CAPTURE_READY` when its modal is visible. Readiness ends the preparation deadline without approving identity or interrupting longer document/selfie capture. Tokens and raw identity results are neither logged nor persisted by this adapter.

## Native builds

These dependencies require a **new native binary**, not an OTA JavaScript update or Expo Go. Existing installations that lack either native module show an update message before requesting a backend session. The existing fingerprint runtime policy prevents these updates from being delivered to incompatible binaries.

Run `npx expo prebuild` before a local build. Android prebuild can run on Windows; iOS generation and compilation need macOS (or a suitable remote native build environment). The Didit core variant covers document/liveness capture without adding NFC entitlements or passport-chip provisioning.

The local `plugins/with-native-kyc.js` supplies QoreID Android initialization, Maven configuration and shrinker rules. It intentionally replaces the vendor's stock Expo plugin: that plugin rewrites iOS AppDelegate/SceneDelegate startup and documents an Expo development-client incompatibility. Our version-pinned adapter instead presents QoreID in its own modal navigation controller using React Native's current presenter, leaving Expo's root window, authentication/deep-link handlers, development client and other screens intact. The patch fails the build if the expected vendor source changes; review it before upgrading QoreID. It is applied reproducibly during iOS prebuild and tested for idempotency. Actual iOS capture must still be tested on a signed device build.

## Verification

- `npx tsc --noEmit`
- `node --test tests/*.test.mjs`
- `npx expo export --platform android --output-dir .expo/kyc-export --no-bytecode`
- `npx expo export --platform ios --output-dir .expo/kyc-export-ios --no-bytecode`
- Build and install a fresh Android/iOS binary, then test both enabled providers with provider-approved test identities: completion, cancellation, denied camera permission, connectivity failure, resume, backend pending/rejected/approved results, disabled providers and duplicate/name-mismatch blocks. Confirm Google/Apple sign-in and deep links still return correctly after capture. Do not use real identities or paid verification calls as automated test fixtures.

Local checks on Windows passed: TypeScript, scoped ESLint, all 183 regression tests, and Android/iOS JavaScript exports. The final SDK adapter/screen adjustments also passed 30 focused tests. The full Android ARM64 debug APK assembled successfully, including both SDKs, generated C++ bindings, duplicate-class checks and native-library packaging. iOS native compilation and physical-device capture remain unverified.

### Windows local build paths

This long checkout path hits the existing keyboard module's C++ object-path limit in the bundled Ninja tool. The successful local build used a temporary Gradle init script outside the repository:

```groovy
allprojects { p ->
  p.plugins.withId('com.android.application') {
    p.android.defaultConfig.externalNativeBuild.cmake.arguments.add('-DCMAKE_OBJECT_PATH_MAX=250')
    p.android.externalNativeBuild.cmake.buildStagingDirectory = new File(System.getenv('USERPROFILE'), '.tkc')
  }
}
```

From `android`, run `gradlew.bat :app:assembleDebug -x lint -x test --no-daemon --max-workers=2 -PreactNativeArchitectures=arm64-v8a --init-script <temporary-script-path>`. This only changes local C++ build files; it does not alter the app's production configuration. A short checkout path is another option for Windows builds.
