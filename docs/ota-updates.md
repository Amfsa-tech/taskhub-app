# Mobile OTA updates

TaskHub uses EAS Update for compatible JavaScript, styling, and bundled asset updates on Android and iOS.

## First OTA-enabled release

This setup adds a native dependency and update configuration. Existing binaries, including iOS build 28, cannot gain OTA support retroactively. Build and distribute a new binary for each platform before expecting these updates to reach users.

The existing `production` profile still uses remote version management and automatic build-number increments:

```sh
eas build --profile production --platform all
```

Submit and release the resulting binaries through the usual store process. A preview binary can be built with `eas build --profile preview --platform android` or the equivalent iOS command to test automatic update delivery before the store release. The existing Android preview profile produces an APK.

## Channels and configuration

| Build profile | Update channel | EAS environment |
| --- | --- | --- |
| development | development | development |
| preview | preview | preview |
| production | production | production |

Each channel points to the EAS branch with the same name. These branches are separate from Git branches. Pushing Git commits does not publish an OTA update.

EAS environments supply the public API URL and Google sign-in client IDs to both native builds and OTA exports. Keep their values appropriate for the target environment. `EXPO_PUBLIC_*` values are included in the app and must never contain secrets.

The initial production values are preserved, and development and preview start with the same service configuration as the previous build profiles. Their update channels remain separate.

## Publish a compatible update

Commit and test the intended changes first. Use a descriptive message and select the deployment target explicitly:

```sh
npm run update:preview -- --message "Fix task list refresh"
```

Test on an OTA-enabled preview binary. A release binary checks and downloads updates in the background without delaying startup. Fully terminate and reopen it, allow the download to finish, then terminate and reopen it again if needed. The second cold launch runs the downloaded update. An ordinary development client uses its Extensions UI instead of the release startup flow.

After validating the changes, publish the reviewed commit to production using its production environment:

```sh
npm run update:production -- --message "Fix task list refresh"
```

There is also `npm run update:development -- --message "Describe the change"` for development clients. These commands use the pinned EAS CLI version and export both platforms; they do not submit a native binary to either store. They require access to the linked Expo project.

## Native compatibility

The runtime version uses Expo's `fingerprint` policy. Each platform only receives updates that match its native fingerprint. Adding or changing native libraries, permissions, plugins, Expo/React Native SDKs, or other native configuration can change that fingerprint and requires a new binary. Do not replace the policy with a fixed runtime string to bypass a mismatch.

OTA cannot change the Xcode/iOS SDK used to build an installed app, upgrade native modules, or satisfy Apple's future native SDK submission requirements. Different active native runtimes may need separate compatible OTA releases.

The app retains its embedded bundle and Expo's normal recovery protections. Do not disable anti-bricking safeguards or force a reload while a user is working on a task. The Settings store-update check continues to handle new native app versions.

## Wallet confirmations and checkout

The wallet's Continue to Payment action requests a fresh native biometric confirmation when the current account has an active biometric enrollment on this device. Disabled enrollment and enrollment for another profile do not trigger a prompt. Cancellation, lockout, unavailable biometrics and failed enrollment-status requests never start checkout. The amount stays available for retry, and duplicate taps cannot initialize another payment while confirmation is pending.

This uses the biometric module already present in iOS build 29 and Android version code 13, so it can ship through OTA without changing the native runtime. It is a local confirmation before initiating funding, not a server-enforced transaction authentication protocol. The existing signed biometric login and payment-provider authorization remain separate.

Funding checkout waits for the native sheet's `onDismiss` completion on iOS before opening Safari. Opening Safari in the same turn as setting the funding sheet invisible can present it from the dismissing sheet, closing the browser immediately and leaving an unresponsive native presentation. Android uses a separate browser activity and waits for the hidden-sheet React commit. Browser-opening failures retain the checkout reference and unlock Return to payment; repeated taps cannot present overlapping browsers.

App-started funding uses the existing `X-Client-Platform: mobile` header and opts in with `returnToApp: true`. Older clients keep their existing callback behavior. The backend adds `return_to=app` to its configured gateway callback URL. The public web callback opens `taskhubapp://wallet?paymentReference=...` without using or changing the browser's account. The app dismisses Safari, checks only its signed-in account's saved checkout, and refreshes the wallet using the verified backend result. Provider URL status is never proof of payment. Account changes discard late results and hide the previous account's pending checkout. This return handler uses native modules already included in the new Expo push builds and can be updated through OTA.

