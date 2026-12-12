# Version 1.0.1 compatibility release

Base: dbf6aeb, the last JavaScript release before native KYC/Expo push changes. Source UI/auth/payment fixes: e1cad5f on main.

Native dependencies, lockfile, app config, plugins and EAS build configuration remain identical to that base. Verified production fingerprints:

- iOS store build 29: 007c83aa8fac053ab64b9ee714281aef21a58c13
- Android store build 13: fb766f8be3a0b352a84f918ec6cf24ab5e72b228

This branch backports keyboard/work forms, bank search, receipts, transaction colours, saved checkouts/payment returns, session/activity/race fixes and the exact legacy listing exclusions. Hosted identity verification remains the supported path in 1.0.1 and uses the updated web frontend. It does not import the new native verification or Expo notification modules.

The retired OneSignal JavaScript bootstrap is disabled. Its existing native dependency/configuration is retained solely because it is part of the installed binary; OTA cannot uninstall native code. Native Expo push and native verification are available in 1.0.2 builds 32/17, whose store submission/release remains on hold. Do not merge this old native configuration back into main or development.

The legacy regression harness detects the mobile package by package.json rather than checkout folder name. Unsupported legacy style transition properties are omitted without changing the press scale. No backend code or data is changed.

Validation: 187 legacy mobile tests pass, TypeScript passes, and both production-environment fingerprints exactly match the existing store binaries.
