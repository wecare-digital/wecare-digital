# Razorpay Magic Checkout tasks
## Done (merged and deployed)
- [x] Server-side eligibility and `MagicOrderCreator` (`magic_checkout.py`), #3544.
- [x] `magic_order_fields` and `magic_line_items` in `razorpay_orders.py`.
- [x] Checkout handler call site and additive `checkoutVariant`.
- [x] `razorpayCheckout.ts` option helper and `CartPage.tsx` spread.
- [x] Webhook hardening: dedup fail closed, authenticated readback for authorized/pending (#3545, #3550).
- [x] Live enablement for all 32 active products, 18 Dec 2026.
- [x] Deployment report: `docs/razorpay-magic-checkout-deployment.md`.
## In progress (parallel PR)
A separate PR is fixing these. Marked in progress here, not yet merged:
- [ ] (in progress) `magic-checkout.js` script.
- [ ] (in progress) Fee guard.
- [ ] (in progress) Address capture.
- [ ] (in progress) `show_coupons: false`.
- [ ] (in progress) Resume variant (resumed attempts report the right variant).
- [ ] (in progress) Dedup fail-closed in `webhook_dedup`.
- [ ] (in progress) Readback 4xx handling.
- [ ] (in progress) `order.placed` and `order.expired` events.
## Open
- [ ] G4: one owner-made purchase verified end to end.
- [ ] Rotate the webhook signing secret after project completion (owner-accepted risk, tracked).
- [ ] Append the id of any newly added product to `WEBSITE_MAGIC_CHECKOUT_PRODUCT_IDS`.
