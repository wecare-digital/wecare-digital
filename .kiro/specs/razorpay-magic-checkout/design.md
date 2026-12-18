# Design: Razorpay Magic Checkout for the website cart
## Components
| Component | File | Role |
|---|---|---|
| Eligibility and creator | `amplify/functions/shared/lambda_utils/ecommerce/magic_checkout.py` | `enabled()`, `eligible_products()`, `magic_line()` (never raises), `MagicOrderCreator` |
| Order payload | `amplify/functions/shared/lambda_utils/integrations/razorpay_orders.py` | `magic_order_fields` (pure, local validation), optional `magic_line_items` on `create_order` |
| Cart call site | `amplify/functions/ecommerce/checkout/handler.py` (`magic_checkout.MagicOrderCreator(...)` near line 2785, `checkoutVariant` near 2969) | Passes the creator as `create_order`; adds the variant to the response |
| Browser | `src/lib/razorpayCheckout.ts` (`magicCheckoutOptions`), `src/components/cart/CartPage.tsx` | Spreads `{one_click_checkout: true}` only for `checkoutVariant === "magic"` |
| Webhook | `amplify/functions/payments/razorpay-webhook/handler.py` | Dedup claim, readback, settlement |
| Tests | `tests/python/payments/test_razorpay_magic_checkout.py`, `test_razorpay_webhook_hardening.py`, `test_razorpay_webhook_gaps.py` | Offline, no network, no real secret |
| Runbook | `docs/razorpay-magic-checkout-deployment.md` | Deployment, gates, rollback |
## Data flow
```
CartPage ──prepare──► wecare-checkout / wecare-commerce
   frozen snapshot, quote, WD-PAY reference, payment attempt (unchanged)
   magic_line(snapshot, invoice_lines)   flag + one line + qty 1 + product allow-list
   MagicOrderCreator(amount_paise, receipt, notes)
        ├─ line valid ─► create_order(..., magic_line_items=[one line, price = offer_price = amount])
        │                variant = "magic"
        └─ no line / invalid ─► create_order(...) Standard, variant = ""
   response: existing body (+ checkoutVariant "magic" when set)
CartPage opens Razorpay with ...magicCheckoutOptions(checkoutVariant)
Razorpay ──signed callback / webhook──► existing verify and settlement
```
Single line at the charged amount (GST, Express, Delight and fees included) keeps
`line_items_total == amount`, so every amount comparison uses the same frozen quote.
## Error handling
- Eligibility error: logged as `magic_checkout_eligibility_error`, Standard order.
- Invalid line: `RazorpayCreateNotStarted` is raised before any request, Standard fallback, `magic_checkout_fallback_standard`.
- Magic create fails after a request is sent: the existing create-failure path applies. No second order is created in the same call.
- Resumed request key: no create call, so no variant, Standard options. Razorpay accepts these for either order type (known limitation, open fix).
- Webhook dedup unavailable: 500 and retry. The stale-attempt sweep and the signed-callback verifier still settle captures. Watch alert `WEBHOOK_DEDUP_UNAVAILABLE`.
- Webhook readback: provider status mismatch writes nothing. Unreachable provider answers 500.
- Permanent client errors on the webhook: to answer 4xx (open item).
## Security
- Server-authoritative: price, eligibility and variant come from the server. The browser only reads the variant.
- Fail closed: any value other than exact `true` is OFF.
- Paid-protected data is untouched by this feature. Rollback never deletes attempts, orders or invoices.
- Webhook signing secret: a known exposure is an owner-accepted risk with rotation deferred (T14). Compensating control: the webhook re-verifies captures with the Razorpay API. Rotation needs the Razorpay Dashboard and Secrets Manager changed together.
- API key pair: no history match found. Live key prefix verified.
- Deployment through release automation, not personal credentials.
- Dashboard (owner-confirmed, G3): shipping free, COD off, promotion URLs empty, auto-fetch coupons off.
## Monitoring
Logs Insights on `/aws/lambda/wecare-checkout` and `/aws/lambda/wecare-commerce`: `magic_checkout_order_created`, `magic_checkout_fallback_standard`, `magic_checkout_eligibility_error`, `website_checkout_prepare_failed`.
## Rollback
1. Empty `WEBSITE_MAGIC_CHECKOUT_ENABLED` or `WEBSITE_MAGIC_CHECKOUT_PRODUCT_IDS` on both functions. The next prepare is Standard.
2. Code: move the `live` aliases back to the recorded pre-change versions, or revert the PR.
## Known limitations
- Single-item carts only.
- No shipping-info or promotion endpoints.
- No product images in the catalogue; the brand mark is sent as `image_url`.