Tasker withdrawal submission uses the same current-account/current-device biometric enrollment rules, with a fresh Confirm withdrawal prompt. Cancellation preserves the draft. The selected amount, destination and PIN stay fixed through confirmation, and the existing server transaction PIN requirement still applies. Leaving the screen or switching accounts discards late confirmation results before submitting a withdrawal.

Calendar buttons open the calendar immediately in an overlay: a floating modal containing the native calendar on iOS and a native calendar dialog on Android. The calendar does not expand into the form or require tapping a compact date label first. Task posting, editing, reopening and history date filters share this presentation. iOS selection callbacks run after native dismissal so a reopen request or alert cannot race the calendar presentation. Dates continue to use the existing plain-date API format. These are JavaScript changes to the date-picker module already included in the store builds.

For incident recovery, follow the [EAS Update rollback guide](https://docs.expo.dev/eas-update/rollbacks/). No production OTA update or store build is published merely by installing this configuration.

## Expo push native migration

The QoreID iOS compatibility adapter runs during `postinstall`, before EAS or local runtime fingerprints are calculated. Keep dependency installation scripts enabled. Generated `ios` and `android` directories are excluded via `.fingerprintignore`; app config, local config plugins and native dependencies remain fingerprint inputs. Never bypass an EAS runtime mismatch to ship a build.

Generated `.kotlin` compiler caches and diagnostic logs are also excluded, including those created inside autolinked Gradle plugins after a local Android compile. Running a local native check must not change the runtime fingerprint used for EAS Build or OTA updates.

The same install step pins QoreIDSDK 2.0.1 and QoreIDSDKDependencies 1.0.8. The iOS build profiles pin Xcode 26.2, matching the SDK's Swift 6.2.3 compiler. QoreIDSDK 2.0.2 and 2.0.3 use Swift 6.4 module interfaces; adopting those needs a separately verified Expo/toolchain upgrade. Do not change these pins just to resolve CocoaPods to the newest release.

Expo notifications replaces the previous push SDK. This changes the native runtime and requires new iOS and Android builds. Do not publish it as an OTA update to an incompatible runtime. Configure FCM v1 (Android) and APNs (iOS) credentials for the existing EAS project. Notification permission uses the normal operating-system prompt after sign-in, with no custom testing or confirmation popups.

Configure the existing [TaskHub EAS project credentials](https://expo.dev/accounts/ngtaskhub/projects/taskhub-app/credentials):

- Android, `com.taskhub.connect`: upload an FCM v1 service-account JSON for Firebase project `taskhub-connect-31a2d`. This is separate from `google-services.json`, which configures the app but cannot authenticate Expo's push delivery. Follow [Expo's FCM credential instructions](https://docs.expo.dev/push-notifications/fcm-credentials/).
- iOS, `com.amfsatech.taskhub`: configure an Apple APNs push key. `eas credentials --platform ios` can guide an authorized Apple Developer account through push-key setup.
- Set `GOOGLE_SERVICES_JSON` as an EAS file variable for remote Android builds, or provide the local Firebase client file when building. Never include a service-account private key or APNs private key in the app.
- Deploy the matching backend Expo token registration and delivery implementation, then install new store binaries. Test real messages, invitations and matching-category tasks on both platforms with the app open, backgrounded and closed. Check notification-tap navigation and later Expo delivery receipts. Mocked tests and successful bundles do not establish delivery to a phone.


## Store version 1.0.1 maintenance

The JavaScript-only branch `codex/dec12-legacy-ota` backports customer fixes to the existing store binaries without adding the native KYC/Expo notification dependencies. It is based on `dbf6aeb`; its first maintenance commit is `0ba0cda`. Do not merge its old native configuration into main/development.

The verified production fingerprints are `007c83aa8fac053ab64b9ee714281aef21a58c13` for iOS build 29 and `fb766f8be3a0b352a84f918ec6cf24ab5e72b228` for Android build 13. Native files and the dependency lockfile remain identical to the baseline. Identity verification stays in the hosted web flow; the retired OneSignal JavaScript bootstrap is disabled. OTA cannot uninstall its already-embedded native dependency or add Expo push to those binaries.

Main uses the separate 1.0.2 native runtimes: `889d7ed7785db6ca1677e50910cc84aaddbc4ad2` (iOS build 32) and `553de1ec8740d10e0232b932ef4a5fda3a2c3224` (Android build 17). Keep publishing tested updates for each maintained runtime on the production channel. The channel's newest compatible update is chosen separately for each platform/runtime; never force a fingerprint match. Store submission/release remains on hold until explicitly requested.
