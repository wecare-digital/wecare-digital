# Component inventory and migration tracking

Status as of branch `feat/v8-v12-foundations-design-reference`.

## Where each version stands

| Version | Scope | Status |
| --- | --- | --- |
| V4 forms | Shared field, feedback frame, Select, Date, Time, Color | Partial. Shared primitives exist; legacy local forms remain (workstream 3). |
| V5 search | PublicSearchControls, SearchClearButton, dropdown | Partial. Local search inputs remain (workstream 3). |
| V6 | Buttons, icon buttons, action glyphs | Merged (#3097, #3101). Checked against references 1, 3, 4 on this branch with a real render: matches (lime primary, pale secondary, quiet, processing, grey disabled, neutral grey Delete, lime icon discs). Local `<button>` styles remain (workstream 3). |
| V7 renderer | Contextual feedback card | Fixed on this branch. `ActionFeedbackNotice` (the renderer behind `ActionNotificationProvider`) is now the two-line card (bold title, muted status line, trailing lime glyph) on a pale green surface for every tone. Before: glyph first, single line, neutral surface for non-success tones, left border on errors. |
| V7 per-action feedback | 44 files still import the toast adapters | Partial (workstream 2). |
| V8 | Segmented tabs, switch, checkbox, radio | Fixed on this branch: `.ui-switch` thumb was white at 34x20, now grey `#909d92` at 56x32 like `.public-switch`; checkbox and radio rendered 24x32 on desktop because `Layout.css` `min-height:32px` won, now square. Public switch, tabs, checked states already matched. |
| V9 | Modal variants, Popover RTL | Merged (#3105). Danger dialog is charcoal (`--danger` #374151), confirm is lime. Not red on main. Local modal markup remains (workstream 3). |
| V10 | Table and Pagination | Merged (#3104). Orders uses shared Table. Workspace tables remain (workstream 3). |
| V11 | InfoTooltip, Spinner, EmptyState | Merged (#3105). Remaining empty blocks listed below. |
| V12 | Accessibility | Source changes complete. Device, screen reader and forced-colors checks not done. |
| V13 | Versioned legal acceptance | Merged (#3104): `lambda_utils/legal_acceptance.py`, checkout and customer-profile handlers, `src/lib/legalAcceptance.ts`, `scripts/check_legal_acceptance_contracts.cjs` (now run by release contracts). Live deployment not verified here. |
| Master reference | One gallery | Done on this branch. `DesignReference` is the single page: Reference specimens, Public components, Workspace catalog. No view toggle. |

This branch must not edit Button, IconButton, ActionGlyph, toast code, Table or Pagination, so those PRs merge without conflict.

## Shared primitives (src/components/ui/)

Breadcrumbs, Button, ColorField, DateField, DateTimeField, EmptyState, FieldFeedback (FieldGlyph), IconButton, InfoTooltip, KeyboardShortcuts, Modal, Pagination, Popover, Select, Spinner, Table, Tabs, TimeField, WorkspaceDataRegion, WorkspaceMetricGrid, ActionGlyph. Import through `index.ts`.

## Migrated to shared EmptyState

ManageData (2), ContactCleanupPanel, VaultLogs, WhatsApp templates, WABA dashboard, WhatsApp campaign.

## Remaining legacy components

Not yet migrated to the shared EmptyState (stage these; do not bulk delete):

- Table empty rows: Voice, Sms, PayFlow, Scheduled.
- Messaging `an-`, `cl-`, `co-`, `se-`, `au-` empty blocks.
- Push.
- `campaign.tsx` line 297 (`td`).
- `templates.tsx` lines 699 and 710.
- WhatsAppServiceLogs `sl-empty`.
- PayFlow `pf-empty`.

Other known legacy items: remaining toast call sites and older local buttons (staged by V6 and V7 PRs), and local modal markup that predates the shared Modal.

Known baseline failures, not caused by this work: lint error at `src/components/LegalDocument.tsx:276`; `scripts/check_release_contracts.py` needs boto3.

## Gallery consolidation

Done. `DesignReference.tsx` renders, in order: `ReferenceSpecimens` (the five approved references using the real shared components), `PublicDesignReference` (provider-free public specimens, kept as a section component because `scripts/verify_public_design_reference.mjs` renders it alone), and the Workspace catalog. The view toggle was removed. All five original SVGs stay in `docs/design/foundation/samples/` and are listed at the end of the page. `scripts/check_public_design_reference.cjs` asserts the new structure.

Real screenshots (Chromium headless, `next dev`, synthetic data) are in `screenshots/`.
