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

## Legacy migration status (measured by `node scripts/check_foundation_legacy_ratchet.cjs`)

Baselines live in `config/foundation-legacy-ratchet.json`. The script is listed in `scripts/check_release_contracts.py` and fails if any count rises.

| Metric | Before | Now |
| --- | --- | --- |
| Files with raw `<table` (outside ui/) | 45 | 39 |
| Raw `<table` tags | 90 | 84 |
| Local overlay/backdrop classes | 21 | 10 |
| Local `*-empty` blocks (pf, sc, an, cl, co, se, au, sl, ir) | 13 | 0 |
| Local toggle/switch classes | 15 | 13 |
| Raw `<button` tags (ratchet only) | 796 | 796 |
| `type="checkbox"` inputs (ratchet only) | 44 | 44 |

### Migrated in this branch

- Tables to `ui/Table` (V10): VoiceIn, Orders (rows open via new `onRowClick`), Scheduled, Cost, DocsScraper, WhatsAppServiceLogs.
- Dialogs to `ui/Modal` (V9): Voice (3), Sms (5), PayFlow (3).
- Empty and loading blocks to `EmptyState` and `Spinner` (V11): Analytics, Automation, Content, Search, Cost, PayFlow, CollectLogPanel, WhatsAppServiceLogs.
- Vault tab switch to `ui/Tabs`; Vault history checkbox to `.ui-switch` (V8); Scheduled buttons to `Button` (V6).

### Remaining raw `<table` files (39)

Expansion-row tables (need a Table row-detail option before they can move): InvoiceRecords, Links.
Others: FlowResponseDetails, greenLedger (AssessmentReport 5, CbamReport, PermitReport, Scope12Report), public/PolicyDetails, channels (Push 2, Sms 3, Voice 2), pay (CollectControl, FixedInvoiceItems, PayFlow 3, PaymentFramework 3, VaultWorkspace 2), platform (DesignReference 7, SystemArchitecture 8, WaGraphTools 5), seo (BlogManager, PagesManager 5), service (ShipmentTrackingPanel, VaultLogs), whatsapp (calling 7, campaign, catalog-builder, conversions-api 2, cost-controls, ctwa-ads, flow-funnel, flow-hub 3, subscribe-settings 2, webhooks), ws (VaultPanel, FreshStartPanel), pages/workspace (customers 2, engage/inbox, engage/logs, task). `ui/Table.tsx` itself holds the primitive.

### Remaining local overlays (10)

whatsapp/templates.tsx (3), Links (1), CollectLogPanel (1), customers/index (2), ManageData (1), SearchModal (1), engage/inbox composer (1).

### Remaining other items

Raw `<button` (796 tags in 166 files) and 37 files with raw checkboxes; local search inputs (`search-input` in PayFlow, TemplateSender, OrdersPage, templates, WsShell, InboxView, customers); `WorkflowTerminal`, `VayuLokLive` and other public animation keyframes are not spinners. Live device and screen reader acceptance remain out of scope.

### Render check

Screenshots in `docs/design/foundation/screenshots/` (`v10-v9-desktop`, `-mobile`, `-rtl-mobile`, `v9-modal-desktop`, `v9-modal-rtl-mobile`) were rendered with Chromium from a temporary fixture page using the migrated primitives (the fixture was removed). Workspace pages need sign-in, so real screens were not captured.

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
