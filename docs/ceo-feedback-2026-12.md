# CEO feedback mobile upgrades

Customer summaries no longer show the tasker service fee. Chat/invites no longer show funding dialogs. Hiring uses escrow wording and prefills wallet top-ups from the insufficient-funds shortfall; returning to the agreement refreshes its summary. Tasker fee disclosures remain unchanged.

Push token registration already follows every sign-in/account switch. Role-targeted taps switch through the existing authenticated account flow before navigating, queue concurrent switches, and keep failed taps available for retry. Verification still uses the shared HTTP refresh flow and redirects expired sessions to sign-in.

Associated domains, Android auto-verify filters and /taskers/:id routing are configured. This requires a new installed native build; no OTA or store build has been released. Website associations must be published on both hosts without redirects. The Play signing SHA-256 was confirmed in Google Play Console using the Jesse profile on 28 December 2026 (B6:33:31:2F:37:86:4E:76:F8:E9:21:13:E8:1E:D8:3D:03:19:B4:FC:E0:B0:02:F4:B1:61:A8:EB:44:A8:64:2F); the EAS build/upload keystore is not a substitute. The candidate public certificate is C:/Users/JESSE/Downloads/12 Keys KEEP/deployment_cert.der. The recovered Apple key is C:/Users/JESSE/Documents/Github Repo/task-hub-backend/AuthKey_YPA98C739R.p8.

Coordinate production rollout with the backend team for free chat/invites and linked-account notifications.
