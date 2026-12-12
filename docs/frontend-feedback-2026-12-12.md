TaskHub backend handoff

1. QoreID: investigate “Error loading request data” after camera permission.
Work: trace the affected QoreID session and token redemption; check expiry, consumed tokens, workflow subscription and flow-client credentials. Confirm the production workflow configuration: the server falls back to workflow 1921 when QOREID_WORKFLOW_ID/QOREID_FLOW_ID are unset. Return an actionable error/code when session preparation fails. Confirm the result with a real verification attempt; do not log SDK tokens or identity numbers.
Why: frontend startup has been hardened, but the provider error has not been confirmed resolved. Camera permission alone does not establish why QoreID cannot load the request.

2. Task emails: add the poster and location.
Work: update newTaskEmailHtml in utils/taskerEmailTemplates.js and its call in utils/notificationUtils.js. Keep title, category and budget; add the poster’s public first/display name and the task’s city/area, or “Remote”. Suggested introduction: “A new task matching your skills has been posted on TaskHub by {publicName}.” Omit unavailable values rather than inserting mock names/locations. Use a public name and coarse location rather than broadcasting a full legal name, street address or coordinates.
Why: taskers need to identify the opportunity and know whether its location is suitable before opening it.

3. Three legacy listings: investigate and remove them from public circulation.
Work: archive/exclude these exact production records from public task lists, recommendations and new-task emails. They belong to Joshua Boyi Ifeola and were created on 6 August 2026:
- 6a73dc8a87bf0cb149b748bb: Clothes Pickup and Delivery
- 6a73db5287bf0cb149b7483a: Laptop Repair Needed Today
- 6a73daae87bf0cb149b74797: Print and Deliver Assignment
Check how they reached production and prevent test/seed records from being published again. Preserve linked financial/audit records and do not replace the saved printing description. Do not match/delete other tasks by title alone.
Why: both frontends now suppress these exact listings, but only a server change prevents other API consumers and emails from redistributing them. The API does not currently identify them as demo records.

4. Abandoned wallet funding: reconcile and expire unpaid checkouts.
Work: reconcile old pending Flutterwave/Paystack references against the provider. Credit successful payments once, retain genuinely pending transfers, and expire confirmed unpaid/abandoned checkouts using the provider’s expiry rules. Return a documented terminal status/reason so clients stop offering expired checkouts. Handle delayed webhooks idempotently and retain transaction history rather than deleting ledger entries.
Why: November checkouts are still shown as pending. A frontend cannot safely decide that a payment was never made; dismissing its local reminder does not settle or cancel it.

5. Financial records and receipts: select the correct entry and show accurate amounts.
Work: make JSON and PDF receipts resolve the intended transaction deterministically by role and purpose. A completed-task payout receipt must use escrow_release/taskerPayout, not an arbitrary platform_fee entry. Keep gross amount, platform fee and net payout consistent. Expose a meaningful payment source/channel; “system” is an internal provider, not the customer’s payment method. If balance snapshots are returned, they must belong to the account viewing the receipt and reflect the actual ledger movement; otherwise omit them.
Why: a ₦100 fee was presented as the receipt headline although the tasker received ₦900, with misleading payment-method and balance fields. Frontend receipt selection/display is corrected, but the API/PDF records also need consistency.

6. Mode switching and unexpected logouts: investigate production session failures.
Work: inspect slow/failed POST /api/auth/switch-mode and POST /api/auth/refresh requests. Confirm mobile responses include paired access/refresh credentials for the correct destination account and handle refresh rotation races without revoking a valid active session. Align server inactivity with seven inactive days, not daily logout; the current mobile server policy allows a 30-day refresh lifetime. Preserve explicit logout, security revocation and account boundaries.
Why: users reported mode-switch timeouts and daily sign-outs. Frontend race protection is added, but server timeouts/revocations cannot be corrected by the client.

7. Wallet payment return: verify the approved production callback patch.
Work: confirm app-started funding with X-Client-Platform: mobile and returnToApp: true adds return_to=app to the server-configured Flutterwave/Paystack callback. Check that reference parameters survive the redirect and that final verification uses the payment owner’s account. Keep ordinary web/older-client behaviour unchanged and never accept an arbitrary client-supplied callback URL.
Why: successful mobile payments were opening the web wallet, sometimes under a different browser account, and showing an unavailable status. The routing patch was previously applied; this is a production verification item, not a request to duplicate it.
