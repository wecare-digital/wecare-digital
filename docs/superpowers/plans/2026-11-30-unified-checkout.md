# Unified checkout implementation plan

**Goal:** One customer checkout URL, Auth design, clear breakdown and signed invoice download, no website WhatsApp initiation.
**Architecture:** Retain existing authenticated cart, captured-payment, invoice and native/staff reconciliation logic; reuse shared download helper.
- Consolidate cart and status, redirect old links, preserve order ownership.
- Share Auth appearance, remove payment-provider wording and SKU presentation.
- Validate reviewed totals before gateway create (legacy omitted values accepted during migration).
- Return reconciled paid receipt and owned invoice identity; decline original invoice for attached service.
- Retire Vault customer WhatsApp CTA and direct initiation.
- Route Submit Request through authenticated checkout, retaining historical redirects and the Orders service invoice chooser. Show verified paid amount and matching in-session breakdown.
- Release blockers for complete V2: customer-wide atomic lock and cross-device recovery with proven provider closure, direct attached-service invoice on checkout and reloadable service receipt breakdown, outstanding-invoice payment adapter, full build/browser and backend checks.
