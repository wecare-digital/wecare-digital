# Component inventory and migration tracking

Status: merged source inventory; production and device acceptance tracked separately.

## Where each version stands

| Version | Scope | Status |
| --- | --- | --- |
| V6 | Buttons, icon buttons, action glyphs | Merged (#3097, #3101). |
| V7 | Contextual feedback replacing toasts | Merged (#3098, #3102, #3103). |
| V8 | Segmented tabs, shared switch, checkbox and radio resting state | Done here (commit d7495dca9; CSS rule order fixed in ea89c0935). |
| V9 | Modal variant/description/footer alignment, Popover RTL | Done here (commit 63593533b). |
| V10 | Table and Pagination | Merged in #3104; production and backend acceptance still require verification. |
| V11 | InfoTooltip, Spinner label/tone, EmptyState tone/compact | Done here (commit 63593533b). Seven local empty blocks migrated. |
| V12 | Accessibility audit | Done here (commit ea89c0935). |
| V13 | Versioned legal acceptance | Merged in #3104; production and backend acceptance still require verification. |

Use the canonical primitives below; preserve native semantics and confirmed operation results.

## Shared primitives (src/components/ui/)

Breadcrumbs, Button, ColorField, DateField, DateTimeField, EmptyState, FieldFeedback (FieldGlyph), IconButton, InfoTooltip, KeyboardShortcuts, Modal, Pagination, Popover, Select, Spinner, Table, Tabs, TimeField, WorkspaceDataRegion, WorkspaceMetricGrid, ActionGlyph. Import through `index.ts`.

## Migrated to shared EmptyState

ManageData (2), ContactCleanupPanel, VaultLogs, WhatsApp templates, WABA dashboard, WhatsApp campaign.

## Remaining legacy components

Migrated the listed Voice, SMS, PayFlow, Scheduled, Analytics, Content, Search, Automation, Push, campaign, templates and WhatsAppServiceLogs empty/loading cases to shared EmptyState/DataLoading. Shared Table uses the same data states. PR #3109 also migrates 13 controlled dropdowns and 28 search fields; operation callbacks and search refs are preserved.

Other known legacy items: remaining toast call sites and older local buttons (staged by V6 and V7 PRs), and local modal markup that predates the shared Modal.

Known baseline failures, not caused by this work: lint error at `src/components/LegalDocument.tsx:276`; `scripts/check_release_contracts.py` needs boto3.

## Gallery consolidation

Two galleries exist: `DesignReference.tsx` (Workspace platform, 20 numbered sections built partly from inline styles) and `PublicDesignReference.tsx` (public components, provider-free). They are already served from one page: `DesignReference` renders `<PublicDesignReference />` when its view toggle is set to public, and the page mounts only `DesignReference`. Users therefore have one entry point.

Merging the two files into one was not done. `scripts/check_public_design_reference.cjs` asserts strings in both files, and `scripts/verify_public_design_reference.mjs` renders `PublicDesignReference` alone in a fixture, and needs Playwright, which was unavailable. A merge could not be verified.

Plan:
1. Move the shared section list (palette, typography, spacing) into one data module read by both views.
2. Replace the inline-styled sections in `DesignReference` (buttons, forms, tabs, empty states, loading, modals) with the real components from `src/components/ui/`. Do this after PRs #3101, #3102 and #3104 merge, because they change Button, toast, Table and Pagination.
3. Add V8, V9 and V11 demos (Tabs, switch, checkbox, radio, Modal variants, Popover RTL, InfoTooltip, Spinner, EmptyState tones).
4. Update both contract scripts in the same change, and run the Playwright verifier where a browser exists.

## Follow-up
V7 shared in-flow notice now uses a two-line message/status and trailing glyph. Design gallery native selection samples and legal acceptance checkbox use the shared selection foundation. Remaining operation-specific migrations and browser acceptance are not marked complete.

## Gallery consolidation (this PR)
`DesignReference` is now one master page: Reference specimens, Public components, Workspace catalog. The view toggle was removed.

Additional screen-local feedback: WhatsApp scripts, subscribe settings, migration, CTWA ads and conversions API. Platform Lambda Functions and System Architecture searches, and the inbox emoji search, use the shared search control. The remaining modal-specific feedback and specialized native inputs retain their existing ownership/semantics pending targeted acceptance.
