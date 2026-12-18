# Razorpay Magic Checkout design
## Components
- `amplify/functions/shared/lambda_utils/ecommerce/magic_checkout.py`: `enabled()`, `eligible_products()`, `magic_line()` (never raises, returns None when ineligible), and `MagicOrderCreator`, which wraps `create_order` with the same keyword signature and records `variant = "magic"` only when this request created a Magic order.
- `amplify/functions/shared/lambda_utils/integrations/razorpay_orders.py`: `magic_order_fields(line_items, amount_paise)` validates locally (text fields, positive integer paise, `offer_price <= price`, total equals amount) and raises `RazorpayCreateNotStarted` before any request. `create_order` takes optional `magic_line_items`; the Standard payload is byte-identical.
- `amplify/functions/ecommerce/checkout/handler.py` (cart prepare): builds the creator from `magic_line(snapshot, website_invoice_lines)` and passes it as `create_order`. The response gains `checkoutVariant` only when the creator reports `magic`.
- `src/lib/razorpayCheckout.ts`: `magicCheckoutOptions(checkoutVariant)` returns `{ one_click_checkout: true }` for the exact string `magic`, otherwise `{}`.
- `src/components/cart/CartPage.tsx`: spreads `magicCheckoutOptions(data.checkoutVariant)` into the Razorpay options.
- `amplify/functions/payments/razorpay-webhook/handler.py`: dedup fail closed and authenticated readback for authorized/pending events.
## Flow
1. Prepare freezes the snapshot and quote, then calls the creator with the exact amount.
2. Eligible: one line (`sku`, `variant_id`, `name`, `description`, `image_url`, price = offer_price = amount, quantity 1) is validated and sent. Not eligible or invalid: Standard.
3. The browser opens Checkout with or without `one_click_checkout`. A resumed attempt reports no variant and opens Standard options, which Razorpay accepts for either order type.
4. Verify-callback and webhook settle against the same frozen quote.
## Monitoring and rollback
Log events: `magic_checkout_order_created`, `magic_checkout_fallback_standard`, `magic_checkout_eligibility_error`. Rollback: empty the flag or product list, or move the `live` aliases of `wecare-checkout` and `wecare-commerce` back. See `docs/razorpay-magic-checkout-deployment.md`.
## Tests
`tests/python/payments/test_razorpay_magic_checkout.py` and `tests/python/payments/test_razorpay_webhook_hardening.py`.
