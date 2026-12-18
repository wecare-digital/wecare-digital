# Razorpay Magic Checkout: deployment report

Status: **code deployed with the flag OFF** (#3544, live wecare-checkout v404 / wecare-commerce v287 contain it). G1 is an owner-accepted, time-boxed risk (rotation after the project). Live enablement waits on owner inputs G2-G4. No secret values appear in this document.

## Summary
- Website cart prepare can create a Razorpay Magic Checkout order (`line_items_total` + `line_items`, per https://razorpay.com/docs/payments/magic-checkout/web/) and tell the browser to pass `one_click_checkout: true`.
- Server-decided: `WEBSITE_MAGIC_CHECKOUT_ENABLED` must be exactly `true` AND the single cart product must be in `WEBSITE_MAGIC_CHECKOUT_PRODUCT_IDS`. Both unset today, so every checkout is Standard.
- One line item priced at the exact amount being charged, so `line_items_total == amount` and every existing amount check, the WD-PAY reference, snapshot hash, attempt, binding, verify-callback and webhook settlement are unchanged.
- No new AWS resources, routes, tables, IAM or secrets. Dues, top-ups, WhatsApp, Drop Docs, service requests, Vault, invoices and native apps are untouched (Standard only).

## Branch and files
Branch `feature/razorpay-magic-checkout`.
- `amplify/functions/shared/lambda_utils/integrations/razorpay_orders.py`: `magic_order_fields`, optional `magic_line_items` on `create_order` (Standard payload byte-identical).
- `amplify/functions/shared/lambda_utils/ecommerce/magic_checkout.py` (new): flag, allowlist, `MagicOrderCreator`.
- `amplify/functions/ecommerce/checkout/handler.py`: cart call site uses the creator; additive `checkoutVariant`.
- `src/lib/razorpayCheckout.ts`: `one_click_checkout` option type, `magicCheckoutOptions`.
- `src/components/cart/CartPage.tsx`: spreads `magicCheckoutOptions(data.checkoutVariant)`.
- `tests/python/payments/test_razorpay_magic_checkout.py` (new, 33 tests).
- `.kiro/specs/razorpay-magic-checkout/{requirements,design,tasks}.md`, this report.

## Pre-deploy state (recorded 18 Dec 2026)
Production commit `acbb49c23`, Amplify jobs 1610-1614 SUCCEED. Live aliases: wecare-checkout v403, wecare-commerce v286, wecare-razorpay-webhook v348, wecare-payments-read v118, wecare-invoice-engine v370, wecare-secure-files v262, wecare-razorpay-abandoned-checkout v3. `$LATEST` == live CodeSha256 for all.

## Test results (local, actual)
| Gate | Result |
|---|---|
| `python -m pytest` (whole suite) | 150 passed |
| `npm ci` + postinstall guards | pass |
| `npm run typecheck` | pass |
| `eslint` on changed TS files | pass |
| `python scripts/check_release_contracts.py` | exit 0 |
| `npm run build` | exit 0 (1,470 sitemap URLs, 0 failures) |

Live acceptance probe (non-chargeable): one unpaid ₹1 live order with Magic `line_items` was accepted, `order_UDVTR0GLlRazIM` (receipt `WD-MCPROBE-1797596259`, note `do-not-pay`). Readback includes `line_items_total`, `shipping_fee`, `cod_fee`. Key prefix verified `rzp_live_`.

## Security validation
- Prices never come from the browser; Magic line validated locally before any request; mismatch → Standard, nothing sent.
- **G1 owner-accepted risk (18 Dec 2026), rotate after project completion:** the active `wecare/razorpay-webhook` signing secret equals a value committed to public git history (commits `92097f8c7`, `8f4329dd1`, `385efe84f`, `fb838fb18`, Jan-Feb 2026); never rotated (last changed 2026-10-01). Compensating control: the webhook re-verifies captures with the Razorpay API. Rotation must be coordinated (Razorpay Dashboard + Secrets Manager); not done automatically.
- API key pair: no history match found.
- Webhook hardening (follow-up PR): the dedup claim now fails CLOSED for the Razorpay webhook (`LeaseClaim.degraded` → HTTP 500, Razorpay retries; bool-form callers unchanged). `payment.authorized` / `payment.pending` now store Razorpay's own `GET /payments/{id}` record and write nothing when the provider status has moved on (a late `pending` can no longer overwrite a captured payment); unreachable Razorpay → 500. Post-capture log-and-continue steps were reviewed and left: they cover analytics and contact lookups only; settlement steps already re-raise. Tests: `tests/python/payments/test_razorpay_webhook_hardening.py` (21, of which 18 fail on the previous code).
- Deployment ran through release automation (role `wecare-release-automation-build`), not personal credentials.

## Live enablement gates
| Gate | State |
|---|---|
| G1 webhook secret rotated | owner-accepted risk; rotate after project (Dashboard + Secrets Manager together) |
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
