# Requirements: Razorpay Magic Checkout for the website cart
## Introduction
The website cart can open Razorpay Magic Checkout (one-click checkout with saved address and
phone) instead of Standard Checkout. The server decides per prepare request. The charged amount,
the WD-PAY reference, the payment attempt, the verify-callback and the webhook settlement are the
same as Standard. Magic is controlled by two Lambda environment variables and can be turned off
without a deploy. No secret value appears in this spec.
## Glossary
- **Magic order**: a Razorpay order created with `line_items_total` and `line_items`.
- **Standard order**: the existing order payload, byte-identical to before this feature.
- **Eligible cart**: a frozen snapshot with exactly one line, quantity 1, whose `productId` is in
  `WEBSITE_MAGIC_CHECKOUT_PRODUCT_IDS`.
- **Paid-protected data**: paid orders, captured payments, paid invoices and their Vault files.
## Requirement 1: server-decided eligibility (REQ-1)
1. REQ-1.1 WHEN `WEBSITE_MAGIC_CHECKOUT_ENABLED` is not exactly `true` THEN the system SHALL create a Standard order.
2. REQ-1.2 WHEN `WEBSITE_MAGIC_CHECKOUT_PRODUCT_IDS` is empty or the cart product is not listed THEN the system SHALL create a Standard order.
3. REQ-1.3 WHEN the cart does not have exactly one line of quantity 1 THEN the system SHALL create a Standard order.
4. REQ-1.4 The system SHALL read both variables on every prepare, so a configuration change applies to the next request without a frontend rebuild.
5. REQ-1.5 IF eligibility evaluation raises THEN the system SHALL log `magic_checkout_eligibility_error` and create a Standard order.
6. REQ-1.6 The browser SHALL NOT decide the variant.
## Requirement 2: order payload and amount integrity (REQ-2)
1. REQ-2.1 WHEN a cart is eligible THEN the system SHALL send one line item priced at the exact amount being charged, so `line_items_total` equals `amount`.
2. REQ-2.2 Prices SHALL come from the frozen server quote, never from the browser.
3. REQ-2.3 The system SHALL validate the line locally before any request. IF validation fails THEN it SHALL create a Standard order and send nothing for the Magic attempt, so no second payable order exists.
4. REQ-2.4 The Standard payload SHALL be unchanged when no Magic line is passed.
5. REQ-2.5 `checkoutMode` SHALL stay `WEBSITE_RAZORPAY_STANDARD`, the payment attempt, WD-PAY reference, snapshot hash and binding SHALL be unchanged.
## Requirement 3: browser opt-in (REQ-3)
1. REQ-3.1 The prepare response SHALL include `checkoutVariant: "magic"` only when this request created a Magic order.
2. REQ-3.2 WHEN `checkoutVariant` is exactly `magic` THEN the cart SHALL pass `one_click_checkout: true` to Razorpay. Any other value SHALL add no option.
3. REQ-3.3 WHEN a request key resumes an existing order THEN the response SHALL carry no variant and Standard options SHALL open (open item, see tasks).
## Requirement 4: scope limits (REQ-4)
1. REQ-4.1 Dues, top-ups, WhatsApp, Drop Docs, service requests, Vault, invoices and native apps SHALL stay Standard.
2. REQ-4.2 The feature SHALL add no AWS resource, route, table, IAM permission or secret.
## Requirement 5: webhook hardening (REQ-5)
1. REQ-5.1 IF the webhook dedup claim fails with a DynamoDB error THEN the webhook SHALL answer 500 so Razorpay retries (#3545).
2. REQ-5.2 WHEN `payment.authorized` or `payment.pending` arrives THEN the system SHALL store Razorpay's own entity after an authenticated readback. IF the provider status differs THEN it SHALL write nothing. IF Razorpay is unreachable THEN it SHALL answer 500.
3. REQ-5.3 Invoice marking SHALL be strict: an invoice is marked paid only for a verified capture of the matching amount and reference (#3550).
4. REQ-5.4 WHEN the signature is valid but the payload can never succeed (permanent client error) THEN the webhook SHALL answer a permanent 4xx and not request retries (open item).
5. REQ-5.5 The webhook SHALL re-verify captures with the Razorpay API as the compensating control for the shared signing secret.
## Requirement 6: Magic-specific data and events (open items) (REQ-6)
1. REQ-6.1 WHEN Razorpay reports a shipping fee, COD fee or coupon on a Magic order THEN the system SHALL flag it for review, because the Dashboard is configured for free shipping, COD off and no coupons.
2. REQ-6.2 WHEN a Magic order is paid THEN the system SHALL store the Magic shipping address and phone on the order.
3. REQ-6.3 The system SHALL handle `order.placed` and expired order events without error and without changing paid state.
4. REQ-6.4 The Magic modal SHALL NOT show coupons (`show_coupons: false`).
5. REQ-6.5 The Razorpay script SHALL load reliably before the cart opens checkout.
## Requirement 7: enablement and rollback (REQ-7)
1. REQ-7.1 Live enablement SHALL require the owner's decisions on shipped products (G2) and Dashboard settings (G3), and one owner-authorised purchase verified end to end (G4).
2. REQ-7.2 Rollback SHALL be possible by emptying either variable. In-flight Magic orders SHALL still settle through the unchanged path.
3. REQ-7.3 Attempts, orders and invoices SHALL never be deleted on rollback.
4. REQ-7.4 A product added later SHALL NOT be eligible until its id is appended to `WEBSITE_MAGIC_CHECKOUT_PRODUCT_IDS`.
## Requirement 8: security (REQ-8)
1. REQ-8.1 No secret value SHALL appear in code, logs, docs or this spec.
2. REQ-8.2 The webhook signing secret SHALL be rotated in Razorpay and Secrets Manager together. Rotation is owner-deferred (T14).
3. REQ-8.3 Logs SHALL carry event names and truncated receipts only.
