# Logistics and direct uploads

## Implementation

- Sender: config-gated posting, written pickup/drop-off addresses with optional map selection, bike/car selection, package details, whole-naira pricing, review and post, delivery lists/history, applications, acceptance, chat, price editing and server-confirmed start. Posting and chat do not fund escrow.
- Rider: available/applied/active/history lists, city/state/vehicle filters, backend eligibility, application message and 5–1,440-minute ETA, withdrawal, normal chat, pickup, location sharing, delivered status and six-digit payment-code redemption. No separate dispatcher account or onboarding flow.
- Existing deliveries and tracking remain accessible if new posting is disabled. Current work uses two tabs, with history separate and feed filters in a compact apply/cancel sheet. Tracking polls every 12 seconds. Location sharing remains mounted while navigating within the mobile app, and stops when delivery tracking ends or the account changes. After pickup, riders can allow background location so sharing continues while using Google Maps or with the phone locked. Declining permission falls back to tracking with TaskHub open. Tracking stops on delivery completion, server TRACKING_ENDED, logout or account changes. Force-quitting or OS termination can stop sharing; reopen TaskHub to resume. The web browser must remain open. Live delivery coordinates are not transmitted before pickup.
- Codes preserve leading zeros. Wrong-code attempts and server lockouts are shown. The sender's payment-code endpoint is never requested by riders.
- Price changes require another explicit confirmation; insufficient funds opens the wallet option without automatically retrying a charge. Cancellation after pickup points to support.
- Logistics notifications open the dedicated delivery screen. Old ordinary-task links that receive USE_LOGISTICS_ENDPOINTS redirect there. Existing ordinary tasks remain separate.

## Maps activation and builds

For staging previews, set EXPO_PUBLIC_API_URL (mobile) or NEXT_PUBLIC_API_BASE_URL (web) to https://task-hub-backend-test.onrender.com. Production currently has no logistics route; do not point a logistics test at production.

The implementation uses react-native-maps with Google Maps on both native platforms and the Google Maps JavaScript SDK on the web. Set platform-restricted keys before building:

- Mobile EAS environment: GOOGLE_MAPS_ANDROID_API_KEY and GOOGLE_MAPS_IOS_API_KEY. Enable the corresponding Maps SDKs and restrict the keys to the correct Android application/signing fingerprint and iOS bundle ID.
- Web build environment: NEXT_PUBLIC_GOOGLE_MAPS_API_KEY. Enable Maps JavaScript API and Geocoding API and restrict by website origin.

The native Maps, Location and TaskManager dependencies and background-location permissions require a new mobile binary. The location permission explains its active-delivery purpose; no separate dispatcher login or acknowledgement button is added. Auth session keys use device-only after-first-unlock Keychain accessibility for locked-phone delivery updates; biometric transaction credentials are unchanged. Expired background tokens use the existing running session renewal; without it, tracking pauses until the app is reopened. Do not publish this implementation to an older native runtime by OTA. Store submission/release remains on hold. Maps show actual rider positions, with the backend's Google Maps link for navigation; the Figma basemap, route and suggested fee are not substituted for real data.

The start modal uses exactly two actions and the server's fee/confirmationText. The design sample's four-digit PIN is replaced by the required six digits. Package/item is required by the API and therefore has its own field.

## Direct-upload audit

The remote frontend main branches did not call /api/uploads/sign. Their file upload paths used multipart requests to TaskHub. These local changes now sign uploads, send file bytes directly to Cloudinary, then attach the complete signed Cloudinary responses as uploads on the normal API request. TaskHub authorization is never forwarded to Cloudinary. Upload helpers leave the selected inputs intact on failure and do not automatically retry the final API write.

| Flow | Upload purpose | Coverage |
| --- | --- | --- |
| Task images | task_image | Web create/edit; mobile creation (the existing mobile edit screen edits text only) |
| Profile photo | profile_picture | Web and mobile |
| Previous work | previous_work | Web and mobile; this is the mobile portfolio screen's existing API |
| Structured portfolio | portfolio | Web's existing structured portfolio API |
| Chat files | chat_attachment | Web and mobile |
| Completion proof | completion_proof | Web and mobile |

Staging config was checked: available=true, minimum ₦500, maximum ₦1,000,000. Production logistics config returned 404, so the frontend hides the entry there. The signing endpoint returned the expected unauthenticated 401 on both environments. This confirms route availability, not an authenticated Cloudinary transfer. Real signed-upload, map and physical-device checks still require staging access and activated Maps keys. No backend implementation, production data, store submission, OTA publication or release was changed.

## Validation

- TypeScript checks for both frontends; production Next.js build and Expo exports for iOS, Android and web. All 69 focused mobile checks and 9 focused web checks passed. Native config introspection confirms iOS background location alongside existing notification modes and Android background-location/foreground-service permissions.
- Background tests also cover permission refusal, locked-phone session preparation, account isolation, shared token renewal, Maps/background transitions, terminal tracking responses and transient-network recovery. Physical-device background behavior remains to be checked in a new native build.
- Focused automated checks cover upload destination/auth isolation, response signatures, size failures, wrong upload references, account changes, ordinary-task regressions, fee reconfirmation, insufficient funds, code attempts/lockout, two-button start UI, rider offer fields/chat, pickup and leading-zero redemption.
- Browser checks against an isolated local production build cover posting without funding and fee-change reconfirmation. Run scripts/check-logistics-browser.cjs against a local server (TASKHUB_TEST_URL defaults to http://127.0.0.1:3024); it blocks external traffic and substitutes only isolated API fixtures.
- The broader existing mobile suite already had 28 failures before these edits (209 tests, 181 passing), including outdated NIN-confirmation test loaders and price-guidance mocks. These are recorded separately from the focused checks. The existing web suite also has unrelated verification/test-loader failures; do not interpret this work as an all-green full-suite claim.

## Backend handoff: Logistics-only profile completion

The active staging Logistics category has no subcategories. Its category-update API accepts mainCategories containing the Logistics ID and subCategories: []. Both frontends now permit that valid selection without inventing a service ID. However, controllers/auth-controller.js currently defines hasServices as both arrays being nonempty. Please count a valid selected Logistics main category as services selected when calculating profile completion, and check the corresponding onboarding/completion indicators. Keep normal category/subcategory validation unchanged. Otherwise a Logistics-only rider sees “Choose your services” after already saving their valid delivery service. No backend code was changed here.
