# Captured-payment conversions reconciler

Code: `amplify/functions/integrations/platform-hub/ph_conversions.py`. Tools (hub, `extra_services`): `conversions_reconcile_dry_run` (READ) and `conversions_send` (WRITE, approval, idempotency key, dry-run default, not `ai_exposed`). Tests: `tests/python/platform_hub/test_platform_hub_conversions.py`. Probe: `scripts/conversions_reconcile_probe.py`. No payment Lambda is touched.

## How it decides
1. Read CAPTURED Razorpay payments for a window of at most 7 days (read-only, `RazorpayAdapter`).
2. Join `notes.referenceId` to the payment-attempt row (`referenceId-index`). Refuse when the row is missing or ambiguous, when `providerOrderId` differs from the payment's `order_id`, or when `notes.paymentAttemptId` disagrees.
3. The browser event id is `purchase:<paymentAttemptId>` (`src/lib/metaPixel.ts` `trackMetaPurchase`, `src/lib/openaiPixel.ts`). It is derived, so it needs no storage. The same value is the dedup key everywhere: OpenAI `id`, Meta `event_id`, GA4 and Google Ads `transaction_id`/`orderId`.
4. Consent comes only from `attempt.adConsent = {v, status, ts}` (the shape `src/lib/consent.ts` keeps in localStorage). Anything other than a current-version `granted` with a past timestamp builds no payload for any platform.
5. Per platform: required identifiers, platform age limit, local validation, dedup against the ledger, credential check. Decisions: `would_send`, `suppressed_no_consent`, `missing_required_identifier`, `too_old`, `invalid_payload`, `skipped_duplicate`, `blocked_no_ledger`, `not_configured`.

| Platform | Payload | Identifiers (hashed) | Needs besides consent | Validate-only |
|---|---|---|---|---|
| OpenAI CAPI | `order_created`, id `purchase:<attempt>` | email, phone (SHA-256, digits-only phone) | key in `wecare/openai-conversions-api` | `validate_only: true` |
| Meta CAPI | `Purchase`, `event_id` | `em`, `ph`, `fbp`, `fbc` | token + dataset id (`META_CAPI_DATASET_ID`) | `test_event_code` (sandbox only for an active Test Events code) |
| Google Ads | ClickConversion, `orderId` | `hashedEmail` (gmail dots removed), `hashedPhoneNumber` (E.164 hashed with `+`) | owner OAuth, conversion action | `validateOnly` (payload preview only: not called from here) |
| GA4 MP | `purchase`, `transaction_id` | none (no PII) | `ga_client_id`, measurement id + API secret | `/debug/mp/collect` |
| Microsoft | offline conversion | none | `msclkid`, UET goal name, credentials | none used |

## Blockers found (24 Dec 2026)
- **Consent is not stored server-side.** It lives only in browser localStorage. `PaymentAttemptsTable` rows have no `adConsent` (0 of 4 rows). Every payment is therefore `suppressed_no_consent`, by design.
- **Click and browser ids are not stored**: no `gclid`, `msclkid`, `fbp`, `fbc`, `oppref`, `ga_client_id` or user agent on any attempt row. GA4 and Microsoft can never be eligible until they are, and Meta and OpenAI rely on hashed email/phone only.
- **Meta dataset mismatch.** The browser pixel is `3411484995761247`; `META.datasetId` in `src/config/analytics.ts` is `4554612361454941`. Both exist and answer to the system-user token. Meta deduplicates inside one dataset, so server events sent to the second id will not deduplicate against the browser Pixel. Decide which id receives server events before enabling sends (the reconciler reads it from `META_CAPI_DATASET_ID`, no default).
- **Meta has no validate-only flag.** `test_event_code` is a sandbox only for an active Test Events session. An inactive code returns `events_received: 1` with a warning.

## Ledger (design only, nothing created)
One conditional-put item per (platform, event id) in the existing `stack-wecare-digital-SystemEventTable` (partition key `id`, TTL disabled): `id = CONVLEDGER#<platform>#<sha256(event_id)[:32]>`, `paymentRef`, `status` (`claimed|sent|failed`), `idempotencyKey`, `httpStatus`, `updatedAt`. Same event id with another payment is `event_id_conflict`. A dedicated table is the alternative.

## Owner actions
See the PR body. Writes of consent, click ids and `adConsent` belong to the checkout path, which this change does not touch.
