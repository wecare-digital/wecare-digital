# Razorpay Magic Checkout: removed

Magic Checkout was removed on 18 Dec 2026 (owner decision). The website uses Razorpay
Standard Checkout (`https://checkout.razorpay.com/v1/checkout.js` modal) everywhere.

Two endpoints stay deployed and are kept in the repo:

- `amplify/functions/payments/razorpay-shipping-info/` (provisioned by `scripts/provision_razorpay_shipping_info.py`)
- `amplify/functions/payments/razorpay-abandoned-checkout/` (provisioned by `scripts/provision_abandoned_checkout.py`)

Payment attempts stored earlier with `checkoutVariant: "magic"` are ordinary Razorpay orders
with the same amount. They resume, verify and settle as Standard orders; nothing reads the field.
