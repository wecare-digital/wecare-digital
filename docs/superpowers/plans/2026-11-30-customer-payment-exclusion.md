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
