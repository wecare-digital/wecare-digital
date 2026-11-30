# Customer payment exclusion and production acceptance Implementation Plan

> For agentic workers: use superpowers:executing-plans task-by-task. Do not enable payment initiation until the deployment and migration gate is verified.

**Goal:** Prevent concurrent website provider orders for one authenticated customer across Shop, Contribute, Vault, Submit Request and Request Amendment; recover an existing payment without changing the local basket.

**Architecture:** Reuse CommerceKeys conditional writes and strongly consistent PaymentAttempts reads. A customer slot is reserved before allocation; every provider POST requires a one-way CAS transition. Only a still-RESERVED slot may age out (the transition fences stale workers), or a locally proven pre-POST refusal may close it. Once POST_STARTED, no elapsed time, modal dismissal, missing attempt, negative lookup or locally failed status releases the slot. A verified fully captured and finalized attempt can be superseded by a fresh request. Native/staff payment rails are not in this website-only rollout.

**Tech stack:** Python Lambda, DynamoDB, existing Razorpay Standard Checkout, Next.js.

## Scope and gate
- [x] Account-wide reservation module and focused concurrency/failure tests.
- [x] Gate the shared cart and paid-request checkout create paths; authenticate cross-device discovery and route to the exact active checkout instead of associating it with a different local basket.
- [ ] Integration test the real shared engine, all five website purposes and lost/late responses. Run exact-head CI and synthetic browsers, including auth and no-storage.
- [x] Implement same-order recovery for ordinary cart (including contribution and Vault), requiring the immutable receipt and exact stored provider binding. Read original order/payments, settle verified capture, refuse authorized/incomplete results, and offer original-order options only on explicit retry.
- [ ] Verify recovery end-to-end in synthetic browser and provider test mode; verify durable invoice identity and Vault unlock.
- [ ] Reconcile all pre-slot provider orders/request keys and active staff/native invoice collection before activation. Audit 2026-11-30 snapshot found 2 paid attempt rows, both gateway bindings linked to paid attempts, one old request key had a reference but no gateway field and linked to a paid attempt. This was a point-in-time audit, not proof of absence of external orders.
- [ ] Establish an approved test-mode provider/account and fixture identity, exercise recovery, invoice download, paid request completion and private-file unlock; do not charge an actual customer.
- [ ] Design and implement outstanding dues through the original invoice collection reservation, amount/owner/sequence checks and original invoice settlement; leave existing Pay selected invoice disabled until that adapter passes acceptance.
- [ ] Audit obsolete customer copy and code only; preserve staff/native, OTP and historical settlement contracts.
- [ ] Deploy the exact verified commit using existing Lambda release process. Prevent mixed old/new initiation writers during cutover; verify live versions, then run production read-only smoke tests.

## Review focus
- Ambiguous create before attempt row exists: review/reconciliation, never another POST.
- Provider late authorization after local failure: existing order remains exclusive.
- Lost pre-POST worker: CAS on exact customer/attempt/phase fences it before another POST.
- Cross-purpose recovery must not clear the new basket or show parent invoice as attached service receipt.
- Existing paid and unbound request keys are not newly payable. A pre-migration order must be explicitly reconciled before release.

This is a draft implementation, not a production-ready release. No blanket time-to-live on provider-started slots. No live charge or fake authentication.

## Follow-up production audit — 2026-11-30

- Read all 58 orders returned by the connected Razorpay live-account order list (one complete page). Seven had the website engine's attempt/customer/snapshot note signature: five paid, two created with no attempted payments. Both created orders had a positive amount due and no matching consistent read of their PaymentAttempts, GATEWAYORDER, or PAYREF rows. Provider notes alone cannot reconstruct a trusted customer or immutable snapshot. Do not expire, delete, refund, recreate or grant access based on notes. Operations must reconcile the two orphaned gateway orders and historical paid lineage with the retained authoritative records/provider support before live cutover; an old date or a negative payment lookup does not prove an order is unpayable.
- Retained DynamoDB records: two paid attempts, two bound provider orders each independently read as paid with one matching captured payment; two invoice rows, both paid/captured; one invoice collection marker. These are point-in-time reads, not a traffic fence. Never infer global absence of an outstanding provider order from an empty DynamoDB query.
- AWS secret metadata under wecare/razorpay lists only live API credentials and webhook verification secret. No approved isolated test-mode credentials were identified. Browser fixtures and offline tests are synthetic; no production customer funds, messages, or OTPs were used.
- Appointment patient group now opts into shared form styling. Paid request focus outline has a deterministic 2px cue; no accessibility assertions removed. Added a two-context recovery fixture covering duplicate prepare refusal, pending response, original provider order retry, immutable price, capture, unrelated local basket preservation and synthetic invoice download.
- The customer slot remains held during paid request saving, until durable website completion is stamped. F004/F005 recheck refuses an incomplete provider response or authorization; stored bound cart retries go to explicit recovery instead of returning stale modal options.
- Dues remains disabled. Current invoice-engine cancellation releases the native collection claim after voiding and advancing the sequence; the website adapter must change the cancel/edit transaction to prevent releasing/repricing any still-payable website order, and preserve the original invoice reference/amount/number across callback and webhook. There are no unpaid invoices in the snapshot. Do not enable collection via cart repricing or assume invoice absence is payment acceptance.
