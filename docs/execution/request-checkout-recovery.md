# Submit Request and Request Amendment: one payment recovery path

Both services stay at the canonical /checkout/ pathname with their validated order-selection fragment. Sign-in returns to that same owned order. The note and amendment fields stay attached to the existing order service, not a new cart.

## Recovery
- Initial prepare retains the shared customer-wide payment reservation and the per-order, single-use request key.
- While pending, Check payment status reads/reconciles the existing request. Continue existing payment calls the dedicated resume action for the selected service with the displayed request key and exact reviewed amount.
- The backend re-reads the owned order, request pointer, attempt, active customer slot, original payment-reference row and provider binding. The explicit resume request performs a fresh complete Razorpay order/payment read; a cached no-capture result is insufficient. Only a fully unpaid order with no authorization and complete failed-attempt evidence gets options for the SAME order. A captured order requires a separate captured-payment entity read, exact INR paise, and zero refunds.
- A stale key, wrong amount, changed slot, wrong merchant mode, paid/refunded/authorized/ambiguous order or provider/storage error cannot initiate a new provider order. The existing payment stays in review or settles through its verified callback/post-invoice receiver.
- A request is received only after the durable website submission exists. The customer-wide lock remains held until the corresponding durable service completion.

## Manual acceptance (CI restoration intentionally deferred)
1. Use isolated fixture identities and owned paid orders, not customer accounts. Check both forms, sign-in return, server-priced quote, note/amendment limits and inaccessible foreign orders.
2. Open one order, dismiss the modal and select Continue existing payment. Verify the provider order id and payment attempt id are unchanged. Check stale tabs, cross-service lock, amount mismatch, provider timeout and incomplete/authorized/refunded payment lists.
3. Capture in approved Razorpay test mode, repeat callbacks and webhook events, and verify exactly one service submission against the original order. Check that the customer slot remains blocked until publication, then permits a new independent request.
4. Verify the invoice download, mobile/desktop layout, current live aliases and exact deployment revision. No real charge is a QA test.

This patch is source work; it does not enable outstanding dues, run actual provider acceptance, restore CI, or authorize production alias changes.
