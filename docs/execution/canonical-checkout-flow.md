# Canonical website checkout flow

## One public pathname

All website payment journeys enter or return to `/checkout/`. A URL is a selection hint, not authority to charge or proof of payment. Keep the historical `/checkout/status/` and `/checkout/success/` pages as compatibility redirects only; no separate payment logic.

| Entry | Canonical path | Screen / handling |
| --- | --- | --- |
| Shop and catalog service (including Vault) | `/checkout/` | Shared server-priced cart review |
| Contribution | `/checkout/?contribute=1` | Select one contribution, replace unpaid local cart, consume selector; ordinary reviewed checkout |
| Catalog handoff | `/checkout/?basket=<token>` | Existing owner-bound basket claim, then server-priced review |
| Submit Request | `/checkout/#order=<number>` | Owner-checked existing-order service |
| Request Amendment | `/checkout/#order=<number>&service=request-amendment` | Owner-checked existing-order amendment |
| Outstanding dues | `/checkout/#due=<invoiceId>` | Original invoice review, collection disabled |
| Known payment attempt | `/checkout/?a=<attemptId>` | Authenticated payment status, receipt and verified same-order recovery |
| Unknown/interrupted payment | `/checkout/?active=1` | Authenticated customer-wide recovery; no new payment attempt |
| Legacy status/success with valid attempt | Redirect to `/checkout/?a=<attemptId>` | Same status screen |
| Invalid, missing legacy attempt, duplicate or conflicting selection | Redirect to `/checkout/?active=1` | Fail closed; never silently switch to cart |

`src/lib/checkoutRoute.ts` is the route selection authority. Review entry selectors (basket, contribution, approved QA product) remain subject to existing cart and server validation. Unknown analytics query parameters are not payment selectors. Auth return uses the existing allowlist, a single-use tab-local attempt hint and account recovery fallback; explicit new selections take precedence over stale status hints.

## Payment lifecycle

1. Identify the purpose and authenticate the customer. Verify resource ownership on the server.
2. Review a server-priced cart or existing order service. For dues, read the immutable original invoice rather than reprice a cart.
3. Acquire the customer-wide payment exclusion and reserve the attempt. For original invoices, share the native invoice collection interlock.
4. Create one provider order only after the durable POST right. Do not duplicate it on timeout, modal dismissal or failure.
5. Verify capture from the provider and the persisted account, currency, amount and order binding. Client success, callback signatures alone, and URL hints are not proof.
6. Finish the durable order/receipt or the original-invoice settlement. Vault and paid requests need their own verified fulfilment evidence. Preserve historical payment holds and unresolved captures.
7. Resume/status/recovery always check the original attempt/order; release the customer exclusion only when the relevant settlement and fulfilment evidence is complete.

## Current release boundary

Dues execution exists only as an isolated test runner; it is not a production HTTP or webhook rail. The production gate stays false. See [original-invoice dues](orders-response-website-dues.md) for the remaining ledger, receipt, refund, webhook, real provider test-mode and safe release gates. No real charges, secret rotation, historical reconciliation changes, Lambda promotion or retired link deletion are part of this route cleanup.

## Verification

Run `node scripts/check_checkout_routes.mjs` with the repository's Node 24 runtime. This standalone check exercises route selection and legacy fallbacks; it does not test browser navigation, server authorization or payment acceptance. Full CI restoration is deferred; this change does not delete or modify the existing minimal CI workflow. Validate the actual website build and isolated checkout journeys before any financial activation.
