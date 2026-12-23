# Conversion core (`ph_conversions.py`)
Pure, dependency-injected module in `amplify/functions/integrations/platform-hub/`. It adds no Lambda handler, IAM or deploy change and sends nothing by itself. Tools register only when `build_gateway(..., extra_services=True)`.

| Tool | Risk | Purpose |
|---|---|---|
| `conversion_validate_event` | read | Validate the envelope, evaluate consent and duplicate state, preview each destination payload (hashes only). `server_validate` calls OpenAI `validate_only` and the GA4 debug endpoint; nothing is stored. |
| `conversion_attribution_report` | read | Revenue and last-touch attribution from Razorpay payments with status `captured` only, net of refunds. Failed, authorized, created and fully refunded payments are listed under `excluded`. |
| `conversion_reconcile_captured` | read | Platform-claimed conversions against captured payments. Gap types: `claim_without_payment`, `claim_on_non_captured_payment`, `claim_includes_refunded_amount`, `amount_mismatch`, `duplicate_claim`, `captured_not_claimed`. |
| `conversion_send` | write | Signed one-use approval, writes enabled, `dry_run` default true, consent per destination, `test_mode` for validate/debug/`test_event_code`. |

## Rules
- Event id: `<eventName>:<businessKey>`; purchase keeps `purchase:<paymentAttemptId>`, refund is `refund:<refundId>`. The browser pixel and the server use the same string (`event_id` Meta, `id` OpenAI, `transaction_id` GA4 purchase, `orderId` Google Ads).
- Consent: Consent Mode v2 keys (`advertising`/`analytics` shorthand accepted). GA4 needs `analytics_storage`; OpenAI, Meta, Google Ads, Microsoft need `ad_storage` and `ad_user_data`. Only the exact string `granted` allows; unknown is denied. Reasons are `consent_denied:<key>` / `consent_unknown:<key>`.
- Idempotency: claim (15 min) then commit (8 days) per `destination#eventId`; a failed or test send releases the claim. `DynamoIdempotencyStore` is a conditional put on `pk = conv#...` in the table passed as `nonce_table` (same `pk`/`expiresAt` shape as approvals). Without a table the store is per-container memory, which is safe for dry runs but not durable.
- Hashing: SHA-256 of trimmed lowercase email (Google Ads also drops dots in gmail/googlemail local parts); phone digits with country code (default 91) and no `+` for Meta/OpenAI, E.164 with `+` for Google Ads; GA4 receives no identifiers.
- Purchase and refund sends need a verified Razorpay payment (`captured`, same amount and currency; refund needs `amount_refunded >= value`), read through the injected `RazorpayAdapter.list_payments`.
- Click ids: `gclid > gbraid > wbraid > msclkid > ctwa_clid > fbclid > oppref` decides the platform; Google Ads takes exactly one of gclid/gbraid/wbraid.

## Live vs format-only
Live (behind approval): OpenAI CAPI, GA4 Measurement Protocol, Meta CAPI. Format-only: Google Ads `uploadClickConversions` (needs developer token, OAuth, customer and conversion action ids) and Microsoft offline conversions (OAuth, see SETUP-MICROSOFT.md). The `google_ads` and `microsoft` destinations return `format_only` and make no HTTP call.

## Owner blockers
1. `wecare/openai-conversions-api` `{"api_key"}` is absent in Secrets Manager (probed read-only). OpenAI sends fail with a clear error until the owner creates it.
2. `wecare/ga4/measurement-protocol` `{"measurement_id","api_secret"}` does not exist; create the API secret in GA4 Admin > Data streams.
3. The MCP mount leaves `extra_services` off and its role has no read access to these secrets or the table; granting that is an IAM change for the owner.
4. Google Ads developer token / OAuth and Microsoft OAuth are not provisioned.
5. Consent capture (#4082 banner) must populate the envelope `consent` for server events; until then every ad destination is suppressed.
