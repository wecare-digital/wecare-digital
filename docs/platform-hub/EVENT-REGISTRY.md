# Business event registry

Machine-readable contract: `config/event-registry.json` (version 1.0.0). Validator: `node scripts/check_event_registry.mjs`. Tests: `node scripts/test_seo_contracts.mjs`.

This is a design contract. It changes no runtime behaviour. Each provider mapping carries `implemented: true|false` so the file shows what exists today and what does not.

## Rules

1. **Purchase is a captured Razorpay payment.** `payment_captured` is the ledger fact (verified webhook). `purchase` is its marketing projection, one per payment. An order created, an authorised payment, a failed payment or a visit to the success page is never a purchase.
2. **Refunds reconcile.** `refund` references the original `orderId` and `paymentId`, carries its own `refundId`, and its `dedupKey` is `refund:{refundId}`. Refunds for one payment must not sum to more than the captured amount. The original purchase is never deleted.
3. **One dedup key per event, reused everywhere.** Browser and server copies share it (`event_id` for Meta and OpenAI pixel, `id` for OpenAI CAPI, `transaction_id` for GA4 and Google Ads). The live key `purchase:<paymentAttemptId>` is kept.
4. **Money is integer minor units** (paise). Providers that want a decimal get it derived from paise, never from a float.
5. **No PII to ad providers or GA4.** Only SHA-256 hashes of normalised identifiers, and only with consent. The registry rejects fields such as `email`, `phone` and `name` in an event's required or optional lists.
6. **Mappings exist only where the provider documents the schema.** An empty mapping is intentional. The validator rejects an OpenAI event outside OpenAI's supported list, a Meta event outside its standard list, and a cart or page event mapped to a purchase event.
7. **Tracking never blocks payment.** Sends happen after the payment state is committed and retry from a queue.

## Events and provider mappings

`✓` mapped and implemented today. `○` mapped, not implemented. `–` no documented schema, so not mapped.

| Event | Source | GA4 | Google Ads | Meta | OpenAI Ads | Microsoft UET |
|---|---|---|---|---|---|---|
| `page_view` | browser | ○ `page_view` | – | ✓ `PageView` | ✓ `page_viewed` (GTM tag 36) | ○ automatic |
| `view_item` | browser | ○ `view_item` | – | ✓ `ViewContent` | ✓ `contents_viewed` | – |
| `search` | browser | ○ `search` | – | – | – | – |
| `generate_lead` | browser, server | ○ `generate_lead` | ○ lead conversion | ○ `Lead` | ○ `lead_created` | ○ goal |
| `contact_whatsapp` | browser, whatsapp | ○ custom event | – | ○ `Contact` | – | – |
| `qualified_lead` | workspace | ○ `qualify_lead` | ○ offline import | – | – | ○ offline import |
| `add_to_cart` | browser | ○ `add_to_cart` | – | ✓ `AddToCart` | ✓ `items_added` | – |
| `begin_checkout` | browser | ○ `begin_checkout` | – | ○ `InitiateCheckout` | ○ `checkout_started` | – |
| `payment_captured` | webhook | internal | internal | internal | internal | internal |
| `purchase` | webhook, browser | ○ `purchase` | ○ purchase conversion | ✓ `Purchase` (browser; server for Click-to-WhatsApp) | ✓ `order_created` (browser; server built, key not provisioned) | ○ revenue goal |
| `refund` | webhook | ○ `refund` | ○ adjustment | – | – | – |
| `subscription_started` | webhook | – | – | ○ `Subscribe` | ○ `subscription_created` | – |
| `subscription_renewed` | webhook | internal | internal | internal | internal | internal |
| `service_completed` | workspace | internal | internal | internal | internal | internal |

Not mapped, with reason: Meta, OpenAI and Microsoft document no refund event; no ad provider documents a renewal or fulfilment event; Meta and OpenAI have no site-search event.

## Envelope

Every event carries: `eventId`, `eventName`, `eventVersion`, `registryVersion`, `source`, `occurredAt` (the business time, e.g. capture time), `tenant`, `consent`, `dedupKey`, and a `processing` block. Commerce events add `currency`, `value`, `orderId`, `paymentId` (and `refundId` for refunds). `attribution` holds click and browser IDs (`gclid`, `gbraid`, `wbraid`, `msclkid`, `fbclid`, `fbp`, `fbc`, `ctwa_clid`, `oppref`, `obref`, UTMs, GA client and session IDs). Each ID goes only to the provider it belongs to.

## Processing and retry

Statuses: `pending`, `sent`, `partially_sent`, `failed_retryable`, `failed_permanent`, `suppressed_no_consent`, `not_mapped`.

Default retry: 6 attempts, exponential backoff from 30 s to 1 h with jitter, on network errors, 429 and 5xx. No retry on 400, 401, 403 or validation errors. Retries reuse `eventId` and `dedupKey`. OpenAI CAPI rejects events older than 7 days (and more than 10 minutes in the future), so the queue must mark an event `failed_permanent` before that. GA4 Measurement Protocol accepts up to 72 hours back. Check Google Ads, Meta and Microsoft windows when each sender is built.

## Changing the registry

Add an event or provider mapping by editing `config/event-registry.json`, bump `registryVersion` (minor for additions, major for a removed or re-meant field) and the event's `version` if its meaning changes, then run the two scripts above. Sources used for provider schemas: OpenAI Ads docs (`measurement-pixel`, `multiple-pixels`, `supported-events`, `conversions-api`), Google Analytics 4 recommended events, Meta standard events, and the repo's existing senders.
