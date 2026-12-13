# Approved Request checkout changes

Owner approval: preserve existing unpaid Vault checkout and file-specific entitlement at Rs49 plus the current unified fees. Subscribe is approved at Rs25 plus the existing GST/Delight/Express/convenience policy; Contribute remains Rs300 gross. Requests belong to the authenticated customer and retain original-order context when opened from an order.

## Draft candidate
Contribute uses its existing catalogue, fixed gross pricing and Razorpay settlement. The intended parent is verified before quote and prepare, then frozen into cart identity, quote, payment reference, attempt and final order. Account-only entry remains unchanged. The contribution retains its existing separately receipted purchase with a parent link; it does not duplicate the original order. This candidate is not a production release.

## Paid Subscribe is not implemented
The live catalogue has no paid Subscribe or Customer Information product. Do not reuse an unrelated SKU, charge for ordinary profile maintenance, infer marketing consent, or create recurring billing from this approval. A dedicated audited catalogue/fulfilment contract must reuse the existing Customer Information form and unified calculator, associate the paid transaction with the authenticated customer and optional owned order, and expose its payment and receipt in Request/Workspace. No live product mutation or customer charge.

## Remaining release gates
Test account-only and linked contribution, malformed or foreign parent refusal, quote/prepare parent consistency, cart edits, OTP recovery, repeat-key recovery, finalisation, and existing Rs300 regression. Include linked contribution receipts and metadata in the original order's customer and Workspace views. Verify all CI and deployment gates. No live transaction testing was performed.
