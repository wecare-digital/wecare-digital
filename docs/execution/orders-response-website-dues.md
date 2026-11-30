# Orders Response and website-only Due

Owner requirement: insert **Response** and **Due** immediately above **Contribute**.
Response displays staff-published Submit Request updates for the selected owned order.
Due lists verified unpaid customer invoices, even for customers without paid orders.

## Current scope

- Customer authentication, permanent contact/UUID agreement, full country-qualified
  phone equality and a consistent invoice read are required. No phone-suffix scans.
- The new endpoint is a private, no-store read. It never creates a payment attempt,
  provider order, new invoice or WhatsApp message. An unverified invoice is not shown
  as payable.
- This is intentionally a draft, not a release-ready dues-payment implementation.
  The website's existing Razorpay Standard Checkout prepares catalogue/cart
  snapshots. An existing invoice is not a cart; routing it through the catalogue
  path would risk repricing, a second invoice or duplicate collection.

## Blocking acceptance criteria for Due payment

1. Add an authenticated, invoice-specific website checkout preparation action. Read
   the original invoice and verify exact INR paise, permanent owner, current unpaid
   status and collection sequence. The browser may review but must not set the price.
2. Reserve the original invoice's collection identity atomically, using the same
   invoice-collection guard as the existing native payment rail. Refuse an already
   live or ambiguous collection, and recover an ambiguous Razorpay order via its
   immutable receipt rather than create a second one.
3. Use the existing website Razorpay SDK and verified callback/webhook. Finalize
   against the original invoice and provider order; never run cart repricing or
   create a replacement invoice. Preserve tax totals, numbering and receipts.
4. Protect existing collection cancel/edit paths from a still-payable gateway order;
   reconcile any outstanding native request before accepting a website collection.
5. Prove ownership, double-click, two-tab, stale total, timeout, duplicate callback,
   webhook replay, paid/cancelled/refunded, and existing-native-attempt refusals in
   synthetic tests; prove a test-mode capture and invoice settlement end-to-end.
6. Publish compatible Lambda versions before frontend release; verify live aliases,
   IAM access and Amplify build. Do not test by charging an actual customer.

All new payments must complete on wecare.digital; no WhatsApp Review & Pay handoff.
Existing unrelated payment paths are not changed by this draft.

## Gated implementation — original-invoice transaction plans

The new `website_due_collection.py` module is an **offline transaction planner**, not an activated checkout rail. Its release constant is false and the HTTP review endpoint never executes its transaction plans or initiates a provider order. The frontend remains read-only and distinguishes an existing/ambiguous collection from the disabled payment feature, without exposing provider IDs.

- Reservation plans compare the server-owned invoice amount in exact paise, permanent owner, original invoice number/reference, original fields and sequence; require a first, ordinary manually issued invoice (created, not authorized or failed, no prior or special-fulfilment indicators). Historical/reissued, other entry points and ambiguous records need explicit review.
- The single transaction checks the contact snapshot, fences the original invoice, reserves the native `INVOICECOLLECT#` key, existing request and payment-reference namespaces, PaymentAttempt, and customer-wide slot. Legacy reference absence is checked in the same transaction. Any lost condition commits nothing.
- A separate one-way transaction plans the provider POST right and a second plans exact provider order/receipt, amount, currency and account-mode binding. After POST_STARTED a timeout is not permission to POST again.
- A capture settlement plan compares authenticated provider reads and the persisted order/attempt/account/reference binding. It claims the provider payment in the shared `PROVIDERPAYMENT#` namespace and updates the original invoice, collection and attempt atomically. No invoice or public order number is created. It preserves the number, original reference, price and tax components. A repeated transaction must lose its conditions; the eventual handler needs a durable idempotent status read rather than returning a new payment option.
- Native invoice updates/cancellation and claim deletion refuse the presence of the website fence, even if malformed. Until an approved reconciliation/release contract is implemented, the fence remains in place, including on settlement. Do not manually delete it.
- Offline CI includes an in-memory conditional-transaction evaluator. This verifies planned atomic conditions, not actual DynamoDB service behavior or provider acceptance.

**Still required before any activation:** implement authenticated prepare/resume/status/callback/webhook execution around these plans, explicitly route this distinct checkout mode away from generic cart/order creation, persist a verified capture even on a conditional settlement conflict, verify durable original-invoice download/refund handling and idempotent replay, allow the account slot to be superseded only after proven original-invoice settlement, test native/staff concurrent paths with real isolated DynamoDB, validate IAM and provider test mode. No production secret rotation, real charge, alias change or historical data repair is authorized by this source change. The earlier release gates above remain in force.
