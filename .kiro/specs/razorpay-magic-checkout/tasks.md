# Tasks: Razorpay Magic Checkout for the website cart
## Done
- [x] 1. Eligibility and creator: `magic_checkout.py` (REQ-1, REQ-2)
- [x] 2. Order payload: `magic_order_fields`, optional `magic_line_items`, Standard payload unchanged (REQ-2.4)
- [x] 3. Cart call site and additive `checkoutVariant` (REQ-3.1)
- [x] 4. Browser: `magicCheckoutOptions`, `CartPage.tsx` (REQ-3.2)
- [x] 5. Tests: `tests/python/payments/test_razorpay_magic_checkout.py`; whole suite and release contracts pass
- [x] 6. Deploy through release automation with the flag OFF
- [x] 7. Live probe: one unpaid, non-chargeable Magic order accepted by Razorpay, readback includes `line_items_total`, `shipping_fee`, `cod_fee`
- [x] 8. Webhook dedup fail-closed and authenticated readback for authorized/pending (#3545, REQ-5.1, REQ-5.2)
- [x] 9. Strict invoice marking (#3550, REQ-5.3)
- [x] 10. Owner decisions G2 (all products ship) and G3 (Dashboard settings) confirmed 18 Dec 2026
- [x] 11. Flag enabled live for all 32 active products on `wecare-checkout` and `wecare-commerce` (REQ-7.1 partly)
## Open
- [ ] 12. G4: one owner-authorised purchase verified end to end (REQ-7.1)
- [ ] 13. T14: rotate the webhook signing secret in Razorpay and Secrets Manager (owner-deferred until project completion, REQ-8.2)
- [ ] 14. In-flight fixes:
  - [ ] 14a. Script loading: load the Razorpay script reliably before opening checkout (REQ-6.5)
  - [ ] 14b. `show_coupons: false` in the Magic options (REQ-6.4)
  - [ ] 14c. Resumed-order variant: report the variant for a resumed Magic order (REQ-3.3)
  - [ ] 14d. Check for unexpected shipping, COD or coupon on a Magic order and flag it (REQ-6.1)
  - [ ] 14e. Webhook permanent 4xx handling (REQ-5.4)
  - [ ] 14f. Store the Magic shipping address and phone on the order (REQ-6.2)
  - [ ] 14g. Handle `order.placed` and expired order events (REQ-6.3)
- [ ] 15. Process: append the id of any new product to `WEBSITE_MAGIC_CHECKOUT_PRODUCT_IDS` (REQ-7.4)
