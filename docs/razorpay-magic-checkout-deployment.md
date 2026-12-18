# Razorpay Magic Checkout: deployment report

Status: **LIVE for all 32 active products since 18 Dec 2026 (see Live enablement). Webhook hardening #3545 and #3550 is merged and deployed. The webhook signing secret was exposed in git history; owner-accepted risk, rotate after project completion (tracked). Open: G4, one owner-made purchase verified end to end.** No secret values appear in this document.

## Summary
- Website cart prepare can create a Razorpay Magic Checkout order (`line_items_total` + `line_items`, per https://razorpay.com/docs/payments/magic-checkout/web/) and tell the browser to pass `one_click_checkout: true`.
- Server-decided: `WEBSITE_MAGIC_CHECKOUT_ENABLED` must be exactly `true` AND the single cart product must be in `WEBSITE_MAGIC_CHECKOUT_PRODUCT_IDS`. Both unset today, so every checkout is Standard.
- One line item priced at the exact amount being charged, so `line_items_total == amount` and every existing amount check, the WD-PAY reference, snapshot hash, attempt, binding, verify-callback and webhook settlement are unchanged.
- No new AWS resources, routes, tables, IAM or secrets. Dues, top-ups, WhatsApp, Drop Docs, service requests, Vault, invoices and native apps are untouched (Standard only).

## Branch and files
Merged to `wecare.digital` (#3544, hardening #3545 and #3550).
- `amplify/functions/shared/lambda_utils/integrations/razorpay_orders.py`: `magic_order_fields`, optional `magic_line_items` on `create_order` (Standard payload byte-identical).
- `amplify/functions/shared/lambda_utils/ecommerce/magic_checkout.py` (new): flag, allowlist, `MagicOrderCreator`.
- `amplify/functions/ecommerce/checkout/handler.py`: cart call site uses the creator; additive `checkoutVariant`.
- `src/lib/razorpayCheckout.ts`: `one_click_checkout` option type, `magicCheckoutOptions`.
- `src/components/cart/CartPage.tsx`: spreads `magicCheckoutOptions(data.checkoutVariant)`.
- `tests/python/payments/test_razorpay_magic_checkout.py` (new, 33 tests).
- `.kiro/specs/razorpay-magic-checkout/{requirements,design,tasks}.md`, this report.
- Hardening: `amplify/functions/payments/razorpay-webhook/handler.py`, `tests/python/payments/test_razorpay_webhook_hardening.py`.

## Pre-deploy state (recorded 18 Dec 2026)
Production commit `acbb49c23`, Amplify jobs 1610-1614 SUCCEED. Live aliases: wecare-checkout v403, wecare-commerce v286, wecare-razorpay-webhook v348, wecare-payments-read v118, wecare-invoice-engine v370, wecare-secure-files v262, wecare-razorpay-abandoned-checkout v3. `$LATEST` == live CodeSha256 for all.

## Test results (local, actual)
| Gate | Result |
|---|---|
| `python -m pytest` (whole suite) | 150 passed (release); 161 passed after webhook hardening (re-run 2026-12-18) |
| `npm ci` + postinstall guards | pass |
| `npm run typecheck` | pass |
| `eslint` on changed TS files | pass |
| `python scripts/check_release_contracts.py` | exit 0 |
| `npm run build` | exit 0 (1,470 sitemap URLs, 0 failures) |

Live acceptance probe (non-chargeable): one unpaid ₹1 live order with Magic `line_items` was accepted, `order_UDVTR0GLlRazIM` (receipt `WD-MCPROBE-1797596259`, note `do-not-pay`). Readback includes `line_items_total`, `shipping_fee`, `cod_fee`. Key prefix verified `rzp_live_`.

## Security validation
- Prices never come from the browser; Magic line validated locally before any request; mismatch → Standard, nothing sent.
- **G1 (ACCEPTED RISK, owner decision 2026-12-18):** the webhook signing secret was exposed in git history; owner-accepted risk, rotate after project completion (tracked). Compensating control: the webhook re-verifies captures with the Razorpay API. Rotation must be coordinated (Razorpay Dashboard + Secrets Manager); not done automatically.
- API key pair: no history match found.
- Webhook hardening (`handler.py`, tests in `tests/python/payments/test_razorpay_webhook_hardening.py`, 11 tests; 7 fail on the old handler):
  - Dedup claim now FAILS CLOSED: a DynamoDB error answers 500 (Razorpay retries) instead of processing unguarded.
  - `payment.authorized`/`payment.pending` now store Razorpay's own entity after an authenticated readback; a different provider status writes nothing; an unreachable Razorpay answers 500.
  - Post-capture log-and-continue steps reviewed: only analytics (CTWA/OpenAI), phone lookup and contact lock swallow errors; settlement steps already mark the capture pending and re-raise. No change.
  - Operational note: while the dedup table is unavailable, webhooks return 500; the stale-attempt sweep and the signed-callback verifier still settle captures. Watch alert `WEBHOOK_DEDUP_UNAVAILABLE`.
- Deployment ran through release automation (role `wecare-release-automation-build`), not personal credentials.

## Live enablement gates
| Gate | State |
|---|---|
| G1 webhook secret rotated | **accepted risk; rotate after project completion (tracked)** |
| G2 owner lists physically shipped product ids (candidates: Partner Merchandise, Partner Kiosk) | open |
| G3 Dashboard: shipping free/none, COD off, promotion URLs empty, auto-fetch coupons off | open (owner) |
| G4 one owner-authorised purchase verified end to end | open |

## Enable (after gates)
```
# on BOTH wecare-checkout and wecare-commerce (merge into existing env, then publish + move live alias)
WEBSITE_MAGIC_CHECKOUT_ENABLED=true
WEBSITE_MAGIC_CHECKOUT_PRODUCT_IDS=<comma-separated productIds>
```

## Rollback
1. Primary: remove/empty `WEBSITE_MAGIC_CHECKOUT_ENABLED` or `WEBSITE_MAGIC_CHECKOUT_PRODUCT_IDS`; next prepare is Standard. In-flight Magic orders still settle through the unchanged path.
2. Code: move `live` aliases of the payment functions back to the pre-deploy versions above, or revert the PR. Never delete attempts, orders or invoices.

## Monitoring
CloudWatch Logs Insights on `/aws/lambda/wecare-checkout` and `/aws/lambda/wecare-commerce`: `magic_checkout_order_created`, `magic_checkout_fallback_standard`, `magic_checkout_eligibility_error`, plus the existing `website_checkout_prepare_failed` and payment-integrity metrics the release watch already reads.

## Known limitations
- Single-item carts only (the site allows one item, quantity 1).
- No shipping-info / promotion endpoints (shipping is free, COD and coupons do not exist).
- A resumed request key opens Standard options for an existing order (Razorpay accepts these for either order type).
- No product images in the catalogue; the brand mark is sent as `image_url`.

## Live enablement (18 Dec 2026)
Owner decisions: all products ship (G2); Dashboard shipping free, COD off, promotion URLs empty, auto-fetch coupons off (G3, owner confirmed); one-time flag change with the session's existing access authorised.
- `WEBSITE_MAGIC_CHECKOUT_ENABLED=true` and `WEBSITE_MAGIC_CHECKOUT_PRODUCT_IDS` = all 32 `active` ProductsTable ids, set on `wecare-checkout` (live 405 → 406) and `wecare-commerce` (live 288 → 289). Code unchanged (`$LATEST` CodeSha256 == live before publish); env readback verified.
- Release automation keeps these values: `deploy_all_lambdas.prepare_payment_environment` merges into the existing environment.
- A product added later is NOT eligible until its id is appended to `WEBSITE_MAGIC_CHECKOUT_PRODUCT_IDS`.
- Post-enable: checkout routes answer 401 without a session, service-prices 200, no errors in either log group.
- Rollback: `aws lambda update-alias --function-name wecare-checkout --name live --function-version 405` and `... wecare-commerce ... 288`.
- Open: G4, one owner-made purchase verified end to end; webhook secret rotation after the project (owner decision).

## Decision: Magic Checkout OFF (18 Dec 2026)
Owner: "if no benefit in Magic Checkout, apply normal checkout". Assessed no benefit for the current shop: address is already collected and validated before payment (Magic asks again), delivery is always free, no COD, no coupons, one item per order. Magic added failure points (PIN serviceability) without a gain.
- `WEBSITE_MAGIC_CHECKOUT_ENABLED` and `WEBSITE_MAGIC_CHECKOUT_PRODUCT_IDS` removed from `wecare-checkout` (live 410 → 411) and `wecare-commerce` (live 293 → 294). Code unchanged; every purchase uses Standard Checkout. Release automation keeps them removed (it merges into the existing environment).
- Do NOT roll aliases back to 405/288: those predate the legal-acceptance Decimal fix (#3551).
- Code stays in place and dormant. To turn it back on: set the flag to `true` and the product list on both functions, publish, move `live`.
- Shipping-info (`/razorpay-shipping-info`) and abandoned-cart (`/razorpay-abandoned-checkout`) endpoints stay deployed but unused; the Razorpay Dashboard Magic settings can be left or cleared.
