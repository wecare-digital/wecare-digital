# Orders Response and website-only Due

Owner requirement: insert **Response** and **Due** immediately above **Contribute**.
Response displays staff-published Submit Request updates for the selected owned order.
Due lists verified unpaid customer invoices, even for customers without paid orders.

## Current scope

- Customer authentication, permanent contact/UUID agreement, full country-qualified
  phone equality and a consistent invoice read are required. No phone-suffix scans.
- The new endpoint is a private, no-store read. It never creates a payment attempt,
  provider order, new invoice or WhatsApp message. An unverified invoice is not shown
  as payable.
- This is intentionally a draft, not a release-ready dues-payment implementation.
  The website's existing Razorpay Standard Checkout prepares catalogue/cart
  snapshots. An existing invoice is not a cart; routing it through the catalogue
  path would risk repricing, a second invoice or duplicate collection.

## Blocking acceptance criteria for Due payment

1. Add an authenticated, invoice-specific website checkout preparation action. Read
   the original invoice and verify exact INR paise, permanent owner, current unpaid
   status and collection sequence. The browser may review but must not set the price.
2. Reserve the original invoice's collection identity atomically, using the same
   invoice-collection guard as the existing native payment rail. Refuse an already
   live or ambiguous collection, and recover an ambiguous Razorpay order via its
   immutable receipt rather than create a second one.
3. Use the existing website Razorpay SDK and verified callback/webhook. Finalize
   against the original invoice and provider order; never run cart repricing or
   create a replacement invoice. Preserve tax totals, numbering and receipts.
4. Protect existing collection cancel/edit paths from a still-payable gateway order;
   reconcile any outstanding native request before accepting a website collection.
5. Prove ownership, double-click, two-tab, stale total, timeout, duplicate callback,
   webhook replay, paid/cancelled/refunded, and existing-native-attempt refusals in
   synthetic tests; prove a test-mode capture and invoice settlement end-to-end.
6. Publish compatible Lambda versions before frontend release; verify live aliases,
   IAM access and Amplify build. Do not test by charging an actual customer.

All new payments must complete on wecare.digital; no WhatsApp Review & Pay handoff.
Existing unrelated payment paths are not changed by this draft.
