# Unified customer Request and staff Request workspace

Baseline: production branch wecare.digital at 9802f28c140eb33bf6f74c6fe7d77b5fd59bb753. This branch is not a release. The first slice consolidates Subscribe / Customer Information and creates the staff Request entry point with existing order, response, form, document, Vault and invoice panels. The two current Drop Docs lists are converted to accessible tables; the website list remains order-scoped. Existing customer aliases and service pricing remain unchanged.

## Remaining implementation (not complete)
- Cross-order staff metadata index is implemented in the candidate branch: separate paginated website and WhatsApp channels, staff-gated, native completed-order membership and legacy paid binding markers. Acceptance still required for pagination, historical records and role boundaries. Unpaid/reserved uploads are intentionally not listed; the new directory cannot sign files or authorize review, payment, or download.
- Order-linked immutable custom form versions, assignments, responses, attachments and payment receipts. Store references to existing Vault file IDs, not copied objects or presigned URLs. Explicitly distinguish publication from a separate paid Vault entitlement.
- Submit Application on /orders/request/ with an owner-bound assignment; quote a new ProductsTable service at 19900 paise plus server-authoritative charges. No payment from navigation or a client price. Do not reuse another service SKU or create a second order; reconcile capture to the selected existing order, immutable form version, assignment, invoice and answer snapshot. Idempotent retry, server validation before prepare and after verified capture, no duplicate invoice or submission.
- Extend the customer response projection, customer invoice and service payment parsers, staff composer, form version editor and application records. Keep legacy exact-file Vault links functional; embed private file selection in Request only after equivalent authorization and expiry checks. Do not expose a disabled or fabricated working form.
- Use Admin/Operator for publishing, Viewer read-only, Partner denied. The initial Request page allows Viewer only the existing read-only submissions view; review each legacy panel before exposing more read-only data.
- Validate source contracts, typecheck, Python unit tests, isolated checkout/provider fixtures, browser accessibility and owner/role boundaries before a release PR. Do not run a real payment, upload production customer data or change live infrastructure to test. The current repository can auto-merge draft PRs; no PR until acceptance. Preserve existing release workflows.

## Required acceptance
1. Exactly one visible Subscribe action; both legacy customer-information and subscribe hashes open the same customer profile, no send or save on open.
2. Workspace Request entry opens existing operation panels without a second store; Partner/unknown cannot mount data panels, Viewer cannot mount write-capable panels.
3. Document tables retain existing review/download/paging safeguards; eventual cross-order list must show both sources, pagination and unavailable states, no unsigned download.
4. Publish form and Vault attachment only to an authenticated customer order; reject cross-owner assignments, stale schema and duplicate actions.
5. Application finalizes once after payment verification; itemized quote and invoice reconcile to paise. No application charge or new SKU exists in this initial slice.
