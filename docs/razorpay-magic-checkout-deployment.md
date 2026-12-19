# Razorpay Magic Checkout: removed

Magic Checkout was removed on 18 Dec 2026 (owner decision). The website uses Razorpay
Standard Checkout (`https://checkout.razorpay.com/v1/checkout.js` modal) everywhere.

Two endpoints stay deployed and are kept in the repo:

- `amplify/functions/payments/razorpay-shipping-info/` (provisioned by `scripts/provision_razorpay_shipping_info.py`)
- `amplify/functions/payments/razorpay-abandoned-checkout/` (provisioned by `scripts/provision_abandoned_checkout.py`)

Payment attempts stored earlier with `checkoutVariant: "magic"` are Razorpay orders with the
same amount and verify and settle as Standard orders. They are never re-opened: the checkout
handler reads the field in `_magic_era_attempt` (with a `createdAt` fallback for attempts that
carry no marker) and refuses resume for them. Once a provider read-back proves such an order
unpaid, `_supersede_magic_era_attempt` releases the account slot so a fresh Standard order can
be created.
