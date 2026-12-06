# Website request and customer reply release — 6 December 2026

## Scope

- Preserve the existing original-order payment and receipt model. The staff reply control recognizes the native F004 Submit Request, F005 Amendment, gated Pickup and F006 Track contracts independently. Staff sees only explicitly parsed submitted answers, rather than arbitrary private JSON. Only an authenticated Operator or Admin can publish.
- Native free Track entries are found through the existing FlowSubmissionTable orderId index, then consistently re-read by exact submission ID and verified against the signed-in customer's original order, native F006 identity and no-payment contract. Wrong owner/order/channel/contract is not projected. Limit each index lookup to five 100-item pages and the latest 12 Track replies, independently of the latest 12 paid requests. Incomplete/failed Track reads are explicitly reported without suppressing paid request/invoice records.
- Customer View Response refreshes the original order history when opened. Only the published text and server posting timestamp are projected, not internal staff identity or notes. Track remains free and does not create a new order, invoice or message.
- Existing Drop Docs staff publication and original invoice dues rails are unchanged. Pickup's initiation gate and provider account safety remain intact.

## Verified evidence

- Source CodeBuild `wecare-payflow-source-gate-20261102:433ab1a6-abaa-4462-9d3a-f0b6f2c03f73` SUCCEEDED at 17:23:39 UTC for commit `166f38bc4f839439ac2967ba2cadecbab1099216`. Compiled the two changed Python modules and executed six targeted pytest files: reply round trip and owner/contract rejection, customer checkout slot, capture recheck, dues release, native nonpayment and pickup. The first run failed on a synthetic order reference containing the disallowed digit 1; it was corrected to the real issued alphabet and the suite passed. No provider charge, message, live customer write or credentials used by the tests.
- Production checkout and commerce roles previously lacked Query for the exact orderId GSI. The additive policy manifest `amplify/infra/website-track-history-order-index-policy.json` was applied to only those two roles, independently read back exactly, and all pre-existing inline policy names were preserved. Simulation on both principals confirmed only the projected candidate query is allowed; an arbitrary formData projection, scan and phone-index query remain denied. This is policy simulation, not authenticated runtime acceptance.
- Rollback: remove only the named additive inline policy from both roles after rolling back dependent code, using the exact manifest to verify ownership and contents. Do not change provider keys, table grants or other existing policy statements.

## Outstanding operational gates

The existing isolation specification still applies. The current production secret inventory exposes only the two production Razorpay secret names, not a separately approved test-mode account and webhook. No live/synthetic payment, customer response, referral or collection may be submitted to bypass that gate. True provider-confirmed expiry of Standard Checkout orders is not demonstrated by a browser timeout or failed payment. Keep the single-customer payment slot and verified late-capture reconciliation; do not release it from a negative payment read. Pickup initiation stays disabled until its exact-package isolated paid acceptance. Dues remains on its existing authorized original-invoice rail; its real customer round trip still needs authenticated acceptance.

Release verification and the actual production build must be independently checked after merge; this document does not assert successful deployment.
