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

## Isolated execution runner (test mode only)

`website_due_execution.TestExecution` now executes the original-invoice reservation, single POST fence, exact receipt recovery, gateway binding and settlement plans. `razorpay_due_test.TestProvider` pins one test-only credential pair, refuses live credentials and redirects, and performs authenticated reads without repeating a POST. Neither module is wired to production HTTP or webhook handlers.

An approved acceptance harness must supply distinct dedicated `wecare-dues-test-*` table names, isolated DynamoDB resources and client, fixture owners, and the pinned test provider. The name check is defense in depth, **not** proof of IAM or account isolation. Do not connect these to production resources or supply secret values through source, chat, or logs.

The runner keeps the exact original receipt and stored attempt. Lost reservation/fence/POST/binding responses cannot create a second provider order. It returns payment options only for a fully unpaid bound order with complete payment-list evidence, and requires an independently read capture after a verified callback. A durable `DUECAPTURE#` evidence row survives settlement failure. Paid status requires the original invoice, original attempt, provider payment claim and capture evidence to agree; repeated callbacks are read-only. The customer slot remains held until ledger/receipt/refund and release contracts are implemented.

Synthetic regression coverage is in `test_website_due_collection.py`, already included in the offline CI dues step. This is not live or even actual provider test-mode acceptance. The separate test environment, test-mode capture, dedicated webhook and authenticated website integration, payment ledger, original receipt download and refund behavior, and verified safe customer-slot release remain activation gates. Do not set the production feature flag or replace live credentials to run this test.


## Atomic financial completion and receipt recovery (isolated execution)

The isolated runner now requires six distinct `wecare-dues-test-*` stores (invoices, commerce keys, attempts, contacts, payment ledger and invoice assets) plus a trusted receipt-object proof callback. Its capture settlement transaction commits the original invoice, original attempt, provider-payment claim, collection state and captured PaymentsTable ledger together. It checks the separately persisted verified capture evidence and rejects conflicting or refunded/disputed ledger state. Provider errors never release the payment lock.

The invoice renderer performs consistent reads and stamps the paid rendition and its S3 object metadata with the exact dues attempt and payment IDs. A preview created in the same second as capture is not receipt proof. `finish_receipt` requires the existing private paid asset (including a trusted object/metadata check), the exact original invoice and capture/ledger claims, fresh unrefunded provider readback and the exact dues slot. It atomically records the receipt identity on the original attempt and deletes only that slot. The invoice fence and financial claims remain; the historical multi-order hold is never released by this path. The isolated `download_receipt` signs only the resulting owner-checked asset; its signer must issue a short-lived private HTTPS grant.

`recover_capture` is the isolated webhook-style entry: it independently reads and binds the original receipt after an ambiguous POST, verifies the exact captured payment, and never creates an order. A failed-payment webhook is fenced from changing the protected original invoice, including a concurrent collection that was not visible in the reference index.

This is not a production webhook/HTTP integration. The source initiation gate remains false, the runner rejects live credentials and production stores, and no production Lambda or receipt-signing permissions were granted here. Before activation, wire the authenticated dedicated payment and callback endpoints, capture/recovery worker, exact invoice download signer and approved refund workflow; test them with actual isolated DynamoDB, S3 and Razorpay test credentials. Verify transaction conditions, IAM and the object metadata; prove no conflicting/stale/foreign/authorized/refunded payment can settle or release the slot, including replay and a lost transaction response. CI restoration remains deferred; this change does not modify workflows.


## Dedicated HTTP and webhook integration (source gated, not activated)

The checkout handler now has dedicated authenticated original-invoice prepare, resume, status, verify and complete actions. The review screen exposes a payable option only when both server eligibility and the hard release gate allow it. Existing due holds recover to the same invoice; historical holds remain review-only. The payment.captured webhook recognizes the dedicated persisted collection mode, re-reads provider entities, and recovers without another POST. Original-invoice receipt grants use the same customer-invoice signer with exact invoice and contact ownership and persisted receipt entitlement. No new cart or order number is created.

**The hard source gate is still false.** The live adapter is not an acceptance result. The isolated runner and pinned test credentials must be used for real test-mode execution; do not change the production gate or replace the live account to perform tests.

Remaining deployment checks:
- Validate actual DynamoDB transaction/consistent-read privileges for the six exact stores and the existing invoice renderer invocation, and S3 HeadObject on the private invoice prefix. Confirm the correct versions of commerce, checkout, invoice engine, customer invoice and webhook functions before enabling. Do not widen policies or use wildcard grants as a workaround.
- The customer-invoice signing role needs exact projected GetItem access to the original invoice and its owning contact in addition to the existing private invoice-asset/read-sign contract. Compare the two projections in the handler against the deployed role; no new IAM grant is made by this PR.
- Prove the approved invoice-only refund/reconciliation procedure. Current order-linked staff refund initiation must not be repurposed by fabricating a new internal order. Confirm verified refund webhook updates, refusal of released receipt grants when appropriate, replay, and provider/account evidence.
- Run the full isolated journey matrix (cart, attached requests, amendment, Drop Docs, dues, auth, recovery, multiple tabs, lost create responses, failure, capture, replay, paid receipt and lock release) against the actual provider test account and isolated stores. Reconcile protected historical payments before any release. Verify exact packaged hashes and compatible alias rollout. Keep production disabled until this evidence is approved.
- CI restoration remains deferred as instructed. Existing minimal CI is not payment acceptance. No actual payment, refund, secret rotation, alias promotion or gate change was made for this change.


## Versioned live release and recovery correction (2026-12-01)

The source release contract from #2733 separates `WEBSITE_DUES_ENABLED=DUE-website-v1` (recovery, verified capture and receipt) from `WEBSITE_DUES_INITIATION_ENABLED=DUE-website-v1` (new provider order and payable options). Keep recovery enabled when rolling back initiation. Preserve all F003 flags and existing merchant/account configuration. Do not create a live payment as an acceptance fixture.

This follow-up adds a no-create provider recheck to the authenticated status action and the existing scheduled webhook worker. It recovers a POST_STARTED receipt or BOUND capture without acquiring a new POST right. Atomic settlement leaves a durable due-receipt marker; the paid sweep handles dues before generic invoice existence checks. Release checks the exact paid asset and captured ledger and records completion with the conditional customer slot deletion. Concurrent refund/dispute changes cause settlement or release to fail closed. The created-status sweep filters only due POST_STARTED candidates, not ordinary created attempts. Historic protected holds are outside this release.

The customer invoice role's canonical provisioner adds three exact GetItem attribute projections matching the due download handler. No additional Scan, Query, mutation, secret, or object-write access. IAM simulations are not a substitute for the actual projected-read runtime preflight.

Standalone regression: `PYTHONPATH=<extracted-reviewed-checkout-package> python -m pytest -q scripts/acceptance/test_dues_release.py` with synthetic fixtures and no provider or AWS credentials. The earlier removed suite has been adapted for the six-store ledger and receipt contract without restoring CI. Before any initiation enablement require successful exact-package acceptance, compatible aliases, provider read-only preflight, projected signer reads, original invoice authorization and safe rollback verification. Historical captured payments and migration holds cannot be released by this code. Preserve staff refund verification and escalate any invoice-only refund case lacking evidence; never invent an internal order.
